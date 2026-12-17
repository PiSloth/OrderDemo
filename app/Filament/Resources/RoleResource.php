<?php

declare(strict_types=1);

namespace App\Filament\Resources;

use App\Filament\Resources\RoleResource\Pages;
use App\Models\User;
use BezhanSalleh\FilamentShield\Facades\FilamentShield;
use BezhanSalleh\FilamentShield\Resources\Roles\RoleResource as ShieldRoleResource;
use BezhanSalleh\FilamentShield\Support\Utils;
use Filament\Forms\Components\CheckboxList;
use Filament\Forms\Components\Select;
use Filament\Schemas\Components\Component;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Components\Tabs;
use Filament\Schemas\Components\Tabs\Tab;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Components\Utilities\Set;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\HtmlString;
use Livewire\Component as Livewire;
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
                static::getTabFormComponentForUsers(),
            ])
            ->columnSpan('full');
    }

    #[Override]
    public static function getTabFormComponentForResources(): Component
    {
        $resources = collect(FilamentShield::getResources())->values();
        $defaultResource = $resources->first()['resourceFqcn'] ?? null;

        return Tab::make('resources')
            ->label(__('filament-shield::filament-shield.resources'))
            ->visible(fn (): bool => Utils::isResourceTabEnabled() && $resources->isNotEmpty())
            ->badge(static::getResourceTabBadgeCount())
            ->schema([
                Select::make('selected_resource')
                    ->label('Resource')
                    ->options(function (Get $get) use ($resources): array {
                        return $resources->mapWithKeys(function (array $entity) use ($get): array {
                            $label = strval(
                                static::shield()->hasLocalizedPermissionLabels()
                                    ? FilamentShield::getLocalizedResourceLabel($entity['resourceFqcn'])
                                    : $entity['model']
                            );

                            $total = count(static::getResourcePermissionOptions($entity));
                            $selected = count((array) ($get($entity['resourceFqcn']) ?? []));

                            if ($selected > 0) {
                                $label .= " ({$selected}/{$total})";
                            }

                            return [$entity['resourceFqcn'] => $label];
                        })->all();
                    })
                    ->default($defaultResource)
                    ->afterStateHydrated(function (Select $component, mixed $state) use ($defaultResource): void {
                        if (blank($state) && filled($defaultResource)) {
                            $component->state($defaultResource);
                        }
                    })
                    ->searchable()
                    ->native(false)
                    ->selectablePlaceholder(false)
                    ->live()
                    ->dehydrated(false)
                    ->disabled(false)
                    ->columnSpanFull(),
                ...static::getResourceEntitiesSchema(),
            ]);
    }

    #[Override]
    public static function getResourceEntitiesSchema(): ?array
    {
        $resources = collect(FilamentShield::getResources())->values();
        $defaultResource = $resources->first()['resourceFqcn'] ?? null;

        return $resources
            ->map(function (array $entity) use ($defaultResource): Section {
                $sectionLabel = strval(
                    static::shield()->hasLocalizedPermissionLabels()
                        ? FilamentShield::getLocalizedResourceLabel($entity['resourceFqcn'])
                        : $entity['model']
                );

                return Section::make($sectionLabel)
                    ->description(fn (): HtmlString => new HtmlString('<span style="word-break: break-word;">' . Utils::showModelPath($entity['modelFqcn']) . '</span>'))
                    ->compact()
                    ->schema([
                        static::getCheckBoxListComponentForResource($entity),
                    ])
                    ->extraAttributes(fn (Get $get): array => ($get('selected_resource') ?? $defaultResource) === $entity['resourceFqcn']
                        ? []
                        : ['style' => 'display: none;'])
                    ->columnSpanFull();
            })
            ->all();
    }

    #[Override]
    public static function getCheckBoxListComponentForResource(array $entity): Component
    {
        $permissionsArray = static::getResourcePermissionOptions($entity);

        return static::getCheckboxListFormComponent(
            name: $entity['resourceFqcn'],
            options: $permissionsArray,
            searchable: false,
            columns: 4,
            columnSpan: 'full',
        )->dehydratedWhenHidden();
    }

    #[Override]
    public static function setPermissionStateForRecordPermissions(Component $component, string $operation, array $permissions, ?Model $record): void
    {
        if (in_array($operation, ['edit', 'view'], true)) {
            if (blank($record)) {
                return;
            }

            if ($permissions !== []) {
                $component->state(
                    collect($permissions)
                        /** @phpstan-ignore-next-line */
                        ->filter(fn ($value, $key) => $record->checkPermissionTo($key))
                        ->keys()
                        ->toArray()
                );
            }
        }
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

    public static function getTabFormComponentForUsers(): Component
    {
        return Tab::make('user_mapping')
            ->label('User Mapping')
            ->icon('heroicon-o-users')
            ->badge(function (Get $get, ?Model $record): int {
                $selected = $get('mapped_users');

                if (is_array($selected)) {
                    return count($selected);
                }

                return $record ? $record->users()->count() : 0;
            })
            ->schema([
                CheckboxList::make('mapped_users')
                    ->label('Assigned Users')
                    ->options(fn (): array => User::query()
                        ->orderBy('name')
                        ->pluck('name', 'id')
                        ->all())
                    ->descriptions(fn (): array => User::query()
                        ->with('department:id,name')
                        ->orderBy('name')
                        ->get(['id', 'email', 'department_id'])
                        ->mapWithKeys(function (User $user): array {
                            $parts = array_filter([
                                $user->email,
                                $user->department?->name,
                            ]);

                            return [$user->id => implode(' • ', $parts)];
                        })
                        ->all())
                    ->searchable()
                    ->searchPrompt('Search users by name or email...')
                    ->bulkToggleable()
                    ->columns(3)
                    ->gridDirection('row')
                    ->afterStateHydrated(function (CheckboxList $component, string $operation, ?Model $record): void {
                        if (! in_array($operation, ['edit', 'view'], true) || blank($record)) {
                            return;
                        }

                        $component->state(
                            $record->users()
                                ->pluck('users.id')
                                ->map(fn (mixed $id): string => (string) $id)
                                ->all()
                        );
                    }),
            ]);
    }

    #[Override]
    public static function toggleSelectAllViaEntities(Livewire $livewire, Set $set): void
    {
        /** @phpstan-ignore-next-line */
        $entitiesStates = collect($livewire->form->getFlatComponents())
            ->reduce(function (mixed $counts, Component $component) {
                if ($component instanceof CheckboxList && $component->getName() !== 'mapped_users') {
                    $counts[$component->getName()] = count(array_keys($component->getOptions())) === count(collect($component->getState())->values()->unique()->toArray());
                }

                return $counts;
            }, collect())
            ->values();

        if ($entitiesStates->containsStrict(false)) {
            $set('select_all', false);
        } else {
            $set('select_all', true);
        }
    }

    #[Override]
    public static function toggleEntitiesViaSelectAll(Livewire $livewire, Set $set, bool $state): void
    {
        /** @phpstan-ignore-next-line */
        $entitiesComponents = collect($livewire->form->getFlatComponents())
            ->filter(fn (Component $component): bool => $component instanceof CheckboxList && $component->getName() !== 'mapped_users');

        if ($state) {
            $entitiesComponents
                ->each(function (CheckboxList $component) use ($set): void {
                    $set($component->getName(), array_keys($component->getOptions()));
                });
        } else {
            $entitiesComponents
                ->each(fn (CheckboxList $component): CheckboxList => $component->state([]));
        }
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
