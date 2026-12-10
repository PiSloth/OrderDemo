import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { AppFilterPopover } from '../../Components/UI/AppFilterPopover';
import {
    Calendar,
    CheckCircle2,
    Clock,
    Edit3,
    Package,
    RefreshCw,
    Save,
    Search,
    ShoppingBag,
    X,
} from 'lucide-react';

export default function DailySale({
    products = [],
    branches = [],
    canSelectBranch = false,
    filters = {},
}) {
    const [search, setSearch] = useState(filters.search || '');
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [saleDate, setSaleDate] = useState(filters.date || new Date().toISOString().slice(0, 10));
    const [saleQty, setSaleQty] = useState('');
    const [saving, setSaving] = useState(false);

    // Sale History state inside drawer
    const [histories, setHistories] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    const activeDate = filters.date || new Date().toISOString().slice(0, 10);

    const visitWithFilters = useCallback(
        (patch) => {
            const next = { ...filters, ...patch };
            const query = {};
            Object.entries(next).forEach(([k, v]) => {
                if (v !== '' && v !== null && v !== undefined) query[k] = v;
            });
            router.get('/psi/product/daily-sale', query, {
                preserveState: true,
                replace: true,
            });
        },
        [filters]
    );

    // Debounced search sync
    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            visitWithFilters({ search });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, visitWithFilters]);

    // Escape key closes drawer
    useEffect(() => {
        if (!selectedProduct) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setSelectedProduct(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedProduct]);

    const fetchHistory = async (stockId) => {
        setLoadingHistory(true);
        try {
            const res = await axios.get(`/psi/product/daily-sale/${stockId}/history`);
            setHistories(res.data?.histories || []);
        } catch {
            setHistories([]);
        } finally {
            setLoadingHistory(false);
        }
    };

    const openProductDrawer = (product) => {
        setSelectedProduct(product);
        setSaleDate(activeDate);
        setSaleQty(product.sale_qty !== null && product.sale_qty !== undefined ? String(product.sale_qty) : '');
        fetchHistory(product.stock_id);
    };

    const handleSaveSale = async (e) => {
        e.preventDefault();
        if (!selectedProduct) return;
        if (saleQty === '' || Number(saleQty) < 0) {
            toast.error('Please enter a valid sale quantity.');
            return;
        }
        if (!saleDate) {
            toast.error('Please select a sale date.');
            return;
        }

        setSaving(true);
        try {
            const res = await axios.post('/psi/product/daily-sale', {
                stock_id: selectedProduct.stock_id,
                sale_qty: Number(saleQty),
                sale_date: saleDate,
            });

            if (res.data?.warning) {
                toast(res.data.warning, { icon: '⚠️' });
            }
            if (res.data?.calc_error) {
                toast.error(res.data.calc_error);
            }
            toast.success(res.data?.message || 'Sale quantity updated.');

            // Update drawer balance preview & refresh history + product grid
            setSelectedProduct((prev) =>
                prev
                    ? {
                          ...prev,
                          balance: res.data?.inventory_balance ?? prev.balance,
                          sale_qty: saleDate === activeDate ? Number(saleQty) : prev.sale_qty,
                      }
                    : null
            );
            fetchHistory(selectedProduct.stock_id);
            router.reload({ only: ['products'], preserveScroll: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to update sale quantity.';
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const formattedHeaderDate = useMemo(() => {
        try {
            return new Date(`${activeDate}T00:00:00`).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
            });
        } catch {
            return activeDate;
        }
    }, [activeDate]);

    const activeBranchName = useMemo(() => {
        const b = branches.find((x) => String(x.id) === String(filters.branch_id));
        return b ? b.name : '';
    }, [branches, filters.branch_id]);

    const activeFilterCount = useMemo(() => {
        let count = 0;
        if (filters.date && filters.date !== new Date().toISOString().slice(0, 10)) count++;
        if (canSelectBranch && filters.branch_id) count++;
        return count;
    }, [filters.date, filters.branch_id, canSelectBranch]);

    const totalSoldToday = useMemo(
        () => products.reduce((sum, p) => sum + Number(p.sale_qty || 0), 0),
        [products]
    );

    return (
        <AppLayout
            title="PSI Daily Sale"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                            PSI Daily Sale
                        </h1>
                        <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 shrink-0">
                            <ShoppingBag className="w-3 h-3" />
                            {totalSoldToday} sold
                        </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {formattedHeaderDate} နေ့၏ မှတ်တမ်း
                        {activeBranchName ? ` · ${activeBranchName}` : ''} · {products.length} in-stock item(s)
                    </p>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <div className="relative hidden md:block w-56 lg:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search shape, design, weight..."
                            className="w-full h-9 pl-8 pr-7 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <AppFilterPopover
                        activeCount={activeFilterCount}
                        onClear={() =>
                            visitWithFilters({
                                date: new Date().toISOString().slice(0, 10),
                                branch_id: '',
                            })
                        }
                    >
                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                    Sale Date
                                </label>
                                <input
                                    type="date"
                                    value={activeDate}
                                    onChange={(e) =>
                                        visitWithFilters({
                                            date: e.target.value || new Date().toISOString().slice(0, 10),
                                        })
                                    }
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                                />
                            </div>

                            {canSelectBranch && (
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Branch
                                    </label>
                                    <select
                                        value={filters.branch_id || ''}
                                        onChange={(e) => visitWithFilters({ branch_id: e.target.value })}
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                                    >
                                        <option value="">Default Branch</option>
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>
                    </AppFilterPopover>

                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Refresh"
                        aria-label="Refresh"
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                        onClick={() => router.reload({ only: ['products'] })}
                    >
                        Refresh
                    </AppButton>
                </div>
            }
        >
            {/* Mobile search bar */}
            <div className="md:hidden mb-4">
                <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search shape, design, weight..."
                        className="w-full h-10 pl-9 pr-8 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>

            {/* Product Photo Card Grid */}
            {products.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
                    <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                        No in-stock PSI products found
                    </h3>
                    <p className="text-xs text-slate-500">
                        Try adjusting your search or selecting a different branch / date in Filters.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {products.map((product) => {
                        const hasSale = product.sale_qty !== null && product.sale_qty !== undefined;
                        return (
                            <article
                                key={product.stock_id}
                                onClick={() => openProductDrawer(product)}
                                className="group relative flex h-60 sm:h-64 flex-col justify-end overflow-hidden rounded-2xl bg-slate-900/90 hover:cursor-pointer ring-1 ring-stone-200 dark:ring-slate-800 shadow-sm hover:shadow-lg transition"
                            >
                                {product.image ? (
                                    <img
                                        src={`/storage/${product.image}`}
                                        alt={product.detail || 'PSI Product'}
                                        loading="lazy"
                                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                    />
                                ) : (
                                    <div className="absolute inset-0 flex items-center justify-center bg-slate-800 text-slate-500">
                                        <Package className="w-10 h-10" />
                                    </div>
                                )}

                                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-900/45 to-transparent" />

                                {/* Top Badges: Stock Balance & Sold Qty */}
                                <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-900/75 text-white backdrop-blur-xs border border-white/15">
                                        Stock: {product.balance}
                                    </span>
                                    {hasSale && (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white shadow-sm">
                                            <CheckCircle2 className="w-3 h-3" />
                                            {product.sale_qty}
                                        </span>
                                    )}
                                </div>

                                {/* Bottom Info */}
                                <div className="relative z-10 p-3.5">
                                    <div className="flex items-baseline gap-1">
                                        <h3 className="text-xl font-bold text-white leading-tight">
                                            {product.weight}
                                        </h3>
                                        <span className="text-xs font-medium text-slate-300">g</span>
                                        {product.length && (
                                            <span className="ml-auto text-[11px] text-slate-300 font-medium">
                                                {product.length} {product.uom}
                                            </span>
                                        )}
                                    </div>
                                    <p className="mt-0.5 text-xs font-medium text-slate-200 line-clamp-1">
                                        {product.detail || '—'}
                                    </p>
                                    {product.design && (
                                        <p className="text-[11px] text-slate-400 line-clamp-1">{product.design}</p>
                                    )}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}

            {/* Right Slide-Over Drawer for Recording / Editing Daily Sale + Sale History */}
            {selectedProduct &&
                typeof document !== 'undefined' &&
                createPortal(
                    <>
                        <div
                            onClick={() => setSelectedProduct(null)}
                            className="fixed inset-0 !m-0 z-[1400] bg-slate-900/35 dark:bg-black/55 backdrop-blur-sm transition-opacity"
                        />
                        <aside
                            aria-label="Daily Sale Drawer"
                            className="fixed top-0 right-0 bottom-0 !m-0 z-[1410] w-full max-w-lg bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col"
                        >
                            {/* Drawer Header */}
                            <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                        Daily Sale Entry
                                    </span>
                                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                                        {selectedProduct.design ? `${selectedProduct.design} · ` : ''}
                                        {selectedProduct.detail}
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {selectedProduct.weight} g
                                        {selectedProduct.length
                                            ? ` • ${selectedProduct.length} ${selectedProduct.uom || ''}`
                                            : ''}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedProduct(null)}
                                    aria-label="Close daily sale drawer"
                                    className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:bg-stone-100 dark:text-slate-300 transition"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Drawer Body */}
                            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                                {/* Product Preview & Stock Badges */}
                                <div className="flex items-center gap-4 rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 p-3.5">
                                    {selectedProduct.image ? (
                                        <img
                                            src={`/storage/${selectedProduct.image}`}
                                            alt={selectedProduct.detail || 'Product'}
                                            className="w-20 h-20 rounded-xl object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                        />
                                    ) : (
                                        <div className="w-20 h-20 rounded-xl bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                            <Package className="w-7 h-7" />
                                        </div>
                                    )}
                                    <div className="min-w-0 space-y-2">
                                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                                            {selectedProduct.detail}
                                        </div>
                                        <div className="flex flex-wrap gap-2 text-xs">
                                            <span className="inline-flex items-center rounded-full bg-sky-100 dark:bg-sky-950/60 px-2.5 py-0.5 font-semibold text-sky-800 dark:text-sky-200">
                                                Counter: {selectedProduct.balance} qty
                                            </span>
                                            <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 font-semibold text-emerald-800 dark:text-emerald-200">
                                                Selected Day: {selectedProduct.sale_qty ?? 0} qty
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Sale Input Form */}
                                <form
                                    onSubmit={handleSaveSale}
                                    className="rounded-2xl border border-indigo-200/80 dark:border-indigo-800/70 bg-white dark:bg-slate-800/80 p-4 space-y-4"
                                >
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                <span className="inline-flex items-center gap-1">
                                                    <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                                                    Sale Date <span className="text-rose-500">*</span>
                                                </span>
                                            </label>
                                            <input
                                                type="date"
                                                required
                                                value={saleDate}
                                                onChange={(e) => setSaleDate(e.target.value)}
                                                className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Sale Quantity <span className="text-rose-500">*</span>
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                required
                                                value={saleQty}
                                                onChange={(e) => setSaleQty(e.target.value)}
                                                placeholder="Enter qty..."
                                                className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-3 py-2 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex justify-end gap-2">
                                        <AppButton
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setSelectedProduct(null)}
                                        >
                                            Cancel
                                        </AppButton>
                                        <button
                                            type="submit"
                                            disabled={saving || saleQty === ''}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 transition"
                                        >
                                            <Save className="w-3.5 h-3.5" />
                                            {saving ? 'Saving...' : 'Save Sale'}
                                        </button>
                                    </div>
                                </form>

                                {/* Sale History Table */}
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 text-indigo-500" />
                                            Sale Input History ({histories.length})
                                        </h3>
                                        <span className="text-[11px] text-slate-400">
                                            Click Edit to update a past record
                                        </span>
                                    </div>

                                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 overflow-hidden">
                                        {loadingHistory ? (
                                            <div className="py-8 text-center text-xs text-slate-400">
                                                Loading history...
                                            </div>
                                        ) : histories.length === 0 ? (
                                            <div className="py-8 text-center text-xs text-slate-400">
                                                No sale records recorded yet.
                                            </div>
                                        ) : (
                                            <div className="max-h-72 overflow-y-auto">
                                                <table className="min-w-full text-xs divide-y divide-stone-200 dark:divide-slate-700">
                                                    <thead className="sticky top-0 bg-stone-50 dark:bg-slate-900/90 text-slate-500">
                                                        <tr>
                                                            <th className="px-3.5 py-2.5 text-left font-semibold">Date</th>
                                                            <th className="px-3.5 py-2.5 text-right font-semibold">Qty</th>
                                                            <th className="px-3.5 py-2.5 text-left font-semibold">Write By</th>
                                                            <th className="px-3.5 py-2.5 text-right font-semibold">Action</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                        {histories.map((h) => (
                                                            <tr
                                                                key={h.id}
                                                                className="hover:bg-stone-50/70 dark:hover:bg-slate-800/60"
                                                            >
                                                                <td className="px-3.5 py-2.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                                                    {h.sale_date}
                                                                </td>
                                                                <td className="px-3.5 py-2.5 text-right font-bold text-emerald-700 dark:text-emerald-300">
                                                                    {h.qty}
                                                                </td>
                                                                <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                                                                    {h.user_name}
                                                                </td>
                                                                <td className="px-3.5 py-2.5 text-right">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setSaleDate(String(h.sale_date).slice(0, 10));
                                                                            setSaleQty(String(h.qty));
                                                                        }}
                                                                        className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                                                                    >
                                                                        <Edit3 className="w-3 h-3" />
                                                                        Edit
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </aside>
                    </>,
                    document.body
                )}
        </AppLayout>
    );
}
