import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft, Camera } from 'lucide-react';

const STATUS_ACTIONS = {
    2: { next: 3, label: 'Marketing သို့လွှဲပြောင်း', cls: 'border-rose-400 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40' },
    3: { next: 4, label: 'Marketing မှ ပစ္စည်းလက်ခံ', cls: 'border-sky-400 text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/40' },
    4: { next: 5, label: 'Inv သို့ ပြန်အပ်', cls: 'border-sky-400 text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/40' },
    5: { next: 6, label: 'Inv က ပြန်ယူ', cls: 'border-rose-400 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40' },
};

export default function PhotoShooting({ jobs = [] }) {
    const [busyId, setBusyId] = useState(null);

    const handleAction = async (job, nextStatus) => {
        setBusyId(job.id);
        try {
            const res = await axios.patch(`/psi/product/shooting/${job.id}/status`, {
                status: nextStatus,
            });
            toast.success(res.data?.message || 'Status updated.');
            router.reload({ preserveScroll: true });
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Action failed.');
        } finally {
            setBusyId(null);
        }
    };

    return (
        <AppLayout
            title="Photo Shooting"
            fullWidth
            header={
                <div className="flex items-center gap-2">
                    <Camera className="w-5 h-5 text-indigo-500" />
                    <div>
                        <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                            ဓာတ်ပုံရိုက်ရန် အကြောင်းကြားထားသော ပစ္စည်းများ
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{jobs.length} job(s)</p>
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
                                <th className="px-5 py-3">ရောက်ရှိ အရေအတွက်</th>
                                <th className="px-5 py-3">Schedule</th>
                                <th className="px-5 py-3">အခြေအနေ</th>
                                <th className="px-5 py-3 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
                            {jobs.length > 0 ? (
                                jobs.map((job) => {
                                    const act = STATUS_ACTIONS[job.status_id];
                                    return (
                                        <tr key={job.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    {job.photo ? (
                                                        <img
                                                            src={`/storage/${job.photo}`}
                                                            alt={job.shape_name}
                                                            className="w-16 h-16 rounded-xl object-cover border border-stone-200 dark:border-slate-700"
                                                        />
                                                    ) : (
                                                        <div className="w-16 h-16 rounded-xl bg-stone-100 dark:bg-slate-800" />
                                                    )}
                                                    <span className="font-semibold text-slate-900 dark:text-white">{job.shape_name}</span>
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 tabular-nums">{job.arrival_qty ?? '-'}</td>
                                            <td className="px-5 py-3.5 whitespace-nowrap">{job.schedule_date || '-'}</td>
                                            <td className="px-5 py-3.5">{job.status_name}</td>
                                            <td className="px-5 py-3.5 text-right">
                                                {act ? (
                                                    <button
                                                        type="button"
                                                        disabled={busyId === job.id}
                                                        onClick={() => handleAction(job, act.next)}
                                                        className={`h-8 px-3.5 rounded-xl border text-xs font-semibold transition disabled:opacity-40 ${act.cls}`}
                                                    >
                                                        {busyId === job.id ? 'Updating...' : act.label}
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-slate-400">Completed</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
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
