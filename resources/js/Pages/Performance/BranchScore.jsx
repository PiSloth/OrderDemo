import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import AsideLayout from '../../Layouts/AsideLayout';
import {
    BarChart3,
    Calendar,
    Check,
    ChevronDown,
    Download,
    Edit3,
    Loader2,
    Minus,
    Plus,
    RefreshCw,
    RotateCcw,
    Settings,
    Trash2,
    TrendingDown,
    TrendingUp,
    Users,
    X,
} from 'lucide-react';

function formatNumber(val, decimals = 2) {
    const num = Number(val ?? 0);
    if (Number.isNaN(num)) return (0).toFixed(decimals);
    return num.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

function formatCompact(val) {
    const num = Number(val ?? 0);
    if (Number.isNaN(num)) return '0';
    return Number.isInteger(num) ? num.toLocaleString('en-US') : Number(num.toFixed(2)).toLocaleString('en-US');
}

function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function DeltaBadge({ deltaPct, dir }) {
    if (deltaPct === null || deltaPct === undefined) return null;

    if (dir > 0) {
        return (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100/80 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 shrink-0 whitespace-nowrap">
                <TrendingUp className="h-3.5 w-3.5" />
                {formatNumber(deltaPct, 1)}%
            </span>
        );
    }

    if (dir < 0) {
        return (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-100/80 px-2 py-0.5 text-xs font-medium text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 shrink-0 whitespace-nowrap">
                <TrendingDown className="h-3.5 w-3.5" />
                {formatNumber(deltaPct, 1)}%
            </span>
        );
    }

    return (
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/80 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-900/50 dark:text-slate-300 shrink-0 whitespace-nowrap">
            <Minus className="h-3.5 w-3.5" />
            0%
        </span>
    );
}

function Modal({ open, onClose, title, maxWidth = 'max-w-2xl', children }) {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                className={`relative w-full ${maxWidth} rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto`}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
                        aria-label="Close modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
            </div>
        </div>
    );
}

export default function BranchScore({
    initialDate,
    userBranchId,
    isAGM = false,
    branches = [],
    reportTypes: initialReportTypes = [],
    initialData,
}) {
    // Main filters & toggles
    const [reportDate, setReportDate] = useState(initialDate);
    const [startDateSummary, setStartDateSummary] = useState('');
    const [endDateSummary, setEndDateSummary] = useState('');
    const [showBranchCards, setShowBranchCards] = useState(true);
    const [showSummaryTables, setShowSummaryTables] = useState(true);

    // Dashboard data
    const [data, setData] = useState(initialData);
    const [loadingData, setLoadingData] = useState(false);

    // Report types list
    const [reportTypes, setReportTypes] = useState(initialReportTypes);

    // Configure dropdown
    const [configOpen, setConfigOpen] = useState(false);
    const configRef = useRef(null);

    // Modals
    const [addReportModalOpen, setAddReportModalOpen] = useState(false);
    const [addReportTypeModalOpen, setAddReportTypeModalOpen] = useState(false);
    const [exportModalOpen, setExportModalOpen] = useState(false);

    // Add / Edit Report modal state
    const [modalBranchId, setModalBranchId] = useState(userBranchId ? String(userBranchId) : '');
    const [scope, setScope] = useState('S');
    const [hasEntries, setHasEntries] = useState(false);
    const [dailyEntries, setDailyEntries] = useState([]);
    const [loadingEntries, setLoadingEntries] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [editId, setEditId] = useState(null);
    const [editNumber, setEditNumber] = useState('');
    const [savingRecordId, setSavingRecordId] = useState(null);
    const [deletingRecordId, setDeletingRecordId] = useState(null);

    // New Report Type modal state
    const [typeName, setTypeName] = useState('');
    const [typeDescription, setTypeDescription] = useState('');
    const [savingType, setSavingType] = useState(false);

    // Export modal state
    const [exportBranchId, setExportBranchId] = useState(userBranchId ? String(userBranchId) : '');
    const [exportStartDate, setExportStartDate] = useState('');
    const [exportEndDate, setExportEndDate] = useState('');

    // Close configure dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (configRef.current && !configRef.current.contains(e.target)) {
                setConfigOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Fetch dashboard data
    const fetchDashboardData = useCallback(
        async (overrides = {}) => {
            const targetDate = overrides.reportDate ?? reportDate;
            const targetStart = overrides.startDateSummary ?? startDateSummary;
            const targetEnd = overrides.endDateSummary ?? endDateSummary;

            setLoadingData(true);
            try {
                const res = await axios.get('/performance/branch-score/data', {
                    params: {
                        report_date: targetDate,
                        start_date_summary: targetStart || undefined,
                        end_date_summary: targetEnd || undefined,
                    },
                });
                setData(res.data);
            } catch (err) {
                console.error(err);
                toast.error('Failed to load branch score data.');
            } finally {
                setLoadingData(false);
            }
        },
        [reportDate, startDateSummary, endDateSummary]
    );

    // Track first mount so we don't duplicate the initial SSR load
    const isFirstMount = useRef(true);
    useEffect(() => {
        if (isFirstMount.current) {
            isFirstMount.current = false;
            return;
        }
        const timer = setTimeout(() => {
            fetchDashboardData();
        }, 180);
        return () => clearTimeout(timer);
    }, [reportDate, startDateSummary, endDateSummary, fetchDashboardData]);

    // Fetch entries inside Add Report modal
    const fetchEntries = useCallback(
        async (overrides = {}) => {
            const targetDate = overrides.reportDate ?? reportDate;
            const targetBranch = overrides.branchId ?? modalBranchId;
            const targetScope = overrides.scope ?? scope;

            if (!targetDate) return;
            setLoadingEntries(true);
            try {
                const res = await axios.get('/performance/branch-score/entries', {
                    params: {
                        report_date: targetDate,
                        branch_id: targetBranch || undefined,
                        scope: targetScope,
                    },
                });
                setHasEntries(Boolean(res.data?.has_entries));
                setDailyEntries(res.data?.entries ?? []);
            } catch (err) {
                console.error(err);
                toast.error('Failed to load daily entries.');
            } finally {
                setLoadingEntries(false);
            }
        },
        [reportDate, modalBranchId, scope]
    );

    useEffect(() => {
        if (addReportModalOpen) {
            setEditId(null);
            setEditNumber('');
            fetchEntries();
        }
    }, [addReportModalOpen, reportDate, modalBranchId, scope, fetchEntries]);

    // Generate records for selected date & branch
    const handleGenerateRecords = async () => {
        setGenerating(true);
        try {
            const res = await axios.post('/performance/branch-score/records/generate', {
                report_date: reportDate,
                branch_id: modalBranchId || null,
            });
            if (res.data?.status === 'already_created') {
                toast(res.data.message || 'These records were already generated.', { icon: 'ℹ️' });
            } else {
                toast.success(res.data?.message || 'New report generated successfully.');
            }
            await fetchEntries();
            await fetchDashboardData();
        } catch (err) {
            const resData = err.response?.data;
            if (resData?.status === 'no_types') {
                toast.error(resData.message || 'First add a new report type before creating a report.');
                if (isAGM) {
                    setAddReportTypeModalOpen(true);
                }
            } else {
                toast.error(resData?.message || 'Failed to generate records.');
            }
        } finally {
            setGenerating(false);
        }
    };

    // Start inline editing
    const startEdit = (entry) => {
        setEditId(entry.id);
        setEditNumber(String(entry.number ?? 0));
    };

    // Save edited record
    const handleUpdateRecord = async (id) => {
        if (editNumber === '' || Number.isNaN(Number(editNumber))) {
            toast.error('Please enter a valid number.');
            return;
        }
        setSavingRecordId(id);
        try {
            await axios.patch(`/performance/branch-score/records/${id}`, {
                number: Number(editNumber),
            });
            setDailyEntries((prev) =>
                prev.map((item) => (item.id === id ? { ...item, number: Number(editNumber) } : item))
            );
            setEditId(null);
            setEditNumber('');
            toast.success('Updated.');
            fetchDashboardData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update record.');
        } finally {
            setSavingRecordId(null);
        }
    };

    // Delete record (AGM only)
    const handleDeleteRecord = async (id) => {
        if (!window.confirm('Delete this report record?')) return;
        setDeletingRecordId(id);
        try {
            await axios.delete(`/performance/branch-score/records/${id}`);
            setDailyEntries((prev) => prev.filter((item) => item.id !== id));
            toast.success('Record deleted.');
            fetchDashboardData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to delete record.');
        } finally {
            setDeletingRecordId(null);
        }
    };

    // Create report type (AGM only)
    const handleCreateReportType = async (e) => {
        e.preventDefault();
        if (!typeName.trim() || !typeDescription.trim()) {
            toast.error('Name and Description are required.');
            return;
        }
        setSavingType(true);
        try {
            const res = await axios.post('/performance/branch-score/report-types', {
                name: typeName.trim(),
                description: typeDescription.trim(),
            });
            if (res.data?.reportTypes) {
                setReportTypes(res.data.reportTypes);
            }
            setTypeName('');
            setTypeDescription('');
            setAddReportTypeModalOpen(false);
            toast.success(res.data?.message || 'New report type added successfully.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to add report type.');
        } finally {
            setSavingType(false);
        }
    };

    // Export Excel
    const handleExport = () => {
        const params = new URLSearchParams();
        if (exportBranchId) params.set('export_branch_id', exportBranchId);
        if (exportStartDate) params.set('start_date', exportStartDate);
        if (exportEndDate) params.set('end_date', exportEndDate);

        const url = `/performance/branch-score/export${params.toString() ? `?${params.toString()}` : ''}`;
        window.location.href = url;
        setExportModalOpen(false);
    };

    const dailySpiritMetrics = data?.daily_spirit_metrics ?? {
        sale: { today: 0, target: 0, delta_pct: null, dir: 0 },
        repurchase: { today: 0, target: null, delta_pct: null, dir: 0 },
        date: reportDate,
        formatted_date: reportDate,
    };
    const dailyBranchReports = data?.daily_branch_reports ?? [];
    const impSummaryTotalGram = data?.imp_summary_total_gram ?? { total_sale: 0, total_repurchase: 0 };
    const impSummaryData = data?.imp_summary_data ?? [];

    const scopeButtons = [
        {
            code: 'S',
            label: 'S',
            activeClass: 'bg-teal-600 text-white ring-2 ring-teal-300 dark:ring-teal-700',
            idleClass: 'bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-900/30 dark:text-teal-300',
        },
        {
            code: 'O',
            label: 'O',
            activeClass: 'bg-amber-500 text-white ring-2 ring-amber-300 dark:ring-amber-700',
            idleClass: 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-300',
        },
        {
            code: 'P',
            label: 'P',
            activeClass: 'bg-sky-600 text-white ring-2 ring-sky-300 dark:ring-sky-700',
            idleClass: 'bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-900/30 dark:text-sky-300',
        },
    ];

    return (
        <AsideLayout title="Daily Scores">
            <Head title="Branch Daily Scores" />
            <Toaster position="top-right" toastOptions={{ duration: 4000 }} />

            <div className="space-y-5">
                {/* Top Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setAddReportModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-pink-700 focus:outline-none focus:ring-2 focus:ring-pink-400 transition"
                        >
                            <Plus className="h-4 w-4" />
                            Add Report
                        </button>

                        <button
                            type="button"
                            onClick={() => setExportModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-400 transition"
                        >
                            <Download className="h-4 w-4" />
                            Export
                        </button>

                        {isAGM && (
                            <div ref={configRef} className="relative">
                                <button
                                    type="button"
                                    onClick={() => setConfigOpen((prev) => !prev)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-400 transition"
                                >
                                    <Settings className="h-4 w-4" />
                                    Configure
                                    <ChevronDown className="h-3.5 w-3.5" />
                                </button>

                                {configOpen && (
                                    <div className="absolute left-0 mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg py-1 z-30">
                                        <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                            Actions
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setConfigOpen(false);
                                                setAddReportTypeModalOpen(true);
                                            }}
                                            className="w-full text-left px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                                        >
                                            New Report Type
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => fetchDashboardData()}
                        disabled={loadingData}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition disabled:opacity-60"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                        Refresh
                    </button>
                </div>

                {/* Date Picker & Branch Reports Toggle */}
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <label
                            htmlFor="report-date"
                            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300"
                        >
                            <Calendar className="h-4 w-4 text-slate-400" />
                            Report Date
                        </label>
                        <input
                            type="date"
                            id="report-date"
                            value={reportDate}
                            onChange={(e) => setReportDate(e.target.value)}
                            className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <span className="text-sm text-slate-500 dark:text-slate-400">Report Date ရွေးချယ်ပါ</span>
                        {loadingData && (
                            <span className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Loading...
                            </span>
                        )}
                    </div>

                    <label className="inline-flex items-center cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={showBranchCards}
                            onChange={(e) => setShowBranchCards(e.target.checked)}
                            className="sr-only peer"
                        />
                        <div className="relative h-6 w-11 rounded-full bg-slate-200 peer-checked:bg-blue-600 dark:bg-slate-700 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 dark:peer-focus:ring-blue-800 after:absolute after:top-[2px] after:start-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all peer-checked:after:translate-x-full" />
                        <span className="ms-3 text-sm font-medium text-slate-900 dark:text-slate-300">
                            နေ့စဉ် ဆိုင်ခွဲများ report
                        </span>
                    </label>
                </div>

                {/* Daily Summary Card */}
                <div className="max-w-xl">
                    <div className="relative overflow-hidden rounded-2xl border border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-800/50 backdrop-blur-md shadow-md">
                        <div className="flex items-center justify-between px-5 py-4">
                            <div>
                                <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                                    Daily Summary
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {dailySpiritMetrics.formatted_date} vs Target
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 px-5 pb-5">
                            {/* Sale (g) */}
                            <div className="rounded-xl p-4 bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/60 dark:border-white/10">
                                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Sale (g)</div>
                                <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                                    <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                                        {formatNumber(dailySpiritMetrics.sale?.today ?? 0, 2)}
                                    </div>
                                    <DeltaBadge
                                        deltaPct={dailySpiritMetrics.sale?.delta_pct}
                                        dir={dailySpiritMetrics.sale?.dir}
                                    />
                                </div>
                                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    Target:{' '}
                                    {(dailySpiritMetrics.sale?.target ?? 0) > 0 ? (
                                        <span className="font-medium text-slate-700 dark:text-slate-300">
                                            {formatNumber(dailySpiritMetrics.sale.target, 2)}
                                        </span>
                                    ) : (
                                        <span className="text-slate-400">-</span>
                                    )}
                                </div>
                            </div>

                            {/* Repurchase (g) */}
                            <div className="rounded-xl p-4 bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/60 dark:border-white/10">
                                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                    Repurchase (g)
                                </div>
                                <div className="mt-1.5 flex items-baseline gap-2">
                                    <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                                        {formatNumber(dailySpiritMetrics.repurchase?.today ?? 0, 2)}
                                    </div>
                                </div>
                                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    Target: <span className="text-slate-400">-</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Branch Daily Report Cards */}
                {showBranchCards && (
                    <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
                        {dailyBranchReports.length > 0 ? (
                            dailyBranchReports.map((report) => {
                                const salesMetric = report.metrics?.sales_gram ?? {};
                                const repMetric = report.metrics?.repurchase_gram ?? {};
                                return (
                                    <div
                                        key={report.key}
                                        className="w-full h-full rounded-xl border border-slate-200 bg-white p-4 text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 space-y-4"
                                    >
                                        {/* Card Header */}
                                        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
                                            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                                                {report.key}
                                            </h2>
                                        </div>

                                        {/* Key Metrics */}
                                        <div>
                                            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                Key Metrics
                                            </h3>
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                {/* Sales KPI */}
                                                <div className="flex flex-col justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 overflow-hidden w-full">
                                                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                                                        <BarChart3 className="w-4 h-4 shrink-0" />
                                                        <span className="text-xs font-medium truncate">
                                                            Total Sales (g)
                                                        </span>
                                                    </div>
                                                    <div className="mt-1.5 flex items-baseline gap-2 flex-wrap min-w-0">
                                                        <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 shrink-0 leading-none">
                                                            {formatCompact(salesMetric.today)}
                                                        </p>
                                                        <DeltaBadge
                                                            deltaPct={salesMetric.delta_pct}
                                                            dir={salesMetric.dir}
                                                        />
                                                    </div>
                                                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                                        Target:{' '}
                                                        {(salesMetric.target ?? 0) > 0 ? (
                                                            formatNumber(salesMetric.target, 2)
                                                        ) : (
                                                            <span className="text-slate-400">-</span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Repurchase KPI */}
                                                <div className="flex flex-col justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 overflow-hidden w-full">
                                                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                                                        <RotateCcw className="w-4 h-4 shrink-0" />
                                                        <span className="text-xs font-medium truncate">
                                                            Repurchase (g)
                                                        </span>
                                                    </div>
                                                    <div className="mt-1.5 flex items-baseline gap-2 flex-wrap min-w-0">
                                                        <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 shrink-0 leading-none">
                                                            {formatCompact(repMetric.today)}
                                                        </p>
                                                    </div>
                                                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                                        Target: <span className="text-slate-400">-</span>
                                                    </div>
                                                </div>

                                                {/* Customers In KPI */}
                                                <div className="flex flex-col justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                                        <Users className="w-4 h-4 shrink-0" />
                                                        <span className="text-xs font-medium">Customers In</span>
                                                    </div>
                                                    <p className="mt-1.5 text-2xl font-bold text-sky-600 dark:text-sky-400 leading-none">
                                                        {formatCompact(report.metrics?.customers_in ?? 0)}
                                                    </p>
                                                    <div className="mt-1.5 text-[11px] text-transparent select-none">.</div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Item Breakdown */}
                                        <div>
                                            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                Item Breakdown
                                            </h3>
                                            <div className="space-y-1.5 text-sm">
                                                <div className="grid grid-cols-2 gap-3 px-2.5 font-semibold text-slate-500 dark:text-slate-400 text-xs">
                                                    <span>Item Type</span>
                                                    <span className="text-center">Sales (pcs / g)</span>
                                                </div>
                                                <div className="grid items-center grid-cols-2 gap-3 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <span className="font-medium">ရွှေ</span>
                                                    <span className="text-center tabular-nums">
                                                        {formatCompact(report.items?.gold?.pcs)} /{' '}
                                                        {formatCompact(report.items?.gold?.weight)}
                                                    </span>
                                                </div>
                                                <div className="grid items-center grid-cols-2 gap-3 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <span className="font-medium">18K</span>
                                                    <span className="text-center tabular-nums">
                                                        {formatCompact(report.items?.k18?.pcs)} /{' '}
                                                        {formatCompact(report.items?.k18?.weight)}
                                                    </span>
                                                </div>
                                                <div className="grid items-center grid-cols-2 gap-3 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <span className="font-medium">Pandora</span>
                                                    <span className="text-center tabular-nums">
                                                        {formatCompact(report.items?.pandora?.pcs)} /{' '}
                                                        {formatCompact(report.items?.pandora?.weight)}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Pawn Activity */}
                                        <div>
                                            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                Pawn Activity
                                            </h3>
                                            <div className="grid grid-cols-3 gap-3 text-center">
                                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                                        New (အသစ်ဝင်)
                                                    </p>
                                                    <p className="mt-1 text-xl font-bold tabular-nums">
                                                        {formatCompact(report.pawn?.new)}
                                                    </p>
                                                </div>
                                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                                        Redeem (အတိုးဆပ်)
                                                    </p>
                                                    <p className="mt-1 text-xl font-bold tabular-nums">
                                                        {formatCompact(report.pawn?.redeem)}
                                                    </p>
                                                </div>
                                                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/40">
                                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                                        အရွေးအစောင်ရေ
                                                    </p>
                                                    <p className="mt-1 text-xl font-bold tabular-nums">
                                                        {formatCompact(report.pawn?.pickup)}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        ) : (
                            <div className="col-span-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-800/40 p-8 text-center">
                                <p className="text-sm text-slate-500 dark:text-slate-400">
                                    No branch reports recorded for{' '}
                                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                                        {dailySpiritMetrics.formatted_date}
                                    </span>
                                    .
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setAddReportModalOpen(true)}
                                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-pink-700 transition"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add Report
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <hr className="border-slate-200 dark:border-slate-800" />

                {/* Summary by Report Type Controls */}
                <div className="space-y-4">
                    <div className="flex flex-wrap items-end gap-3 max-w-2xl">
                        <div>
                            <label
                                htmlFor="start-date-summary"
                                className="block mb-1 text-xs font-medium text-slate-600 dark:text-slate-400"
                            >
                                Start
                            </label>
                            <input
                                type="date"
                                id="start-date-summary"
                                value={startDateSummary}
                                onChange={(e) => setStartDateSummary(e.target.value)}
                                className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor="end-date-summary"
                                className="block mb-1 text-xs font-medium text-slate-600 dark:text-slate-400"
                            >
                                End
                            </label>
                            <input
                                type="date"
                                id="end-date-summary"
                                value={endDateSummary}
                                onChange={(e) => setEndDateSummary(e.target.value)}
                                className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                            />
                        </div>

                        {(startDateSummary || endDateSummary) && (
                            <button
                                type="button"
                                onClick={() => {
                                    setStartDateSummary('');
                                    setEndDateSummary('');
                                }}
                                className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    <label className="inline-flex items-center cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={showSummaryTables}
                            onChange={(e) => setShowSummaryTables(e.target.checked)}
                            className="sr-only peer"
                        />
                        <div className="relative h-6 w-11 rounded-full bg-slate-200 peer-checked:bg-blue-600 dark:bg-slate-700 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 dark:peer-focus:ring-blue-800 after:absolute after:top-[2px] after:start-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all peer-checked:after:translate-x-full" />
                        <span className="ms-3 text-sm font-medium text-slate-900 dark:text-slate-300">
                            Reports အမျိုးအစားအလိုက် အကျဉ်းချုပ်
                        </span>
                    </label>
                </div>

                {/* Summarize Tables */}
                {showSummaryTables && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
                        {/* Rolling 30-day Total Gram Card */}
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
                                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                    Daily Summary (30d)
                                </h4>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                                    <thead className="text-xs uppercase bg-slate-50 dark:bg-slate-700/50 text-slate-700 dark:text-slate-300">
                                        <tr>
                                            <th className="px-4 py-2.5">Sale</th>
                                            <th className="px-4 py-2.5">Repurchase</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                        <tr className="bg-white dark:bg-slate-800">
                                            <td className="px-4 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                                {formatCompact(impSummaryTotalGram.total_sale)}
                                            </td>
                                            <td className="px-4 py-2.5 font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                                                {formatCompact(impSummaryTotalGram.total_repurchase)}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Per Report Type Cards */}
                        {impSummaryData.map((group) => (
                            <div
                                key={group.type}
                                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm overflow-hidden"
                            >
                                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
                                    <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                        {group.type}
                                    </h4>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                                        <thead className="text-xs uppercase bg-slate-50 dark:bg-slate-700/50 text-slate-700 dark:text-slate-300">
                                            <tr>
                                                <th className="px-4 py-2.5">Branch</th>
                                                <th className="px-4 py-2.5 text-right">Quantity</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                            {group.items.map((item) => (
                                                <tr
                                                    key={item.name}
                                                    className="odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-800 dark:even:bg-slate-900/40"
                                                >
                                                    <th
                                                        scope="row"
                                                        className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap dark:text-slate-100"
                                                    >
                                                        {item.name}
                                                    </th>
                                                    <td className="px-4 py-2 text-right tabular-nums">
                                                        {formatCompact(item.total)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Add / Edit Report Modal */}
            <Modal
                open={addReportModalOpen}
                onClose={() => setAddReportModalOpen(false)}
                title="New Report"
                maxWidth="max-w-3xl"
            >
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <input
                            type="date"
                            value={reportDate}
                            onChange={(e) => setReportDate(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600"
                        />

                        {isAGM && (
                            <select
                                value={modalBranchId}
                                onChange={(e) => setModalBranchId(e.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600"
                            >
                                <option value="" disabled>
                                    Select Branch
                                </option>
                                {branches.map((branch) => (
                                    <option key={branch.id} value={branch.id}>
                                        {capitalize(branch.name)}
                                    </option>
                                ))}
                            </select>
                        )}

                        <button
                            type="button"
                            onClick={handleGenerateRecords}
                            disabled={generating}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-950 dark:hover:bg-blue-700 shadow-sm transition disabled:opacity-60"
                        >
                            {generating ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Check className="h-4 w-4" />
                            )}
                            GENERATE
                        </button>
                    </div>

                    <hr className="border-slate-200 dark:border-slate-700" />

                    {loadingEntries ? (
                        <div className="flex items-center justify-center py-8 text-slate-500">
                            <Loader2 className="h-5 w-5 animate-spin mr-2" />
                            Loading entries...
                        </div>
                    ) : hasEntries ? (
                        <div className="space-y-3">
                            {/* Scope Switcher */}
                            <div className="flex items-center gap-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
                                    Scope:
                                </span>
                                {scopeButtons.map((btn) => (
                                    <button
                                        key={btn.code}
                                        type="button"
                                        onClick={() => setScope(btn.code)}
                                        className={`h-8 w-8 rounded-full text-xs font-bold transition ${
                                            scope === btn.code ? btn.activeClass : btn.idleClass
                                        }`}
                                    >
                                        {btn.label}
                                    </button>
                                ))}
                            </div>

                            {/* Entries Table */}
                            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                                <table className="w-full text-sm text-left text-slate-700 dark:text-slate-300">
                                    <thead className="text-xs uppercase bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                        <tr>
                                            <th className="px-4 py-2.5">Name</th>
                                            <th className="px-4 py-2.5">Number</th>
                                            <th className="px-4 py-2.5 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                        {dailyEntries.length > 0 ? (
                                            dailyEntries.map((entry) => (
                                                <tr
                                                    key={entry.id}
                                                    className="bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                                                >
                                                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                                        {entry.name}
                                                    </td>
                                                    <td className="px-4 py-2.5 tabular-nums">
                                                        {editId === entry.id ? (
                                                            <div className="flex items-center gap-2">
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    autoFocus
                                                                    value={editNumber}
                                                                    onChange={(e) => setEditNumber(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') {
                                                                            e.preventDefault();
                                                                            handleUpdateRecord(entry.id);
                                                                        } else if (e.key === 'Escape') {
                                                                            setEditId(null);
                                                                            setEditNumber('');
                                                                        }
                                                                    }}
                                                                    placeholder="number"
                                                                    className="w-28 rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-slate-800 dark:text-slate-100"
                                                                />
                                                                <kbd className="hidden sm:inline-block px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600">
                                                                    Enter
                                                                </kbd>
                                                            </div>
                                                        ) : (
                                                            entry.number
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                                        {editId === entry.id ? (
                                                            <div className="inline-flex items-center gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleUpdateRecord(entry.id)}
                                                                    disabled={savingRecordId === entry.id}
                                                                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                                                                >
                                                                    {savingRecordId === entry.id ? (
                                                                        <Loader2 className="h-3 w-3 animate-spin" />
                                                                    ) : (
                                                                        <Check className="h-3 w-3" />
                                                                    )}
                                                                    Update
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditId(null);
                                                                        setEditNumber('');
                                                                    }}
                                                                    className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="inline-flex items-center gap-3">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => startEdit(entry)}
                                                                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                                                                >
                                                                    <Edit3 className="h-3.5 w-3.5" />
                                                                    Edit
                                                                </button>
                                                                {isAGM && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteRecord(entry.id)}
                                                                        disabled={deletingRecordId === entry.id}
                                                                        className="inline-flex items-center gap-1 text-xs font-medium text-rose-500 hover:text-rose-700 disabled:opacity-60"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                        Delete
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            <tr>
                                                <td
                                                    colSpan={3}
                                                    className="px-4 py-6 text-center text-sm text-slate-400"
                                                >
                                                    No records in scope "{scope}".
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                            No records generated for this date and branch yet. Click{' '}
                            <span className="font-semibold text-slate-700 dark:text-slate-200">GENERATE</span> to
                            create daily entries.
                        </div>
                    )}
                </div>
            </Modal>

            {/* New Report Type Modal (AGM only) */}
            <Modal
                open={addReportTypeModalOpen}
                onClose={() => setAddReportTypeModalOpen(false)}
                title="New Report Type"
                maxWidth="max-w-xl"
            >
                <div className="space-y-5">
                    <form onSubmit={handleCreateReportType} className="space-y-3">
                        <div>
                            <label className="block mb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                                Name
                            </label>
                            <input
                                type="text"
                                required
                                value={typeName}
                                onChange={(e) => setTypeName(e.target.value)}
                                placeholder="Report type name"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                            />
                        </div>
                        <div>
                            <label className="block mb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                                Description
                            </label>
                            <input
                                type="text"
                                required
                                value={typeDescription}
                                onChange={(e) => setTypeDescription(e.target.value)}
                                placeholder="Short description"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={savingType}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-950 dark:hover:bg-blue-700 transition disabled:opacity-60"
                        >
                            {savingType ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                            SAVE
                        </button>
                    </form>

                    <hr className="border-slate-200 dark:border-slate-700" />

                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 max-h-64">
                        <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                            <thead className="text-xs uppercase bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 sticky top-0">
                                <tr>
                                    <th className="px-4 py-2">Name</th>
                                    <th className="px-4 py-2">Desc</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                {reportTypes.map((t) => (
                                    <tr key={t.id} className="bg-white dark:bg-slate-900">
                                        <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                                            {t.name}
                                        </td>
                                        <td className="px-4 py-2 text-slate-600 dark:text-slate-300">
                                            {t.description}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </Modal>

            {/* Export Modal */}
            <Modal
                open={exportModalOpen}
                onClose={() => setExportModalOpen(false)}
                title="Export Data"
                maxWidth="max-w-lg"
            >
                <div className="space-y-4">
                    <div>
                        <label className="block mb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                            Branch
                        </label>
                        <select
                            value={exportBranchId}
                            onChange={(e) => setExportBranchId(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
                        >
                            <option value="">All Branch</option>
                            {branches.map((branch) => (
                                <option key={branch.id} value={branch.id}>
                                    {capitalize(branch.name)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block mb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                                Start Date
                            </label>
                            <input
                                type="date"
                                value={exportStartDate}
                                onChange={(e) => setExportStartDate(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
                            />
                        </div>
                        <div>
                            <label className="block mb-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                                End Date
                            </label>
                            <input
                                type="date"
                                value={exportEndDate}
                                onChange={(e) => setExportEndDate(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
                            />
                        </div>
                    </div>

                    <div className="flex justify-end pt-2">
                        <button
                            type="button"
                            onClick={handleExport}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 shadow-sm transition"
                        >
                            <Download className="h-4 w-4" />
                            Export
                        </button>
                    </div>
                </div>
            </Modal>
        </AsideLayout>
    );
}
