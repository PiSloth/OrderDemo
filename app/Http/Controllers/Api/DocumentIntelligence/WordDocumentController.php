<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentFolderService;
use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\DocumentIntelligence\SharedAvatarBuilder;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Security\Encryption\DTOs\EncryptionMetadata;
use App\Security\Encryption\Exceptions\EncryptionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class WordDocumentController extends Controller
{
    public function __construct(
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
        protected DocumentFolderService $folderService,
        protected DrivePermissionResolver $permissionResolver,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $docs = $this->wordService->listForUser($user, $request->only([
            'search', 'folder_id', 'root_only', 'department_id', 'scope',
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
            'general_access' => ['nullable', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['nullable', 'string', 'in:viewer,commenter,editor'],
            'limited_access' => ['nullable', 'boolean'],
            'template' => ['nullable', 'string', 'in:blank,meeting,sop,proposal'],
            'content_html' => ['nullable', 'string'],
            'word_count' => ['nullable', 'integer', 'min:0'],
            'is_encrypted' => ['nullable', 'boolean'],
            'encryption_mode' => ['nullable', 'string', 'in:none,server_aes_256_gcm,client_passphrase_e2ee'],
            'encryption_metadata' => ['nullable', 'array'],
        ]);

        if (! empty($validated['folder_id'])) {
            $targetFolder = CompanyDocumentFolder::find($validated['folder_id']);
            if ($targetFolder && ! $this->folderService->canEdit($user, $targetFolder)) {
                abort(403, 'You need Editor access to create documents inside this folder.');
            }
        }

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
        $access = $this->permissionResolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD);

        if (! $access['can_view']) {
            app(DriveAuditService::class)->log('access_denied', $doc, DrivePermissionResolver::TYPE_WORD, $user, [], 'denied');
            abort(403, 'You do not have permission to view this Word document.');
        }

        if (! empty($access['require_reauth']) && ! app(DrivePolicyService::class)->isReauthValid()) {
            return response()->json([
                'message' => 'Password verification required.',
                'requires_reauth' => true,
                'sensitivity_label' => $access['sensitivity_label'] ?? null,
                'title' => $doc->title,
            ], 423);
        }

        app(DriveAuditService::class)->log('view', $doc, DrivePermissionResolver::TYPE_WORD, $user);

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
        $access = $this->permissionResolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD);

        if (! empty($access['is_locked'])) {
            return response()->json(['message' => 'This document is locked and cannot be edited until unlocked.'], 423);
        }

        if (! $access['can_edit']) {
            abort(403, 'You do not have edit permission for this Word document.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['sometimes', 'nullable', 'integer', 'exists:company_document_folders,id'],
            'content_html' => ['sometimes', 'string'],
            'word_count' => ['sometimes', 'integer', 'min:0'],
        ]);

        if (array_key_exists('folder_id', $validated) && (int) ($validated['folder_id'] ?? 0) !== (int) ($doc->folder_id ?? 0) && ! empty($validated['folder_id'])) {
            $targetFolder = CompanyDocumentFolder::find($validated['folder_id']);
            if ($targetFolder && ! $this->folderService->canEdit($user, $targetFolder)) {
                abort(403, 'You need Editor access to move documents into that folder.');
            }
        }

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
            'general_access' => ['sometimes', 'string', 'in:restricted,department,organization,anyone_with_link'],
            'general_access_role' => ['sometimes', 'string', 'in:viewer,commenter,editor'],
            'department_id' => ['sometimes', 'nullable', 'integer', 'exists:departments,id'],
            'limited_access' => ['sometimes', 'boolean'],
            'security_controls' => ['sometimes', 'nullable', 'array'],
            'grants' => ['present', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.role' => ['sometimes', 'string', 'in:viewer,commenter,editor'],
            'grants.*.action_permissions' => ['sometimes', 'nullable', 'array'],
            'grants.*.expires_at' => ['sometimes', 'nullable', 'date'],
            'grants.*.can_view' => ['boolean'],
            'grants.*.can_edit' => ['boolean'],
            'grants.*.can_download' => ['boolean'],
            'grants.*.can_manage' => ['boolean'],
            'editors_can_share' => ['sometimes', 'boolean'],
            'share_link_expires_at' => ['sometimes', 'nullable', 'date'],
            'share_link_passcode' => ['sometimes', 'nullable', 'string', 'max:64'],
            'clear_share_link_passcode' => ['sometimes', 'boolean'],
            'share_link_max_views' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'share_link_max_downloads' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'allowed_branch_ids' => ['sometimes', 'nullable', 'array'],
            'allowed_branch_ids.*' => ['integer', 'min:1'],
            'allowed_ip_cidrs' => ['sometimes', 'nullable'],
            'sensitivity_label' => ['sometimes', 'nullable', 'string', 'in:public,internal,confidential,strictly_confidential'],
            'watermark_enabled' => ['sometimes', 'nullable', 'boolean'],
            'require_reauth' => ['sometimes', 'boolean'],
            'access_removals' => ['sometimes', 'array'],
            'access_removals.*.grantee_type' => ['required', 'string', 'in:user,department,role,general_access'],
            'access_removals.*.grantee_id' => ['nullable', 'integer', 'min:0'],
        ]);

        $docUpdates = [];
        if (isset($validated['general_access'])) {
            $docUpdates['general_access'] = $validated['general_access'];
            $docUpdates['visibility'] = CompanyWordDocument::generalAccessToVisibility($validated['general_access']);
        } elseif (isset($validated['visibility'])) {
            $docUpdates['visibility'] = $validated['visibility'];
            $docUpdates['general_access'] = CompanyWordDocument::visibilityToGeneralAccess($validated['visibility']);
        }
        if (isset($validated['general_access_role'])) {
            $docUpdates['general_access_role'] = $validated['general_access_role'];
        }
        if (array_key_exists('department_id', $validated)) {
            $docUpdates['department_id'] = $validated['department_id'];
        }
        if (array_key_exists('limited_access', $validated)) {
            $docUpdates['limited_access'] = (bool) $validated['limited_access'];
        }
        if (array_key_exists('security_controls', $validated)) {
            $docUpdates['security_controls'] = is_array($validated['security_controls'])
                ? DrivePermissionResolver::sanitizeSecurityControls($validated['security_controls'])
                : null;
        }
        $effectiveGa = $docUpdates['general_access'] ?? $this->permissionResolver->effectiveGeneralAccess($doc);
        $effectiveDeptId = array_key_exists('department_id', $docUpdates) ? ($docUpdates['department_id'] ? (int) $docUpdates['department_id'] : null) : ($doc->department_id ? (int) $doc->department_id : null);
        $gov = app(DrivePolicyService::class)->extractGovernanceUpdates($validated, $doc, $effectiveGa, $effectiveDeptId);
        if ($gov['errors'] !== []) {
            return response()->json(['message' => implode(' ', $gov['errors'])], 422);
        }
        $docUpdates = array_merge($docUpdates, $gov['updates']);

        if ($docUpdates !== []) {
            $docUpdates['updated_by'] = $user->id;
            $doc->forceFill($docUpdates)->save();
        }

        $this->permissionService->syncPermissions(
            $doc,
            $validated['grants'] ?? [],
            $user,
            array_key_exists('access_removals', $validated) ? $validated['access_removals'] : null,
        );
        app(DriveAuditService::class)->log('share_updated', $doc, DrivePermissionResolver::TYPE_WORD, $user);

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

        if (! $this->permissionService->canExport($user, $doc)) {
            app(DriveAuditService::class)->log('access_denied', $doc, DrivePermissionResolver::TYPE_WORD, $user, ['action' => 'export'], 'denied');
            abort(403, 'You do not have export permission for this document.');
        }
        app(DriveAuditService::class)->log('export', $doc, DrivePermissionResolver::TYPE_WORD, $user);

        if ($doc->encryption_mode === EncryptionMetadata::MODE_CLIENT_PASSPHRASE_E2EE) {
            return response()->json([
                'message' => 'Password-encrypted documents cannot be exported server-side. Unlock the document in your browser to print or export.',
            ], 422);
        }

        $filename = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title) . '.docx';
        $onlyOffice = app(\App\DocumentIntelligence\OnlyOffice\OnlyOfficeDocumentService::class);
        $binary = ! empty($doc->onlyoffice_file_path) && $onlyOffice->canUseForWord($doc)
            ? $onlyOffice->readWordBinary($doc)
            : $this->wordService->buildDocxBinary($doc);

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

    public function questions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this Word document.');
        }

        abort_unless(
            $user->can('test-question.view') || $this->permissionService->canManage($user, $doc),
            403,
            'Unauthorized to view test questions.'
        );

        $questions = $doc->questions()
            ->with(['options', 'creator:id,name', 'updater:id,name'])
            ->orderBy('sort_order')
            ->get();

        return response()->json([
            'word_document_id' => $doc->id,
            'uuid' => $doc->uuid,
            'title' => $doc->title,
            'questions' => $questions,
        ]);
    }

    public function syncQuestions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->wordService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to access this Word document.');
        }

        abort_unless(
            $user->can('test-question.create') || $user->can('test-question.update'),
            403,
            'Unauthorized to modify test questions.'
        );

        $validated = $request->validate([
            'questions' => ['present', 'array'],
            'questions.*.id' => ['nullable'],
            'questions.*.question' => ['required', 'string'],
            'questions.*.question_type' => ['required', 'string', 'in:MULTIPLE_CHOICE,TRUE_FALSE,MULTI_SELECT'],
            'questions.*.marks' => ['required', 'numeric', 'min:0.1'],
            'questions.*.document_section_reference' => ['nullable', 'string', 'max:255'],
            'questions.*.options' => ['required', 'array', 'min:2'],
            'questions.*.options.*.id' => ['nullable'],
            'questions.*.options.*.answer' => ['required', 'string'],
            'questions.*.options.*.is_correct' => ['required', 'boolean'],
        ]);

        foreach ($validated['questions'] as $qData) {
            $hasCorrect = collect($qData['options'])->contains(fn ($opt) => ! empty($opt['is_correct']));
            if (! $hasCorrect) {
                return response()->json([
                    'message' => 'Every question must have at least one marked correct answer.',
                ], 422);
            }
        }

        DB::transaction(function () use ($doc, $validated, $user): void {
            $existingQuestionIds = [];

            foreach ($validated['questions'] as $qIndex => $qData) {
                $questionId = ! empty($qData['id']) && is_numeric($qData['id']) ? (int) $qData['id'] : null;

                $question = $questionId ? TestQuestion::find($questionId) : null;
                if (! $question || (int) $question->word_document_id !== (int) $doc->id) {
                    $question = new TestQuestion([
                        'word_document_id' => $doc->id,
                        'scope' => 'document',
                        'created_by' => $user->id,
                    ]);
                }

                $question->question = $qData['question'];
                $question->question_type = $qData['question_type'];
                $question->marks = $qData['marks'];
                $question->document_section_reference = $qData['document_section_reference'] ?? null;
                $question->sort_order = $qIndex + 1;
                $question->updated_by = $user->id;
                $question->save();

                $existingQuestionIds[] = $question->id;

                $existingOptionIds = [];
                foreach ($qData['options'] as $oIndex => $oData) {
                    $optionId = ! empty($oData['id']) && is_numeric($oData['id']) ? (int) $oData['id'] : null;

                    $option = $optionId ? TestOption::find($optionId) : null;
                    if (! $option || (int) $option->test_question_id !== (int) $question->id) {
                        $option = new TestOption(['test_question_id' => $question->id]);
                    }

                    $option->answer = $oData['answer'];
                    $option->is_correct = (bool) $oData['is_correct'];
                    $option->sort_order = $oIndex + 1;
                    $option->save();

                    $existingOptionIds[] = $option->id;
                }

                TestOption::where('test_question_id', $question->id)
                    ->whereNotIn('id', $existingOptionIds)
                    ->delete();
            }

            TestQuestion::where('word_document_id', $doc->id)
                ->whereNotIn('id', $existingQuestionIds)
                ->delete();
        });

        return response()->json([
            'message' => 'Live Word test questions synchronized successfully.',
            'questions' => $doc->questions()->with(['options', 'creator:id,name', 'updater:id,name'])->orderBy('sort_order')->get(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializeDoc(CompanyWordDocument $doc, $user, bool $detailed = false, array $lookups = []): array
    {
        $access = $this->permissionResolver->resolveForUser($user, $doc, DrivePermissionResolver::TYPE_WORD);
        $canManage = (bool) $access['can_manage'];

        $base = [
            'id' => $doc->id,
            'uuid' => $doc->uuid,
            'title' => $doc->title,
            'description' => $doc->description,
            'visibility' => $doc->visibility,
            'general_access' => $this->permissionResolver->effectiveGeneralAccess($doc),
            'general_access_role' => (string) ($doc->general_access_role ?? 'viewer'),
            'limited_access' => (bool) ($doc->limited_access ?? false),
            'security_controls' => $access['security_controls'] ?? DrivePermissionResolver::DEFAULT_SECURITY_CONTROLS,
            'sensitivity_label' => $access['sensitivity_label'] ?? null,
            'is_locked' => (bool) ($access['is_locked'] ?? false),
            'lock_reason' => $access['lock_reason'] ?? null,
            'require_reauth' => (bool) ($access['require_reauth'] ?? false),
            'watermark' => [
                'enabled' => (bool) ($access['watermark_enabled'] ?? false),
                'text' => ! empty($access['watermark_enabled']) ? app(DrivePolicyService::class)->buildWatermarkText($user) : '',
            ],
            'share_url' => $doc->share_token ? url("/drive/share/{$doc->share_token}") : null,
            'effective_role' => $access['role'],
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
                'view' => (bool) $access['can_view'],
                'comment' => (bool) $access['can_comment'],
                'edit' => (bool) $access['can_edit'],
                'download' => (bool) $access['can_download'],
                'export' => (bool) ($access['can_export'] ?? $access['can_download']),
                'print' => (bool) ($access['can_print'] ?? true),
                'copy' => (bool) ($access['can_copy'] ?? true),
                'duplicate' => (bool) ($access['can_duplicate'] ?? true),
                'review' => (bool) ($access['can_review'] ?? $access['can_edit']),
                'fill_forms' => (bool) ($access['can_fill_forms'] ?? $access['can_edit']),
                'modify_filter' => (bool) ($access['can_modify_filter'] ?? true),
                'chat' => (bool) ($access['can_chat'] ?? true),
                'summarize' => (bool) ($access['can_summarize'] ?? true),
                'manage' => $canManage,
                'share' => (bool) $access['can_share'],
                'lock' => (bool) ($access['can_lock'] ?? false),
                'delete' => (bool) $access['can_delete'],
            ],
            'created_at' => $doc->created_at?->toISOString(),
            'updated_at' => $doc->updated_at?->toISOString(),
        ];

        if ($detailed) {
            $base['content_html'] = $this->wordService->decryptHtml($doc);
            $canViewQuestions = $user->can('test-question.view') || $canManage;
            $base['questions'] = $canViewQuestions
                ? $doc->questions()->with(['options', 'creator:id,name', 'updater:id,name'])->orderBy('sort_order')->get()->toArray()
                : [];
            $base['questions_count'] = count($base['questions']);
            $base['activities'] = $doc->activities->take(40)->map(static fn ($a): array => [
                'id' => $a->id,
                'user_name' => $a->user?->name ?? 'System',
                'action' => $a->action,
                'summary' => $a->summary,
                'created_at' => $a->created_at?->toISOString(),
            ])->values()->all();

            if ($base['can']['manage'] || $base['can']['share']) {
                $base['permissions'] = $doc->permissions->map(static fn ($p): array => [
                    'id' => $p->id,
                    'grantee_type' => $p->grantee_type,
                    'grantee_id' => $p->grantee_id,
                    'role' => (string) ($p->role ?? (($p->can_manage || $p->can_edit) ? 'editor' : 'viewer')),
                    'action_permissions' => DrivePermissionResolver::sanitizeActionPermissions(is_array($p->action_permissions ?? null) ? $p->action_permissions : []),
                    'can_view' => (bool) $p->can_view,
                    'can_edit' => (bool) $p->can_edit,
                    'can_download' => (bool) $p->can_download,
                    'can_manage' => (bool) $p->can_manage,
                    'granted_by_name' => $p->grantedBy?->name ?? 'System',
                    'created_at' => $p->created_at?->toISOString(),
                    'updated_at' => $p->updated_at?->toISOString(),
                ])->values()->all();

                $base['permission_state'] = $this->permissionResolver->inspectPermissions(
                    $doc,
                    DrivePermissionResolver::TYPE_WORD,
                    $user
                );
            }
        }

        return $base;
    }
}
