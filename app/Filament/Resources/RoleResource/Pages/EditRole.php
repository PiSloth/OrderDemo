<?php

declare(strict_types=1);

namespace App\Filament\Resources\RoleResource\Pages;

use App\Filament\Resources\RoleResource;
use BezhanSalleh\FilamentShield\Resources\Roles\Pages\EditRole as ShieldEditRole;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Override;
use Spatie\Permission\PermissionRegistrar;

class EditRole extends ShieldEditRole
{
    public Collection $mappedUserIds;

    protected static string $resource = RoleResource::class;

    #[Override]
    protected function mutateFormDataBeforeSave(array $data): array
    {
        $this->mappedUserIds = collect(Arr::pull($data, 'mapped_users', []))
            ->map(fn (mixed $id): int => (int) $id)
            ->filter()
            ->unique()
            ->values();

        return parent::mutateFormDataBeforeSave($data);
    }

    #[Override]
    protected function afterSave(): void
    {
        parent::afterSave();

        $this->record->users()->sync($this->mappedUserIds->all());
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
}
