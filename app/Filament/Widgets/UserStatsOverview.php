<?php

namespace App\Filament\Widgets;

use App\Models\User;
use App\Support\OnlineUserTracker;
use Carbon\Carbon;
use Filament\Support\Enums\IconPosition;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;

class UserStatsOverview extends StatsOverviewWidget
{
    protected static ?int $sort = 1;

    protected ?string $pollingInterval = '30s';

    protected ?string $heading = 'User Statistics';

    protected int | array | null $columns = [
        'md' => 2,
        'lg' => 3,
        '2xl' => 4,
    ];

    protected function getStats(): array
    {
        $totalUsers = User::count();
        $activeUsers = User::where('suspended', false)->count();
        $suspendedUsers = User::where('suspended', true)->count();
        $newThisMonth = User::where('created_at', '>=', Carbon::now()->startOfMonth())->count();
        $withRoles = User::has('roles')->count();

        $activeRate = $totalUsers > 0 ? round(($activeUsers / $totalUsers) * 100, 1) : 0;

        $onlineNow = OnlineUserTracker::getOnlineCount();
        $recentCount = count(OnlineUserTracker::getRecentlyOnline());
        $mobileActiveToday = OnlineUserTracker::getMobileActiveUserCountToday();
        $topDept = OnlineUserTracker::getTopDepartmentByActiveUsersToday();

        return [
            Stat::make('Total Users', number_format($totalUsers))
                ->description("{$withRoles} with assigned roles")
                ->descriptionIcon('heroicon-m-users', IconPosition::Before)
                ->color('primary'),

            Stat::make('Active Users', number_format($activeUsers))
                ->description("{$activeRate}% of total users")
                ->descriptionIcon('heroicon-m-check-circle', IconPosition::Before)
                ->color('success'),

            Stat::make('Suspended Users', number_format($suspendedUsers))
                ->description($suspendedUsers > 0 ? 'Currently restricted' : 'No suspended accounts')
                ->descriptionIcon('heroicon-m-no-symbol', IconPosition::Before)
                ->color($suspendedUsers > 0 ? 'danger' : 'gray'),

            Stat::make('New This Month', number_format($newThisMonth))
                ->description('Joined in ' . Carbon::now()->format('F Y'))
                ->descriptionIcon('heroicon-m-user-plus', IconPosition::Before)
                ->color('info'),

            Stat::make('Online Now', number_format($onlineNow))
                ->description("{$recentCount} active in last 30 minutes")
                ->descriptionIcon('heroicon-m-signal', IconPosition::Before)
                ->color($onlineNow > 0 ? 'success' : 'gray'),

            Stat::make('Mobile Active Today', number_format($mobileActiveToday))
                ->description('Unique users via the mobile app')
                ->descriptionIcon('heroicon-m-device-phone-mobile', IconPosition::Before)
                ->color($mobileActiveToday > 0 ? 'info' : 'gray'),

            Stat::make('Top Department Today', $topDept ? $topDept['department'] : 'No activity yet')
                ->description($topDept ? number_format($topDept['users']) . ' unique users' : 'No activity recorded')
                ->descriptionIcon('heroicon-m-building-office-2', IconPosition::Before)
                ->color('warning'),
        ];
    }
}
