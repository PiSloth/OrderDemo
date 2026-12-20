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
    Lock,
    MessageSquare,
    Plus,
    RefreshCw,
    Share2,
    Shield,
    Sparkles,
    Trash2,
    Unlock,
    X,
} from 'lucide-react';
import DriveFolderTreeModal from './DriveFolderTreeModal';
import DriveSharePanel from './DriveSharePanel';
import DriveCommentsPanel from './DriveCommentsPanel';
import DriveSecurityActivityPanel from './DriveSecurityActivityPanel';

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
    branches = [],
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
    const [togglingLock, setTogglingLock] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const handleToggleLock = async () => {
        if (!detail?.uuid || togglingLock) return;
        const nextLocked = !Boolean(detail.is_locked);
        const reason = nextLocked ? (window.prompt('Optional lock reason (e.g. "Signed SOP — frozen"):') || '') : '';
        if (nextLocked && reason === null) return;
        setTogglingLock(true);
        try {
            await axios.post(`/api/v1/di/governance/document/${detail.uuid}/lock`, {
                is_locked: nextLocked,
                lock_reason: reason || null,
            });
            const fresh = await axios.get(`/api/v1/di/documents/${detail.uuid}`);
            if (fresh.data?.data) {
                setDetail(fresh.data.data);
                onDocUpdated?.(fresh.data.data);
            }
            toast.success(nextLocked ? 'Document locked.' : 'Document unlocked.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update lock status.');
        } finally {
            setTogglingLock(false);
        }
    };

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
                        <div className="grid grid-cols-5 border-b border-stone-100 dark:border-slate-800 px-1 pt-1.5 text-[10px] font-medium">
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
                                onClick={() => setActiveTab('comments')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'comments'
                                        ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <MessageSquare className="h-3.5 w-3.5" /> Chat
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
                                <Sparkles className="h-3.5 w-3.5" /> AI
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('security')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'security'
                                        ? 'border-rose-600 text-rose-600 dark:text-rose-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <Shield className="h-3.5 w-3.5" /> Log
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

                                    {/* Sensitivity Label & Lock Freeze Controls */}
                                    {(detail?.sensitivity_label || detail?.is_locked || detail?.can?.lock) && (
                                        <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-3 flex items-center justify-between gap-2">
                                            <div className="min-w-0 space-y-0.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {detail?.sensitivity_label && (
                                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                                            detail.sensitivity_label === 'strictly_confidential'
                                                                ? 'bg-rose-100 text-rose-700'
                                                                : detail.sensitivity_label === 'confidential'
                                                                  ? 'bg-amber-100 text-amber-800'
                                                                  : 'bg-blue-50 text-blue-700'
                                                        }`}>
                                                            {detail.sensitivity_label.replace(/_/g, ' ')}
                                                        </span>
                                                    )}
                                                    {detail?.is_locked && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 text-white px-2 py-0.5 text-[10px] font-semibold">
                                                            <Lock className="h-2.5 w-2.5" /> Locked
                                                        </span>
                                                    )}
                                                </div>
                                                {detail?.lock_reason && (
                                                    <div className="text-[10px] text-slate-500 truncate">{detail.lock_reason}</div>
                                                )}
                                            </div>
                                            {detail?.can?.lock && (
                                                <button
                                                    type="button"
                                                    disabled={togglingLock}
                                                    onClick={handleToggleLock}
                                                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[10px] font-semibold hover:bg-stone-100 disabled:opacity-50"
                                                >
                                                    {detail?.is_locked ? <Unlock className="h-3 w-3 text-emerald-600" /> : <Lock className="h-3 w-3 text-amber-600" />}
                                                    <span>{detail?.is_locked ? 'Unlock' : 'Lock'}</span>
                                                </button>
                                            )}
                                        </div>
                                    )}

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

                                    {/* Active Action Restriction Pills */}
                                    {(() => {
                                        const sc = detail?.permission_state?.effective_security_controls || detail?.security_controls || {};
                                        const pills = [];
                                        if (detail?.can?.download === false || sc.allow_download === false) pills.push('No Download');
                                        if (detail?.can?.export === false || sc.allow_export === false) pills.push('No Export');
                                        if (detail?.can?.print === false || sc.allow_print === false) pills.push('No Print');
                                        if (detail?.can?.copy === false || sc.allow_copy === false) pills.push('No Copy');
                                        if (detail?.can?.duplicate === false || sc.allow_duplicate === false) pills.push('No Duplicate');
                                        if (detail?.can?.summarize === false || sc.allow_ai_summarize === false) pills.push('AI Blocked');
                                        if (pills.length === 0) return null;
                                        return (
                                            <div className="flex flex-wrap gap-1.5">
                                                {pills.map((label) => (
                                                    <span
                                                        key={label}
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                            label === 'AI Blocked'
                                                                ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                                                : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                                        }`}
                                                    >
                                                        {label}
                                                    </span>
                                                ))}
                                            </div>
                                        );
                                    })()}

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
                                <DriveSharePanel
                                    itemType="document"
                                    itemIdentifier={detail.uuid}
                                    permissionState={detail.permission_state || null}
                                    canShare={canShare}
                                    users={users}
                                    departments={departments}
                                    branches={branches}
                                    roles={roles}
                                    onSaved={(updated) => {
                                        if (updated) {
                                            setDetail(updated);
                                            setVisibility(updated.visibility || 'department');
                                            setGrants(updated.permissions || []);
                                            onDocUpdated?.(updated);
                                        }
                                    }}
                                />
                            )}

                            {activeTab === 'comments' && (
                                <DriveCommentsPanel itemType="document" itemIdentifier={detail.uuid} />
                            )}

                            {activeTab === 'security' && (
                                <DriveSecurityActivityPanel itemType="document" itemIdentifier={detail.uuid} />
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
