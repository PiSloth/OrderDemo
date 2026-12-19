<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Conversion\HtmlToDocxConverter;
use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\DocumentIntelligence\Documents\DocumentService;
use App\DocumentIntelligence\Documents\DocumentVersionService;
use App\DocumentIntelligence\Jobs\ProcessDocumentVersionJob;
use App\DocumentIntelligence\OnlyOffice\BlankPptxBuilder;
use App\DocumentIntelligence\OnlyOffice\WorkbookToXlsxConverter;
use App\DocumentIntelligence\Preview\DocumentPreviewDataService;
use App\DocumentIntelligence\SharedAvatarBuilder;
use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class DocumentController extends Controller
{
    public function __construct(
        protected DocumentService $documentService,
        protected DocumentVersionService $versionService,
        protected DocumentPermissionService $permissionService,
        protected DocumentPreviewDataService $previewDataService,
        protected KnowledgeSheetService $sheetService,
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $wordPermissionService,
        protected SharedAvatarBuilder $avatarBuilder,
        protected HtmlToDocxConverter $htmlToDocxConverter,
        protected WorkbookToXlsxConverter $xlsxConverter,
        protected BlankPptxBuilder $pptxBuilder,
    ) {}

    public function aiIndexingStatus(Request $request): JsonResponse
    {
        $user = $request->user();

        // 1. All viewable AI-enabled file-based CompanyDocuments
        $docQuery = CompanyDocument::query()
            ->with([
                'department:id,name',
                'currentRevision:id,company_document_id,version,file_extension,indexing_status,indexing_error,indexed_at',
                'revisions' => fn ($q) => $q
                    ->select(['id', 'company_document_id', 'version', 'indexing_status', 'indexed_at'])
                    ->where('indexing_status', CompanyDocumentRevision::INDEXING_COMPLETED)
                    ->orderByDesc('version'),
            ])
            ->where('ai_enabled', true);

        $this->permissionService->scopeViewable($docQuery, $user, false);
        $fileDocs = $docQuery->orderByDesc('updated_at')->get();

        $fileDocsEnabled = $fileDocs->count();
        $fileDocsCompleted = 0;
        $versionMismatchCount = 0;
        $pendingCount = 0;
        $failedCount = 0;
        $notIndexedCount = 0;
        $needsReindex = [];

        foreach ($fileDocs as $doc) {
            $currentRev = $doc->currentRevision;
            $latestIndexedRev = $doc->revisions->first();

            $currentVersion = $currentRev ? (int) $currentRev->version : null;
            $indexedVersion = $latestIndexedRev ? (int) $latestIndexedRev->version : null;
            $status = (string) ($currentRev?->indexing_status ?? CompanyDocumentRevision::INDEXING_SKIPPED);

            $isVersionMismatch = $currentVersion !== null
                && $indexedVersion !== null
                && $indexedVersion < $currentVersion;

            $isUpToDate = $currentRev !== null
                && $status === CompanyDocumentRevision::INDEXING_COMPLETED
                && ! $isVersionMismatch;

            if ($isUpToDate) {
                $fileDocsCompleted++;
                continue;
            }

            if ($isVersionMismatch) {
                $reason = 'version_mismatch';
                $versionMismatchCount++;
            } elseif ($status === CompanyDocumentRevision::INDEXING_FAILED) {
                $reason = 'failed';
                $failedCount++;
            } elseif (in_array($status, [CompanyDocumentRevision::INDEXING_PENDING, CompanyDocumentRevision::INDEXING_PROCESSING], true)) {
                $reason = $status;
                $pendingCount++;
            } else {
                $reason = 'not_indexed';
                $notIndexedCount++;
            }

            $needsReindex[] = [
                'uuid' => (string) $doc->uuid,
                'title' => (string) $doc->title,
                'department' => $doc->department?->name,
                'file_extension' => $currentRev?->file_extension,
                'current_version' => $currentVersion,
                'indexed_version' => $indexedVersion,
                'indexing_status' => $status,
                'indexing_error' => $currentRev?->indexing_error,
                'reason' => $reason,
                'can_manage' => $this->permissionService->canManage($user, $doc),
                'updated_at' => $doc->updated_at?->toISOString(),
            ];
        }

        // 2. All viewable AI-enabled unencrypted Live Word docs (instantly indexed in MySQL content_text)
        $wordQuery = CompanyWordDocument::query()
            ->where('status', '!=', 'archived')
            ->where('ai_enabled', true)
            ->where('is_encrypted', false);
        $this->wordPermissionService->scopeViewable($wordQuery, $user);
        $liveWordEnabled = $wordQuery->count();

        $totalEnabled = $fileDocsEnabled + $liveWordEnabled;
        $completedCount = $fileDocsCompleted + $liveWordEnabled;
        $completionRate = $totalEnabled > 0
            ? round(($completedCount / $totalEnabled) * 100, 1)
            : 100.0;

        return response()->json([
            'data' => [
                'summary' => [
                    'total_enabled' => $totalEnabled,
                    'completed_count' => $completedCount,
                    'completion_rate' => $completionRate,
                    'file_docs_enabled' => $fileDocsEnabled,
                    'file_docs_completed' => $fileDocsCompleted,
                    'live_word_enabled' => $liveWordEnabled,
                    'needs_reindex_count' => count($needsReindex),
                    'version_mismatch_count' => $versionMismatchCount,
                    'pending_count' => $pendingCount,
                    'failed_count' => $failedCount,
                    'not_indexed_count' => $notIndexedCount,
                ],
                'needs_reindex' => $needsReindex,
            ],
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $paginator = $this->documentService->listForUser($user, $request->only([
            'search', 'folder_id', 'root_only', 'department_id', 'category_id', 'status', 'ai_enabled', 'scope',
        ]), (int) $request->integer('per_page', 20));

        $rawItems = $paginator->items();
        $lookups = $this->avatarBuilder->preloadLookups($rawItems);
        $items = collect($rawItems)->map(fn (CompanyDocument $doc): array => $this->serializeDocument($doc, $user, false, $lookups))->values();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canUpload($user)) {
            abort(403, 'You do not have permission to upload documents.');
        }

        $maxKb = (int) config('document_intelligence.max_upload_kb', 20480);
        $allowedExt = implode(',', (array) config('document_intelligence.allowed_extensions', ['pdf', 'docx', 'txt']));

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'file' => ['required', 'file', "max:{$maxKb}", "mimes:{$allowedExt}"],
            'company_document_type_id' => ['nullable', 'integer', 'exists:company_document_types,id'],
            'folder_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'status' => ['nullable', 'string', 'in:draft,review,approved'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
            'ai_enabled' => ['nullable', 'boolean'],
            'effective_date' => ['nullable', 'date'],
            'review_date' => ['nullable', 'date'],
            'change_notes' => ['nullable', 'string', 'max:500'],
        ]);

        // Only managers can publish directly as approved
        if (($validated['status'] ?? null) === CompanyDocument::STATUS_APPROVED && ! $this->permissionService->isGlobalManager($user)) {
            $validated['status'] = CompanyDocument::STATUS_REVIEW;
        }

        $validated['ai_enabled'] = (bool) ($validated['ai_enabled'] ?? false);

        $doc = $this->documentService->createFileDocument(
            $user,
            $validated,
            $request->file('file'),
            $validated['ai_enabled']
        );

        return response()->json([
            'data' => $this->serializeDocument($doc, $user, true),
        ], 201);
    }

    /**
     * Create a new blank .docx or .xlsx file directly in private storage (for OnlyOffice editing)
     * instead of storing live document/sheet content in MySQL.
     */
    public function createBlank(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canUpload($user)) {
            abort(403, 'You do not have permission to create documents.');
        }

        $validated = $request->validate([
            'type' => ['required', 'string', 'in:docx,xlsx,pptx,drawio,word,sheet,presentation,diagram'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'visibility' => ['nullable', 'string', 'in:company,department,restricted'],
            'template' => ['nullable', 'string', 'in:blank,meeting,sop,proposal'],
            'ai_enabled' => ['nullable', 'boolean'],
        ]);

        $title = trim((string) $validated['title']);
        $type = (string) $validated['type'];
        $isSheet = in_array($type, ['xlsx', 'sheet'], true);
        $isPptx = in_array($type, ['pptx', 'presentation'], true);
        $isDiagram = in_array($type, ['drawio', 'diagram'], true);

        if ($isSheet) {
            $ext = 'xlsx';
            $mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            $binary = $this->xlsxConverter->convert(
                workbookData: null,
                columnsSchema: [],
                rows: [],
                title: $title ?: 'Sheet 1',
            );
        } elseif ($isPptx) {
            $ext = 'pptx';
            $mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
            $binary = $this->pptxBuilder->build($title);
        } elseif ($isDiagram) {
            $ext = 'drawio';
            $mime = 'application/xml';
            $binary = $this->starterDiagramXml($title);
        } else {
            $ext = 'docx';
            $mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
            $html = $this->starterTemplateHtml((string) ($validated['template'] ?? 'blank'), $title);
            $converted = $this->htmlToDocxConverter->convert($html, $title, false);
            $binary = $converted['binary'];
        }

        $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $title) ?: ($isSheet ? 'spreadsheet' : ($isPptx ? 'presentation' : ($isDiagram ? 'diagram' : 'document')));
        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_new_file_') . '.' . $ext;
        file_put_contents($tmpPath, $binary);

        try {
            $uploaded = new UploadedFile(
                $tmpPath,
                "{$safeBase}.{$ext}",
                $mime,
                UPLOAD_ERR_OK,
                true,
            );

            $aiEnabled = (bool) ($validated['ai_enabled'] ?? false);

            $doc = $this->documentService->createFileDocument(
                $user,
                [
                    'title' => $title,
                    'description' => $validated['description'] ?? null,
                    'folder_id' => $validated['folder_id'] ?? null,
                    'department_id' => $validated['department_id'] ?? $user->department_id,
                    'visibility' => $validated['visibility'] ?? CompanyDocument::VISIBILITY_DEPARTMENT,
                    'status' => CompanyDocument::STATUS_APPROVED,
                    'ai_enabled' => $aiEnabled,
                    'live_edit_enabled' => true,
                    'change_notes' => 'Created in STT Drive',
                ],
                $uploaded,
                $aiEnabled,
            );
        } finally {
            @unlink($tmpPath);
        }

        return response()->json([
            'data' => $this->serializeDocument($doc, $user, true),
            'url' => "/document-intelligence/{$doc->uuid}",
        ], 201);
    }

    protected function starterTemplateHtml(string $template, string $title): string
    {
        $safeTitle = e($title);
        $today = now()->format('F j, Y');

        return match ($template) {
            'meeting' => "<h1>{$safeTitle}</h1><p><strong>Date:</strong> {$today} &nbsp;|&nbsp; <strong>Facilitator:</strong> &nbsp;|&nbsp; <strong>Attendees:</strong> </p><h2>1. Agenda</h2><ul><li>Review key milestones and progress</li><li>Discuss blockers and decisions needed</li><li>Next week priorities</li></ul><h2>2. Discussion Notes</h2><p></p><h2>3. Action Items</h2><table><thead><tr><th>Task</th><th>Owner</th><th>Due Date</th><th>Status</th></tr></thead><tbody><tr><td></td><td></td><td></td><td>Open</td></tr></tbody></table>",
            'sop' => "<h1>{$safeTitle}</h1><p><strong>Document Version:</strong> 1.0 &nbsp;|&nbsp; <strong>Effective Date:</strong> {$today}</p><h2>1. Purpose</h2><p>Describe the objective and business goal of this Standard Operating Procedure.</p><h2>2. Scope</h2><p>Identify departments, teams, and roles covered by this procedure.</p><h2>3. Step-by-Step Procedure</h2><ol><li>First operational step</li><li>Verification and approval step</li><li>Recording and completion step</li></ol><h2>4. Responsibilities</h2><p></p>",
            'proposal' => "<h1>{$safeTitle}</h1><p><strong>Prepared Date:</strong> {$today}</p><h2>Executive Summary</h2><p>Summarize the business opportunity, proposed solution, and expected impact.</p><h2>Problem Statement</h2><p></p><h2>Proposed Solution &amp; Timeline</h2><table><thead><tr><th>Phase</th><th>Deliverable</th><th>Target Date</th></tr></thead><tbody><tr><td>Phase 1</td><td></td><td></td></tr></tbody></table><h2>Budget &amp; Resources</h2><p></p>",
            default => "<h1>{$safeTitle}</h1><p></p>",
        };
    }

    protected function starterDiagramXml(string $title): string
    {
        $safeName = htmlspecialchars(trim($title) ?: 'Diagram', ENT_XML1 | ENT_QUOTES, 'UTF-8');

        return <<<XML
<mxfile host="STT Drive" agent="STT Drive">
  <diagram id="page-1" name="{$safeName}">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
XML;
    }

    public function show(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this document.');
        }

        return response()->json([
            'data' => $this->serializeDocument($doc, $user, true),
        ]);
    }

    public function update(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canManage($user, $doc)) {
            abort(403, 'You do not have permission to manage this document.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'folder_id' => ['nullable', 'integer', 'exists:company_document_folders,id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'company_document_type_id' => ['nullable', 'integer', 'exists:company_document_types,id'],
            'status' => ['sometimes', 'string', 'in:draft,review,approved,archived,superseded'],
            'visibility' => ['sometimes', 'string', 'in:company,department,restricted'],
            'ai_enabled' => ['sometimes', 'boolean'],
            'live_edit_enabled' => ['sometimes', 'boolean'],
            'effective_date' => ['nullable', 'date'],
            'review_date' => ['nullable', 'date'],
        ]);

        $newStatus = $validated['status'] ?? null;
        unset($validated['status']);

        if ($validated !== []) {
            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $validated, $user): void {
                $doc->fill($validated);
                $doc->updated_by = $user->id;
                $doc->save();
            });
        }

        if ($newStatus !== null) {
            $doc = $this->versionService->transitionStatus($doc, $newStatus, $user);
        }

        // If ai_enabled was switched on and current revision wasn't indexed yet, queue indexing
        if (! empty($validated['ai_enabled']) && $doc->currentRevision && $doc->currentRevision->indexing_status !== CompanyDocumentRevision::INDEXING_COMPLETED) {
            $doc->currentRevision->forceFill(['indexing_status' => CompanyDocumentRevision::INDEXING_PENDING])->save();
            ProcessDocumentVersionJob::dispatch($doc->currentRevision->id);
        }

        $doc = $this->documentService->findByUuidOrFail($doc->uuid);

        return response()->json([
            'data' => $this->serializeDocument($doc, $user, true),
        ]);
    }

    public function destroy(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canDelete($user, $doc)) {
            abort(403, 'You can only delete files that you created.');
        }

        CompanyDocument::withoutSyncingToSearch(function () use ($doc, $user): void {
            $doc->forceFill(['updated_by' => $user->id])->save();
            $doc->delete();
        });

        return response()->json([
            'message' => 'File moved to Bin.',
        ]);
    }

    public function uploadVersion(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canManage($user, $doc)) {
            abort(403, 'You do not have permission to upload a new version.');
        }

        $maxKb = (int) config('document_intelligence.max_upload_kb', 20480);
        $allowedExt = implode(',', (array) config('document_intelligence.allowed_extensions', ['pdf', 'docx', 'txt']));

        $validated = $request->validate([
            'file' => ['required', 'file', "max:{$maxKb}", "mimes:{$allowedExt}"],
            'status' => ['nullable', 'string', 'in:draft,review,approved'],
            'change_notes' => ['nullable', 'string', 'max:500'],
        ]);

        $this->versionService->uploadNewVersion(
            document: $doc,
            file: $request->file('file'),
            actor: $user,
            status: $validated['status'] ?? $doc->status,
            changeNotes: $validated['change_notes'] ?? null,
            dispatchIndexing: true,
        );

        $fresh = $this->documentService->findByUuidOrFail($uuid);

        return response()->json([
            'data' => $this->serializeDocument($fresh, $user, true),
        ], 201);
    }

    public function reindex(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canManage($user, $doc)) {
            abort(403, 'You do not have permission to re-index this document.');
        }

        if (! $doc->currentRevision) {
            return response()->json(['message' => 'No document version found to index.'], 422);
        }

        if (! $doc->ai_enabled) {
            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $user): void {
                $doc->forceFill([
                    'ai_enabled' => true,
                    'updated_by' => $user->id,
                ])->save();
            });
        }

        $doc->currentRevision->forceFill([
            'indexing_status' => CompanyDocumentRevision::INDEXING_PENDING,
            'indexing_error' => null,
        ])->save();

        $runAsync = $request->boolean('async', false);
        if ($runAsync) {
            ProcessDocumentVersionJob::dispatch($doc->currentRevision->id);
        } else {
            ProcessDocumentVersionJob::dispatchSync($doc->currentRevision->id);
        }

        $fresh = $this->documentService->findByUuidOrFail($doc->uuid);
        $finalStatus = (string) ($fresh->currentRevision?->indexing_status ?? CompanyDocumentRevision::INDEXING_PENDING);
        $finalError = $fresh->currentRevision?->indexing_error;

        $message = match ($finalStatus) {
            CompanyDocumentRevision::INDEXING_COMPLETED => 'AI indexing completed.',
            CompanyDocumentRevision::INDEXING_FAILED => 'AI indexing failed: ' . ($finalError ?: 'Unknown error'),
            default => 'AI indexing queued.',
        };

        return response()->json([
            'message' => $message,
            'indexing_status' => $finalStatus,
            'indexing_error' => $finalError,
            'data' => $this->serializeDocument($fresh, $user, true),
        ], $finalStatus === CompanyDocumentRevision::INDEXING_FAILED ? 422 : 200);
    }

    public function preview(Request $request, string $uuid): StreamedResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to preview this document.');
        }

        $revision = $request->integer('version')
            ? $doc->revisions()->where('version', $request->integer('version'))->firstOrFail()
            : $doc->currentRevision;

        if (! $revision) {
            abort(404, 'Document file version not found.');
        }

        return $this->versionService->streamFile($revision, false, $request->boolean('raw'));
    }

    public function previewData(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to preview this document.');
        }

        $revision = $request->integer('version')
            ? $doc->revisions()->where('version', $request->integer('version'))->firstOrFail()
            : $doc->currentRevision;

        if (! $revision) {
            abort(404, 'Document file version not found.');
        }

        return response()->json([
            'data' => $this->previewDataService->buildPreviewPayload($doc, $revision),
        ]);
    }

    public function saveEditedVersion(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canManage($user, $doc)) {
            abort(403, 'You do not have permission to save a new version of this document.');
        }

        if (! (bool) $doc->live_edit_enabled) {
            abort(403, 'Live editing is currently turned OFF for this file. Enable Live Edit in File Info first.');
        }

        $validated = $request->validate([
            'mode' => ['required', 'string', 'in:sheet,doc,diagram'],
            'workbook_data' => ['required_if:mode,sheet', 'array'],
            'document_data' => ['required_if:mode,doc', 'array'],
            'diagram_xml' => ['required_if:mode,diagram', 'string'],
            'change_notes' => ['nullable', 'string', 'max:500'],
        ]);

        $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '_', $doc->title) ?: 'document';

        if ($validated['mode'] === 'sheet') {
            $binary = $this->previewDataService->buildXlsxBinaryFromUniverWorkbook($validated['workbook_data']);
            $ext = 'xlsx';
            $mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        } elseif ($validated['mode'] === 'diagram') {
            $binary = (string) $validated['diagram_xml'];
            $ext = 'drawio';
            $mime = 'application/xml';
        } else {
            $binary = $this->previewDataService->buildDocxBinaryFromUniverDoc($validated['document_data'], $doc->title);
            $ext = 'docx';
            $mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        }

        $tmpPath = tempnam(sys_get_temp_dir(), 'stt_live_ver_') . '.' . $ext;
        file_put_contents($tmpPath, $binary);

        try {
            $uploaded = new UploadedFile(
                $tmpPath,
                "{$safeBase}.{$ext}",
                $mime,
                UPLOAD_ERR_OK,
                true
            );

            $rev = $this->versionService->uploadNewVersion(
                document: $doc,
                file: $uploaded,
                actor: $user,
                status: $doc->status,
                changeNotes: $validated['change_notes'] ?? 'Edited live in browser (Univer)',
                dispatchIndexing: (bool) $doc->ai_enabled,
            );
        } finally {
            @unlink($tmpPath);
        }

        $fresh = $this->documentService->findByUuidOrFail($uuid);

        return response()->json([
            'message' => "Saved as version v{$rev->version}.",
            'version' => $rev->version,
            'data' => $this->serializeDocument($fresh, $user, true),
        ], 201);
    }

    public function openAsLive(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc) || ! $this->permissionService->canUpload($user)) {
            abort(403, 'You do not have permission to create a live copy of this file.');
        }

        $rev = $doc->currentRevision;
        if (! $rev) {
            abort(404, 'Document file version not found.');
        }

        $ext = strtolower((string) $rev->file_extension);

        if (in_array($ext, ['xlsx', 'csv'], true)) {
            $payload = $this->previewDataService->buildPreviewPayload($doc, $rev);
            $sheet = $this->sheetService->create($user, [
                'title' => $doc->title . ' (Live)',
                'description' => $doc->description,
                'folder_id' => $doc->folder_id,
                'department_id' => $doc->department_id,
                'visibility' => $doc->visibility,
            ]);
            if (is_array($payload['workbook_data'] ?? null)) {
                $this->sheetService->autoSave($sheet, $user, [
                    'workbook_data' => $payload['workbook_data'],
                ]);
            }

            return response()->json([
                'type' => 'sheet',
                'uuid' => $sheet->uuid,
                'url' => "/document-intelligence/sheets/{$sheet->uuid}",
            ], 201);
        }

        if (in_array($ext, ['docx', 'txt'], true)) {
            $replaceSource = $request->boolean('replace_source', false);

            if ($replaceSource && ! $this->permissionService->canManage($user, $doc)) {
                abort(403, 'You need manage permission to convert and replace this Word file.');
            }

            $html = $this->previewDataService->parseDocFileToHtml($doc, $rev);

            $wordDoc = DB::transaction(function () use ($user, $doc, $html, $replaceSource) {
                $created = $this->wordService->create($user, [
                    'title' => $replaceSource ? $doc->title : ($doc->title . ' (Live)'),
                    'description' => $doc->description,
                    'folder_id' => $doc->folder_id,
                    'department_id' => $doc->department_id,
                    'visibility' => $doc->visibility,
                    'content_html' => $html,
                    'ai_enabled' => true,
                    'is_encrypted' => false,
                ]);

                if ($replaceSource) {
                    // Copy document permissions to Live Word
                    foreach ($doc->permissions as $perm) {
                        CompanyWordDocumentPermission::create([
                            'word_document_id' => $created->id,
                            'grantee_type' => $perm->grantee_type,
                            'grantee_id' => (int) $perm->grantee_id,
                            'can_view' => (bool) $perm->can_view,
                            'can_edit' => (bool) $perm->can_manage,
                            'can_download' => (bool) $perm->can_download,
                            'can_manage' => (bool) $perm->can_manage,
                            'granted_by' => $perm->granted_by ?: $user->id,
                        ]);
                    }

                    // Carry over any linked test questions
                    TestQuestion::query()
                        ->where('company_document_id', $doc->id)
                        ->whereNull('word_document_id')
                        ->update(['word_document_id' => $created->id]);

                    // Remove disk files and soft-delete source CompanyDocument to prevent duplicates
                    foreach ($doc->revisions as $revision) {
                        if ($revision->storage_path) {
                            $disk = $revision->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');
                            if (Storage::disk($disk)->exists($revision->storage_path)) {
                                Storage::disk($disk)->delete($revision->storage_path);
                            }
                        }
                    }

                    CompanyDocument::withoutSyncingToSearch(function () use ($doc, $user): void {
                        $doc->forceFill(['updated_by' => $user->id])->save();
                        $doc->delete();
                    });
                }

                return $created;
            });

            return response()->json([
                'type' => 'word',
                'uuid' => $wordDoc->uuid,
                'replaced' => $replaceSource,
                'url' => "/document-intelligence/docs/{$wordDoc->uuid}",
            ], 201);
        }

        return response()->json([
            'message' => 'This file type cannot be converted to a Live Sheet or Live Word Document.',
        ], 422);
    }

    public function download(Request $request, string $uuid): StreamedResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canDownload($user, $doc)) {
            abort(403, 'You do not have download permission for this document.');
        }

        $revision = $request->integer('version')
            ? $doc->revisions()->where('version', $request->integer('version'))->firstOrFail()
            : $doc->currentRevision;

        if (! $revision) {
            abort(404, 'Document file version not found.');
        }

        return $this->versionService->streamFile($revision, true);
    }

    public function syncPermissions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canShare($user, $doc)) {
            abort(403, 'Only the document creator can share or change access permissions.');
        }

        $validated = $request->validate([
            'visibility' => ['sometimes', 'string', 'in:company,department,restricted'],
            'grants' => ['present', 'array'],
            'grants.*.grantee_type' => ['required', 'string', 'in:user,department,role'],
            'grants.*.grantee_id' => ['required', 'integer', 'min:1'],
            'grants.*.can_view' => ['boolean'],
            'grants.*.can_download' => ['boolean'],
            'grants.*.can_summarize' => ['boolean'],
            'grants.*.can_manage' => ['boolean'],
        ]);

        if (isset($validated['visibility'])) {
            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $validated, $user): void {
                $doc->forceFill([
                    'visibility' => $validated['visibility'],
                    'updated_by' => $user->id,
                ])->save();
            });
        }

        $this->permissionService->syncPermissions($doc, $validated['grants'] ?? [], $user);

        return response()->json([
            'message' => 'Document permissions updated.',
            'data' => $this->serializeDocument($this->documentService->findByUuidOrFail($uuid), $user, true),
        ]);
    }

    public function questions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to view this document.');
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
            'company_document_id' => $doc->id,
            'uuid' => $doc->uuid,
            'title' => $doc->title,
            'questions' => $questions,
        ]);
    }

    public function syncQuestions(Request $request, string $uuid): JsonResponse
    {
        $user = $request->user();
        $doc = $this->documentService->findByUuidOrFail($uuid);

        if (! $this->permissionService->canView($user, $doc)) {
            abort(403, 'You do not have permission to access this document.');
        }

        abort_unless(
            $user->can('test-question.create')
                || $user->can('test-question.update')
                || $this->permissionService->canManage($user, $doc),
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
                if (! $question || (int) $question->company_document_id !== (int) $doc->id) {
                    $question = new TestQuestion([
                        'company_document_id' => $doc->id,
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

            TestQuestion::where('company_document_id', $doc->id)
                ->whereNotIn('id', $existingQuestionIds)
                ->delete();
        });

        return response()->json([
            'message' => 'Document test questions synchronized successfully.',
            'questions' => $doc->questions()->with(['options', 'creator:id,name', 'updater:id,name'])->orderBy('sort_order')->get(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializeDocument(CompanyDocument $doc, $user, bool $detailed = false, array $lookups = []): array
    {
        $rev = $doc->currentRevision;

        $base = [
            'id' => $doc->id,
            'uuid' => $doc->uuid,
            'title' => $doc->title,
            'description' => $doc->description,
            'source_type' => $doc->source_type,
            'status' => $doc->status,
            'visibility' => $doc->visibility,
            'ai_enabled' => (bool) $doc->ai_enabled,
            'live_edit_enabled' => (bool) $doc->live_edit_enabled,
            'shared_avatars' => $this->avatarBuilder->buildForItem($doc, $lookups),
            'effective_date' => $doc->effective_date?->toDateString(),
            'review_date' => $doc->review_date?->toDateString(),
            'category' => $doc->type ? ['id' => $doc->type->id, 'name' => $doc->type->name] : null,
            'department' => $doc->department ? ['id' => $doc->department->id, 'name' => $doc->department->name] : null,
            'folder' => $doc->folder ? ['id' => $doc->folder->id, 'uuid' => $doc->folder->uuid, 'name' => $doc->folder->name] : null,
            'owner' => $doc->owner ? ['id' => $doc->owner->id, 'name' => $doc->owner->name] : null,
            'current_version' => $rev ? [
                'id' => $rev->id,
                'version' => $rev->version,
                'status' => $rev->status,
                'original_filename' => $rev->original_filename,
                'file_extension' => $rev->file_extension,
                'mime_type' => $rev->mime_type,
                'file_size_bytes' => $rev->file_size_bytes,
                'page_count' => $rev->page_count,
                'indexing_status' => $rev->indexing_status,
                'indexing_error' => $rev->indexing_error,
                'indexed_at' => $rev->indexed_at?->toISOString(),
                'change_notes' => $rev->change_notes,
                'created_at' => $rev->created_at?->toISOString(),
            ] : null,
            'can' => [
                'view' => $this->permissionService->canView($user, $doc),
                'download' => $this->permissionService->canDownload($user, $doc),
                'summarize' => $this->permissionService->canSummarize($user, $doc),
                'manage' => $this->permissionService->canManage($user, $doc),
                'share' => $this->permissionService->canShare($user, $doc),
                'delete' => $this->permissionService->canDelete($user, $doc),
            ],
            'created_at' => $doc->created_at?->toISOString(),
            'updated_at' => $doc->updated_at?->toISOString(),
        ];

        if ($detailed) {
            $base['versions'] = $doc->revisions->map(static fn (CompanyDocumentRevision $r): array => [
                'id' => $r->id,
                'version' => $r->version,
                'status' => $r->status,
                'is_current' => (bool) $r->is_current,
                'original_filename' => $r->original_filename,
                'file_extension' => $r->file_extension,
                'file_size_bytes' => $r->file_size_bytes,
                'page_count' => $r->page_count,
                'indexing_status' => $r->indexing_status,
                'indexing_error' => $r->indexing_error,
                'indexed_at' => $r->indexed_at?->toISOString(),
                'change_notes' => $r->change_notes,
                'editor_name' => $r->editor?->name,
                'created_at' => $r->created_at?->toISOString(),
            ])->values()->all();

            if ($base['can']['manage']) {
                $base['permissions'] = $doc->permissions->map(static fn ($p): array => [
                    'id' => $p->id,
                    'grantee_type' => $p->grantee_type,
                    'grantee_id' => $p->grantee_id,
                    'can_view' => (bool) $p->can_view,
                    'can_download' => (bool) $p->can_download,
                    'can_summarize' => (bool) $p->can_summarize,
                    'can_manage' => (bool) $p->can_manage,
                    'granted_by_name' => $p->grantedBy?->name ?? 'System',
                    'created_at' => $p->created_at?->toISOString(),
                    'updated_at' => $p->updated_at?->toISOString(),
                ])->values()->all();
            }

            if ($user->can('test-question.view') || $base['can']['manage']) {
                $base['questions'] = $doc->questions()
                    ->with(['options', 'creator:id,name', 'updater:id,name'])
                    ->orderBy('sort_order')
                    ->get()
                    ->values()
                    ->all();
            }
        }

        return $base;
    }
}
