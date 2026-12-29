<?php

namespace App\Services\Training;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class TestEvidenceImageService
{
    public const RESIZE_TRIGGER_BYTES = 2 * 1024 * 1024; // 2 MB
    public const TARGET_MAX_BYTES = 1 * 1024 * 1024; // 1 MB

    public static function expectedPrefix(int $assignmentId, int $userId): string
    {
        return "training-test-evidence/a{$assignmentId}/u{$userId}/";
    }

    public static function isValidPathForUser(string $path, int $assignmentId, int $userId): bool
    {
        if ($path === '' || str_contains($path, '..') || str_contains($path, '\\')) {
            return false;
        }

        return str_starts_with($path, self::expectedPrefix($assignmentId, $userId));
    }

    /**
     * Store an uploaded photo evidence image on the public disk.
     * Targets maxDimension = 1600px so handwritten formulas & vouchers stay crisp.
     */
    public function store(UploadedFile $file, int $assignmentId, int $userId, int $maxDimension = 1600): array
    {
        $prefix = self::expectedPrefix($assignmentId, $userId);
        $realPath = $file->getRealPath();
        $binary = $realPath ? file_get_contents($realPath) : false;
        $storedPath = null;
        $mimeType = $file->getMimeType() ?: 'image/jpeg';

        if (function_exists('imagecreatefromstring') && $binary !== false) {
            $info = @getimagesizefromstring($binary);
            if ($info && isset($info[0], $info[1], $info[2])) {
                [$width, $height, $imageType] = $info;
                if (in_array($imageType, [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP, IMAGETYPE_GIF], true)) {
                    $exceedsTrigger = strlen($binary) > self::RESIZE_TRIGGER_BYTES;

                    if ($exceedsTrigger) {
                        $source = @imagecreatefromstring($binary);
                        if ($source) {
                            $storedPath = $prefix . Str::uuid() . '.jpg';
                            $mimeType = 'image/jpeg';
                            $bestContents = $this->compressToTargetJpeg(
                                $source,
                                $width,
                                $height,
                                $maxDimension,
                                self::TARGET_MAX_BYTES
                            );
                            imagedestroy($source);

                            if ($bestContents !== null) {
                                Storage::disk('public')->put($storedPath, $bestContents);
                            } else {
                                Storage::disk('public')->put($storedPath, $binary);
                            }
                        }
                    }

                    if ($storedPath === null) {
                        $extension = $this->extensionForType($imageType);
                        $storedPath = $prefix . Str::uuid() . '.' . $extension;
                        $mimeType = $this->mimeForType($imageType);

                        // Fast-path: preserve crispness if already compact & within bounds
                        if (
                            $imageType === IMAGETYPE_GIF
                            || strlen($binary) <= 150 * 1024
                            || (max($width, $height) <= $maxDimension && strlen($binary) <= 700 * 1024)
                        ) {
                            Storage::disk('public')->put($storedPath, $binary);
                        } else {
                            $source = @imagecreatefromstring($binary);
                            if ($source) {
                                $scale = min(1, $maxDimension / max($width, $height));
                                $targetWidth = max(1, (int) round($width * $scale));
                                $targetHeight = max(1, (int) round($height * $scale));
                                $canvas = imagecreatetruecolor($targetWidth, $targetHeight);

                                if (in_array($imageType, [IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) {
                                    imagealphablending($canvas, false);
                                    imagesavealpha($canvas, true);
                                    $transparent = imagecolorallocatealpha($canvas, 0, 0, 0, 127);
                                    imagefill($canvas, 0, 0, $transparent);
                                } else {
                                    $background = imagecolorallocate($canvas, 255, 255, 255);
                                    imagefill($canvas, 0, 0, $background);
                                }

                                imagecopyresampled($canvas, $source, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

                                ob_start();
                                $saved = $this->saveToOutputBuffer($canvas, $imageType);
                                $contents = ob_get_clean();

                                imagedestroy($source);
                                imagedestroy($canvas);

                                if ($saved && $contents !== false) {
                                    Storage::disk('public')->put($storedPath, $contents);
                                } else {
                                    Storage::disk('public')->put($storedPath, $binary);
                                }
                            } else {
                                Storage::disk('public')->put($storedPath, $binary);
                            }
                        }
                    }
                }
            }
        }

        if ($storedPath === null) {
            $ext = strtolower($file->getClientOriginalExtension() ?: 'jpg');
            $filename = Str::uuid() . '.' . $ext;
            $storedPath = $file->storeAs(rtrim($prefix, '/'), $filename, 'public');
        }

        return [
            'path' => $storedPath,
            'url' => '/storage/' . ltrim($storedPath, '/'),
            'original_name' => $file->getClientOriginalName(),
            'mime_type' => $mimeType,
            'size' => Storage::disk('public')->exists($storedPath)
                ? (int) Storage::disk('public')->size($storedPath)
                : (int) $file->getSize(),
        ];
    }

    public function delete(string $path, int $assignmentId, int $userId): bool
    {
        if (!self::isValidPathForUser($path, $assignmentId, $userId)) {
            return false;
        }

        if (Storage::disk('public')->exists($path)) {
            return Storage::disk('public')->delete($path);
        }

        return true;
    }

    /**
     * Iteratively resize and JPEG-compress an image until it fits within $targetMaxBytes.
     */
    protected function compressToTargetJpeg(
        $source,
        int $width,
        int $height,
        int $maxDimension,
        int $targetMaxBytes
    ): ?string {
        $origMax = max($width, $height);
        $dimCandidates = array_values(array_unique(array_filter([
            min($maxDimension, $origMax),
            1600,
            1280,
            1024,
            800,
            640,
        ], fn (int $d) => $d > 0 && $d <= $origMax)));

        if (empty($dimCandidates)) {
            $dimCandidates = [max(1, $origMax)];
        }

        $qualities = [82, 72, 62, 52, 42, 32];
        $smallest = null;

        foreach ($dimCandidates as $dim) {
            $scale = min(1, $dim / max(1, $origMax));
            $targetWidth = max(1, (int) round($width * $scale));
            $targetHeight = max(1, (int) round($height * $scale));

            $canvas = imagecreatetruecolor($targetWidth, $targetHeight);
            if (!$canvas) {
                continue;
            }
            $background = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $background);
            imagecopyresampled($canvas, $source, 0, 0, 0, 0, $targetWidth, $targetHeight, $width, $height);

            foreach ($qualities as $quality) {
                ob_start();
                $saved = imagejpeg($canvas, null, $quality);
                $contents = ob_get_clean();

                if ($saved && $contents !== false) {
                    if ($smallest === null || strlen($contents) < strlen($smallest)) {
                        $smallest = $contents;
                    }
                    if (strlen($contents) <= $targetMaxBytes) {
                        imagedestroy($canvas);
                        return $contents;
                    }
                }
            }

            imagedestroy($canvas);
        }

        return $smallest;
    }

    protected function extensionForType(int $imageType): string
    {
        return match ($imageType) {
            IMAGETYPE_PNG => 'png',
            IMAGETYPE_WEBP => 'webp',
            IMAGETYPE_GIF => 'gif',
            default => 'jpg',
        };
    }

    protected function mimeForType(int $imageType): string
    {
        return match ($imageType) {
            IMAGETYPE_PNG => 'image/png',
            IMAGETYPE_WEBP => 'image/webp',
            IMAGETYPE_GIF => 'image/gif',
            default => 'image/jpeg',
        };
    }

    protected function saveToOutputBuffer($canvas, int $imageType): bool
    {
        return match ($imageType) {
            IMAGETYPE_PNG => imagepng($canvas, null, 6),
            IMAGETYPE_WEBP => function_exists('imagewebp') ? imagewebp($canvas, null, 82) : imagejpeg($canvas, null, 85),
            default => imagejpeg($canvas, null, 85),
        };
    }
}
