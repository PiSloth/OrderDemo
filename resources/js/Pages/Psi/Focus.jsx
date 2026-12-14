import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ChevronRight, Plus, Save, ShoppingBag, X } from 'lucide-react';

function ModalShell({ open, onClose, title, maxWidth = 'max-w-2xl', children, footer }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;
    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
            <div className={`relative z-10 w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden`}>
                <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">{title}</h3>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800">
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <div className="p-5 overflow-y-auto flex-1">{children}</div>
                {footer && (
                    <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/60 flex justify-between items-center gap-3">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

export default function Focus({
    branchId,
    productId,
    branchName,
    photo,
    product,
    leadDay,
    pastResult = [],
    focusHistories = [],
    compareFocus = [],
}) {
    const [focusModalOpen, setFocusModalOpen] = useState(false);
    const [compareModalOpen, setCompareModalOpen] = useState(false);
    const [focusQty, setFocusQty] = useState('');
    const [savingFocus, setSavingFocus] = useState(false);

    const totalCompareFocus = useMemo(
        () => compareFocus.reduce((sum, item) => sum + Number(item.latest_focus_qty || 0), 0),
        [compareFocus]
    );

    const handleSaveFocus = async (e) => {
        e.preventDefault();
        if (!focusQty || Number(focusQty) <= 0) {
            toast.error('Focus quantity must be greater than 0.');
            return;
        }
        setSavingFocus(true);
        try {
            const res = await axios.post('/psi/product/focus', {
                branch_id: branchId,
                product_id: productId,
                focus_quantity: Number(focusQty),
            });
            if (res.data?.calc_error) toast.error(res.data.calc_error);
            toast.success(res.data?.message || 'Focus added successfully.');
            setFocusQty('');
            setCompareModalOpen(false);
            setFocusModalOpen(false);
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save focus.');
        } finally {
            setSavingFocus(false);
        }
    };

    return (
        <AppLayout
            title="Product Focus"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                        <Link href="/psi/mainboard" className="hover:text-indigo-600 underline">
                            Product Dashboard
                        </Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Focus</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                            {product?.shape_name || 'Product Focus'}
                        </h1>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                            {branchName}
                        </span>
                    </div>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <Link
                        href={`/psi/product/price?prod=${productId}&bch=${branchId}`}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition"
                    >
                        <span>Go to Order</span>
                    </Link>
                    <Link
                        href="/psi/product/daily-sale"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Daily Sale</span>
                    </Link>
                </div>
            }
        >
            <div className="space-y-6 pb-10">
                {/* Product Info Card */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs flex flex-wrap gap-5 items-start">
                    <div className="w-44 h-44 rounded-xl overflow-hidden bg-stone-100 dark:bg-slate-800 shrink-0">
                        {photo ? (
                            <img src={`/storage/${photo}`} alt={product?.shape_name} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">No photo</div>
                        )}
                    </div>
                    <div className="flex-1 min-w-[240px] space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-3.5 text-xs">
                            <div><div className="text-slate-400">Category</div><div className="font-semibold text-slate-900 dark:text-white">{product?.category_name}</div></div>
                            <div><div className="text-slate-400">Design</div><div className="font-semibold text-slate-900 dark:text-white">{product?.design_name}</div></div>
                            <div><div className="text-slate-400">Length</div><div className="font-semibold text-slate-900 dark:text-white">{product?.length} <i>{product?.uom_name}</i></div></div>
                            <div><div className="text-slate-400">Weight</div><div className="font-semibold text-slate-900 dark:text-white">{product?.weight} <i>g</i></div></div>
                            <div><div className="text-slate-400">နည်းပညာ</div><div className="font-semibold text-slate-900 dark:text-white">{product?.technique_name}</div></div>
                            <div><div className="text-slate-400">Shape</div><div className="font-semibold text-slate-900 dark:text-white">{product?.shape_name}</div></div>
                        </div>

                        <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-4 py-3 text-sm text-slate-800 dark:text-slate-200">
                            <strong>Order မှာရန်ကြာမြင့်ချိန် </strong>
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                {leadDay ? `${leadDay} ရက်အတွင်း` : 'Not found any'}
                            </span>{' '}
                            ရောင်းရနိုင်ချေရှိသော <span className="underline">တစ်ရက်၏</span> ရောင်းအားခန့်မှန်းချက်ကို တွက်ချက်ထည့်သွင်းပါ။{' '}
                            <Link
                                href={`/psi/product/price?prod=${productId}&bch=${branchId}`}
                                className="italic text-indigo-600 dark:text-indigo-400 underline text-xs font-medium ml-1"
                            >
                                Go to Order
                            </Link>
                        </div>
                    </div>
                </div>

                {/* Focus vs Result Table */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden max-w-3xl">
                    <div className="px-5 py-4 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Focus vs Actual Result</h2>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setFocusModalOpen(true)}
                                className="inline-flex items-center gap-1 h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                            >
                                <Plus className="w-3.5 h-3.5" /> Focus
                            </button>
                            <Link
                                href="/psi/product/daily-sale"
                                className="inline-flex items-center gap-1 h-8 px-3 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800"
                            >
                                <Plus className="w-3.5 h-3.5" /> Sale
                            </Link>
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                                <tr>
                                    <th className="px-5 py-3">Year</th>
                                    <th className="px-5 py-3">Month</th>
                                    <th className="px-5 py-3 text-right">Focus</th>
                                    <th className="px-5 py-3 text-right">Result</th>
                                    <th className="px-5 py-3 text-right">Diff</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {pastResult.length > 0 ? (
                                    pastResult.map((row, idx) => {
                                        const diff = Number(row.avgRealSale || 0) - Number(row.avgFocus || 0);
                                        return (
                                            <tr key={`${row.year}-${row.month}-${idx}`} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                                <td className="px-5 py-3">{row.year}</td>
                                                <td className="px-5 py-3 font-medium">{row.month}</td>
                                                <td className="px-5 py-3 text-right tabular-nums">{row.avgFocus}</td>
                                                <td className="px-5 py-3 text-right tabular-nums">{row.avgRealSale}</td>
                                                <td className={`px-5 py-3 text-right tabular-nums font-semibold ${diff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                                    {diff >= 0 ? `+${diff}` : diff}
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={5} className="px-5 py-6 text-center text-xs text-slate-400">
                                            No historical focus or sale records yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>

            {/* Focus History Modal */}
            <ModalShell
                open={focusModalOpen}
                onClose={() => setFocusModalOpen(false)}
                title="Focus History"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setCompareModalOpen(true)}
                            className="h-9 px-4 rounded-xl border border-sky-400 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-xs font-semibold"
                        >
                            Focus သတ်မှတ်ခြင်း
                        </button>
                        <button
                            type="button"
                            onClick={() => setFocusModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                            Close
                        </button>
                    </>
                }
            >
                <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                        <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Created at</th>
                                <th className="px-4 py-2.5 text-right">Quantity</th>
                                <th className="px-4 py-2.5">Created by</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {focusHistories.length > 0 ? (
                                focusHistories.map((h) => (
                                    <tr key={h.id}>
                                        <td className="px-4 py-2.5 font-medium">{h.created_at}</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{h.qty}</td>
                                        <td className="px-4 py-2.5">{h.user_name}</td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={3} className="px-4 py-6 text-center text-xs text-slate-400">
                                        There&apos;s no records yet
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </ModalShell>

            {/* Compare Focus & Set New Focus Modal */}
            <ModalShell
                open={compareModalOpen}
                onClose={() => setCompareModalOpen(false)}
                title={`'${product?.shape_name || ''}' အတွက် အခြား အရောင်းခန့်မှန်းချက်များ`}
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setCompareModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                            Cancel
                        </button>
                        <form onSubmit={handleSaveFocus} className="flex items-center gap-2">
                            <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                required
                                value={focusQty}
                                onChange={(e) => setFocusQty(e.target.value)}
                                placeholder={`Focus for ${product?.weight} g (per/day)`}
                                className="h-9 w-52 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                            />
                            <button
                                type="submit"
                                disabled={savingFocus}
                                className="inline-flex items-center gap-1 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                            >
                                <Save className="w-3.5 h-3.5" />
                                {savingFocus ? 'Saving...' : 'Save'}
                            </button>
                        </form>
                    </>
                }
            >
                <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                        <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Product</th>
                                <th className="px-4 py-2.5 text-right">Gram</th>
                                <th className="px-4 py-2.5 text-right">Focus Qty</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {compareFocus.length > 0 ? (
                                compareFocus.map((c, idx) => (
                                    <tr key={`${c.pId}-${idx}`}>
                                        <td className="px-4 py-2.5 font-medium">{product?.shape_name}</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{c.weight} g</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{c.latest_focus_qty ?? 0}</td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={3} className="px-4 py-6 text-center text-xs text-slate-400">
                                        There&apos;s no records yet
                                    </td>
                                </tr>
                            )}
                            <tr className="bg-stone-50/70 dark:bg-slate-800/50 font-semibold">
                                <td colSpan={2} className="px-4 py-2.5 text-right text-xs">
                                    {branchName} အတွက် စုစုပေါင်းခန့်မှန်းထားသော ရောင်းအား
                                </td>
                                <td className="px-4 py-2.5 text-right tabular-nums">
                                    {totalCompareFocus} <small className="font-normal">pcs/day</small>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </ModalShell>
        </AppLayout>
    );
}
