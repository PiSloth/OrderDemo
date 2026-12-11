<x-filament-widgets::widget>
    <style>
        .activity-dashboard {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 1.25rem;
        }

        .activity-table-wrap {
            overflow-x: auto;
            max-height: 22rem;
            overflow-y: auto;
        }

        .activity-table {
            width: 100%;
            border-collapse: separate;
            border-spacing: 0;
            text-align: left;
        }

        .activity-table th {
            position: sticky;
            top: 0;
            z-index: 1;
            padding: .65rem .75rem;
            color: #6b7280;
            background: #f9fafb;
            font-size: .7rem;
            font-weight: 600;
            letter-spacing: .04em;
            text-transform: uppercase;
        }

        .activity-table td {
            padding: .75rem;
            border-bottom: 1px solid #e5e7eb;
            vertical-align: middle;
        }

        .activity-table tbody tr:last-child td { border-bottom: 0; }
        .activity-user { min-width: 12rem; }
        .activity-user-name { color: #111827; font-size: .875rem; font-weight: 600; }
        .activity-user-email { margin-top: .15rem; color: #6b7280; font-size: .75rem; }
        .activity-status { display: inline-flex; align-items: center; gap: .4rem; white-space: nowrap; color: #4b5563; font-size: .75rem; }
        .activity-source { display: inline-block; margin-top: .35rem; padding: .15rem .45rem; border: 1px solid #e5e7eb; border-radius: 9999px; color: #4b5563; font-size: .65rem; font-weight: 600; white-space: nowrap; }
        .activity-source.is-mobile { border-color: #bfdbfe; background: #eff6ff; color: #1d4ed8; }
        .activity-dot { width: .5rem; height: .5rem; border-radius: 9999px; background: #10b981; }
        .activity-dot.is-recent { background: #f59e0b; }
        .activity-department { color: #374151; font-size: .8rem; }
        .activity-rank { width: 2rem; color: #6b7280; font-size: .8rem; font-weight: 600; }
        .activity-rank.is-first { color: #b45309; }
        .activity-visits { min-width: 9rem; text-align: right !important; }
        .activity-count { color: #111827; font-size: .8rem; font-weight: 600; white-space: nowrap; }
        .activity-meter { height: .35rem; margin-top: .4rem; overflow: hidden; border-radius: 9999px; background: #e5e7eb; }
        .activity-meter-fill { height: 100%; border-radius: inherit; background: #6366f1; }
        .activity-meter-fill.is-first { background: #f59e0b; }
        .activity-empty { padding: 2rem 1rem; color: #6b7280; font-size: .875rem; text-align: center; }

        .dark .activity-table th { color: #9ca3af; background: #1f2937; }
        .dark .activity-table td { border-color: rgba(255, 255, 255, .1); }
        .dark .activity-user-name, .dark .activity-count { color: #f9fafb; }
        .dark .activity-user-email, .dark .activity-status, .dark .activity-department, .dark .activity-rank { color: #9ca3af; }
        .dark .activity-meter { background: rgba(255, 255, 255, .12); }
        .dark .activity-source { border-color: rgba(255, 255, 255, .15); color: #d1d5db; }
        .dark .activity-source.is-mobile { border-color: rgba(59, 130, 246, .4); background: rgba(59, 130, 246, .15); color: #93c5fd; }

        @media (max-width: 767px) {
            .activity-dashboard { grid-template-columns: minmax(0, 1fr); }
            .activity-table th, .activity-table td { padding: .65rem .5rem; }
        }
    </style>

    <div wire:poll.30s class="activity-dashboard">
        <x-filament::section>
            <x-slot name="heading">Recently Online Users</x-slot>
            <x-slot name="description">Active within the last 30 minutes · live from cache</x-slot>

            @if (empty($recentUsers))
                <div class="activity-empty">No recently online users recorded yet.</div>
            @else
                <div class="activity-table-wrap">
                    <table class="activity-table">
                        <thead>
                            <tr>
                                <th scope="col">User</th>
                                <th scope="col">Department</th>
                                <th scope="col">Activity</th>
                            </tr>
                        </thead>
                        <tbody>
                            @foreach ($recentUsers as $user)
                                <tr>
                                    <td class="activity-user">
                                        <div class="activity-user-name">{{ $user['name'] }}</div>
                                        <div class="activity-user-email">{{ $user['email'] }}</div>
                                    </td>
                                    <td class="activity-department">{{ $user['department'] }}</td>
                                    <td>
                                        <span class="activity-status">
                                            <span class="activity-dot {{ $user['is_online'] ? '' : 'is-recent' }}"></span>
                                            {{ $user['is_online'] ? 'Online now' : $user['last_seen_human'] }}
                                        </span>
                                        <div><span class="activity-source {{ ($user['source'] ?? 'web') === 'mobile' ? 'is-mobile' : '' }}">{{ ($user['source'] ?? 'web') === 'mobile' ? 'Mobile app' : 'Web' }}</span></div>
                                    </td>
                                </tr>
                            @endforeach
                        </tbody>
                    </table>
                </div>
            @endif
        </x-filament::section>

        <x-filament::section>
            <x-slot name="heading">Daily Active Users by Department</x-slot>
            <x-slot name="description">Unique users by assigned department; web and mobile counts may overlap</x-slot>

            @if (empty($departmentUsers))
                <div class="activity-empty">No active users recorded yet today.</div>
            @else
                @php
                    $maxUsers = max(1, (int) ($departmentUsers[0]['users'] ?? 1));
                @endphp
                <div class="activity-table-wrap">
                    <table class="activity-table">
                        <thead>
                            <tr>
                                <th scope="col">#</th>
                                <th scope="col">Department</th>
                                <th scope="col" style="text-align: right">Web</th>
                                <th scope="col" style="text-align: right">Mobile app</th>
                                <th scope="col" style="text-align: right">All unique</th>
                            </tr>
                        </thead>
                        <tbody>
                            @foreach ($departmentUsers as $index => $row)
                                @php
                                    $pct = min(100, round(($row['users'] / $maxUsers) * 100));
                                @endphp
                                <tr>
                                    <td class="activity-rank {{ $index === 0 ? 'is-first' : '' }}">{{ $index + 1 }}</td>
                                    <td class="activity-department">{{ $row['department'] }}</td>
                                    <td class="activity-visits"><div class="activity-count">{{ number_format($row['web_users']) }}</div></td>
                                    <td class="activity-visits"><div class="activity-count">{{ number_format($row['mobile_users']) }}</div></td>
                                    <td class="activity-visits">
                                        <div class="activity-count">{{ number_format($row['users']) }} {{ $row['users'] === 1 ? 'user' : 'users' }}</div>
                                        <div class="activity-meter" aria-label="{{ $pct }}% of the busiest department">
                                            <div class="activity-meter-fill {{ $index === 0 ? 'is-first' : '' }}" style="width: {{ $pct }}%"></div>
                                        </div>
                                    </td>
                                </tr>
                            @endforeach
                        </tbody>
                    </table>
                </div>
            @endif
        </x-filament::section>
    </div>
</x-filament-widgets::widget>
