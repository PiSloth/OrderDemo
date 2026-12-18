<?php

namespace App\DocumentIntelligence\Documents;

use App\DocumentIntelligence\SharedAvatarBuilder;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;

class DocumentFolderService
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
        protected SharedAvatarBuilder $avatarBuilder,
    ) {}

    /**
     * @return Collection<int, CompanyDocumentFolder>
     */
    public function listForUser(User $user): Collection
    {
        $query = CompanyDocumentFolder::query()
            ->with(['department:id,name', 'creator:id,name,profile_photo_path'])
            ->withCount('documents')
            ->orderBy('name');

        if (! $this->permissionService->isGlobalManager($user)) {
            $deptId = $user->department_id ? (int) $user->department_id : null;
            $query->where(function ($q) use ($user, $deptId) {
                $q->where('visibility', CompanyDocumentFolder::VISIBILITY_COMPANY)
                    ->orWhere('created_by', $user->id);

                if ($deptId !== null) {
                    $q->orWhere(function ($d) use ($deptId) {
                        $d->where('visibility', CompanyDocumentFolder::VISIBILITY_DEPARTMENT)
                            ->where('department_id', $deptId);
                    });
                }
            });
        }

        $folders = $query->get();
        foreach ($folders as $folder) {
            $folder->setAttribute('shared_avatars', $this->avatarBuilder->buildForItem($folder));
            $folder->setAttribute('can_rename', $this->canRename($user, $folder));
        }

        return $folders;
    }

    public function canRename(User $user, CompanyDocumentFolder $folder): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->permissionService->isGlobalManager($user)
            || (int) $folder->created_by === (int) $user->id;
    }

    public function rename(User $user, CompanyDocumentFolder $folder, string $name): CompanyDocumentFolder
    {
        return $this->update($user, $folder, ['name' => $name]);
    }

    /** @param array<string, mixed> $data */
    public function update(User $user, CompanyDocumentFolder $folder, array $data): CompanyDocumentFolder
    {
        $changes = [];
        if (array_key_exists('name', $data)) {
            $changes['name'] = trim((string) $data['name']);
        }
        if (array_key_exists('visibility', $data)) {
            $changes['visibility'] = (string) $data['visibility'];
            $changes['department_id'] = $data['visibility'] === CompanyDocumentFolder::VISIBILITY_DEPARTMENT
                ? ($data['department_id'] ?? $user->department_id)
                : null;
        } elseif (array_key_exists('department_id', $data)) {
            $changes['department_id'] = $data['department_id'];
        }
        $folder->forceFill($changes)->save();

        $folder->load(['department:id,name', 'creator:id,name,profile_photo_path'])
            ->loadCount('documents');
        $folder->setAttribute('shared_avatars', $this->avatarBuilder->buildForItem($folder));
        $folder->setAttribute('can_rename', $this->canRename($user, $folder));

        return $folder;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function create(User $user, array $data): CompanyDocumentFolder
    {
        $folder = CompanyDocumentFolder::create([
            'parent_id' => $data['parent_id'] ?? null,
            'department_id' => $data['department_id'] ?? $user->department_id,
            'name' => trim((string) $data['name']),
            'description' => isset($data['description']) ? trim((string) $data['description']) : null,
            'visibility' => (string) ($data['visibility'] ?? CompanyDocumentFolder::VISIBILITY_DEPARTMENT),
            'created_by' => $user->id,
        ]);

        $folder->setAttribute('can_rename', true);

        return $folder;
    }
}
