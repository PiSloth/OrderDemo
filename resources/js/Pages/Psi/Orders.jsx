import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft, ClipboardList } from 'lucide-react';

const STATUS_ACTIONS = {
    5: { action: 'start_registration', label: 'ကုဒ်သွင်းခြင်း စတင်နေသည်', cls: 'border-rose-400 text-rose-600 hover:bg-rose-50 dark:text-rose-400' },
    6: { action: 'end_registration', label: 'ကုဒ်သွင်း၍ ပြီးစီးပြီ', cls: 'border-sky-400 text-sky-600 hover:bg-sky-50 dark:text-sky-400' },
    8: { action: 'receive_by_branch', label: 'ပစ္စည်းလက်ခံရရှိပြီ', cls: 'border-sky-400 text-sky-600 hover:bg-sky-50 dark:text-sky-400' },
};

export default function Orders({ orders = [], statusId = null }) {
    const [busyId, setBusyId] = useState(null);

    const handleAction = async (order, action) => {
        setBusyId(order.id);
        try {
            const res = await axios.patch(`/psi/product/orders/${order.id}/status`, { action });
            toast.success(res.data?.message || 'Order updated.');
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update order.');
        } finally {
            setBusyId(null);
        }
    };

    return (
        <AppLayout
            title="PSI Orders"
            fullWidth
            header={
                <div className="flex items-center gap-2">
                    <ClipboardList className="w-5 h-5 text-indigo-500" />
                    <div>
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                            PSI Orders {statusId ? `(Status #${statusId})` : ''}
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{orders.length} order(s)</p>
                    </div>
                </div>
            }
            actions={
                <Link
                    href="/psi/mainboard"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Mainboard
                </Link>
            }
        >
            <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left text-slate-700 dark:text-slate-200">
                        <thead className="text-xs uppercase bg-stone-50 dark:bg-slate-800 text-slate-500">
                            <tr>
                                <th className="px-5 py-3">ပစ္စည်းအမည်</th>
                                <th className="px-5 py-3">Branch</th>
                                <th className="px-5 py-3">ရောက်ရှိ အရေအတွက်</th>
                                <th className="px-5 py-3">QC Passed</th>
                                <th className="px-5 py-3">အခြေအနေ</th>
                                <th className="px-5 py-3 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {orders.length > 0 ? (
                                orders.map((ord) => {
                                    const act = STATUS_ACTIONS[ord.psi_status_id];
                                    return (
                                        <tr key={ord.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    {ord.photo ? (
                                                        <img
                                                            src={`/storage/${ord.photo}`}
                                                            alt={ord.shape_name}
                                                            className="w-16 h-16 rounded-xl object-cover border border-stone-200 dark:border-slate-700"
                                                        />
                                                    ) : (
                                                        <div className="w-16 h-16 rounded-xl bg-stone-100 dark:bg-slate-800" />
                                                    )}
                                                    <span className="font-semibold text-slate-900 dark:text-white">{ord.shape_name}</span>
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5">{ord.branch_name}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ord.arrival_qty ?? '-'}</td>
                                            <td className="px-5 py-3.5 tabular-nums">{ord.qc_passed_qty ?? '-'}</td>
                                            <td className="px-5 py-3.5">{ord.status_name}</td>
                                            <td className="px-5 py-3.5 text-right">
                                                {act ? (
                                                    <button
                                                        type="button"
                                                        disabled={busyId === ord.id}
                                                        onClick={() => handleAction(ord, act.action)}
                                                        className={`h-8 px-3.5 rounded-xl border text-xs font-semibold transition disabled:opacity-40 ${act.cls}`}
                                                    >
                                                        {busyId === ord.id ? 'Updating...' : act.label}
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-slate-400">-</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-400">
                                        There&apos;s no records yet
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AppLayout>
    );
}
