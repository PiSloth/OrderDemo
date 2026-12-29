import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    AlertTriangle,
    ArrowLeft,
    Download,
    Edit3,
    ExternalLink,
    FileSpreadsheet,
    FileText,
    HelpCircle,
    Info,
    Loader2,
    Lock,
    Maximize2,
    Minimize2,
    Presentation,
    RefreshCw,
    Save,
    Shield,
    Sparkles,
    Trash2,
    Upload,
    Workflow,
} from 'lucide-react';
import AppLayout from '../../Layouts/AppLayout';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import PdfJsViewer from '../../components/documentIntelligence/PdfJsViewer';
import DocxOriginalViewer from '../../components/documentIntelligence/DocxOriginalViewer';
import UniverFileViewer from '../../components/documentIntelligence/UniverFileViewer';
import OnlyOfficeEditor from '../../components/documentIntelligence/OnlyOfficeEditor';
import DrawioEditor from '../../components/documentIntelligence/DrawioEditor';
import DocumentTestQuestionsPane from '../../components/documentIntelligence/DocumentTestQuestionsPane';
import DriveFileDrawer from '../../components/documentIntelligence/DriveFileDrawer';
import DriveSharePanel from '../../components/documentIntelligence/DriveSharePanel';
import DriveWatermarkOverlay from '../../components/documentIntelligence/DriveWatermarkOverlay';
import DriveReauthModal from '../../components/documentIntelligence/DriveReauthModal';
import useDriveContentProtection from '../../Hooks/useDriveContentProtection';

const ONLYOFFICE_EXTENSIONS = ['docx', 'doc', 'odt', 'rtf', 'txt', 'xlsx', 'xls', 'ods', 'csv', 'pptx', 'ppt', 'odp', 'pdf'];
const ONLYOFFICE_EDITABLE_EXTENSIONS = ['docx', 'xlsx', 'pptx'];
const UNIVER_PREVIEW_EXTENSIONS = ['docx', 'txt', 'xlsx', 'csv'];

const SUMMARY_MODES = [
    { id: 'short', label: 'Short Summary' },
    { id: 'detailed', label: 'Detailed Summary' },
    { id: 'key_points', label: 'Key Points' },
    { id: 'procedures', label: 'Procedures & Rules' },
    { id: 'dates_responsibilities', label: 'Dates & Responsibilities' },
];

export default function Show({
    documentUuid,
    canManage = false,
    canUpload = false,
    onlyOfficeEnabled = false,
    questionPermissions = {},
    folders: initialFolders = [],
    departments = [],
    branches = [],
    users = [],
    roles = [],
}) {
    const canViewQuestions = Boolean(questionPermissions?.view || canManage);
    const canCreateQuestions = Boolean(questionPermissions?.create || canManage);
    const canUpdateQuestions = Boolean(questionPermissions?.update || canManage);
    const canDeleteQuestions = Boolean(questionPermissions?.delete || canManage);

    const [doc, setDoc] = useState(null);
    const [folders, setFolders] = useState(initialFolders);
    const [loading, setLoading] = useState(true);
    const [showInfoDrawer, setShowInfoDrawer] = useState(false);
    const [showQuestionsPane, setShowQuestionsPane] = useState(false);
    const [questions, setQuestions] = useState([]);
    const [preferUniverViewer] = useState(() => {
        if (typeof window === 'undefined') return false;
        return new URLSearchParams(window.location.search).get('editor') === 'univer';
    });
    const [openInOnlyOffice, setOpenInOnlyOffice] = useState(() => {
        if (typeof window === 'undefined') return false;
        return new URLSearchParams(window.location.search).get('editor') === 'onlyoffice';
    });
    const [univerReloadKey, setUniverReloadKey] = useState(0);
    const [openingOnlyOffice, setOpeningOnlyOffice] = useState(false);
    const [forceFallbackViewer, setForceFallbackViewer] = useState(false);
    const [onlyOfficeReloadKey, setOnlyOfficeReloadKey] = useState(0);
    const [onlyOfficeState, setOnlyOfficeState] = useState('loading');
    const [togglingLiveEdit, setTogglingLiveEdit] = useState(false);
    const [isLiveEditing, setIsLiveEditing] = useState(false);
    const [savingVersion, setSavingVersion] = useState(false);
    const [convertingLive, setConvertingLive] = useState(false);
    const [showConvertWordModal, setShowConvertWordModal] = useState(false);
    const univerViewerRef = useRef(null);
    const viewerRef = useRef(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [summaryMode, setSummaryMode] = useState('short');
    const [summaryResult, setSummaryResult] = useState(null);
    const [summarizing, setSummarizing] = useState(false);

    const [versionFile, setVersionFile] = useState(null);
    const [versionNotes, setVersionNotes] = useState('');
    const [uploadingVersion, setUploadingVersion] = useState(false);

    const [grants, setGrants] = useState([]);
    const [visibility, setVisibility] = useState('restricted');
    const [newGrantType, setNewGrantType] = useState('department');
    const [newGrantId, setNewGrantId] = useState('');
    const [reauthState, setReauthState] = useState(null);

    const backToDriveUrl = (() => {
        if (typeof window !== 'undefined') {
            const sp = new URLSearchParams(window.location.search);
            const fromSection = sp.get('from_section');
            const fromFolder = sp.get('from_folder');
            if (fromSection || fromFolder) {
                const p = new URLSearchParams();
                if (fromSection && fromSection !== 'drive') p.set('section', fromSection);
                if (fromFolder) p.set('folder', fromFolder);
                const qs = p.toString();
                return qs ? `/document-intelligence?${qs}` : '/document-intelligence';
            }
        }
        if (doc?.folder?.id) {
            return `/document-intelligence?folder=${doc.folder.id}`;
        }
        if (typeof window !== 'undefined') {
            try {
                const saved = window.sessionStorage.getItem('di_last_drive_url');
                if (saved && saved.startsWith('/document-intelligence')) return saved;
            } catch {}
        }
        return '/document-intelligence';
    })();

    useDriveContentProtection({
        canPrint: doc?.can?.print !== false,
        canCopy: doc?.can?.copy !== false,
        auditContext: doc?.uuid ? { itemType: 'document', itemIdentifier: doc.uuid } : null,
    });

    const loadDoc = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axios.get(`/api/v1/di/documents/${documentUuid}`);
            const data = res.data?.data;
            setDoc(data);
            setVisibility(data?.visibility || 'restricted');
            setGrants(data?.permissions || []);
            setQuestions(Array.isArray(data?.questions) ? data.questions : []);
            if (preferUniverViewer && canManage && data?.live_edit_enabled) {
                setIsLiveEditing(true);
            }
        } catch (err) {
            if (err?.response?.status === 423 && err?.response?.data?.requires_reauth) {
                setReauthState({
                    title: err.response.data.title || 'Protected Document',
                    sensitivityLabel: err.response.data.sensitivity_label || 'strictly_confidential',
                });
            } else {
                toast.error('Unable to load document details.');
            }
        } finally {
            setLoading(false);
        }
    }, [documentUuid]);

    useEffect(() => {
        loadDoc();
    }, [loadDoc]);

    useEffect(() => {
        const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === viewerRef.current);
        document.addEventListener('fullscreenchange', syncFullscreen);
        return () => document.removeEventListener('fullscreenchange', syncFullscreen);
    }, []);

    const toggleFullscreen = async () => {
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else {
                await viewerRef.current?.requestFullscreen();
            }
        } catch {
            toast.error('Fullscreen mode is unavailable in this browser.');
        }
    };

    const handleSummarize = async () => {
        setSummarizing(true);
        try {
            const res = await axios.post(`/api/v1/di/documents/${documentUuid}/summarize`, {
                mode: summaryMode,
            });
            setSummaryResult(res.data?.data);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Summarization failed.');
        } finally {
            setSummarizing(false);
        }
    };

    const handleStatusChange = async (newStatus) => {
        try {
            const res = await axios.patch(`/api/v1/di/documents/${documentUuid}`, { status: newStatus });
            setDoc(res.data?.data);
            toast.success(`Document status updated to ${newStatus}.`);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Status update failed.');
        }
    };

    const handleReindex = async () => {
        try {
            await axios.post(`/api/v1/di/documents/${documentUuid}/reindex`);
            toast.success('Re-indexing queued.');
            loadDoc();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Re-index failed.');
        }
    };

    const handleUploadVersion = async (e) => {
        e.preventDefault();
        if (!versionFile) return;
        setUploadingVersion(true);
        try {
            const fd = new FormData();
            fd.append('file', versionFile);
            if (versionNotes) fd.append('change_notes', versionNotes);
            const res = await axios.post(`/api/v1/di/documents/${documentUuid}/versions`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setDoc(res.data?.data);
            setVersionFile(null);
            setVersionNotes('');
            toast.success('New version uploaded & queued for indexing.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Version upload failed.');
        } finally {
            setUploadingVersion(false);
        }
    };

    const handleAddGrant = () => {
        if (!newGrantId) return;
        const idNum = Number(newGrantId);
        if (grants.some((g) => g.grantee_type === newGrantType && Number(g.grantee_id) === idNum)) return;
        setGrants((prev) => [
            ...prev,
            { grantee_type: newGrantType, grantee_id: idNum, can_view: true, can_download: false, can_summarize: true, can_manage: false },
        ]);
        setNewGrantId('');
    };

    const handleSavePermissions = async () => {
        try {
            const res = await axios.put(`/api/v1/di/documents/${documentUuid}/permissions`, {
                visibility,
                grants,
            });
            setDoc(res.data?.data);
            toast.success('Permissions saved.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save permissions.');
        }
    };

    const isSideBySideQuestions = Boolean(showQuestionsPane && canViewQuestions);
    const hideChrome = isFullscreen || isSideBySideQuestions;

    if (loading) {
        return (
            <AppLayout title="Document Detail">
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                    <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading document...
                </div>
            </AppLayout>
        );
    }

    if (!doc) {
        if (reauthState) {
            return (
                <AppLayout title="Protected Document">
                    <DriveReauthModal
                        open={true}
                        title={reauthState.title}
                        sensitivityLabel={reauthState.sensitivityLabel}
                        onVerified={() => {
                            setReauthState(null);
                            setOnlyOfficeReloadKey((k) => k + 1);
                            loadDoc();
                        }}
                        onCancel={() => router.visit(backToDriveUrl)}
                    />
                </AppLayout>
            );
        }

        return (
            <AppLayout title="Document Not Found">
                <div className="py-20 text-center text-sm text-slate-500">Document not found.</div>
            </AppLayout>
        );
    }

    const rev = doc.current_version;
    const ext = (rev?.file_extension || '').toLowerCase();
    const isPdf = ext === 'pdf';
    const isDocx = ext === 'docx';
    const isExcel = ['xlsx', 'xls', 'csv'].includes(ext);
    const isWordOrTxt = ['docx', 'txt'].includes(ext);
    const isPresentation = ['pptx', 'ppt', 'odp'].includes(ext);
    const isDiagram = ext === 'drawio';
    const isOnlyOfficeSupported = ONLYOFFICE_EXTENSIONS.includes(ext);
    const isOnlyOfficeEditable = ONLYOFFICE_EDITABLE_EXTENSIONS.includes(ext);
    const isDocOrExcel = ['docx', 'doc', 'odt', 'rtf', 'xlsx', 'xls', 'ods', 'csv'].includes(ext);
    const isUniverPreviewable = UNIVER_PREVIEW_EXTENSIONS.includes(ext);
    const canEditDoc = Boolean((doc?.can?.edit ?? doc?.can?.manage ?? canManage) && !doc?.is_locked);
    const canEditInOnlyOffice = Boolean(onlyOfficeEnabled && isOnlyOfficeEditable && canEditDoc);
    // Word/Doc and Excel files always open in OnlyOffice (view-only for viewers, editable for editors) instead of Univer JS
    const useOnlyOffice = isDocOrExcel
        ? Boolean(onlyOfficeEnabled && !forceFallbackViewer && !preferUniverViewer && isOnlyOfficeSupported)
        : isUniverPreviewable
          ? Boolean(onlyOfficeEnabled && !forceFallbackViewer && !preferUniverViewer && openInOnlyOffice && canEditInOnlyOffice)
          : Boolean(onlyOfficeEnabled && !forceFallbackViewer && !preferUniverViewer && isOnlyOfficeSupported);
    const isOnlyOfficeEditing = Boolean(useOnlyOffice && canEditDoc && doc.live_edit_enabled && isOnlyOfficeEditable);
    const isDiagramEditing = Boolean(isDiagram && canManage && doc.live_edit_enabled);
    const isFullPageViewer = isExcel || isWordOrTxt || isPdf || isPresentation || isDiagram || isOnlyOfficeSupported;

    const handleOpenInOnlyOffice = async () => {
        if (!doc?.uuid || !canEditInOnlyOffice || openingOnlyOffice) return;
        setOpeningOnlyOffice(true);
        try {
            if (!doc.live_edit_enabled) {
                const res = await axios.patch(`/api/v1/di/documents/${doc.uuid}`, {
                    live_edit_enabled: true,
                });
                if (res.data?.data) {
                    setDoc(res.data.data);
                }
            }
            setForceFallbackViewer(false);
            setOpenInOnlyOffice(true);
            setOnlyOfficeReloadKey((k) => k + 1);
            if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.set('editor', 'onlyoffice');
                window.history.replaceState({}, '', url.toString());
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to open document in OnlyOffice.');
        } finally {
            setOpeningOnlyOffice(false);
        }
    };

    const handleBackToUniverPreview = () => {
        setOpenInOnlyOffice(false);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('editor');
            window.history.replaceState({}, '', url.toString());
        }
        setUniverReloadKey((k) => k + 1);
        loadDoc();
    };

    const handleToggleOnlyOfficeEdit = async () => {
        if (!doc?.uuid || togglingLiveEdit) return;
        const nextVal = !Boolean(doc.live_edit_enabled);
        setTogglingLiveEdit(true);
        try {
            const res = await axios.patch(`/api/v1/di/documents/${doc.uuid}`, {
                live_edit_enabled: nextVal,
            });
            const updated = res.data?.data;
            if (updated) {
                setDoc(updated);
                setOnlyOfficeReloadKey((k) => k + 1);
            }
            toast.success(nextVal ? 'Switched to OnlyOffice Edit mode.' : 'Switched to View Only mode.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to change edit mode.');
        } finally {
            setTogglingLiveEdit(false);
        }
    };

    const handleOpenAsLiveCopy = async (replaceSource = false) => {
        if (convertingLive) return;
        setConvertingLive(true);
        try {
            const res = await axios.post(`/api/v1/di/documents/${doc.uuid}/open-as-live`, {
                replace_source: replaceSource,
            });
            if (res.data?.url) {
                setShowConvertWordModal(false);
                toast.success(
                    isExcel
                        ? 'Opened as Live Knowledge Sheet!'
                        : replaceSource
                          ? 'Converted to Live Word (MySQL) with no duplicate file!'
                          : 'Opened as Live Word Document!'
                );
                router.visit(res.data.url);
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to convert to live document.');
        } finally {
            setConvertingLive(false);
        }
    };

    if (isFullPageViewer) {
        const liveEditAllowed = Boolean(!isPdf && canManage && doc.live_edit_enabled);
        const activeEditingBadge = useOnlyOffice
            ? isOnlyOfficeEditing
            : isDiagram
              ? isDiagramEditing
              : Boolean(isLiveEditing && liveEditAllowed);

        return (
            <div
                ref={viewerRef}
                className={`fixed inset-0 flex bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
                    isSideBySideQuestions ? 'z-40' : 'z-20'
                } ${hideChrome ? 'lg:pl-0' : 'lg:pl-[84px]'}`}
            >
                <Head title={`${doc.title} — STT Drive`} />
                <Toaster position="top-right" />
                <DriveWatermarkOverlay enabled={Boolean(doc?.watermark?.enabled)} text={doc?.watermark?.text || ''} />
                {!hideChrome && <AppAsideBar />}

                <div className="flex flex-1 min-w-0 flex-col h-full">
                    {/* Full-Page Top Bar (hidden in side-by-side Document + Test Builder mode) */}
                    {!isSideBySideQuestions && (
                    <header className="shrink-0 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <Link
                                href={backToDriveUrl}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                title="Back to STT Drive"
                            >
                                <ArrowLeft className="h-4 w-4" />
                            </Link>
                            <div
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${
                                    isPdf
                                        ? 'bg-rose-600'
                                        : isExcel
                                          ? 'bg-emerald-600'
                                          : isPresentation
                                            ? 'bg-amber-600'
                                            : isDiagram
                                              ? 'bg-violet-600'
                                              : 'bg-blue-600'
                                }`}
                            >
                                {isExcel ? (
                                    <FileSpreadsheet className="h-4 w-4" />
                                ) : isPresentation ? (
                                    <Presentation className="h-4 w-4" />
                                ) : isDiagram ? (
                                    <Workflow className="h-4 w-4" />
                                ) : (
                                    <FileText className="h-4 w-4" />
                                )}
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white max-w-[220px] sm:max-w-[380px]">
                                        {doc.title}
                                    </h1>
                                    <span className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                        v{rev?.version ?? 1}
                                    </span>
                                    <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                            activeEditingBadge
                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                                : 'bg-stone-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        {activeEditingBadge ? 'Editing Live' : 'View Only'}
                                    </span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                    {useOnlyOffice
                                        ? isOnlyOfficeEditing
                                            ? `OnlyOffice Editor${onlyOfficeState === 'dirty' ? ' · Unsaved changes' : onlyOfficeState === 'saved' ? ' · Saved' : ''}`
                                            : 'OnlyOffice Viewer'
                                        : isDiagram
                                          ? isDiagramEditing
                                              ? `Diagram Editor${onlyOfficeState === 'dirty' ? ' · Unsaved changes' : onlyOfficeState === 'saving' ? ' · Saving...' : onlyOfficeState === 'saved' ? ' · Saved' : ''}`
                                              : 'Diagram Viewer'
                                          : isPdf
                                            ? 'PDF.js Preview'
                                            : isExcel
                                              ? 'Univer Sheets Preview'
                                              : isPresentation
                                                ? 'Presentation File'
                                                : isUniverPreviewable
                                                  ? 'Univer Docs Preview'
                                                  : isDocx && !isLiveEditing
                                                    ? 'Original Word Preview'
                                                    : 'Univer Docs'}{' '}
                                    · Status: <span className="uppercase">{doc.status}</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {(useOnlyOffice || isDiagram) && (
                                <button
                                    type="button"
                                    onClick={toggleFullscreen}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700"
                                    title={isFullscreen ? 'Exit fullscreen' : 'View fullscreen'}
                                    aria-label={isFullscreen ? 'Exit fullscreen' : 'View fullscreen'}
                                >
                                    {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                                    <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
                                </button>
                            )}
                            {/* Univer Preview -> Reopen in OnlyOffice (permission-gated) */}
                            {!useOnlyOffice && isUniverPreviewable && canEditInOnlyOffice && (
                                <button
                                    type="button"
                                    disabled={openingOnlyOffice}
                                    onClick={handleOpenInOnlyOffice}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                                    title="Reopen this document in OnlyOffice for full editing"
                                >
                                    {openingOnlyOffice ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Edit3 className="h-3.5 w-3.5" />
                                    )}
                                    <span>Edit in OnlyOffice</span>
                                </button>
                            )}

                            {/* OnlyOffice -> Return to lightweight Univer Preview (non-doc/excel only) */}
                            {useOnlyOffice && isUniverPreviewable && !isDocOrExcel && (
                                <button
                                    type="button"
                                    onClick={handleBackToUniverPreview}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700"
                                    title="Close OnlyOffice and return to lightweight Univer web preview"
                                >
                                    <ArrowLeft className="h-3.5 w-3.5" />
                                    <span>Back to Preview</span>
                                </button>
                            )}

                            {/* OnlyOffice Direct Edit Toggle for Editable Uploaded Files */}
                            {useOnlyOffice && (!isUniverPreviewable || isDocOrExcel) && canEditDoc && isOnlyOfficeEditable && (
                                <button
                                    type="button"
                                    disabled={togglingLiveEdit}
                                    onClick={handleToggleOnlyOfficeEdit}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors disabled:opacity-50 ${
                                        isOnlyOfficeEditing
                                            ? 'border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700'
                                            : 'bg-blue-600 text-white hover:bg-blue-500'
                                    }`}
                                    title={
                                        isOnlyOfficeEditing
                                            ? 'Switch back to View Only mode'
                                            : 'Enable live editing directly in OnlyOffice'
                                    }
                                >
                                    {togglingLiveEdit ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : isOnlyOfficeEditing ? (
                                        <Lock className="h-3.5 w-3.5" />
                                    ) : (
                                        <Edit3 className="h-3.5 w-3.5" />
                                    )}
                                    <span>{isOnlyOfficeEditing ? 'Switch to View Only' : 'Edit in OnlyOffice'}</span>
                                </button>
                            )}

                            {/* Diagram Direct Edit Toggle for Managers */}
                            {isDiagram && canManage && (
                                <button
                                    type="button"
                                    disabled={togglingLiveEdit}
                                    onClick={handleToggleOnlyOfficeEdit}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors disabled:opacity-50 ${
                                        isDiagramEditing
                                            ? 'border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700'
                                            : 'bg-violet-600 text-white hover:bg-violet-500'
                                    }`}
                                >
                                    {togglingLiveEdit ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : isDiagramEditing ? (
                                        <Lock className="h-3.5 w-3.5" />
                                    ) : (
                                        <Edit3 className="h-3.5 w-3.5" />
                                    )}
                                    <span>{isDiagramEditing ? 'Switch to View Only' : 'Edit Diagram'}</span>
                                </button>
                            )}

                            {/* Switch back to OnlyOffice when using fallback viewer */}
                            {!useOnlyOffice && onlyOfficeEnabled && isOnlyOfficeSupported && forceFallbackViewer && (
                                <button
                                    type="button"
                                    onClick={() => setForceFallbackViewer(false)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    <span>Open in OnlyOffice</span>
                                </button>
                            )}

                            {/* Fallback Word (.docx/.txt) Live Edit: Convert directly to MySQL Live Word */}
                            {!useOnlyOffice && (!onlyOfficeEnabled || forceFallbackViewer) && isWordOrTxt && canManage && (
                                <button
                                    type="button"
                                    disabled={convertingLive}
                                    onClick={() => setShowConvertWordModal(true)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                                    title="Convert to MySQL Live Word for full editing (replaces uploaded file with no duplicate)"
                                >
                                    <Edit3 className="h-3.5 w-3.5" />
                                    <span>Edit Live</span>
                                </button>
                            )}

                            {/* Fallback Excel Live Edit Controls (Univer Sheets, gated by manage permission + per-file live_edit_enabled) */}
                            {!useOnlyOffice && (!onlyOfficeEnabled || forceFallbackViewer) && isExcel && canManage &&
                                (doc.live_edit_enabled ? (
                                    isLiveEditing ? (
                                        <>
                                            <button
                                                type="button"
                                                disabled={savingVersion}
                                                onClick={() => univerViewerRef.current?.saveNewVersion?.()}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                                                title="Save your live edits as a new version (Ctrl+S)"
                                            >
                                                {savingVersion ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                                <span>{savingVersion ? 'Saving...' : 'Save as New Version'}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setIsLiveEditing(false)}
                                                className="rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                                            >
                                                Done
                                            </button>
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => setIsLiveEditing(true)}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500"
                                        >
                                            <Edit3 className="h-3.5 w-3.5" />
                                            <span>Edit Live</span>
                                        </button>
                                    )
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setShowInfoDrawer(true)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-2.5 py-1.5 text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                                        title="Live Edit is OFF by default. Click to open File Info and turn Live Edit ON."
                                    >
                                        <Lock className="h-3.5 w-3.5" />
                                        <span>Live Edit: Off</span>
                                    </button>
                                ))}

                            {isExcel && canUpload && doc?.can?.duplicate !== false && (
                                <button
                                    type="button"
                                    disabled={convertingLive}
                                    onClick={() => handleOpenAsLiveCopy(false)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-50"
                                    title="Create a collaborative auto-saving Live copy in Drive"
                                >
                                    {convertingLive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5 text-blue-600" />}
                                    <span className="hidden md:inline">Copy to Live Sheet</span>
                                </button>
                            )}

                            {doc.can?.download && rev?.original_filename && (
                                <a
                                    href={`/api/v1/di/documents/${doc.uuid}/download`}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <Download className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">Download</span>
                                </a>
                            )}

                            {/* Test Questions Side-by-Side Toggle */}
                            {canViewQuestions && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowQuestionsPane((prev) => {
                                            const next = !prev;
                                            if (next) setShowInfoDrawer(false);
                                            return next;
                                        });
                                    }}
                                    aria-pressed={showQuestionsPane}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                                        showQuestionsPane
                                            ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500'
                                            : questions.length > 0
                                              ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25'
                                              : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                                    }`}
                                    title={
                                        showQuestionsPane
                                            ? 'Hide side-by-side Test Questions'
                                            : 'Show Test Questions side by side with document'
                                    }
                                >
                                    <HelpCircle className="h-3.5 w-3.5" />
                                    <span>Test Questions</span>
                                    <span
                                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                            showQuestionsPane
                                                ? 'bg-white/20 text-white'
                                                : 'bg-indigo-600 text-white'
                                        }`}
                                    >
                                        {questions.length}
                                    </span>
                                    <span className="text-[10px] uppercase opacity-80">
                                        {showQuestionsPane ? 'ON' : 'OFF'}
                                    </span>
                                </button>
                            )}

                            {/* File Info App Drawer Toggle */}
                            <button
                                type="button"
                                onClick={() => {
                                    setShowInfoDrawer((prev) => {
                                        const next = !prev;
                                        if (next) setShowQuestionsPane(false);
                                        return next;
                                    });
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                                    showInfoDrawer
                                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                        : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                                }`}
                                title="Open File Info, Folder Organize, Share & AI Index"
                            >
                                <Info className="h-3.5 w-3.5" />
                                <span>File Info</span>
                            </button>
                        </div>
                    </header>
                    )}

                    {/* Full-Height File Viewer (OnlyOffice / PDF.js / Original .docx / Univer) + Slide-Over File Info App Drawer */}
                    <div className="flex flex-1 min-h-0 overflow-hidden">
                        {useOnlyOffice ? (
                            <OnlyOfficeEditor
                                type="document"
                                uuid={doc.uuid}
                                reloadKey={onlyOfficeReloadKey}
                                onStateChange={setOnlyOfficeState}
                                onFallback={() => setForceFallbackViewer(true)}
                            />
                        ) : isDiagram ? (
                            <DrawioEditor
                                documentUuid={doc.uuid}
                                version={rev?.version ?? 1}
                                editable={isDiagramEditing}
                                onStateChange={setOnlyOfficeState}
                                onVersionSaved={(updated) => setDoc(updated)}
                            />
                        ) : isPdf ? (
                            <PdfJsViewer
                                documentUuid={doc.uuid}
                                title={doc.title}
                                fullPage={true}
                                canPrint={doc?.can?.print !== false}
                                canCopy={doc?.can?.copy !== false}
                                watermarkText={doc?.watermark?.enabled ? doc?.watermark?.text : ''}
                            />
                        ) : isPresentation ? (
                            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center bg-stone-50 dark:bg-slate-950">
                                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
                                    <FileText className="h-6 w-6" />
                                </div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                                    {doc.title}
                                </div>
                                <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400">
                                    Presentation preview requires OnlyOffice or downloading the file directly.
                                </p>
                                <div className="flex items-center gap-2 mt-1">
                                    {onlyOfficeEnabled && (
                                        <button
                                            type="button"
                                            onClick={() => setForceFallbackViewer(false)}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                                        >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                            Open in OnlyOffice
                                        </button>
                                    )}
                                    {doc.can?.download && rev?.original_filename && (
                                        <a
                                            href={`/api/v1/di/documents/${doc.uuid}/download`}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                                        >
                                            <Download className="h-3.5 w-3.5" />
                                            Download
                                        </a>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <UniverFileViewer
                                ref={univerViewerRef}
                                documentUuid={doc.uuid}
                                mode={isExcel ? 'sheet' : 'doc'}
                                editable={Boolean(isLiveEditing && liveEditAllowed && (!onlyOfficeEnabled || forceFallbackViewer))}
                                reloadKey={univerReloadKey}
                                fullPage={true}
                                onSavingChange={setSavingVersion}
                                onVersionSaved={(updated) => setDoc(updated)}
                            />
                        )}

                        {showQuestionsPane && canViewQuestions && (
                            <DocumentTestQuestionsPane
                                documentUuid={doc.uuid}
                                documentTitle={doc.title}
                                initialQuestions={questions}
                                canCreate={canCreateQuestions}
                                canUpdate={canUpdateQuestions}
                                canDelete={canDeleteQuestions}
                                onClose={() => setShowQuestionsPane(false)}
                                onQuestionsUpdated={(updated) => setQuestions(Array.isArray(updated) ? updated : [])}
                            />
                        )}

                        {showInfoDrawer && (
                            <DriveFileDrawer
                                doc={doc}
                                folders={folders}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                onClose={() => setShowInfoDrawer(false)}
                                onDocUpdated={(updated) => {
                                    const prevLiveEdit = Boolean(doc?.live_edit_enabled);
                                    const prevVersion = doc?.current_version?.version;
                                    const prevControls = JSON.stringify(doc?.security_controls || null);
                                    const prevCan = JSON.stringify(doc?.can || null);
                                    setDoc(updated);
                                    if (!updated?.live_edit_enabled) {
                                        setIsLiveEditing(false);
                                    }
                                    if (
                                        Boolean(updated?.live_edit_enabled) !== prevLiveEdit ||
                                        updated?.current_version?.version !== prevVersion ||
                                        JSON.stringify(updated?.security_controls || null) !== prevControls ||
                                        JSON.stringify(updated?.can || null) !== prevCan
                                    ) {
                                        setOnlyOfficeReloadKey((k) => k + 1);
                                    }
                                }}
                                onDocDeleted={() => router.visit(backToDriveUrl)}
                                onFolderCreated={(created) => setFolders((prev) => [...prev, created])}
                            />
                        )}
                    </div>
                </div>

                {/* Compatibility Warning Modal before converting uploaded .docx to MySQL Live Word */}
                {showConvertWordModal && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]">
                        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                            <div className="flex items-start gap-3 border-b border-stone-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/30 px-5 py-4">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                        Convert to Live Word (Compatible Style)
                                    </h3>
                                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                                        Please review before switching this Word file to Live Edit.
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-3 px-5 py-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                <p>
                                    Converting <strong className="text-slate-900 dark:text-white">{doc.title}</strong> to{' '}
                                    <strong className="text-blue-600 dark:text-blue-400">Live Word (MySQL)</strong> enables
                                    auto-save, inline image &amp; table editing, Test Questions, and instant AI search.
                                </p>
                                <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-1.5">
                                    <p className="font-semibold text-amber-800 dark:text-amber-300">What may change:</p>
                                    <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-900/80 dark:text-amber-200/90">
                                        <li>
                                            Complex Microsoft Word layouts (multi-column pages, headers/footers, custom margins,
                                            or floating shapes) will be adjusted to <strong>Live Word compatible styles</strong>.
                                        </li>
                                        <li>
                                            Text, headings, tables, and embedded images are preserved.
                                        </li>
                                        <li>
                                            To avoid duplicate files and save storage, the uploaded <code>.{ext}</code> file will
                                            be replaced by the new Live Word document.
                                        </li>
                                    </ul>
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/80 px-5 py-3 text-xs">
                                <button
                                    type="button"
                                    disabled={convertingLive}
                                    onClick={() => setShowConvertWordModal(false)}
                                    className="rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={convertingLive}
                                    onClick={() => handleOpenAsLiveCopy(true)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                                >
                                    {convertingLive ? (
                                        <>
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            <span>Converting...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Edit3 className="h-3.5 w-3.5" />
                                            <span>Convert &amp; Edit Live</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <AppLayout
            title={doc.title}
            header={
                <div className="flex items-center gap-3 min-w-0">
                    <Link
                        href={backToDriveUrl}
                        className="rounded-lg border border-stone-200 dark:border-slate-800 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                    <div className="min-w-0">
                        <h1 className="truncate text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                            {doc.title}
                        </h1>
                        <p className="text-xs text-slate-500">
                            v{rev?.version ?? 1} · Status: <strong className="uppercase">{doc.status}</strong> · Indexing:{' '}
                            <strong>{rev?.indexing_status ?? 'none'}</strong>
                        </p>
                    </div>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    {doc.can?.delete && (
                        <button
                            type="button"
                            onClick={async () => {
                                if (!window.confirm(`Move "${doc.title}" to Bin? Only administrators can restore or permanently delete items from Bin.`)) return;
                                try {
                                    await axios.delete(`/api/v1/di/documents/${doc.uuid}`);
                                    toast.success('File moved to Bin.');
                                    router.visit(backToDriveUrl);
                                } catch (err) {
                                    toast.error(err?.response?.data?.message || 'Unable to move file to Bin.');
                                }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                        >
                            <Trash2 className="h-3.5 w-3.5" /> Move to Bin
                        </button>
                    )}
                    {doc.can?.download && rev?.original_filename && (
                        <a
                            href={`/api/v1/di/documents/${doc.uuid}/download`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white"
                        >
                            <Download className="h-3.5 w-3.5" /> Download
                        </a>
                    )}
                </div>
            }
        >
            <Toaster position="top-right" />
            <DriveWatermarkOverlay enabled={Boolean(doc?.watermark?.enabled)} text={doc?.watermark?.text || ''} />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Column: AI Summary & Preview */}
                <div className="lg:col-span-8 space-y-5">
                    {/* AI Summary Panel */}
                    {doc.can?.summarize && (
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div className="flex items-center gap-2">
                                    <Sparkles className="h-4 w-4 text-blue-600" />
                                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                        AI Document Summary
                                    </h2>
                                </div>
                                <div className="flex items-center gap-2">
                                    <select
                                        value={summaryMode}
                                        onChange={(e) => setSummaryMode(e.target.value)}
                                        className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                                    >
                                        {SUMMARY_MODES.map((m) => (
                                            <option key={m.id} value={m.id}>{m.label}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={handleSummarize}
                                        disabled={summarizing}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                                    >
                                        {summarizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                                        <span>{summarizing ? 'Generating...' : 'Generate Summary'}</span>
                                    </button>
                                </div>
                            </div>

                            {summaryResult ? (
                                <div className="rounded-xl bg-stone-50 dark:bg-slate-950/60 border border-stone-200/70 dark:border-slate-800 p-4">
                                    <div className="text-[11px] text-slate-400 mb-2">
                                        Source: {summaryResult.document_title} (v{summaryResult.version}) · Mode: {summaryResult.mode}
                                    </div>
                                    <div className="prose prose-sm dark:prose-invert max-w-none">
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{summaryResult.summary}</ReactMarkdown>
                                    </div>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-400">
                                    Select a summary style above and click Generate Summary for a grounded overview referencing v{rev?.version ?? 1}.
                                </p>
                            )}
                        </div>
                    )}

                    {/* Inline Browser Document Preview & Live Editor (PDF.js / Univer Sheets / Univer Docs) */}
                    {isPdf && (
                        <PdfJsViewer
                            documentUuid={doc.uuid}
                            title={doc.title}
                            canPrint={doc?.can?.print !== false}
                            canCopy={doc?.can?.copy !== false}
                        />
                    )}
                    {isExcel && (
                        <UniverFileViewer
                            documentUuid={doc.uuid}
                            mode="sheet"
                            title={doc.title}
                            canManage={canManage}
                            canCreateLive={canUpload}
                            onVersionSaved={(updated) => setDoc(updated)}
                        />
                    )}
                    {isWordOrTxt && (
                        <UniverFileViewer
                            documentUuid={doc.uuid}
                            mode="doc"
                            title={doc.title}
                            canManage={canManage}
                            canCreateLive={canUpload}
                            onVersionSaved={(updated) => setDoc(updated)}
                        />
                    )}
                </div>

                {/* Right Column: Lifecycle, Version History & Permissions */}
                <div className="lg:col-span-4 space-y-5">
                    {canManage && (
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
                            <h3 className="text-sm font-semibold">Lifecycle & Indexing</h3>
                            <div className="flex flex-wrap gap-1.5">
                                {['draft', 'review', 'approved', 'archived'].map((st) => (
                                    <button
                                        key={st}
                                        type="button"
                                        onClick={() => handleStatusChange(st)}
                                        className={`rounded-lg px-2.5 py-1 capitalize border ${
                                            doc.status === st
                                                ? 'bg-blue-600 text-white border-blue-600'
                                                : 'border-stone-200 dark:border-slate-700'
                                        }`}
                                    >
                                        {st}
                                    </button>
                                ))}
                            </div>
                            {rev?.indexing_error && (
                                <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 p-2 text-rose-600 dark:text-rose-400">
                                    Error: {rev.indexing_error}
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={handleReindex}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-1.5 font-medium"
                            >
                                <RefreshCw className="h-3.5 w-3.5" /> Re-index Current Version
                            </button>

                            <form onSubmit={handleUploadVersion} className="pt-3 border-t border-stone-200 dark:border-slate-800 space-y-2">
                                <div className="font-medium">Upload New Version</div>
                                <input type="file" required onChange={(e) => setVersionFile(e.target.files?.[0] || null)} className="w-full" />
                                <input
                                    type="text"
                                    placeholder="Change notes..."
                                    value={versionNotes}
                                    onChange={(e) => setVersionNotes(e.target.value)}
                                    className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                />
                                <button
                                    type="submit"
                                    disabled={uploadingVersion || !versionFile}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-white disabled:opacity-40"
                                >
                                    <Upload className="h-3.5 w-3.5" /> {uploadingVersion ? 'Uploading...' : 'Upload Version'}
                                </button>
                            </form>
                        </div>
                    )}

                    {/* Version History */}
                    <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs">
                        <h3 className="text-sm font-semibold mb-2.5">Version History</h3>
                        <div className="space-y-2">
                            {(doc.versions || []).map((v) => (
                                <div key={v.id} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5">
                                    <div className="flex items-center justify-between font-medium">
                                        <span>v{v.version} {v.is_current ? '(Current)' : ''}</span>
                                        <span className="uppercase text-[10px] text-slate-400">{v.status}</span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">{v.change_notes || v.original_filename}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Permissions Manager */}
                    {canManage && (
                        <div className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs space-y-3">
                            <div className="flex items-center gap-1.5">
                                <Shield className="h-4 w-4 text-blue-600" />
                                <h3 className="text-sm font-semibold">Share &amp; Access Permissions</h3>
                            </div>
                            <DriveSharePanel
                                itemType="document"
                                itemIdentifier={documentUuid}
                                permissionState={doc.permission_state || null}
                                canShare={Boolean(doc?.can?.share)}
                                users={users}
                                departments={departments}
                                branches={branches}
                                roles={roles}
                                onSaved={(updated) => {
                                    if (updated) {
                                        setDoc(updated);
                                        setVisibility(updated.visibility || 'department');
                                        setGrants(updated.permissions || []);
                                    }
                                }}
                            />
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
