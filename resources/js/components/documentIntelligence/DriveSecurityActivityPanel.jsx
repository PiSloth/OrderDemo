import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
    AlertTriangle,
    Download,
    Eye,
    Loader2,
    Lock,
    Printer,
    RefreshCw,
    Share2,
    Shield,
    ShieldOff,
} from 'lucide-react';

function eventMeta(event) {
    const map = {
        view: { label: 'Viewed', Icon: Eye, cls: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15' },
        preview: { label: 'Previewed', Icon: Eye, cls: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15' },
        download: { label: 'Downloaded', Icon: Download, cls: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-500/15' },
        export: { label: 'Exported', Icon: Download, cls: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-500/15' },
        print: { label: 'Printed', Icon: Printer, cls: 'text-slate-600 bg-slate-100 dark:bg-slate-800' },
        print_blocked: { label: 'Print Blocked', Icon: ShieldOff, cls: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15' },
        copy_blocked: { label: 'Copy Blocked', Icon: ShieldOff, cls: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15' },
        share_updated: { label: 'Sharing Updated', Icon: Share2, cls: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15' },
        link_rotated: { label: 'Link Rotated', Icon: RefreshCw, cls: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15' },
        lock_toggled: { label: 'Lock Changed', Icon: Lock, cls: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15' },
        access_denied: { label: 'Access Denied', Icon: AlertTriangle, cls: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15' },
        public_link_visit: { label: 'Public Link Visit', Icon: Eye, cls: 'text-purple-600 bg-purple-50 dark:bg-purple-500/15' },
        public_link_download: { label: 'Public Link Download', Icon: Download, cls: 'text-purple-600 bg-purple-50 dark:bg-purple-500/15' },
        public_link_blocked: { label: 'Public Link Blocked', Icon: ShieldOff, cls: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15' },
        access_requested: { label: 'Access Requested', Icon: Shield, cls: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15' },
        access_request_resolved: { label: 'Request Resolved', Icon: Shield, cls: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15' },
    };

    return map[event] || { label: event.replace(/_/g, ' '), Icon: Shield, cls: 'text-slate-600 bg-slate-100 dark:bg-slate-800' };
}

function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function DriveSecurityActivityPanel({ itemType, itemIdentifier }) {
    const [logs, setLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const fetchLogs = () => {
        if (!itemType || !itemIdentifier) return;
        setLoading(true);
        setError('');
        axios
            .get(`/api/v1/di/audit/${itemType}/${itemIdentifier}`, { params: { limit: 60 } })
            .then((res) => setLogs(res.data?.data || []))
            .catch((err) => setError(err?.response?.data?.message || 'Unable to load security activity.'))
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        fetchLogs();
    }, [itemType, itemIdentifier]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading security activity...
            </div>
        );
    }

    if (error) {
        return <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-800">{error}</div>;
    }

    return (
        <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Security Activity ({logs.length})
                </span>
                <button
                    type="button"
                    onClick={fetchLogs}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                >
                    <RefreshCw className="h-3 w-3" /> Refresh
                </button>
            </div>

            {logs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-200 dark:border-slate-800 p-6 text-center text-[11px] text-slate-400">
                    No security events recorded yet.
                </div>
            ) : (
                <div className="space-y-1.5">
                    {logs.map((log) => {
                        const meta = eventMeta(log.event);
                        const Icon = meta.Icon;
                        return (
                            <div
                                key={log.id}
                                className="flex items-start gap-2.5 rounded-xl border border-stone-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/50 p-2.5"
                            >
                                <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${meta.cls}`}>
                                    <Icon className="h-3.5 w-3.5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-slate-800 dark:text-slate-100 capitalize truncate">
                                            {meta.label}
                                        </span>
                                        {log.status !== 'allowed' && (
                                            <span className="shrink-0 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                                                {log.status}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                        {log.actor_name}
                                        {log.ip_address ? ` · ${log.ip_address}` : ''}
                                    </div>
                                    <div className="text-[10px] text-slate-400 mt-0.5">{formatTime(log.created_at)}</div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
