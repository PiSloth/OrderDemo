import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    Download,
    ExternalLink,
    Folder,
    FolderInput,
    History,
    Info,
    Loader2,
    Plus,
    Share2,
    Shield,
    Trash2,
    X,
} from 'lucide-react';
import DriveFolderTreeModal from './DriveFolderTreeModal';
import SearchableGranteeSelect from './SearchableGranteeSelect';
import DocumentPasswordModal from './DocumentPasswordModal';
import E2eeCollaboratorKeyPanel from './E2eeCollaboratorKeyPanel';
import {
    decryptStringWithDek,
    E2EE_MODE,
    encryptStringWithDek,
} from '../../utils/documentCrypto';

function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function WordInfoDrawer({
    wordDoc,
    folders = [],
    departments = [],
    users = [],
    roles = [],
    showOpenButton = true,
    unlockedDek = null,
    currentPlainHtml = null,
    onDekChanged,
    onClose,
    onWordUpdated,
    onWordDeleted,
    onFolderCreated,
}) {
    const [activeTab, setActiveTab] = useState('details'); // 'details' | 'share' | 'activity'
    const [detail, setDetail] = useState(wordDoc);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [showTreeModal, setShowTreeModal] = useState(false);

    const [visibility, setVisibility] = useState(wordDoc?.visibility || 'department');
    const [grants, setGrants] = useState([]);
    const [savingShare, setSavingShare] = useState(false);
    const [togglingEncryption, setTogglingEncryption] = useState(false);
    const [passwordModalMode, setPasswordModalMode] = useState(null); // null | 'setup' | 'disable' | 'downgrade_legacy'
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (!wordDoc?.uuid) {
            setDetail(null);
            return;
        }
        setDetail(wordDoc);
        setVisibility(wordDoc.visibility || 'department');
        setLoadingDetail(true);

        axios
            .get(`/api/v1/di/word-docs/${wordDoc.uuid}`)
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
    }, [wordDoc?.uuid]);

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
            const res = await axios.put(`/api/v1/di/word-docs/${detail.uuid}/autosave`, {
                folder_id: targetFolderId || null,
            });
            if (res.data?.data) {
                setDetail(res.data.data);
                onWordUpdated?.(res.data.data);
            }
            toast.success('Word document moved to folder.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to move document.');
        }
    };

    const handleSavePermissions = async (e) => {
        e.preventDefault();
        if (!detail?.uuid) return;
        setSavingShare(true);
        try {
            const res = await axios.put(`/api/v1/di/word-docs/${detail.uuid}/permissions`, {
                visibility,
                grants: grants.map((g) => ({
                    grantee_type: g.grantee_type,
                    grantee_id: Number(g.grantee_id),
                    can_view: Boolean(g.can_view),
                    can_edit: Boolean(g.can_edit),
                    can_download: Boolean(g.can_download),
                    can_manage: Boolean(g.can_manage),
                })),
            });
            if (res.data?.data) {
                setDetail(res.data.data);
                setGrants(res.data.data.permissions || []);
                onWordUpdated?.(res.data.data);
            }
            toast.success('Sharing settings updated.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update permissions.');
        } finally {
            setSavingShare(false);
        }
    };

    const isE2ee = detail?.encryption_mode === E2EE_MODE;
    const isLegacyServerEnc = Boolean(detail?.is_encrypted) && detail?.encryption_mode === 'server_aes_256_gcm';

    const handleToggleEncryption = () => {
        if (!detail?.uuid || togglingEncryption) return;
        if (isE2ee) {
            setPasswordModalMode('disable');
        } else if (isLegacyServerEnc) {
            setPasswordModalMode('downgrade_legacy');
        } else {
            setPasswordModalMode('setup');
        }
    };

    const handlePasswordSetupComplete = async ({ dek, encryptionMetadata, confirmed }) => {
        if (!detail?.uuid) return;
        setTogglingEncryption(true);
        try {
            let plainHtml = currentPlainHtml;
            if (plainHtml === null || plainHtml === undefined) {
                const fresh = await axios.get(`/api/v1/di/word-docs/${detail.uuid}`);
                plainHtml = fresh.data?.data?.content_html ?? '';
            }
            const plainWords = plainHtml.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
            const ciphertext = await encryptStringWithDek({
                dek,
                uuid: detail.uuid,
                contentType: 'word_html',
                plaintext: plainHtml,
            });
            const res = await axios.put(`/api/v1/di/word-docs/${detail.uuid}/encryption`, {
                is_encrypted: true,
                encryption_mode: E2EE_MODE,
                content_html: ciphertext,
                encryption_metadata: encryptionMetadata,
                word_count: plainWords,
                confirmed: Boolean(confirmed),
            });
            if (res.data?.data) {
                setDetail(res.data.data);
                onDekChanged?.(dek);
                onWordUpdated?.(res.data.data);
            }
            setPasswordModalMode(null);
            toast.success('Password-protected E2EE enabled.');
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Failed to enable encryption.');
            throw err;
        } finally {
            setTogglingEncryption(false);
        }
    };

    const handlePasswordDisableComplete = async ({ dek, confirmed }) => {
        if (!detail?.uuid) return;
        setTogglingEncryption(true);
        try {
            let payload = {
                is_encrypted: false,
                encryption_mode: 'none',
                confirmed: Boolean(confirmed),
            };

            if (isE2ee) {
                const fresh = await axios.get(`/api/v1/di/word-docs/${detail.uuid}`);
                const rawEnvelope = fresh.data?.data?.content_html ?? '';
                const decryptedHtml = currentPlainHtml !== null && currentPlainHtml !== undefined
                    ? currentPlainHtml
                    : await decryptStringWithDek({
                          dek,
                          uuid: detail.uuid,
                          contentType: 'word_html',
                          envelope: rawEnvelope,
                      });
                payload.content_html = decryptedHtml;
            }

            const res = await axios.put(`/api/v1/di/word-docs/${detail.uuid}/encryption`, payload);
            if (res.data?.data) {
                setDetail(res.data.data);
                onDekChanged?.(null);
                onWordUpdated?.(res.data.data);
            }
            setPasswordModalMode(null);
            toast.success('Encryption disabled. Document is now using standard storage.');
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Failed to disable encryption.');
            throw err;
        } finally {
            setTogglingEncryption(false);
        }
    };

    const handleMoveToBin = async () => {
        if (!detail?.uuid) return;
        if (!window.confirm(`Move "${detail.title}" to Bin? Only administrators can restore or permanently delete items from Bin.`)) {
            return;
        }
        setDeleting(true);
        try {
            await axios.delete(`/api/v1/di/word-docs/${detail.uuid}`);
            toast.success('Word document moved to Bin.');
            onWordDeleted?.(detail.uuid);
            onClose?.();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to move document to Bin.');
        } finally {
            setDeleting(false);
        }
    };

    const canEdit = Boolean(detail?.can?.edit);
    const canManage = Boolean(detail?.can?.manage);
    const canShare = Boolean(detail?.can?.share);
    const activities = detail?.activities || [];

    return (
        <>
            <aside className="w-80 sm:w-96 shrink-0 border-l border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 min-w-0">
                        <Info className="h-4 w-4 text-blue-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">
                            {detail?.title || 'Word Document Info'}
                        </span>
                    </div>
                    <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {!detail ? (
                    <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-400">
                        Select a Word document to view its details.
                    </div>
                ) : (
                    <>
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
                                onClick={() => setActiveTab('activity')}
                                className={`flex items-center justify-center gap-1 pb-2 border-b-2 transition-colors ${
                                    activeTab === 'activity'
                                        ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <History className="h-3.5 w-3.5" /> Activity
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                            {loadingDetail ? (
                                <div className="space-y-4 animate-pulse">
                                    <div className="flex gap-2">
                                        <div className="h-9 flex-1 rounded-lg bg-stone-200/80 dark:bg-slate-800" />
                                        <div className="h-9 w-20 rounded-lg bg-stone-200/80 dark:bg-slate-800" />
                                    </div>
                                    <div className="h-16 rounded-xl bg-stone-100 dark:bg-slate-800/80" />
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
                                    {showOpenButton && (
                                        <div className="flex gap-2">
                                            <a
                                                href={`/document-intelligence/docs/${detail.uuid}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-500"
                                            >
                                                <ExternalLink className="h-3.5 w-3.5" /> Open Live
                                            </a>
                                            {detail.can?.download && (
                                                <a
                                                    href={`/api/v1/di/word-docs/${detail.uuid}/export-docx`}
                                                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-2 hover:bg-stone-100 dark:hover:bg-slate-800"
                                                >
                                                    <Download className="h-3.5 w-3.5" /> .docx
                                                </a>
                                            )}
                                        </div>
                                    )}

                                    <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-3 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                                Folder Location
                                            </span>
                                            {canEdit && (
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
                                            <Folder className="h-4 w-4 text-blue-600 shrink-0" />
                                            <span className="truncate">{folderPath}</span>
                                        </div>
                                    </div>

                                    {/* Encryption at Rest Card (Option A: Single Toggle + Legacy Method 1 Explicit Migration) */}
                                    <div className={`rounded-xl border p-3 space-y-2 ${
                                        isE2ee
                                            ? 'border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30'
                                            : isLegacyServerEnc
                                              ? 'border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/30'
                                              : 'border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60'
                                    }`}>
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5">
                                                <Shield className={`h-3.5 w-3.5 ${
                                                    isE2ee
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : isLegacyServerEnc
                                                          ? 'text-amber-600 dark:text-amber-400'
                                                          : 'text-slate-400'
                                                }`} />
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                                    {isE2ee
                                                        ? 'Password E2EE'
                                                        : isLegacyServerEnc
                                                          ? 'Legacy Server Enc.'
                                                          : 'Password Encryption'}
                                                </span>
                                            </div>
                                            {canManage && !isLegacyServerEnc ? (
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={isE2ee}
                                                    disabled={togglingEncryption}
                                                    onClick={handleToggleEncryption}
                                                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                                                        isE2ee ? 'bg-emerald-600' : 'bg-stone-300 dark:bg-slate-700'
                                                    }`}
                                                    title={isE2ee ? 'Disable password encryption' : 'Enable password-protected E2EE'}
                                                >
                                                    <span
                                                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                                            isE2ee ? 'translate-x-4' : 'translate-x-1'
                                                        }`}
                                                    />
                                                </button>
                                            ) : (
                                                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                                    isE2ee
                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                                        : isLegacyServerEnc
                                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                                          : 'bg-stone-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                                }`}>
                                                    {isE2ee ? 'E2EE ON' : isLegacyServerEnc ? 'Method 1' : 'OFF'}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                            {isE2ee
                                                ? 'Zero-knowledge client-side AES-256-GCM encryption protected by document password.'
                                                : isLegacyServerEnc
                                                  ? 'Protected with legacy server-side AES-256-GCM. Upgrade explicitly for zero-knowledge password protection.'
                                                  : 'Standard storage. Turn on to protect with a document password & optional recovery key.'}
                                        </p>
                                        {canManage && isLegacyServerEnc && (
                                            <div className="flex gap-1.5 pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setPasswordModalMode('setup')}
                                                    className="flex-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500"
                                                >
                                                    Upgrade to Password E2EE
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPasswordModalMode('downgrade_legacy')}
                                                    className="rounded-lg border border-stone-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                                                >
                                                    Downgrade
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {isE2ee && (
                                        <E2eeCollaboratorKeyPanel
                                            targetType="word"
                                            docUuid={detail.uuid}
                                            canManage={canManage}
                                            unlockedDek={unlockedDek}
                                        />
                                    )}

                                    <div className="space-y-2.5 pt-1 border-t border-stone-100 dark:border-slate-800">
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Type</span>
                                            <span className="font-medium">Live Word Document</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Word Count</span>
                                            <span className="font-medium">{detail.word_count ?? 0} words</span>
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
                                            <span className="text-slate-400">Encryption</span>
                                            <span className={`font-medium ${detail.is_encrypted ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                                                {detail.is_encrypted ? 'AES-256-GCM at rest' : 'Standard'}
                                            </span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-slate-400">Last Updated</span>
                                            <span className="font-medium">{formatDateTime(detail.updated_at)}</span>
                                        </div>
                                    </div>

                                    {detail.can?.delete && (
                                        <div className="pt-3 border-t border-stone-100 dark:border-slate-800">
                                            <button
                                                type="button"
                                                disabled={deleting}
                                                onClick={handleMoveToBin}
                                                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100 disabled:opacity-50"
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
                                                    <option value="department">Department (Collaborative)</option>
                                                    <option value="company">Company-wide</option>
                                                    <option value="restricted">Restricted (Explicit Grants Only)</option>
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
                                                                    { grantee_type: 'user', grantee_id: users[0]?.id || 1, can_view: true, can_edit: true, can_download: false, can_manage: false },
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
                                                                    { grantee_type: 'department', grantee_id: departments[0]?.id || 1, can_view: true, can_edit: true, can_download: false, can_manage: false },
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
                                                                    setGrants((prev) => prev.map((item, i) => (i === idx ? { ...item, grantee_id: id } : item)))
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
                                                                <input type="checkbox" checked={Boolean(g.can_view)} onChange={(e) => setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_view: e.target.checked } : it)))} /> View
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input type="checkbox" checked={Boolean(g.can_edit)} onChange={(e) => setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_edit: e.target.checked } : it)))} /> Edit
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input type="checkbox" checked={Boolean(g.can_download)} onChange={(e) => setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_download: e.target.checked } : it)))} /> Download
                                                            </label>
                                                            <label className="flex items-center gap-1">
                                                                <input type="checkbox" checked={Boolean(g.can_manage)} onChange={(e) => setGrants((prev) => prev.map((it, i) => (i === idx ? { ...it, can_manage: e.target.checked } : it)))} /> Manage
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
                                            Visibility: <strong className="capitalize text-slate-800 dark:text-slate-100">{detail.visibility}</strong>. Only the creator of this document can share or change access settings.
                                        </div>
                                    )}

                                    <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-2">
                                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Shared History</div>
                                        {grants.length === 0 ? (
                                            <p className="text-[11px] text-slate-400">No explicit shares recorded yet.</p>
                                        ) : (
                                            <div className="space-y-2">
                                                {grants.map((g, idx) => (
                                                    <div key={g.id || idx} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5 text-[11px]">
                                                        <div className="font-medium text-slate-800 dark:text-slate-100">
                                                            {resolveGranteeName(g)}{' '}
                                                            <span className="text-[10px] font-normal uppercase text-slate-400">({g.grantee_type})</span>
                                                        </div>
                                                        <div className="mt-0.5 text-slate-500">
                                                            {[g.can_view && 'View', g.can_edit && 'Edit', g.can_download && 'Download', g.can_manage && 'Manage'].filter(Boolean).join(' · ') || 'No access'}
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

                            {activeTab === 'activity' && (
                                <div className="space-y-2">
                                    {activities.length === 0 ? (
                                        <div className="text-slate-400 text-center py-8">No activity recorded yet.</div>
                                    ) : (
                                        activities.map((act) => (
                                            <div key={act.id} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5">
                                                <div className="font-medium text-slate-800 dark:text-slate-100">{act.summary}</div>
                                                <div className="text-[10px] text-slate-400 mt-1">
                                                    {act.user_name} · {formatDateTime(act.created_at)}
                                                </div>
                                            </div>
                                        ))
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

            {passwordModalMode && detail && (
                <DocumentPasswordModal
                    mode={passwordModalMode}
                    docTitle={detail.title}
                    docUuid={detail.uuid}
                    isLegacyUpgrade={isLegacyServerEnc && passwordModalMode === 'setup'}
                    encryptionMetadata={detail.encryption_metadata}
                    submitLabel={isLegacyServerEnc ? 'Upgrade to Password E2EE' : 'Enable Password Encryption'}
                    onCancel={() => setPasswordModalMode(null)}
                    onSetupComplete={handlePasswordSetupComplete}
                    onDisableComplete={handlePasswordDisableComplete}
                />
            )}
        </>
    );
}
