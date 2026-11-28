import React, { useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import {
    Award,
    Building2,
    CheckCircle2,
    Clock,
    ClipboardCheck,
    Inbox,
    Lock,
    Medal,
    Search,
    Target,
    TrendingUp,
    Trophy,
    Users,
    ArrowRight,
    Calendar,
} from 'lucide-react';
import KpiLayout from '../../Layouts/KpiLayout';

const STATUS_BADGES = {
    passed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    failed_late: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
    failed_missed: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
    waiting_first_approval: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    waiting_final_approval: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    rejected: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    excluded: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    pending: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
};

const formatRate = (value) => `${Number(value ?? 0).toFixed(2)}%`;

const formatStatus = (status) =>
    String(status || 'pending')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());

function RankBadge({ rank }) {
    if (rank === 1) {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                <Trophy className="h-3.5 w-3.5" /> #1
            </span>
        );
    }
    if (rank === 2) {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                <Medal className="h-3.5 w-3.5" /> #2
            </span>
        );
    }
    if (rank === 3) {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-bold text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
                <Award className="h-3.5 w-3.5" /> #3
            </span>
        );
    }
    return (
        <span className="inline-flex items-center justify-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            #{rank}
        </span>
    );
}

function RateBar({ value, colorClass = 'bg-indigo-500' }) {
    const clamped = Math.max(0, Math.min(100, Number(value ?? 0)));
    return (
        <div className="flex items-center gap-2.5">
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className={`h-full rounded-full ${colorClass}`} style={{ width: `${clamped}%` }} />
            </div>
            <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {formatRate(value)}
            </span>
        </div>
    );
}

export default function Dashboard({
    period = 'month',
    periodLabel = 'This Month',
    monthLabel = '',
    currentUser = {},
    summaryCards = [],
    groupStats = [],
    todayTasks = [],
    pendingApprovals = [],
    pendingApprovalsTotal = 0,
    canViewCompanyLeaderboard = false,
    departmentLeaderboard = [],
    companyLeaderboard = [],
    myDepartmentRank = null,
    myCompanyRank = null,
}) {
    const [leaderboardScope, setLeaderboardScope] = useState('department');
    const [leaderboardSearch, setLeaderboardSearch] = useState('');
    const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState('');
    const [switchingPeriod, setSwitchingPeriod] = useState(false);

    const handlePeriodChange = (nextPeriod) => {
        if (nextPeriod === period) return;
        setSwitchingPeriod(true);
        router.get(
            '/kpi/dashboard',
            { period: nextPeriod },
            {
                preserveState: true,
                preserveScroll: true,
                onFinish: () => setSwitchingPeriod(false),
            }
        );
    };

    const companyDepartments = useMemo(() => {
        const set = new Set();
        companyLeaderboard.forEach((entry) => {
            if (entry.department && entry.department !== '-') {
                set.add(entry.department);
            }
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [companyLeaderboard]);

    const activeLeaderboard = leaderboardScope === 'company' && canViewCompanyLeaderboard
        ? companyLeaderboard
        : departmentLeaderboard;

    const filteredLeaderboard = useMemo(() => {
        let list = activeLeaderboard;

        if (leaderboardScope === 'company' && selectedDepartmentFilter) {
            list = list.filter((entry) => entry.department === selectedDepartmentFilter);
        }

        if (leaderboardSearch.trim()) {
            const q = leaderboardSearch.toLowerCase();
            list = list.filter(
                (entry) =>
                    (entry.name || '').toLowerCase().includes(q) ||
                    (entry.department || '').toLowerCase().includes(q) ||
                    (entry.position || '').toLowerCase().includes(q)
            );
        }

        return list;
    }, [activeLeaderboard, leaderboardScope, selectedDepartmentFilter, leaderboardSearch]);

    const topThree = useMemo(() => activeLeaderboard.slice(0, 3), [activeLeaderboard]);

    const cardMeta = {
        pass_rate: {
            icon: CheckCircle2,
            iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
            bar: 'bg-emerald-500',
        },
        completion_rate: {
            icon: TrendingUp,
            iconBg: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
            bar: 'bg-indigo-500',
        },
        on_time_rate: {
            icon: Clock,
            iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
            bar: 'bg-sky-500',
        },
        pending_approvals: {
            icon: Inbox,
            iconBg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
            bar: null,
        },
    };

    return (
        <KpiLayout title="KPI Dashboard & Leaderboard">
            <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
                {/* ── Hero Banner ── */}
                <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 px-6 py-7 text-white shadow-lg">
                    <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-indigo-500/20 blur-3xl" />
                    <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-indigo-200">
                                <Calendar className="h-3.5 w-3.5" />
                                <span>{monthLabel} • Live KPI Overview</span>
                            </div>
                            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                                Welcome back, {currentUser?.name || 'Team Member'}
                            </h1>
                            <p className="mt-2 max-w-2xl text-sm text-slate-300">
                                Track your monthly KPI performance, today&apos;s tasks, approval queue, and live department &amp; company rankings in one place.
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <a
                                href="/kpi/tasks"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-indigo-50"
                            >
                                <ClipboardCheck className="h-4 w-4 text-indigo-600" />
                                My Tasks
                            </a>
                            <a
                                href="/kpi/audit"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                            >
                                Audit Matrix
                                <ArrowRight className="h-3.5 w-3.5" />
                            </a>
                            <a
                                href="/kpi/approvals"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                            >
                                Approvals
                                {pendingApprovalsTotal > 0 && (
                                    <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950">
                                        {pendingApprovalsTotal}
                                    </span>
                                )}
                            </a>
                        </div>
                    </div>
                </section>

                {/* ── 4 Summary Cards ── */}
                <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {summaryCards.map((card) => {
                        const meta = cardMeta[card.key] || cardMeta.pass_rate;
                        const Icon = meta.icon;
                        const pct = Math.max(0, Math.min(100, Number(card.numeric ?? 0)));

                        return (
                            <article
                                key={card.key}
                                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        {card.label}
                                    </p>
                                    <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${meta.iconBg}`}>
                                        <Icon className="h-4 w-4" />
                                    </div>
                                </div>

                                <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
                                    {card.value}
                                </p>

                                {meta.bar && (
                                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                        <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${pct}%` }} />
                                    </div>
                                )}

                                <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">{card.hint}</p>
                            </article>
                        );
                    })}
                </section>

                {/* ── KPI Groups + Today's Tasks & Approval Queue ── */}
                <section className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
                    {/* My KPI Groups This Month */}
                    <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                                    <Target className="h-4 w-4" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        My KPI Groups ({monthLabel})
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Group-level pass rate and rule evaluation
                                    </p>
                                </div>
                            </div>
                            <a
                                href="/kpi/certificate"
                                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                            >
                                View Certificate →
                            </a>
                        </div>

                        <div className="mt-4 overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                                <thead className="bg-slate-50 dark:bg-slate-800/60">
                                    <tr>
                                        <th className="px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            KPI Group
                                        </th>
                                        <th className="px-3.5 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Must Do
                                        </th>
                                        <th className="px-3.5 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Passed
                                        </th>
                                        <th className="px-3.5 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Failed
                                        </th>
                                        <th className="px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Pass Rate
                                        </th>
                                        <th className="px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Target / Actual
                                        </th>
                                        <th className="px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Result
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/80 dark:bg-slate-900">
                                    {groupStats.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                                                No KPI group data for this month yet.
                                            </td>
                                        </tr>
                                    ) : (
                                        groupStats.map((group) => (
                                            <tr
                                                key={`${group.group_id}-${group.group_name}`}
                                                className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                                            >
                                                <td className="px-3.5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                                                    {group.group_name}
                                                </td>
                                                <td className="px-3.5 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                                    {group.must_do_count}
                                                </td>
                                                <td className="px-3.5 py-3 text-right tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                                                    {group.passed_count}
                                                </td>
                                                <td className="px-3.5 py-3 text-right tabular-nums font-medium text-rose-600 dark:text-rose-400">
                                                    {group.failed_count}
                                                </td>
                                                <td className="px-3.5 py-3">
                                                    <RateBar
                                                        value={group.pass_rate}
                                                        colorClass={
                                                            group.passes_rule === false
                                                                ? 'bg-rose-500'
                                                                : 'bg-emerald-500'
                                                        }
                                                    />
                                                </td>
                                                <td className="px-3.5 py-3 text-xs text-slate-600 dark:text-slate-300">
                                                    <span className="font-semibold">{group.target_display}</span>
                                                    <span className="mx-1 text-slate-400">/</span>
                                                    <span>{group.actual_display}</span>
                                                </td>
                                                <td className="px-3.5 py-3">
                                                    {group.passes_rule === null ? (
                                                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                            Not set
                                                        </span>
                                                    ) : group.passes_rule ? (
                                                        <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                                            Pass
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                                                            Fail
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </article>

                    {/* Right Column: Today's Tasks + Approval Queue */}
                    <div className="space-y-6">
                        {/* Today Tasks */}
                        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">Today&apos;s Tasks</h2>
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {todayTasks.length} item{todayTasks.length === 1 ? '' : 's'}
                                </span>
                            </div>

                            <div className="mt-4 max-h-60 space-y-2.5 overflow-y-auto pr-1">
                                {todayTasks.length === 0 ? (
                                    <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                                        No daily task instances for today.
                                    </p>
                                ) : (
                                    todayTasks.map((task) => (
                                        <div
                                            key={task.id}
                                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                                    {task.title}
                                                </p>
                                                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                                                    {task.group_name} • Due {task.due_time}
                                                </p>
                                            </div>
                                            <span
                                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                                    STATUS_BADGES[task.status] || STATUS_BADGES.pending
                                                }`}
                                            >
                                                {formatStatus(task.status)}
                                            </span>
                                        </div>
                                    ))
                                )}
                            </div>
                        </article>

                        {/* My Approval Queue */}
                        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">My Approval Queue</h2>
                                <a
                                    href="/kpi/approvals"
                                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                                >
                                    Open All ({pendingApprovalsTotal}) →
                                </a>
                            </div>

                            <div className="mt-4 space-y-2.5">
                                {pendingApprovals.length === 0 ? (
                                    <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                                        No pending approvals assigned to you.
                                    </p>
                                ) : (
                                    pendingApprovals.map((step) => (
                                        <div
                                            key={step.id}
                                            className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                                    {step.title}
                                                </p>
                                                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                                    Step {step.step_order}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                                {step.employee_name} • Submitted {step.submitted_at}
                                            </p>
                                        </div>
                                    ))
                                )}
                            </div>
                        </article>
                    </div>
                </section>

                {/* ── Combined Leaderboard Section ── */}
                <section
                    id="leaderboard"
                    className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                    {/* Leaderboard Header + Period Toggle */}
                    <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
                        <div className="flex items-start gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                                <Trophy className="h-5 w-5" />
                            </div>
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                                        KPI Leaderboard
                                    </h2>
                                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                        {periodLabel}
                                    </span>
                                </div>
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    Ordered by completion rate, then on-time rate, then pass rate.
                                </p>
                            </div>
                        </div>

                        {/* Period switcher + Scope switcher */}
                        <div className="flex flex-wrap items-center gap-3">
                            {/* Scope Toggle */}
                            <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLeaderboardScope('department');
                                        setSelectedDepartmentFilter('');
                                    }}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                                        leaderboardScope === 'department'
                                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                    }`}
                                >
                                    <Users className="h-3.5 w-3.5" />
                                    Department ({departmentLeaderboard.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLeaderboardScope('company')}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                                        leaderboardScope === 'company'
                                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                    }`}
                                >
                                    {canViewCompanyLeaderboard ? (
                                        <Building2 className="h-3.5 w-3.5" />
                                    ) : (
                                        <Lock className="h-3.5 w-3.5" />
                                    )}
                                    Company {canViewCompanyLeaderboard ? `(${companyLeaderboard.length})` : ''}
                                </button>
                            </div>

                            {/* Period Toggle (Week / Month) */}
                            <div className="inline-flex rounded-xl bg-slate-900 p-1 dark:bg-slate-800">
                                {[
                                    { key: 'week', label: 'This Week' },
                                    { key: 'month', label: 'This Month' },
                                ].map((opt) => (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        disabled={switchingPeriod}
                                        onClick={() => handlePeriodChange(opt.key)}
                                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                                            period === opt.key
                                                ? 'bg-white text-slate-900 shadow-xs'
                                                : 'text-slate-300 hover:text-white'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* My Rank Highlight Bar */}
                    <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {periodLabel} Dept Rank
                            </p>
                            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                                {myDepartmentRank ? `#${myDepartmentRank.rank}` : '-'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {myDepartmentRank
                                    ? `${formatRate(myDepartmentRank.completion_rate)} completion`
                                    : 'No department data yet'}
                            </p>
                        </div>

                        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {periodLabel} Dept On-Time
                            </p>
                            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                                {myDepartmentRank ? formatRate(myDepartmentRank.on_time_rate) : '-'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {myDepartmentRank
                                    ? `${formatRate(myDepartmentRank.pass_rate)} pass rate`
                                    : 'No department data yet'}
                            </p>
                        </div>

                        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {periodLabel} Company Rank
                            </p>
                            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                                {canViewCompanyLeaderboard
                                    ? myCompanyRank
                                        ? `#${myCompanyRank.rank}`
                                        : '-'
                                    : 'Locked'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {canViewCompanyLeaderboard
                                    ? myCompanyRank
                                        ? `${formatRate(myCompanyRank.completion_rate)} completion`
                                        : 'No company data yet'
                                    : 'Assistant Manager and above only'}
                            </p>
                        </div>

                        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {periodLabel} Company On-Time
                            </p>
                            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                                {canViewCompanyLeaderboard
                                    ? myCompanyRank
                                        ? formatRate(myCompanyRank.on_time_rate)
                                        : '-'
                                    : 'Locked'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {canViewCompanyLeaderboard
                                    ? myCompanyRank
                                        ? `${formatRate(myCompanyRank.pass_rate)} pass rate`
                                        : 'No company data yet'
                                    : 'Limited by role'}
                            </p>
                        </div>
                    </div>

                    {/* Company Lock State */}
                    {leaderboardScope === 'company' && !canViewCompanyLeaderboard ? (
                        <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-800/30">
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                <Lock className="h-6 w-6" />
                            </div>
                            <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                                Company Ranking is Restricted
                            </h3>
                            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                                Company-wide rankings are visible only to Assistant Manager, Manager, Assistant General Manager, CEO, and Super Admin.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Top 3 Podium Cards */}
                            {topThree.length > 0 && (
                                <div className="mt-6 grid gap-3 md:grid-cols-3">
                                    {topThree.map((entry) => {
                                        const ringStyles =
                                            entry.rank === 1
                                                ? 'border-amber-200 bg-gradient-to-br from-amber-50/90 to-white dark:border-amber-800/60 dark:from-amber-950/30 dark:to-slate-900'
                                                : entry.rank === 2
                                                ? 'border-slate-200 bg-gradient-to-br from-slate-50 to-white dark:border-slate-700 dark:from-slate-800/60 dark:to-slate-900'
                                                : 'border-orange-200 bg-gradient-to-br from-orange-50/70 to-white dark:border-orange-900/50 dark:from-orange-950/20 dark:to-slate-900';

                                        return (
                                            <div
                                                key={entry.user_id}
                                                className={`rounded-2xl border p-4 shadow-xs ${ringStyles}`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <RankBadge rank={entry.rank} />
                                                    {entry.is_current_user && (
                                                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                                            You
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-3 flex items-center gap-3">
                                                    <img
                                                        src={entry.profile_photo_url}
                                                        alt={entry.name}
                                                        className="h-11 w-11 rounded-full object-cover ring-2 ring-white dark:ring-slate-800"
                                                    />
                                                    <div className="min-w-0">
                                                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                                                            {entry.name}
                                                        </p>
                                                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                                            {entry.department}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-3 text-center dark:border-slate-800">
                                                    <div>
                                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                                            Completion
                                                        </p>
                                                        <p className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                                                            {formatRate(entry.completion_rate)}
                                                        </p>
                                                    </div>
                                                    <div>
                                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                                            On Time
                                                        </p>
                                                        <p className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                                                            {formatRate(entry.on_time_rate)}
                                                        </p>
                                                    </div>
                                                    <div>
                                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                                            Pass Rate
                                                        </p>
                                                        <p className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                                                            {formatRate(entry.pass_rate)}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Search & Department Filter */}
                            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="relative w-full sm:max-w-xs">
                                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                                    <input
                                        type="text"
                                        value={leaderboardSearch}
                                        onChange={(e) => setLeaderboardSearch(e.target.value)}
                                        placeholder="Search employee or department..."
                                        className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                    />
                                </div>

                                {leaderboardScope === 'company' && companyDepartments.length > 0 && (
                                    <select
                                        value={selectedDepartmentFilter}
                                        onChange={(e) => setSelectedDepartmentFilter(e.target.value)}
                                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                    >
                                        <option value="">All Departments</option>
                                        {companyDepartments.map((dept) => (
                                            <option key={dept} value={dept}>
                                                {dept}
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>

                            {/* Full Ranked Table */}
                            <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60">
                                        <tr>
                                            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                Rank
                                            </th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                Employee
                                            </th>
                                            {leaderboardScope === 'company' && (
                                                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Department
                                                </th>
                                            )}
                                            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                Completion
                                            </th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                On Time
                                            </th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                Pass Rate
                                            </th>
                                            <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                Passed / Must Do
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/80 dark:bg-slate-900">
                                        {filteredLeaderboard.length === 0 ? (
                                            <tr>
                                                <td
                                                    colSpan={leaderboardScope === 'company' ? 7 : 6}
                                                    className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                                                >
                                                    No ranking data for this period.
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredLeaderboard.map((entry) => (
                                                <tr
                                                    key={entry.user_id}
                                                    className={
                                                        entry.is_current_user
                                                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                                                            : 'transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                                    }
                                                >
                                                    <td className="px-4 py-3">
                                                        <RankBadge rank={entry.rank} />
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex items-center gap-3">
                                                            <img
                                                                src={entry.profile_photo_url}
                                                                alt={entry.name}
                                                                className="h-9 w-9 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                                                            />
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                        {entry.name}
                                                                    </span>
                                                                    {entry.is_current_user && (
                                                                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                                                            You
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {entry.position && (
                                                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                                                        {entry.position}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    {leaderboardScope === 'company' && (
                                                        <td className="px-4 py-3 text-xs font-medium text-slate-600 dark:text-slate-300">
                                                            {entry.department}
                                                        </td>
                                                    )}
                                                    <td className="px-4 py-3">
                                                        <RateBar value={entry.completion_rate} colorClass="bg-indigo-500" />
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <RateBar value={entry.on_time_rate} colorClass="bg-sky-500" />
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <RateBar value={entry.pass_rate} colorClass="bg-emerald-500" />
                                                    </td>
                                                    <td className="px-4 py-3 text-right text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                                        {entry.passed_count} / {entry.must_do_count}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </section>
            </div>
        </KpiLayout>
    );
}
