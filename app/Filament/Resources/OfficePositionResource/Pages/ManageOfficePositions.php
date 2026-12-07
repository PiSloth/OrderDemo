<?php

namespace App\Filament\Resources\OfficePositionResource\Pages;

use App\Filament\Resources\OfficePositionResource;
use Filament\Actions;
use Filament\Resources\Pages\ManageRecords;

class ManageOfficePositions extends ManageRecords
{
    protected static string $resource = OfficePositionResource::class;

    protected function getHeaderActions(): array
    {
        return [
            Actions\CreateAction::make(),
        ];
    }
}
