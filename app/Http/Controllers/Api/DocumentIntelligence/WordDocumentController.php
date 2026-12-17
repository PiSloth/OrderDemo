<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\SharedAvatarBuilder;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class WordDocumentController extends Controller
{
    public function __construct(
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $docs = $this->wordService->listForUser($user, $request->only([
            'search', 'folder_id', 'department_id', 'scope',
        ]));
        $lookups = $this->avatarBuilder->preloadLookups($docs);

        return response()->json([
            'data' => $docs->map(fn (CompanyWordDocument $d): array => $this->serializeDoc($d, $user, false, $lookups))->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canCreate($user)) {
            abort(403, 'You do not have permission to create Word documents.');
        }

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'uuid' => ['nullable', 'uuid'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
            'template' => ['nullable', 'string', 'in:blank,meeting,sop,proposal'],
            'content_html' => ['nullable', 'string'],
            'word_count' => ['nullable', 'integer', 'min:0'],
            'is_encrypted' => ['nullable', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'encryption_metadata' => ['nullable', 'array'],
        ]);

        try {
            $doc = $this->wordService->create($user, $validated);

            return response()->json([
                'data' => $this->serializeDoc($doc, $user, true),
            ], 201);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    public function show(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this Word document.');
        }

        try {
            return response()->json([
                'data' => $this->serializeDoc($doc, $user, true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    public function autoSave(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canEdit($user, $doc)) {
            abort(403, 'You do not have permission to edit this Word document.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['sometimes', 'nullable', 'integer', 'exists:company_document_folders,id'],
            'content_html' => ['sometimes', 'string'],
            'word_count' => ['sometimes', 'integer', 'min:0'],
        ]);

        try {
            $updated = $this->wordService->autoSave($doc, $user, $validated);

            return response()->json([
                'message' => 'Saved.',
                'saved_at' => now()->toISOString(),
                'data' => $this->serializeDoc($updated, $user, true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json(['message' => $e->safeUserMessage()], 422);
        }
    }

    public function syncPermissions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canShare($user, $doc)) {
            abort(403, 'Only the document creator can share or change access permissions.');
        }

        $validated = $request->validate([
            'visibility' => ['sometimes', 'string', 'in:company,department,restricted'],
            'grants' => ['present', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.can_view' => ['boolean'],
            'grants.*.can_edit' => ['boolean'],
            'grants.*.can_download' => ['boolean'],
            'grants.*.can_manage' => ['boolean'],
        ]);

        if (isset($validated['visibility'])) {
            $doc->forceFill([
                'visibility' => $validated['visibility'],
                'updated_by' => $user->id,
            ])->save();
        }

        $this->permissionService->syncPermissions($doc, $validated['grants'] ?? [], $user);

        return response()->json([
            'message' => 'Document permissions updated.',
            'data' => $this->serializeDoc($this->wordService->findByUuidOrFail($uuid), $user, true),
        ]);
    }

    public function destroy(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canDelete($user, $doc)) {
            abort(403, 'You can only delete Word documents that you created.');
        }

        $doc->forceFill(['updated_by' => $user->id])->save();
        $doc->delete();

        return response()->json([
            'message' => 'Word document moved to Bin.',
        ]);
    }

    public function exportDocx(Request $request, string $uuid): Response|JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canDownload($user, $doc)) {
            abort(403, 'You do not have download permission for this document.');
        }

        if ($doc->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return response()->json([
                'message' => 'Password-encrypted documents cannot be exported server-side. Unlock the document in your browser to print or export.',
            ], 422);
        }

        $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title) . '.docx';
        $binary = $this->wordService->buildDocxBinary($doc);

        return response($binary, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
            'Content-Length' => (string) strlen($binary),
        ]);
    }

    public function updateEncryption(Request $request, string $uuid): JsonResponse
    {
        $doc = $this->wordService->findByUuidOrFail($uuid);
        abort_unless($this->permissionService->canManage($request->user(), $doc), 403, 'Only owners or managers can change document encryption.');

        $validated = $request->validate([
            'is_encrypted' => ['required', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'content_html' => ['nullable', 'string'],
            'encryption_metadata' => ['nullable', 'array'],
            'confirmed' => ['nullable', 'boolean'],
            'word_count' => ['nullable', 'integer', 'min:0'],
        ]);

        try {
            $updated = $this->wordService->setEncryption(
                doc: $doc,
                user: $request->user(),
                encrypt: (bool) $validated['is_encrypted'],
                targetMode: $validated['encryption_mode'] ?? null,
                submittedHtml: $validated['content_html'] ?? null,
                encryptionMetadata: $validated['encryption_metadata'] ?? null,
                confirmed: (bool) ($validated['confirmed'] ?? false),
                wordCount: isset($validated['word_count']) ? (int) $validated['word_count'] : null,
            );

            return response()->json([
                'data' => $this->serializeDoc($updated, $request->user(), detailed: true),
            ]);
        } catch (EncryptionException $e) {
            return response()->json([
                'message' => $e->safeUserMessage(),
            ], 422);
        }
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializeDoc(CompanyWordDocument $doc, $user, bool $detailed = false, array $lookups = []): array
    {
        $base = [
            'uuid' => $doc->uuid,
            'title' => $doc->title,
            'description' => $doc->description,
            'visibility' => $doc->visibility,
            'status' => $doc->status,
            'word_count' => (int) ($doc->word_count ?? 0),
            'is_encrypted' => (bool) $doc->is_encrypted,
            'encryption_mode' => (string) ($doc->encryption_mode ?? 'none'),
            'encryption_metadata' => $doc->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE
                ? $doc->encryption_metadata
                : null,
            'ai_enabled' => (bool) $doc->ai_enabled,
            'shared_avatars' => $this->avatarBuilder->buildForItem($doc, $lookups),
            'department' => $doc->department ? ['id' => $doc->department->id, 'name' => $doc->department->name] : null,
            'folder' => $doc->folder ? ['id' => $doc->folder->id, 'uuid' => $doc->folder->uuid, 'name' => $doc->folder->name] : null,
            'owner' => $doc->owner ? ['id' => $doc->owner->id, 'name' => $doc->owner->name] : null,
            'can' => [
                'view' => $this->permissionService->canView($user, $doc),
                'edit' => $this->permissionService->canEdit($user, $doc),
                'download' => $this->permissionService->canDownload($user, $doc),
                'manage' => $this->permissionService->canManage($user, $doc),
                'share' => $this->permissionService->canShare($user, $doc),
                'delete' => $this->permissionService->canDelete($user, $doc),
            ],
            'updated_at' => $doc->updated_at?->toISOString(),
        ];

        if ($detailed) {
            $base['content_html'] = $this->wordService->decryptHtml($doc);
            $base['activities'] = $doc->activities->take(40)->map(static fn ($a): array => [
                'id' => $a->id,
                'user_name' => $a->user?->name ?? 'System',
                'action' => $a->action,
                'summary' => $a->summary,
                'created_at' => $a->created_at?->toISOString(),
            ])->values()->all();

            if ($base['can']['manage']) {
                $base['permissions'] = $doc->permissions->map(static fn ($p): array => [
                    'id' => $p->id,
                    'grantee_type' => $p->grantee_type,
                    'grantee_id' => $p->grantee_id,
                    'can_view' => (bool) $p->can_view,
                    'can_edit' => (bool) $p->can_edit,
                    'can_download' => (bool) $p->can_download,
                    'can_manage' => (bool) $p->can_manage,
                    'granted_by_name' => $p->grantedBy?->name ?? 'System',
                    'created_at' => $p->created_at?->toISOString(),
                    'updated_at' => $p->updated_at?->toISOString(),
                ])->values()->all();
            }
        }

        return $base;
    }
}
