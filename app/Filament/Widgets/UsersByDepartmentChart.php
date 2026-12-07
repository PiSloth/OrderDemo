<?php

namespace App\Filament\Widgets;

use App\Models\Department;
use App\Models\User;
use Filament\Widgets\ChartWidget;

class UsersByDepartmentChart extends ChartWidget
{
    protected static ?int $sort = 2;

    protected ?string $heading = 'Active Users by Department';

    protected ?string $description = 'Distribution of non-suspended users across departments';

    protected int | string | array $columnSpan = 'full';

    protected ?string $maxHeight = '300px';

    protected function getData(): array
    {
        $departments = Department::query()
            ->withCount(['users' => fn ($query) => $query->where('suspended', false)])
            ->orderByDesc('users_count')
            ->get();

        $labels = $departments->pluck('name')->all();
        $counts = $departments->pluck('users_count')->all();

        $unassignedCount = User::where('suspended', false)
            ->whereNull('department_id')
            ->count();

        if ($unassignedCount > 0) {
            $labels[] = 'Unassigned';
            $counts[] = $unassignedCount;
        }

        return [
            'datasets' => [
                [
                    'label' => 'Active Users',
                    'data' => $counts,
                    'backgroundColor' => '#f59e0b',
                    'borderColor' => '#d97706',
                    'borderWidth' => 1,
                ],
            ],
            'labels' => $labels,
        ];
    }

    protected function getType(): string
    {
        return 'bar';
    }
}
