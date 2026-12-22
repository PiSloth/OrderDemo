import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import ApexCharts from 'apexcharts';
import {
    AlertTriangle,
    Building2,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    ExternalLink,
    Layers,
    Loader2,
    MapPin,
    MessageSquareQuote,
    RefreshCw,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Timer,
    TrendingUp,
    Users,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import ReportFeedbackWidget from './ReportFeedbackWidget';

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

function EmptyState({ icon: Icon = Layers, title = 'No data available', description = 'Try expanding the date range.' }) {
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

function SectionCard({ number, title, subtitle, badge, rightSlot, reportId, module = 'erp_issues', filterContext = {}, children }) {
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

function RootCauseChips({ rootCauses = [] }) {
    if (!rootCauses || rootCauses.length === 0) {
        return <span className="text-slate-400 text-[11px]">—</span>;
    }

    return (
        <div className="flex flex-wrap gap-1">
            {rootCauses.map((rc, idx) => (
                <span
                    key={`${rc.name}-${idx}`}
                    className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium',
                        rc.name === 'Not Recorded'
                            ? 'border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            : 'border-amber-200/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                    )}
                >
                    <span>{rc.name}</span>
                    <span className="font-bold">({rc.count})</span>
                </span>
            ))}
        </div>
    );
}

export default function ErpIssueReportTab({
    erpReport = {},
    filters = {},
    onApplyFilters,
    externalAiTrigger = 0,
    onAiLoadingChange,
}) {
    const meta = erpReport?.meta || {};
    const summary = erpReport?.summary || {};
    const weekly = erpReport?.weekly_internal_sla || { weeks: [], lead_time_summary: {} };
    const leadSummary = weekly?.lead_time_summary || {};
    const thirdParty = erpReport?.third_party_performance || { weeks: [], lead_time_summary: {}, issues: [] };
    const tpLeadSummary = thirdParty?.lead_time_summary || {};
    const modules = erpReport?.module_breakdown || [];
    const engagement = erpReport?.end_user_engagement || {};
    const matrix = erpReport?.department_branch_matrix || { locations: [], branches: [], rows: [], branch_totals: {}, grand_total: 0, max_cell_value: 0 };
    const [showThirdPartyIssues, setShowThirdPartyIssues] = useState(false);

    // AI Report state
    const aiSectionRef = useRef(null);
    const lastTriggerRef = useRef(0);
    const [aiLanguage, setAiLanguage] = useState('my');
    const [aiReport, setAiReport] = useState(null);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState(null);
    const [aiCopied, setAiCopied] = useState(false);
    const [aiGeneratedKey, setAiGeneratedKey] = useState(null);
    const [decisionStatuses, setDecisionStatuses] = useState({});

    const currentFilterKey = `${filters?.start_date || ''}|${filters?.end_date || ''}|${filters?.location_id ?? 'all'}`;
    const erpFilterContext = useMemo(() => ({
        start_date: filters?.start_date,
        end_date: filters?.end_date,
        location_id: filters?.location_id ?? null,
    }), [filters?.start_date, filters?.end_date, filters?.location_id]);
    const isAiReportStale = Boolean(aiReport && !aiReport.empty && aiGeneratedKey && aiGeneratedKey !== currentFilterKey);
    const currentLocationId = filters?.location_id ?? null;

    useEffect(() => {
        if (typeof onAiLoadingChange === 'function') {
            onAiLoadingChange(aiLoading);
        }
    }, [aiLoading, onAiLoadingChange]);

    const handleGenerateAiReport = async ({ scrollToSection = false } = {}) => {
        if (scrollToSection && aiSectionRef.current) {
            aiSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setAiLoading(true);
        setAiError(null);
        try {
            const payload = {
                start_date: filters?.start_date || meta?.start_date,
                end_date: filters?.end_date || meta?.end_date,
                location_id: filters?.location_id ?? null,
                language: aiLanguage,
            };
            const { data } = await axios.post('/excellent/dashboard/information-technology/erp-ai-report', payload);
            setAiReport(data);
            setDecisionStatuses({});
            setAiGeneratedKey(currentFilterKey);
        } catch (err) {
            const msg = err?.response?.data?.message || 'Failed to generate ERP AI decision request report. Please try again.';
            setAiError(msg);
        } finally {
            setAiLoading(false);
        }
    };

    useEffect(() => {
        if (externalAiTrigger > 0 && externalAiTrigger !== lastTriggerRef.current) {
            lastTriggerRef.current = externalAiTrigger;
            handleGenerateAiReport({ scrollToSection: true });
        }
    }, [externalAiTrigger]);

    const handleCopyAiSummary = async () => {
        if (!aiReport || aiReport.empty) return;
        const lines = [];
        lines.push(aiReport.report_title || `ERP Issues Management Decision Request Report (${aiReport.meta?.start_date} to ${aiReport.meta?.end_date})`);
        lines.push(`• Period: ${aiReport.meta?.start_date} to ${aiReport.meta?.end_date}`);
        lines.push(`• Analyzed: ${aiReport.meta?.analyzed_issue_count} of ${aiReport.meta?.total_matching_issues} issues (user title & description only)`);
        if ((aiReport.key_findings || []).length > 0) {
            lines.push('', 'KEY FINDINGS:');
            aiReport.key_findings.forEach((f) => lines.push(`• ${f}`));
        }
        if ((aiReport.ai_categories || []).length > 0) {
            lines.push('', 'AI-GENERATED CATEGORIES:');
            aiReport.ai_categories.forEach((cat, idx) => {
                lines.push(`${idx + 1}. ${cat.category_name} | New: ${cat.new_created} | Finished (This): ${cat.finished_this_period} | Finished (Past): ${cat.finished_past_period} | Total Finished: ${cat.total_finished}`);
                if ((cat.root_causes || []).length > 0) {
                    lines.push(`   Root Causes: ${cat.root_causes.map((r) => `${r.name} (${r.count})`).join(', ')}`);
                }
                (cat.frequent_errors || []).forEach((err) => lines.push(`   • Error: ${err}`));
                (cat.how_to_fix || []).forEach((fix) => lines.push(`   → Fix: ${fix}`));
            });
        }
        if ((aiReport.decision_requests || []).length > 0) {
            lines.push('', 'MANAGEMENT DECISION REQUESTS:');
            aiReport.decision_requests.forEach((dr, idx) => {
                const status = (decisionStatuses[idx] || 'pending').toUpperCase();
                lines.push(`${idx + 1}. [${status}] ${dr.decision_title}`);
                if (dr.reason) lines.push(`   • Reason: ${dr.reason}`);
                (dr.suggested_fix_steps || []).forEach((step) => lines.push(`   → ${step}`));
                if (dr.recommended_owner) lines.push(`   • Owner: ${dr.recommended_owner}`);
                if (dr.expected_outcome) lines.push(`   • Outcome: ${dr.expected_outcome}`);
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

    // Weekly Internal SLA Chart
    const weeklyChartOptions = useMemo(() => {
        const weeks = weekly?.weeks || [];
        return {
            chart: { type: 'line', stacked: false },
            stroke: { width: [0, 0, 3], curve: 'smooth' },
            plotOptions: {
                bar: { columnWidth: '48%', borderRadius: 4 },
            },
            series: [
                { name: 'Passed (On Time)', type: 'column', data: weeks.map((w) => Number(w.passed || 0)) },
                { name: 'Failed / Overdue', type: 'column', data: weeks.map((w) => Number(w.failed || 0)) },
                { name: 'Pass Rate (%)', type: 'line', data: weeks.map((w) => (w.pass_rate_pct !== null ? Number(w.pass_rate_pct) : null)) },
            ],
            colors: ['#10b981', '#f43f5e', '#2563eb'],
            xaxis: {
                categories: weeks.map((w) => w.label),
                labels: { style: { colors: '#64748b', fontSize: '11px' } },
            },
            yaxis: [
                {
                    title: { text: 'Issues', style: { color: '#64748b', fontSize: '11px' } },
                    allowDecimals: false,
                    labels: { style: { colors: '#64748b', fontSize: '11px' } },
                },
                {
                    opposite: true,
                    min: 0,
                    max: 100,
                    title: { text: 'Pass Rate %', style: { color: '#2563eb', fontSize: '11px' } },
                    labels: {
                        formatter: (v) => (v !== null && v !== undefined ? `${Math.round(v)}%` : ''),
                        style: { colors: '#2563eb', fontSize: '11px' },
                    },
                },
            ],
            legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px' },
            dataLabels: { enabled: false },
            grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
        };
    }, [weekly?.weeks]);

    // Third-Party Weekly Chart
    const thirdPartyChartOptions = useMemo(() => {
        const weeks = thirdParty?.weeks || [];
        return {
            chart: { type: 'line', stacked: false },
            stroke: { width: [0, 0, 3], curve: 'smooth' },
            plotOptions: {
                bar: { columnWidth: '48%', borderRadius: 4 },
            },
            series: [
                { name: 'Passed (On Time)', type: 'column', data: weeks.map((w) => Number(w.passed || 0)) },
                { name: 'Failed / Overdue', type: 'column', data: weeks.map((w) => Number(w.failed || 0)) },
                { name: 'Pass Rate (%)', type: 'line', data: weeks.map((w) => (w.pass_rate_pct !== null ? Number(w.pass_rate_pct) : null)) },
            ],
            colors: ['#0ea5e9', '#f43f5e', '#7c3aed'],
            xaxis: {
                categories: weeks.map((w) => w.label),
                labels: { style: { colors: '#64748b', fontSize: '11px' } },
            },
            yaxis: [
                {
                    title: { text: 'Issues', style: { color: '#64748b', fontSize: '11px' } },
                    allowDecimals: false,
                    labels: { style: { colors: '#64748b', fontSize: '11px' } },
                },
                {
                    opposite: true,
                    min: 0,
                    max: 100,
                    title: { text: 'Pass Rate %', style: { color: '#7c3aed', fontSize: '11px' } },
                    labels: {
                        formatter: (v) => (v !== null && v !== undefined ? `${Math.round(v)}%` : ''),
                        style: { colors: '#7c3aed', fontSize: '11px' },
                    },
                },
            ],
            legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px' },
            dataLabels: { enabled: false },
            grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
        };
    }, [thirdParty?.weeks]);

    // Module Chart
    const moduleChartOptions = useMemo(() => {
        const rows = modules.filter((m) => m.new_created > 0 || m.total_finished > 0);
        return {
            chart: { type: 'bar' },
            plotOptions: {
                bar: { horizontal: false, columnWidth: '52%', borderRadius: 4 },
            },
            series: [
                { name: 'New Created', data: rows.map((m) => Number(m.new_created || 0)) },
                { name: 'Finished (This Period)', data: rows.map((m) => Number(m.finished_this_period || 0)) },
                { name: 'Finished (Past Period)', data: rows.map((m) => Number(m.finished_past_period || 0)) },
            ],
            colors: ['#2563eb', '#10b981', '#0f766e'],
            xaxis: {
                categories: rows.map((m) => m.name),
                labels: {
                    rotate: rows.length > 5 ? -25 : 0,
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
        };
    }, [modules]);

    // End-User Engagement Trend Chart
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

    // AI Category Chart
    const aiCategoryChartOptions = useMemo(() => {
        const cats = aiReport?.ai_categories || [];
        return {
            chart: { type: 'bar' },
            plotOptions: {
                bar: { horizontal: false, columnWidth: '48%', borderRadius: 4 },
            },
            series: [
                { name: 'New Created', data: cats.map((c) => Number(c.new_created || 0)) },
                { name: 'Finished (This Period)', data: cats.map((c) => Number(c.finished_this_period || 0)) },
                { name: 'Finished (Past Period)', data: cats.map((c) => Number(c.finished_past_period || 0)) },
            ],
            colors: ['#7c3aed', '#10b981', '#0f766e'],
            xaxis: {
                categories: cats.map((c) => c.category_name),
                labels: {
                    rotate: cats.length > 4 ? -20 : 0,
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
        };
    }, [aiReport?.ai_categories]);

    const getHeatCellClass = (count, max) => {
        if (!count || count <= 0) return 'text-slate-300 dark:text-slate-600';
        const ratio = max > 0 ? count / max : 0;
        if (ratio >= 0.75) return 'bg-rose-600 text-white font-bold shadow-sm';
        if (ratio >= 0.5) return 'bg-rose-200/90 text-rose-900 dark:bg-rose-500/35 dark:text-rose-100 font-semibold';
        if (ratio >= 0.25) return 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200 font-semibold';
        return 'bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200 font-medium';
    };

    const topModule = summary?.top_module || null;

    return (
        <div className="space-y-6">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">New Created</span>
                        <Layers className="h-4 w-4 text-blue-500" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{summary?.new_created ?? 0}</p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {summary?.internal_created ?? 0} internal · {summary?.third_party_created ?? 0} 3rd-party
                    </p>
                </div>

                <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Finished Issues</span>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-emerald-900 dark:text-emerald-100">{summary?.total_finished ?? 0}</p>
                    <p className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                        {summary?.finished_this_period ?? 0} this · {summary?.finished_past_period ?? 0} past period
                    </p>
                </div>

                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Internal Pass Rate</span>
                        <ShieldCheck className="h-4 w-4 text-teal-600" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                        {summary?.internal_pass_rate_pct !== null && summary?.internal_pass_rate_pct !== undefined
                            ? `${summary.internal_pass_rate_pct}%`
                            : '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {summary?.internal_passed_count ?? 0} passed · {summary?.internal_failed_count ?? 0} overdue
                    </p>
                </div>

                <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">Internal Lead Time</span>
                        <Timer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    </div>
                    <p className="mt-2 text-2xl font-bold text-indigo-900 dark:text-indigo-100">
                        {summary?.internal_avg_lead_formatted || '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                        Avg (8 hours = 1 day)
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
                    <p className="mt-1 text-[11px] text-teal-700/80 dark:text-teal-300/80">
                        {summary?.end_user_issues ?? 0} end-user · {summary?.it_logged_issues ?? 0} IT
                    </p>
                </div>

                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Top Module</span>
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                    </div>
                    <p className="mt-2 truncate text-base font-bold text-slate-900 dark:text-white" title={topModule?.name || 'None'}>
                        {topModule?.name || '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {topModule ? `${topModule.new_created} new (${topModule.share_pct}%)` : 'No new issues'}
                    </p>
                </div>
            </div>

            {/* SECTION 1: Weekly Internal Resolution Pass Rate & Lead Time */}
            <SectionCard
                number="1"
                reportId="it.erp.internal_weekly_sla"
                module="erp_issues"
                filterContext={erpFilterContext}
                title="Weekly Internal Resolution Pass Rate & Lead Time"
                subtitle="Tracks ONLY internal issues (third-party resolver issues excluded). Passed = closed without overdue. Lead time marks 8 hours = 1 day."
                badge={
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/30">
                        <Clock className="h-3 w-3" />
                        Internal Only · 8h = 1 Day
                    </span>
                }
            >
                {(weekly?.weeks || []).length > 0 ? (
                    <div className="space-y-5">
                        {/* Lead Time Summary Strip */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                            {[
                                { label: 'Resolved Internal', value: leadSummary?.resolved_count ?? 0, sub: 'Issues closed in range' },
                                { label: 'Avg Lead Time', value: leadSummary?.avg_formatted || '—', sub: leadSummary?.avg_hours !== null && leadSummary?.avg_hours !== undefined ? `${leadSummary.avg_hours}h total` : 'No closed internal' },
                                { label: 'Median Lead Time', value: leadSummary?.median_formatted || '—', sub: leadSummary?.median_hours !== null && leadSummary?.median_hours !== undefined ? `${leadSummary.median_hours}h total` : '—' },
                                { label: 'Fastest Resolution', value: leadSummary?.min_formatted || '—', sub: leadSummary?.min_hours !== null && leadSummary?.min_hours !== undefined ? `${leadSummary.min_hours}h` : '—' },
                                { label: 'Slowest Resolution', value: leadSummary?.max_formatted || '—', sub: leadSummary?.max_hours !== null && leadSummary?.max_hours !== undefined ? `${leadSummary.max_hours}h` : '—' },
                            ].map((stat) => (
                                <div key={stat.label} className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 p-3 text-center">
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{stat.label}</p>
                                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{stat.value}</p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{stat.sub}</p>
                                </div>
                            ))}
                        </div>

                        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <ApexChartBox options={weeklyChartOptions} height={290} />
                            </div>
                            <div className="lg:col-span-5 overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                            <th className="py-2 pr-2">Week</th>
                                            <th className="py-2 px-1.5 text-center">Pass</th>
                                            <th className="py-2 px-1.5 text-center">Overdue</th>
                                            <th className="py-2 px-1.5 text-center">On Track</th>
                                            <th className="py-2 px-1.5 text-center">Pass Rate</th>
                                            <th className="py-2 pl-2 text-right">Lead Time</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {weekly.weeks.map((w) => {
                                            const rateBadge =
                                                w.pass_rate_pct === null
                                                    ? 'bg-stone-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                                    : w.pass_rate_pct >= 80
                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                                        : w.pass_rate_pct >= 50
                                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300';
                                            return (
                                                <tr key={w.key} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                                    <td className="py-2.5 pr-2 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">{w.label}</td>
                                                    <td className="py-2.5 px-1.5 text-center font-bold text-emerald-700 dark:text-emerald-400">{w.passed}</td>
                                                    <td className="py-2.5 px-1.5 text-center font-bold text-rose-600 dark:text-rose-400">{w.failed}</td>
                                                    <td className="py-2.5 px-1.5 text-center text-slate-500 dark:text-slate-400">{w.on_track}</td>
                                                    <td className="py-2.5 px-1.5 text-center">
                                                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold', rateBadge)}>
                                                            {w.pass_rate_pct !== null ? `${w.pass_rate_pct}%` : '—'}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                                        {w.avg_lead_formatted}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                ) : (
                    <EmptyState icon={ShieldCheck} title="No internal issues evaluated" description="No internal ERP issues fall in this date range." />
                )}
            </SectionCard>

            {/* SECTION 2: Third-Party Developer Performance */}
            <SectionCard
                number="2"
                reportId="it.erp.third_party_performance"
                module="erp_issues"
                filterContext={erpFilterContext}
                title="Third-Party Developer Performance"
                subtitle="Evaluates external / third-party resolver issues separately from internal IT resolution. Lead time marks 8 hours = 1 day."
                badge={
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-500/30">
                        <ExternalLink className="h-3 w-3" />
                        External Vendor · 8h = 1 Day
                    </span>
                }
                rightSlot={
                    (thirdParty?.issues || []).length > 0 ? (
                        <button
                            type="button"
                            onClick={() => setShowThirdPartyIssues((prev) => !prev)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 transition"
                        >
                            {showThirdPartyIssues ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            {showThirdPartyIssues ? 'Hide Issues' : `View Third-Party Issues (${thirdParty.issues.length})`}
                        </button>
                    ) : null
                }
            >
                {(thirdParty?.new_created ?? 0) > 0 || (thirdParty?.total_finished ?? 0) > 0 || (thirdParty?.total_evaluated ?? 0) > 0 ? (
                    <div className="space-y-5">
                        {/* Third-Party KPI Strip */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                            {[
                                { label: 'New Created', value: thirdParty?.new_created ?? 0, sub: 'Assigned to 3rd-party' },
                                { label: 'Total Finished', value: thirdParty?.total_finished ?? 0, sub: `${thirdParty?.finished_this_period ?? 0} this · ${thirdParty?.finished_past_period ?? 0} past` },
                                {
                                    label: 'Pass Rate',
                                    value: thirdParty?.overall_pass_rate_pct !== null && thirdParty?.overall_pass_rate_pct !== undefined ? `${thirdParty.overall_pass_rate_pct}%` : '—',
                                    sub: `${thirdParty?.total_passed ?? 0} passed · ${thirdParty?.total_failed ?? 0} overdue`,
                                },
                                { label: 'Avg Lead Time', value: tpLeadSummary?.avg_formatted || '—', sub: tpLeadSummary?.avg_hours !== null && tpLeadSummary?.avg_hours !== undefined ? `${tpLeadSummary.avg_hours}h total` : 'No closed vendor issue' },
                                { label: 'Open / Overdue', value: `${thirdParty?.open_count ?? 0}`, sub: `${thirdParty?.overdue_open_count ?? 0} currently overdue` },
                            ].map((stat) => (
                                <div key={stat.label} className="rounded-xl border border-sky-200/70 dark:border-sky-900/50 bg-sky-50/40 dark:bg-sky-950/20 p-3 text-center">
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">{stat.label}</p>
                                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{stat.value}</p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{stat.sub}</p>
                                </div>
                            ))}
                        </div>

                        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <ApexChartBox options={thirdPartyChartOptions} height={270} />
                            </div>
                            <div className="lg:col-span-5 overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                            <th className="py-2 pr-2">Week</th>
                                            <th className="py-2 px-1.5 text-center">Pass</th>
                                            <th className="py-2 px-1.5 text-center">Overdue</th>
                                            <th className="py-2 px-1.5 text-center">On Track</th>
                                            <th className="py-2 px-1.5 text-center">Pass Rate</th>
                                            <th className="py-2 pl-2 text-right">Lead Time</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {(thirdParty?.weeks || []).map((w) => {
                                            const rateBadge =
                                                w.pass_rate_pct === null
                                                    ? 'bg-stone-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                                    : w.pass_rate_pct >= 80
                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                                        : w.pass_rate_pct >= 50
                                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300';
                                            return (
                                                <tr key={w.key} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                                    <td className="py-2.5 pr-2 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">{w.label}</td>
                                                    <td className="py-2.5 px-1.5 text-center font-bold text-emerald-700 dark:text-emerald-400">{w.passed}</td>
                                                    <td className="py-2.5 px-1.5 text-center font-bold text-rose-600 dark:text-rose-400">{w.failed}</td>
                                                    <td className="py-2.5 px-1.5 text-center text-slate-500 dark:text-slate-400">{w.on_track}</td>
                                                    <td className="py-2.5 px-1.5 text-center">
                                                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold', rateBadge)}>
                                                            {w.pass_rate_pct !== null ? `${w.pass_rate_pct}%` : '—'}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap">
                                                        {w.avg_lead_formatted}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {showThirdPartyIssues && (thirdParty?.issues || []).length > 0 ? (
                            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/30 p-4 overflow-x-auto">
                                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                    Third-Party Resolver Issue Details
                                </h3>
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500">
                                            <th className="py-1.5 pr-2">ID</th>
                                            <th className="py-1.5 pr-3">Issue Title</th>
                                            <th className="py-1.5 px-2">Module</th>
                                            <th className="py-1.5 px-2 text-center">SLA</th>
                                            <th className="py-1.5 px-2">Due Date</th>
                                            <th className="py-1.5 px-2">Closed Date</th>
                                            <th className="py-1.5 px-2 text-right">Lead Time</th>
                                            <th className="py-1.5 pl-2">Root Cause</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                        {thirdParty.issues.map((item) => {
                                            const slaBadge =
                                                item.sla_status === 'PASSED'
                                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                                    : item.sla_status === 'OVERDUE'
                                                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                                                        : item.sla_status === 'ON_TRACK'
                                                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                                                            : 'bg-stone-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
                                            return (
                                                <tr key={item.id}>
                                                    <td className="py-2 pr-2 font-bold text-slate-500">#{item.id}</td>
                                                    <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-100 max-w-xs truncate" title={item.title}>{item.title}</td>
                                                    <td className="py-2 px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">{item.module}</td>
                                                    <td className="py-2 px-2 text-center">
                                                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold', slaBadge)}>
                                                            {item.sla_status}
                                                        </span>
                                                    </td>
                                                    <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{item.due_date || '—'}</td>
                                                    <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{item.closed_date || '—'}</td>
                                                    <td className="py-2 px-2 text-right font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap">{item.lead_time_formatted}</td>
                                                    <td className="py-2 pl-2 text-slate-600 dark:text-slate-300">{(item.root_causes || []).length > 0 ? item.root_causes.join(', ') : '—'}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ) : null}
                    </div>
                ) : (
                    <EmptyState
                        icon={ExternalLink}
                        title="No third-party issues in this range"
                        description="All ERP issues in the selected period were handled internally."
                    />
                )}
            </SectionCard>

            {/* SECTION 3: ERP Module Frequency, Finished Breakdown & Root Causes */}
            <SectionCard
                number="3"
                reportId="it.erp.module_breakdown"
                module="erp_issues"
                filterContext={erpFilterContext}
                title="ERP Module Requests, Finished Issues & Root Causes"
                subtitle="Shows which module is most frequently requested, with New Created, Finished (this period & past period created), and Root Causes of closed issues."
            >
                {modules.length > 0 ? (
                    <div className="space-y-5">
                        {topModule ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-white shadow-sm">
                                        <AlertTriangle className="h-4 w-4" />
                                    </div>
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                            Most Frequently Requested Module
                                        </p>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white">{topModule.name}</p>
                                    </div>
                                </div>
                                <div className="text-right text-xs">
                                    <p className="font-bold text-slate-900 dark:text-white">{topModule.new_created} new created</p>
                                    <p className="text-amber-800 dark:text-amber-300">{topModule.share_pct}% of period requests</p>
                                </div>
                            </div>
                        ) : null}

                        <ApexChartBox options={moduleChartOptions} height={270} />

                        <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                            <table className="w-full text-left text-xs">
                                <thead>
                                    <tr className="bg-stone-50 dark:bg-slate-800/70 border-b border-stone-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                        <th className="py-2.5 px-3">Module</th>
                                        <th className="py-2.5 px-2 text-center">New Created</th>
                                        <th className="py-2.5 px-2 text-center">Share %</th>
                                        <th className="py-2.5 px-2 text-center">Finished (This Period)</th>
                                        <th className="py-2.5 px-2 text-center">Finished (Past Period)</th>
                                        <th className="py-2.5 px-2 text-center">Total Finished</th>
                                        <th className="py-2.5 px-3 min-w-[220px]">Root Causes (Closed Issues)</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {modules.map((mod) => (
                                        <tr key={mod.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/30">
                                            <td className="py-2.5 px-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-slate-800 dark:text-slate-100">{mod.name}</span>
                                                    {mod.is_erp ? (
                                                        <span className="rounded bg-blue-50 dark:bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                                                            ERP
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </td>
                                            <td className="py-2.5 px-2 text-center font-bold text-blue-700 dark:text-blue-400">{mod.new_created}</td>
                                            <td className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300">{mod.share_pct}%</td>
                                            <td className="py-2.5 px-2 text-center font-semibold text-emerald-700 dark:text-emerald-400">{mod.finished_this_period}</td>
                                            <td className="py-2.5 px-2 text-center font-semibold text-teal-700 dark:text-teal-400">{mod.finished_past_period}</td>
                                            <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-white">{mod.total_finished}</td>
                                            <td className="py-2.5 px-3">
                                                <RootCauseChips rootCauses={mod.root_causes} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <EmptyState icon={Layers} title="No ERP module issues found" description="No issues were created or closed during this date range." />
                )}
            </SectionCard>

            {/* SECTION 4: End-User Website Adoption */}
            <SectionCard
                number="4"
                reportId="it.erp.end_user_adoption"
                module="erp_issues"
                filterContext={erpFilterContext}
                title="End-User Website Adoption"
                subtitle="Tracks how many ERP issues are submitted directly by end-users compared to IT-logged tickets."
                badge={
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                        <TrendingUp className="h-3 w-3" />
                        {engagement?.adoption_rate_pct ?? 0}% Direct End-User
                    </span>
                }
            >
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-7">
                        {(summary?.new_created ?? 0) > 0 ? (
                            <ApexChartBox options={engagementChartOptions} height={280} />
                        ) : (
                            <EmptyState icon={TrendingUp} title="No new issues in this range" description="Select a wider date range to view adoption trend." />
                        )}
                    </div>
                    <div className="lg:col-span-5 space-y-4">
                        <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 p-4">
                            <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="text-slate-700 dark:text-slate-200">Website Adoption Split</span>
                                <span className="text-teal-700 dark:text-teal-300">{engagement?.adoption_rate_pct ?? 0}% End-User</span>
                            </div>
                            <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-700">
                                <div className="bg-teal-600 transition-all" style={{ width: `${Math.min(100, engagement?.adoption_rate_pct ?? 0)}%` }} />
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
                                    <p className="text-lg font-bold text-slate-900 dark:text-white">{engagement?.active_departments_count ?? 0}</p>
                                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Departments</p>
                                </div>
                                <div>
                                    <p className="text-lg font-bold text-slate-900 dark:text-white">{engagement?.active_branches_count ?? 0}</p>
                                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Branches</p>
                                </div>
                            </div>
                        </div>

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
                                                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{req.department} · {req.branch}</p>
                                            </div>
                                            <span className="shrink-0 rounded-full bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 text-xs font-bold text-teal-700 dark:text-teal-300">
                                                {req.ticket_count}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="rounded-xl border border-dashed border-stone-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                                    No non-IT end-user ERP issues recorded yet in this period.
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </SectionCard>

            {/* SECTION 5: Department × Branch Issue Matrix (by Location) */}
            <SectionCard
                number="5"
                reportId="it.erp.dept_branch_matrix"
                module="erp_issues"
                filterContext={erpFilterContext}
                title="Department × Branch ERP Issue Matrix (by Location)"
                subtitle="See which department and branch report the most ERP issues and their #1 requested module."
                rightSlot={
                    <div className="flex flex-wrap items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        <button
                            type="button"
                            onClick={() => onApplyFilters({ location_id: null })}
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
                                    onClick={() => onApplyFilters({ location_id: loc.id })}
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
                                    <th className="sticky left-0 z-10 bg-stone-50 dark:bg-slate-800 px-3 py-2.5 border-r border-stone-200 dark:border-slate-700 whitespace-nowrap">Location</th>
                                    <th className="px-3 py-2.5 border-r border-stone-200 dark:border-slate-700 whitespace-nowrap">Department</th>
                                    {(matrix?.branches || []).map((br) => (
                                        <th key={br.id} className="px-3 py-2.5 text-center whitespace-nowrap">{br.name}</th>
                                    ))}
                                    <th className="px-3 py-2.5 text-center border-l border-stone-200 dark:border-slate-700 bg-stone-100/70 dark:bg-slate-800 whitespace-nowrap">Total</th>
                                    <th className="px-3 py-2.5 whitespace-nowrap">Top Module</th>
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
                                                    <span className={cn('inline-flex h-7 min-w-[2rem] items-center justify-center rounded-lg px-2 text-xs transition', getHeatCellClass(count, matrix.max_cell_value))}>
                                                        {count > 0 ? count : '—'}
                                                    </span>
                                                </td>
                                            );
                                        })}
                                        <td className="px-3 py-2.5 text-center border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 font-bold text-slate-900 dark:text-white">
                                            {row.total}
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                            {row.top_module ? (
                                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 dark:bg-blue-500/15 border border-blue-200/70 dark:border-blue-500/30 px-2 py-0.5 text-[11px] font-medium text-blue-900 dark:text-blue-200">
                                                    {row.top_module}
                                                    <span className="font-bold">({row.top_module_count})</span>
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
                                    <td className="px-3 py-2.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">Grand Total</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                ) : (
                    <EmptyState icon={Building2} title="No department/branch records" description="No ERP issues match the selected location and date range." />
                )}
            </SectionCard>

            {/* SECTION 6: AI-Generated Category & Management Decision Request Report */}
            <div ref={aiSectionRef} className="scroll-mt-32">
                <SectionCard
                    number="6"
                    reportId="it.erp.ai_decision_report"
                    module="erp_issues"
                    filterContext={{ ...erpFilterContext, language: aiLanguage }}
                    title="AI-Generated Category & Management Decision Request Report"
                    subtitle="AI traces only issue titles & descriptions (ignoring priority & old modules), creates new AI categories, and attaches exact DB New Created, Finished (This/Past Period), and Root Cause counts."
                    badge={
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 dark:bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-500/30">
                            <Sparkles className="h-3 w-3" />
                            Pure User-Text + Exact DB Stats
                        </span>
                    }
                    rightSlot={
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={aiLanguage}
                                onChange={(e) => setAiLanguage(e.target.value)}
                                disabled={aiLoading}
                                aria-label="ERP AI Report Language"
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
                                {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : aiReport ? <RefreshCw className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                                {aiLoading ? 'Analyzing ERP Issues...' : aiReport ? 'Regenerate' : 'Generate AI Report'}
                            </button>
                        </div>
                    }
                >
                    {isAiReportStale ? (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                            <span>Filters changed since this AI report was generated ({aiReport.meta?.start_date} to {aiReport.meta?.end_date}).</span>
                            <button type="button" onClick={() => handleGenerateAiReport()} disabled={aiLoading} className="font-bold underline hover:no-underline">
                                Regenerate for current filters
                            </button>
                        </div>
                    ) : null}

                    {aiError ? (
                        <div className="rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
                            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                            <div>
                                <p className="font-semibold">Unable to generate ERP AI report</p>
                                <p className="mt-0.5">{aiError}</p>
                            </div>
                        </div>
                    ) : null}

                    {aiLoading ? (
                        <div className="space-y-4 animate-pulse py-2">
                            <div className="h-24 rounded-xl bg-violet-50 dark:bg-violet-950/20" />
                            <div className="h-40 rounded-xl bg-stone-100 dark:bg-slate-800" />
                            <p className="text-center text-xs font-medium text-violet-700 dark:text-violet-300">
                                Categorizing ERP issue descriptions and reconciling New Created, Finished &amp; Root Cause counts...
                            </p>
                        </div>
                    ) : null}

                    {!aiLoading && !aiReport && !aiError ? (
                        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-violet-300/80 dark:border-violet-800/70 bg-gradient-to-br from-violet-50/50 via-white to-teal-50/40 dark:from-violet-950/20 dark:via-slate-900 dark:to-teal-950/10 px-6 py-10 text-center">
                            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-teal-600 text-white shadow-md">
                                <Sparkles className="h-6 w-6" />
                            </div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                Generate AI-Categorized ERP Issue Decision Report
                            </h3>
                            <ul className="mt-2.5 max-w-md space-y-1 text-left text-xs text-slate-600 dark:text-slate-400">
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                    <span>Traces only issue titles &amp; descriptions — ignores user priority &amp; old category</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                    <span>Shows exact <strong>New Created</strong>, <strong>Finished (This/Past Period)</strong>, &amp; <strong>Root Causes</strong> per AI category</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600 mt-0.5" />
                                    <span>List-only suggestive fixes &amp; management decision approval requests</span>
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
                        <EmptyState icon={Sparkles} title="No ERP issues to analyze" description={aiReport.message} />
                    ) : null}

                    {!aiLoading && aiReport && !aiReport.empty ? (
                        <div className="space-y-6">
                            {/* Header + Key Findings List */}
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
                                    <span className="rounded-full bg-white/90 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                        {aiReport.meta?.analyzed_issue_count} / {aiReport.meta?.total_matching_issues} issues analyzed
                                    </span>
                                </div>

                                {(aiReport.key_findings || []).length > 0 ? (
                                    <ul className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
                                        {aiReport.key_findings.map((finding, idx) => (
                                            <li key={idx} className="flex items-start gap-2 rounded-xl border border-stone-200/70 dark:border-slate-700/70 bg-white/85 dark:bg-slate-800/60 px-3 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100">
                                                <CheckCircle2 className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400 mt-0.5" />
                                                <span>{finding}</span>
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}

                                <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    <li>• Basis: Issue titles &amp; descriptions only (priority &amp; old category ignored)</li>
                                    <li>• Model: <strong>{aiReport.meta?.model}</strong> ({aiReport.meta?.provider})</li>
                                    <li>• Generated: {aiReport.meta?.generated_at}</li>
                                </ul>
                            </div>

                            {/* AI-Generated Category Matrix Table */}
                            {(aiReport.ai_categories || []).length > 0 ? (
                                <div className="space-y-4">
                                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                        AI-Generated Category Breakdown (New Created, Finished &amp; Root Causes)
                                    </h3>

                                    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                                        <ApexChartBox options={aiCategoryChartOptions} height={260} />
                                    </div>

                                    <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="bg-violet-50/70 dark:bg-slate-800/80 border-b border-stone-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                                    <th className="py-2.5 px-3">AI-Generated Category</th>
                                                    <th className="py-2.5 px-2 text-center">New Created</th>
                                                    <th className="py-2.5 px-2 text-center">Finished (This Period)</th>
                                                    <th className="py-2.5 px-2 text-center">Finished (Past Period)</th>
                                                    <th className="py-2.5 px-2 text-center">Total Finished</th>
                                                    <th className="py-2.5 px-3 min-w-[220px]">Root Causes (Closed Issues)</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                {aiReport.ai_categories.map((cat, idx) => (
                                                    <tr key={`${cat.category_name}-${idx}`} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/30">
                                                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100">
                                                            {cat.category_name}
                                                        </td>
                                                        <td className="py-2.5 px-2 text-center font-bold text-blue-700 dark:text-blue-400">{cat.new_created}</td>
                                                        <td className="py-2.5 px-2 text-center font-semibold text-emerald-700 dark:text-emerald-400">{cat.finished_this_period}</td>
                                                        <td className="py-2.5 px-2 text-center font-semibold text-teal-700 dark:text-teal-400">{cat.finished_past_period}</td>
                                                        <td className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-white">{cat.total_finished}</td>
                                                        <td className="py-2.5 px-3">
                                                            <RootCauseChips rootCauses={cat.root_causes} />
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Detail Cards (List-Only) */}
                                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                        {aiReport.ai_categories.map((cat, idx) => (
                                            <div key={`${cat.category_name}-card-${idx}`} className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col">
                                                <div className="flex items-start justify-between gap-2 border-b border-stone-100 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 px-4 py-3">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold text-white" style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}>
                                                            #{idx + 1}
                                                        </span>
                                                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{cat.category_name}</h4>
                                                        <span className="rounded-full bg-violet-100 dark:bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                                                            AI Category
                                                        </span>
                                                    </div>
                                                    <span className="shrink-0 text-xs font-bold text-slate-700 dark:text-slate-200">{cat.ticket_count} issues</span>
                                                </div>

                                                <div className="p-4 flex flex-col gap-3 flex-1">
                                                    {(cat.frequent_errors || []).length > 0 ? (
                                                        <div>
                                                            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">Frequent Errors Found</p>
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

                                                    {(cat.how_to_fix || []).length > 0 ? (
                                                        <div className="rounded-lg border border-teal-200/70 dark:border-teal-800/50 bg-teal-50/60 dark:bg-teal-950/25 p-3">
                                                            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-teal-800 dark:text-teal-300">How to Fix (Suggestions)</p>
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

                                                    {(cat.user_evidence || []).length > 0 ? (
                                                        <div className="rounded-lg border border-stone-200/80 dark:border-slate-700/80 bg-stone-50/60 dark:bg-slate-950/40 p-2.5">
                                                            <p className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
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
                                                        <div className="mt-auto flex flex-wrap gap-1 pt-1">
                                                            {cat.affected_departments.map((dept) => (
                                                                <span key={dept} className="rounded-md bg-stone-100 dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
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

                            {/* Decision Requests */}
                            {(aiReport.decision_requests || []).length > 0 ? (
                                <div className="space-y-3">
                                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                        Management Decision Requests (For Approval)
                                    </h3>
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
                                                    <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                                                        <span className="inline-flex rounded-md bg-slate-900 dark:bg-violet-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                                            Decision #{idx + 1}
                                                        </span>
                                                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{dr.decision_title}</h4>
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
                                                                onClick={() => setDecisionStatuses((prev) => ({ ...prev, [idx]: opt.id }))}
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
                                                <ul className="mt-3 space-y-1 text-xs text-slate-700 dark:text-slate-200">
                                                    {dr.reason ? (
                                                        <li className="flex items-start gap-2">
                                                            <span className="shrink-0 font-bold text-violet-600 dark:text-violet-400">• Why:</span>
                                                            <span>{dr.reason}</span>
                                                        </li>
                                                    ) : null}
                                                    {(dr.suggested_fix_steps || []).map((step, sIdx) => (
                                                        <li key={sIdx} className="flex items-start gap-2 pl-2">
                                                            <span className="shrink-0 font-bold text-teal-600 dark:text-teal-400">→</span>
                                                            <span>{step}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                                <div className="mt-3 flex flex-wrap gap-2 border-t border-stone-100 dark:border-slate-800 pt-2.5 text-[11px]">
                                                    {dr.recommended_owner ? (
                                                        <span className="rounded-md bg-stone-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
                                                            <strong>Suggested Owner:</strong> {dr.recommended_owner}
                                                        </span>
                                                    ) : null}
                                                    {dr.expected_outcome ? (
                                                        <span className="rounded-md bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 font-medium text-teal-800 dark:text-teal-300">
                                                            <strong>Expected Outcome:</strong> {dr.expected_outcome}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                </SectionCard>
            </div>
        </div>
    );
}
