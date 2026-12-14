import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import ApexCharts from 'apexcharts';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import {
    AlertTriangle,
    ArrowRight,
    BadgeCheck,
    BarChart3,
    ChevronDown,
    Download,
    Edit3,
    FileSpreadsheet,
    HelpCircle,
    Info,
    Loader2,
    Package,
    PlusSquare,
    Search,
    ShoppingBag,
    TrendingUp,
    X,
} from 'lucide-react';

function calcMetric(qty, weight, metric) {
    const q = Number(qty || 0);
    const w = Math.max(0, Number(weight || 0));
    const grams = q * w;
    if (metric === 'grams') return grams;
    if (metric === 'index') return q * 0.4 + grams * 0.6;
    return q;
}

function metricDecimals(metric) {
    return metric === 'grams' || metric === 'index' ? 2 : 0;
}

function metricLabel(metric) {
    if (metric === 'grams') return 'grams';
    if (metric === 'index') return 'index';
    return 'qty';
}

function formatNum(value, decimals = 0) {
    const n = Number(value ?? 0);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

function daysInYearMonth(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return 0;
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m, 0).getDate();
}

function rangeDaysCount(from, to) {
    if (!from || !to) return 0;
    const s = new Date(`${from}T00:00:00`);
    const e = new Date(`${to}T00:00:00`);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
    return Math.round((e - s) / 86400000) + 1;
}

function formatDueDate(dateStr) {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
    const day = String(d.getDate()).padStart(2, '0');
    const month = d.toLocaleDateString('en-US', { month: 'short' });
    const year = d.getFullYear();
    return `(${weekday}) ${day}-${month}-${year}`;
}

function trendMeta(current, prev) {
    const delta = current - prev;
    const trend = current > prev ? 1 : current < prev ? -1 : 0;
    const pct = prev > 0 ? (delta / prev) * 100 : current > 0 ? 100 : 0;
    const text = trend > 0 ? 'Up' : trend < 0 ? 'Down' : 'Flat';
    const cls =
        trend > 0
            ? 'text-emerald-700 dark:text-emerald-300'
            : trend < 0
              ? 'text-red-700 dark:text-red-300'
              : 'text-slate-600 dark:text-slate-300';
    return { delta, trend, pct, text, cls };
}

function focusDiffMeta(diff) {
    const text = diff > 0 ? 'Above' : diff < 0 ? 'Below' : 'On';
    const cls =
        diff > 0
            ? 'text-emerald-700 dark:text-emerald-300'
            : diff < 0
              ? 'text-red-700 dark:text-red-300'
              : 'text-slate-600 dark:text-slate-300';
    return { text, cls };
}

function ActionDropdown({ label, badgeCount = 0, tone = 'indigo', children }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        if (!open) return;
        const onClickOutside = (e) => {
            if (ref.current && !ref.current.contains(e.target)) setOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        return () => document.removeEventListener('mousedown', onClickOutside);
    }, [open]);

    const btnTone =
        tone === 'sky'
            ? 'bg-sky-600 hover:bg-sky-700 text-white'
            : 'bg-indigo-600 hover:bg-indigo-700 text-white';

    return (
        <div className="relative" ref={ref}>
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-semibold shadow-2xs transition ${btnTone}`}
            >
                <span>{label}</span>
                {badgeCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                        {badgeCount}
                    </span>
                )}
                <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {open && (
                <div
                    onClick={() => setOpen(false)}
                    className="absolute right-0 sm:left-0 mt-1.5 w-56 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-40"
                >
                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Actions
                    </div>
                    {children}
                </div>
            )}
        </div>
    );
}

function ModalShell({ open, onClose, title, maxWidth = 'max-w-2xl', children, footer }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
            <div
                className={`relative z-10 w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden`}
            >
                <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-stone-100 dark:hover:bg-slate-800 transition"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <div className="p-5 overflow-y-auto flex-1">{children}</div>
                {footer && (
                    <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/60 flex justify-end gap-2">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

const selectCls =
    'h-9 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

export default function MainBoard({
    branches = [],
    products = [],
    monthlyReport: initialMonthlyReport = { months: [], rows: [] },
    rangeCompare: initialRangeCompare = null,
    focusChart: initialFocusChart = { labels: [], actual: [], focus: [] },
    stockoutReport: initialStockoutReport = { range: {}, rows: [] },
    jobs4Dm = 0,
    jobs4Br = 0,
    permissions = {},
    defaults = {},
}) {
    // Shared branch & metric for Monthly Actual Sale + Date Range Compare
    const [monthlyBranchId, setMonthlyBranchId] = useState('');
    const [reportMetric, setReportMetric] = useState('qty');
    const [monthlyMonths, setMonthlyMonths] = useState(defaults.monthly_months || 6);
    const [monthlyReport, setMonthlyReport] = useState(initialMonthlyReport);
    const [loadingMonthly, setLoadingMonthly] = useState(false);

    // Date Range Compare state
    const [saleRangeFrom, setSaleRangeFrom] = useState(defaults.sale_range_from || '');
    const [saleRangeTo, setSaleRangeTo] = useState(defaults.sale_range_to || '');
    const [saleCompareMode, setSaleCompareMode] = useState(defaults.sale_compare_mode || 'last_month');
    const [saleCompareFrom, setSaleCompareFrom] = useState('');
    const [saleCompareTo, setSaleCompareTo] = useState('');
    const [rangeCompare, setRangeCompare] = useState(initialRangeCompare);
    const [loadingRange, setLoadingRange] = useState(false);
    const [rangeManualOpen, setRangeManualOpen] = useState(false);

    // Focus vs Actual Line Chart state
    const [focusBranchId, setFocusBranchId] = useState('');
    const [focusMetric, setFocusMetric] = useState('qty');
    const [focusFrom, setFocusFrom] = useState(defaults.focus_chart_from || '');
    const [focusTo, setFocusTo] = useState(defaults.focus_chart_to || '');
    const [focusSeries, setFocusSeries] = useState(initialFocusChart);
    const [loadingFocus, setLoadingFocus] = useState(false);
    const chartContainerRef = useRef(null);
    const chartInstanceRef = useRef(null);

    // Stock-out Monthly Report state
    const [stockoutBranchId, setStockoutBranchId] = useState('');
    const [stockoutMonth, setStockoutMonth] = useState(defaults.stockout_month || '');
    const [stockoutReport, setStockoutReport] = useState(initialStockoutReport);
    const [loadingStockout, setLoadingStockout] = useState(false);

    // Product Matrix Search
    const [shapeSearch, setShapeSearch] = useState('');

    // Product Summary Modal
    const [summaryModalOpen, setSummaryModalOpen] = useState(false);
    const [summaryProductId, setSummaryProductId] = useState(null);
    const [productSummary, setProductSummary] = useState(null);
    const [loadingSummary, setLoadingSummary] = useState(false);
    const [remarkInput, setRemarkInput] = useState('');
    const [savingRemark, setSavingRemark] = useState(false);

    // Add Branch PSI Product Modal
    const [addPsiModalOpen, setAddPsiModalOpen] = useState(false);
    const [addPsiTarget, setAddPsiTarget] = useState({ productId: null, branchId: null, productName: '', branchName: '' });
    const [addPsiRemark, setAddPsiRemark] = useState('');
    const [savingAddPsi, setSavingAddPsi] = useState(false);

    // Branch Action Modal + Order History Modal
    const [branchActionOpen, setBranchActionOpen] = useState(false);
    const [branchActionTarget, setBranchActionTarget] = useState({
        productId: null,
        branchId: null,
        productName: '',
        branchName: '',
    });
    const [branchOrderCount, setBranchOrderCount] = useState(0);
    const [branchOrders, setBranchOrders] = useState([]);
    const [loadingBranchOrders, setLoadingBranchOrders] = useState(false);
    const [orderHistoryOpen, setOrderHistoryOpen] = useState(false);

    // Track first mount to avoid redundant initial fetches
    const monthlyMounted = useRef(false);
    const rangeMounted = useRef(false);
    const focusMounted = useRef(false);
    const stockoutMounted = useRef(false);

    // Fetch Monthly Actual Sale when branch or months changes
    useEffect(() => {
        if (!monthlyMounted.current) {
            monthlyMounted.current = true;
            return;
        }
        let cancelled = false;
        setLoadingMonthly(true);
        axios
            .get('/psi/mainboard/monthly-report', {
                params: {
                    branch_id: monthlyBranchId || undefined,
                    months: monthlyMonths,
                },
            })
            .then((res) => {
                if (!cancelled) setMonthlyReport(res.data || { months: [], rows: [] });
            })
            .catch(() => {
                if (!cancelled) toast.error('Failed to load monthly sales report.');
            })
            .finally(() => {
                if (!cancelled) setLoadingMonthly(false);
            });
        return () => {
            cancelled = true;
        };
    }, [monthlyBranchId, monthlyMonths]);

    // Fetch Date Range Compare when inputs change
    useEffect(() => {
        if (!rangeMounted.current) {
            rangeMounted.current = true;
            return;
        }
        if (!saleRangeFrom || !saleRangeTo) {
            setRangeCompare(null);
            return;
        }
        if (saleCompareMode === 'custom' && (!saleCompareFrom || !saleCompareTo)) {
            return;
        }
        let cancelled = false;
        setLoadingRange(true);
        axios
            .get('/psi/mainboard/range-compare', {
                params: {
                    from: saleRangeFrom,
                    to: saleRangeTo,
                    branch_id: monthlyBranchId || undefined,
                    compare_mode: saleCompareMode,
                    compare_from: saleCompareMode === 'custom' ? saleCompareFrom : undefined,
                    compare_to: saleCompareMode === 'custom' ? saleCompareTo : undefined,
                },
            })
            .then((res) => {
                if (!cancelled) setRangeCompare(res.data?.rangeCompare ?? null);
            })
            .catch(() => {
                if (!cancelled) toast.error('Failed to load date range comparison.');
            })
            .finally(() => {
                if (!cancelled) setLoadingRange(false);
            });
        return () => {
            cancelled = true;
        };
    }, [monthlyBranchId, saleRangeFrom, saleRangeTo, saleCompareMode, saleCompareFrom, saleCompareTo]);

    // Fetch Focus vs Actual Chart data
    useEffect(() => {
        if (!focusMounted.current) {
            focusMounted.current = true;
            return;
        }
        if (!focusFrom || !focusTo) {
            setFocusSeries({ labels: [], actual: [], focus: [] });
            return;
        }
        let cancelled = false;
        setLoadingFocus(true);
        axios
            .get('/psi/mainboard/focus-chart', {
                params: {
                    from: focusFrom,
                    to: focusTo,
                    branch_id: focusBranchId || undefined,
                    metric: focusMetric,
                },
            })
            .then((res) => {
                if (!cancelled) {
                    setFocusSeries(res.data || { labels: [], actual: [], focus: [] });
                }
            })
            .catch(() => {
                if (!cancelled) toast.error('Failed to load Focus vs Actual chart.');
            })
            .finally(() => {
                if (!cancelled) setLoadingFocus(false);
            });
        return () => {
            cancelled = true;
        };
    }, [focusFrom, focusTo, focusBranchId, focusMetric]);

    // Render / update ApexCharts line chart
    useEffect(() => {
        if (!chartContainerRef.current) return;
        const decimals = metricDecimals(focusMetric);
        const fmt = (val) => {
            const num = Number(val ?? 0);
            return Number.isFinite(num) ? num.toFixed(decimals) : '0';
        };

        const isDark = document.documentElement.classList.contains('dark');
        const options = {
            chart: {
                type: 'line',
                height: 340,
                toolbar: { show: true },
                background: 'transparent',
                foreColor: isDark ? '#cbd5e1' : '#475569',
            },
            theme: { mode: isDark ? 'dark' : 'light' },
            stroke: { curve: 'smooth', width: 3 },
            dataLabels: { enabled: false },
            series: [
                { name: 'Actual', data: focusSeries?.actual || [] },
                { name: 'Focus (per-day)', data: focusSeries?.focus || [] },
            ],
            colors: ['#2563eb', '#f59e0b'],
            xaxis: { categories: focusSeries?.labels || [] },
            yaxis: { labels: { formatter: fmt } },
            tooltip: { y: { formatter: fmt } },
            legend: { position: 'top' },
            grid: {
                borderColor: isDark ? '#334155' : '#e2e8f0',
                strokeDashArray: 4,
            },
        };

        if (chartInstanceRef.current) {
            chartInstanceRef.current.destroy();
            chartInstanceRef.current = null;
        }
        const chart = new ApexCharts(chartContainerRef.current, options);
        chart.render();
        chartInstanceRef.current = chart;

        return () => {
            if (chartInstanceRef.current) {
                chartInstanceRef.current.destroy();
                chartInstanceRef.current = null;
            }
        };
    }, [focusSeries, focusMetric]);

    // Fetch Stock-out Monthly Report
    useEffect(() => {
        if (!stockoutMounted.current) {
            stockoutMounted.current = true;
            return;
        }
        if (!stockoutMonth) return;
        let cancelled = false;
        setLoadingStockout(true);
        axios
            .get('/psi/mainboard/stockout-report', {
                params: {
                    month: stockoutMonth,
                    branch_id: stockoutBranchId || undefined,
                },
            })
            .then((res) => {
                if (!cancelled) setStockoutReport(res.data || { range: {}, rows: [] });
            })
            .catch(() => {
                if (!cancelled) toast.error('Failed to load stock-out report.');
            })
            .finally(() => {
                if (!cancelled) setLoadingStockout(false);
            });
        return () => {
            cancelled = true;
        };
    }, [stockoutMonth, stockoutBranchId]);

    // Computed Monthly Actual Sale metrics
    const monthlyComputed = useMemo(() => {
        const months = monthlyReport?.months || [];
        const rows = monthlyReport?.rows || [];
        const decimals = metricDecimals(reportMetric);
        const label = metricLabel(reportMetric);
        const monthLabelByKey = {};
        months.forEach((m) => {
            monthLabelByKey[m.key] = m.label;
        });

        const monthKeys = months.map((m) => m.key);
        const currentKey = monthKeys.length > 0 ? monthKeys[monthKeys.length - 1] : null;
        const prevKey = monthKeys.length >= 2 ? monthKeys[monthKeys.length - 2] : null;
        const focusDays = daysInYearMonth(currentKey);

        const totalsByMonth = {};
        monthKeys.forEach((k) => {
            totalsByMonth[k] = 0;
        });
        let totalFocus = 0;

        const computedRows = rows.map((row) => {
            const weight = Number(row.weight || 0);
            const focusQty = Number(row.focus_qty || 0);
            const values = {};
            let maxKey = null;
            let minKey = null;
            let maxAmt = null;
            let minAmt = null;

            monthKeys.forEach((k) => {
                const amt = calcMetric(row.sales?.[k] || 0, weight, reportMetric);
                values[k] = amt;
                totalsByMonth[k] += amt;
                if (maxAmt === null || amt > maxAmt) {
                    maxAmt = amt;
                    maxKey = k;
                }
                if (minAmt === null || amt < minAmt) {
                    minAmt = amt;
                    minKey = k;
                }
            });

            const focusAmount = calcMetric(focusQty * Math.max(0, focusDays), weight, reportMetric);
            totalFocus += focusAmount;

            const current = currentKey ? values[currentKey] || 0 : 0;
            const prev = prevKey ? values[prevKey] || 0 : 0;
            const trend = trendMeta(current, prev);
            const focusDiff = current - focusAmount;
            const focusMeta = focusDiffMeta(focusDiff);

            return {
                product: row.product || '-',
                values,
                maxKey,
                minKey,
                maxAmt: maxAmt ?? 0,
                minAmt: minAmt ?? 0,
                focusAmount,
                current,
                prev,
                trend,
                focusDiff,
                focusMeta,
            };
        });

        let totalMaxKey = null;
        let totalMinKey = null;
        let totalMaxAmt = null;
        let totalMinAmt = null;
        monthKeys.forEach((k) => {
            const amt = totalsByMonth[k] || 0;
            if (totalMaxAmt === null || amt > totalMaxAmt) {
                totalMaxAmt = amt;
                totalMaxKey = k;
            }
            if (totalMinAmt === null || amt < totalMinAmt) {
                totalMinAmt = amt;
                totalMinKey = k;
            }
        });

        const totalCurrent = currentKey ? totalsByMonth[currentKey] || 0 : 0;
        const totalPrev = prevKey ? totalsByMonth[prevKey] || 0 : 0;
        const totalTrend = trendMeta(totalCurrent, totalPrev);
        const totalFocusDiff = totalCurrent - totalFocus;
        const totalFocusMeta = focusDiffMeta(totalFocusDiff);

        return {
            months,
            monthLabelByKey,
            decimals,
            label,
            totalsByMonth,
            totalFocus,
            totalMaxKey,
            totalMinKey,
            totalMaxAmt: totalMaxAmt ?? 0,
            totalMinAmt: totalMinAmt ?? 0,
            totalCurrent,
            totalPrev,
            totalTrend,
            totalFocusDiff,
            totalFocusMeta,
            rows: computedRows,
        };
    }, [monthlyReport, reportMetric]);

    // Computed Date Range Compare metrics
    const rangeComputed = useMemo(() => {
        if (!rangeCompare) return null;
        const decimals = metricDecimals(reportMetric);
        const label = metricLabel(reportMetric);
        const daysA = rangeDaysCount(rangeCompare.rangeA?.from, rangeCompare.rangeA?.to);
        const daysB = rangeDaysCount(rangeCompare.rangeB?.from, rangeCompare.rangeB?.to);

        let totalA = 0;
        let totalB = 0;
        let totalFocusA = 0;
        let totalFocusB = 0;

        const computedRows = (rangeCompare.rows || []).map((row) => {
            const weight = Number(row.weight || 0);
            const focusQty = Number(row.focus_qty || 0);
            const a = calcMetric(row.a || 0, weight, reportMetric);
            const b = calcMetric(row.b || 0, weight, reportMetric);
            const focusA = calcMetric(focusQty * Math.max(0, daysA), weight, reportMetric);
            const focusB = calcMetric(focusQty * Math.max(0, daysB), weight, reportMetric);
            const aFocusDiff = a - focusA;
            const aFocusMeta = focusDiffMeta(aFocusDiff);
            const trend = trendMeta(a, b);

            totalA += a;
            totalB += b;
            totalFocusA += focusA;
            totalFocusB += focusB;

            return {
                product: row.product || '-',
                a,
                b,
                focusA,
                focusB,
                aFocusDiff,
                aFocusMeta,
                trend,
            };
        });

        const totalTrend = trendMeta(totalA, totalB);
        const totalAFocusDiff = totalA - totalFocusA;
        const totalAFocusMeta = focusDiffMeta(totalAFocusDiff);

        return {
            rangeA: rangeCompare.rangeA,
            rangeB: rangeCompare.rangeB,
            decimals,
            label,
            totalA,
            totalB,
            totalFocusA,
            totalFocusB,
            totalTrend,
            totalAFocusDiff,
            totalAFocusMeta,
            rows: computedRows,
        };
    }, [rangeCompare, reportMetric]);

    // Computed Stock-out Totals
    const stockoutTotals = useMemo(() => {
        const rows = stockoutReport?.rows || [];
        return rows.reduce(
            (acc, r) => {
                acc.opening += Number(r.opening || 0);
                acc.refill += Number(r.refill || 0);
                acc.sale += Number(r.sale || 0);
                acc.closing += Number(r.closing || 0);
                acc.zero_days += Number(r.zero_days || 0);
                acc.loss_index += Number(r.loss_index || 0);
                return acc;
            },
            { opening: 0, refill: 0, sale: 0, closing: 0, zero_days: 0, loss_index: 0 }
        );
    }, [stockoutReport]);

    // Filtered Product Matrix rows
    const filteredProducts = useMemo(() => {
        const q = shapeSearch.trim().toLowerCase();
        if (!q) return products;
        return products.filter((p) => String(p.shape || '').toLowerCase().includes(q));
    }, [products, shapeSearch]);

    // Handlers for Modals
    const openProductSummary = useCallback(async (product) => {
        setSummaryProductId(product.id);
        setSummaryModalOpen(true);
        setLoadingSummary(true);
        setRemarkInput('');
        try {
            const res = await axios.get(`/psi/mainboard/product-summary/${product.id}`);
            setProductSummary(res.data?.summary || null);
        } catch {
            toast.error('Failed to load product summary.');
            setProductSummary(null);
        } finally {
            setLoadingSummary(false);
        }
    }, []);

    const handleUpdateRemark = async (e) => {
        e.preventDefault();
        if (!summaryProductId || !remarkInput.trim()) return;
        setSavingRemark(true);
        try {
            const res = await axios.patch(`/psi/mainboard/products/${summaryProductId}/remark`, {
                remark: remarkInput.trim(),
            });
            toast.success(res.data?.message || 'Remark updated.');
            setProductSummary((prev) => (prev ? { ...prev, remark: res.data?.remark ?? remarkInput.trim() } : prev));
            setRemarkInput('');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update remark.');
        } finally {
            setSavingRemark(false);
        }
    };

    const openBranchAction = useCallback(async (product, branch) => {
        setBranchActionTarget({
            productId: product.id,
            branchId: branch.id,
            productName: product.shape,
            branchName: branch.name,
        });
        setBranchOrderCount(0);
        setBranchOrders([]);
        setBranchActionOpen(true);
        setLoadingBranchOrders(true);
        try {
            const res = await axios.get('/psi/mainboard/branch-product-orders', {
                params: { product_id: product.id, branch_id: branch.id },
            });
            setBranchOrderCount(res.data?.order_count || 0);
            setBranchOrders(res.data?.orders || []);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not load branch product orders.');
        } finally {
            setLoadingBranchOrders(false);
        }
    }, []);

    const openAddBranchPsi = useCallback((product, branch) => {
        setAddPsiTarget({
            productId: product.id,
            branchId: branch.id,
            productName: product.shape,
            branchName: branch.name,
        });
        setAddPsiRemark('');
        setAddPsiModalOpen(true);
    }, []);

    const handleCreateBranchPsi = async (e) => {
        e.preventDefault();
        if (!addPsiRemark.trim()) {
            toast.error('Please enter a remark.');
            return;
        }
        setSavingAddPsi(true);
        try {
            const res = await axios.post('/psi/mainboard/branch-products', {
                product_id: addPsiTarget.productId,
                branch_id: addPsiTarget.branchId,
                remark: addPsiRemark.trim(),
            });
            toast.success(res.data?.message || 'Product added to branch PSI.');
            setAddPsiModalOpen(false);
            router.reload({ only: ['products'], preserveScroll: true });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to add product to branch PSI.');
        } finally {
            setSavingAddPsi(false);
        }
    };

    const stockoutExportUrl = useMemo(() => {
        const params = new URLSearchParams();
        if (stockoutMonth) params.set('month', stockoutMonth);
        if (stockoutBranchId) params.set('branch_id', stockoutBranchId);
        return `/psi/mainboard/stockout-export?${params.toString()}`;
    }, [stockoutMonth, stockoutBranchId]);

    return (
        <AppLayout
            title="PSI Mainboard"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                            PSI Mainboard
                        </h1>
                        <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 shrink-0">
                            <Package className="w-3 h-3" />
                            {products.length} products
                        </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Monthly sales, date range comparisons, focus trends, stock-out analysis &amp; branch matrix
                    </p>
                </div>
            }
            actions={
                <div className="flex flex-wrap items-center gap-2">
                    <Link
                        href="/psi/create/product"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition"
                    >
                        <PlusSquare className="w-3.5 h-3.5" />
                        <span>New PSI Product</span>
                    </Link>
                    <Link
                        href="/psi/report"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-2xs transition"
                    >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Report</span>
                    </Link>

                    {permissions.isMarketing && (
                        <ActionDropdown label="Digital Marketing" badgeCount={jobs4Dm} tone="indigo">
                            <Link
                                href="/psi/product/shooting"
                                className="flex items-center justify-between px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                <span>ဓာတ်ပုံရိုက်ရန်</span>
                                {jobs4Dm > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                                        {jobs4Dm}
                                    </span>
                                )}
                            </Link>
                        </ActionDropdown>
                    )}

                    {permissions.isBranchSupervisor && (
                        <ActionDropdown label="Branch Operation" badgeCount={jobs4Br} tone="sky">
                            <Link
                                href="/psi/product/orders?stus=8"
                                className="flex items-center justify-between px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                <span>Receiving</span>
                                {jobs4Br > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                                        {jobs4Br}
                                    </span>
                                )}
                            </Link>
                        </ActionDropdown>
                    )}

                    {permissions.isInventory && (
                        <ActionDropdown label="Inventory" tone="sky">
                            <Link
                                href="/psi/product/orders?stus=5"
                                className="block px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                To Register
                            </Link>
                            <Link
                                href="/psi/product/orders?stus=6"
                                className="block px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                Processing in Registration
                            </Link>
                        </ActionDropdown>
                    )}

                    <Link
                        href="/psi/product/daily-sale"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-2xs transition"
                    >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Daily Sale</span>
                    </Link>
                </div>
            }
        >
            <div className="space-y-6 pb-10">
                {/* 1. Monthly Actual Sale */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="p-4 sm:p-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-stone-100 dark:border-slate-800">
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                    Monthly Actual Sale
                                </h2>
                                {loadingMonthly && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Last {monthlyMonths} months by product
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="flex items-center gap-1.5">
                                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Branch</label>
                                <select
                                    value={monthlyBranchId}
                                    onChange={(e) => setMonthlyBranchId(e.target.value)}
                                    className={`${selectCls} w-44 sm:w-52`}
                                >
                                    <option value="">All branches</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Metric</label>
                                <select
                                    value={reportMetric}
                                    onChange={(e) => setReportMetric(e.target.value)}
                                    className={`${selectCls} w-36`}
                                >
                                    <option value="qty">Quantity</option>
                                    <option value="grams">Total grams</option>
                                    <option value="index">Index</option>
                                </select>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Months</label>
                                <select
                                    value={monthlyMonths}
                                    onChange={(e) => setMonthlyMonths(Number(e.target.value))}
                                    className={`${selectCls} w-20`}
                                >
                                    {[3, 6, 9, 12].map((n) => (
                                        <option key={n} value={n}>
                                            {n}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="px-4 sm:px-5 py-3">
                        <details className="rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-800/40">
                            <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 select-none">
                                အသုံးပြုပုံ (Manual)
                            </summary>
                            <div className="px-4 pb-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed">
                                <div>
                                    <span className="font-semibold">Branch Filter</span> — “All branches” ဆိုရင် ဆိုင်ခွဲအားလုံးရဲ့ sale ကိုပေါင်းပြမယ်။ ဆိုင်ခွဲတစ်ခုရွေးရင် အဲဒီ branch ရဲ့ sale ပဲပြမယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Metric</span> — Quantity / Total grams / Index ကိုရွေးပြီး ဇယားထဲက amount တွေကို အဲဒီ metric အတိုင်းတွက်ပြပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Months Filter</span> — နောက်ဆုံး ဘယ်နှစ်လ (3/6/9/12) ကိုပြမလဲ ရွေးနိုင်ပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Column (Months)</span> — လက်ရှိလမှ နောက်ဆုံး{' '}
                                    <span className="font-semibold">{monthlyMonths} လ</span> အတွင်း Product တစ်ခုချင်းစီရဲ့ Monthly Actual Sale ကိုပြထားပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">အရောင်အလင်းပြ (Highlight)</span> — အစိမ်းနု cell က အဲဒီ Product အတွက် “အမြင့်ဆုံး (Highest)” လ ဖြစ်ပါတယ်။ အနီနု cell က “အနိမ့်ဆုံး (Lowest)” လ ဖြစ်ပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Highest / Lowest</span> — ဘယ်လမှာ အများဆုံး/အနည်းဆုံးဖြစ်လဲ + amount ကို အကွက်အခြားအဖြစ် ပြထားပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Focus</span> — Product ရဲ့ Focus Qty (သတ်မှတ်ထားတဲ့ focus) ကို Metric အလိုက်တွက်ပြထားပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Current (Situation)</span> — လက်ရှိလ sale ကိုပြပြီး၊ အရင်လနဲ့ယှဉ်ပြီး{' '}
                                    <span className="font-semibold">Up / Down / Flat</span> + % ပြထားပါတယ်။
                                </div>
                                <div>
                                    <span className="font-semibold">Current vs Focus</span> — လက်ရှိလ Actual − Focus ကိုပြပြီး{' '}
                                    <span className="font-semibold">Above / Below / On focus</span> ဆိုပြီး status ပြထားပါတယ်။
                                </div>
                            </div>
                        </details>
                    </div>

                    <div className="overflow-auto max-h-[60vh]">
                        <table className="min-w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="sticky top-0 z-10 text-xs uppercase bg-stone-50/95 backdrop-blur dark:bg-slate-800/95 dark:text-slate-300">
                                <tr className="divide-x divide-stone-200 dark:divide-slate-700">
                                    <th className="px-4 py-3 font-semibold">Product</th>
                                    {monthlyComputed.months.map((m) => (
                                        <th key={m.key} className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                                            {m.label}
                                        </th>
                                    ))}
                                    <th className="px-3 py-3 font-semibold whitespace-nowrap">
                                        Focus ({monthlyComputed.label})
                                    </th>
                                    <th className="px-3 py-3 font-semibold whitespace-nowrap">Highest</th>
                                    <th className="px-3 py-3 font-semibold whitespace-nowrap">Lowest</th>
                                    <th className="px-3 py-3 font-semibold whitespace-nowrap">Current</th>
                                    <th className="px-3 py-3 font-semibold whitespace-nowrap">Current vs Focus</th>
                                </tr>
                                <tr className="divide-x divide-stone-200 dark:divide-slate-700 bg-white/80 dark:bg-slate-900/70 border-y border-stone-200 dark:border-slate-700">
                                    <th className="px-4 py-2 font-semibold text-slate-900 dark:text-white">
                                        Grand Total
                                    </th>
                                    {monthlyComputed.months.map((m) => {
                                        const amt = monthlyComputed.totalsByMonth[m.key] || 0;
                                        const cellCls =
                                            m.key === monthlyComputed.totalMaxKey
                                                ? 'bg-emerald-50 dark:bg-emerald-900/20'
                                                : m.key === monthlyComputed.totalMinKey
                                                  ? 'bg-red-50 dark:bg-red-900/20'
                                                  : '';
                                        return (
                                            <th key={m.key} className={`px-3 py-2 text-right tabular-nums ${cellCls}`}>
                                                {formatNum(amt, monthlyComputed.decimals)}
                                            </th>
                                        );
                                    })}
                                    <th className="px-3 py-2 tabular-nums">
                                        {formatNum(monthlyComputed.totalFocus, monthlyComputed.decimals)}
                                    </th>
                                    <th className="px-3 py-2 whitespace-nowrap font-normal">
                                        <span className="font-medium">
                                            {monthlyComputed.monthLabelByKey[monthlyComputed.totalMaxKey] || '-'}
                                        </span>{' '}
                                        <span className="text-slate-500 dark:text-slate-400">
                                            ({formatNum(monthlyComputed.totalMaxAmt, monthlyComputed.decimals)})
                                        </span>
                                    </th>
                                    <th className="px-3 py-2 whitespace-nowrap font-normal">
                                        <span className="font-medium">
                                            {monthlyComputed.monthLabelByKey[monthlyComputed.totalMinKey] || '-'}
                                        </span>{' '}
                                        <span className="text-slate-500 dark:text-slate-400">
                                            ({formatNum(monthlyComputed.totalMinAmt, monthlyComputed.decimals)})
                                        </span>
                                    </th>
                                    <th className="px-3 py-2 whitespace-nowrap">
                                        <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                                            {formatNum(monthlyComputed.totalCurrent, monthlyComputed.decimals)}
                                        </div>
                                        <div className={`text-xs font-normal ${monthlyComputed.totalTrend.cls}`}>
                                            {monthlyComputed.totalTrend.text} (
                                            {monthlyComputed.totalPrev > 0
                                                ? `${formatNum(monthlyComputed.totalTrend.pct, 1)}%`
                                                : monthlyComputed.totalCurrent > 0
                                                  ? '+100%'
                                                  : '0%'}
                                            )
                                        </div>
                                    </th>
                                    <th className="px-3 py-2 whitespace-nowrap">
                                        <div className={`font-semibold tabular-nums ${monthlyComputed.totalFocusMeta.cls}`}>
                                            {monthlyComputed.totalFocusDiff >= 0 ? '+' : ''}
                                            {formatNum(monthlyComputed.totalFocusDiff, monthlyComputed.decimals)}
                                        </div>
                                        <div className={`text-xs font-normal ${monthlyComputed.totalFocusMeta.cls}`}>
                                            {monthlyComputed.totalFocusMeta.text} focus
                                        </div>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {monthlyComputed.rows.length > 0 ? (
                                    monthlyComputed.rows.map((row, idx) => (
                                        <tr
                                            key={`${row.product}-${idx}`}
                                            className="bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800/60"
                                        >
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                {row.product}
                                            </td>
                                            {monthlyComputed.months.map((m) => {
                                                const cellCls =
                                                    m.key === row.maxKey
                                                        ? 'bg-emerald-50 dark:bg-emerald-900/20'
                                                        : m.key === row.minKey
                                                          ? 'bg-red-50 dark:bg-red-900/20'
                                                          : '';
                                                return (
                                                    <td
                                                        key={m.key}
                                                        className={`px-3 py-3 text-right tabular-nums ${cellCls}`}
                                                    >
                                                        {formatNum(row.values[m.key] || 0, monthlyComputed.decimals)}
                                                    </td>
                                                );
                                            })}
                                            <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                                                {formatNum(row.focusAmount, monthlyComputed.decimals)}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <span className="font-medium">
                                                    {monthlyComputed.monthLabelByKey[row.maxKey] || '-'}
                                                </span>{' '}
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    ({formatNum(row.maxAmt, monthlyComputed.decimals)})
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <span className="font-medium">
                                                    {monthlyComputed.monthLabelByKey[row.minKey] || '-'}
                                                </span>{' '}
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    ({formatNum(row.minAmt, monthlyComputed.decimals)})
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                                                    {formatNum(row.current, monthlyComputed.decimals)}
                                                </div>
                                                <div className={`text-xs ${row.trend.cls}`}>
                                                    {row.trend.text} (
                                                    {row.prev > 0
                                                        ? `${formatNum(row.trend.pct, 1)}%`
                                                        : row.current > 0
                                                          ? '+100%'
                                                          : '0%'}
                                                    )
                                                </div>
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <div className={`font-semibold tabular-nums ${row.focusMeta.cls}`}>
                                                    {row.focusDiff >= 0 ? '+' : ''}
                                                    {formatNum(row.focusDiff, monthlyComputed.decimals)}
                                                </div>
                                                <div className={`text-xs ${row.focusMeta.cls}`}>
                                                    {row.focusMeta.text} focus
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td
                                            colSpan={monthlyComputed.months.length + 6}
                                            className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                                        >
                                            No sales data for the selected period.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* 2. Date Range Compare */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="p-4 sm:p-5 border-b border-stone-100 dark:border-slate-800">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                            <div>
                                <div className="flex items-center gap-2">
                                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                        Date Range Compare
                                    </h2>
                                    {loadingRange && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
                                    <button
                                        type="button"
                                        onClick={() => setRangeManualOpen(true)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition"
                                    >
                                        <Info className="w-3.5 h-3.5" />
                                        <span>အသုံးပြုပုံ</span>
                                    </button>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Compare actual sale totals by product
                                </p>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                        Branch
                                    </label>
                                    <select
                                        value={monthlyBranchId}
                                        onChange={(e) => setMonthlyBranchId(e.target.value)}
                                        className={`${selectCls} w-full`}
                                    >
                                        <option value="">All branches</option>
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                        Range A
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <input
                                            type="date"
                                            value={saleRangeFrom}
                                            onChange={(e) => setSaleRangeFrom(e.target.value)}
                                            className={`${selectCls} w-full`}
                                        />
                                        <input
                                            type="date"
                                            value={saleRangeTo}
                                            onChange={(e) => setSaleRangeTo(e.target.value)}
                                            className={`${selectCls} w-full`}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                        Compare
                                    </label>
                                    <select
                                        value={saleCompareMode}
                                        onChange={(e) => setSaleCompareMode(e.target.value)}
                                        className={`${selectCls} w-full`}
                                    >
                                        <option value="last_month">Last month (same days)</option>
                                        <option value="prev">Previous period</option>
                                        <option value="custom">Custom range</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                        Metric
                                    </label>
                                    <select
                                        value={reportMetric}
                                        onChange={(e) => setReportMetric(e.target.value)}
                                        className={`${selectCls} w-full`}
                                    >
                                        <option value="qty">Quantity</option>
                                        <option value="grams">Total grams</option>
                                        <option value="index">Index</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        {saleCompareMode === 'custom' && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Range B:</span>
                                <input
                                    type="date"
                                    value={saleCompareFrom}
                                    onChange={(e) => setSaleCompareFrom(e.target.value)}
                                    className={selectCls}
                                />
                                <span className="text-xs text-slate-400">→</span>
                                <input
                                    type="date"
                                    value={saleCompareTo}
                                    onChange={(e) => setSaleCompareTo(e.target.value)}
                                    className={selectCls}
                                />
                            </div>
                        )}

                        <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                            <span>
                                Tip: Default Range A = last 7 days. Default compare = last month (same days). Focus A/B = focus per-day × days.
                            </span>
                            {rangeComputed && (
                                <span className="text-slate-700 dark:text-slate-200">
                                    <span className="font-semibold">Range A:</span> {rangeComputed.rangeA?.from} →{' '}
                                    {rangeComputed.rangeA?.to}
                                    <span className="mx-2 text-slate-300 dark:text-slate-600">|</span>
                                    <span className="font-semibold">Range B:</span> {rangeComputed.rangeB?.from} →{' '}
                                    {rangeComputed.rangeB?.to}
                                </span>
                            )}
                        </div>
                    </div>

                    {rangeComputed ? (
                        <div className="overflow-auto max-h-[60vh]">
                            <table className="min-w-full text-sm text-left text-slate-700 dark:text-slate-200">
                                <thead className="sticky top-0 z-10 text-xs uppercase bg-stone-50/95 backdrop-blur dark:bg-slate-800/95 dark:text-slate-300">
                                    <tr className="divide-x divide-stone-200 dark:divide-slate-700">
                                        <th className="px-4 py-3 font-semibold">Product</th>
                                        <th className="px-3 py-3 font-semibold whitespace-nowrap">
                                            Focus A ({rangeComputed.label})
                                        </th>
                                        <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                                            Range A
                                        </th>
                                        <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                                            A vs Focus
                                        </th>
                                        <th className="px-3 py-3 font-semibold whitespace-nowrap">
                                            Focus B ({rangeComputed.label})
                                        </th>
                                        <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                                            Range B
                                        </th>
                                        <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Δ</th>
                                        <th className="px-3 py-3 font-semibold whitespace-nowrap">Situation</th>
                                    </tr>
                                    <tr className="divide-x divide-stone-200 dark:divide-slate-700 bg-white/80 dark:bg-slate-900/70 border-y border-stone-200 dark:border-slate-700">
                                        <th className="px-4 py-2 font-semibold text-slate-900 dark:text-white">
                                            Grand Total
                                        </th>
                                        <th className="px-3 py-2 tabular-nums">
                                            {formatNum(rangeComputed.totalFocusA, rangeComputed.decimals)}
                                        </th>
                                        <th className="px-3 py-2 text-right tabular-nums">
                                            {formatNum(rangeComputed.totalA, rangeComputed.decimals)}
                                        </th>
                                        <th
                                            className={`px-3 py-2 text-right tabular-nums ${rangeComputed.totalAFocusMeta.cls}`}
                                        >
                                            {rangeComputed.totalAFocusDiff >= 0 ? '+' : ''}
                                            {formatNum(rangeComputed.totalAFocusDiff, rangeComputed.decimals)}
                                        </th>
                                        <th className="px-3 py-2 tabular-nums">
                                            {formatNum(rangeComputed.totalFocusB, rangeComputed.decimals)}
                                        </th>
                                        <th className="px-3 py-2 text-right tabular-nums">
                                            {formatNum(rangeComputed.totalB, rangeComputed.decimals)}
                                        </th>
                                        <th
                                            className={`px-3 py-2 text-right tabular-nums ${rangeComputed.totalTrend.cls}`}
                                        >
                                            {rangeComputed.totalTrend.delta >= 0 ? '+' : ''}
                                            {formatNum(rangeComputed.totalTrend.delta, rangeComputed.decimals)}
                                        </th>
                                        <th className="px-3 py-2 whitespace-nowrap">
                                            <span className={`font-semibold ${rangeComputed.totalTrend.cls}`}>
                                                {rangeComputed.totalTrend.text}
                                            </span>{' '}
                                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                                                ({formatNum(rangeComputed.totalTrend.pct, 1)}%)
                                            </span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                    {rangeComputed.rows.map((row, idx) => (
                                        <tr
                                            key={`${row.product}-${idx}`}
                                            className="bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800/60"
                                        >
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                {row.product}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                                                {formatNum(row.focusA, rangeComputed.decimals)}
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums">
                                                {formatNum(row.a, rangeComputed.decimals)}
                                            </td>
                                            <td
                                                className={`px-3 py-3 text-right tabular-nums ${row.aFocusMeta.cls}`}
                                            >
                                                {row.aFocusDiff >= 0 ? '+' : ''}
                                                {formatNum(row.aFocusDiff, rangeComputed.decimals)}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                                                {formatNum(row.focusB, rangeComputed.decimals)}
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums">
                                                {formatNum(row.b, rangeComputed.decimals)}
                                            </td>
                                            <td className={`px-3 py-3 text-right tabular-nums ${row.trend.cls}`}>
                                                {row.trend.delta >= 0 ? '+' : ''}
                                                {formatNum(row.trend.delta, rangeComputed.decimals)}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <span className={`font-semibold ${row.trend.cls}`}>
                                                    {row.trend.text}
                                                </span>{' '}
                                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                                    ({formatNum(row.trend.pct, 1)}%)
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                            Select Range A to see comparison.
                        </div>
                    )}
                </section>

                {/* 3. Focus vs Actual (Line Chart) */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-stone-100 dark:border-slate-800">
                        <div>
                            <div className="flex items-center gap-2">
                                <TrendingUp className="w-4 h-4 text-indigo-500" />
                                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                    Focus vs Actual (Line Chart)
                                </h2>
                                {loadingFocus && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Custom date range (default: current month)
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    Branch
                                </label>
                                <select
                                    value={focusBranchId}
                                    onChange={(e) => setFocusBranchId(e.target.value)}
                                    className={`${selectCls} w-full`}
                                >
                                    <option value="">All branches</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    Metric
                                </label>
                                <select
                                    value={focusMetric}
                                    onChange={(e) => setFocusMetric(e.target.value)}
                                    className={`${selectCls} w-full`}
                                >
                                    <option value="qty">Quantity</option>
                                    <option value="grams">Total grams</option>
                                    <option value="index">Index</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    From
                                </label>
                                <input
                                    type="date"
                                    value={focusFrom}
                                    onChange={(e) => setFocusFrom(e.target.value)}
                                    className={`${selectCls} w-full`}
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    To
                                </label>
                                <input
                                    type="date"
                                    value={focusTo}
                                    onChange={(e) => setFocusTo(e.target.value)}
                                    className={`${selectCls} w-full`}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="p-4 sm:p-5">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Daily totals</span>
                            {loadingFocus && (
                                <span className="text-xs text-slate-400">Loading chart…</span>
                            )}
                        </div>
                        <div ref={chartContainerRef} />
                    </div>
                </section>

                {/* 4. Stock-out Monthly Report */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-stone-100 dark:border-slate-800">
                        <div>
                            <div className="flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 text-amber-500" />
                                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                    Stock-out Monthly Report
                                </h2>
                                {loadingStockout && <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {stockoutReport?.range?.from || ''} → {stockoutReport?.range?.to || ''}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-end gap-2.5">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    Branch
                                </label>
                                <select
                                    value={stockoutBranchId}
                                    onChange={(e) => setStockoutBranchId(e.target.value)}
                                    className={`${selectCls} w-44`}
                                >
                                    <option value="">All branches</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                    Month
                                </label>
                                <input
                                    type="month"
                                    value={stockoutMonth}
                                    onChange={(e) => setStockoutMonth(e.target.value)}
                                    className={selectCls}
                                />
                            </div>

                            <a
                                href={stockoutExportUrl}
                                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span>Export Excel</span>
                            </a>
                        </div>
                    </div>

                    <div className="overflow-auto max-h-[60vh]">
                        <table className="min-w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="sticky top-0 z-10 text-xs uppercase bg-stone-50/95 backdrop-blur dark:bg-slate-800/95 dark:text-slate-300">
                                <tr className="divide-x divide-stone-200 dark:divide-slate-700">
                                    <th className="px-4 py-3 font-semibold">Product</th>
                                    <th className="px-4 py-3 font-semibold">Remark</th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Opening</th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Refill</th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Sales</th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Closing</th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">
                                        0-stock days
                                    </th>
                                    <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Loss index</th>
                                    <th className="px-4 py-3 font-semibold whitespace-nowrap">0-stock intervals</th>
                                </tr>
                                <tr className="divide-x divide-stone-200 dark:divide-slate-700 bg-white/80 dark:bg-slate-900/70 border-y border-stone-200 dark:border-slate-700">
                                    <th className="px-4 py-2 font-semibold text-slate-900 dark:text-white">
                                        Grand Total
                                    </th>
                                    <th className="px-4 py-2" />
                                    <th className="px-3 py-2 text-right tabular-nums">
                                        {formatNum(stockoutTotals.opening, 0)}
                                    </th>
                                    <th className="px-3 py-2 text-right tabular-nums">
                                        {formatNum(stockoutTotals.refill, 0)}
                                    </th>
                                    <th className="px-3 py-2 text-right tabular-nums">
                                        {formatNum(stockoutTotals.sale, 0)}
                                    </th>
                                    <th className="px-3 py-2 text-right tabular-nums">
                                        {formatNum(stockoutTotals.closing, 0)}
                                    </th>
                                    <th className="px-3 py-2 text-right tabular-nums">{stockoutTotals.zero_days}</th>
                                    <th className="px-3 py-2 text-right tabular-nums">
                                        {formatNum(stockoutTotals.loss_index, 2)}
                                    </th>
                                    <th className="px-4 py-2">-</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {(stockoutReport?.rows || []).length > 0 ? (
                                    stockoutReport.rows.map((r, idx) => {
                                        const intervals = Array.isArray(r.zero_intervals) ? r.zero_intervals : [];
                                        const zeroDays = Number(r.zero_days || 0);
                                        const lossIndex = Number(r.loss_index || 0);
                                        return (
                                            <tr
                                                key={`${r.product}-${idx}`}
                                                className="bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800/60"
                                            >
                                                <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                    {r.product || '-'}
                                                </td>
                                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                                                    {r.remark || ''}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    {formatNum(r.opening, 0)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    {formatNum(r.refill, 0)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    {formatNum(r.sale, 0)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    {formatNum(r.closing, 0)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    <span
                                                        className={`font-semibold ${
                                                            zeroDays > 0
                                                                ? 'text-red-700 dark:text-red-300'
                                                                : 'text-slate-700 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        {zeroDays}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">
                                                    <span
                                                        className={`font-semibold ${
                                                            lossIndex > 0
                                                                ? 'text-red-700 dark:text-red-300'
                                                                : 'text-slate-700 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        {formatNum(lossIndex, 2)}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                                    {intervals.length > 0 ? intervals.join(' | ') : '-'}
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td
                                            colSpan={9}
                                            className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                                        >
                                            No data for selected month.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* 5. Branch Product Matrix (Sticky Table) */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-100 dark:border-slate-800">
                        <div>
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                Branch PSI Product Matrix
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Click product image for summary · Click branch cell to manage focus, sales &amp; orders
                            </p>
                        </div>

                        <div className="relative w-full sm:w-72">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={shapeSearch}
                                onChange={(e) => setShapeSearch(e.target.value)}
                                placeholder="Search for items..."
                                className="w-full h-9 pl-8 pr-8 rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                            {shapeSearch && (
                                <button
                                    type="button"
                                    onClick={() => setShapeSearch('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="overflow-auto max-h-[75vh]">
                        <table className="min-w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="sticky top-0 z-10 text-xs text-slate-700 uppercase bg-stone-50/95 backdrop-blur dark:bg-slate-800/95 dark:text-slate-300">
                                <tr className="divide-x divide-stone-200 dark:divide-slate-700">
                                    <th className="w-36 min-w-[144px] px-4 py-3 font-semibold">
                                        <span className="sr-only">Image</span>
                                    </th>
                                    <th className="px-4 py-3 font-semibold">Product</th>
                                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Weight/g</th>
                                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Size</th>
                                    {branches.map((branch) => (
                                        <th
                                            key={branch.id}
                                            className="px-4 py-3 font-semibold text-center whitespace-nowrap"
                                        >
                                            {branch.name}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {filteredProducts.length > 0 ? (
                                    filteredProducts.map((product) => (
                                        <tr
                                            key={product.id}
                                            className="bg-white odd:bg-stone-50/50 dark:bg-slate-900 dark:odd:bg-slate-900/60 hover:bg-stone-100/70 dark:hover:bg-slate-800/60"
                                        >
                                            <td className="w-36 min-w-[144px] p-3">
                                                <button
                                                    type="button"
                                                    onClick={() => openProductSummary(product)}
                                                    className="block w-28 min-w-[112px] rounded-lg overflow-hidden border border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800 hover:ring-2 hover:ring-indigo-500/40 transition cursor-help"
                                                    title="View product summary"
                                                >
                                                    <img
                                                        src={product.image ? `/storage/${product.image}` : ''}
                                                        alt={product.shape || 'product'}
                                                        className="block w-28 min-w-[112px] h-auto max-h-32 object-cover"
                                                    />
                                                </button>
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                {product.shape}
                                            </td>
                                            <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                                                {product.weight}
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                {product.length} {product.uom}
                                            </td>
                                            {branches.map((branch) => {
                                                const isAssigned = Number(product[`index${branch.id}`] || 0) > 0;
                                                const statusName = product[`status${branch.id}`];
                                                const statusColor = product[`color${branch.id}`];
                                                return (
                                                    <td
                                                        key={branch.id}
                                                        className="px-3 py-3 font-semibold text-center text-slate-900 dark:text-white"
                                                    >
                                                        {isAssigned ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openBranchAction(product, branch)}
                                                                className="inline-flex flex-col items-center justify-center gap-1 px-2 py-1.5 rounded-lg hover:bg-stone-200/70 dark:hover:bg-slate-700/60 transition"
                                                            >
                                                                {statusName ? (
                                                                    <>
                                                                        <span
                                                                            className="w-6 h-6 rounded-full border border-black/10"
                                                                            style={{ background: statusColor }}
                                                                        />
                                                                        <span className="text-[11px] font-medium whitespace-nowrap">
                                                                            {statusName}
                                                                        </span>
                                                                    </>
                                                                ) : (
                                                                    <BadgeCheck className="w-6 h-6 text-emerald-500" />
                                                                )}
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => openAddBranchPsi(product, branch)}
                                                                className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                                                title={`Add ${product.shape} to ${branch.name}`}
                                                            >
                                                                <X className="w-5 h-5" />
                                                            </button>
                                                        )}
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td
                                            colSpan={branches.length + 4}
                                            className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                                        >
                                            No matching products found.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>

            {/* Range Report Manual Modal */}
            <ModalShell
                open={rangeManualOpen}
                onClose={() => setRangeManualOpen(false)}
                title="Range Report Manual (အသုံးပြုပုံ)"
                maxWidth="max-w-xl"
                footer={
                    <button
                        type="button"
                        onClick={() => setRangeManualOpen(false)}
                        className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        Close
                    </button>
                }
            >
                <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    <div>
                        <div className="font-semibold">Default Setting (ပုံမှန်)</div>
                        <div className="mt-1">
                            Range A = လက်ရှိနေ့အပါအဝင် နောက်ဆုံး <span className="font-semibold">၇ ရက်</span> (ဥပမာ: Today နှင့် အရင် ၆ ရက်)
                        </div>
                        <div>
                            Compare = <span className="font-semibold">Last month (same days)</span> (ဥပမာ: Jan 14–20 ကို Dec 14–20 နဲ့ ယှဉ်မယ်)
                        </div>
                    </div>
                    <div>
                        <div className="font-semibold">How to Use</div>
                        <ol className="list-decimal pl-5 space-y-1 mt-1">
                            <li>Branch ကို “All branches” (စုစုပေါင်း) သို့မဟုတ် Branch တစ်ခုရွေးပါ</li>
                            <li>Range A ကို ရက်ကွက် (date range) ရွေးပါ</li>
                            <li>Metric (Quantity / grams / index) ကိုရွေးပါ</li>
                            <li>
                                Compare ကို ရွေးပါ:
                                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                                    <div>- Last month (same days): အဲဒီ range ကို လွန်ခဲ့တဲ့လတူညီတဲ့နေ့တွေကိုယှဉ်</div>
                                    <div>- Previous period: Range A မတိုင်ခင် အလျားတူကာလကိုယှဉ်</div>
                                    <div>- Custom range: Range B ကိုကိုယ်တိုင်ရွေး</div>
                                </div>
                            </li>
                        </ol>
                    </div>
                    <div>
                        <div className="font-semibold">Table Meaning</div>
                        <div className="mt-1">
                            <span className="font-semibold">Range A</span> = ရွေးထားတဲ့ကာလအတွင်း total sale (Metric အလိုက်) ၊{' '}
                            <span className="font-semibold">Range B</span> = ယှဉ်လို့ရတဲ့ကာလ total sale (Metric အလိုက်)
                        </div>
                        <div>
                            <span className="font-semibold">Focus A</span> / <span className="font-semibold">Focus B</span> = Focus qty (per-day) × Range days ကို Metric အလိုက်တွက်ပြထားတာပါ
                        </div>
                        <div>
                            <span className="font-semibold">A vs Focus</span> = Range A − Focus A
                        </div>
                        <div>
                            <span className="font-semibold">Δ</span> = Range A − Range B ၊{' '}
                            <span className="font-semibold">Situation</span> = Up/Down/Flat + %
                        </div>
                    </div>
                </div>
            </ModalShell>

            {/* Product Summary Modal */}
            <ModalShell
                open={summaryModalOpen}
                onClose={() => setSummaryModalOpen(false)}
                title={productSummary?.detail || 'Product Summary'}
                maxWidth="max-w-3xl"
            >
                {loadingSummary ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
                        <span>Loading product summary...</span>
                    </div>
                ) : productSummary ? (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="text-base font-medium text-teal-600 dark:text-teal-400">
                                {productSummary.remark || '-'}
                            </div>
                            <Link
                                href={`/psi/edit/product?selected=${summaryProductId}`}
                                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
                            >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit Product</span>
                            </Link>
                        </div>

                        {permissions.isAGM && (
                            <form onSubmit={handleUpdateRemark} className="flex gap-2">
                                <input
                                    type="text"
                                    value={remarkInput}
                                    onChange={(e) => setRemarkInput(e.target.value)}
                                    placeholder="Update product remark..."
                                    className="flex-1 h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                />
                                <button
                                    type="submit"
                                    disabled={savingRemark || !remarkInput.trim()}
                                    className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                                >
                                    {savingRemark ? 'Saving...' : 'Update'}
                                </button>
                            </form>
                        )}

                        <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-700">
                            <table className="w-full text-xs text-left text-slate-600 dark:text-slate-300">
                                <thead className="bg-stone-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 uppercase">
                                    <tr>
                                        <th className="px-4 py-2.5">Branch</th>
                                        <th className="px-4 py-2.5 text-right">Focus</th>
                                        <th className="px-4 py-2.5 text-right">Avg Sale (qty)</th>
                                        <th className="px-4 py-2.5 text-right">Balance (qty)</th>
                                        <th className="px-4 py-2.5 text-right">Stock Duration (Days)</th>
                                        <th className="px-4 py-2.5">To Order Due Date</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                    {(productSummary.branches || []).length > 0 ? (
                                        productSummary.branches.map((b, i) => (
                                            <tr
                                                key={`${b.branch_psi_product_id || i}`}
                                                className="bg-white dark:bg-slate-900 odd:bg-stone-50/40 dark:odd:bg-slate-900/60"
                                            >
                                                <td className="px-4 py-2.5 font-medium uppercase text-slate-900 dark:text-white">
                                                    {b.branch_name || '-'}
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                    {b.latest_focus_qty ?? 0}
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                    {formatNum(b.avg_sales, 0)}
                                                </td>
                                                <td className="px-4 py-2.5 text-right tabular-nums">
                                                    {formatNum(b.balance, 0)}
                                                </td>
                                                <td
                                                    className={`px-4 py-2.5 text-right tabular-nums ${
                                                        b.remaining_days !== null && b.remaining_days < 7
                                                            ? 'text-red-600 dark:text-red-400 font-bold'
                                                            : ''
                                                    }`}
                                                >
                                                    {b.remaining_days !== null ? `${b.remaining_days} days` : 'N/A'}
                                                </td>
                                                <td className="px-4 py-2.5 whitespace-nowrap">
                                                    {formatDueDate(b.due_date)}
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                                                No branch data available for this product.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {productSummary.image && (
                            <article className="relative flex flex-col justify-end px-6 pt-4 pb-6 overflow-hidden h-80 isolate rounded-2xl bg-slate-900">
                                <img
                                    src={`/storage/${productSummary.image}`}
                                    alt={productSummary.detail || 'product photo'}
                                    className="absolute inset-0 object-cover w-full h-full"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/40" />
                                <h3 className="z-10 text-2xl font-bold text-white">
                                    {productSummary.weight} <i className="text-lg font-normal">g</i>
                                </h3>
                                <div className="z-10 text-sm text-slate-300">{productSummary.detail}</div>
                            </article>
                        )}
                    </div>
                ) : (
                    <div className="py-8 text-center text-sm text-slate-500">No summary available.</div>
                )}
            </ModalShell>

            {/* Add Product to Branch PSI Modal */}
            <ModalShell
                open={addPsiModalOpen}
                onClose={() => setAddPsiModalOpen(false)}
                title="Add this Product to PSI"
                maxWidth="max-w-md"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setAddPsiModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="add-branch-psi-form"
                            disabled={savingAddPsi}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                        >
                            {savingAddPsi ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="add-branch-psi-form" onSubmit={handleCreateBranchPsi} className="space-y-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                        Product: <span className="font-semibold text-slate-800 dark:text-slate-100">{addPsiTarget.productName}</span> · Branch:{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{addPsiTarget.branchName}</span>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Remark
                        </label>
                        <input
                            type="text"
                            required
                            value={addPsiRemark}
                            onChange={(e) => setAddPsiRemark(e.target.value)}
                            placeholder="Here remark please"
                            className="w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Branch Action Modal ("Choose a function") */}
            <ModalShell
                open={branchActionOpen}
                onClose={() => setBranchActionOpen(false)}
                title={`Choose a function · ${branchActionTarget.branchName}`}
                maxWidth="max-w-sm"
                footer={
                    <button
                        type="button"
                        onClick={() => setBranchActionOpen(false)}
                        className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        Cancel
                    </button>
                }
            >
                <div className="space-y-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                        Product: <span className="font-semibold text-slate-800 dark:text-slate-100">{branchActionTarget.productName}</span>
                    </div>
                    <Link
                        href={`/psi/product/focus?brch=${branchActionTarget.branchId}&prod=${branchActionTarget.productId}`}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition"
                    >
                        <span>Product Focus</span>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                    </Link>
                    <Link
                        href={`/psi/product/focus?brch=${branchActionTarget.branchId}&prod=${branchActionTarget.productId}`}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition"
                    >
                        <span>Daily Sale</span>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                    </Link>
                    <Link
                        href={`/psi/product/price?prod=${branchActionTarget.productId}&bch=${branchActionTarget.branchId}`}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition"
                    >
                        <span>Order</span>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                    </Link>

                    {loadingBranchOrders ? (
                        <div className="pt-2 flex items-center gap-2 text-xs text-slate-400">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Checking active orders...</span>
                        </div>
                    ) : branchOrderCount > 0 ? (
                        <button
                            type="button"
                            onClick={() => setOrderHistoryOpen(true)}
                            className="w-full mt-2 inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold transition"
                        >
                            <span>Order found ({branchOrderCount})</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                    ) : null}
                </div>
            </ModalShell>

            {/* Order History Modal */}
            <ModalShell
                open={orderHistoryOpen}
                onClose={() => setOrderHistoryOpen(false)}
                title={`PSI Orders · ${branchActionTarget.productName} (${branchActionTarget.branchName})`}
                maxWidth="max-w-3xl"
                footer={
                    <button
                        type="button"
                        onClick={() => setOrderHistoryOpen(false)}
                        className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        Close
                    </button>
                }
            >
                <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                        <thead className="text-xs text-slate-700 uppercase bg-stone-50 dark:bg-slate-800 dark:text-slate-300">
                            <tr>
                                <th className="px-4 py-3">Supplier name</th>
                                <th className="px-4 py-3">အရေအတွက်</th>
                                <th className="px-4 py-3">မှာယူခဲ့သော ရက်စွဲ</th>
                                <th className="px-4 py-3">အခြေအနေ</th>
                                <th className="px-4 py-3">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {branchOrders.length > 0 ? (
                                branchOrders.map((ord) => (
                                    <tr
                                        key={ord.id}
                                        className="bg-white dark:bg-slate-900 odd:bg-stone-50/40 dark:odd:bg-slate-900/60"
                                    >
                                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                            {ord.supplier_name}
                                        </td>
                                        <td className="px-4 py-3 tabular-nums">{ord.order_qty}</td>
                                        <td className="px-4 py-3 whitespace-nowrap">{ord.created_at}</td>
                                        <td className="px-4 py-3">{ord.status_name}</td>
                                        <td className="px-4 py-3">
                                            <Link
                                                href={`/psi/product/detail/order?ord=${ord.id}&brch=${branchActionTarget.branchId}&prod=${branchActionTarget.productId}`}
                                                className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                                            >
                                                Detail
                                            </Link>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                                        There&apos;s no records yet
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </ModalShell>
        </AppLayout>
    );
}
