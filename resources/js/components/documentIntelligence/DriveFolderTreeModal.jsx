import React, { useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    ChevronDown,
    ChevronRight,
    Folder,
    FolderOpen,
    FolderPlus,
    HardDrive,
    Loader2,
    X,
} from 'lucide-react';

function FolderTreeNode({
    folder,
    childrenMap,
    depth,
    selectedFolderId,
    expandedIds,
    onToggleExpand,
    onSelect,
}) {
    const kids = childrenMap.get(Number(folder.id)) || [];
    const hasKids = kids.length > 0;
    const isExpanded = expandedIds.has(Number(folder.id));
    const isSelected = Number(selectedFolderId) === Number(folder.id);

    return (
        <div>
            <div
                onClick={() => onSelect(Number(folder.id))}
                style={{ paddingLeft: `${depth * 18 + 8}px` }}
                className={`flex items-center gap-1.5 rounded-lg py-1.5 pr-2.5 text-xs cursor-pointer transition-colors ${
                    isSelected
                        ? 'bg-blue-100/90 text-blue-800 dark:bg-blue-500/25 dark:text-blue-200 font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
            >
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        if (hasKids) onToggleExpand(Number(folder.id));
                    }}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
                        hasKids ? 'text-slate-400 hover:text-slate-700' : 'opacity-0 pointer-events-none'
                    }`}
                >
                    {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </button>
                {isSelected || isExpanded ? (
                    <FolderOpen className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                ) : (
                    <Folder className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                )}
                <span className="truncate flex-1">{folder.name}</span>
            </div>

            {hasKids && isExpanded && (
                <div>
                    {kids.map((child) => (
                        <FolderTreeNode
                            key={child.id}
                            folder={child}
                            childrenMap={childrenMap}
                            depth={depth + 1}
                            selectedFolderId={selectedFolderId}
                            expandedIds={expandedIds}
                            onToggleExpand={onToggleExpand}
                            onSelect={onSelect}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

export default function DriveFolderTreeModal({
    open,
    onClose,
    folders = [],
    currentFolderId = null,
    itemTitle = '',
    onMoved,
    onFolderCreated,
}) {
    const [selectedFolderId, setSelectedFolderId] = useState(
        currentFolderId ? Number(currentFolderId) : null
    );
    const [expandedIds, setExpandedIds] = useState(() => new Set(folders.map((f) => Number(f.id))));
    const [moving, setMoving] = useState(false);

    // Inline create new folder inside selected parent
    const [showNewInput, setShowNewInput] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [creatingFolder, setCreatingFolder] = useState(false);

    const { rootFolders, childrenMap } = useMemo(() => {
        const map = new Map();
        const roots = [];
        for (const f of folders) {
            const pid = f.parent_id ? Number(f.parent_id) : null;
            if (!pid) {
                roots.push(f);
            } else {
                if (!map.has(pid)) map.set(pid, []);
                map.get(pid).push(f);
            }
        }
        return { rootFolders: roots, childrenMap: map };
    }, [folders]);

    const selectedFolderName = useMemo(() => {
        if (!selectedFolderId) return 'Company Drive (Root)';
        return folders.find((f) => Number(f.id) === Number(selectedFolderId))?.name || 'Company Drive (Root)';
    }, [folders, selectedFolderId]);

    if (!open) return null;

    const toggleExpand = (id) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleCreateFolder = async (e) => {
        e.preventDefault();
        if (!newFolderName.trim()) return;
        setCreatingFolder(true);
        try {
            const res = await axios.post('/api/v1/di/folders', {
                name: newFolderName.trim(),
                parent_id: selectedFolderId || null,
                visibility: 'department',
            });
            const created = res.data?.data;
            if (created) {
                onFolderCreated?.(created);
                setExpandedIds((prev) => {
                    const next = new Set(prev);
                    if (selectedFolderId) next.add(Number(selectedFolderId));
                    next.add(Number(created.id));
                    return next;
                });
                setSelectedFolderId(Number(created.id));
                setNewFolderName('');
                setShowNewInput(false);
                toast.success(`Folder "${created.name}" created.`);
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to create folder.');
        } finally {
            setCreatingFolder(false);
        }
    };

    const handleConfirmMove = async () => {
        setMoving(true);
        try {
            await onMoved?.(selectedFolderId);
            onClose?.();
        } finally {
            setMoving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[270] flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 dark:border-slate-800">
                    <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            Organize "{itemTitle}"
                        </h3>
                        <p className="text-[11px] text-slate-400">
                            Select an existing parent folder or create a new one in Drive
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Tree View of Drive Space */}
                <div className="flex-1 overflow-y-auto p-3 space-y-0.5 min-h-[220px]">
                    {/* Root Drive Node */}
                    <div
                        onClick={() => setSelectedFolderId(null)}
                        className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                            selectedFolderId === null
                                ? 'bg-blue-100/90 text-blue-800 dark:bg-blue-500/25 dark:text-blue-200 font-semibold'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <HardDrive className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>Company Drive (Root)</span>
                    </div>

                    <div className="pl-2 space-y-0.5">
                        {rootFolders.length === 0 ? (
                            <p className="px-4 py-3 text-[11px] text-slate-400">
                                No folders yet. Create a new folder below.
                            </p>
                        ) : (
                            rootFolders.map((folder) => (
                                <FolderTreeNode
                                    key={folder.id}
                                    folder={folder}
                                    childrenMap={childrenMap}
                                    depth={0}
                                    selectedFolderId={selectedFolderId}
                                    expandedIds={expandedIds}
                                    onToggleExpand={toggleExpand}
                                    onSelect={setSelectedFolderId}
                                />
                            ))
                        )}
                    </div>
                </div>

                {/* Inline New Subfolder Creator */}
                <div className="border-t border-stone-100 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 px-4 py-2.5 text-xs">
                    {showNewInput ? (
                        <form onSubmit={handleCreateFolder} className="flex items-center gap-2">
                            <input
                                type="text"
                                autoFocus
                                required
                                value={newFolderName}
                                onChange={(e) => setNewFolderName(e.target.value)}
                                placeholder={`New folder inside "${selectedFolderName}"`}
                                className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                            />
                            <button
                                type="submit"
                                disabled={creatingFolder}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                                {creatingFolder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Create'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowNewInput(false)}
                                className="rounded-lg border px-2 py-1.5 text-slate-500"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </form>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setShowNewInput(true)}
                            className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-medium hover:underline"
                        >
                            <FolderPlus className="h-3.5 w-3.5" />
                            <span>New folder inside "{selectedFolderName}"</span>
                        </button>
                    )}
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs">
                    <span className="text-[11px] text-slate-500 truncate">
                        Target: <strong className="text-slate-800 dark:text-slate-100">{selectedFolderName}</strong>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={moving}
                            onClick={handleConfirmMove}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                            {moving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                            <span>Move Here</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
