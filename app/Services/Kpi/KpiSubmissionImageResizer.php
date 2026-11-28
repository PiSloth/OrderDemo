<?php

namespace App\Services\Kpi;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

class KpiSubmissionImageResizer
{
    public function store(UploadedFile $file, int $maxDimension = 300): string
    {
        if (!function_exists('imagecreatefromstring')) {
            throw new RuntimeException('GD image extension is not available.');
        }

        $realPath = $file->getRealPath();
        $binary = $realPath ? file_get_contents($realPath) : false;

        if ($binary === false) {
            throw new RuntimeException('Unable to read uploaded image.');
        }

        [$width, $height, $imageType] = getimagesizefromstring($binary);

        // Fast-path: never reduce photos that are already <= 100 KB (preserve crispness/readability),
        // and skip GD re-encoding when the frontend already resized within bounds.
        if (
            in_array($imageType, [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)
            && (
                strlen($binary) <= 100 * 1024
                || (max($width, $height) <= $maxDimension && strlen($binary) <= 512 * 1024)
            )
        ) {
            $extension = $this->extensionForType($imageType);
            $path = 'kpi-task-submissions/' . now()->format('Y/m') . '/' . Str::uuid() . '.' . $extension;
            Storage::disk('public')->put($path, $binary);

            return $path;
        }

        $source = imagecreatefromstring($binary);

        if (!$source) {
            throw new RuntimeException('Unable to process uploaded image.');
        }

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

        $extension = $this->extensionForType($imageType);
        $path = 'kpi-task-submissions/' . now()->format('Y/m') . '/' . Str::uuid() . '.' . $extension;

        ob_start();
        $saved = $this->saveImageToOutputBuffer($canvas, $imageType);
        $contents = ob_get_clean();

        imagedestroy($source);
        imagedestroy($canvas);

        if (!$saved || $contents === false) {
            throw new RuntimeException('Unable to encode resized image.');
        }

        Storage::disk('public')->put($path, $contents);

        return $path;
    }

    protected function extensionForType(int $imageType): string
    {
        return match ($imageType) {
            IMAGETYPE_PNG => 'png',
            IMAGETYPE_WEBP => 'webp',
            default => 'jpg',
        };
    }

    protected function saveImageToOutputBuffer($canvas, int $imageType): bool
    {
        return match ($imageType) {
            IMAGETYPE_PNG => imagepng($canvas, null, 6),
            IMAGETYPE_WEBP => function_exists('imagewebp') ? imagewebp($canvas, null, 80) : imagejpeg($canvas, null, 85),
            default => imagejpeg($canvas, null, 85),
        };
    }
}
