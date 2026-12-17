<?php

declare(strict_types=1);

namespace App\Filament\Resources\RoleResource\Pages;

use App\Filament\Resources\RoleResource;
use BezhanSalleh\FilamentShield\Resources\Roles\Pages\CreateRole as ShieldCreateRole;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Override;
use Spatie\Permission\PermissionRegistrar;

class CreateRole extends ShieldCreateRole
{
    public Collection $mappedUserIds;

    protected static string $resource = RoleResource::class;

    #[Override]
    protected function mutateFormDataBeforeCreate(array $data): array
    {
        $this->mappedUserIds = collect(Arr::pull($data, 'mapped_users', []))
            ->map(fn (mixed $id): int => (int) $id)
            ->filter()
            ->unique()
            ->values();

        return parent::mutateFormDataBeforeCreate($data);
    }

    #[Override]
    protected function afterCreate(): void
    {
        parent::afterCreate();

        $this->record->users()->sync($this->mappedUserIds->all());
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
}
