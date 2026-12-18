import React, { useState, useMemo } from 'react';
import { Link, router } from '@inertiajs/react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {
    AlertTriangle,
    ArrowUpRight,
    Bell,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Filter,
    Package,
    RefreshCw,
    Search,
    User,
    X,
} from 'lucide-react';
import AppLayout from '../../Layouts/AppLayout';
import { AppButton } from '../../components/UI/AppButton';
import BrowserPushToggle from '../../components/Notifications/BrowserPushToggle';

dayjs.extend(relativeTime);

const PRIORITY_STYLES = {
    urgent: {
        badge: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30',
        tile: 'border-rose-200/90 bg-rose-50/70 hover:bg-rose-100/80 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-200',
        dot: 'bg-rose-500',
        label: 'Urgent',
    },
    high: {
        badge: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30',
        tile: 'border-amber-200/90 bg-amber-50/70 hover:bg-amber-100/80 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 dark:text-amber-200',
        dot: 'bg-amber-500',
        label: 'High',
    },
    medium: {
        badge: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/30',
        tile: 'border-sky-200/90 bg-sky-50/70 hover:bg-sky-100/80 text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:hover:bg-sky-500/20 dark:text-sky-200',
        dot: 'bg-sky-500',
        label: 'Medium',
    },
    normal: {
        badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        tile: 'border-slate-200/90 bg-slate-50/70 hover:bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-200',
        dot: 'bg-slate-400',
        label: 'Normal',
    },
};

const STATUS_ACCENT = {
    1: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    2: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
    3: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200',
    4: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
    5: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
    6: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200',
};

export default function NotificationsIndex({
    summary = { total_actionable: 0, by_priority: {}, modules: {} },
    counts = { total_actionable: 0, by_module: {}, by_category: {}, by_priority: {} },
    feed = { items: [], meta: { current_page: 1, per_page: 20, total: 0, last_page: 1 } },
    modules = [],
    filters = {},
}) {
    const [searchInput, setSearchInput] = useState(filters.search || '');
    const [refreshing, setRefreshing] = useState(false);

    const orderSummary = summary?.modules?.order || { statuses: [], delay_buckets: [], total: 0 };
    const activeStatuses = (orderSummary.statuses || []).filter((s) => Number(s.count ?? 0) > 0);
    const delayBuckets = orderSummary.delay_buckets || [];
    const activePriorityCards = [
        { key: 'urgent', bucket: 'over_7_days', label: 'Urgent (> 7 days)', icon: AlertTriangle },
        { key: 'high', bucket: '3_to_7_days', label: 'High (3–7 days)', icon: Clock },
        { key: 'medium', bucket: '1_to_3_days', label: 'Medium (1–3 days)', icon: Clock },
        { key: 'normal', bucket: 'within_24h', label: 'Normal (< 24 hours)', icon: Package },
    ].filter((card) => {
        const value = Number(summary?.by_priority?.[card.key] ?? 0);
        const isActive = filters.delay_bucket === card.bucket || filters.priority === card.key;
        return value > 0 || isActive;
    });

    const allCategories = useMemo(() => {
        const list = [];
        modules.forEach((mod) => {
            (mod.categories || []).forEach((cat) => {
                list.push({ ...cat, module: mod.module, moduleLabel: mod.label });
            });
        });
        return list;
    }, [modules]);

    const applyFilters = (patch, resetPage = true) => {
        const next = {
            ...filters,
            ...patch,
            page: resetPage ? 1 : patch.page ?? feed.meta?.current_page ?? 1,
        };

        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined && !(k === 'module' && v === 'all')) {
                query[k] = v;
            }
        });

        router.get('/notifications', query, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const handleRefresh = () => {
        setRefreshing(true);
        router.reload({
            onFinish: () => setRefreshing(false),
        });
    };

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        applyFilters({ search: searchInput });
    };

    const clearFilters = () => {
        setSearchInput('');
        router.get('/notifications', {}, { preserveState: true, replace: true });
    };

    const hasActiveFeedFilters = Boolean(
        (filters.module && filters.module !== 'all') ||
            filters.category ||
            filters.delay_bucket ||
            filters.priority ||
            filters.search
    );

    const header = (
        <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-blue-600">
                <Bell className="h-4 w-4" />
            </div>
            <div className="min-w-0">
                <div className="flex items-center gap-2">
                    <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg dark:text-white">
                        Notification Center
                    </h1>
                    <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                        {counts.total_actionable ?? 0} actionable
                    </span>
                </div>
                <p className="hidden truncate text-xs text-slate-500 sm:block dark:text-slate-400">
                    Live operational queue grouped by Order status and delay time to action
                </p>
            </div>
        </div>
    );

    const actions = (
        <AppButton variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
        </AppButton>
    );

    return (
        <AppLayout title="Notification Center" header={header} actions={actions}>
            <div className="space-y-6">
                {/* Scheduled Web Push Browser Alerts Toggle */}
                <BrowserPushToggle />

                {/* Priority / Aging KPI Strip (only non-zero buckets) */}
                {activePriorityCards.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {activePriorityCards.map((card) => {
                            const style = PRIORITY_STYLES[card.key];
                            const value = Number(summary?.by_priority?.[card.key] ?? 0);
                            const active = filters.delay_bucket === card.bucket || filters.priority === card.key;
                            const Icon = card.icon;

                            return (
                                <button
                                    key={card.key}
                                    type="button"
                                    onClick={() =>
                                        applyFilters({
                                            delay_bucket: active ? '' : card.bucket,
                                            priority: '',
                                        })
                                    }
                                    className={`flex items-center justify-between rounded-2xl border p-4 text-left transition-all ${
                                        active
                                            ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/10'
                                            : 'border-stone-200/80 bg-white hover:border-stone-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                                            <span className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                                                {card.label}
                                            </span>
                                        </div>
                                        <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                                            {value}
                                        </p>
                                    </div>
                                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${style.badge}`}>
                                        <Icon className="h-4 w-4" />
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Section 1: Order Status x Delay Time Board */}
                <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                Orders by Status &amp; Delay Time
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Click a status header to open its workflow queue, or click any delay bucket to view those exact orders.
                            </p>
                        </div>
                    </div>

                    {activeStatuses.length === 0 ? (
                        <div className="rounded-2xl border border-stone-200/80 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                            <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                All caught up
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                No pending orders currently require your action.
                            </p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {activeStatuses.map((status) => {
                                const nonZeroGroups = (status.delay_groups || []).filter(
                                    (g) => Number(g.count ?? 0) > 0
                                );

                                return (
                                    <div
                                        key={status.status_id}
                                        className="flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-white p-4 shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                                    >
                                        {/* Card Header */}
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                                                            STATUS_ACCENT[status.status_id] || STATUS_ACCENT[1]
                                                        }`}
                                                    >
                                                        Status {status.status_id}
                                                    </span>
                                                    <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                                                        {status.status_name}
                                                    </span>
                                                </div>
                                                <Link
                                                    href={status.workflow_url}
                                                    className="group mt-1.5 inline-flex items-center gap-1 text-sm font-bold text-slate-900 hover:text-blue-600 dark:text-white dark:hover:text-blue-400"
                                                >
                                                    <span>{status.label}</span>
                                                    <ArrowUpRight className="h-4 w-4 opacity-50 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
                                                </Link>
                                            </div>

                                            <Link
                                                href={status.list_url}
                                                title={`View all ${status.count} orders in ${status.label}`}
                                                className="flex h-10 min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-slate-900 px-2.5 text-base font-bold text-white transition-colors hover:bg-blue-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-blue-400"
                                            >
                                                {status.count}
                                            </Link>
                                        </div>

                                        {/* Delay Time Buckets Grid (non-zero only) */}
                                        <div className="mt-4 grid grid-cols-2 gap-2">
                                            {nonZeroGroups.map((group) => {
                                                const pStyle = PRIORITY_STYLES[group.priority] || PRIORITY_STYLES.normal;

                                                return (
                                                    <Link
                                                        key={group.key}
                                                        href={group.action_url}
                                                        title={`Open ${group.count} orders in ${status.label} (${group.label})`}
                                                        className={`group flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-all ${pStyle.tile}`}
                                                    >
                                                        <span className="flex items-center gap-1.5 truncate">
                                                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pStyle.dot}`} />
                                                            <span className="truncate">{group.short_label}</span>
                                                        </span>
                                                        <span className="flex items-center gap-1 font-bold">
                                                            <span>{group.count}</span>
                                                            <ArrowUpRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                                                        </span>
                                                    </Link>
                                                );
                                            })}
                                        </div>

                                        {/* Card Footer */}
                                        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                                            <span>
                                                {status.oldest_created_at
                                                    ? `Oldest: ${dayjs(status.oldest_created_at).fromNow()}`
                                                    : 'No pending items'}
                                            </span>
                                            <Link
                                                href={status.workflow_url}
                                                className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                            >
                                                {status.action_label} →
                                            </Link>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* Section 2: Actionable Feed */}
                <section className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
                    {/* Filter Bar */}
                    <div className="border-b border-slate-100 p-4 dark:border-slate-800">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex items-center gap-2">
                                <Filter className="h-4 w-4 text-slate-400" />
                                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Actionable Items
                                </h2>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {feed.meta?.total ?? 0}
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {/* Search */}
                                <form onSubmit={handleSearchSubmit} className="relative">
                                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="text"
                                        value={searchInput}
                                        onChange={(e) => setSearchInput(e.target.value)}
                                        placeholder="Order # or detail..."
                                        className="w-44 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                    />
                                </form>

                                {/* Module Filter */}
                                {modules.length > 1 && (
                                    <select
                                        value={filters.module || 'all'}
                                        onChange={(e) => applyFilters({ module: e.target.value, category: '' })}
                                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                    >
                                        <option value="all">All Modules</option>
                                        {modules.map((m) => (
                                            <option key={m.module} value={m.module}>
                                                {m.label}
                                            </option>
                                        ))}
                                    </select>
                                )}

                                {/* Category / Status Filter */}
                                <select
                                    value={filters.category || ''}
                                    onChange={(e) => applyFilters({ category: e.target.value })}
                                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                    <option value="">All Statuses</option>
                                    {allCategories.map((cat) => (
                                        <option key={cat.key} value={cat.key}>
                                            {cat.label}
                                        </option>
                                    ))}
                                </select>

                                {/* Delay Bucket Filter */}
                                <select
                                    value={filters.delay_bucket || ''}
                                    onChange={(e) => applyFilters({ delay_bucket: e.target.value, priority: '' })}
                                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                    <option value="">All Delay Times</option>
                                    {delayBuckets.map((b) => (
                                        <option key={b.key} value={b.key}>
                                            {b.label} ({PRIORITY_STYLES[b.priority]?.label || b.priority})
                                        </option>
                                    ))}
                                </select>

                                {/* Sort */}
                                <select
                                    value={filters.sort || 'oldest'}
                                    onChange={(e) => applyFilters({ sort: e.target.value })}
                                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                    <option value="oldest">Most Delayed First</option>
                                    <option value="newest">Newest First</option>
                                </select>

                                {hasActiveFeedFilters && (
                                    <button
                                        type="button"
                                        onClick={clearFilters}
                                        className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                        <span>Clear</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Feed Items */}
                    {feed.items.length === 0 ? (
                        <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                            <CheckCircle2 className="mb-2 h-9 w-9 text-emerald-500" />
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                No matching notifications
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {hasActiveFeedFilters
                                    ? 'Try clearing or adjusting your active filters.'
                                    : 'There are currently no pending orders requiring your action.'}
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {feed.items.map((item) => {
                                const pStyle = PRIORITY_STYLES[item.priority] || PRIORITY_STYLES.normal;

                                return (
                                    <Link
                                        key={item.id}
                                        href={item.action_url}
                                        className="group flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/90 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/50"
                                    >
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${pStyle.badge}`}
                                                >
                                                    <span className={`h-1.5 w-1.5 rounded-full ${pStyle.dot}`} />
                                                    {pStyle.label}
                                                </span>
                                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                    {item.module}
                                                </span>
                                                {item.subject?.delay_label && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                        <Clock className="h-3 w-3" />
                                                        {item.subject.delay_label}
                                                    </span>
                                                )}
                                            </div>

                                            <p className="text-sm font-semibold text-slate-900 group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
                                                {item.title}
                                            </p>

                                            <p className="text-xs text-slate-600 dark:text-slate-400">
                                                {item.message}
                                            </p>

                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                                {item.actor?.name && (
                                                    <span className="inline-flex items-center gap-1">
                                                        <User className="h-3 w-3" />
                                                        {item.actor.name}
                                                    </span>
                                                )}
                                                {item.subject?.branch_name && (
                                                    <span>{item.subject.branch_name}</span>
                                                )}
                                                <span title={dayjs(item.created_at).format('YYYY-MM-DD HH:mm')}>
                                                    Created {dayjs(item.created_at).fromNow()}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                                            <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors group-hover:border-blue-300 group-hover:bg-blue-50 group-hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:group-hover:border-blue-500/40 dark:group-hover:bg-blue-500/15 dark:group-hover:text-blue-300">
                                                <span>{item.subject?.action_label || 'Open'}</span>
                                                <ArrowUpRight className="h-3.5 w-3.5" />
                                            </span>
                                        </div>
                                    </Link>
                                );
                            })}
                        </div>
                    )}

                    {/* Pagination Footer */}
                    {(feed.meta?.last_page ?? 1) > 1 && (
                        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                            <span>
                                Page <strong className="text-slate-900 dark:text-white">{feed.meta.current_page}</strong> of{' '}
                                <strong className="text-slate-900 dark:text-white">{feed.meta.last_page}</strong> ({feed.meta.total} total)
                            </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    disabled={feed.meta.current_page <= 1}
                                    onClick={() => applyFilters({ page: feed.meta.current_page - 1 }, false)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                    <span>Prev</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={feed.meta.current_page >= feed.meta.last_page}
                                    onClick={() => applyFilters({ page: feed.meta.current_page + 1 }, false)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    <span>Next</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    )}
                </section>
            </div>
        </AppLayout>
    );
}
