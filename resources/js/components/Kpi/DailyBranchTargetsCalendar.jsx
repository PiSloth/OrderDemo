import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { RefreshCw, ChevronLeft, ChevronRight, Download, Upload, HelpCircle, X } from 'lucide-react';

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function DailyBranchTargetsCalendar({ selectedBranches = [], onTargetsUpdated }) {
    const now = new Date();
    const [year, setYear] = useState(now.getFullYear());
    const [month, setMonth] = useState(now.getMonth() + 1);
    const [metric, setMetric] = useState('gram'); // 'gram' | 'pcs'

    const [calendarData, setCalendarData] = useState(null);
    const [loading, setLoading] = useState(true);

    // Import state
    const fileInputRef = useRef(null);
    const [importFile, setImportFile] = useState(null);
    const [importing, setImporting] = useState(false);
    const [importErrors, setImportErrors] = useState([]);

    // Help modal state
    const [helpOpen, setHelpOpen] = useState(false);

    // Edit daily target modal state
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editDate, setEditDate] = useState(null);
    const [editFormattedDate, setEditFormattedDate] = useState('');
    const [editRows, setEditRows] = useState([]);
    const [loadingEdit, setLoadingEdit] = useState(false);
    const [savingEdit, setSavingEdit] = useState(false);

    const fetchCalendar = async (targetYear = year, targetMonth = month) => {
        setLoading(true);
        try {
            const res = await axios.get('/sale-kpi/daily-targets/calendar', {
                params: {
                    year: targetYear,
                    month: targetMonth,
                    branch_ids: selectedBranches.length > 0 ? selectedBranches.join(',') : undefined,
                },
            });
            setCalendarData(res.data);
        } catch (err) {
            console.error('Failed to fetch daily targets calendar:', err);
            toast.error('Failed to load daily branch targets calendar');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCalendar(year, month);
    }, [year, month, selectedBranches]);

    const handlePrevMonth = () => {
        if (month === 1) {
            setYear((y) => y - 1);
            setMonth(12);
        } else {
            setMonth((m) => m - 1);
        }
        setImportErrors([]);
    };

    const handleNextMonth = () => {
        if (month === 12) {
            setYear((y) => y + 1);
            setMonth(1);
        } else {
            setMonth((m) => m + 1);
        }
        setImportErrors([]);
    };

    const handleDownloadExcel = () => {
        const url = `/sale-kpi/daily-targets/export?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`;
        window.location.href = url;
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0] || null;
        setImportFile(file);
        setImportErrors([]);
    };

    const handleImportExcel = async () => {
        if (!importFile) {
            toast.error('Please choose an Excel/CSV file to import.');
            return;
        }

        setImporting(true);
        setImportErrors([]);

        const formData = new FormData();
        formData.append('file', importFile);
        formData.append('year', String(year));
        formData.append('month', String(month));

        try {
            const res = await axios.post('/sale-kpi/daily-targets/import', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Daily targets imported successfully.');
            setImportFile(null);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
            await fetchCalendar(year, month);
            if (typeof onTargetsUpdated === 'function') {
                onTargetsUpdated();
            }
        } catch (err) {
            const data = err.response?.data;
            if (data?.errors) {
                const list = Array.isArray(data.errors)
                    ? data.errors
                    : Object.values(data.errors).flat();
                setImportErrors(list);
                toast.error(data.message || list[0] || 'Import failed.');
            } else {
                const msg = data?.message || 'Import failed. Please check the file format.';
                setImportErrors([msg]);
                toast.error(msg);
            }
        } finally {
            setImporting(false);
        }
    };

    const openEditModal = async (dateStr) => {
        setEditDate(dateStr);
        setEditFormattedDate(dateStr);
        setEditRows([]);
        setEditModalOpen(true);
        setLoadingEdit(true);

        try {
            const res = await axios.get('/sale-kpi/daily-targets/day', {
                params: { date: dateStr },
            });
            setEditFormattedDate(res.data.formatted_date || dateStr);
            setEditRows(res.data.branches || []);
        } catch (err) {
            console.error('Failed to load branch targets for date:', err);
            toast.error('Failed to load targets for selected date');
            setEditModalOpen(false);
        } finally {
            setLoadingEdit(false);
        }
    };

    const handleEditValueChange = (branchId, field, value) => {
        setEditRows((prev) =>
            prev.map((row) =>
                row.branch_id === branchId ? { ...row, [field]: value } : row
            )
        );
    };

    const handleSaveTargets = async (e) => {
        e.preventDefault();
        if (!editDate) return;

        setSavingEdit(true);
        try {
            await axios.post('/sale-kpi/daily-targets/day', {
                date: editDate,
                targets: editRows.map((r) => ({
                    branch_id: r.branch_id,
                    target_gram: Number(r.target_gram) || 0,
                    target_pcs: Math.max(0, Math.round(Number(r.target_pcs) || 0)),
                })),
            });
            toast.success('Daily targets saved successfully!');
            setEditModalOpen(false);
            await fetchCalendar(year, month);
            if (typeof onTargetsUpdated === 'function') {
                onTargetsUpdated();
            }
        } catch (err) {
            const msg = err.response?.data?.message || 'Failed to save targets.';
            toast.error(msg);
        } finally {
            setSavingEdit(false);
        }
    };

    const formatNumber = (value) => {
        const num = Number(value || 0);
        if (metric === 'pcs') {
            return Math.round(num).toLocaleString();
        }
        return num.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    };

    const startDayOfWeek = calendarData?.start_day_of_week ?? 0;
    const days = calendarData?.days ?? [];
    const todayStr = calendarData?.today ?? '';
    const monthLabel =
        calendarData?.month_label ||
        new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });

    return (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-150 dark:border-slate-800 shadow-sm space-y-4">
            {/* Header & Controls */}
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                    <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 leading-tight">
                        Daily Branch Targets
                    </h2>
                    {selectedBranches.length > 0 && (
                        <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-0.5 font-medium">
                            Filtered by {selectedBranches.length} selected branch{selectedBranches.length > 1 ? 'es' : ''}
                        </p>
                    )}
                </div>

                <div className="flex flex-col gap-3">
                    {/* Row 1: Month Nav, Matrix Selector, Download Excel, Burmese Help */}
                    <div className="flex flex-wrap items-end gap-2.5">
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handlePrevMonth}
                                className="px-3 py-1.5 text-white bg-blue-500 rounded-md hover:bg-blue-600 transition flex items-center justify-center"
                                title="Previous Month"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-base font-semibold text-slate-800 dark:text-slate-100 min-w-[140px] text-center">
                                {monthLabel}
                            </span>
                            <button
                                type="button"
                                onClick={handleNextMonth}
                                className="px-3 py-1.5 text-white bg-blue-500 rounded-md hover:bg-blue-600 transition flex items-center justify-center"
                                title="Next Month"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="w-36">
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                Matrix
                            </label>
                            <select
                                value={metric}
                                onChange={(e) => setMetric(e.target.value)}
                                className="block w-full border-slate-300 rounded-md shadow-xs focus:ring-indigo-500 focus:border-indigo-500 text-sm py-1.5 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                            >
                                <option value="gram">Gram</option>
                                <option value="pcs">Pcs</option>
                            </select>
                        </div>

                        <button
                            type="button"
                            onClick={handleDownloadExcel}
                            className="px-3 py-2 rounded-md text-sm font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700 transition inline-flex items-center gap-1.5"
                        >
                            <Download className="w-4 h-4" />
                            <span>Download Excel</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setHelpOpen(true)}
                            className="px-3 py-2 rounded-md text-sm font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700 transition inline-flex items-center gap-1.5"
                        >
                            <HelpCircle className="w-4 h-4" />
                            <span>အသုံးပြုပုံ (မြန်မာ)</span>
                        </button>
                    </div>

                    {/* Row 2: Choose File + Import */}
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".xlsx,.csv,.ods"
                            onChange={handleFileChange}
                            className="hidden"
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3.5 py-2 rounded-md text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 transition"
                        >
                            Choose File
                        </button>
                        <span className="text-sm text-slate-500 dark:text-slate-400 max-w-[220px] truncate">
                            {importFile ? importFile.name : 'No file chosen'}
                        </span>
                        <button
                            type="button"
                            onClick={handleImportExcel}
                            disabled={importing}
                            className="px-4 py-2 rounded-md text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition inline-flex items-center gap-1.5"
                        >
                            {importing ? (
                                <>
                                    <RefreshCw className="w-4 h-4 animate-spin" />
                                    <span>Importing...</span>
                                </>
                            ) : (
                                <>
                                    <Upload className="w-4 h-4" />
                                    <span>Import</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>

            {/* Import Errors */}
            {importErrors.length > 0 && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 space-y-1">
                    {importErrors.map((err, idx) => (
                        <div key={idx}>{err}</div>
                    ))}
                </div>
            )}

            <div className="text-xs text-slate-500 dark:text-slate-400">
                Export includes all days for the selected month. Import requires both gram and pcs for every row. Click any day to edit branch targets.
            </div>

            {/* Calendar Grid */}
            <div className="relative overflow-x-auto">
                {loading && (
                    <div className="absolute inset-0 bg-white/70 dark:bg-slate-900/70 backdrop-blur-[1px] flex items-center justify-center z-10 rounded-2xl">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs">
                            <RefreshCw className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                            <span>Loading calendar...</span>
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-7 gap-1.5 min-w-[700px]">
                    {/* Day Headers */}
                    {DAY_HEADERS.map((day) => (
                        <div
                            key={day}
                            className="py-2.5 text-center text-sm font-semibold text-slate-600 dark:text-slate-400"
                        >
                            {day}
                        </div>
                    ))}

                    {/* Leading Empty Cells */}
                    {Array.from({ length: startDayOfWeek }).map((_, idx) => (
                        <div key={`empty-${idx}`} className="p-2" />
                    ))}

                    {/* Month Days */}
                    {days.map((dayData) => {
                        const targetVal = metric === 'pcs' ? dayData.target_pcs : dayData.target_gram;
                        const actualVal = metric === 'pcs' ? dayData.actual_pcs : dayData.actual_gram;
                        const isToday = dayData.date === todayStr;
                        const isAchieved = actualVal >= targetVal && targetVal > 0;
                        const hasData = targetVal > 0 || actualVal > 0;

                        let cellClass =
                            'p-2.5 text-center border rounded-md cursor-pointer transition hover:shadow-xs ';
                        if (isToday) {
                            cellClass +=
                                'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-600 hover:bg-blue-100/70 dark:hover:bg-blue-900/50';
                        } else if (isAchieved) {
                            cellClass +=
                                'bg-green-50 dark:bg-green-950/40 border-green-300 dark:border-green-700 hover:bg-green-100/60 dark:hover:bg-green-900/40';
                        } else {
                            cellClass +=
                                'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';
                        }

                        const dayNumClass = isToday
                            ? 'text-blue-600 dark:text-blue-400'
                            : isAchieved
                            ? 'text-green-600 dark:text-green-400'
                            : 'text-slate-800 dark:text-slate-200';

                        return (
                            <div
                                key={dayData.date}
                                onClick={() => openEditModal(dayData.date)}
                                className={cellClass}
                                title={`Click to edit targets for ${dayData.date}`}
                            >
                                <div className={`text-sm font-bold mb-1.5 ${dayNumClass}`}>
                                    {dayData.day}
                                </div>
                                {hasData ? (
                                    <div className="grid grid-cols-2 gap-1 text-[11px] leading-tight">
                                        <div className="bg-blue-100 dark:bg-blue-900/70 text-blue-800 dark:text-blue-200 px-1 py-1 rounded font-medium">
                                            <div>T:</div>
                                            <div className="font-semibold">{formatNumber(targetVal)}</div>
                                        </div>
                                        <div className="bg-purple-100 dark:bg-purple-900/70 text-purple-800 dark:text-purple-200 px-1 py-1 rounded font-medium">
                                            <div>A:</div>
                                            <div className="font-semibold">{formatNumber(actualVal)}</div>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-xs text-slate-400 py-2">-</div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Edit Daily Targets Modal */}
            {editModalOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center backdrop-blur-xs"
                    onClick={() => !savingEdit && setEditModalOpen(false)}
                    role="dialog"
                    aria-modal="true"
                >
                    <div
                        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-[90vh]"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700">
                            <div>
                                <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                                    Edit Daily Targets
                                </h3>
                                <div className="text-sm text-slate-500 dark:text-slate-400">
                                    {editFormattedDate}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditModalOpen(false)}
                                disabled={savingEdit}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveTargets} className="flex flex-col flex-1 overflow-hidden">
                            <div className="px-6 py-4 overflow-y-auto space-y-3">
                                {loadingEdit ? (
                                    <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                                        <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
                                        <span>Loading branch targets...</span>
                                    </div>
                                ) : (
                                    editRows.map((row) => (
                                        <div
                                            key={row.branch_id}
                                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                                        >
                                            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                                <div className="font-semibold text-sm text-slate-800 dark:text-slate-100">
                                                    {row.branch_name}
                                                </div>
                                                <div className="grid grid-cols-2 gap-3 w-full md:max-w-md">
                                                    <div>
                                                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                                                            Target (grams)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            min="0"
                                                            required
                                                            value={row.target_gram}
                                                            onChange={(e) =>
                                                                handleEditValueChange(row.branch_id, 'target_gram', e.target.value)
                                                            }
                                                            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:border-slate-600 dark:text-white"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                                                            Target (pcs)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="1"
                                                            min="0"
                                                            required
                                                            value={row.target_pcs}
                                                            onChange={(e) =>
                                                                handleEditValueChange(row.branch_id, 'target_pcs', e.target.value)
                                                            }
                                                            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:border-slate-600 dark:text-white"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                                <button
                                    type="button"
                                    onClick={() => setEditModalOpen(false)}
                                    disabled={savingEdit}
                                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEdit || loadingEdit}
                                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 inline-flex items-center gap-1.5"
                                >
                                    {savingEdit && <RefreshCw className="w-4 h-4 animate-spin" />}
                                    <span>{savingEdit ? 'Saving...' : 'Save Targets'}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Burmese Help Modal */}
            {helpOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center backdrop-blur-xs"
                    onClick={() => setHelpOpen(false)}
                    role="dialog"
                    aria-modal="true"
                >
                    <div
                        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700">
                            <div>
                                <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                                    Calendar / Monthly Target အသုံးပြုပုံ
                                </h3>
                                <div className="text-sm text-slate-500 dark:text-slate-400">
                                    Target ထည့်နည်း၊ Export/Import ဖိုင်ပုံစံ
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setHelpOpen(false)}
                                className="px-3 py-1.5 rounded-lg text-sm font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600"
                            >
                                ပိတ်မယ်
                            </button>
                        </div>

                        <div className="px-6 py-4 overflow-y-auto space-y-4 text-sm text-slate-700 dark:text-slate-200">
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                                <div className="font-semibold mb-1">Calendar report က ဘာကိုပြတာလဲ?</div>
                                <div className="space-y-1.5">
                                    <div>နေ့တိုင်းအတွက် <span className="font-medium">Target (T)</span> နဲ့ <span className="font-medium">Actual (A)</span> ကိုပြပါတယ်။</div>
                                    <div><span className="font-medium text-blue-600 dark:text-blue-400">Blue</span> = ဒီနေ့ (Today)</div>
                                    <div><span className="font-medium text-green-600 dark:text-green-400">Green</span> = Actual ≥ Target (Target ကိုပြည့်/ကျော်)</div>
                                    <div>နေ့တစ်နေ့ကိုနှိပ်ရင် Target ကိုပြင်နိုင်ပါတယ်။ (Edit Daily Targets)</div>
                                </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                                <div className="font-semibold mb-1">Download Excel (Export) ဆိုတာဘာလဲ?</div>
                                <div className="space-y-1.5">
                                    <div>ရွေးထားတဲ့ လ အတွက် Target ဒေတာတွေကို Excel ဖိုင်နဲ့ထုတ်ပေးပါတယ်။</div>
                                    <div>ဒီဖိုင်ကို သင့် Excel မှာပြင်ပြီး <span className="font-medium">Import</span> ပြန်တင်နိုင်ပါတယ်။</div>
                                </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                                <div className="font-semibold mb-1">Import ဆိုတာဘာလဲ? (ဖိုင်တင်ခြင်း)</div>
                                <div className="space-y-1.5">
                                    <div>Download လုပ်ထားတဲ့ Excel ဖိုင်ကို ပြင်ပြီး ပြန်တင်တာပါ။</div>
                                    <div><span className="font-medium">အရေးကြီး:</span> Row တစ်ခုချင်းစီမှာ <span className="font-medium">target_gram</span> နဲ့ <span className="font-medium">target_pcs</span> နှစ်ခုလုံးထည့်ထားရပါမယ်။</div>
                                    <div>ဖိုင်ထဲက <span className="font-medium">date</span> ဟာ လက်ရှိရွေးထားတဲ့ လထဲကနေ့ရက်တွေဖြစ်ရပါမယ်။</div>
                                </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                                <div className="font-semibold mb-2">Excel ဖိုင်ပုံစံ (Format)</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                                    Column ခေါင်းစဉ်တွေကို မပြောင်းပါနဲ့။
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-left border border-slate-200 dark:border-slate-700">
                                        <thead className="bg-slate-100 dark:bg-slate-800">
                                            <tr>
                                                <th className="px-2 py-1 border-b border-slate-200 dark:border-slate-700">date</th>
                                                <th className="px-2 py-1 border-b border-slate-200 dark:border-slate-700">branch_id</th>
                                                <th className="px-2 py-1 border-b border-slate-200 dark:border-slate-700">branch_name</th>
                                                <th className="px-2 py-1 border-b border-slate-200 dark:border-slate-700">target_gram</th>
                                                <th className="px-2 py-1 border-b border-slate-200 dark:border-slate-700">target_pcs</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            <tr>
                                                <td className="px-2 py-1 border-t border-slate-200 dark:border-slate-700">2026-12-01</td>
                                                <td className="px-2 py-1 border-t border-slate-200 dark:border-slate-700">1</td>
                                                <td className="px-2 py-1 border-t border-slate-200 dark:border-slate-700">Branch A</td>
                                                <td className="px-2 py-1 border-t border-slate-200 dark:border-slate-700">5.00</td>
                                                <td className="px-2 py-1 border-t border-slate-200 dark:border-slate-700">5</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
