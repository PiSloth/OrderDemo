<?php

namespace App\Filament\Widgets;

use App\Models\User;
use App\Support\OnlineUserTracker;
use Carbon\Carbon;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;

class UserStatsOverview extends StatsOverviewWidget
{
    protected static ?int $sort = 1;

    protected ?string $pollingInterval = '30s';

    protected ?string $heading = 'User Statistics';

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
        $topDept = OnlineUserTracker::getTopDepartmentByActiveUsersToday();

        return [
            Stat::make('Total Users', number_format($totalUsers))
                ->description("{$withRoles} with assigned roles")
                ->descriptionIcon('heroicon-m-users')
                ->color('primary'),

            Stat::make('Active Users', number_format($activeUsers))
                ->description("{$activeRate}% of total users")
                ->descriptionIcon('heroicon-m-check-circle')
                ->color('success'),

            Stat::make('Suspended Users', number_format($suspendedUsers))
                ->description($suspendedUsers > 0 ? 'Currently restricted' : 'No suspended accounts')
                ->descriptionIcon('heroicon-m-no-symbol')
                ->color($suspendedUsers > 0 ? 'danger' : 'gray'),

            Stat::make('New This Month', number_format($newThisMonth))
                ->description('Joined in ' . Carbon::now()->format('F Y'))
                ->descriptionIcon('heroicon-m-user-plus')
                ->color('info'),

            Stat::make('Online Now', number_format($onlineNow))
                ->description("{$recentCount} active in last 30 min (cache)")
                ->descriptionIcon('heroicon-m-signal')
                ->color($onlineNow > 0 ? 'success' : 'gray'),

            Stat::make('Top Active Department (Today)', $topDept ? $topDept['department'] : 'No activity yet')
                ->description($topDept ? number_format($topDept['users']) . ' unique users today' : 'Tracked via cache')
                ->descriptionIcon('heroicon-m-building-office-2')
                ->color('warning'),
        ];
    }
}
