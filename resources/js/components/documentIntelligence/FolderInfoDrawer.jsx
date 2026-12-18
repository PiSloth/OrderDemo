import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Folder, Info, Lock, Save, X } from 'lucide-react';

export default function FolderInfoDrawer({ folder, departments = [], onClose, onFolderUpdated }) {
    const [name, setName] = useState(folder?.name || '');
    const [visibility, setVisibility] = useState(folder?.visibility || 'department');
    const [departmentId, setDepartmentId] = useState(folder?.department_id ? String(folder.department_id) : '');
    const [saving, setSaving] = useState(false);
    const canEdit = Boolean(folder?.can_rename);

    useEffect(() => {
        setName(folder?.name || '');
        setVisibility(folder?.visibility || 'department');
        setDepartmentId(folder?.department_id ? String(folder.department_id) : '');
    }, [folder]);

    const save = async (event) => {
        event.preventDefault();
        if (!folder?.id || !name.trim()) return;
        setSaving(true);
        try {
            const res = await axios.patch(`/api/v1/di/folders/${folder.id}`, {
                name: name.trim(),
                visibility,
                department_id: visibility === 'department' ? (departmentId || null) : null,
            });
            if (res.data?.data) {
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
                    <Info className="h-4 w-4 text-blue-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">Folder properties</span>
                </div>
                <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Close folder properties">
                    <X className="h-4 w-4" />
                </button>
            </div>

            <form onSubmit={save} className="flex flex-1 flex-col min-h-0">
                <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
                    <div className="flex items-center gap-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 p-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                            <Folder className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                            <div className="text-[10px] uppercase tracking-wide text-slate-500">Open folder</div>
                            <div className="truncate font-semibold text-slate-800 dark:text-white">{folder?.name}</div>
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
                        <label htmlFor="folder-visibility" className="font-medium text-slate-600 dark:text-slate-300">Folder access</label>
                        <select
                            id="folder-visibility"
                            value={visibility}
                            onChange={(event) => setVisibility(event.target.value)}
                            disabled={!canEdit || saving}
                            className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-800 dark:text-white disabled:opacity-60"
                        >
                            <option value="company">Everyone in the company</option>
                            <option value="department">Selected department</option>
                            <option value="restricted">Folder creator and administrators</option>
                        </select>
                    </div>

                    {visibility === 'department' && (
                        <div className="space-y-1.5">
                            <label htmlFor="folder-department" className="font-medium text-slate-600 dark:text-slate-300">Department</label>
                            <select
                                id="folder-department"
                                value={departmentId}
                                onChange={(event) => setDepartmentId(event.target.value)}
                                disabled={!canEdit || saving}
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-800 dark:text-white disabled:opacity-60"
                            >
                                <option value="">My department</option>
                                {departments.map((department) => (
                                    <option key={department.id} value={String(department.id)}>{department.name}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {!canEdit && (
                        <div className="flex items-start gap-2 rounded-lg border border-stone-200 dark:border-slate-700 p-3 text-slate-500 dark:text-slate-400">
                            <Lock className="h-4 w-4 shrink-0" />
                            <span>Only the folder creator or an administrator can change its name or access.</span>
                        </div>
                    )}
                </div>

                {canEdit && (
                    <div className="border-t border-stone-100 dark:border-slate-800 p-4">
                        <button
                            type="submit"
                            disabled={saving || !name.trim()}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                            <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save changes'}
                        </button>
                    </div>
                )}
            </form>
        </aside>
    );
}
