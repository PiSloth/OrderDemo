<?php

namespace App\DocumentIntelligence\Governance;

use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Models\DocumentIntelligence\CompanyDriveAuditLog;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Throwable;

class DriveAuditService
{
    public function log(
        string $event,
        ?Model $item = null,
        ?string $itemType = null,
        ?User $actor = null,
        array $metadata = [],
        string $status = 'allowed',
    ): ?CompanyDriveAuditLog {
        try {
            $request = app()->bound('request') ? request() : null;
            $itemTitle = null;
            if ($item !== null) {
                $itemTitle = $itemType === DrivePermissionResolver::TYPE_FOLDER
                    ? (string) ($item->name ?? '')
                    : (string) ($item->title ?? ($item->name ?? ''));
            }

            return CompanyDriveAuditLog::create([
                'item_type' => $itemType ?? 'system',
                'item_id' => $item?->getKey() ? (int) $item->getKey() : null,
                'item_uuid' => $item && ! empty($item->uuid) ? (string) $item->uuid : null,
                'item_title' => $itemTitle !== '' ? mb_substr($itemTitle, 0, 255) : null,
                'actor_id' => $actor?->id ? (int) $actor->id : null,
                'actor_name' => $actor?->name ? mb_substr((string) $actor->name, 0, 120) : null,
                'actor_email' => $actor?->email ? mb_substr((string) $actor->email, 0, 160) : null,
                'event' => mb_substr($event, 0, 40),
                'status' => mb_substr($status, 0, 20),
                'ip_address' => $request?->ip() ? mb_substr((string) $request->ip(), 0, 45) : null,
                'user_agent' => $request?->userAgent() ? mb_substr((string) $request->userAgent(), 0, 500) : null,
                'metadata' => $metadata !== [] ? $metadata : null,
                'created_at' => now(),
            ]);
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * @return Collection<int, CompanyDriveAuditLog>
     */
    public function forItem(string $itemType, int $itemId, int $limit = 100): Collection
    {
        return CompanyDriveAuditLog::query()
            ->where('item_type', $itemType)
            ->where('item_id', $itemId)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(max(1, min(200, $limit)))
            ->get();
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public function queryAdmin(array $filters = [], int $perPage = 50): LengthAwarePaginator
    {
        $query = $this->filteredQuery($filters);

        return $query->paginate(max(1, min(100, $perPage)));
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public function filteredQuery(array $filters = [])
    {
        $query = CompanyDriveAuditLog::query()->orderByDesc('created_at')->orderByDesc('id');

        if (! empty($filters['event'])) {
            $query->where('event', (string) $filters['event']);
        }
        if (! empty($filters['status'])) {
            $query->where('status', (string) $filters['status']);
        }
        if (! empty($filters['item_type'])) {
            $query->where('item_type', (string) $filters['item_type']);
        }
        if (! empty($filters['actor_id'])) {
            $query->where('actor_id', (int) $filters['actor_id']);
        }
        if (! empty($filters['date_from'])) {
            $query->where('created_at', '>=', (string) $filters['date_from']);
        }
        if (! empty($filters['date_to'])) {
            $dateTo = (string) $filters['date_to'];
            if (strlen($dateTo) === 10) {
                $dateTo .= ' 23:59:59';
            }
            $query->where('created_at', '<=', $dateTo);
        }
        if (! empty($filters['search'])) {
            $s = trim((string) $filters['search']);
            $query->where(function ($q) use ($s) {
                $q->where('item_title', 'like', "%{$s}%")
                    ->orWhere('actor_name', 'like', "%{$s}%")
                    ->orWhere('actor_email', 'like', "%{$s}%")
                    ->orWhere('ip_address', 'like', "%{$s}%")
                    ->orWhere('event', 'like', "%{$s}%");
            });
        }

        return $query;
    }
}
