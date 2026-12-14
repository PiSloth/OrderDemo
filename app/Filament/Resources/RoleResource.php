<?php

declare(strict_types=1);

namespace App\Filament\Resources;

use App\Filament\Resources\RoleResource\Pages;
use BezhanSalleh\FilamentShield\Facades\FilamentShield;
use BezhanSalleh\FilamentShield\Resources\Roles\RoleResource as ShieldRoleResource;
use BezhanSalleh\FilamentShield\Support\Utils;
use Filament\Schemas\Components\Component;
use Filament\Schemas\Components\Tabs;
use Filament\Schemas\Components\Tabs\Tab;
use Override;
use Spatie\Permission\Models\Permission;

class RoleResource extends ShieldRoleResource
{
    #[Override]
    public static function getShieldFormComponents(): Component
    {
        return Tabs::make('Permissions')
            ->contained()
            ->tabs([
                static::getTabFormComponentForResources(),
                static::getTabFormComponentForPage(),
                static::getTabFormComponentForWidget(),
                static::getTabFormComponentForCustomPermissions(),
                static::getTabFormComponentForDatabasePermissions(),
            ])
            ->columnSpan('full');
    }

    public static function getDatabasePermissionOptions(): array
    {
        $guardName = Utils::getFilamentAuthGuard() ?: 'web';

        $covered = collect(FilamentShield::getResources())
            ->flatMap(fn (array $entity): array => array_keys(static::getResourcePermissionOptions($entity)))
            ->merge(array_keys(static::getPageOptions()))
            ->merge(array_keys(static::getWidgetOptions()))
            ->merge(array_keys(FilamentShield::getCustomPermissions(static::shield()->hasLocalizedPermissionLabels())))
            ->flip();

        return Permission::query()
            ->where('guard_name', $guardName)
            ->orderBy('name')
            ->pluck('name', 'name')
            ->reject(fn (string $label, string $key): bool => $covered->has($key))
            ->toArray();
    }

    public static function getTabFormComponentForDatabasePermissions(): Component
    {
        $options = static::getDatabasePermissionOptions();
        $count = count($options);

        return Tab::make('db_permissions')
            ->label('Permissions')
            ->visible(fn (): bool => $count > 0)
            ->badge($count)
            ->schema([
                static::getCheckboxListFormComponent(
                    name: 'db_permissions_tab',
                    options: $options,
                    searchable: true,
                    columns: 3,
                ),
            ]);
    }

    #[Override]
    public static function getPages(): array
    {
        return [
            'index' => Pages\ListRoles::route('/'),
            'create' => Pages\CreateRole::route('/create'),
            'view' => Pages\ViewRole::route('/{record}'),
            'edit' => Pages\EditRole::route('/{record}/edit'),
        ];
    }
}
