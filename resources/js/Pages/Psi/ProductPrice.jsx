import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import {
    ArrowDownToLine,
    ArrowUpFromLine,
    ChevronRight,
    Edit3,
    Plus,
    PlusSquare,
    Save,
    ShoppingCart,
    X,
} from 'lucide-react';

function convertGramToKpy(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '0';
    const totalKyat = num / 16.606;
    const kyat = Math.floor(totalKyat);
    const resultKyat = kyat > 0 ? `${kyat} ကျပ် ` : '';
    const totalPae = (totalKyat - kyat) * 16;
    const pae = Math.floor(totalPae);
    const resultPae = pae > 0 ? `${pae} ပဲ ` : '';
    const totalYawe = (totalPae - pae) * 8;
    const yawe = Math.round(totalYawe * 100) / 100;
    const resultYawe = yawe > 0 ? `${yawe} ရွေး` : '';
    return `${resultKyat}${resultPae}${resultYawe}`.trim() || '0';
}

function errMsg(err, fallback) {
    return err?.response?.data?.message || Object.values(err?.response?.data?.errors || {}).flat()[0] || fallback;
}

function ModalShell({ open, onClose, title, maxWidth = 'max-w-lg', children, footer }) {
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
                    <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/60 flex justify-end gap-2">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

const inputCls =
    'w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

export default function ProductPrice({
    productId,
    branchId,
    branchName,
    photo,
    product,
    stockInfo,
    initialLeadDay,
    lastFocus,
    productLeadDay,
    psiOrders = [],
    productSuppliers = [],
    branchStock = [],
    suppliers = [],
    canIsAGM = false,
}) {
    const [safetyDayInput, setSafetyDayInput] = useState('');
    const [leadDayInput, setLeadDayInput] = useState('');
    const [displayQtyInput, setDisplayQtyInput] = useState('');
    const [savingInline, setSavingInline] = useState('');

    // Modals
    const [supplierModalOpen, setSupplierModalOpen] = useState(false);
    const [supplierForm, setSupplierForm] = useState({
        supplier_id: '',
        youktwat: '',
        youktwat_in_kpy: '',
        laukkha: '',
        lead_day: '',
        product_remark: '',
        remark: '',
    });
    const [savingSupplier, setSavingSupplier] = useState(false);

    const [reorderModalOpen, setReorderModalOpen] = useState(false);
    const [reorderForm, setReorderForm] = useState({ safty_day: '', display_qty: '' });
    const [savingReorder, setSavingReorder] = useState(false);

    const [adjustModal, setAdjustModal] = useState({ open: false, type: 'in' });
    const [adjustForm, setAdjustForm] = useState({ adjust_qty: '', adjust_remark: '' });
    const [savingAdjust, setSavingAdjust] = useState(false);

    const [orderModal, setOrderModal] = useState({ open: false, psi_price_id: null, supplierName: '' });
    const [orderQty, setOrderQty] = useState('');
    const [savingOrder, setSavingOrder] = useState(false);

    const reload = () => router.reload({ preserveScroll: true });

    const openAddSupplier = () => {
        setSupplierForm({
            supplier_id: '',
            youktwat: '',
            youktwat_in_kpy: '',
            laukkha: '',
            lead_day: '',
            product_remark: '',
            remark: '',
        });
        setSupplierModalOpen(true);
    };

    const openEditSupplier = (ps) => {
        setSupplierForm({
            supplier_id: String(ps.supplier_id || ''),
            youktwat: ps.youktwat !== null && ps.youktwat !== undefined ? String(ps.youktwat) : '',
            youktwat_in_kpy: ps.youktwat_in_kpy || '',
            laukkha: ps.laukkha !== null && ps.laukkha !== undefined ? String(ps.laukkha) : '',
            lead_day: ps.lead_day !== null && ps.lead_day !== undefined ? String(ps.lead_day) : '',
            product_remark: ps.product_remark || '',
            remark: ps.remark || '',
        });
        setSupplierModalOpen(true);
    };

    const handleSaveSupplier = async (e) => {
        e.preventDefault();
        setSavingSupplier(true);
        try {
            const res = await axios.post('/psi/product/price/supplier-price', {
                product_id: productId,
                ...supplierForm,
            });
            toast.success(res.data?.message || 'Supplier price saved.');
            setSupplierModalOpen(false);
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to save supplier price.'));
        } finally {
            setSavingSupplier(false);
        }
    };

    const handleSaveSafetyDay = async () => {
        if (safetyDayInput === '') return;
        setSavingInline('safety');
        try {
            const res = await axios.post('/psi/product/price/reorder-point', {
                product_id: productId,
                branch_id: branchId,
                safty_day: Number(safetyDayInput),
            });
            if (res.data?.warning) toast(res.data.warning, { icon: '⚠️' });
            toast.success(res.data?.message || 'Safety day updated.');
            setSafetyDayInput('');
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to update safety day.'));
        } finally {
            setSavingInline('');
        }
    };

    const handleSaveLeadDay = async () => {
        if (leadDayInput === '') return;
        setSavingInline('lead');
        try {
            const res = await axios.post('/psi/product/price/lead-day', {
                product_id: productId,
                branch_id: branchId,
                branch_lead_day: Number(leadDayInput),
            });
            toast.success(res.data?.message || 'Branch lead day updated.');
            setLeadDayInput('');
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to update lead day.'));
        } finally {
            setSavingInline('');
        }
    };

    const handleSaveDisplayQty = async () => {
        if (displayQtyInput === '') return;
        setSavingInline('display');
        try {
            const res = await axios.post('/psi/product/price/reorder-point', {
                product_id: productId,
                branch_id: branchId,
                display_qty: Number(displayQtyInput),
            });
            if (res.data?.warning) toast(res.data.warning, { icon: '⚠️' });
            toast.success(res.data?.message || 'Display qty updated.');
            setDisplayQtyInput('');
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to update display qty.'));
        } finally {
            setSavingInline('');
        }
    };

    const handleCreateReorderPoint = async (e) => {
        e.preventDefault();
        setSavingReorder(true);
        try {
            const res = await axios.post('/psi/product/price/reorder-point', {
                product_id: productId,
                branch_id: branchId,
                safty_day: reorderForm.safty_day !== '' ? Number(reorderForm.safty_day) : null,
                display_qty: reorderForm.display_qty !== '' ? Number(reorderForm.display_qty) : null,
                check_supplier: true,
            });
            if (res.data?.warning) toast(res.data.warning, { icon: '⚠️' });
            toast.success(res.data?.message || 'Reorder point created.');
            setReorderModalOpen(false);
            setReorderForm({ safty_day: '', display_qty: '' });
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to create reorder point.'));
        } finally {
            setSavingReorder(false);
        }
    };

    const handleAdjustStock = async (e) => {
        e.preventDefault();
        setSavingAdjust(true);
        try {
            const res = await axios.post('/psi/product/price/adjust-stock', {
                product_id: productId,
                branch_id: branchId,
                type: adjustModal.type,
                adjust_qty: Number(adjustForm.adjust_qty),
                adjust_remark: adjustForm.adjust_remark,
            });
            toast.success(res.data?.message || 'Stock adjusted.');
            setAdjustModal({ open: false, type: 'in' });
            setAdjustForm({ adjust_qty: '', adjust_remark: '' });
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to adjust stock.'));
        } finally {
            setSavingAdjust(false);
        }
    };

    const handleCreateOrder = async (e) => {
        e.preventDefault();
        setSavingOrder(true);
        try {
            const res = await axios.post('/psi/product/price/order', {
                product_id: productId,
                branch_id: branchId,
                psi_price_id: orderModal.psi_price_id,
                order_qty: Number(orderQty),
            });
            if (res.data?.info) toast(res.data.info, { icon: 'ℹ️' });
            toast.success(res.data?.message || 'Order created successfully.');
            setOrderModal({ open: false, psi_price_id: null, supplierName: '' });
            setOrderQty('');
            reload();
        } catch (err) {
            toast.error(errMsg(err, 'Failed to create order.'));
        } finally {
            setSavingOrder(false);
        }
    };

    const rp = stockInfo?.reorderPoint;

    return (
        <AppLayout
            title="Stock Balance & Order"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                        <Link href="/psi/mainboard" className="hover:text-indigo-600 underline">
                            Product Dashboard
                        </Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <Link href={`/psi/product/focus?prod=${productId}&brch=${branchId}`} className="hover:text-indigo-600 underline">
                            Focus
                        </Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Safety Point &amp; Order</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                            {product?.shape_name || 'PSI Product'}
                        </h1>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                            {branchName}
                        </span>
                    </div>
                </div>
            }
            actions={
                <button
                    type="button"
                    onClick={openAddSupplier}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition"
                >
                    <PlusSquare className="w-3.5 h-3.5" />
                    <span>Add Supplier</span>
                </button>
            }
        >
            <div className="space-y-6 pb-10">
                {/* Branch Switcher */}
                <div className="flex flex-wrap gap-2">
                    {branchStock.map((b) => {
                        const active = Number(branchId) === Number(b.branch_id);
                        return (
                            <Link
                                key={b.branch_id}
                                href={`/psi/product/price?prod=${productId}&bch=${b.branch_id}`}
                                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                                    active
                                        ? 'bg-sky-600 border-sky-600 text-white shadow-2xs'
                                        : 'bg-white dark:bg-slate-900 border-stone-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800'
                                }`}
                            >
                                {b.name}
                            </Link>
                        );
                    })}
                </div>

                {/* Product Summary + Reorder Point Calculation */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                    <div className="xl:col-span-4 rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs flex flex-col sm:flex-row xl:flex-col gap-4">
                        <div className="w-full sm:w-44 xl:w-full h-52 rounded-xl overflow-hidden bg-stone-100 dark:bg-slate-800 shrink-0">
                            {photo ? (
                                <img src={`/storage/${photo}`} alt={product?.shape_name} className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">No photo</div>
                            )}
                        </div>
                        <div className="flex-1 space-y-2 text-xs">
                            <div className="font-semibold text-sm text-slate-900 dark:text-white">{product?.shape_name}</div>
                            <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-3 space-y-1.5">
                                <div className="flex justify-between"><span className="font-semibold text-slate-500">Category</span><span>{product?.category_name}</span></div>
                                <div className="flex justify-between"><span className="font-semibold text-slate-500">Design</span><span>{product?.design_name}</span></div>
                                <div className="flex justify-between"><span className="font-semibold text-slate-500">Length</span><span>{product?.length} <i>{product?.uom_name}</i></span></div>
                                <div className="flex justify-between"><span className="font-semibold text-slate-500">Weight</span><span>{product?.weight} <i>g</i></span></div>
                                <div className="flex justify-between"><span className="font-semibold text-slate-500">နည်းပညာ</span><span>{product?.technique_name}</span></div>
                            </div>
                        </div>
                    </div>

                    <div className="xl:col-span-8 rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                        <div className="px-5 py-4 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Reorder Point တွက်ချက်ခြင်း</h2>
                            {!rp && (
                                <button
                                    type="button"
                                    onClick={() => setReorderModalOpen(true)}
                                    className="h-8 px-3 rounded-xl border border-pink-400 text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 text-xs font-semibold transition"
                                >
                                    Create Reorder Point
                                </button>
                            )}
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                                <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                                    <tr>
                                        <th className="px-5 py-3">Desc</th>
                                        <th className="px-5 py-3">Qty</th>
                                        <th className="px-5 py-3">Input / Note</th>
                                        <th className="px-5 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                    <tr>
                                        <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">လက်ကျန် အရေအတွက်</td>
                                        <td className="px-5 py-3.5 font-semibold tabular-nums">{stockInfo?.inventory_balance ?? 0}</td>
                                        <td className="px-5 py-3.5 text-xs text-slate-400">Inventory Adjustment</td>
                                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                            {rp ? (
                                                <div className="inline-flex gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setAdjustForm({ adjust_qty: '', adjust_remark: '' });
                                                            setAdjustModal({ open: true, type: 'in' });
                                                        }}
                                                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-semibold"
                                                    >
                                                        <ArrowDownToLine className="w-3.5 h-3.5" /> In
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setAdjustForm({ adjust_qty: '', adjust_remark: '' });
                                                            setAdjustModal({ open: true, type: 'out' });
                                                        }}
                                                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-semibold"
                                                    >
                                                        <ArrowUpFromLine className="w-3.5 h-3.5" /> Out
                                                    </button>
                                                </div>
                                            ) : (
                                                <span className="text-xs text-slate-400">Create reorder point first</span>
                                            )}
                                        </td>
                                    </tr>

                                    {rp && (
                                        <>
                                            <tr>
                                                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">အရံချန်ထားရမည့် အချိန်</td>
                                                <td className="px-5 py-3.5 tabular-nums">{rp.safty_day}</td>
                                                <td className="px-5 py-3.5">
                                                    <input
                                                        type="number"
                                                        value={safetyDayInput}
                                                        onChange={(e) => setSafetyDayInput(e.target.value)}
                                                        placeholder="Update safety day"
                                                        className={`${inputCls} max-w-[180px]`}
                                                    />
                                                </td>
                                                <td className="px-5 py-3.5 text-right">
                                                    <button
                                                        type="button"
                                                        disabled={savingInline === 'safety' || safetyDayInput === ''}
                                                        onClick={handleSaveSafetyDay}
                                                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 disabled:opacity-40 text-xs font-semibold"
                                                    >
                                                        <Save className="w-3.5 h-3.5" /> Save
                                                    </button>
                                                </td>
                                            </tr>

                                            {canIsAGM && (
                                                <tr>
                                                    <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">Branch Lead Day (Deliver Day)</td>
                                                    <td className="px-5 py-3.5 tabular-nums">{initialLeadDay ?? '-'}</td>
                                                    <td className="px-5 py-3.5">
                                                        <input
                                                            type="number"
                                                            value={leadDayInput}
                                                            onChange={(e) => setLeadDayInput(e.target.value)}
                                                            placeholder="Branch lead day"
                                                            className={`${inputCls} max-w-[180px]`}
                                                        />
                                                    </td>
                                                    <td className="px-5 py-3.5 text-right">
                                                        <button
                                                            type="button"
                                                            disabled={savingInline === 'lead' || leadDayInput === ''}
                                                            onClick={handleSaveLeadDay}
                                                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 disabled:opacity-40 text-xs font-semibold"
                                                        >
                                                            <Save className="w-3.5 h-3.5" /> Save
                                                        </button>
                                                    </td>
                                                </tr>
                                            )}

                                            <tr>
                                                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">Display Qty</td>
                                                <td className="px-5 py-3.5 tabular-nums">{rp.display_qty ?? 0}</td>
                                                <td className="px-5 py-3.5">
                                                    <input
                                                        type="number"
                                                        value={displayQtyInput}
                                                        onChange={(e) => setDisplayQtyInput(e.target.value)}
                                                        placeholder="Update display qty"
                                                        className={`${inputCls} max-w-[180px]`}
                                                    />
                                                </td>
                                                <td className="px-5 py-3.5 text-right">
                                                    <button
                                                        type="button"
                                                        disabled={savingInline === 'display' || displayQtyInput === ''}
                                                        onClick={handleSaveDisplayQty}
                                                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 disabled:opacity-40 text-xs font-semibold"
                                                    >
                                                        <Save className="w-3.5 h-3.5" /> Save
                                                    </button>
                                                </td>
                                            </tr>

                                            <tr>
                                                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">အရောင်း ခန့်မှန်းအရေအတွက်</td>
                                                <td className="px-5 py-3.5 tabular-nums">{lastFocus}</td>
                                                <td colSpan={2} />
                                            </tr>

                                            <tr>
                                                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">Order စတင်မှာရတော့မည့် အနည်းဆုံးအမှတ်</td>
                                                <td className="px-5 py-3.5 font-bold tabular-nums">{rp.min_order_point}</td>
                                                <td colSpan={2} className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                                                    (Safety Day {rp.safty_day} + Lead Day {productLeadDay}) × Focus {lastFocus} + Display Qty {rp.display_qty}
                                                </td>
                                            </tr>

                                            <tr>
                                                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">Order တင်ရန် နောက်ဆုံးရက်</td>
                                                <td className="px-5 py-3.5 whitespace-nowrap">{rp.reorder_due_date}</td>
                                                <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">Diff - {rp.diff_days} days</td>
                                                <td className="px-5 py-3.5 text-right">
                                                    <div className="inline-flex flex-col items-end gap-1">
                                                        <span
                                                            className="px-3 py-1.5 rounded-xl text-sm font-bold"
                                                            style={{
                                                                background: rp.status_color,
                                                                color: rp.status_id >= 3 ? '#ffffff' : '#0f172a',
                                                            }}
                                                        >
                                                            {rp.status_name} / Loss {rp.loss_sale} qty
                                                        </span>
                                                        <span className="text-xs text-slate-500 dark:text-slate-400">
                                                            Index = {rp.index}
                                                        </span>
                                                    </div>
                                                </td>
                                            </tr>
                                        </>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Recent Orders */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="px-5 py-4 border-b border-stone-100 dark:border-slate-800">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                            လတ်တလော Order မှာယူထားသောစာရင်းများ
                        </h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                                <tr>
                                    <th className="px-5 py-3">Supplier name</th>
                                    <th className="px-5 py-3">အရေအတွက်</th>
                                    <th className="px-5 py-3">မှာယူခဲ့သော ရက်စွဲ</th>
                                    <th className="px-5 py-3">အခြေအနေ</th>
                                    <th className="px-5 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {psiOrders.length > 0 ? (
                                    psiOrders.map((ord) => (
                                        <tr key={ord.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white">{ord.supplier_name}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ord.order_qty}</td>
                                            <td className="px-5 py-3.5 whitespace-nowrap">{ord.created_at}</td>
                                            <td className="px-5 py-3.5">{ord.status_name}</td>
                                            <td className="px-5 py-3.5 text-right">
                                                <Link
                                                    href={`/psi/product/detail/order?ord=${ord.id}&brch=${branchId}&prod=${productId}`}
                                                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold text-xs"
                                                >
                                                    Detail
                                                </Link>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={5} className="px-5 py-6 text-center text-xs text-slate-400">
                                            There&apos;s no records yet
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* Available Suppliers */}
                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="px-5 py-4 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                            Order မှာယူနိုင်သော Supplier များ
                        </h2>
                        <button
                            type="button"
                            onClick={openAddSupplier}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                        >
                            <Plus className="w-3.5 h-3.5" /> Add another supplier
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                                <tr>
                                    <th className="px-5 py-3">Supplier name</th>
                                    <th className="px-5 py-3">အလျော့တွက်</th>
                                    <th className="px-5 py-3">အလျော့တွက် မြန်မာချိန်</th>
                                    <th className="px-5 py-3">လက်ခ</th>
                                    <th className="px-5 py-3">ကြာချိန်</th>
                                    <th className="px-5 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                                {productSuppliers.length > 0 ? (
                                    productSuppliers.map((ps) => (
                                        <tr key={ps.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white">{ps.supplier_name}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ps.youktwat} g</td>
                                            <td className="px-5 py-3.5">{ps.youktwat_in_kpy}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ps.laukkha}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ps.lead_day} d</td>
                                            <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditSupplier(ps)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold"
                                                >
                                                    <Edit3 className="w-3 h-3" /> Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setOrderQty('');
                                                        setOrderModal({
                                                            open: true,
                                                            psi_price_id: ps.psi_price_id,
                                                            supplierName: ps.supplier_name,
                                                        });
                                                    }}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-semibold"
                                                >
                                                    <ShoppingCart className="w-3 h-3" /> Order
                                                </button>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="px-5 py-6 text-center text-xs text-slate-400">
                                            No suppliers configured yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>

            {/* Supplier Form Modal */}
            <ModalShell
                open={supplierModalOpen}
                onClose={() => setSupplierModalOpen(false)}
                title="Supplier Form"
                maxWidth="max-w-lg"
                footer={
                    <>
                        <button type="button" onClick={() => setSupplierModalOpen(false)} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Cancel
                        </button>
                        <button type="submit" form="supplier-price-form" disabled={savingSupplier} className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold">
                            {savingSupplier ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="supplier-price-form" onSubmit={handleSaveSupplier} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Supplier *</label>
                        <select
                            required
                            value={supplierForm.supplier_id}
                            onChange={(e) => setSupplierForm((p) => ({ ...p, supplier_id: e.target.value }))}
                            className={inputCls}
                        >
                            <option value="">Select a Supplier</option>
                            {suppliers.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">အလျော့တွက် / Gram *</label>
                        <input
                            type="number"
                            step="0.01"
                            required
                            value={supplierForm.youktwat}
                            onChange={(e) => {
                                const val = e.target.value;
                                setSupplierForm((p) => ({
                                    ...p,
                                    youktwat: val,
                                    youktwat_in_kpy: convertGramToKpy(val),
                                }));
                            }}
                            placeholder="gram"
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Auto Convert (ကျပ်ပဲရွေး)</label>
                        <input type="text" disabled value={supplierForm.youktwat_in_kpy} className={`${inputCls} opacity-75`} />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">လက်ခ *</label>
                        <input
                            type="number"
                            required
                            value={supplierForm.laukkha}
                            onChange={(e) => setSupplierForm((p) => ({ ...p, laukkha: e.target.value }))}
                            placeholder="ကျပ်"
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">ကြာချိန် / ရက် *</label>
                        <input
                            type="number"
                            required
                            value={supplierForm.lead_day}
                            onChange={(e) => setSupplierForm((p) => ({ ...p, lead_day: e.target.value }))}
                            placeholder="ကြာချိန်"
                            className={inputCls}
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Product Remark *</label>
                        <textarea
                            rows={2}
                            required
                            value={supplierForm.product_remark}
                            onChange={(e) => setSupplierForm((p) => ({ ...p, product_remark: e.target.value }))}
                            placeholder="ပစ္စည်း၏ ထူးခြားမှု မှတ်ချက်ကို ရေးပါ။"
                            className="w-full p-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Supplier Remark</label>
                        <textarea
                            rows={2}
                            value={supplierForm.remark}
                            onChange={(e) => setSupplierForm((p) => ({ ...p, remark: e.target.value }))}
                            placeholder="ပစ္စည်းအပေါ် Supplier ၏ ထူးခြားချက်ကို ရေးပါ"
                            className="w-full p-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Reorder Point Modal */}
            <ModalShell
                open={reorderModalOpen}
                onClose={() => setReorderModalOpen(false)}
                title="Reorder Point Form"
                maxWidth="max-w-sm"
                footer={
                    <>
                        <button type="button" onClick={() => setReorderModalOpen(false)} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Cancel
                        </button>
                        <button type="submit" form="reorder-form" disabled={savingReorder} className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold">
                            {savingReorder ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="reorder-form" onSubmit={handleCreateReorderPoint} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Safety Day</label>
                        <input
                            type="number"
                            value={reorderForm.safty_day}
                            onChange={(e) => setReorderForm((p) => ({ ...p, safty_day: e.target.value }))}
                            placeholder="day"
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Display Qty</label>
                        <input
                            type="number"
                            value={reorderForm.display_qty}
                            onChange={(e) => setReorderForm((p) => ({ ...p, display_qty: e.target.value }))}
                            placeholder="qty"
                            className={inputCls}
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Inventory Adjustment Modal */}
            <ModalShell
                open={adjustModal.open}
                onClose={() => setAdjustModal({ open: false, type: 'in' })}
                title={adjustModal.type === 'in' ? 'Inventory Adjustment In' : 'Inventory Adjustment Out'}
                maxWidth="max-w-sm"
                footer={
                    <>
                        <button type="button" onClick={() => setAdjustModal({ open: false, type: 'in' })} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Cancel
                        </button>
                        <button type="submit" form="adjust-form" disabled={savingAdjust} className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold">
                            {savingAdjust ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="adjust-form" onSubmit={handleAdjustStock} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Adjustment Qty *</label>
                        <input
                            type="number"
                            min="1"
                            required
                            value={adjustForm.adjust_qty}
                            onChange={(e) => setAdjustForm((p) => ({ ...p, adjust_qty: e.target.value }))}
                            placeholder="Quantity"
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Remark *</label>
                        <input
                            type="text"
                            required
                            value={adjustForm.adjust_remark}
                            onChange={(e) => setAdjustForm((p) => ({ ...p, adjust_remark: e.target.value }))}
                            placeholder="Write a reason"
                            className={inputCls}
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Order Modal */}
            <ModalShell
                open={orderModal.open}
                onClose={() => setOrderModal({ open: false, psi_price_id: null, supplierName: '' })}
                title={`Create Order · ${orderModal.supplierName}`}
                maxWidth="max-w-sm"
                footer={
                    <>
                        <button type="button" onClick={() => setOrderModal({ open: false, psi_price_id: null, supplierName: '' })} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Cancel
                        </button>
                        <button type="submit" form="order-form" disabled={savingOrder} className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold">
                            {savingOrder ? 'Saving...' : 'Place Order'}
                        </button>
                    </>
                }
            >
                <form id="order-form" onSubmit={handleCreateOrder} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Order Qty *</label>
                        <input
                            type="number"
                            min="1"
                            required
                            value={orderQty}
                            onChange={(e) => setOrderQty(e.target.value)}
                            placeholder="Quantity"
                            className={inputCls}
                        />
                    </div>
                </form>
            </ModalShell>
        </AppLayout>
    );
}
