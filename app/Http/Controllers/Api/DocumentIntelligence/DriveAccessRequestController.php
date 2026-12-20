<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDocumentFolderPermission;
use App\Models\DocumentIntelligence\CompanyDocumentPermission;
use App\Models\DocumentIntelligence\CompanyDriveAccessRequest;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheetPermission;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\DocumentIntelligence\CompanyWordDocumentPermission;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DriveAccessRequestController extends Controller
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
        protected DriveAuditService $audit,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $isGlobal = $this->resolver->isGlobalManager($user);

        $incomingQuery = CompanyDriveAccessRequest::query()
            ->with(['requester:id,name,email', 'owner:id,name,email', 'reviewer:id,name'])
            ->orderByRaw("CASE WHEN status = 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('created_at');

        if (! $isGlobal) {
            $incomingQuery->where('owner_id', $user->id);
        }

        $incoming = $incomingQuery->limit(100)->get();

        $outgoing = CompanyDriveAccessRequest::query()
            ->with(['owner:id,name,email', 'reviewer:id,name'])
            ->where('requester_id', $user->id)
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        $pendingCount = $incoming->where('status', CompanyDriveAccessRequest::STATUS_PENDING)->count();

        return response()->json([
            'data' => [
                'incoming' => $incoming->map(fn ($r) => $this->serialize($r))->values(),
                'outgoing' => $outgoing->map(fn ($r) => $this->serialize($r))->values(),
                'pending_count' => $pendingCount,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'share_token' => ['nullable', 'string', 'max:80'],
            'item_type' => ['nullable', 'string', 'in:folder,document,sheet,word'],
            'item_identifier' => ['nullable', 'string', 'max:64'],
            'requested_role' => ['nullable', 'string', 'in:viewer,commenter,editor'],
            'message' => ['nullable', 'string', 'max:1000'],
        ]);

        if (! empty($validated['share_token'])) {
            [$type, $item] = $this->findByShareToken($validated['share_token']);
        } elseif (! empty($validated['item_type']) && ! empty($validated['item_identifier'])) {
            $type = $validated['item_type'];
            $item = $this->resolveItem($type, $validated['item_identifier']);
        } else {
            return response()->json(['message' => 'A share token or item identifier is required.'], 422);
        }

        $existing = CompanyDriveAccessRequest::query()
            ->where('item_type', $type)
            ->where('item_id', (int) $item->getKey())
            ->where('requester_id', $user->id)
            ->where('status', CompanyDriveAccessRequest::STATUS_PENDING)
            ->first();

        if ($existing) {
            return response()->json([
                'message' => 'You already have a pending access request for this item.',
                'data' => $this->serialize($existing->load(['requester:id,name,email', 'owner:id,name,email'])),
            ], 200);
        }

        $ownerId = $type === DrivePermissionResolver::TYPE_FOLDER
            ? ($item->created_by ? (int) $item->created_by : null)
            : ($item->owner_id ? (int) $item->owner_id : ($item->created_by ? (int) $item->created_by : null));

        $title = $type === DrivePermissionResolver::TYPE_FOLDER
            ? (string) $item->name
            : (string) $item->title;

        $accessRequest = CompanyDriveAccessRequest::create([
            'item_type' => $type,
            'item_id' => (int) $item->getKey(),
            'item_uuid' => ! empty($item->uuid) ? (string) $item->uuid : null,
            'item_title' => mb_substr($title, 0, 255),
            'owner_id' => $ownerId,
            'requester_id' => $user->id,
            'requested_role' => $validated['requested_role'] ?? 'viewer',
            'message' => isset($validated['message']) ? trim((string) $validated['message']) : null,
            'status' => CompanyDriveAccessRequest::STATUS_PENDING,
        ]);

        $this->audit->log('access_requested', $item, $type, $user, [
            'requested_role' => $accessRequest->requested_role,
            'request_id' => $accessRequest->id,
        ]);

        return response()->json([
            'message' => 'Access request sent to the owner.',
            'data' => $this->serialize($accessRequest->load(['requester:id,name,email', 'owner:id,name,email'])),
        ], 201);
    }

    public function approve(Request $request, CompanyDriveAccessRequest $accessRequest): JsonResponse
    {
        $user = $request->user();
        $item = $this->findItemById($accessRequest->item_type, (int) $accessRequest->item_id);

        if (! $this->canReview($user, $accessRequest, $item)) {
            abort(403, 'You do not have permission to approve this access request.');
        }

        $validated = $request->validate([
            'role' => ['nullable', 'string', 'in:viewer,commenter,editor'],
            'expires_at' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $role = $validated['role'] ?? $accessRequest->requested_role ?? 'viewer';
        $expiresAt = DrivePolicyService::parseExpiresAt($validated['expires_at'] ?? null);

        $this->upsertPermissionGrant($accessRequest->item_type, $item, (int) $accessRequest->requester_id, $role, $expiresAt, (int) $user->id);

        $accessRequest->forceFill([
            'status' => CompanyDriveAccessRequest::STATUS_APPROVED,
            'granted_role' => $role,
            'grant_expires_at' => $expiresAt,
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
            'review_note' => $validated['note'] ?? null,
        ])->save();

        $this->resolver->flushCache();
        $this->audit->log('access_request_resolved', $item, $accessRequest->item_type, $user, [
            'decision' => 'approved',
            'request_id' => $accessRequest->id,
            'requester_id' => $accessRequest->requester_id,
            'granted_role' => $role,
            'expires_at' => $expiresAt?->toISOString(),
        ]);

        return response()->json([
            'message' => 'Access request approved.',
            'data' => $this->serialize($accessRequest->fresh(['requester:id,name,email', 'owner:id,name,email', 'reviewer:id,name'])),
        ]);
    }

    public function deny(Request $request, CompanyDriveAccessRequest $accessRequest): JsonResponse
    {
        $user = $request->user();
        $item = $this->findItemById($accessRequest->item_type, (int) $accessRequest->item_id);

        if (! $this->canReview($user, $accessRequest, $item)) {
            abort(403, 'You do not have permission to deny this access request.');
        }

        $validated = $request->validate([
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $accessRequest->forceFill([
            'status' => CompanyDriveAccessRequest::STATUS_DENIED,
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
            'review_note' => $validated['note'] ?? null,
        ])->save();

        $this->audit->log('access_request_resolved', $item, $accessRequest->item_type, $user, [
            'decision' => 'denied',
            'request_id' => $accessRequest->id,
            'requester_id' => $accessRequest->requester_id,
        ], 'denied');

        return response()->json([
            'message' => 'Access request denied.',
            'data' => $this->serialize($accessRequest->fresh(['requester:id,name,email', 'owner:id,name,email', 'reviewer:id,name'])),
        ]);
    }

    protected function canReview($user, CompanyDriveAccessRequest $req, ?Model $item): bool
    {
        if ($this->resolver->isGlobalManager($user)) {
            return true;
        }
        if ((int) ($req->owner_id ?? 0) === (int) $user->id) {
            return true;
        }
        if ($item) {
            return (bool) $this->resolver->resolveForUser($user, $item, $req->item_type)['can_share'];
        }

        return false;
    }

    protected function upsertPermissionGrant(
        string $itemType,
        Model $item,
        int $requesterId,
        string $role,
        $expiresAt,
        int $grantedBy,
    ): void {
        $isEditor = $role === DrivePermissionResolver::ROLE_EDITOR;

        match ($itemType) {
            DrivePermissionResolver::TYPE_FOLDER => CompanyDocumentFolderPermission::updateOrCreate(
                [
                    'folder_id' => (int) $item->getKey(),
                    'grantee_type' => 'user',
                    'grantee_id' => $requesterId,
                ],
                [
                    'role' => $role,
                    'can_download' => $isEditor,
                    'expires_at' => $expiresAt,
                    'granted_by' => $grantedBy,
                ]
            ),
            DrivePermissionResolver::TYPE_DOCUMENT => CompanyDocumentPermission::updateOrCreate(
                [
                    'company_document_id' => (int) $item->getKey(),
                    'grantee_type' => 'user',
                    'grantee_id' => $requesterId,
                ],
                [
                    'role' => $role,
                    'can_view' => true,
                    'can_download' => $isEditor,
                    'can_summarize' => true,
                    'can_manage' => $isEditor,
                    'expires_at' => $expiresAt,
                    'granted_by' => $grantedBy,
                ]
            ),
            DrivePermissionResolver::TYPE_SHEET => CompanyKnowledgeSheetPermission::updateOrCreate(
                [
                    'sheet_id' => (int) $item->getKey(),
                    'grantee_type' => 'user',
                    'grantee_id' => $requesterId,
                ],
                [
                    'role' => $role,
                    'can_view' => true,
                    'can_edit' => $isEditor,
                    'can_download' => $isEditor,
                    'can_manage' => $isEditor,
                    'expires_at' => $expiresAt,
                    'granted_by' => $grantedBy,
                ]
            ),
            DrivePermissionResolver::TYPE_WORD => CompanyWordDocumentPermission::updateOrCreate(
                [
                    'word_document_id' => (int) $item->getKey(),
                    'grantee_type' => 'user',
                    'grantee_id' => $requesterId,
                ],
                [
                    'role' => $role,
                    'can_view' => true,
                    'can_edit' => $isEditor,
                    'can_download' => $isEditor,
                    'can_manage' => $isEditor,
                    'expires_at' => $expiresAt,
                    'granted_by' => $grantedBy,
                ]
            ),
        };
    }

    /**
     * @return array{0: string, 1: Model}
     */
    protected function findByShareToken(string $token): array
    {
        if ($doc = CompanyDocument::where('share_token', $token)->first()) {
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
        abort(404, 'Shared item not found.');
    }

    protected function resolveItem(string $type, string $identifier): Model
    {
        return match ($type) {
            DrivePermissionResolver::TYPE_FOLDER => ctype_digit($identifier)
                ? CompanyDocumentFolder::findOrFail((int) $identifier)
                : CompanyDocumentFolder::where('uuid', $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_DOCUMENT => CompanyDocument::where('uuid', $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_SHEET => CompanyKnowledgeSheet::where('uuid', $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_WORD => CompanyWordDocument::where('uuid', $identifier)->firstOrFail(),
            default => abort(404, 'Unknown Drive item type.'),
        };
    }

    protected function findItemById(string $type, int $id): Model
    {
        return match ($type) {
            DrivePermissionResolver::TYPE_FOLDER => CompanyDocumentFolder::findOrFail($id),
            DrivePermissionResolver::TYPE_DOCUMENT => CompanyDocument::findOrFail($id),
            DrivePermissionResolver::TYPE_SHEET => CompanyKnowledgeSheet::findOrFail($id),
            DrivePermissionResolver::TYPE_WORD => CompanyWordDocument::findOrFail($id),
            default => abort(404, 'Unknown Drive item type.'),
        };
    }

    /**
     * @return array<string, mixed>
     */
    protected function serialize(CompanyDriveAccessRequest $r): array
    {
        return [
            'id' => $r->id,
            'item_type' => $r->item_type,
            'item_id' => $r->item_id,
            'item_uuid' => $r->item_uuid,
            'item_title' => $r->item_title,
            'requested_role' => $r->requested_role,
            'message' => $r->message,
            'status' => $r->status,
            'granted_role' => $r->granted_role,
            'grant_expires_at' => $r->grant_expires_at?->toISOString(),
            'review_note' => $r->review_note,
            'reviewed_at' => $r->reviewed_at?->toISOString(),
            'created_at' => $r->created_at?->toISOString(),
            'requester' => $r->relationLoaded('requester') && $r->requester ? [
                'id' => (int) $r->requester->id,
                'name' => (string) $r->requester->name,
                'email' => (string) $r->requester->email,
            ] : null,
            'owner' => $r->relationLoaded('owner') && $r->owner ? [
                'id' => (int) $r->owner->id,
                'name' => (string) $r->owner->name,
                'email' => (string) $r->owner->email,
            ] : null,
            'reviewer_name' => $r->relationLoaded('reviewer') ? $r->reviewer?->name : null,
        ];
    }
}
