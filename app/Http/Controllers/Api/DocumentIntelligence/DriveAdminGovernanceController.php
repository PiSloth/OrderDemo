<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDrivePolicyRule;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class DriveAdminGovernanceController extends Controller
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
        protected DriveAuditService $audit,
    ) {}

    protected function authorizeAdmin(Request $request): User
    {
        $user = $request->user();
        if (! $this->resolver->isGlobalManager($user)) {
            abort(403, 'Only Drive administrators can access this governance console.');
        }

        return $user;
    }

    public function auditIndex(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);

        $paginator = $this->audit->queryAdmin(
            $request->only(['event', 'status', 'item_type', 'actor_id', 'date_from', 'date_to', 'search']),
            (int) $request->integer('per_page', 40)
        );

        return response()->json([
            'data' => collect($paginator->items())->map(static fn ($log): array => [
                'id' => $log->id,
                'item_type' => $log->item_type,
                'item_id' => $log->item_id,
                'item_uuid' => $log->item_uuid,
                'item_title' => $log->item_title,
                'actor_id' => $log->actor_id,
                'actor_name' => $log->actor_name ?: 'Guest',
                'actor_email' => $log->actor_email,
                'event' => $log->event,
                'status' => $log->status,
                'ip_address' => $log->ip_address,
                'user_agent' => $log->user_agent,
                'metadata' => $log->metadata,
                'created_at' => $log->created_at?->toISOString(),
            ])->values(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    public function auditExport(Request $request): StreamedResponse
    {
        $this->authorizeAdmin($request);
        $filters = $request->only(['event', 'status', 'item_type', 'actor_id', 'date_from', 'date_to', 'search']);

        $filename = 'drive-audit-log-' . now()->format('Ymd-His') . '.csv';

        return response()->streamDownload(function () use ($filters): void {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Timestamp', 'Event', 'Status', 'Item Type', 'Item Title', 'Actor', 'Email', 'IP Address', 'Metadata']);

            $this->audit->filteredQuery($filters)->limit(5000)->chunk(250, function ($rows) use ($out): void {
                foreach ($rows as $row) {
                    fputcsv($out, [
                        $row->created_at?->toDateTimeString(),
                        $row->event,
                        $row->status,
                        $row->item_type,
                        $row->item_title,
                        $row->actor_name ?: 'Guest',
                        $row->actor_email,
                        $row->ip_address,
                        $row->metadata ? json_encode($row->metadata) : '',
                    ]);
                }
            });
            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    public function policiesIndex(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);

        $rules = CompanyDrivePolicyRule::query()
            ->with(['department:id,name', 'updater:id,name'])
            ->orderByRaw("CASE WHEN scope_type = 'organization' THEN 0 ELSE 1 END")
            ->orderBy('department_id')
            ->get();

        $orgRule = $rules->firstWhere('scope_type', CompanyDrivePolicyRule::SCOPE_ORGANIZATION);
        $deptRules = $rules->where('scope_type', CompanyDrivePolicyRule::SCOPE_DEPARTMENT)->values();

        return response()->json([
            'data' => [
                'organization' => $orgRule ? $this->serializePolicy($orgRule) : [
                    'scope_type' => CompanyDrivePolicyRule::SCOPE_ORGANIZATION,
                    'department_id' => null,
                    'block_anyone_with_link' => false,
                    'max_public_link_days' => null,
                    'require_passcode_for_public_link' => false,
                    'disable_viewer_download' => false,
                    'disable_viewer_export' => false,
                    'disable_viewer_print' => false,
                    'disable_viewer_copy' => false,
                    'enforce_watermark' => false,
                    'block_ai_indexing' => false,
                ],
                'departments' => $deptRules->map(fn ($r) => $this->serializePolicy($r))->values(),
            ],
        ]);
    }

    public function policiesUpsert(Request $request): JsonResponse
    {
        $admin = $this->authorizeAdmin($request);

        $validated = $request->validate([
            'scope_type' => ['required', 'string', 'in:organization,department'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'block_anyone_with_link' => ['sometimes', 'boolean'],
            'max_public_link_days' => ['nullable', 'integer', 'min:1', 'max:3650'],
            'require_passcode_for_public_link' => ['sometimes', 'boolean'],
            'disable_viewer_download' => ['sometimes', 'boolean'],
            'disable_viewer_export' => ['sometimes', 'boolean'],
            'disable_viewer_print' => ['sometimes', 'boolean'],
            'disable_viewer_copy' => ['sometimes', 'boolean'],
            'enforce_watermark' => ['sometimes', 'boolean'],
            'block_ai_indexing' => ['sometimes', 'boolean'],
        ]);

        if ($validated['scope_type'] === CompanyDrivePolicyRule::SCOPE_DEPARTMENT && empty($validated['department_id'])) {
            return response()->json(['message' => 'Department is required for department policy rules.'], 422);
        }

        $deptId = $validated['scope_type'] === CompanyDrivePolicyRule::SCOPE_ORGANIZATION
            ? null
            : (int) $validated['department_id'];

        $rule = CompanyDrivePolicyRule::updateOrCreate(
            [
                'scope_type' => $validated['scope_type'],
                'department_id' => $deptId,
            ],
            [
                'block_anyone_with_link' => (bool) ($validated['block_anyone_with_link'] ?? false),
                'max_public_link_days' => $validated['max_public_link_days'] ?? null,
                'require_passcode_for_public_link' => (bool) ($validated['require_passcode_for_public_link'] ?? false),
                'disable_viewer_download' => (bool) ($validated['disable_viewer_download'] ?? false),
                'disable_viewer_export' => (bool) ($validated['disable_viewer_export'] ?? false),
                'disable_viewer_print' => (bool) ($validated['disable_viewer_print'] ?? false),
                'disable_viewer_copy' => (bool) ($validated['disable_viewer_copy'] ?? false),
                'enforce_watermark' => (bool) ($validated['enforce_watermark'] ?? false),
                'block_ai_indexing' => (bool) ($validated['block_ai_indexing'] ?? false),
                'updated_by' => $admin->id,
            ]
        );

        DrivePolicyService::flushCache();
        $this->resolver->flushCache();
        $this->audit->log('policy_updated', null, 'system', $admin, [
            'scope_type' => $rule->scope_type,
            'department_id' => $rule->department_id,
        ]);

        return response()->json([
            'message' => 'Policy ceiling saved.',
            'data' => $this->serializePolicy($rule->fresh(['department:id,name', 'updater:id,name'])),
        ]);
    }

    public function policiesDestroy(Request $request, CompanyDrivePolicyRule $policy): JsonResponse
    {
        $admin = $this->authorizeAdmin($request);

        $meta = ['scope_type' => $policy->scope_type, 'department_id' => $policy->department_id];
        $policy->delete();

        DrivePolicyService::flushCache();
        $this->resolver->flushCache();
        $this->audit->log('policy_updated', null, 'system', $admin, array_merge($meta, ['deleted' => true]));

        return response()->json(['message' => 'Policy rule removed.']);
    }

    public function flaggedOffboarding(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);

        $docCounts = CompanyDocument::query()
            ->selectRaw('owner_id as user_id, COUNT(*) as cnt')
            ->whereNotNull('owner_id')
            ->groupBy('owner_id')
            ->pluck('cnt', 'user_id');

        $sheetCounts = CompanyKnowledgeSheet::query()
            ->selectRaw('owner_id as user_id, COUNT(*) as cnt')
            ->whereNotNull('owner_id')
            ->groupBy('owner_id')
            ->pluck('cnt', 'user_id');

        $wordCounts = CompanyWordDocument::query()
            ->selectRaw('owner_id as user_id, COUNT(*) as cnt')
            ->whereNotNull('owner_id')
            ->groupBy('owner_id')
            ->pluck('cnt', 'user_id');

        $folderCounts = CompanyDocumentFolder::query()
            ->selectRaw('created_by as user_id, COUNT(*) as cnt')
            ->whereNotNull('created_by')
            ->groupBy('created_by')
            ->pluck('cnt', 'user_id');

        $ownerIds = collect([$docCounts->keys(), $sheetCounts->keys(), $wordCounts->keys(), $folderCounts->keys()])
            ->flatten()
            ->unique()
            ->filter()
            ->values()
            ->all();

        if ($ownerIds === []) {
            return response()->json(['data' => []]);
        }

        // Flagged if suspended OR owns documents belonging to a different department than user's current department
        $mismatchDocs = CompanyDocument::query()
            ->join('users', 'users.id', '=', 'company_documents.owner_id')
            ->whereNotNull('company_documents.department_id')
            ->whereNotNull('users.department_id')
            ->whereColumn('company_documents.department_id', '!=', 'users.department_id')
            ->selectRaw('company_documents.owner_id as user_id, COUNT(*) as cnt')
            ->groupBy('company_documents.owner_id')
            ->pluck('cnt', 'user_id');

        $mismatchFolders = CompanyDocumentFolder::query()
            ->join('users', 'users.id', '=', 'company_document_folders.created_by')
            ->whereNotNull('company_document_folders.department_id')
            ->whereNotNull('users.department_id')
            ->whereColumn('company_document_folders.department_id', '!=', 'users.department_id')
            ->selectRaw('company_document_folders.created_by as user_id, COUNT(*) as cnt')
            ->groupBy('company_document_folders.created_by')
            ->pluck('cnt', 'user_id');

        $users = User::query()
            ->with('department:id,name')
            ->whereIn('id', $ownerIds)
            ->get(['id', 'name', 'email', 'department_id', 'suspended']);

        $flagged = [];
        foreach ($users as $u) {
            $isSuspended = (bool) ($u->suspended ?? false);
            $mismatchCount = (int) ($mismatchDocs[$u->id] ?? 0) + (int) ($mismatchFolders[$u->id] ?? 0);

            if (! $isSuspended && $mismatchCount === 0) {
                continue;
            }

            $docs = (int) ($docCounts[$u->id] ?? 0);
            $sheets = (int) ($sheetCounts[$u->id] ?? 0);
            $words = (int) ($wordCounts[$u->id] ?? 0);
            $folders = (int) ($folderCounts[$u->id] ?? 0);

            $flagged[] = [
                'user_id' => (int) $u->id,
                'name' => (string) $u->name,
                'email' => (string) $u->email,
                'department_id' => $u->department_id ? (int) $u->department_id : null,
                'department_name' => $u->department?->name ?? 'General',
                'is_suspended' => $isSuspended,
                'dept_mismatch_count' => $mismatchCount,
                'reason' => $isSuspended ? 'suspended' : 'department_changed',
                'counts' => [
                    'folders' => $folders,
                    'documents' => $docs,
                    'sheets' => $sheets,
                    'word_docs' => $words,
                    'total' => $folders + $docs + $sheets + $words,
                ],
            ];
        }

        usort($flagged, static fn ($a, $b) => ($b['is_suspended'] <=> $a['is_suspended']) ?: ($b['counts']['total'] <=> $a['counts']['total']));

        return response()->json(['data' => $flagged]);
    }

    public function transferOwnership(Request $request): JsonResponse
    {
        $admin = $this->authorizeAdmin($request);

        $validated = $request->validate([
            'from_user_id' => ['required', 'integer', 'exists:users,id'],
            'to_user_id' => ['required', 'integer', 'exists:users,id', 'different:from_user_id'],
            'department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'item_types' => ['nullable', 'array'],
            'item_types.*' => ['string', 'in:folder,document,sheet,word'],
        ]);

        $fromId = (int) $validated['from_user_id'];
        $toId = (int) $validated['to_user_id'];
        $deptId = isset($validated['department_id']) ? (int) $validated['department_id'] : null;
        $types = ! empty($validated['item_types'])
            ? $validated['item_types']
            : ['folder', 'document', 'sheet', 'word'];

        $transferred = [
            'folders' => 0,
            'documents' => 0,
            'sheets' => 0,
            'word_docs' => 0,
        ];

        DB::transaction(function () use ($fromId, $toId, $deptId, $types, &$transferred): void {
            if (in_array('folder', $types, true)) {
                $q = CompanyDocumentFolder::where('created_by', $fromId);
                if ($deptId !== null) {
                    $q->where('department_id', $deptId);
                }
                $transferred['folders'] = $q->update(['created_by' => $toId]);
            }
            if (in_array('document', $types, true)) {
                $q = CompanyDocument::where('owner_id', $fromId);
                if ($deptId !== null) {
                    $q->where('department_id', $deptId);
                }
                $transferred['documents'] = $q->update(['owner_id' => $toId]);
            }
            if (in_array('sheet', $types, true)) {
                $q = CompanyKnowledgeSheet::where('owner_id', $fromId);
                if ($deptId !== null) {
                    $q->where('department_id', $deptId);
                }
                $transferred['sheets'] = $q->update(['owner_id' => $toId]);
            }
            if (in_array('word', $types, true)) {
                $q = CompanyWordDocument::where('owner_id', $fromId);
                if ($deptId !== null) {
                    $q->where('department_id', $deptId);
                }
                $transferred['word_docs'] = $q->update(['owner_id' => $toId]);
            }
        });

        $this->resolver->flushCache();
        $this->audit->log('ownership_transferred', null, 'system', $admin, [
            'from_user_id' => $fromId,
            'to_user_id' => $toId,
            'department_id' => $deptId,
            'transferred' => $transferred,
        ]);

        return response()->json([
            'message' => 'Ownership transferred successfully.',
            'data' => $transferred,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializePolicy(CompanyDrivePolicyRule $rule): array
    {
        return [
            'id' => $rule->id,
            'scope_type' => $rule->scope_type,
            'department_id' => $rule->department_id,
            'department_name' => $rule->relationLoaded('department') ? $rule->department?->name : null,
            'block_anyone_with_link' => (bool) $rule->block_anyone_with_link,
            'max_public_link_days' => $rule->max_public_link_days,
            'require_passcode_for_public_link' => (bool) $rule->require_passcode_for_public_link,
            'disable_viewer_download' => (bool) $rule->disable_viewer_download,
            'disable_viewer_export' => (bool) $rule->disable_viewer_export,
            'disable_viewer_print' => (bool) $rule->disable_viewer_print,
            'disable_viewer_copy' => (bool) $rule->disable_viewer_copy,
            'enforce_watermark' => (bool) $rule->enforce_watermark,
            'block_ai_indexing' => (bool) $rule->block_ai_indexing,
            'updated_by_name' => $rule->relationLoaded('updater') ? $rule->updater?->name : null,
            'updated_at' => $rule->updated_at?->toISOString(),
        ];
    }
}
