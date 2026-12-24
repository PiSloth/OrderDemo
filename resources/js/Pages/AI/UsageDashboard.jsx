import React, { useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
    ArrowLeft,
    BarChart3,
    Building2,
    Coins,
    Cpu,
    Database,
    RefreshCw,
    Save,
    SlidersHorizontal,
    Sparkles,
    TrendingUp,
    Users,
} from 'lucide-react';
import AppLayout from '../../Layouts/AppLayout';

function formatNumber(n) {
    return Number(n || 0).toLocaleString();
}

function formatCompact(n) {
    const num = Number(n || 0);
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
    return num.toLocaleString();
}

function formatCost(amount, currency = 'USD') {
    if (amount === null || amount === undefined) return 'N/A';
    const num = Number(amount);
    if (Number.isNaN(num)) return 'N/A';
    const prefix = currency === 'USD' ? '$' : `${currency} `;
    if (num > 0 && num < 0.0001) return `< ${prefix}0.0001`;
    return `${prefix}${num.toFixed(4)}`;
}

export default function UsageDashboard({
    dashboard: initialDashboard,
    settings: initialSettings,
    models = [],
    provider = 'gemini',
    datasets = [],
    analyses = [],
    recentAnalysisLogs = [],
}) {
    const [dashboard, setDashboard] = useState(initialDashboard);
    const [months, setMonths] = useState(initialDashboard?.months ?? 6);
    const [loadingDash, setLoadingDash] = useState(false);

    const [settings, setSettings] = useState(initialSettings || {});
    const [savingSettings, setSavingSettings] = useState(false);
    const [activeTab, setActiveTab] = useState('analytics');

    const totals = dashboard?.totals ?? {};
    const trend = dashboard?.monthly_trend ?? [];
    const byEmployee = dashboard?.by_employee ?? [];
    const byDepartment = dashboard?.by_department ?? [];
    const byModel = dashboard?.by_model ?? [];

    const maxMonthlyTokens = useMemo(() => {
        return Math.max(1, ...trend.map((t) => Number(t.total_tokens || 0)));
    }, [trend]);

    const handlePeriodChange = async (nextMonths) => {
        setMonths(nextMonths);
        setLoadingDash(true);
        try {
            const res = await axios.get('/api/v1/ai/admin/dashboard', {
                params: { months: nextMonths },
            });
            if (res.data?.data) {
                setDashboard(res.data.data);
            }
        } catch {
            toast.error('Failed to refresh AI usage analytics.');
        } finally {
            setLoadingDash(false);
        }
    };

    const handleSettingChange = (key, value) => {
        setSettings((prev) => ({ ...prev, [key]: value }));
    };

    const handleToggleRegistryItem = async (field, id) => {
        const current = Array.isArray(settings[field]) ? settings[field] : [];
        const next = current.includes(id)
            ? current.filter((item) => item !== id)
            : [...current, id];

        setSettings((prev) => ({ ...prev, [field]: next }));
        setSavingSettings(true);
        try {
            const res = await axios.put('/api/v1/ai/admin/settings', { [field]: next });
            if (res.data?.data?.settings) {
                setSettings(res.data.data.settings);
            }
            toast.success('Allowed AI registry updated.');
        } catch {
            toast.error('Failed to update registry settings.');
        } finally {
            setSavingSettings(false);
        }
    };

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        setSavingSettings(true);
        try {
            const res = await axios.put('/api/v1/ai/admin/settings', {
                max_input_tokens: Number(settings.max_input_tokens),
                max_output_tokens: Number(settings.max_output_tokens),
                recent_message_window: Number(settings.recent_message_window),
                summary_trigger_messages: Number(settings.summary_trigger_messages),
                concise_response_enabled: Boolean(settings.concise_response_enabled),
                concise_response_instruction: String(settings.concise_response_instruction || ''),
                prompt_caching_enabled: Boolean(settings.prompt_caching_enabled),
                auto_model_routing_enabled: Boolean(settings.auto_model_routing_enabled),
                simple_task_model: settings.simple_task_model,
                complex_task_model: settings.complex_task_model,
                daily_token_limit_per_user: Number(settings.daily_token_limit_per_user || 0),
                monthly_token_limit_per_user: Number(settings.monthly_token_limit_per_user || 0),
            });
            if (res.data?.data?.settings) {
                setSettings(res.data.data.settings);
            }
            toast.success('AI optimization settings saved.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save settings.');
        } finally {
            setSavingSettings(false);
        }
    };

    return (
        <AppLayout
            title="AI Usage & Token Optimization"
            header={
                <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                        <BarChart3 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                        <h1 className="truncate text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                            AI Usage & Token Optimization
                        </h1>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            Active provider: <span className="font-medium uppercase">{provider}</span>
                        </p>
                    </div>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <select
                        value={months}
                        onChange={(e) => handlePeriodChange(Number(e.target.value))}
                        disabled={loadingDash}
                        className="rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                        <option value={3}>Last 3 Months</option>
                        <option value={6}>Last 6 Months</option>
                        <option value={12}>Last 12 Months</option>
                    </select>
                    <button
                        type="button"
                        onClick={() => handlePeriodChange(months)}
                        disabled={loadingDash}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingDash ? 'animate-spin' : ''}`} />
                        <span className="hidden sm:inline">Refresh</span>
                    </button>
                    <Link
                        href="/ai/learning-center"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                        <span>AI Learning Center</span>
                    </Link>
                    <Link
                        href="/ai"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-500"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>AI Chat</span>
                    </Link>
                </div>
            }
        >
            <Toaster position="top-right" />

            {/* View Tabs (equal-width fixed grid so tabs never shift position) */}
            <div className="mb-5 grid w-full grid-cols-1 sm:grid-cols-3 gap-2 border-b border-stone-200/80 dark:border-slate-800 pb-3">
                <button
                    type="button"
                    onClick={() => setActiveTab('analytics')}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        activeTab === 'analytics'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-stone-200 dark:border-slate-800 hover:bg-stone-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Usage Analytics</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        activeTab === 'settings'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-stone-200 dark:border-slate-800 hover:bg-stone-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Optimization &amp; Limits</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('registry')}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        activeTab === 'registry'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-stone-200 dark:border-slate-800 hover:bg-stone-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <Database className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Allowed Database Registry</span>
                </button>
            </div>

            {activeTab === 'analytics' ? (
                <div className="space-y-6">
                    {/* KPI Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>Total Input Tokens</span>
                                <Cpu className="h-4 w-4 text-blue-500" />
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                                {formatCompact(totals.input_tokens)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400">
                                {formatNumber(totals.input_tokens)} exact
                            </div>
                        </div>

                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>Total Output Tokens</span>
                                <Sparkles className="h-4 w-4 text-indigo-500" />
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                                {formatCompact(totals.output_tokens)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400">
                                {formatNumber(totals.output_tokens)} exact
                            </div>
                        </div>

                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>Cached Tokens</span>
                                <Database className="h-4 w-4 text-emerald-500" />
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                                {formatCompact(totals.cached_tokens)}
                            </div>
                            <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                                {totals.cache_hit_rate ?? 0}% of input cached
                            </div>
                        </div>

                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>Total Estimated Cost</span>
                                <Coins className="h-4 w-4 text-amber-500" />
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                                {formatCost(totals.estimated_cost, totals.currency)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400">
                                {formatNumber(totals.succeeded_requests)} reqs · {formatNumber(totals.failed_requests)} failed
                            </div>
                        </div>

                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>Avg Cost / Conversation</span>
                                <TrendingUp className="h-4 w-4 text-teal-500" />
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                                {formatCost(totals.avg_cost_per_conversation, totals.currency)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400">
                                Across {formatNumber(totals.conversations_count)} conversations
                            </div>
                        </div>
                    </div>

                    {/* Monthly Consumption Trend */}
                    <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Monthly Consumption Trend
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Input vs output tokens across the last {months} months
                                </p>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-500">
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Input
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-400" /> Output
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 items-end h-48 pt-4">
                            {trend.map((item) => {
                                const inPct = Math.round((item.input_tokens / maxMonthlyTokens) * 100);
                                const outPct = Math.round((item.output_tokens / maxMonthlyTokens) * 100);
                                return (
                                    <div key={item.month} className="flex flex-col items-center h-full justify-end">
                                        <div className="text-[10px] text-slate-500 mb-1">
                                            {formatCompact(item.total_tokens)}
                                        </div>
                                        <div className="w-full max-w-[44px] flex flex-col justify-end h-32 rounded-t-lg bg-stone-100 dark:bg-slate-800 overflow-hidden">
                                            <div
                                                style={{ height: `${outPct}%` }}
                                                className="w-full bg-indigo-400 transition-all"
                                                title={`Output: ${formatNumber(item.output_tokens)}`}
                                            />
                                            <div
                                                style={{ height: `${inPct}%` }}
                                                className="w-full bg-blue-600 transition-all"
                                                title={`Input: ${formatNumber(item.input_tokens)}`}
                                            />
                                        </div>
                                        <div className="mt-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                            {item.label}
                                        </div>
                                        <div className="text-[10px] text-slate-400">
                                            {formatCost(item.estimated_cost)}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Department & Model Breakdown */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {/* By Department */}
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                            <div className="flex items-center gap-2 mb-3">
                                <Building2 className="h-4 w-4 text-blue-600" />
                                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Usage by Department
                                </h2>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                    <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                                        <tr>
                                            <th className="py-2 pr-3">Department</th>
                                            <th className="py-2 px-2 text-right">Users</th>
                                            <th className="py-2 px-2 text-right">Tokens</th>
                                            <th className="py-2 pl-2 text-right">Est. Cost</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                        {byDepartment.length === 0 ? (
                                            <tr>
                                                <td colSpan={4} className="py-6 text-center text-slate-400">
                                                    No usage recorded yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            byDepartment.map((dept) => (
                                                <tr key={dept.department_name}>
                                                    <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                                        {dept.department_name}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">
                                                        {dept.active_users}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300">
                                                        {formatCompact(dept.total_tokens)}
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right font-medium text-slate-800 dark:text-slate-200">
                                                        {formatCost(dept.estimated_cost)}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* By Model */}
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                            <div className="flex items-center gap-2 mb-3">
                                <Cpu className="h-4 w-4 text-indigo-600" />
                                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Usage by Model
                                </h2>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                    <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                                        <tr>
                                            <th className="py-2 pr-3">Model</th>
                                            <th className="py-2 px-2 text-right">Reqs</th>
                                            <th className="py-2 px-2 text-right">In / Out / Cached</th>
                                            <th className="py-2 pl-2 text-right">Est. Cost</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                        {byModel.length === 0 ? (
                                            <tr>
                                                <td colSpan={4} className="py-6 text-center text-slate-400">
                                                    No usage recorded yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            byModel.map((m) => (
                                                <tr key={`${m.provider}-${m.model}`}>
                                                    <td className="py-2.5 pr-3">
                                                        <div className="font-medium text-slate-800 dark:text-slate-200">
                                                            {m.model}
                                                        </div>
                                                        <div className="text-[10px] uppercase text-slate-400">
                                                            {m.provider}
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">
                                                        {formatNumber(m.requests)}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300">
                                                        {formatCompact(m.input_tokens)} / {formatCompact(m.output_tokens)} /{' '}
                                                        <span className="text-emerald-600 dark:text-emerald-400">
                                                            {formatCompact(m.cached_tokens)}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 pl-2 text-right font-medium text-slate-800 dark:text-slate-200">
                                                        {formatCost(m.estimated_cost)}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    {/* Usage by Employee */}
                    <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="flex items-center gap-2 mb-3">
                            <Users className="h-4 w-4 text-teal-600" />
                            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                Usage by Employee
                            </h2>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                                <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                                    <tr>
                                        <th className="py-2 pr-3">Employee</th>
                                        <th className="py-2 px-2">Department</th>
                                        <th className="py-2 px-2 text-right">Convs</th>
                                        <th className="py-2 px-2 text-right">Requests</th>
                                        <th className="py-2 px-2 text-right">Input</th>
                                        <th className="py-2 px-2 text-right">Output</th>
                                        <th className="py-2 px-2 text-right">Cached</th>
                                        <th className="py-2 pl-2 text-right">Est. Cost</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                    {byEmployee.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} className="py-6 text-center text-slate-400">
                                                No employee usage recorded yet.
                                            </td>
                                        </tr>
                                    ) : (
                                        byEmployee.map((emp) => (
                                            <tr key={emp.user_id}>
                                                <td className="py-2.5 pr-3">
                                                    <div className="font-medium text-slate-800 dark:text-slate-200">
                                                        {emp.employee_name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400">
                                                        {emp.employee_email}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400">
                                                    {emp.department_name}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">
                                                    {formatNumber(emp.conversations)}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">
                                                    {formatNumber(emp.requests)}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300">
                                                    {formatNumber(emp.input_tokens)}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300">
                                                    {formatNumber(emp.output_tokens)}
                                                </td>
                                                <td className="py-2.5 px-2 text-right text-emerald-600 dark:text-emerald-400">
                                                    {formatNumber(emp.cached_tokens)}
                                                </td>
                                                <td className="py-2.5 pl-2 text-right font-medium text-slate-800 dark:text-slate-200">
                                                    {formatCost(emp.estimated_cost)}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            ) : activeTab === 'registry' ? (
                <div className="space-y-6">
                    <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="mb-4">
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                Allowed AI Database Datasets & Analyses
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Control exactly which pre-registered business datasets and analysis capabilities the AI can invoke. AI never runs raw SQL.
                            </p>
                        </div>

                        <div className="space-y-4">
                            {datasets.map((dataset) => {
                                const dsEnabled = (settings.enabled_datasets || []).includes(dataset.id);
                                const dsAnalyses = analyses.filter((a) => a.dataset_id === dataset.id);

                                return (
                                    <div
                                        key={dataset.id}
                                        className="rounded-xl border border-stone-200/80 dark:border-slate-800 p-4"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                                        {dataset.name}
                                                    </h3>
                                                    <code className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                                                        {dataset.id}
                                                    </code>
                                                </div>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                    {dataset.description}
                                                </p>
                                                <div className="mt-1.5 text-[11px] text-slate-400">
                                                    Tables: {(dataset.source_tables || []).join(', ')}
                                                </div>
                                            </div>

                                            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
                                                <input
                                                    type="checkbox"
                                                    checked={dsEnabled}
                                                    disabled={savingSettings}
                                                    onChange={() => handleToggleRegistryItem('enabled_datasets', dataset.id)}
                                                    className="rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                                                />
                                                <span>{dsEnabled ? 'Enabled' : 'Disabled'}</span>
                                            </label>
                                        </div>

                                        {dsAnalyses.length > 0 && (
                                            <div className="mt-3 pt-3 border-t border-stone-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                {dsAnalyses.map((analysis) => {
                                                    const anEnabled = (settings.enabled_analyses || []).includes(analysis.id);
                                                    return (
                                                        <label
                                                            key={analysis.id}
                                                            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                                                                dsEnabled && anEnabled
                                                                    ? 'border-blue-200/80 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-500/10'
                                                                    : 'border-stone-200/70 bg-stone-50/50 dark:border-slate-800 dark:bg-slate-950/40 opacity-70'
                                                            }`}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={anEnabled}
                                                                disabled={!dsEnabled || savingSettings}
                                                                onChange={() => handleToggleRegistryItem('enabled_analyses', analysis.id)}
                                                                className="mt-0.5 rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                                                            />
                                                            <div className="min-w-0">
                                                                <div className="font-medium text-slate-800 dark:text-slate-100">
                                                                    {analysis.name}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                    {analysis.description}
                                                                </div>
                                                            </div>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Recent Analysis Audit Logs */}
                    <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
                            Recent AI Analysis Execution Audit Log
                        </h3>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                                <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] uppercase text-slate-400">
                                    <tr>
                                        <th className="py-2 pr-3">User</th>
                                        <th className="py-2 px-2">Dataset / Analysis</th>
                                        <th className="py-2 px-2 text-right">Rows</th>
                                        <th className="py-2 px-2 text-right">Duration</th>
                                        <th className="py-2 pl-2 text-right">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                    {recentAnalysisLogs.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="py-6 text-center text-slate-400">
                                                No AI database analyses executed yet.
                                            </td>
                                        </tr>
                                    ) : (
                                        recentAnalysisLogs.map((log) => (
                                            <tr key={log.id}>
                                                <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                                    {log.user_name}
                                                </td>
                                                <td className="py-2 px-2 text-slate-600 dark:text-slate-300">
                                                    <code>{log.dataset_id}</code> / <code>{log.analysis_id}</code>
                                                </td>
                                                <td className="py-2 px-2 text-right">{log.row_count}</td>
                                                <td className="py-2 px-2 text-right text-slate-400">{log.duration_ms}ms</td>
                                                <td className="py-2 pl-2 text-right uppercase text-[10px] font-semibold">
                                                    <span className={log.status === 'succeeded' ? 'text-emerald-600' : 'text-rose-500'}>
                                                        {log.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            ) : (
                /* Admin Optimization & Limits Configuration Form */
                <form
                    onSubmit={handleSaveSettings}
                    className="max-w-3xl rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
                >
                    <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                            Token Optimization & Model Routing Settings
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Changes take effect immediately across all AI conversations.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Max Input Tokens (per turn)
                            </span>
                            <input
                                type="number"
                                min={500}
                                max={128000}
                                value={settings.max_input_tokens ?? 6000}
                                onChange={(e) => handleSettingChange('max_input_tokens', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Max Output Tokens (per reply)
                            </span>
                            <input
                                type="number"
                                min={128}
                                max={16384}
                                value={settings.max_output_tokens ?? 1500}
                                onChange={(e) => handleSettingChange('max_output_tokens', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Recent Message Window
                            </span>
                            <input
                                type="number"
                                min={2}
                                max={40}
                                value={settings.recent_message_window ?? 8}
                                onChange={(e) => handleSettingChange('recent_message_window', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Rolling Summary Trigger (messages)
                            </span>
                            <input
                                type="number"
                                min={4}
                                max={60}
                                value={settings.summary_trigger_messages ?? 10}
                                onChange={(e) => handleSettingChange('summary_trigger_messages', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Simple Task Model
                            </span>
                            <select
                                value={settings.simple_task_model ?? ''}
                                onChange={(e) => handleSettingChange('simple_task_model', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            >
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Complex Task Model
                            </span>
                            <select
                                value={settings.complex_task_model ?? ''}
                                onChange={(e) => handleSettingChange('complex_task_model', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            >
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Daily Token Limit / User (0 = unlimited)
                            </span>
                            <input
                                type="number"
                                min={0}
                                value={settings.daily_token_limit_per_user ?? 0}
                                onChange={(e) => handleSettingChange('daily_token_limit_per_user', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>

                        <label className="block text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                                Monthly Token Limit / User (0 = unlimited)
                            </span>
                            <input
                                type="number"
                                min={0}
                                value={settings.monthly_token_limit_per_user ?? 0}
                                onChange={(e) => handleSettingChange('monthly_token_limit_per_user', e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                        </label>
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={Boolean(settings.auto_model_routing_enabled)}
                                onChange={(e) => handleSettingChange('auto_model_routing_enabled', e.target.checked)}
                                className="rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span>Enable automatic model selection based on task complexity</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={Boolean(settings.prompt_caching_enabled)}
                                onChange={(e) => handleSettingChange('prompt_caching_enabled', e.target.checked)}
                                className="rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span>Enable provider prompt caching when supported</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={Boolean(settings.concise_response_enabled)}
                                onChange={(e) => handleSettingChange('concise_response_enabled', e.target.checked)}
                                className="rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span>Inject concise response instructions (reduces output token spend)</span>
                        </label>
                    </div>

                    <label className="block text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                            Concise Response Instruction
                        </span>
                        <textarea
                            rows={2}
                            value={settings.concise_response_instruction ?? ''}
                            onChange={(e) => handleSettingChange('concise_response_instruction', e.target.value)}
                            className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                    </label>

                    <div className="flex justify-end pt-2">
                        <button
                            type="submit"
                            disabled={savingSettings}
                            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                            <Save className="h-4 w-4" />
                            <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
                        </button>
                    </div>
                </form>
            )}
        </AppLayout>
    );
}
