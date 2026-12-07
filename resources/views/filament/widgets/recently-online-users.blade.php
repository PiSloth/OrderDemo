<x-filament-widgets::widget>
    <div wire:poll.30s class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {{-- Recently Online Users --}}
        <x-filament::section>
            <x-slot name="heading">
                Recently Online Users
            </x-slot>
            <x-slot name="description">
                Active within the last 30 minutes (live from cache, no DB queries)
            </x-slot>

            @if (empty($recentUsers))
                <div class="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                    No recently online users recorded yet.
                </div>
            @else
                <div class="divide-y divide-gray-200 dark:divide-white/10 max-h-80 overflow-y-auto pr-1">
                    @foreach ($recentUsers as $user)
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <div class="flex items-center gap-3 min-w-0">
                                <span
                                    class="inline-block h-2.5 w-2.5 shrink-0 rounded-full {{ $user['is_online'] ? 'bg-emerald-500' : 'bg-amber-400' }}"
                                    title="{{ $user['is_online'] ? 'Online now' : 'Recently active' }}"
                                ></span>
                                <div class="min-w-0">
                                    <div class="truncate text-sm font-semibold text-gray-900 dark:text-white">
                                        {{ $user['name'] }}
                                    </div>
                                    <div class="truncate text-xs text-gray-500 dark:text-gray-400">
                                        {{ $user['email'] }}
                                    </div>
                                </div>
                            </div>

                            <div class="flex shrink-0 flex-col items-end gap-1">
                                <x-filament::badge color="info" size="sm">
                                    {{ $user['department'] }}
                                </x-filament::badge>
                                <span class="text-xs text-gray-500 dark:text-gray-400">
                                    {{ $user['is_online'] ? 'Online' : $user['last_seen_human'] }}
                                </span>
                            </div>
                        </div>
                    @endforeach
                </div>
            @endif
        </x-filament::section>

        {{-- Most Visitor Departments Today --}}
        <x-filament::section>
            <x-slot name="heading">
                Most Visitor Departments (Today)
            </x-slot>
            <x-slot name="description">
                Active department visits recorded today in cache (counted per 5-min user window)
            </x-slot>

            @if (empty($departmentVisits))
                <div class="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                    No department visits recorded yet today.
                </div>
            @else
                @php
                    $maxVisits = max(1, (int) ($departmentVisits[0]['visits'] ?? 1));
                @endphp
                <div class="space-y-3 max-h-80 overflow-y-auto pr-1">
                    @foreach ($departmentVisits as $index => $row)
                        @php
                            $pct = min(100, round(($row['visits'] / $maxVisits) * 100));
                        @endphp
                        <div class="space-y-1">
                            <div class="flex items-center justify-between gap-2 text-sm">
                                <div class="flex items-center gap-2 min-w-0">
                                    <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold {{ $index === 0 ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300' }}">
                                        {{ $index + 1 }}
                                    </span>
                                    <span class="truncate font-medium text-gray-900 dark:text-white">
                                        {{ $row['department'] }}
                                    </span>
                                </div>
                                <x-filament::badge color="{{ $index === 0 ? 'warning' : 'gray' }}" size="sm">
                                    {{ number_format($row['visits']) }} {{ $row['visits'] === 1 ? 'visit' : 'visits' }}
                                </x-filament::badge>
                            </div>
                            <div class="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                                <div
                                    class="h-full rounded-full {{ $index === 0 ? 'bg-amber-500' : 'bg-primary-500' }}"
                                    style="width: {{ $pct }}%"
                                ></div>
                            </div>
                        </div>
                    @endforeach
                </div>
            @endif
        </x-filament::section>
    </div>
</x-filament-widgets::widget>
