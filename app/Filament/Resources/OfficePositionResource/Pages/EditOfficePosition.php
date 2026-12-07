<?php

namespace App\Filament\Resources\OfficePositionResource\Pages;

use App\Filament\Resources\OfficePositionResource;
use App\Models\OfficePosition;
use App\Models\User;
use Filament\Actions;
use Filament\Resources\Pages\EditRecord;

class EditOfficePosition extends EditRecord
{
    protected static string $resource = OfficePositionResource::class;

    protected function getHeaderActions(): array
    {
        return [
            Actions\DeleteAction::make()
                ->before(function (OfficePosition $record): void {
                    User::where('office_position_id', $record->id)->update(['office_position_id' => null]);
                }),
        ];
    }
}
