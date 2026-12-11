<?php

namespace App\Filament\Widgets;

use App\Support\OnlineUserTracker;
use Filament\Widgets\Widget;

class RecentlyOnlineUsersWidget extends Widget
{
    protected static ?int $sort = 2;

    protected int | string | array $columnSpan = 'full';

    protected string $view = 'filament.widgets.recently-online-users';

    public function getViewData(): array
    {
        return [
            'recentUsers' => OnlineUserTracker::getRecentlyOnline(),
            'departmentUsers' => OnlineUserTracker::getDepartmentUserCountsToday(),
        ];
    }
}
