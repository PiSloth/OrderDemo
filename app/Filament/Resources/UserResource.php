<?php

namespace App\Filament\Resources;

use App\Filament\Resources\UserResource\Pages;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Location;
use App\Models\OfficePosition;
use App\Models\Position;
use App\Models\User;
use BackedEnum;
use Filament\Actions;
use Filament\Forms;
use Filament\Notifications\Notification;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Grid;
use Filament\Schemas\Components\Image;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Schema;
use Filament\Tables;
use Filament\Tables\Table;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Livewire\Features\SupportFileUploads\TemporaryUploadedFile;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use UnitEnum;

class UserResource extends Resource
{
    protected static ?string $model = User::class;

    protected static string | BackedEnum | null $navigationIcon = 'heroicon-o-users';

    protected static string | UnitEnum | null $navigationGroup = 'Access Control';

    protected static ?int $navigationSort = 1;

    public static function form(Schema $schema): Schema
    {
        return $schema
            ->columns(1)
            ->components([
                Section::make('Account Credentials')
                    ->description('Basic login information and profile photo.')
                    ->icon('heroicon-o-user-circle')
                    ->columnSpanFull()
                    ->schema([
                        Grid::make(['default' => 1, 'lg' => 4])
                            ->schema([
                                Grid::make(1)
                                    ->columnSpan(['default' => 1, 'lg' => 1])
                                    ->schema([
                                        Image::make(
                                            url: function (Get $get, ?User $record): string {
                                                $photo = $get('profile_photo_path');

                                                if (is_array($photo)) {
                                                    $photo = reset($photo);
                                                }

                                                if ($photo instanceof TemporaryUploadedFile && $photo->isPreviewable()) {
                                                    return $photo->temporaryUrl();
                                                }

                                                if (is_string($photo) && filled($photo)) {
                                                    return self::getProfilePhotoUrlForPath($photo);
                                                }

                                                return self::getCurrentProfilePhotoUrl($record);
                                            },
                                            alt: fn (?User $record): string => 'Profile photo of ' . ($record?->name ?? 'user'),
                                        )
                                            ->imageSize(104)
                                            ->alignCenter()
                                            ->extraAttributes([
                                                'class' => 'rounded-full object-cover ring-4 ring-primary-100 shadow-md dark:ring-primary-900',
                                            ]),
                                        Forms\Components\FileUpload::make('profile_photo_path')
                                            ->label('Change photo')
                                            ->helperText('Upload an image up to 2 MB.')
                                            ->image()
                                            ->disk('public')
                                            ->visibility('public')
                                            ->directory('profile-photos')
                                            ->fetchFileInformation(false)
                                            ->getUploadedFileUsing(fn (): ?array => null)
                                            ->panelLayout('compact')
                                            ->uploadButtonPosition('center')
                                            ->imagePreviewHeight('96px')
                                            ->maxSize(2048)
                                            ->alignCenter()
                                            ->live(),
                                    ]),
                                Grid::make(['default' => 1, 'md' => 2])
                                    ->columnSpan(['default' => 1, 'lg' => 3])
                                    ->schema([
                                        Forms\Components\TextInput::make('name')
                                            ->label('Full Name')
                                            ->required()
                                            ->maxLength(255),
                                        Forms\Components\TextInput::make('email')
                                            ->label('Email Address')
                                            ->email()
                                            ->unique(ignoreRecord: true)
                                            ->required()
                                            ->maxLength(255),
                                        Forms\Components\TextInput::make('password')
                                            ->label('Password')
                                            ->password()
                                            ->autocomplete('new-password')
                                            ->revealable()
                                            ->suffixAction(
                                                Actions\Action::make('generatePassword')
                                                    ->label('Generate password')
                                                    ->icon('heroicon-m-sparkles')
                                                    ->tooltip('Generate a secure 20-character password')
                                                    ->action(fn (Forms\Components\TextInput $component) => $component->state(Str::password(20)))
                                            )
                                            ->dehydrateStateUsing(fn ($state) => Hash::make($state))
                                            ->dehydrated(fn ($state) => filled($state))
                                            ->required(fn (string $context): bool => $context === 'create')
                                            ->helperText(fn (string $context): ?string => $context === 'edit' ? 'Leave blank to keep the current password.' : null)
                                            ->minLength(8)
                                            ->maxLength(255),
                                        Forms\Components\Toggle::make('suspended')
                                            ->label('Suspended Account')
                                            ->helperText('Suspended users cannot sign in.')
                                            ->onColor('danger')
                                            ->inline(false)
                                            ->default(false),
                                    ]),
                            ]),
                    ]),

                Section::make('Roles & Permissions')
                    ->description('Spatie roles and any extra permissions granted directly to this user.')
                    ->icon('heroicon-o-shield-check')
                    ->columnSpanFull()
                    ->columns(['default' => 1, 'md' => 2])
                    ->schema([
                        Forms\Components\Select::make('roles')
                            ->label('Roles')
                            ->relationship(
                                name: 'roles',
                                titleAttribute: 'name',
                                modifyQueryUsing: fn ($query) => $query
                                    ->where('guard_name', 'web')
                                    ->orderBy('name'),
                            )
                            ->multiple()
                            ->options(fn (): array => Role::query()
                                ->where('guard_name', 'web')
                                ->orderBy('name')
                                ->pluck('name', 'id')
                                ->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->optionsLimit(200),
                        Forms\Components\Select::make('permissions')
                            ->label('Direct Permissions')
                            ->relationship(
                                name: 'permissions',
                                titleAttribute: 'name',
                                modifyQueryUsing: fn ($query) => $query
                                    ->where('guard_name', 'web')
                                    ->orderBy('name'),
                            )
                            ->multiple()
                            ->options(fn (): array => Permission::query()
                                ->where('guard_name', 'web')
                                ->orderBy('name')
                                ->pluck('name', 'id')
                                ->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->optionsLimit(500),
                    ]),

                Section::make('Organization & Placement')
                    ->description('Where this user works and their position in the company.')
                    ->icon('heroicon-o-building-office-2')
                    ->columnSpanFull()
                    ->columns(['default' => 1, 'md' => 2, 'xl' => 3])
                    ->schema([
                        Forms\Components\Select::make('department_id')
                            ->label('Department')
                            ->relationship('department', 'name', fn ($query) => $query->orderBy('name'))
                            ->options(fn (): array => Department::query()->orderBy('name')->pluck('name', 'id')->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->required(),
                        Forms\Components\Select::make('location_id')
                            ->label('Location')
                            ->relationship('location', 'name', fn ($query) => $query->orderBy('name'))
                            ->options(fn (): array => Location::query()->orderBy('name')->pluck('name', 'id')->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->required(fn (string $operation, ?User $record): bool =>
                                $operation === 'create' || filled($record?->location_id)
                            ),
                        Forms\Components\Select::make('branch_id')
                            ->label('Branch')
                            ->relationship('branch', 'name', fn ($query) => $query->orderBy('name'))
                            ->options(fn (): array => Branch::query()->orderBy('name')->pluck('name', 'id')->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->required(),
                        Forms\Components\Select::make('position_id')
                            ->label('Order Rule')
                            ->relationship('position', 'name', fn ($query) => $query->orderBy('name'))
                            ->options(fn (): array => Position::query()->orderBy('name')->pluck('name', 'id')->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->required(),
                        Forms\Components\Select::make('office_position_id')
                            ->label('Office Position')
                            ->relationship('officePosition', 'name', fn ($query) => $query->orderBy('name'))
                            ->options(fn (): array => OfficePosition::query()->orderBy('name')->pluck('name', 'id')->all())
                            ->searchable()
                            ->getSearchResultsUsing(null)
                            ->dynamicOptions(false)
                            ->native(false)
                            ->nullable(),
                        Forms\Components\DatePicker::make('employment_start_date')
                            ->label('Employment Start Date')
                            ->native(false)
                            ->displayFormat('d M Y')
                            ->nullable(),
                    ]),
            ]);
    }

    private static function getCurrentProfilePhotoUrl(?User $record): string
    {
        $path = trim((string) $record?->profile_photo_path);

        if ($path === '') {
            return asset('images/admin-icon.png');
        }

        return self::getProfilePhotoUrlForPath($path);
    }

    private static function getProfilePhotoUrlForPath(string $path): string
    {
        $path = trim($path);

        if ($path === '') {
            return asset('images/admin-icon.png');
        }

        if (Str::startsWith($path, ['http://', 'https://'])) {
            return $path;
        }

        $path = preg_replace('#^(public/|storage/)#', '', ltrim($path, '/'));

        return url('storage/' . ltrim($path, '/'));
    }

    public static function table(Table $table): Table
    {
        return $table
            ->columns([
                Tables\Columns\ImageColumn::make('profile_photo_path')
                    ->label('')
                    ->disk('public')
                    ->circular()
                    ->defaultImageUrl(fn (User $record): string => 'https://ui-avatars.com/api/?name=' . urlencode($record->name)),
                Tables\Columns\TextColumn::make('name')
                    ->searchable()
                    ->sortable()
                    ->weight('bold'),
                Tables\Columns\TextColumn::make('email')
                    ->searchable()
                    ->sortable()
                    ->copyable(),
                Tables\Columns\TextColumn::make('roles.name')
                    ->badge()
                    ->color(fn (string $state): string => match ($state) {
                        'super_admin' => 'danger',
                        'admin' => 'warning',
                        default => 'info',
                    })
                    ->searchable(),
                Tables\Columns\TextColumn::make('department.name')
                    ->sortable()
                    ->searchable()
                    ->placeholder('Unassigned'),
                Tables\Columns\TextColumn::make('location.name')
                    ->sortable()
                    ->searchable()
                    ->toggleable(isToggledHiddenByDefault: true),
                Tables\Columns\TextColumn::make('position.name')
                    ->label('Order Rule')
                    ->sortable()
                    ->searchable()
                    ->toggleable(isToggledHiddenByDefault: true),
                Tables\Columns\TextColumn::make('officePosition.name')
                    ->label('Office Position')
                    ->sortable()
                    ->searchable()
                    ->placeholder('None'),
                Tables\Columns\TextColumn::make('branch.name')
                    ->sortable()
                    ->toggleable(isToggledHiddenByDefault: true),
                Tables\Columns\IconColumn::make('suspended')
                    ->label('Status')
                    ->state(fn (User $record): bool => ! (bool) $record->suspended)
                    ->boolean()
                    ->trueIcon('heroicon-o-check-circle')
                    ->falseIcon('heroicon-o-x-circle')
                    ->trueColor('success')
                    ->falseColor('danger')
                    ->tooltip(fn (User $record): string => $record->suspended ? 'Suspended' : 'Active')
                    ->sortable(),
                Tables\Columns\TextColumn::make('created_at')
                    ->dateTime()
                    ->sortable()
                    ->toggleable(isToggledHiddenByDefault: true),
            ])
            ->filters([
                Tables\Filters\SelectFilter::make('department')
                    ->relationship('department', 'name'),
                Tables\Filters\SelectFilter::make('branch')
                    ->relationship('branch', 'name'),
                Tables\Filters\SelectFilter::make('roles')
                    ->relationship('roles', 'name'),
                Tables\Filters\TernaryFilter::make('suspended')
                    ->label('Account Status')
                    ->placeholder('All users')
                    ->trueLabel('Suspended users')
                    ->falseLabel('Active users')
                    ->default(false),
            ])
            ->recordActions([
                Actions\Action::make('changePassword')
                    ->label('Password')
                    ->icon('heroicon-o-key')
                    ->color('gray')
                    ->schema([
                        Forms\Components\TextInput::make('new_password')
                            ->label('New Password')
                            ->password()
                            ->required()
                            ->minLength(8),
                        Forms\Components\TextInput::make('new_password_confirmation')
                            ->label('Confirm Password')
                            ->password()
                            ->required()
                            ->same('new_password'),
                    ])
                    ->action(function (User $record, array $data): void {
                        $record->update([
                            'password' => Hash::make($data['new_password']),
                        ]);

                        Notification::make()
                            ->title('Password changed successfully')
                            ->success()
                            ->send();
                    }),
                Actions\Action::make('toggleSuspend')
                    ->label(fn (User $record): string => $record->suspended ? 'Unsuspend' : 'Suspend')
                    ->icon(fn (User $record): string => $record->suspended ? 'heroicon-o-check-circle' : 'heroicon-o-no-symbol')
                    ->color(fn (User $record): string => $record->suspended ? 'success' : 'warning')
                    ->requiresConfirmation()
                    ->action(function (User $record): void {
                        if ($record->id === Auth::id()) {
                            Notification::make()
                                ->title('You cannot suspend your own account.')
                                ->danger()
                                ->send();

                            return;
                        }

                        $record->update(['suspended' => ! $record->suspended]);

                        Notification::make()
                            ->title($record->suspended ? 'User suspended' : 'User unsuspended')
                            ->success()
                            ->send();
                    }),
                Actions\EditAction::make(),
                Actions\DeleteAction::make()
                    ->before(function (Actions\DeleteAction $action, User $record): void {
                        $relatedRecords = [];

                        if ($record->psiProducts()->count() > 0) {
                            $relatedRecords[] = 'PSI Products';
                        }
                        if ($record->psiPrices()->count() > 0) {
                            $relatedRecords[] = 'PSI Prices';
                        }
                        if ($record->psiOrders()->count() > 0) {
                            $relatedRecords[] = 'PSI Orders';
                        }
                        if ($record->orders()->count() > 0) {
                            $relatedRecords[] = 'Orders';
                        }
                        if ($record->realSales()->count() > 0) {
                            $relatedRecords[] = 'Real Sales';
                        }
                        if ($record->stockTransactions()->count() > 0) {
                            $relatedRecords[] = 'Stock Transactions';
                        }
                        if ($record->dailyReportRecords()->count() > 0) {
                            $relatedRecords[] = 'Daily Report Records';
                        }
                        if ($record->assignedTodos()->count() > 0 || $record->createdTodos()->count() > 0) {
                            $relatedRecords[] = 'Todo Items';
                        }
                        if ($record->taskComments()->count() > 0) {
                            $relatedRecords[] = 'Task Comments';
                        }

                        if (! empty($relatedRecords)) {
                            Notification::make()
                                ->title('Cannot delete user')
                                ->body('Associated records exist in: ' . implode(', ', $relatedRecords) . '. Please reassign or delete them first.')
                                ->danger()
                                ->persistent()
                                ->send();

                            $action->halt();
                        }
                    }),
            ])
            ->toolbarActions([
                Actions\BulkActionGroup::make([
                    Actions\DeleteBulkAction::make(),
                ]),
            ]);
    }

    public static function getRelations(): array
    {
        return [
            //
        ];
    }

    public static function getPages(): array
    {
        return [
            'index' => Pages\ListUsers::route('/'),
            'create' => Pages\CreateUser::route('/create'),
            'edit' => Pages\EditUser::route('/{record}/edit'),
        ];
    }
}
