<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Governance\DriveAuditService;
use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class DriveGovernanceController extends Controller
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
        protected DriveAuditService $audit,
        protected DrivePolicyService $policy,
    ) {}

    public function rotateLink(Request $request, string $type, string $identifier): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItem($type, $identifier);
        $access = $this->resolver->resolveForUser($user, $item, $type);

        if (! $access['can_share']) {
            $this->audit->log('link_rotated', $item, $type, $user, [], 'denied');
            abort(403, 'You do not have permission to rotate the share link.');
        }

        $token = Str::random(40);
        $saveFn = static function () use ($item, $token): void {
            $item->forceFill([
                'share_token' => $token,
                'share_link_views_count' => 0,
                'share_link_downloads_count' => 0,
            ])->save();
        };
        if ($item instanceof CompanyDocument) {
            CompanyDocument::withoutSyncingToSearch($saveFn);
        } else {
            $saveFn();
        }

        $this->resolver->flushCache();
        $this->audit->log('link_rotated', $item, $type, $user);

        return response()->json([
            'message' => 'Share link rotated. Previous link is now invalid.',
            'data' => [
                'share_token' => $token,
                'share_url' => url("/drive/share/{$token}"),
                'share_link_views_count' => 0,
                'share_link_downloads_count' => 0,
            ],
        ]);
    }

    public function toggleLock(Request $request, string $type, string $identifier): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItem($type, $identifier);
        $access = $this->resolver->resolveForUser($user, $item, $type);

        if (! ($access['can_lock'] ?? false)) {
            $this->audit->log('lock_toggled', $item, $type, $user, [], 'denied');
            abort(403, 'Only the owner or an administrator can lock or unlock this item.');
        }

        $validated = $request->validate([
            'is_locked' => ['required', 'boolean'],
            'lock_reason' => ['nullable', 'string', 'max:255'],
        ]);

        $lock = (bool) $validated['is_locked'];
        $saveFn = static function () use ($item, $lock, $user, $validated): void {
            $item->forceFill([
                'is_locked' => $lock,
                'locked_by' => $lock ? $user->id : null,
                'locked_at' => $lock ? now() : null,
                'lock_reason' => $lock ? ($validated['lock_reason'] ?? null) : null,
            ])->save();
        };
        if ($item instanceof CompanyDocument) {
            CompanyDocument::withoutSyncingToSearch($saveFn);
        } else {
            $saveFn();
        }

        $this->resolver->flushCache();
        $this->audit->log('lock_toggled', $item, $type, $user, [
            'is_locked' => $lock,
            'lock_reason' => $lock ? ($validated['lock_reason'] ?? null) : null,
        ]);

        return response()->json([
            'message' => $lock ? 'Item locked. Editing is frozen until unlocked.' : 'Item unlocked.',
            'data' => [
                'is_locked' => $lock,
                'locked_by' => $item->locked_by,
                'locked_at' => $item->locked_at?->toISOString(),
                'lock_reason' => $item->lock_reason,
            ],
        ]);
    }

    public function reauth(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'password' => ['required', 'string'],
        ]);

        if (! Hash::check((string) $validated['password'], (string) $user->password)) {
            $this->audit->log('reauth_failed', null, 'system', $user, [], 'denied');

            return response()->json([
                'message' => 'Incorrect password. Please try again.',
            ], 422);
        }

        $expiresAt = $this->policy->markReauthVerified();
        $this->audit->log('reauth_verified', null, 'system', $user);

        return response()->json([
            'message' => 'Identity verified.',
            'data' => [
                'verified' => true,
                'expires_at' => $expiresAt,
            ],
        ]);
    }

    public function reauthStatus(): JsonResponse
    {
        return response()->json([
            'data' => [
                'verified' => $this->policy->isReauthValid(),
                'expires_at' => $this->policy->reauthExpiresAt(),
            ],
        ]);
    }

    public function clientEvent(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'event' => ['required', 'string', 'in:print,print_blocked,copy_blocked'],
            'item_type' => ['required', 'string', 'in:folder,document,sheet,word'],
            'item_identifier' => ['required', 'string', 'max:64'],
            'metadata' => ['nullable', 'array'],
        ]);

        $item = $this->resolveItem($validated['item_type'], $validated['item_identifier']);
        $status = str_ends_with($validated['event'], '_blocked') ? 'blocked' : 'allowed';

        $this->audit->log(
            $validated['event'],
            $item,
            $validated['item_type'],
            $user,
            $validated['metadata'] ?? [],
            $status
        );

        return response()->json(['recorded' => true]);
    }

    public function itemAudit(Request $request, string $type, string $identifier): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItem($type, $identifier);
        $access = $this->resolver->resolveForUser($user, $item, $type);

        if (! $access['can_share'] && ! $this->resolver->isGlobalManager($user) && ! $access['is_owner']) {
            abort(403, 'You do not have permission to view security activity for this item.');
        }

        $logs = $this->audit->forItem($type, (int) $item->getKey(), (int) $request->integer('limit', 100));

        return response()->json([
            'data' => $logs->map(static fn ($log): array => [
                'id' => $log->id,
                'event' => $log->event,
                'status' => $log->status,
                'actor_name' => $log->actor_name ?: 'Guest',
                'actor_email' => $log->actor_email,
                'ip_address' => $log->ip_address,
                'user_agent' => $log->user_agent,
                'metadata' => $log->metadata,
                'created_at' => $log->created_at?->toISOString(),
            ])->values(),
        ]);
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
}
