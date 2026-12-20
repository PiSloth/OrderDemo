<?php

namespace App\Http\Controllers\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use Illuminate\Support\Facades\Hash;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class DriveShareLinkController extends Controller
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
        protected DocumentVersionService $versionService,
        protected WordDocumentService $wordService,
    ) {}

    public function show(Request $request, string $token): Response|RedirectResponse|HttpResponse
    {
        [$type, $item] = $this->findByShareToken($token);
        $user = $request->user();

        if ($user) {
            $access = $this->resolver->resolveForUser($user, $item, $type);
            if ($access['can_view']) {
                return redirect()->to($this->internalUrl($type, $item));
            }

            app(DriveAuditService::class)->log('access_denied', $item, $type, $user, ['reason' => $access['deny_reason'] ?? 'restricted', 'via' => 'share_link'], 'denied');

            return Inertia::render('DocumentIntelligence/PublicShare', [
                'accessDenied' => true,
                'requiresLogin' => false,
                'canRequestAccess' => true,
                'reason' => $access['deny_reason'] ?? 'restricted',
                'title' => $this->itemTitle($type, $item),
                'itemType' => $type,
                'shareToken' => $token,
            ])->toResponse($request)->setStatusCode(403);
        }

        $public = $this->resolver->resolveForPublicLink($item, $type);
        if (! $public['allowed']) {
            $blockReason = $public['block_reason'] ?? $public['general_access'];
            $requiresLogin = in_array($public['general_access'], [
                DrivePermissionResolver::GENERAL_ORGANIZATION,
                DrivePermissionResolver::GENERAL_DEPARTMENT,
            ], true) && in_array($blockReason, ['restricted', 'department', 'organization'], true);

            app(DriveAuditService::class)->log('public_link_blocked', $item, $type, null, ['reason' => $blockReason], 'denied');

            return Inertia::render('DocumentIntelligence/PublicShare', [
                'accessDenied' => true,
                'requiresLogin' => $requiresLogin,
                'canRequestAccess' => false,
                'reason' => $blockReason,
                'title' => null,
                'itemType' => $type,
                'shareToken' => $token,
            ])->toResponse($request)->setStatusCode(403);
        }

        // Passcode gate for hardened public links
        if (! empty($public['has_passcode']) && ! $this->isPasscodeUnlocked($request, $token)) {
            return Inertia::render('DocumentIntelligence/PublicShare', [
                'accessDenied' => false,
                'requiresPasscode' => true,
                'requiresLogin' => false,
                'shareToken' => $token,
                'itemType' => $type,
                'title' => $this->itemTitle($type, $item),
                'item' => [
                    'title' => $this->itemTitle($type, $item),
                    'sensitivity_label' => $public['sensitivity_label'] ?? null,
                ],
            ]);
        }

        // Increment view counter & log visit
        $item->increment('share_link_views_count');
        app(DriveAuditService::class)->log('public_link_visit', $item, $type, null, [
            'views_count' => (int) $item->fresh()->share_link_views_count,
        ]);

        $children = [];
        if ($type === DrivePermissionResolver::TYPE_FOLDER) {
            $subFolders = CompanyDocumentFolder::query()
                ->where('parent_id', $item->id)
                ->orderBy('name')
                ->get();
            foreach ($subFolders as $sf) {
                $sfAccess = $this->resolver->resolveForPublicLink($sf, DrivePermissionResolver::TYPE_FOLDER);
                if ($sfAccess['allowed']) {
                    $children[] = [
                        'type' => 'folder',
                        'title' => $sf->name,
                        'role' => $sfAccess['role'],
                        'url' => url("/drive/share/{$sf->share_token}"),
                        'updated_at' => $sf->updated_at?->toISOString(),
                    ];
                }
            }

            $docs = CompanyDocument::query()
                ->with('currentRevision')
                ->where('folder_id', $item->id)
                ->orderBy('title')
                ->get();
            foreach ($docs as $d) {
                $dAccess = $this->resolver->resolveForPublicLink($d, DrivePermissionResolver::TYPE_DOCUMENT);
                if ($dAccess['allowed']) {
                    $children[] = [
                        'type' => 'document',
                        'title' => $d->title,
                        'extension' => $d->currentRevision?->file_extension,
                        'role' => $dAccess['role'],
                        'url' => url("/drive/share/{$d->share_token}"),
                        'download_url' => $dAccess['can_download'] ? url("/drive/share/{$d->share_token}/download") : null,
                        'updated_at' => $d->updated_at?->toISOString(),
                    ];
                }
            }

            $sheets = CompanyKnowledgeSheet::query()->where('folder_id', $item->id)->where('status', '!=', 'archived')->orderBy('title')->get();
            foreach ($sheets as $s) {
                $sAccess = $this->resolver->resolveForPublicLink($s, DrivePermissionResolver::TYPE_SHEET);
                if ($sAccess['allowed']) {
                    $children[] = [
                        'type' => 'sheet',
                        'title' => $s->title,
                        'extension' => 'xlsx',
                        'role' => $sAccess['role'],
                        'url' => url("/drive/share/{$s->share_token}"),
                        'download_url' => ($s->encryption_mode !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE && $sAccess['can_export'])
                            ? url("/drive/share/{$s->share_token}/download")
                            : null,
                        'updated_at' => $s->updated_at?->toISOString(),
                    ];
                }
            }

            $words = CompanyWordDocument::query()->where('folder_id', $item->id)->where('status', '!=', 'archived')->orderBy('title')->get();
            foreach ($words as $w) {
                $wAccess = $this->resolver->resolveForPublicLink($w, DrivePermissionResolver::TYPE_WORD);
                if ($wAccess['allowed']) {
                    $children[] = [
                        'type' => 'word',
                        'title' => $w->title,
                        'extension' => 'docx',
                        'role' => $wAccess['role'],
                        'url' => url("/drive/share/{$w->share_token}"),
                        'download_url' => ($w->encryption_mode !== EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE && $wAccess['can_export'])
                            ? url("/drive/share/{$w->share_token}/download")
                            : null,
                        'updated_at' => $w->updated_at?->toISOString(),
                    ];
                }
            }
        }

        $isE2ee = in_array($type, [DrivePermissionResolver::TYPE_SHEET, DrivePermissionResolver::TYPE_WORD], true)
            && ($item->encryption_mode ?? '') === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE;

        $rev = $type === DrivePermissionResolver::TYPE_DOCUMENT ? $item->currentRevision : null;

        return Inertia::render('DocumentIntelligence/PublicShare', [
            'accessDenied' => false,
            'requiresPasscode' => false,
            'requiresLogin' => false,
            'shareToken' => $token,
            'itemType' => $type,
            'role' => $public['role'],
            'item' => [
                'title' => $this->itemTitle($type, $item),
                'description' => $item->description ?? null,
                'extension' => $rev?->file_extension ?? ($type === 'word' ? 'docx' : ($type === 'sheet' ? 'xlsx' : null)),
                'file_size_bytes' => $rev?->file_size_bytes,
                'mime_type' => $rev?->mime_type,
                'updated_at' => $item->updated_at?->toISOString(),
                'is_encrypted' => $isE2ee,
                'can_download' => (bool) $public['can_download'],
                'can_export' => (bool) $public['can_export'],
                'can_print' => (bool) $public['can_print'],
                'can_copy' => (bool) $public['can_copy'],
                'sensitivity_label' => $public['sensitivity_label'] ?? null,
                'expires_at' => $public['expires_at'] ?? null,
                'download_limit_reached' => (bool) ($public['download_limit_reached'] ?? false),
                'watermark' => [
                    'enabled' => (bool) ($public['watermark_enabled'] ?? false),
                    'text' => ! empty($public['watermark_enabled'])
                        ? app(DrivePolicyService::class)->buildWatermarkText(null, $request->ip())
                        : '',
                ],
                'preview_url' => (! $isE2ee && $type === DrivePermissionResolver::TYPE_DOCUMENT) ? url("/drive/share/{$token}/preview") : null,
                'download_url' => (! $isE2ee && $type !== DrivePermissionResolver::TYPE_FOLDER && ($type === DrivePermissionResolver::TYPE_DOCUMENT ? $public['can_download'] : $public['can_export']))
                    ? url("/drive/share/{$token}/download")
                    : null,
            ],
            'children' => $children,
        ]);
    }

    public function preview(Request $request, string $token): StreamedResponse|HttpResponse
    {
        [$type, $item] = $this->findByShareToken($token);
        $this->authorizeTokenAccess($request, $type, $item, false);

        if ($type !== DrivePermissionResolver::TYPE_DOCUMENT) {
            abort(404, 'Preview is only available for uploaded files.');
        }

        $revision = $item->currentRevision;
        if (! $revision) {
            abort(404, 'Document file version not found.');
        }

        return $this->versionService->streamFile($revision, false);
    }

    public function unlock(Request $request, string $token): RedirectResponse|\Illuminate\Http\JsonResponse
    {
        [$type, $item] = $this->findByShareToken($token);
        $validated = $request->validate([
            'passcode' => ['required', 'string', 'max:64'],
        ]);

        if (empty($item->share_link_passcode_hash) || ! Hash::check((string) $validated['passcode'], (string) $item->share_link_passcode_hash)) {
            app(DriveAuditService::class)->log('public_link_unlock_failed', $item, $type, null, [], 'denied');
            if ($request->expectsJson()) {
                return response()->json(['message' => 'Incorrect passcode.'], 422);
            }

            return back()->withErrors(['passcode' => 'Incorrect passcode.']);
        }

        if ($request->hasSession()) {
            $request->session()->put("drive_share_unlocked_{$token}", true);
        }
        app(DriveAuditService::class)->log('public_link_unlocked', $item, $type, null);

        if ($request->expectsJson()) {
            return response()->json(['unlocked' => true]);
        }

        return redirect()->route('di.share.show', ['token' => $token]);
    }

    public function download(Request $request, string $token): StreamedResponse|HttpResponse
    {
        [$type, $item] = $this->findByShareToken($token);
        $this->authorizeTokenAccess($request, $type, $item, true);

        if (! $request->user()) {
            $item->increment('share_link_downloads_count');
            app(DriveAuditService::class)->log('public_link_download', $item, $type, null, [
                'downloads_count' => (int) $item->fresh()->share_link_downloads_count,
            ]);
        }

        if ($type === DrivePermissionResolver::TYPE_DOCUMENT) {
            $revision = $item->currentRevision;
            if (! $revision) {
                abort(404, 'Document file version not found.');
            }
            return $this->versionService->streamFile($revision, true);
        }

        if ($type === DrivePermissionResolver::TYPE_WORD) {
            if (($item->encryption_mode ?? '') === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                abort(403, 'Encrypted documents cannot be downloaded via public link.');
            }
            $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $item->title) . '.docx';
            $onlyOffice = app(OnlyOfficeDocumentService::class);
            $binary = ! empty($item->onlyoffice_file_path) && $onlyOffice->canUseForWord($item)
                ? $onlyOffice->readWordBinary($item)
                : $this->wordService->buildDocxBinary($item);

            return response($binary, 200, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Content-Disposition' => 'attachment; filename="' . $filename . '"',
                'Content-Length' => (string) strlen($binary),
            ]);
        }

        if ($type === DrivePermissionResolver::TYPE_SHEET) {
            if (($item->encryption_mode ?? '') === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
                abort(403, 'Encrypted sheets cannot be downloaded via public link.');
            }
            $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $item->title ?: 'sheet') . '.xlsx';
            $binary = app(OnlyOfficeDocumentService::class)->readSheetBinary($item);

            return response($binary, 200, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition' => 'attachment; filename="' . $filename . '"',
                'Content-Length' => (string) strlen($binary),
            ]);
        }

        abort(404, 'Cannot download a folder directly.');
    }

    protected function authorizeTokenAccess(Request $request, string $type, Model $item, bool $download): void
    {
        $isExport = $download && in_array($type, [DrivePermissionResolver::TYPE_WORD, DrivePermissionResolver::TYPE_SHEET], true);
        $user = $request->user();
        if ($user) {
            $access = $this->resolver->resolveForUser($user, $item, $type);
            $ok = $download
                ? ($isExport ? $access['can_export'] : $access['can_download'])
                : $access['can_view'];
            if ($ok) {
                return;
            }
            abort(403, 'You do not have permission to access this file.');
        }

        $public = $this->resolver->resolveForPublicLink($item, $type);
        $passcodeOk = empty($public['has_passcode']) || $this->isPasscodeUnlocked($request, (string) ($item->share_token ?? ''));
        $ok = $public['allowed'] && $passcodeOk && (! $download || ($isExport ? $public['can_export'] : $public['can_download']));
        if (! $ok) {
            app(DriveAuditService::class)->log('public_link_blocked', $item, $type, null, [
                'reason' => ! $passcodeOk ? 'passcode_required' : ($public['block_reason'] ?? 'restricted'),
                'download' => $download,
            ], 'denied');
            abort(403, 'This link does not allow this action.');
        }
    }

    protected function isPasscodeUnlocked(Request $request, string $token): bool
    {
        if ($token === '' || ! $request->hasSession()) {
            return false;
        }

        return (bool) $request->session()->get("drive_share_unlocked_{$token}", false);
    }

    /**
     * @return array{0: string, 1: Model}
     */
    protected function findByShareToken(string $token): array
    {
        if ($doc = CompanyDocument::with('currentRevision')->where('share_token', $token)->first()) {
            return [DrivePermissionResolver::TYPE_DOCUMENT, $doc];
        }
        if ($folder = CompanyDocumentFolder::where('share_token', $token)->first()) {
            return [DrivePermissionResolver::TYPE_FOLDER, $folder];
        }
        if ($sheet = CompanyKnowledgeSheet::where('share_token', $token)->first()) {
            return [DrivePermissionResolver::TYPE_SHEET, $sheet];
        }
        if ($word = CompanyWordDocument::where('share_token', $token)->first()) {
            return [DrivePermissionResolver::TYPE_WORD, $word];
        }

        abort(404, 'Shared link not found.');
    }

    protected function internalUrl(string $type, Model $item): string
    {
        return match ($type) {
            DrivePermissionResolver::TYPE_FOLDER => url("/document-intelligence?folder={$item->id}"),
            DrivePermissionResolver::TYPE_DOCUMENT => url("/document-intelligence/{$item->uuid}"),
            DrivePermissionResolver::TYPE_SHEET => url("/document-intelligence/sheets/{$item->uuid}"),
            DrivePermissionResolver::TYPE_WORD => url("/document-intelligence/docs/{$item->uuid}"),
            default => url('/document-intelligence'),
        };
    }

    protected function itemTitle(string $type, Model $item): string
    {
        return $type === DrivePermissionResolver::TYPE_FOLDER
            ? (string) $item->name
            : (string) $item->title;
    }
}
