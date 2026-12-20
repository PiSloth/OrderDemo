<?php

namespace App\Services\Notifications\Sources;

use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\DocumentIntelligence\CompanyDriveAccessRequest;
use App\Models\User;
use App\Services\Notifications\Contracts\NotificationSourceInterface;
use App\Services\Notifications\DTOs\NotificationItem;
use Illuminate\Support\Facades\Schema;
use Throwable;

class DriveAccessRequestNotificationSource implements NotificationSourceInterface
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
    ) {}

    public function module(): string
    {
        return 'drive';
    }

    public function label(): string
    {
        return 'STT Drive';
    }

    public function categories(User $user): array
    {
        return [
            ['key' => 'access_request', 'label' => 'Access Requests'],
        ];
    }

    public function getCounts(User $user, array $filters = []): array
    {
        $total = $this->baseQuery($user)->count();

        return [
            'total' => $total,
            'by_category' => [
                'access_request' => $total,
            ],
            'by_priority' => [
                'high' => $total,
            ],
        ];
    }

    public function getSummary(User $user, array $filters = []): array
    {
        $total = $this->baseQuery($user)->count();

        return [
            'total' => $total,
            'categories' => [
                [
                    'key' => 'access_request',
                    'label' => 'Pending Access Requests',
                    'count' => $total,
                ],
            ],
        ];
    }

    public function getFeed(User $user, array $filters = []): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        $perPage = max(1, min(100, (int) ($filters['per_page'] ?? 20)));

        $query = $this->baseQuery($user)->with('requester:id,name');
        $total = (clone $query)->count();
        $rows = $query
            ->orderByDesc('created_at')
            ->offset(($page - 1) * $perPage)
            ->limit($perPage)
            ->get();

        $items = $rows->map(static function (CompanyDriveAccessRequest $req): NotificationItem {
            $requesterName = $req->requester?->name ?? 'A user';
            $role = ucfirst((string) ($req->requested_role ?: 'viewer'));

            return new NotificationItem(
                id: "drive:access_request:{$req->id}",
                module: 'drive',
                category: 'access_request',
                event: 'drive_access_requested',
                title: "Access Request: {$req->item_title}",
                message: "{$requesterName} requested {$role} access" . ($req->message ? " — \"{$req->message}\"" : '.'),
                priority: 'high',
                actor: $req->requester ? ['id' => (int) $req->requester->id, 'name' => (string) $req->requester->name] : null,
                subject: [
                    'request_id' => (int) $req->id,
                    'item_type' => (string) $req->item_type,
                    'item_id' => (int) $req->item_id,
                    'item_title' => (string) $req->item_title,
                    'requested_role' => (string) $req->requested_role,
                ],
                actionUrl: '/document-intelligence?section=governance',
                createdAt: $req->created_at?->toISOString() ?? now()->toISOString(),
                isActionable: true,
            );
        })->all();

        return [
            'items' => $items,
            'total' => $total,
        ];
    }

    protected function baseQuery(User $user)
    {
        try {
            if (! Schema::hasTable('company_drive_access_requests')) {
                return CompanyDriveAccessRequest::query()->whereRaw('1 = 0');
            }
        } catch (Throwable) {
            return CompanyDriveAccessRequest::query()->whereRaw('1 = 0');
        }

        $q = CompanyDriveAccessRequest::query()
            ->where('status', CompanyDriveAccessRequest::STATUS_PENDING);

        if (! $this->resolver->isGlobalManager($user)) {
            $q->where('owner_id', $user->id);
        }

        return $q;
    }
}
