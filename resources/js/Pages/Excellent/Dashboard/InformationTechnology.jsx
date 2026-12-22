import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import ApexCharts from 'apexcharts';
import {
    AlertTriangle,
    Award,
    Building2,
    Calendar,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    Inbox,
    Layers,
    ListTodo,
    Loader2,
    MapPin,
    Medal,
    MessageSquareQuote,
    Monitor,
    RefreshCw,
    ShieldAlert,
    Sparkles,
    Target,
    TrendingUp,
    Trophy,
    UserCheck,
    Users,
} from 'lucide-react';
import AppLayout from '@/Layouts/AppLayout';
import { cn } from '@/lib/cn';
import ErpIssueReportTab from './Components/ErpIssueReportTab';
import ReportFeedbackWidget from './Components/ReportFeedbackWidget';
import ReportFeedbackDrawer from './Components/ReportFeedbackDrawer';

const MODULES = [
    {
        id: 'todo',
        label: 'Todo Report',
        icon: ListTodo,
        description: 'End-user adoption, colleague quotas, issue categories, early closures & department matrix',
        active: true,
    },
    {
        id: 'erp_issues',
        label: 'ERP Issues',
        icon: Layers,
        description: 'Weekly internal pass rate, lead time (8h = 1d), module breakdown, root causes & AI decision report',
        active: true,
    },
];

const CHART_PALETTE = [
    '#0f766e',
    '#2563eb',
    '#7c3aed',
    '#d97706',
    '#e11d48',
    '#0891b2',
    '#65a30d',
    '#64748b',
];

function ApexChartBox({ options, height = 280, className = '' }) {
    const ref = useRef(null);

    useEffect(() => {
        if (!ref.current) return undefined;
        ref.current.innerHTML = '';

        const chart = new ApexCharts(ref.current, {
            ...options,
            chart: {
                ...(options?.chart || {}),
                height,
                fontFamily: 'inherit',
                toolbar: { show: false },
            },
        });
        chart.render();

        return () => {
            try {
                chart.destroy();
            } catch (_) {
                // ignore unmount errors
            }
        };
    }, [options, height]);

    return <div ref={ref} className={cn('w-full', className)} />;
}

function formatDateLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getPresetRange(preset) {
    const now = new Date();
    if (preset === 'this_month') {
        return {
            start: formatDateLocal(new Date(now.getFullYear(), now.getMonth(), 1)),
            end: formatDateLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
        };
    }
    if (preset === 'last_month') {
        return {
            start: formatDateLocal(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
            end: formatDateLocal(new Date(now.getFullYear(), now.getMonth(), 0)),
        };
    }
    if (preset === 'last_3_months') {
        return {
            start: formatDateLocal(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
            end: formatDateLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
        };
    }
    if (preset === 'this_year') {
        return {
            start: formatDateLocal(new Date(now.getFullYear(), 0, 1)),
            end: formatDateLocal(new Date(now.getFullYear(), 11, 31)),
        };
    }
    return null;
}

function formatHours(hours) {
    if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
    const num = Number(hours);
    if (num >= 48) {
        return `${(num / 24).toFixed(1)}d`;
    }
    return `${num.toFixed(1)}h`;
}

function EmptyState({ icon: Icon = ListTodo, title = 'No data available', description = 'Try expanding the date range or switching scope.' }) {
    return (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-900/40 px-6 py-10 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-stone-200/70 dark:bg-slate-800 text-stone-500 dark:text-slate-400">
                <Icon className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">{description}</p>
        </div>
    );
}

function SectionCard({ number, title, subtitle, badge, rightSlot, reportId, module = 'todo', filterContext = {}, children }) {
    const domId = reportId ? `report-${reportId.replace(/\./g, '-')}` : undefined;
    return (
        <section
            id={domId}
            data-report-id={reportId || undefined}
            className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden"
        >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 dark:border-slate-800 px-5 py-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        {number ? (
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-teal-600/10 text-xs font-bold text-teal-700 dark:bg-teal-500/20 dark:text-teal-300">
                                {number}
                            </span>
                        ) : null}
                        <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                            {title}
                        </h2>
                        {badge ? badge : null}
                    </div>
                    {subtitle ? (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
                    ) : null}
                </div>
                {rightSlot ? <div className="flex flex-wrap items-center gap-2">{rightSlot}</div> : null}
            </div>
            <div className="p-5">{children}</div>
            {reportId ? (
                <ReportFeedbackWidget
                    reportKey={reportId}
                    reportTitle={title}
                    module={module}
                    filterContext={filterContext}
                />
            ) : null}
        </section>
    );
}

export default function InformationTechnology({ report = null, erpReport = null, canViewFeedbackInbox = false, filters = {} }) {
    const activeModule = filters?.module === 'erp_issues' ? 'erp_issues' : 'todo';
    const isErpModule = activeModule === 'erp_issues';
    const [isFeedbackDrawerOpen, setIsFeedbackDrawerOpen] = useState(false);

    const todoFilterContext = useMemo(() => ({
        start_date: filters?.start_date,
        end_date: filters?.end_date,
        scope: filters?.scope || 'it',
        location_id: filters?.location_id ?? null,
    }), [filters?.start_date, filters?.end_date, filters?.scope, filters?.location_id]);

    const meta = (isErpModule ? erpReport?.meta : report?.meta) || {};
    const summary = report?.summary || {};
    const engagement = report?.end_user_engagement || {};
    const workload = report?.colleague_workload || { rows: [], target: 10, unassigned_count: 0 };
    const categories = report?.issue_categories || [];
    const earlyClosures = report?.early_closures || { leaderboard: [], recent_early_tasks: [] };
    const matrix = report?.department_branch_matrix || { locations: [], branches: [], rows: [], branch_totals: {}, grand_total: 0, max_cell_value: 0 };

    const [startDate, setStartDate] = useState(filters?.start_date || meta?.start_date || '');
    const [endDate, setEndDate] = useState(filters?.end_date || meta?.end_date || '');
    const [targetInput, setTargetInput] = useState(String(filters?.target ?? meta?.monthly_target ?? 10));
    const [showEarlyTasks, setShowEarlyTasks] = useState(false);
    const [erpAiTrigger, setErpAiTrigger] = useState(0);
    const [erpAiLoading, setErpAiLoading] = useState(false);

    // AI Management Decision Request Report state
    const aiSectionRef = useRef(null);
    const [aiLanguage, setAiLanguage] = useState('my');
    const [aiReport, setAiReport] = useState(null);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState(null);
    const [aiCopied, setAiCopied] = useState(false);
    const [aiGeneratedKey, setAiGeneratedKey] = useState(null);
    const [decisionStatuses, setDecisionStatuses] = useState({});

    const currentFilterKey = `${filters?.start_date || ''}|${filters?.end_date || ''}|${filters?.scope || 'it'}|${filters?.location_id ?? 'all'}`;
    const isAiReportStale = Boolean(aiReport && !aiReport.empty && aiGeneratedKey && aiGeneratedKey !== currentFilterKey);

    const handleGenerateAiReport = async ({ scrollToSection = false, languageOverride = null } = {}) => {
        if (scrollToSection && aiSectionRef.current) {
            aiSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setAiLoading(true);
        setAiError(null);
        try {
            const payload = {
                start_date: filters?.start_date || startDate,
                end_date: filters?.end_date || endDate,
                scope: filters?.scope || meta?.scope || 'it',
                location_id: filters?.location_id ?? null,
                language: languageOverride || aiLanguage,
            };
            const { data } = await axios.post('/excellent/dashboard/information-technology/ai-report', payload);
            setAiReport(data);
            setDecisionStatuses({});
            setAiGeneratedKey(currentFilterKey);
        } catch (err) {
            const msg = err?.response?.data?.message || 'Failed to generate AI management decision request report. Please try again.';
            setAiError(msg);
        } finally {
            setAiLoading(false);
        }
    };

    const handleCopyAiSummary = async () => {
        if (!aiReport || aiReport.empty) return;
        const lines = [];
        lines.push(aiReport.report_title || `IT Management Decision Request Report (${aiReport.meta?.start_date} to ${aiReport.meta?.end_date})`);
        lines.push(`• Period: ${aiReport.meta?.start_date} to ${aiReport.meta?.end_date}`);
        lines.push(`• Analyzed: ${aiReport.meta?.analyzed_ticket_count} of ${aiReport.meta?.total_matching_tickets} tickets (user descriptions only; priority ignored)`);
        if ((aiReport.key_findings || []).length > 0) {
            lines.push('', 'KEY FINDINGS:');
            aiReport.key_findings.forEach((item) => lines.push(`• ${item}`));
        }
        if ((aiReport.ai_categories || []).length > 0) {
            lines.push('', 'AI-GENERATED CATEGORIES (FROM USER DESCRIPTIONS):');
            aiReport.ai_categories.forEach((cat, idx) => {
                lines.push(`${idx + 1}. ${cat.category_name} — ${cat.ticket_count} tickets (${cat.share_pct}%)`);
                if ((cat.frequent_errors || []).length > 0) {
                    lines.push('   Frequent Errors:');
                    cat.frequent_errors.forEach((err) => lines.push(`   • ${err}`));
                }
                if ((cat.how_to_fix || []).length > 0) {
                    lines.push('   Suggested Fixes:');
                    cat.how_to_fix.forEach((fix) => lines.push(`   → ${fix}`));
                }
            });
        }
        if ((aiReport.decision_requests || []).length > 0) {
            lines.push('', 'MANAGEMENT DECISION REQUESTS:');
            aiReport.decision_requests.forEach((dr, idx) => {
                const status = (decisionStatuses[idx] || 'pending').toUpperCase();
                lines.push(`${idx + 1}. [${status}] ${dr.decision_title}`);
                if (dr.reason) lines.push(`   • Reason: ${dr.reason}`);
                (dr.suggested_fix_steps || []).forEach((step) => lines.push(`   → ${step}`));
                if (dr.recommended_owner) lines.push(`   • Suggested Owner: ${dr.recommended_owner}`);
                if (dr.expected_outcome) lines.push(`   • Expected Outcome: ${dr.expected_outcome}`);
            });
        }
        try {
            await navigator.clipboard.writeText(lines.join('\n'));
            setAiCopied(true);
            setTimeout(() => setAiCopied(false), 2500);
        } catch (_) {
            // ignore clipboard failure
        }
    };

    useEffect(() => {
        setStartDate(filters?.start_date || meta?.start_date || '');
        setEndDate(filters?.end_date || meta?.end_date || '');
        setTargetInput(String(filters?.target ?? meta?.monthly_target ?? 10));
    }, [filters?.start_date, filters?.end_date, filters?.target, meta?.start_date, meta?.end_date, meta?.monthly_target]);

    const applyFilters = (overrides = {}) => {
        const nextTarget = overrides.target ?? (Number(targetInput) || 10);
        const params = {
            start_date: overrides.start_date ?? startDate,
            end_date: overrides.end_date ?? endDate,
            scope: overrides.scope ?? filters?.scope ?? 'it',
            target: Math.max(1, Math.min(500, Number(nextTarget) || 10)),
            module: overrides.module ?? filters?.module ?? 'todo',
        };
        const nextLocationId = 'location_id' in overrides ? overrides.location_id : filters?.location_id;
        if (nextLocationId !== null && nextLocationId !== undefined && nextLocationId !== '') {
            params.location_id = nextLocationId;
        }

        router.get('/excellent/dashboard/information-technology', params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const handlePresetClick = (preset) => {
        const range = getPresetRange(preset);
        if (!range) return;
        setStartDate(range.start);
        setEndDate(range.end);
        applyFilters({ start_date: range.start, end_date: range.end });
    };

    const activePreset = useMemo(() => {
        const presets = ['this_month', 'last_month', 'last_3_months', 'this_year'];
        for (const p of presets) {
            const r = getPresetRange(p);
            if (r && r.start === filters?.start_date && r.end === filters?.end_date) {
                return p;
            }
        }
        return null;
    }, [filters?.start_date, filters?.end_date]);

    // Section 1: End-User Engagement Trend Chart Options
    const engagementChartOptions = useMemo(() => {
        const trend = engagement?.trend || { labels: [], end_user_series: [], it_logged_series: [] };
        return {
            chart: { type: 'bar', stacked: true },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: trend.labels.length > 20 ? '68%' : '45%',
                    borderRadius: 4,
                },
            },
            series: [
                { name: 'End-User Submitted', data: trend.end_user_series || [] },
                { name: 'IT / Internal Logged', data: trend.it_logged_series || [] },
            ],
            colors: ['#0f766e', '#94a3b8'],
            xaxis: {
                categories: trend.labels || [],
                labels: {
                    rotate: trend.labels.length > 14 ? -45 : 0,
                    style: { colors: '#64748b', fontSize: '11px' },
                },
            },
            yaxis: {
                allowDecimals: false,
                labels: { style: { colors: '#64748b', fontSize: '11px' } },
            },
            legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px' },
            dataLabels: { enabled: false },
            grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
            tooltip: { shared: true, intersect: false },
        };
    }, [engagement?.trend]);

    // Section 2: Colleague Ticket Quota Bar Chart Options
    const colleagueChartOptions = useMemo(() => {
        const rows = (workload?.rows || []).slice(0, 15);
        const target = Number(workload?.target || 10);
        const maxVal = Math.max(target, ...rows.map((r) => Number(r.assigned_count || 0)), 1);

        const colors = rows.map((r) => {
            if (r.status === 'achieved') return '#10b981';
            if (r.status === 'close') return '#f59e0b';
            return '#f43f5e';
        });

        return {
            chart: { type: 'bar' },
            plotOptions: {
                bar: {
                    horizontal: true,
                    distributed: true,
                    barHeight: '62%',
                    borderRadius: 4,
                },
            },
            series: [
                {
                    name: 'Assigned Tickets',
                    data: rows.map((r) => Number(r.assigned_count || 0)),
                },
            ],
            colors,
            xaxis: {
                categories: rows.map((r) => r.name),
                max: Math.ceil(maxVal * 1.15),
                allowDecimals: false,
                labels: { style: { colors: '#64748b', fontSize: '11px' } },
            },
            yaxis: {
                labels: {
                    style: { colors: '#334155', fontSize: '11px', fontWeight: 500 },
                    maxWidth: 160,
                },
            },
            legend: { show: false },
            dataLabels: {
                enabled: true,
                formatter: (val) => `${val} / ${target}`,
                style: { fontSize: '11px', colors: ['#fff'] },
            },
            annotations: {
                xaxis: [
                    {
                        x: target,
                        borderColor: '#0f766e',
                        strokeDashArray: 4,
                        borderWidth: 2,
                        label: {
                            borderColor: '#0f766e',
                            style: { color: '#fff', background: '#0f766e', fontSize: '11px', fontWeight: 600 },
                            text: `Target: ${target}`,
                            orientation: 'horizontal',
                        },
                    },
                ],
            },
            grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
        };
    }, [workload?.rows, workload?.target]);

    // Section 3: Issue Category Donut Chart Options
    const categoryDonutOptions = useMemo(() => {
        const top = categories.slice(0, 7);
        const restCount = categories.slice(7).reduce((sum, c) => sum + Number(c.count || 0), 0);
        const labels = top.map((c) => c.name);
        const series = top.map((c) => Number(c.count || 0));
        if (restCount > 0) {
            labels.push('Other');
            series.push(restCount);
        }

        return {
            chart: { type: 'donut' },
            labels,
            series,
            colors: CHART_PALETTE,
            legend: { position: 'bottom', fontSize: '12px' },
            plotOptions: {
                pie: {
                    donut: {
                        size: '62%',
                        labels: {
                            show: true,
                            total: {
                                show: true,
                                label: 'Total',
                                fontSize: '12px',
                                formatter: () => String(summary?.total_tickets ?? 0),
                            },
                        },
                    },
                },
            },
            dataLabels: { enabled: true, style: { fontSize: '11px' } },
        };
    }, [categories, summary?.total_tickets]);

    // Section 6: AI-Generated Categories Chart Options
    const aiErrorChartOptions = useMemo(() => {
        const cats = aiReport?.ai_categories || [];
        return {
            chart: { type: 'bar' },
            plotOptions: {
                bar: {
                    horizontal: true,
                    distributed: true,
                    barHeight: '60%',
                    borderRadius: 4,
                },
            },
            series: [
                {
                    name: 'Tickets',
                    data: cats.map((c) => Number(c.ticket_count || 0)),
                },
            ],
            colors: cats.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]),
            xaxis: {
                categories: cats.map((c) => c.category_name),
                allowDecimals: false,
                labels: { style: { colors: '#64748b', fontSize: '11px' } },
            },
            yaxis: {
                labels: {
                    style: { colors: '#334155', fontSize: '11px', fontWeight: 500 },
                    maxWidth: 230,
                },
            },
            legend: { show: false },
            dataLabels: {
                enabled: true,
                formatter: (val, opts) => {
                    const share = cats[opts.dataPointIndex]?.share_pct;
                    return share !== undefined ? `${val} (${share}%)` : String(val);
                },
                style: { fontSize: '11px', colors: ['#fff'] },
            },
            grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
        };
    }, [aiReport?.ai_categories]);

    const currentScope = filters?.scope || meta?.scope || 'it';
    const scopeCounts = meta?.scope_counts || { it: 0, all: 0 };
    const topCategory = categories[0] || null;
    const podium = (earlyClosures?.leaderboard || []).slice(0, 3);
    const currentLocationId = filters?.location_id ?? null;

    const getHeatCellClass = (count, max) => {
        if (!count || count <= 0) return 'text-slate-300 dark:text-slate-600';
        const ratio = max > 0 ? count / max : 0;
        if (ratio >= 0.75) return 'bg-rose-600 text-white font-bold shadow-sm';
        if (ratio >= 0.5) return 'bg-rose-200/90 text-rose-900 dark:bg-rose-500/35 dark:text-rose-100 font-semibold';
        if (ratio >= 0.25) return 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200 font-semibold';
        return 'bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200 font-medium';
    };

    const header = (
        <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
                <Monitor className="h-5 w-5" />
            </div>
            <div className="min-w-0">
                <div className="flex items-center gap-2">
                    <h1 className="truncate text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                        Information &amp; Technology
                    </h1>
                    <span className="hidden sm:inline-flex items-center rounded-full bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-500/30">
                        Management Report
                    </span>
                </div>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Excellent Dashboard · {meta?.start_date || startDate} to {meta?.end_date || endDate}
                </p>
            </div>
        </div>
    );

    const actions = (
        <div className="flex items-center gap-2">
            {canViewFeedbackInbox ? (
                <button
                    type="button"
                    onClick={() => setIsFeedbackDrawerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm hover:bg-stone-50 dark:hover:bg-slate-800 transition"
                >
                    <Inbox className="h-3.5 w-3.5 text-teal-600" />
                    <span className="hidden sm:inline">Feedback Inbox</span>
                </button>
            ) : null}

            <button
                type="button"
                disabled={isErpModule ? erpAiLoading : aiLoading}
                onClick={() => {
                    if (isErpModule) {
                        setErpAiTrigger((n) => n + 1);
                    } else {
                        handleGenerateAiReport({ scrollToSection: true });
                    }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition"
            >
                {(isErpModule ? erpAiLoading : aiLoading) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{(isErpModule ? erpAiLoading : aiLoading) ? 'Analyzing...' : 'Generate AI Report'}</span>
                <span className="sm:hidden">AI</span>
            </button>

            {/* Scope Toggle (Todo module only) */}
            {!isErpModule ? (
                <div className="hidden md:inline-flex rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-sm">
                    <button
                        type="button"
                        onClick={() => applyFilters({ scope: 'it' })}
                        className={cn(
                            'rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                            currentScope === 'it'
                                ? 'bg-teal-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                        )}
                    >
                        IT Scope ({scopeCounts.it})
                    </button>
                    <button
                        type="button"
                        onClick={() => applyFilters({ scope: 'all' })}
                        className={cn(
                            'rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                            currentScope === 'all'
                                ? 'bg-teal-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                        )}
                    >
                        All Todos ({scopeCounts.all})
                    </button>
                </div>
            ) : null}
        </div>
    );

    const subHeader = (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto">
                {MODULES.map((mod) => {
                    const Icon = mod.icon;
                    const isActive = mod.id === (filters?.module || 'todo');
                    return (
                        <button
                            key={mod.id}
                            type="button"
                            disabled={mod.disabled}
                            onClick={() => !mod.disabled && applyFilters({ module: mod.id })}
                            className={cn(
                                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                                isActive
                                    ? 'bg-slate-900 text-white dark:bg-teal-600 shadow-sm'
                                    : mod.disabled
                                        ? 'cursor-not-allowed text-slate-400 dark:text-slate-600 bg-stone-100/70 dark:bg-slate-800/40'
                                        : 'text-slate-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800'
                            )}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            {mod.label}
                        </button>
                    );
                })}
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 hidden lg:block">
                {isErpModule ? (
                    <>
                        ERP Issues report for <strong>{meta?.start_date}</strong> to <strong>{meta?.end_date}</strong> · Internal lead time: <strong>8h = 1 day</strong>
                    </>
                ) : (
                    <>
                        All sections reflect tickets created between <strong>{meta?.start_date}</strong> and <strong>{meta?.end_date}</strong> ({currentScope === 'it' ? 'IT Department scope' : 'All departments'}).
                    </>
                )}
            </div>
        </div>
    );

    return (
        <AppLayout
            title="Information & Technology — Management Report"
            header={header}
            actions={actions}
            subHeader={subHeader}
            fullWidth
        >
            <div className="space-y-6 pb-10">
                {/* Filter Control Bar */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                        <div className="flex flex-wrap items-end gap-3">
                            {/* Quick Presets */}
                            <div>
                                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                    Quick Range
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {[
                                        { id: 'this_month', label: 'This Month' },
                                        { id: 'last_month', label: 'Last Month' },
                                        { id: 'last_3_months', label: 'Last 3 Months' },
                                        { id: 'this_year', label: 'This Year' },
                                    ].map((p) => (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => handlePresetClick(p.id)}
                                            className={cn(
                                                'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition',
                                                activePreset === p.id
                                                    ? 'border-teal-600 bg-teal-50 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500'
                                                    : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800'
                                            )}
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Custom Date Range */}
                            <div className="flex flex-wrap items-end gap-2">
                                <div>
                                    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                        Start Date
                                    </label>
                                    <input
                                        type="date"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:ring-teal-500"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                        End Date
                                    </label>
                                    <input
                                        type="date"
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:ring-teal-500"
                                    />
                                </div>
                            </div>

                            {/* Monthly Quota Target (Todo only) */}
                            {!isErpModule ? (
                                <div>
                                    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                        Ticket Target / Staff
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={500}
                                        value={targetInput}
                                        onChange={(e) => setTargetInput(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
                                        className="w-24 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:ring-teal-500"
                                    />
                                </div>
                            ) : null}

                            <button
                                type="button"
                                onClick={() => applyFilters()}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 transition"
                            >
                                <Calendar className="h-3.5 w-3.5" />
                                Apply
                            </button>
                        </div>

                        {/* Mobile Scope Toggle (Todo only) */}
                        {!isErpModule ? (
                            <div className="inline-flex md:hidden rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 p-0.5">
                                <button
                                    type="button"
                                    onClick={() => applyFilters({ scope: 'it' })}
                                    className={cn(
                                        'rounded-lg px-2.5 py-1 text-xs font-semibold transition',
                                        currentScope === 'it' ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                    )}
                                >
                                    IT ({scopeCounts.it})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyFilters({ scope: 'all' })}
                                    className={cn(
                                        'rounded-lg px-2.5 py-1 text-xs font-semibold transition',
                                        currentScope === 'all' ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                    )}
                                >
                                    All ({scopeCounts.all})
                                </button>
                            </div>
                        ) : null}
                    </div>
                </div>

                {isErpModule ? (
                    <ErpIssueReportTab
                        erpReport={erpReport || {}}
                        filters={filters}
                        onApplyFilters={applyFilters}
                        externalAiTrigger={erpAiTrigger}
                        onAiLoadingChange={setErpAiLoading}
                    />
                ) : (
                    <>
                {/* KPI Summary Row */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Tickets</span>
                            <ListTodo className="h-4 w-4 text-slate-400" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                            {summary?.total_tickets ?? 0}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {summary?.closed_tickets ?? 0} closed · {summary?.open_tickets ?? 0} open
                            {(summary?.overdue_tickets ?? 0) > 0 ? (
                                <span className="ml-1 font-semibold text-rose-600">
                                    ({summary.overdue_tickets} overdue)
                                </span>
                            ) : null}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-teal-200/80 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-teal-700 dark:text-teal-300">End-User Adoption</span>
                            <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-teal-900 dark:text-teal-100">
                            {summary?.end_user_adoption_rate ?? 0}%
                        </p>
                        <p className="mt-1 text-xs text-teal-700/80 dark:text-teal-300/80">
                            {summary?.end_user_tickets ?? 0} by end-users · {summary?.it_logged_tickets ?? 0} IT logged
                        </p>
                    </div>

                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                Target Hit (&ge; {summary?.monthly_target ?? 10})
                            </span>
                            <Target className="h-4 w-4 text-emerald-500" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                            {summary?.colleagues_met_target ?? 0}
                            <span className="text-sm font-medium text-slate-400"> / {summary?.colleagues_total ?? 0}</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Colleagues meeting ticket quota
                        </p>
                    </div>

                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Top Issue Type</span>
                            <AlertTriangle className="h-4 w-4 text-amber-500" />
                        </div>
                        <p className="mt-2 truncate text-lg font-bold text-slate-900 dark:text-white" title={summary?.top_category?.name || 'None'}>
                            {summary?.top_category?.name || '—'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {summary?.top_category
                                ? `${summary.top_category.count} tickets (${summary.top_category.share_pct}% share)`
                                : 'No categorized tickets'}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Early Closure Rate</span>
                            <Award className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-emerald-900 dark:text-emerald-100">
                            {summary?.early_closure_rate ?? 0}%
                        </p>
                        <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/80">
                            {summary?.early_closed_count ?? 0} of {summary?.closed_with_due_count ?? 0} closed before due
                        </p>
                    </div>
                </div>

                {/* SECTION 1: End-User Engagement */}
                <SectionCard
                    number="1"
                    reportId="it.todo.end_user_engagement"
                    module="todo"
                    filterContext={todoFilterContext}
                    title="End-User Website Engagement"
                    subtitle="Measures how well end-users submit tickets directly on this website instead of only messaging via social media."
                    badge={
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                            <TrendingUp className="h-3 w-3" />
                            {engagement?.adoption_rate_pct ?? 0}% Direct End-User
                        </span>
                    }
                >
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="lg:col-span-7">
                            {(summary?.total_tickets ?? 0) > 0 ? (
                                <ApexChartBox options={engagementChartOptions} height={290} />
                            ) : (
                                <EmptyState
                                    icon={TrendingUp}
                                    title="No tickets in this date range"
                                    description="Select a wider date range or toggle to All Todos to inspect website adoption."
                                />
                            )}
                        </div>

                        <div className="lg:col-span-5 space-y-4">
                            {/* Adoption Progress Bar */}
                            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 p-4">
                                <div className="flex items-center justify-between text-xs font-semibold">
                                    <span className="text-slate-700 dark:text-slate-200">Website Adoption Split</span>
                                    <span className="text-teal-700 dark:text-teal-300">
                                        {engagement?.adoption_rate_pct ?? 0}% End-User
                                    </span>
                                </div>
                                <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-700">
                                    <div
                                        className="bg-teal-600 transition-all"
                                        style={{ width: `${Math.min(100, engagement?.adoption_rate_pct ?? 0)}%` }}
                                    />
                                </div>
                                <div className="mt-2 flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                    <span>End-User: {engagement?.end_user_tickets ?? 0}</span>
                                    <span>IT Logged: {engagement?.it_logged_tickets ?? 0}</span>
                                </div>

                                <div className="mt-4 grid grid-cols-3 gap-2 border-t border-stone-200/80 dark:border-slate-700 pt-3 text-center">
                                    <div>
                                        <p className="text-lg font-bold text-slate-900 dark:text-white">
                                            {engagement?.unique_end_users ?? 0}
                                            <span className="text-[11px] font-normal text-slate-400">/{engagement?.total_active_end_users ?? 0}</span>
                                        </p>
                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Active End-Users</p>
                                    </div>
                                    <div>
                                        <p className="text-lg font-bold text-slate-900 dark:text-white">
                                            {engagement?.active_departments_count ?? 0}
                                        </p>
                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Departments</p>
                                    </div>
                                    <div>
                                        <p className="text-lg font-bold text-slate-900 dark:text-white">
                                            {engagement?.active_branches_count ?? 0}
                                        </p>
                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Branches</p>
                                    </div>
                                </div>
                            </div>

                            {/* Top End-User Adopters */}
                            <div>
                                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                    Top Adopting End-Users
                                </h3>
                                {(engagement?.top_requesters || []).length > 0 ? (
                                    <div className="divide-y divide-stone-100 dark:divide-slate-800 rounded-xl border border-stone-200 dark:border-slate-800">
                                        {engagement.top_requesters.slice(0, 5).map((req) => (
                                            <div key={req.id} className="flex items-center justify-between gap-3 px-3 py-2">
                                                <div className="min-w-0">
                                                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{req.name}</p>
                                                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                                        {req.department} · {req.branch}
                                                    </p>
                                                </div>
                                                <span className="shrink-0 rounded-full bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 text-xs font-bold text-teal-700 dark:text-teal-300">
                                                    {req.ticket_count}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="rounded-xl border border-dashed border-stone-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                                        No non-IT end-user tickets recorded yet in this period.
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>
                </SectionCard>

                {/* SECTION 2: Colleague Ticket Quota */}
                <SectionCard
                    number="2"
                    reportId="it.todo.colleague_quota"
                    module="todo"
                    filterContext={todoFilterContext}
                    title={`Colleague Ticket Performance (Target: ${workload?.target ?? 10} tickets)`}
                    subtitle="Track tickets assigned per colleague to encourage achieving at least the monthly ticket target."
                    badge={
                        <div className="flex items-center gap-1.5">
                            <span className="rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                {workload?.achieved_count ?? 0} Hit Target
                            </span>
                            <span className="rounded-full bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                {workload?.close_count ?? 0} Close
                            </span>
                            <span className="rounded-full bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                {workload?.needs_push_count ?? 0} Needs Push
                            </span>
                        </div>
                    }
                    rightSlot={
                        (workload?.unassigned_count ?? 0) > 0 ? (
                            <span className="rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                {workload.unassigned_count} Unassigned
                            </span>
                        ) : null
                    }
                >
                    {(workload?.rows || []).length > 0 ? (
                        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                            <div className="lg:col-span-6">
                                <ApexChartBox
                                    options={colleagueChartOptions}
                                    height={Math.max(240, Math.min(workload.rows.length, 15) * 38)}
                                />
                            </div>

                            <div className="lg:col-span-6 overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                            <th className="py-2 pr-3">Colleague</th>
                                            <th className="py-2 px-2 text-center">Assigned</th>
                                            <th className="py-2 px-2 w-36">Progress</th>
                                            <th className="py-2 px-2 text-center">Closed</th>
                                            <th className="py-2 px-2 text-center">Open</th>
                                            <th className="py-2 pl-2 text-right">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {workload.rows.map((row) => {
                                            const barPct = Math.min(100, row.achievement_pct || 0);
                                            const barColor =
                                                row.status === 'achieved'
                                                    ? 'bg-emerald-500'
                                                    : row.status === 'close'
                                                        ? 'bg-amber-500'
                                                        : 'bg-rose-500';
                                            return (
                                                <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                                    <td className="py-2.5 pr-3">
                                                        <div className="flex items-center gap-2">
                                                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                                            <div className="min-w-0">
                                                                <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                                                    {row.name}
                                                                </p>
                                                                <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                                                    {row.department}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-white">
                                                        {row.assigned_count}
                                                        <span className="font-normal text-slate-400">/{row.target}</span>
                                                    </td>
                                                    <td className="py-2.5 px-2">
                                                        <div className="h-2 w-full rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                                                            <div className={cn('h-full rounded-full transition-all', barColor)} style={{ width: `${barPct}%` }} />
                                                        </div>
                                                        <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                                            {row.remaining > 0 ? `${row.remaining} more to target` : 'Target reached!'}
                                                        </p>
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center font-medium text-emerald-700 dark:text-emerald-400">
                                                        {row.closed_count}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center">
                                                        <span className="font-medium text-slate-700 dark:text-slate-300">{row.open_count}</span>
                                                        {row.overdue_count > 0 ? (
                                                            <span className="ml-1 text-[10px] font-semibold text-rose-600">
                                                                ({row.overdue_count}!)
                                                            </span>
                                                        ) : null}
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right">
                                                        {row.status === 'achieved' ? (
                                                            <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                                                Achieved
                                                            </span>
                                                        ) : row.status === 'close' ? (
                                                            <span className="inline-flex items-center rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                                                Close
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center rounded-full bg-rose-100 dark:bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:text-rose-300">
                                                                Needs Push
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <EmptyState
                            icon={Users}
                            title="No colleagues found"
                            description="No active IT colleagues or assigned tasks were found for this filter."
                        />
                    )}
                </SectionCard>

                {/* SECTION 3: Most Frequent Issue Types (Todo Categories) */}
                <SectionCard
                    number="3"
                    reportId="it.todo.issue_categories"
                    module="todo"
                    filterContext={todoFilterContext}
                    title="Most Frequent Issue Types (Todo Categories)"
                    subtitle="Identify which issue categories happen most often so the team knows where to emphasize fixes and training."
                >
                    {categories.length > 0 ? (
                        <div className="space-y-4">
                            {topCategory ? (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3">
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-white shadow-sm">
                                            <AlertTriangle className="h-4 w-4" />
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                                Primary Focus Area
                                            </p>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                                                {topCategory.name}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-4 text-xs">
                                        <div className="text-right">
                                            <p className="font-bold text-slate-900 dark:text-white">{topCategory.count} tickets</p>
                                            <p className="text-amber-800 dark:text-amber-300">{topCategory.share_pct}% of all issues</p>
                                        </div>
                                        {topCategory.avg_resolution_hours !== null ? (
                                            <div className="text-right border-l border-amber-200 dark:border-amber-700 pl-4">
                                                <p className="font-bold text-slate-900 dark:text-white">{formatHours(topCategory.avg_resolution_hours)}</p>
                                                <p className="text-slate-500 dark:text-slate-400">Avg resolution</p>
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            ) : null}

                            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                                <div className="lg:col-span-5">
                                    <ApexChartBox options={categoryDonutOptions} height={300} />
                                </div>

                                <div className="lg:col-span-7 overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                        <thead>
                                            <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                <th className="py-2 pr-2 w-10">#</th>
                                                <th className="py-2 pr-3">Issue Category</th>
                                                <th className="py-2 px-2 text-center">Tickets</th>
                                                <th className="py-2 px-2 w-32">Share</th>
                                                <th className="py-2 px-2 text-center">Closed / Open</th>
                                                <th className="py-2 pl-2 text-right">Avg Time</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                            {categories.map((cat, idx) => (
                                                <tr key={cat.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                                    <td className="py-2.5 pr-2 font-bold text-slate-400">#{idx + 1}</td>
                                                    <td className="py-2.5 pr-3">
                                                        <p className="font-semibold text-slate-800 dark:text-slate-100">{cat.name}</p>
                                                        <p className="text-[10px] text-slate-500 dark:text-slate-400">{cat.owner_department}</p>
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-white">
                                                        {cat.count}
                                                    </td>
                                                    <td className="py-2.5 px-2">
                                                        <div className="flex items-center gap-2">
                                                            <div className="h-2 flex-1 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                                                                <div
                                                                    className="h-full rounded-full"
                                                                    style={{
                                                                        width: `${Math.min(100, cat.share_pct)}%`,
                                                                        backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                                                                    }}
                                                                />
                                                            </div>
                                                            <span className="w-10 text-right text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                {cat.share_pct}%
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center">
                                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{cat.closed_count}</span>
                                                        <span className="mx-1 text-slate-300">/</span>
                                                        <span className="font-medium text-slate-600 dark:text-slate-300">{cat.open_count}</span>
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right font-medium text-slate-700 dark:text-slate-300">
                                                        {formatHours(cat.avg_resolution_hours)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <EmptyState
                            icon={Layers}
                            title="No categorized issues"
                            description="Tickets in this range do not have any category data yet."
                        />
                    )}
                </SectionCard>

                {/* SECTION 4: Early Closure Appreciation */}
                <SectionCard
                    number="4"
                    reportId="it.todo.early_closures"
                    module="todo"
                    filterContext={todoFilterContext}
                    title="Early Closure Appreciation"
                    subtitle="Recognize team members who complete and close tasks strictly before their due time."
                    badge={
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Trophy className="h-3 w-3" />
                            {earlyClosures?.total_early_closed ?? 0} Early Closed
                        </span>
                    }
                    rightSlot={
                        (earlyClosures?.recent_early_tasks || []).length > 0 ? (
                            <button
                                type="button"
                                onClick={() => setShowEarlyTasks((prev) => !prev)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 transition"
                            >
                                {showEarlyTasks ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                {showEarlyTasks ? 'Hide Ticket Details' : `View Early Tickets (${earlyClosures.recent_early_tasks.length})`}
                            </button>
                        ) : null
                    }
                >
                    {(earlyClosures?.leaderboard || []).length > 0 ? (
                        <div className="space-y-5">
                            {/* Top 3 Appreciation Podium */}
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                {podium.map((person, idx) => {
                                    const styles = [
                                        'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/30 dark:to-slate-900',
                                        'border-slate-300 bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/60 dark:to-slate-900',
                                        'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:from-orange-950/25 dark:to-slate-900',
                                    ][idx];
                                    const iconColors = ['text-amber-500', 'text-slate-400', 'text-orange-500'][idx];
                                    const label = ['1st Place · Star Performer', '2nd Place', '3rd Place'][idx];
                                    return (
                                        <div key={person.id} className={cn('rounded-xl border p-4 shadow-sm', styles)}>
                                            <div className="flex items-start justify-between">
                                                <div>
                                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        {label}
                                                    </p>
                                                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                                                        {person.name}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{person.department}</p>
                                                </div>
                                                {idx === 0 ? (
                                                    <Trophy className={cn('h-7 w-7', iconColors)} />
                                                ) : (
                                                    <Medal className={cn('h-6 w-6', iconColors)} />
                                                )}
                                            </div>
                                            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-stone-200/60 dark:border-slate-700/60 pt-3 text-center">
                                                <div>
                                                    <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                                                        {person.early_count}
                                                    </p>
                                                    <p className="text-[10px] text-slate-500">Early Tasks</p>
                                                </div>
                                                <div>
                                                    <p className="text-lg font-bold text-slate-900 dark:text-white">
                                                        {person.early_rate_pct}%
                                                    </p>
                                                    <p className="text-[10px] text-slate-500">Early Rate</p>
                                                </div>
                                                <div>
                                                    <p className="text-lg font-bold text-teal-700 dark:text-teal-400">
                                                        {formatHours(person.avg_hours_early)}
                                                    </p>
                                                    <p className="text-[10px] text-slate-500">Avg Early</p>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Leaderboard Table */}
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                            <th className="py-2 pr-2 w-10">Rank</th>
                                            <th className="py-2 pr-3">Team Member</th>
                                            <th className="py-2 px-2 text-center">Early Closed</th>
                                            <th className="py-2 px-2 text-center">Total Closed (w/ Due)</th>
                                            <th className="py-2 px-2 text-center">Early Rate</th>
                                            <th className="py-2 px-2 text-right">Avg Before Due</th>
                                            <th className="py-2 px-2 text-right">Fastest Before Due</th>
                                            <th className="py-2 pl-2 text-right">Total Time Saved</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {earlyClosures.leaderboard.map((person, idx) => (
                                            <tr key={person.id} className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40">
                                                <td className="py-2.5 pr-2 font-bold text-slate-400">#{idx + 1}</td>
                                                <td className="py-2.5 pr-3">
                                                    <p className="font-semibold text-slate-800 dark:text-slate-100">{person.name}</p>
                                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{person.department}</p>
                                                </td>
                                                <td className="py-2.5 px-2 text-center">
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-800 dark:text-emerald-300">
                                                        <CheckCircle2 className="h-3 w-3" />
                                                        {person.early_count}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300">
                                                    {person.total_closed_with_due}
                                                </td>
                                                <td className="py-2.5 px-2 text-center font-semibold text-emerald-700 dark:text-emerald-400">
                                                    {person.early_rate_pct}%
                                                </td>
                                                <td className="py-2.5 px-2 text-right font-semibold text-teal-700 dark:text-teal-400">
                                                    {formatHours(person.avg_hours_early)}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                                                    {formatHours(person.fastest_hours_early)}
                                                </td>
                                                <td className="py-2.5 pl-2 text-right font-bold text-slate-900 dark:text-white">
                                                    {formatHours(person.total_hours_saved)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Optional Early-Closed Tickets Detail */}
                            {showEarlyTasks && (earlyClosures?.recent_early_tasks || []).length > 0 ? (
                                <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/30 p-4">
                                    <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                        <Clock className="h-3.5 w-3.5 text-emerald-600" />
                                        Top Early-Closed Tasks
                                    </h3>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500">
                                                    <th className="py-1.5 pr-3">Task</th>
                                                    <th className="py-1.5 px-2">Category</th>
                                                    <th className="py-1.5 px-2">Completed By</th>
                                                    <th className="py-1.5 px-2">Due Time</th>
                                                    <th className="py-1.5 px-2">Closed Time</th>
                                                    <th className="py-1.5 pl-2 text-right">Early By</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                {earlyClosures.recent_early_tasks.map((t) => (
                                                    <tr key={t.id}>
                                                        <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-100 max-w-xs truncate" title={t.task}>
                                                            {t.task}
                                                        </td>
                                                        <td className="py-2 px-2 text-slate-500 dark:text-slate-400">{t.category}</td>
                                                        <td className="py-2 px-2 font-medium text-slate-700 dark:text-slate-200">{t.resolver_name}</td>
                                                        <td className="py-2 px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">{t.due_date}</td>
                                                        <td className="py-2 px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">{t.closed_at}</td>
                                                        <td className="py-2 pl-2 text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                                            {formatHours(t.hours_early)} early
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <EmptyState
                            icon={Award}
                            title="No early closures in this range"
                            description="Once tasks with due dates are closed ahead of deadline, top performers will appear here for recognition."
                        />
                    )}
                </SectionCard>

                {/* SECTION 5: Department × Branch Issue Matrix (by Location) */}
                <SectionCard
                    number="5"
                    reportId="it.todo.dept_branch_matrix"
                    module="todo"
                    filterContext={todoFilterContext}
                    title="Department × Branch Issue Matrix (by Location)"
                    subtitle="See which department and branch experience the most issues and their #1 recurring issue category."
                    rightSlot={
                        <div className="flex flex-wrap items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            <button
                                type="button"
                                onClick={() => applyFilters({ location_id: null })}
                                className={cn(
                                    'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
                                    currentLocationId === null
                                        ? 'border-slate-900 bg-slate-900 text-white dark:border-teal-500 dark:bg-teal-600'
                                        : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800'
                                )}
                            >
                                All Locations
                            </button>
                            {(matrix?.locations || []).map((loc) => {
                                const isSelected = currentLocationId !== null && Number(currentLocationId) === Number(loc.id);
                                return (
                                    <button
                                        key={loc.id}
                                        type="button"
                                        onClick={() => applyFilters({ location_id: loc.id })}
                                        className={cn(
                                            'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
                                            isSelected
                                                ? 'border-teal-600 bg-teal-600 text-white'
                                                : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-800'
                                        )}
                                    >
                                        {loc.name} ({loc.ticket_count})
                                    </button>
                                );
                            })}
                        </div>
                    }
                >
                    {(matrix?.rows || []).length > 0 ? (
                        <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-stone-50 dark:bg-slate-800/70 border-b border-stone-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                        <th className="sticky left-0 z-10 bg-stone-50 dark:bg-slate-800 px-3 py-2.5 border-r border-stone-200 dark:border-slate-700 whitespace-nowrap">
                                            Location
                                        </th>
                                        <th className="px-3 py-2.5 border-r border-stone-200 dark:border-slate-700 whitespace-nowrap">
                                            Department
                                        </th>
                                        {(matrix?.branches || []).map((br) => (
                                            <th key={br.id} className="px-3 py-2.5 text-center whitespace-nowrap">
                                                {br.name}
                                            </th>
                                        ))}
                                        <th className="px-3 py-2.5 text-center border-l border-stone-200 dark:border-slate-700 bg-stone-100/70 dark:bg-slate-800 whitespace-nowrap">
                                            Total
                                        </th>
                                        <th className="px-3 py-2.5 whitespace-nowrap">
                                            Top Issue Type
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {matrix.rows.map((row) => (
                                        <tr key={row.key} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/30">
                                            <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2.5 border-r border-stone-200 dark:border-slate-800 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                <span className="inline-flex items-center gap-1">
                                                    <MapPin className="h-3 w-3 text-slate-400" />
                                                    {row.location_name}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5 border-r border-stone-200 dark:border-slate-800 whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <Building2 className="h-3.5 w-3.5 text-slate-400" />
                                                    {row.department_name}
                                                </span>
                                            </td>
                                            {(matrix?.branches || []).map((br) => {
                                                const count = Number(row.branch_counts?.[br.id] ?? 0);
                                                return (
                                                    <td key={br.id} className="px-2 py-2 text-center">
                                                        <span
                                                            className={cn(
                                                                'inline-flex h-7 min-w-[2rem] items-center justify-center rounded-lg px-2 text-xs transition',
                                                                getHeatCellClass(count, matrix.max_cell_value)
                                                            )}
                                                        >
                                                            {count > 0 ? count : '—'}
                                                        </span>
                                                    </td>
                                                );
                                            })}
                                            <td className="px-3 py-2.5 text-center border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 font-bold text-slate-900 dark:text-white">
                                                {row.total}
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                                {row.top_category ? (
                                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/30 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                                                        {row.top_category}
                                                        <span className="font-bold">({row.top_category_count})</span>
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-stone-100/80 dark:bg-slate-800/80 border-t-2 border-stone-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                                        <td colSpan={2} className="sticky left-0 z-10 bg-stone-100 dark:bg-slate-800 px-3 py-2.5 border-r border-stone-200 dark:border-slate-700">
                                            Branch Totals
                                        </td>
                                        {(matrix?.branches || []).map((br) => (
                                            <td key={br.id} className="px-3 py-2.5 text-center">
                                                {matrix.branch_totals?.[br.id] ?? 0}
                                            </td>
                                        ))}
                                        <td className="px-3 py-2.5 text-center border-l border-stone-200 dark:border-slate-700 text-teal-700 dark:text-teal-300">
                                            {matrix.grand_total ?? 0}
                                        </td>
                                        <td className="px-3 py-2.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                            Grand Total
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    ) : (
                        <EmptyState
                            icon={Building2}
                            title="No department/branch records"
                            description="No tickets match the selected location, scope, and date range."
                        />
                    )}
                </SectionCard>

                {/* SECTION 6: AI Management Decision Request Report */}
                <div ref={aiSectionRef} className="scroll-mt-32">
                    <SectionCard
                        number="6"
                        reportId="it.todo.ai_decision_report"
                        module="todo"
                        filterContext={{ ...todoFilterContext, language: aiLanguage }}
                        title="AI Management Decision Request Report"
                        subtitle="Traces only user-written task titles & descriptions (ignoring user priority and old categories), designs AI-generated categories, and presents suggestive lists for management approval."
                        badge={
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 dark:bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-500/30">
                                <Sparkles className="h-3 w-3" />
                                Pure User-Text Analysis
                            </span>
                        }
                        rightSlot={
                            <div className="flex flex-wrap items-center gap-2">
                                <select
                                    value={aiLanguage}
                                    onChange={(e) => setAiLanguage(e.target.value)}
                                    disabled={aiLoading}
                                    aria-label="AI Report Language"
                                    className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-violet-500 focus:ring-violet-500"
                                >
                                    <option value="my">Myanmar (မြန်မာ)</option>
                                    <option value="en">English</option>
                                    <option value="bilingual">Bilingual (EN + MM)</option>
                                </select>

                                {aiReport && !aiReport.empty ? (
                                    <button
                                        type="button"
                                        onClick={handleCopyAiSummary}
                                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-700 transition"
                                    >
                                        {aiCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                                        {aiCopied ? 'Copied!' : 'Copy Decision Report'}
                                    </button>
                                ) : null}

                                <button
                                    type="button"
                                    disabled={aiLoading}
                                    onClick={() => handleGenerateAiReport()}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition"
                                >
                                    {aiLoading ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : aiReport ? (
                                        <RefreshCw className="h-3.5 w-3.5" />
                                    ) : (
                                        <Sparkles className="h-3.5 w-3.5" />
                                    )}
                                    {aiLoading ? 'Analyzing User Input...' : aiReport ? 'Regenerate' : 'Generate AI Report'}
                                </button>
                            </div>
                        }
                    >
                        {isAiReportStale ? (
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                                <span>
                                    Filters have changed since this report was generated ({aiReport.meta?.start_date} to {aiReport.meta?.end_date}, {aiReport.meta?.scope?.toUpperCase()} scope).
                                </span>
                                <button
                                    type="button"
                                    onClick={() => handleGenerateAiReport()}
                                    disabled={aiLoading}
                                    className="font-bold underline hover:no-underline"
                                >
                                    Regenerate for current filters
                                </button>
                            </div>
                        ) : null}

                        {aiError ? (
                            <div className="rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
                                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                                <div>
                                    <p className="font-semibold">Unable to generate AI report</p>
                                    <p className="mt-0.5">{aiError}</p>
                                </div>
                            </div>
                        ) : null}

                        {aiLoading ? (
                            <div className="space-y-4 animate-pulse py-2">
                                <div className="rounded-xl border border-violet-100 dark:border-violet-900/40 bg-violet-50/40 dark:bg-violet-950/20 p-5 space-y-2.5">
                                    <div className="h-4 w-1/3 rounded bg-violet-200/70 dark:bg-violet-800/40" />
                                    <div className="h-3 w-full rounded bg-stone-200 dark:bg-slate-700" />
                                    <div className="h-3 w-5/6 rounded bg-stone-200 dark:bg-slate-700" />
                                </div>
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    <div className="h-40 rounded-xl bg-stone-100 dark:bg-slate-800" />
                                    <div className="h-40 rounded-xl bg-stone-100 dark:bg-slate-800" />
                                </div>
                                <p className="text-center text-xs font-medium text-violet-700 dark:text-violet-300">
                                    Analyzing user-written text, designing AI categories, and drafting management decision requests...
                                </p>
                            </div>
                        ) : null}

                        {!aiLoading && !aiReport && !aiError ? (
                            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-violet-300/80 dark:border-violet-800/70 bg-gradient-to-br from-violet-50/50 via-white to-teal-50/40 dark:from-violet-950/20 dark:via-slate-900 dark:to-teal-950/10 px-6 py-10 text-center">
                                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-teal-600 text-white shadow-md">
                                    <Sparkles className="h-6 w-6" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Generate AI Management Decision Request Report
                                </h3>
                                <ul className="mt-2.5 max-w-md space-y-1 text-left text-xs text-slate-600 dark:text-slate-400">
                                    <li className="flex items-start gap-2">
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                        <span>Traces only user-written task text ({summary?.total_tickets ?? 0} tickets) — ignores user-selected priority</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                        <span>Designs &amp; creates new AI-generated error categories</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                        <span>Lists frequent errors, suggestive fixes, and approval requests</span>
                                    </li>
                                </ul>
                                <button
                                    type="button"
                                    onClick={() => handleGenerateAiReport()}
                                    className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition"
                                >
                                    <Sparkles className="h-3.5 w-3.5" />
                                    Generate AI Report
                                </button>
                            </div>
                        ) : null}

                        {!aiLoading && aiReport?.empty ? (
                            <EmptyState
                                icon={Sparkles}
                                title="No tickets to analyze"
                                description={aiReport.message || 'Expand your date range or switch scope, then generate again.'}
                            />
                        ) : null}

                        {!aiLoading && aiReport && !aiReport.empty ? (
                            <div className="space-y-6">
                                {/* 1. Management Decision Request Header & Key Findings (List Only) */}
                                <div className="rounded-2xl border border-violet-200/80 dark:border-violet-800/60 bg-gradient-to-br from-violet-50/70 via-white to-teal-50/50 dark:from-violet-950/30 dark:via-slate-900 dark:to-teal-950/20 p-5 shadow-sm">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <span className="inline-flex items-center rounded-md bg-violet-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                                Management Decision Request Report
                                            </span>
                                            <h3 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
                                                {aiReport.report_title}
                                            </h3>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                            <span className="rounded-full bg-white/90 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-2.5 py-1">
                                                {aiReport.meta?.analyzed_ticket_count} / {aiReport.meta?.total_matching_tickets} tickets analyzed
                                                {aiReport.meta?.truncated ? ' (capped)' : ''}
                                            </span>
                                            <span className="rounded-full bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 px-2.5 py-1 text-teal-800 dark:text-teal-300 font-semibold">
                                                {(aiReport.ai_categories || []).length} AI Categories Created
                                            </span>
                                        </div>
                                    </div>

                                    {(aiReport.key_findings || []).length > 0 ? (
                                        <div className="mt-4">
                                            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                Key Findings (From User Input Analysis)
                                            </p>
                                            <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
                                                {aiReport.key_findings.map((finding, idx) => (
                                                    <li
                                                        key={idx}
                                                        className="flex items-start gap-2 rounded-xl border border-stone-200/70 dark:border-slate-700/70 bg-white/85 dark:bg-slate-800/60 px-3 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100"
                                                    >
                                                        <CheckCircle2 className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400 mt-0.5" />
                                                        <span>{finding}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}

                                    <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                        <li>• Analysis basis: User task titles &amp; descriptions only (user priority ignored)</li>
                                        <li>• Model: <strong>{aiReport.meta?.model}</strong> ({aiReport.meta?.provider})</li>
                                        <li>• Generated: {aiReport.meta?.generated_at}</li>
                                    </ul>
                                </div>

                                {/* 2. AI-Generated Categories (Designed from User Descriptions) */}
                                {(aiReport.ai_categories || []).length > 0 ? (
                                    <div className="space-y-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                AI-Generated Categories — Frequent Errors &amp; Fix Suggestions
                                            </h3>
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                Sorted by ticket frequency
                                            </span>
                                        </div>

                                        <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                                            <ApexChartBox
                                                options={aiErrorChartOptions}
                                                height={Math.max(220, aiReport.ai_categories.length * 42)}
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                            {aiReport.ai_categories.map((cat, idx) => (
                                                <div
                                                    key={`${cat.category_name}-${idx}`}
                                                    className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col"
                                                >
                                                    <div className="flex items-start justify-between gap-3 border-b border-stone-100 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 px-4 py-3">
                                                        <div className="min-w-0">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span
                                                                    className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold text-white"
                                                                    style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                                                                >
                                                                    #{idx + 1}
                                                                </span>
                                                                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                                                    {cat.category_name}
                                                                </h4>
                                                                <span className="rounded-full bg-violet-100 dark:bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                                                                    AI Category
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <div className="shrink-0 text-right">
                                                            <p className="text-lg font-bold leading-none text-slate-900 dark:text-white">
                                                                {cat.ticket_count}
                                                            </p>
                                                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                                                {cat.share_pct}% share
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="p-4 flex flex-col gap-3 flex-1">
                                                        {/* Frequent Errors Found (List) */}
                                                        {(cat.frequent_errors || []).length > 0 ? (
                                                            <div>
                                                                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                                                                    Frequent Errors Found
                                                                </p>
                                                                <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200">
                                                                    {cat.frequent_errors.map((err, eIdx) => (
                                                                        <li key={eIdx} className="flex items-start gap-2">
                                                                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                                                                            <span>{err}</span>
                                                                        </li>
                                                                    ))}
                                                                </ul>
                                                            </div>
                                                        ) : null}

                                                        {/* How to Fix Suggestions (List) */}
                                                        {(cat.how_to_fix || []).length > 0 ? (
                                                            <div className="rounded-lg border border-teal-200/70 dark:border-teal-800/50 bg-teal-50/60 dark:bg-teal-950/25 p-3">
                                                                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-teal-800 dark:text-teal-300">
                                                                    How to Fix (Suggested Actions)
                                                                </p>
                                                                <ul className="space-y-1 text-xs text-teal-950 dark:text-teal-100">
                                                                    {cat.how_to_fix.map((fix, fIdx) => (
                                                                        <li key={fIdx} className="flex items-start gap-2">
                                                                            <span className="shrink-0 font-bold text-teal-600 dark:text-teal-400">→</span>
                                                                            <span>{fix}</span>
                                                                        </li>
                                                                    ))}
                                                                </ul>
                                                            </div>
                                                        ) : null}

                                                        {/* User Description Trace */}
                                                        {(cat.user_evidence || []).length > 0 ? (
                                                            <div className="rounded-lg border border-stone-200/80 dark:border-slate-700/80 bg-stone-50/60 dark:bg-slate-950/40 p-2.5 space-y-1">
                                                                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                                    <MessageSquareQuote className="h-3 w-3 text-violet-500" />
                                                                    User Description Trace
                                                                </p>
                                                                <ul className="space-y-1">
                                                                    {cat.user_evidence.map((ev, sIdx) => (
                                                                        <li key={sIdx} className="text-[11px] italic text-slate-600 dark:text-slate-300">
                                                                            {ev.ticket_id ? (
                                                                                <span className="not-italic mr-1.5 inline-flex items-center rounded bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                                                                    #{ev.ticket_id}
                                                                                </span>
                                                                            ) : null}
                                                                            &ldquo;{ev.excerpt}&rdquo;
                                                                        </li>
                                                                    ))}
                                                                </ul>
                                                            </div>
                                                        ) : null}

                                                        {(cat.affected_departments || []).length > 0 ? (
                                                            <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
                                                                {cat.affected_departments.map((dept) => (
                                                                    <span
                                                                        key={dept}
                                                                        className="rounded-md bg-stone-100 dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                                                                    >
                                                                        {dept}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}

                                {/* 3. Management Decision Requests (Approval List) */}
                                {(aiReport.decision_requests || []).length > 0 ? (
                                    <div className="space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                Management Decision Requests (For Approval)
                                            </h3>
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                Mark status during management review (included in Copy Decision Report)
                                            </span>
                                        </div>
                                        <div className="space-y-3">
                                            {aiReport.decision_requests.map((dr, idx) => {
                                                const currentStatus = decisionStatuses[idx] || 'pending';
                                                const cardBorder =
                                                    currentStatus === 'approved'
                                                        ? 'border-emerald-300 dark:border-emerald-700/70 bg-emerald-50/30 dark:bg-emerald-950/15'
                                                        : currentStatus === 'deferred'
                                                            ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/30 dark:bg-amber-950/15'
                                                            : 'border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900';

                                                return (
                                                    <div key={idx} className={cn('rounded-xl border p-4 shadow-sm transition', cardBorder)}>
                                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="inline-flex rounded-md bg-slate-900 dark:bg-violet-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                                                        Decision #{idx + 1}
                                                                    </span>
                                                                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                                                        {dr.decision_title}
                                                                    </h4>
                                                                </div>
                                                            </div>

                                                            <div className="inline-flex shrink-0 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
                                                                {[
                                                                    { id: 'pending', label: 'Pending' },
                                                                    { id: 'approved', label: 'Approve' },
                                                                    { id: 'deferred', label: 'Defer' },
                                                                ].map((opt) => (
                                                                    <button
                                                                        key={opt.id}
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setDecisionStatuses((prev) => ({
                                                                                ...prev,
                                                                                [idx]: opt.id,
                                                                            }))
                                                                        }
                                                                        className={cn(
                                                                            'rounded-md px-2.5 py-1 text-[10px] font-bold transition',
                                                                            currentStatus === opt.id
                                                                                ? opt.id === 'approved'
                                                                                    ? 'bg-emerald-600 text-white'
                                                                                    : opt.id === 'deferred'
                                                                                        ? 'bg-amber-500 text-white'
                                                                                        : 'bg-slate-700 text-white'
                                                                                : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-700'
                                                                        )}
                                                                    >
                                                                        {opt.label}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>

                                                        <ul className="mt-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                                                            {dr.reason ? (
                                                                <li className="flex items-start gap-2">
                                                                    <span className="shrink-0 font-bold text-violet-600 dark:text-violet-400">• Why:</span>
                                                                    <span>{dr.reason}</span>
                                                                </li>
                                                            ) : null}
                                                            {(dr.suggested_fix_steps || []).length > 0 ? (
                                                                <li className="pt-1">
                                                                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                                        Suggested Steps After Approval
                                                                    </span>
                                                                    <ul className="mt-1 space-y-1 pl-1">
                                                                        {dr.suggested_fix_steps.map((step, sIdx) => (
                                                                            <li key={sIdx} className="flex items-start gap-2">
                                                                                <span className="shrink-0 font-bold text-teal-600 dark:text-teal-400">→</span>
                                                                                <span>{step}</span>
                                                                            </li>
                                                                        ))}
                                                                    </ul>
                                                                </li>
                                                            ) : null}
                                                        </ul>

                                                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 dark:border-slate-800 pt-2.5 text-[11px]">
                                                            {dr.recommended_owner ? (
                                                                <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
                                                                    <strong>Suggested Owner:</strong> {dr.recommended_owner}
                                                                </span>
                                                            ) : null}
                                                            {dr.expected_outcome ? (
                                                                <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 font-medium text-teal-800 dark:text-teal-300">
                                                                    <strong>Expected Outcome:</strong> {dr.expected_outcome}
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                    </SectionCard>
                </div>
                    </>
                )}
            </div>
            {canViewFeedbackInbox ? (
                <ReportFeedbackDrawer
                    isOpen={isFeedbackDrawerOpen}
                    onClose={() => setIsFeedbackDrawerOpen(false)}
                />
            ) : null}
        </AppLayout>
    );
}
