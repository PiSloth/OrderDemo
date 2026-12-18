import React, { useEffect, useMemo, useState } from 'react';
import { Link } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertCircle,
    CheckCircle2,
    Clock,
    Download,
    ExternalLink,
    Folder,
    FolderInput,
    Info,
    Loader2,
    Plus,
    RefreshCw,
    Share2,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';
import DriveFolderTreeModal from './DriveFolderTreeModal';
import SearchableGranteeSelect from './SearchableGranteeSelect';

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function DriveFileDrawer({
    doc,
    folders = [],
    departments = [],
    users = [],
    roles = [],
    onClose,
    onDocUpdated,
    onDocDeleted,
    onFolderCreated,
}) {
    const [activeTab, setActiveTab] = useState('details'); // 'details' | 'share' | 'ai'
    const [detail, setDetail] = useState(doc);
    const [loadingDetail, setLoadingDetail] = useState(false);

    // Organize tree modal
    const [showTreeModal, setShowTreeModal] = useState(false);

    // Share / Permissions state
    const [visibility, setVisibility] = useState(doc?.visibility || 'department');
    const [grants, setGrants] = useState([]);
    const [savingShare, setSavingShare] = useState(false);

    // AI Indexing state
    const [runningIndex, setRunningIndex] = useState(false);
    const [togglingLiveEdit, setTogglingLiveEdit] = useState(false);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (!doc?.uuid) {
            setDetail(null);
            return;
        }
        setDetail(doc);
        setVisibility(doc.visibility || 'department');
        setLoadingDetail(true);

        axios
            .get(`/api/v1/di/documents/${doc.uuid}`)
            .then((res) => {
                const full = res.data?.data;
                if (full) {
                    setDetail(full);
                    setVisibility(full.visibility || 'department');
                    setGrants(full.permissions || []);
                }
            })
            .catch(() => {})
            .finally(() => setLoadingDetail(false));
    }, [doc?.uuid]);

    const folderPath = useMemo(() => {
        if (!detail?.folder?.id) return 'Company Drive (Root)';
        const parts = [];
        let cursor = folders.find((f) => Number(f.id) === Number(detail.folder.id));
        const guard = new Set();
        while (cursor && !guard.has(cursor.id)) {
            guard.add(cursor.id);
            parts.unshift(cursor.name);
            cursor = cursor.parent_id ? folders.find((f) => Number(f.id) === Number(cursor.parent_id)) : null;
        }
        return ['Company Drive', ...parts].join(' / ');
    }, [detail?.folder?.id, folders]);

    const resolveGranteeName = (g) => {
        const id = Number(g.grantee_id);
        if (g.grantee_type === 'user') return users.find((u) => Number(u.id) === id)?.name || `User #${id}`;
        if (g.grantee_type === 'department') return departments.find((d) => Number(d.id) === id)?.name || `Dept #${id}`;
        if (g.grantee_type === 'role') return roles.find((r) => Number(r.id) === id)?.name || `Role #${id}`;
        return `#${id}`;
    };

    const handleMoveToFolder = async (targetFolderId) => {
        if (!detail?.uuid) return;
        try {
            const res = await axios.patch(`/api/v1/di/documents/${detail.uuid}`, {
                folder_id: targetFolderId || null,
            });
            const updated = res.data?.data;
            if (updated) {
                setDetail(updated);
                onDocUpdated?.(updated);
                toast.success('File moved to folder.');
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to move file.');
        }
    };

    const handleSavePermissions = async (e) => {
        e.preventDefault();
        if (!detail?.uuid) return;
        setSavingShare(true);
        try {
            const res = await axios.put(`/api/v1/di/documents/${detail.uuid}/permissions`, {
                visibility,
                grants: grants.map((g) => ({
                    grantee_type: g.grantee_type,
                    grantee_id: Number(g.grantee_id),
                    can_view: Boolean(g.can_view),
                    can_download: Boolean(g.can_download),
                    can_summarize: Boolean(g.can_summarize),
                    can_manage: Boolean(g.can_manage),
                })),
            });
            const updated = res.data?.data;
            if (updated) {
                setDetail(updated);
                setGrants(updated.permissions || []);
                onDocUpdated?.(updated);
            }
            toast.success('Sharing settings updated.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save permissions.');
        } finally {
            setSavingShare(false);
        }
    };

    const handleRunAiIndex = async () => {
        if (!detail?.uuid) return;
        setRunningIndex(true);
        try {
            const res = await axios.post(`/api/v1/di/documents/${detail.uuid}/reindex`);
            const updated = res.data?.data;
            if (updated) {
                setDetail(updated);
                onDocUpdated?.(updated);
            }
            toast.success('AI indexing queued! The AI badge will appear once indexing completes.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to start AI indexing.');
        } finally {
            setRunningIndex(false);
        }
    };

    const handleToggleLiveEdit = async () => {
        if (!detail?.uuid || togglingLiveEdit) return;
        const nextVal = !Boolean(detail.live_edit_enabled);
        setTogglingLiveEdit(true);
        try {
            const res = await axios.patch(`/api/v1/di/documents/${detail.uuid}`, {
                live_edit_enabled: nextVal,
            });
            const updated = res.data?.data;
            if (updated) {
                setDetail(updated);
                onDocUpdated?.(updated);
            }
            toast.success(nextVal ? 'Live editing enabled for this file.' : 'Live editing turned off.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update Live Edit setting.');
        } finally {
            setTogglingLiveEdit(false);
        }
    };

    const handleMoveToBin = async () => {
        if (!detail?.uuid) return;
        if (!window.confirm(`Move "${detail.title}" to Bin? Only administrators can restore or permanently delete items from Bin.`)) {
            return;
        }
        setDeleting(true);
        try {
            await axios.delete(`/api/v1/di/documents/${detail.uuid}`);
            toast.success('File moved to Bin.');
            onDocDeleted?.(detail.uuid);
            onClose?.();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to move file to Bin.');
        } finally {
            setDeleting(false);
        }
    };

    const rev = detail?.current_version;
    const ext = (rev?.file_extension || '').toLowerCase();
    const supportsLiveEdit = ['xlsx', 'xls', 'csv', 'docx', 'txt', 'pptx', 'drawio'].includes(ext);
    const isAiIndexed = Boolean(detail?.ai_enabled && rev?.indexing_status === 'completed');
    const isAiQueued = rev?.indexing_status === 'pending' || rev?.indexing_status === 'processing';
    const isAiFailed = rev?.indexing_status === 'failed';
    const canManage = Boolean(detail?.can?.manage);
    const canShare = Boolean(detail?.can?.share);

    return (
        <>
            <aside className="w-80 sm:w-96 shrink-0 border-l border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
                {/* Drawer Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 min-w-0">
                        <Info className="h-4 w-4 text-blue-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">
                            {detail?.title || 'File Details'}
                        </span>
                    </div>
                    <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {!detail ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400">
                        <Info className="h-8 w-8 mb-2 opacity-40" />
                        Click the info (ⓘ) icon on any file to inspect properties, organize folders, share, or run AI indexing.
                    </div>
                ) : (
                    <>
                        {/* Tabs */}
                        <div className="grid grid-cols-3 border-b border-stone-100 dark:border-slate-800 px-2 pt-1.5 text-[11px] font-medium">
                            <button
                                type="button"
                                onClick={() => setActiveTab('details')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'details'
                                        ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <Folder className="h-3.5 w-3.5" /> Details
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('share')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'share'
                                        ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <Share2 className="h-3.5 w-3.5" /> Share
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('ai')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'ai'
                                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <Sparkles className="h-3.5 w-3.5" /> AI Index
                            </button>
                        </div>

                        {/* Tab Body */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                            {loadingDetail ? (
                                <div className="space-y-4 animate-pulse">
                                    <div className="flex gap-2">
                                        <div className="h-9 flex-1 rounded-lg bg-stone-200/80 dark:bg-slate-800" />
                                        <div className="h-9 w-24 rounded-lg bg-stone-200/80 dark:bg-slate-800" />
                                    </div>
                                    <div className="h-16 rounded-xl bg-stone-100 dark:bg-slate-800/80" />
                                    <div className="h-14 rounded-xl bg-stone-100 dark:bg-slate-800/80" />
                                    <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                                        {[1, 2, 3, 4, 5].map((n) => (
                                            <div key={n} className="flex justify-between gap-4">
                                                <div className="h-3 w-20 rounded bg-stone-200/70 dark:bg-slate-800" />
                                                <div className="h-3 w-28 rounded bg-stone-200/70 dark:bg-slate-800" />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                <>
                            {activeTab === 'details' && (
                                <>
                                    {/* Quick Actions */}
                                    <div className="flex gap-2">
                                        <a
                                            href={`/document-intelligence/${detail.uuid}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-500"
                                        >
                                            <ExternalLink className="h-3.5 w-3.5" /> Open
                                        </a>
                                        {detail.can?.download && rev?.original_filename && (
                                            <a
                                                href={`/api/v1/di/documents/${detail.uuid}/download`}
                                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-2 hover:bg-stone-100 dark:hover:bg-slate-800"
                                            >
                                                <Download className="h-3.5 w-3.5" /> Download
                                            </a>
                                        )}
                                    </div>

                                    {/* Folder Location & Organize */}
                                    <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-3 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                                Folder Location
                                            </span>
                                            {canManage && (
                                                <button
                                                    type="button"
                                                    onClick={() => setShowTreeModal(true)}
                                                    className="inline-flex items-center gap-1 rounded-md bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800"
                                                >
                                                    <FolderInput className="h-3 w-3" /> Organize / Move
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-medium">
                                            <Folder className="h-4 w-4 text-blue-500 shrink-0" />
                                            <span className="truncate">{folderPath}</span>
                                        </div>
                                    </div>

                                    {/* Live Edit Permission Switch (Excel / Word files) */}
                                    {supportsLiveEdit && (
                                        <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-3 flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="font-semibold text-slate-800 dark:text-slate-100">
                                                    Live Edit Permission
                                                </div>
                                                <div className="text-[11px] text-slate-500 mt-0.5">
                                                    {detail.live_edit_enabled
                                                        ? 'ON — Managers can edit & save new versions live'
                                                        : 'OFF (Default) — File opens read-only'}
                                                </div>
                                            </div>
                                            {canManage ? (
                                                <button
                                                    type="button"
                                                    disabled={togglingLiveEdit}
                                                    onClick={handleToggleLiveEdit}
                                                    role="switch"
                                                    aria-checked={Boolean(detail.live_edit_enabled)}
                                                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50 ${
                                                        detail.live_edit_enabled ? 'bg-emerald-600' : 'bg-stone-300 dark:bg-slate-700'
                                                    }`}
                                                >
                                                    <span
                                                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                                            detail.live_edit_enabled ? 'translate-x-4' : 'translate-x-0.5'
                                                        }`}
                                                    />
                                                </button>
                                            ) : (
                                                <span className="rounded-full bg-stone-200/80 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                                                    {detail.live_edit_enabled ? 'ON' : 'OFF'}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {/* Properties Grid */}
                                    <div className="space-y-2.5 pt-1 border-t border-stone-100 dark:border-slate-800">
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">File Type</span>
                                            <span className="font-medium uppercase">{rev?.file_extension || '—'}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Version &amp; Size</span>
                                            <span className="font-medium">v{rev?.version ?? 1} · {formatBytes(rev?.file_size_bytes)}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Department</span>
                                            <span className="font-medium">{detail.department?.name || 'General'}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Owner</span>
                                            <span className="font-medium">{detail.owner?.name || '—'}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Visibility</span>
                                            <span className="font-medium capitalize">{detail.visibility}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Status</span>
                                            <span className="font-medium capitalize">{detail.status}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Last Updated</span>
                                            <span className="font-medium">{formatDateTime(detail.updated_at)}</span>
                                        </div>
                                        {detail.description && (
                                            <div className="pt-2 border-t border-stone-100 dark:border-slate-800">
                                                <span className="text-slate-400 block mb-1">Description</span>
                                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{detail.description}</p>
                                            </div>
                                        )}
                                    </div>

                                    {detail.can?.delete && (
                                        <div className="pt-3 border-t border-stone-100 dark:border-slate-800">
                                            <button
                                                type="button"
                                                disabled={deleting}
                                                onClick={handleMoveToBin}
                                                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/50 disabled:opacity-50"
                                            >
                                                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                                <span>{deleting ? 'Moving to Bin...' : 'Move to Bin'}</span>
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}

                            {activeTab === 'share' && (
                                <>
                                    {canShare ? (
                                        <form onSubmit={handleSavePermissions} className="space-y-3">
                                            <label className="block">
                                                <span className="font-semibold text-slate-700 dark:text-slate-200">General Access</span>
                                                <select
                                                    value={visibility}
                                                    onChange={(e) => setVisibility(e.target.value)}
                                                    className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                                >
                                                    <option value="restricted">Restricted (Explicit Grants Only)</option>
                                                    <option value="department">Department Members</option>
                                                    <option value="company">Company-wide</option>
                                                </select>
                                            </label>

                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200">People &amp; Departments</span>
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setGrants((prev) => [
                                                                    ...prev,
                                                                    {
                                                                        grantee_type: 'user',
                                                                        grantee_id: users[0]?.id || 1,
                                                                        can_view: true,
                                                                        can_download: false,
                                                                        can_summarize: true,
                                                                        can_manage: false,
                                                                    },
                                                                ])
                                                            }
                                                            className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/30 px-2 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100"
                                                        >
                                                            <Plus className="h-3 w-3" /> Person
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setGrants((prev) => [
                                                                    ...prev,
                                                                    {
                                                                        grantee_type: 'department',
                                                                        grantee_id: departments[0]?.id || 1,
                                                                        can_view: true,
                                                                        can_download: false,
                                                                        can_summarize: true,
                                                                        can_manage: false,
                                                                    },
                                                                ])
                                                            }
                                                            className="inline-flex items-center gap-1 rounded-md border border-stone-200 dark:border-slate-700 px-2 py-1 text-[11px] hover:bg-stone-50 dark:hover:bg-slate-800"
                                                        >
                                                            <Plus className="h-3 w-3" /> Dept
                                                        </button>
                                                    </div>
                                                </div>

                                                {grants.map((g, idx) => (
                                                    <div key={idx} className="rounded-lg border border-stone-200 dark:border-slate-800 p-2 space-y-1.5 bg-stone-50/50 dark:bg-slate-950/40">
                                                        <div className="flex items-center gap-1.5">
                                                            <select
                                                                value={g.grantee_type}
                                                                onChange={(e) =>
                                                                    setGrants((prev) =>
                                                                        prev.map((item, i) =>
                                                                            i === idx
                                                                                ? {
                                                                                      ...item,
                                                                                      grantee_type: e.target.value,
                                                                                      grantee_id:
                                                                                          e.target.value === 'user'
                                                                                              ? users[0]?.id || 1
                                                                                              : e.target.value === 'role'
                                                                                                ? roles[0]?.id || 1
                                                                                                : departments[0]?.id || 1,
                                                                                  }
                                                                                : item
                                                                        )
                                                                    )
                                                                }
                                                                className="rounded border px-1.5 py-1 bg-white dark:bg-slate-900 text-[11px]"
                                                            >
                                                                <option value="user">Person</option>
                                                                <option value="department">Dept</option>
                                                                <option value="role">Role</option>
                                                            </select>
                                                            <SearchableGranteeSelect
                                                                options={
                                                                    g.grantee_type === 'user'
                                                                        ? users
                                                                        : g.grantee_type === 'role'
                                                                          ? roles
                                                                          : departments
                                                                }
                                                                value={g.grantee_id}
                                                                onChange={(id) =>
                                                                    setGrants((prev) =>
                                                                        prev.map((item, i) => (i === idx ? { ...item, grantee_id: id } : item))
                                                                    )
                                                                }
                                                                placeholder={g.grantee_type === 'user' ? 'Select person...' : 'Select...'}
                                                                searchPlaceholder={g.grantee_type === 'user' ? 'Search person by name or email...' : 'Search...'}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setGrants((prev) => prev.filter((_, i) => i !== idx))}
                                                                className="text-rose-500 p-1"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </button>
                                                        </div>
                                                        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                                                            <label className="flex items-center gap-1">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(g.can_view)}
                                                                    onChange={(e) =>
                                                                        setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_view: e.target.checked } : it)))
                                                                    }
                                                                /> View
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(g.can_download)}
                                                                    onChange={(e) =>
                                                                        setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_download: e.target.checked } : it)))
                                                                    }
                                                                /> Download
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(g.can_summarize)}
                                                                    onChange={(e) =>
                                                                        setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_summarize: e.target.checked } : it)))
                                                                    }
                                                                /> AI
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(g.can_manage)}
                                                                    onChange={(e) =>
                                                                        setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_manage: e.target.checked } : it)))
                                                                    }
                                                                /> Manage
                                                            </label>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>

                                            <button
                                                type="submit"
                                                disabled={savingShare}
                                                className="w-full rounded-lg bg-blue-600 py-2 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                                            >
                                                {savingShare ? 'Saving Access...' : 'Save Sharing Settings'}
                                            </button>
                                        </form>
                                    ) : (
                                        <div className="rounded-xl border border-stone-200 dark:border-slate-800 p-3 text-slate-500">
                                            Visibility: <strong className="capitalize text-slate-800 dark:text-slate-100">{detail.visibility}</strong>. Only the creator of this file can share or change access settings.
                                        </div>
                                    )}

                                    {/* Shared History */}
                                    <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-2">
                                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                            Shared History
                                        </div>
                                        {grants.length === 0 ? (
                                            <p className="text-[11px] text-slate-400">
                                                No explicit user/department shares recorded yet.
                                            </p>
                                        ) : (
                                            <div className="space-y-2">
                                                {grants.map((g, idx) => (
                                                    <div key={g.id || idx} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5 text-[11px]">
                                                        <div className="font-medium text-slate-800 dark:text-slate-100">
                                                            {resolveGranteeName(g)}{' '}
                                                            <span className="text-[10px] font-normal uppercase text-slate-400">
                                                                ({g.grantee_type})
                                                            </span>
                                                        </div>
                                                        <div className="mt-0.5 text-slate-500">
                                                            {[
                                                                g.can_view && 'View',
                                                                g.can_download && 'Download',
                                                                g.can_summarize && 'AI',
                                                                g.can_manage && 'Manage',
                                                            ]
                                                                .filter(Boolean)
                                                                .join(' · ') || 'No access'}
                                                        </div>
                                                        <div className="mt-1 text-[10px] text-slate-400">
                                                            Shared by {g.granted_by_name || 'Owner'} · {formatDateTime(g.updated_at || g.created_at)}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}

                            {activeTab === 'ai' && (
                                <div className="space-y-3">
                                    <div
                                        className={`rounded-xl border p-3.5 ${
                                            isAiIndexed
                                                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-950/30'
                                                : isAiQueued
                                                  ? 'border-blue-200 bg-blue-50/70 dark:border-blue-500/30 dark:bg-blue-950/30'
                                                  : isAiFailed
                                                    ? 'border-rose-200 bg-rose-50/70 dark:border-rose-500/30 dark:bg-rose-950/30'
                                                    : 'border-stone-200 bg-stone-50/80 dark:border-slate-800 dark:bg-slate-950/60'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                                            {isAiIndexed ? (
                                                <>
                                                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                                    <span>AI Indexed &amp; Detectable</span>
                                                </>
                                            ) : isAiQueued ? (
                                                <>
                                                    <Clock className="h-4 w-4 text-blue-600 animate-pulse" />
                                                    <span>AI Indexing In Progress...</span>
                                                </>
                                            ) : isAiFailed ? (
                                                <>
                                                    <AlertCircle className="h-4 w-4 text-rose-600" />
                                                    <span>AI Indexing Failed</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Sparkles className="h-4 w-4 text-slate-400" />
                                                    <span>Not Indexed Yet (0 AI Tokens)</span>
                                                </>
                                            )}
                                        </div>
                                        <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                            {isAiIndexed
                                                ? `This file is indexed and detectable by AI for Q&A, search, and summaries. Last indexed: ${formatDateTime(rev?.indexed_at)}.`
                                                : 'Uploaded files are stored privately with 0 AI tokens used. After reviewing this file, run AI Indexing to extract text and generate AI embeddings so employees can query it.'}
                                        </p>
                                        {isAiFailed && rev?.indexing_error && (
                                            <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                                                Error: {rev.indexing_error}
                                            </p>
                                        )}
                                    </div>

                                    {canManage && (
                                        <button
                                            type="button"
                                            disabled={runningIndex || isAiQueued}
                                            onClick={handleRunAiIndex}
                                            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                                        >
                                            {runningIndex ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : isAiIndexed ? (
                                                <RefreshCw className="h-4 w-4" />
                                            ) : (
                                                <Sparkles className="h-4 w-4" />
                                            )}
                                            <span>
                                                {runningIndex
                                                    ? 'Starting AI Index...'
                                                    : isAiIndexed
                                                      ? 'Re-run AI Index'
                                                      : 'Run AI Index Now'}
                                            </span>
                                        </button>
                                    )}
                                </div>
                            )}
                                </>
                            )}
                        </div>
                    </>
                )}
            </aside>

            <DriveFolderTreeModal
                open={showTreeModal}
                onClose={() => setShowTreeModal(false)}
                folders={folders}
                currentFolderId={detail?.folder?.id || null}
                itemTitle={detail?.title || ''}
                onMoved={handleMoveToFolder}
                onFolderCreated={onFolderCreated}
            />
        </>
    );
}
