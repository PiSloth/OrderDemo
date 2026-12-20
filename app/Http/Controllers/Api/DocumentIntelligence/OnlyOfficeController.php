<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService;
use App\DocumentIntelligence\OnlyOffice\OnlyOfficeJwtService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\Sheets\SheetPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;
use Throwable;

class OnlyOfficeController extends Controller
{
    public function __construct(
        protected OnlyOfficeDocumentService $onlyOfficeService,
        protected OnlyOfficeJwtService $jwtService,
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $wordPermissions,
        protected KnowledgeSheetService $sheetService,
        protected SheetPermissionService $sheetPermissions,
        protected DocumentService $documentService,
        protected DocumentPermissionService $documentPermissions,
        protected DrivePermissionResolver $permissionResolver,
    ) {}

    /**
     * Authenticated endpoint: return DocsAPI.DocEditor config for a Live Doc or Live Sheet.
     */
    public function config(Request $request, string $type, string $uuid): JsonResponse
    {
        if (! $this->onlyOfficeService->isEnabled()) {
            return response()->json([
                'enabled' => false,
                'message' => 'OnlyOffice integration is currently disabled.',
            ], 200);
        }

        $user = $request->user();

        if ($type === OnlyOfficeDocumentService::TYPE_WORD) {
            $doc = $this->wordService->findByUuidOrFail($uuid);

            if (! $this->wordPermissions->canView($user, $doc)) {
                abort(403, 'You do not have permission to view this Word document.');
            }

            if (! $this->onlyOfficeService->canUseForWord($doc)) {
                return response()->json([
                    'enabled' => false,
                    'reason' => 'e2ee',
                    'message' => 'Password-encrypted (E2EE) documents use the browser-only editor.',
                ], 200);
            }

            $access = $this->permissionResolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD);
            if (! empty($access['require_reauth']) && ! app(DrivePolicyService::class)->isReauthValid()) {
                return response()->json(['message' => 'Password verification required.', 'requires_reauth' => true], 423);
            }
            $canEdit = (bool) $access['can_edit'];
            $canComment = (bool) $access['can_comment'];
            $canDownload = (bool) $access['can_download'];
            $granular = [
                'export' => (bool) $access['can_export'],
                'print' => (bool) $access['can_print'],
                'copy' => (bool) $access['can_copy'],
                'chat' => (bool) $access['can_chat'],
                'review' => (bool) $access['can_review'],
                'fill_forms' => (bool) $access['can_fill_forms'],
                'modify_filter' => (bool) $access['can_modify_filter'],
            ];
            $config = $this->onlyOfficeService->buildWordEditorConfig($doc, $user, $canEdit, $canDownload, $canComment, $granular);

            return response()->json([
                'enabled' => true,
                'documentServerUrl' => $this->onlyOfficeService->documentServerUrl(),
                'revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)),
                'updated_at' => $doc->updated_at?->toISOString(),
                'config' => $config,
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_SHEET) {
            $sheet = $this->sheetService->findByUuidOrFail($uuid);

            if (! $this->sheetPermissions->canView($user, $sheet)) {
                abort(403, 'You do not have permission to view this knowledge sheet.');
            }

            if (! $this->onlyOfficeService->canUseForSheet($sheet)) {
                return response()->json([
                    'enabled' => false,
                    'reason' => 'e2ee',
                    'message' => 'Password-encrypted (E2EE) sheets use the browser-only editor.',
                ], 200);
            }

            $access = $this->permissionResolver->resolveForUser($user, $sheet, DrivePermissionResolver::TYPE_SHEET);
            if (! empty($access['require_reauth']) && ! app(DrivePolicyService::class)->isReauthValid()) {
                return response()->json(['message' => 'Password verification required.', 'requires_reauth' => true], 423);
            }
            $canEdit = (bool) $access['can_edit'];
            $canComment = (bool) $access['can_comment'];
            $canDownload = (bool) $access['can_download'];
            $granular = [
                'export' => (bool) $access['can_export'],
                'print' => (bool) $access['can_print'],
                'copy' => (bool) $access['can_copy'],
                'chat' => (bool) $access['can_chat'],
                'review' => (bool) $access['can_review'],
                'fill_forms' => (bool) $access['can_fill_forms'],
                'modify_filter' => (bool) $access['can_modify_filter'],
            ];
            $config = $this->onlyOfficeService->buildSheetEditorConfig($sheet, $user, $canEdit, $canDownload, $canComment, $granular);

            return response()->json([
                'enabled' => true,
                'documentServerUrl' => $this->onlyOfficeService->documentServerUrl(),
                'revision' => max(1, (int) ($sheet->onlyoffice_revision ?? 1)),
                'updated_at' => $sheet->updated_at?->toISOString(),
                'config' => $config,
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_DOCUMENT) {
            $doc = $this->documentService->findByUuidOrFail($uuid);

            if (! $this->documentPermissions->canView($user, $doc)) {
                abort(403, 'You do not have permission to view this document.');
            }

            if (! $this->onlyOfficeService->canUseForDocument($doc)) {
                return response()->json([
                    'enabled' => false,
                    'reason' => 'unsupported',
                    'message' => 'This uploaded file type is not supported by OnlyOffice.',
                ], 200);
            }

            $ext = strtolower((string) ($doc->currentRevision?->file_extension ?? ''));
            $liveEditOn = (bool) $doc->live_edit_enabled && $this->onlyOfficeService->canEditDocumentExtension($ext);
            $access = $this->permissionResolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_DOCUMENT);
            if (! empty($access['require_reauth']) && ! app(DrivePolicyService::class)->isReauthValid()) {
                return response()->json(['message' => 'Password verification required.', 'requires_reauth' => true], 423);
            }
            $canEdit = (bool) $access['can_manage'] && $liveEditOn;
            $canComment = (bool) $access['can_comment'] && $liveEditOn;
            $canDownload = (bool) $access['can_download'];
            $granular = [
                'export' => (bool) $access['can_export'],
                'print' => (bool) $access['can_print'],
                'copy' => (bool) $access['can_copy'],
                'chat' => (bool) $access['can_chat'],
                'review' => $liveEditOn && (bool) $access['can_review'],
                'fill_forms' => $liveEditOn && (bool) $access['can_fill_forms'],
                'modify_filter' => (bool) $access['can_modify_filter'],
            ];
            $config = $this->onlyOfficeService->buildUploadedDocumentEditorConfig($doc, $user, $canEdit, $canDownload, $canComment, $granular);

            $docVersion = max(1, (int) ($doc->currentRevision?->version ?? 1));
            $ooRevision = max(1, (int) ($doc->onlyoffice_revision ?? 1));

            return response()->json([
                'enabled' => true,
                'documentServerUrl' => $this->onlyOfficeService->documentServerUrl(),
                'revision' => "{$docVersion}.{$ooRevision}",
                'updated_at' => $doc->updated_at?->toISOString(),
                'config' => $config,
            ]);
        }

        abort(404, 'Unsupported OnlyOffice document type.');
    }

    /**
     * Lightweight polling endpoint for View-Only users to detect newly saved revisions.
     */
    public function status(Request $request, string $type, string $uuid): JsonResponse
    {
        $user = $request->user();

        if ($type === OnlyOfficeDocumentService::TYPE_WORD) {
            $doc = $this->wordService->findByUuidOrFail($uuid);
            if (! $this->wordPermissions->canView($user, $doc)) {
                abort(403);
            }

            return response()->json([
                'revision' => max(1, (int) ($doc->onlyoffice_revision ?? 1)),
                'updated_at' => $doc->updated_at?->toISOString(),
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_SHEET) {
            $sheet = $this->sheetService->findByUuidOrFail($uuid);
            if (! $this->sheetPermissions->canView($user, $sheet)) {
                abort(403);
            }

            return response()->json([
                'revision' => max(1, (int) ($sheet->onlyoffice_revision ?? 1)),
                'updated_at' => $sheet->updated_at?->toISOString(),
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_DOCUMENT) {
            $doc = $this->documentService->findByUuidOrFail($uuid);
            if (! $this->documentPermissions->canView($user, $doc)) {
                abort(403);
            }

            $docVersion = max(1, (int) ($doc->currentRevision?->version ?? 1));
            $ooRevision = max(1, (int) ($doc->onlyoffice_revision ?? 1));

            return response()->json([
                'revision' => "{$docVersion}.{$ooRevision}",
                'updated_at' => $doc->updated_at?->toISOString(),
            ]);
        }

        abort(404);
    }

    /**
     * Server-to-server signed endpoint: stream the .docx or .xlsx binary to OnlyOffice Document Server.
     */
    public function file(Request $request, string $type, string $uuid): Response
    {
        if (! $request->hasValidRelativeSignature()) {
            abort(403, 'Invalid or expired OnlyOffice file download signature.');
        }

        // If JWT is configured and OnlyOffice sent an Authorization header, verify it as well
        if ($this->jwtService->isConfigured() && $request->hasHeader($this->jwtService->headerName())) {
            if ($this->jwtService->verifyFromRequest($request) === null) {
                abort(403, 'Invalid OnlyOffice JWT signature.');
            }
        }

        if ($type === OnlyOfficeDocumentService::TYPE_WORD) {
            $doc = $this->wordService->findByUuidOrFail($uuid);
            abort_unless($this->onlyOfficeService->canUseForWord($doc), 422, 'Document cannot be opened in OnlyOffice.');

            $binary = $this->onlyOfficeService->readWordBinary($doc);
            $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title ?: 'document') . '.docx';

            return response($binary, 200, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Content-Disposition' => 'inline; filename="' . $filename . '"',
                'Content-Length' => (string) strlen($binary),
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_SHEET) {
            $sheet = $this->sheetService->findByUuidOrFail($uuid);
            abort_unless($this->onlyOfficeService->canUseForSheet($sheet), 422, 'Sheet cannot be opened in OnlyOffice.');

            $binary = $this->onlyOfficeService->readSheetBinary($sheet);
            $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $sheet->title ?: 'sheet') . '.xlsx';

            return response($binary, 200, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition' => 'inline; filename="' . $filename . '"',
                'Content-Length' => (string) strlen($binary),
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
            ]);
        }

        if ($type === OnlyOfficeDocumentService::TYPE_DOCUMENT) {
            $doc = $this->documentService->findByUuidOrFail($uuid);
            abort_unless($this->onlyOfficeService->canUseForDocument($doc), 422, 'Uploaded file cannot be opened in OnlyOffice.');

            $fileData = $this->onlyOfficeService->readUploadedDocumentFile($doc);
            $safeFilename = addslashes($fileData['filename']);

            return response($fileData['binary'], 200, [
                'Content-Type' => $fileData['mime'],
                'Content-Disposition' => 'inline; filename="' . $safeFilename . '"',
                'Content-Length' => (string) strlen($fileData['binary']),
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
            ]);
        }

        abort(404, 'Unsupported OnlyOffice document type.');
    }

    /**
     * Server-to-server signed callback endpoint called by OnlyOffice Document Server on save events.
     * Must return {"error": 0} on success so OnlyOffice marks the document as saved.
     */
    public function callback(Request $request, string $type, string $uuid): JsonResponse
    {
        if (! $request->hasValidRelativeSignature()) {
            Log::warning('OnlyOffice callback rejected: invalid URL signature', [
                'type' => $type,
                'uuid' => $uuid,
            ]);

            return response()->json(['error' => 1, 'message' => 'Invalid signature'], 403);
        }

        $payload = $request->all();

        if ($this->jwtService->isConfigured()) {
            $verified = $this->jwtService->verifyFromRequest($request);
            if ($verified === null) {
                Log::warning('OnlyOffice callback rejected: invalid or missing JWT', [
                    'type' => $type,
                    'uuid' => $uuid,
                ]);

                return response()->json(['error' => 1, 'message' => 'Invalid JWT'], 403);
            }
            $payload = array_merge($payload, $verified);
        }

        $status = (int) ($payload['status'] ?? 0);

        Log::info('OnlyOffice callback received', [
            'type' => $type,
            'uuid' => $uuid,
            'status' => $status,
            'has_url' => ! empty($payload['url']),
        ]);

        // Status 2 = ready for saving (all users closed), Status 6 = force save while editing
        if (in_array($status, [2, 6], true)) {
            $downloadUrl = (string) ($payload['url'] ?? '');
            if ($downloadUrl === '') {
                Log::error('OnlyOffice callback missing download url', [
                    'type' => $type,
                    'uuid' => $uuid,
                    'status' => $status,
                ]);

                return response()->json(['error' => 1, 'message' => 'Missing download url'], 422);
            }

            $actorUserId = null;
            if (! empty($payload['users']) && is_array($payload['users'])) {
                $firstUser = $payload['users'][0] ?? null;
                if (is_numeric($firstUser)) {
                    $actorUserId = (int) $firstUser;
                }
            } elseif (! empty($payload['actions'][0]['userid']) && is_numeric($payload['actions'][0]['userid'])) {
                $actorUserId = (int) $payload['actions'][0]['userid'];
            }

            try {
                $isForceSave = ($status === 6);

                if ($type === OnlyOfficeDocumentService::TYPE_WORD) {
                    $doc = $this->wordService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->saveWordFromCallback($doc, $downloadUrl, $actorUserId, $isForceSave);
                } elseif ($type === OnlyOfficeDocumentService::TYPE_SHEET) {
                    $sheet = $this->sheetService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->saveSheetFromCallback($sheet, $downloadUrl, $actorUserId, $isForceSave);
                } elseif ($type === OnlyOfficeDocumentService::TYPE_DOCUMENT) {
                    $doc = $this->documentService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->saveDocumentFromCallback($doc, $downloadUrl, $actorUserId, $isForceSave);
                } else {
                    return response()->json(['error' => 1, 'message' => 'Unsupported type'], 404);
                }
            } catch (Throwable $e) {
                Log::error('OnlyOffice callback save failed', [
                    'type' => $type,
                    'uuid' => $uuid,
                    'status' => $status,
                    'error' => $e->getMessage(),
                ]);

                return response()->json(['error' => 1, 'message' => 'Failed to save document'], 500);
            }
        }

        // Status 4 = all users closed with no unsaved changes since last force-save (status 6).
        // Bump revision so the next open always gets a fresh document.key and never hits stale OnlyOffice cache.
        if ($status === 4) {
            try {
                if ($type === OnlyOfficeDocumentService::TYPE_WORD) {
                    $doc = $this->wordService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->bumpWordRevision($doc);
                } elseif ($type === OnlyOfficeDocumentService::TYPE_SHEET) {
                    $sheet = $this->sheetService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->bumpSheetRevision($sheet);
                } elseif ($type === OnlyOfficeDocumentService::TYPE_DOCUMENT) {
                    $doc = $this->documentService->findByUuidOrFail($uuid);
                    $this->onlyOfficeService->bumpDocumentRevision($doc);
                }
            } catch (Throwable $e) {
                Log::warning('OnlyOffice status=4 revision bump skipped', [
                    'type' => $type,
                    'uuid' => $uuid,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return response()->json(['error' => 0]);
    }
}
