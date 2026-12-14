import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ChevronRight, Save, X } from 'lucide-react';

function ModalShell({ open, onClose, title, children, footer }) {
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
            <div className="relative z-10 w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800">
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <div className="p-5">{children}</div>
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

export default function OrderDetail({ order, productId, branchId }) {
    const [arrivalModalOpen, setArrivalModalOpen] = useState(false);
    const [arrivalQty, setArrivalQty] = useState('');
    const [skipShooting, setSkipShooting] = useState(false);
    const [scheduleDate, setScheduleDate] = useState('');
    const [skipNote, setSkipNote] = useState('');
    const [savingArrival, setSavingArrival] = useState(false);

    const [qcQty, setQcQty] = useState('');
    const [errorQty, setErrorQty] = useState('');
    const [transferQty, setTransferQty] = useState('');
    const [savingField, setSavingField] = useState('');

    const reload = () => router.reload({ preserveScroll: true });

    const handleArrival = async (e) => {
        e.preventDefault();
        setSavingArrival(true);
        try {
            const res = await axios.post(`/psi/product/detail/order/${order.id}/arrival`, {
                arrival_qty: Number(arrivalQty),
                skip: skipShooting,
                schedule_date: skipShooting ? null : scheduleDate,
                skip_note: skipShooting ? skipNote : null,
            });
            toast.success(res.data?.message || 'Arrival updated.');
            setArrivalModalOpen(false);
            setArrivalQty('');
            setScheduleDate('');
            setSkipNote('');
            reload();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update arrival.');
        } finally {
            setSavingArrival(false);
        }
    };

    const submitInline = async (field, endpoint, payload, clear) => {
        setSavingField(field);
        try {
            const res = await axios.post(`/psi/product/detail/order/${order.id}/${endpoint}`, payload);
            toast.success(res.data?.message || 'Updated.');
            clear();
            reload();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Update failed.');
        } finally {
            setSavingField('');
        }
    };

    return (
        <AppLayout
            title="PSI Order Detail"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-0.5 flex-wrap">
                        <Link href="/psi/mainboard" className="hover:text-indigo-600 underline">Product Dashboard</Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <Link href={`/psi/product/focus?brch=${branchId}&prod=${productId}`} className="hover:text-indigo-600 underline">Focus</Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <Link href={`/psi/product/price?prod=${productId}&bch=${branchId}`} className="hover:text-indigo-600 underline">Order</Link>
                        <ChevronRight className="w-3.5 h-3.5" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Detail</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                            Order #{order.id} · {order.shape_name}
                        </h1>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                            {order.branch_name}
                        </span>
                    </div>
                </div>
            }
        >
            <div className="space-y-6 pb-10">
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs flex flex-wrap gap-5 items-start">
                    <div className="w-44 h-44 rounded-xl overflow-hidden bg-stone-100 dark:bg-slate-800 shrink-0">
                        {order.photo ? (
                            <img src={`/storage/${order.photo}`} alt={order.shape_name} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">No photo</div>
                        )}
                    </div>
                    <div className="flex-1 min-w-[240px] grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-4 text-xs">
                        <div><div className="text-slate-400">Category</div><div className="font-semibold text-slate-900 dark:text-white">{order.category_name}</div></div>
                        <div><div className="text-slate-400">Design</div><div className="font-semibold text-slate-900 dark:text-white">{order.design_name}</div></div>
                        <div><div className="text-slate-400">Length</div><div className="font-semibold text-slate-900 dark:text-white">{order.length} <i>{order.uom_name}</i></div></div>
                        <div><div className="text-slate-400">Weight</div><div className="font-semibold text-slate-900 dark:text-white">{order.weight} <i>g</i></div></div>
                    </div>
                </div>

                <section className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                    <div className="px-5 py-4 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Order မှာယူထားသောစာရင်း</h2>
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                            {order.status_name}
                        </span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                            <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500">
                                <tr>
                                    <th className="px-5 py-3">Supplier name</th>
                                    <th className="px-5 py-3">Order Qty</th>
                                    <th className="px-5 py-3">Arrivals Qty</th>
                                    <th className="px-5 py-3">QC Passed</th>
                                    <th className="px-5 py-3">Error Qty</th>
                                    <th className="px-5 py-3">Transferred</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td className="px-5 py-4 font-semibold text-slate-900 dark:text-white">{order.supplier_name}</td>
                                    <td className="px-5 py-4 tabular-nums">{order.order_qty}</td>
                                    <td className="px-5 py-4">
                                        {order.arrival_qty !== null ? (
                                            <span className="tabular-nums font-medium">{order.arrival_qty}</span>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => setArrivalModalOpen(true)}
                                                className="h-8 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                                            >
                                                Arrival
                                            </button>
                                        )}
                                    </td>
                                    <td className="px-5 py-4">
                                        {order.qc_passed_qty !== null ? (
                                            <span className="tabular-nums font-medium">{order.qc_passed_qty}</span>
                                        ) : order.arrival_qty !== null ? (
                                            <div className="flex items-center gap-1.5 max-w-[160px]">
                                                <input
                                                    type="number"
                                                    value={qcQty}
                                                    onChange={(e) => setQcQty(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && qcQty !== '' && submitInline('qc', 'qc', { qc_passed_qty: Number(qcQty) }, () => setQcQty(''))}
                                                    placeholder="QC qty"
                                                    className={inputCls}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={savingField === 'qc' || qcQty === ''}
                                                    onClick={() => submitInline('qc', 'qc', { qc_passed_qty: Number(qcQty) }, () => setQcQty(''))}
                                                    className="p-2 rounded-lg bg-indigo-600 text-white disabled:opacity-40"
                                                >
                                                    <Save className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ) : (
                                            '-'
                                        )}
                                    </td>
                                    <td className="px-5 py-4">
                                        {order.error_qty !== null ? (
                                            <span className="tabular-nums font-medium">{order.error_qty}</span>
                                        ) : order.qc_passed_qty !== null ? (
                                            <div className="flex items-center gap-1.5 max-w-[160px]">
                                                <input
                                                    type="number"
                                                    value={errorQty}
                                                    onChange={(e) => setErrorQty(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && errorQty !== '' && submitInline('error', 'error', { error_qty: Number(errorQty) }, () => setErrorQty(''))}
                                                    placeholder="Error qty"
                                                    className={inputCls}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={savingField === 'error' || errorQty === ''}
                                                    onClick={() => submitInline('error', 'error', { error_qty: Number(errorQty) }, () => setErrorQty(''))}
                                                    className="p-2 rounded-lg bg-indigo-600 text-white disabled:opacity-40"
                                                >
                                                    <Save className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ) : (
                                            '-'
                                        )}
                                    </td>
                                    <td className="px-5 py-4">
                                        {order.transfer_qty !== null ? (
                                            <span className="tabular-nums font-medium">{order.transfer_qty}</span>
                                        ) : order.error_qty !== null ? (
                                            <div className="flex items-center gap-1.5 max-w-[160px]">
                                                <input
                                                    type="number"
                                                    value={transferQty}
                                                    onChange={(e) => setTransferQty(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && transferQty !== '' && submitInline('transfer', 'transfer', { transfer_qty: Number(transferQty) }, () => setTransferQty(''))}
                                                    placeholder="Transfer qty"
                                                    className={inputCls}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={savingField === 'transfer' || transferQty === ''}
                                                    onClick={() => submitInline('transfer', 'transfer', { transfer_qty: Number(transferQty) }, () => setTransferQty(''))}
                                                    className="p-2 rounded-lg bg-emerald-600 text-white disabled:opacity-40"
                                                >
                                                    <Save className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ) : (
                                            '-'
                                        )}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>

            <ModalShell
                open={arrivalModalOpen}
                onClose={() => setArrivalModalOpen(false)}
                title="Record Arrival"
                footer={
                    <>
                        <button type="button" onClick={() => setArrivalModalOpen(false)} className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Cancel
                        </button>
                        <button type="submit" form="arrival-form" disabled={savingArrival} className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold">
                            {savingArrival ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="arrival-form" onSubmit={handleArrival} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Arrival Qty *</label>
                        <input type="number" required value={arrivalQty} onChange={(e) => setArrivalQty(e.target.value)} placeholder="input number" className={inputCls} />
                    </div>
                    {!skipShooting ? (
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Photo Shooting Schedule *</label>
                            <input type="date" required value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} className={inputCls} />
                        </div>
                    ) : (
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Skip Remark *</label>
                            <textarea
                                rows={3}
                                required
                                value={skipNote}
                                onChange={(e) => setSkipNote(e.target.value)}
                                placeholder="အဘယ့်ကြောင့် ပုံရိုက်ရန် မလိုအပ်သည်ကို မှတ်ချက်ပြုပါ"
                                className="w-full p-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                            />
                        </div>
                    )}
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={skipShooting}
                            onChange={(e) => setSkipShooting(e.target.checked)}
                            className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                        />
                        <span>Skip Photo Shooting</span>
                    </label>
                </form>
            </ModalShell>
        </AppLayout>
    );
}
