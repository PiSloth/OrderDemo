import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Folder, Info, Loader2, Lock, MessageSquare, Save, Share2, Shield, Trash2, Unlock, X } from 'lucide-react';
import DriveSharePanel from './DriveSharePanel';
import DriveCommentsPanel from './DriveCommentsPanel';
import DriveSecurityActivityPanel from './DriveSecurityActivityPanel';

export default function FolderInfoDrawer({
    folder,
    departments = [],
    branches = [],
    users = [],
    roles = [],
    initialTab = 'details',
    onClose,
    onFolderUpdated,
    onFolderDeleted,
}) {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [detail, setDetail] = useState(folder);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [name, setName] = useState(folder?.name || '');
    const [departmentId, setDepartmentId] = useState(folder?.department_id ? String(folder.department_id) : '');
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        setActiveTab(initialTab);
    }, [initialTab, folder?.id]);

    useEffect(() => {
        if (!folder?.id) {
            setDetail(null);
            return;
        }
        setDetail(folder);
        setName(folder.name || '');
        setDepartmentId(folder.department_id ? String(folder.department_id) : '');
        setLoadingDetail(true);

        axios
            .get(`/api/v1/di/folders/${folder.id}`)
            .then((res) => {
                const full = res.data?.data;
                if (full) {
                    setDetail(full);
                    setName(full.name || '');
                    setDepartmentId(full.department_id ? String(full.department_id) : '');
                }
            })
            .catch(() => {})
            .finally(() => setLoadingDetail(false));
    }, [folder?.id]);

    const canEdit = Boolean(detail?.can?.edit ?? detail?.can_rename);
    const canShare = Boolean(detail?.can?.share ?? detail?.can_rename);
    const canDelete = Boolean(detail?.can?.delete);
    const isEmpty = detail?.is_empty !== undefined ? Boolean(detail.is_empty) : (detail?.documents_count ?? 0) === 0;

    const handleDeleteFolder = async () => {
        if (!detail?.id || deleting || !canDelete) return;
        if (!isEmpty) {
            toast.error('Folder must be empty (no files inside) before it can be deleted.');
            return;
        }
        if (!window.confirm(`Delete empty folder "${detail.name}"?`)) return;
        setDeleting(true);
        try {
            await axios.delete(`/api/v1/di/folders/${detail.id}`);
            toast.success('Folder deleted.');
            onFolderDeleted?.(detail);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to delete folder.');
        } finally {
            setDeleting(false);
        }
    };

    const save = async (event) => {
        event.preventDefault();
        if (!detail?.id || !name.trim()) return;
        setSaving(true);
        try {
            const res = await axios.patch(`/api/v1/di/folders/${detail.id}`, {
                name: name.trim(),
                department_id: departmentId ? Number(departmentId) : null,
            });
            if (res.data?.data) {
                setDetail((prev) => ({ ...prev, ...res.data.data }));
                onFolderUpdated?.(res.data.data);
                toast.success('Folder properties updated.');
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update folder properties.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <aside className="w-80 sm:w-96 shrink-0 border-l border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                    <Folder className="h-4 w-4 text-blue-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">
                        {detail?.name || 'Folder properties'}
                    </span>
                </div>
                <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Close folder properties">
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-4 border-b border-stone-100 dark:border-slate-800 px-1 pt-1.5 text-[10px] font-medium">
                <button
                    type="button"
                    onClick={() => setActiveTab('details')}
                    className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                        activeTab === 'details'
                            ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                >
                    <Info className="h-3.5 w-3.5" /> Details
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
                    <MessageSquare className="h-3.5 w-3.5" /> Comments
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

            <div className="flex-1 overflow-y-auto p-4 text-xs">
                {loadingDetail && activeTab === 'share' ? (
                    <div className="flex items-center justify-center py-10 text-slate-400">
                        <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading sharing settings...
                    </div>
                ) : activeTab === 'details' ? (
                    <form onSubmit={save} className="space-y-4">
                        <div className="flex items-center gap-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 p-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                                <Folder className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[10px] uppercase tracking-wide text-slate-500">Folder</div>
                                <div className="truncate font-semibold text-slate-800 dark:text-white">{detail?.name}</div>
                                {detail?.limited_access && (
                                    <span className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1.5 py-0.5 text-[9px] font-semibold">
                                        <Lock className="h-2.5 w-2.5" /> Limited access
                                    </span>
                                )}
                            </div>
                        </div>

                        <label className="block space-y-1.5">
                            <span className="font-medium text-slate-600 dark:text-slate-300">Folder name</span>
                            <input
                                value={name}
                                onChange={(event) => setName(event.target.value)}
                                disabled={!canEdit || saving}
                                maxLength={160}
                                required
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-800 dark:text-white disabled:opacity-60"
                            />
                        </label>

                        <div className="space-y-1.5">
                            <label htmlFor="folder-department" className="font-medium text-slate-600 dark:text-slate-300">Owning department</label>
                            <select
                                id="folder-department"
                                value={departmentId}
                                onChange={(event) => setDepartmentId(event.target.value)}
                                disabled={!canEdit || saving}
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-800 dark:text-white disabled:opacity-60"
                            >
                                <option value="">None (Company root)</option>
                                {departments.map((department) => (
                                    <option key={department.id} value={String(department.id)}>{department.name}</option>
                                ))}
                            </select>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-slate-800">
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Your role</span>
                                <span className="font-medium capitalize">{detail?.effective_role || 'viewer'}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-400">General access</span>
                                <span className="font-medium capitalize">{(detail?.general_access || detail?.visibility || 'department').replace(/_/g, ' ')}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Owner</span>
                                <span className="font-medium">{detail?.creator?.name || '—'}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                                <span className="text-slate-400">Files count</span>
                                <span className="font-medium tabular-nums">{detail?.documents_count ?? 0}</span>
                            </div>
                        </div>

                        {canEdit ? (
                            <button
                                type="submit"
                                disabled={saving || !name.trim()}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                                <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save changes'}
                            </button>
                        ) : (
                            <div className="flex items-start gap-2 rounded-lg border border-stone-200 dark:border-slate-700 p-3 text-slate-500 dark:text-slate-400">
                                <Lock className="h-4 w-4 shrink-0" />
                                <span>Only Editors, the folder owner, or administrators can edit this folder.</span>
                            </div>
                        )}

                        {canDelete && (
                            <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                                <button
                                    type="button"
                                    disabled={deleting || !isEmpty}
                                    onClick={handleDeleteFolder}
                                    title={isEmpty ? 'Delete this empty folder' : 'Folder still contains files'}
                                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                                >
                                    <Trash2 className="h-4 w-4" />
                                    {deleting ? 'Deleting…' : 'Delete empty folder'}
                                </button>
                                {!isEmpty && (
                                    <p className="text-[11px] text-slate-400 text-center">
                                        Remove or move all files inside this folder before deleting.
                                    </p>
                                )}
                            </div>
                        )}
                    </form>
                ) : activeTab === 'share' ? (
                    <DriveSharePanel
                        itemType="folder"
                        itemIdentifier={detail?.id}
                        permissionState={detail?.permission_state || null}
                        canShare={canShare}
                        users={users}
                        departments={departments}
                        branches={branches}
                        roles={roles}
                        onSaved={(updated) => {
                            if (updated) {
                                setDetail(updated);
                                onFolderUpdated?.(updated);
                            }
                        }}
                    />
                ) : activeTab === 'security' ? (
                    <DriveSecurityActivityPanel itemType="folder" itemIdentifier={detail?.id} />
                ) : (
                    <DriveCommentsPanel itemType="folder" itemIdentifier={detail?.id} />
                )}
            </div>
        </aside>
    );
}
