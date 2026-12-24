import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import RagFeedbackBar from '../../Components/AI/RagFeedbackBar';
import {
    AlertCircle,
    Building2,
    CheckCircle2,
    ChevronRight,
    Clock,
    Download,
    ExternalLink,
    File,
    FileCheck2,
    FileSpreadsheet,
    FileText,
    FileUp,
    Folder,
    FolderPlus,
    HardDrive,
    Info,
    LayoutGrid,
    LayoutList,
    Loader2,
    Lock,
    Menu,
    PanelLeft,
    Pencil,
    Pin,
    Plus,
    Presentation,
    RotateCcw,
    Search,
    Send,
    Share2,
    Sparkles,
    Trash2,
    Upload,
    Users,
    Shield,
    Workflow,
    X,
} from 'lucide-react';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import DriveFileDrawer from '../../components/documentIntelligence/DriveFileDrawer';
import FolderInfoDrawer from '../../components/documentIntelligence/FolderInfoDrawer';
import SheetInfoDrawer from '../../components/documentIntelligence/SheetInfoDrawer';
import WordInfoDrawer from '../../components/documentIntelligence/WordInfoDrawer';
import DriveGovernanceView from '../../components/documentIntelligence/DriveGovernanceView';
import SharedAvatarStack from '../../components/documentIntelligence/SharedAvatarStack';

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getFileTypeMeta(ext) {
    const e = (ext || '').toLowerCase();
    if (e === 'pdf') return { Icon: FileText, color: 'text-rose-600', bg: 'bg-rose-50 dark:bg-rose-500/15', label: 'PDF' };
    if (e === 'docx' || e === 'doc') return { Icon: FileText, color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-500/15', label: 'WORD' };
    if (e === 'xlsx' || e === 'xls') return { Icon: FileSpreadsheet, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-500/15', label: 'EXCEL' };
    if (e === 'pptx' || e === 'ppt') return { Icon: Presentation, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-500/15', label: 'SLIDES' };
    if (e === 'drawio') return { Icon: Workflow, color: 'text-violet-600', bg: 'bg-violet-50 dark:bg-violet-500/15', label: 'DIAGRAM' };
    if (e === 'txt' || e === 'md') return { Icon: FileText, color: 'text-slate-600', bg: 'bg-slate-100 dark:bg-slate-800', label: 'TEXT' };
    return { Icon: File, color: 'text-indigo-600', bg: 'bg-indigo-50 dark:bg-indigo-500/15', label: (e || 'DOC').toUpperCase() };
}

function getIndexingBadge(status) {
    if (status === 'completed') return { label: 'AI Indexed', cls: 'text-emerald-600 dark:text-emerald-400', Icon: CheckCircle2 };
    if (status === 'processing' || status === 'pending') return { label: status === 'processing' ? 'Indexing...' : 'Queued', cls: 'text-blue-600 dark:text-blue-400', Icon: Clock };
    if (status === 'failed') return { label: 'Failed', cls: 'text-rose-600 dark:text-rose-400', Icon: AlertCircle };
    return { label: 'Storage', cls: 'text-slate-400', Icon: FileText };
}

function getStatusPill(status) {
    const map = {
        approved: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
        review: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
        draft: 'bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
        archived: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
        superseded: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
    };
    return map[status] || map.draft;
}

const VALID_DRIVE_SECTIONS = ['drive', 'my_department', 'shared', 'ai_docs', 'bin', 'governance', 'qa'];

function buildDriveUrl(section = 'drive', folderId = null) {
    const params = new URLSearchParams();
    if (section && section !== 'drive') {
        params.set('section', section);
    }
    if (folderId) {
        params.set('folder', String(folderId));
    }
    const qs = params.toString();
    return qs ? `/document-intelligence?${qs}` : '/document-intelligence';
}

function isOrgLevelFolder(folder) {
    if (!folder) return false;
    return folder.general_access === 'organization' || (!folder.general_access && folder.visibility === 'company');
}

export default function Index({
    currentUserId = 'user',
    currentUserDepartment = null,
    initialSection = 'drive',
    initialFolderId = null,
    folders: initialFolders = [],
    departments = [],
    branches = [],
    categories = [],
    users = [],
    roles = [],
    canUpload = false,
    isManager = false,
}) {
    const [activeSection, setActiveSection] = useState(() => {
        if (typeof window !== 'undefined') {
            const sec = new URLSearchParams(window.location.search).get('section');
            if (sec && VALID_DRIVE_SECTIONS.includes(sec)) return sec;
        }
        return VALID_DRIVE_SECTIONS.includes(initialSection) ? initialSection : 'drive';
    }); // 'drive' | 'my_department' | 'shared' | 'ai_docs' | 'bin' | 'qa' | 'governance'
    const [viewMode, setViewMode] = useState('list'); // default to 'list' view
    const [showInspector, setShowInspector] = useState(false);
    const [selectedDoc, setSelectedDoc] = useState(null);
    const [inspectedFolder, setInspectedFolder] = useState(null);
    const [folderInspectorTab, setFolderInspectorTab] = useState('details'); // 'details' | 'share' | 'comments'
    const [inspectorType, setInspectorType] = useState('file'); // 'file' | 'sheet' | 'word' | 'folder'
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    const [newMenuOpen, setNewMenuOpen] = useState(false);
    const [contextMenu, setContextMenu] = useState(null); // { x, y } | null

    const [folders, setFolders] = useState(initialFolders);
    const [selectedFolderId, setSelectedFolderId] = useState(() => {
        if (typeof window !== 'undefined') {
            const fParam = new URLSearchParams(window.location.search).get('folder');
            if (fParam && /^\d+$/.test(fParam)) return Number(fParam);
        }
        return initialFolderId ? Number(initialFolderId) : null;
    });
    const [collapsedDeptGroups, setCollapsedDeptGroups] = useState(() => new Set());
    const [collapsedBinGroups, setCollapsedBinGroups] = useState(() => new Set());
    const [binDepartmentFilter, setBinDepartmentFilter] = useState('');

    const [documents, setDocuments] = useState([]);
    const [sheets, setSheets] = useState([]);
    const [wordDocs, setWordDocs] = useState([]);
    const [binItems, setBinItems] = useState([]);
    const [loadingBin, setLoadingBin] = useState(false);
    const [loadingDocs, setLoadingDocs] = useState(true);
    const [aiStatusData, setAiStatusData] = useState(null);
    const [bulkDashboard, setBulkDashboard] = useState(null);
    const [bulkActionBusy, setBulkActionBusy] = useState(false);
    const [loadingAiStatus, setLoadingAiStatus] = useState(false);
    const [reindexingUuid, setReindexingUuid] = useState(null);
    const [reindexingAll, setReindexingAll] = useState(false);
    const fetchSeqRef = useRef(0);
    const [search, setSearch] = useState('');
    const [departmentId, setDepartmentId] = useState('');
    const [categoryId, setCategoryId] = useState('');
    const [statusFilter, setStatusFilter] = useState('');

    // Upload & Folder Modals
    const [showUpload, setShowUpload] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [dragActive, setDragActive] = useState(false);
    const [uploadDropActive, setUploadDropActive] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadForm, setUploadForm] = useState({
        title: '',
        description: '',
        file: null,
        folder_id: '',
        department_id: '',
        company_document_type_id: '',
        status: isManager ? 'approved' : 'review',
        visibility: 'department',
        general_access: 'department',
        general_access_role: 'viewer',
    });

    const [showFolderModal, setShowFolderModal] = useState(false);
    const [folderName, setFolderName] = useState('');
    const [folderVisibility, setFolderVisibility] = useState('department');
    const [folderGeneralAccessRole, setFolderGeneralAccessRole] = useState('viewer');
    const [creatingFolder, setCreatingFolder] = useState(false);
    const [renamingFolder, setRenamingFolder] = useState(null);
    const [renameFolderName, setRenameFolderName] = useState('');
    const [savingFolderRename, setSavingFolderRename] = useState(false);

    const [showSheetModal, setShowSheetModal] = useState(false);
    const [sheetTitle, setSheetTitle] = useState('');
    const [sheetVisibility, setSheetVisibility] = useState('department');
    const [sheetGeneralAccessRole, setSheetGeneralAccessRole] = useState('editor');
    const [creatingSheet, setCreatingSheet] = useState(false);

    const [showWordModal, setShowWordModal] = useState(false);
    const [wordTitle, setWordTitle] = useState('');
    const [wordVisibility, setWordVisibility] = useState('department');
    const [wordGeneralAccessRole, setWordGeneralAccessRole] = useState('viewer');
    const [wordTemplate, setWordTemplate] = useState('blank');
    const [creatingWord, setCreatingWord] = useState(false);

    const [newFileModalType, setNewFileModalType] = useState(null); // null | 'pptx' | 'drawio'
    const [newFileTitle, setNewFileTitle] = useState('');
    const [newFileVisibility, setNewFileVisibility] = useState('department');
    const [newFileGeneralAccessRole, setNewFileGeneralAccessRole] = useState('viewer');
    const [creatingNewFile, setCreatingNewFile] = useState(false);

    // RAG Q&A state
    const [qaConversationUuid, setQaConversationUuid] = useState(null);
    const [qaHistory, setQaHistory] = useState([]);
    const [qaQuestion, setQaQuestion] = useState('');
    const [qaAsking, setQaAsking] = useState(false);
    const recentOpenStorageKey = `stt-drive-recent-opened-${currentUserId}`;
    const [recentOpened, setRecentOpened] = useState(() => {
        try {
            const stored = JSON.parse(window.localStorage.getItem(recentOpenStorageKey) || '[]');
            return Array.isArray(stored) ? stored.slice(0, 5) : [];
        } catch {
            return [];
        }
    });

    const buildFileUrl = useCallback((type, uuid) => {
        const base = type === 'word'
            ? `/document-intelligence/docs/${uuid}`
            : type === 'sheet'
              ? `/document-intelligence/sheets/${uuid}`
              : `/document-intelligence/${uuid}`;
        const params = new URLSearchParams();
        if (activeSection && activeSection !== 'drive') {
            params.set('from_section', activeSection);
        } else {
            params.set('from_section', 'drive');
        }
        if (selectedFolderId) {
            params.set('from_folder', String(selectedFolderId));
        }
        return `${base}?${params.toString()}`;
    }, [activeSection, selectedFolderId]);

    const recordRecentOpen = (type, item) => {
        if (!item?.uuid) return;
        const url = type === 'word'
            ? `/document-intelligence/docs/${item.uuid}`
            : type === 'sheet'
              ? `/document-intelligence/sheets/${item.uuid}`
              : `/document-intelligence/${item.uuid}`;
        const entry = {
            type,
            uuid: item.uuid,
            title: item.title || 'Untitled file',
            extension: item.current_version?.file_extension || item.extension || (type === 'word' ? 'docx' : type === 'sheet' ? 'xlsx' : ''),
            url,
            opened_at: new Date().toISOString(),
        };
        setRecentOpened((previous) => {
            const next = [entry, ...previous.filter((recent) => !(recent.type === type && recent.uuid === item.uuid))].slice(0, 5);
            try {
                window.localStorage.setItem(recentOpenStorageKey, JSON.stringify(next));
            } catch {
                // Keep recent items for this page session when browser storage is unavailable.
            }
            return next;
        });
    };

    const fetchDocuments = useCallback(async ({ silent = false } = {}) => {
        const seq = ++fetchSeqRef.current;
        if (!silent) {
            setLoadingDocs(true);
        }
        try {
            const scopeParam = activeSection === 'my_department'
                ? 'my_department'
                : activeSection === 'shared'
                  ? 'shared'
                  : activeSection === 'drive'
                    ? 'drive'
                    : undefined;
            const loadLiveItems = activeSection === 'drive' || activeSection === 'my_department' || activeSection === 'shared';
            const useFolderFilter = activeSection === 'drive' || activeSection === 'my_department' || (activeSection === 'shared' && Boolean(selectedFolderId));
            const folderFilterParams = {
                folder_id: useFolderFilter && selectedFolderId ? selectedFolderId : undefined,
                root_only: (activeSection === 'drive' || activeSection === 'my_department') && !selectedFolderId ? 1 : undefined,
            };

            const [docRes, sheetRes, wordRes, aiStatusRes] = await Promise.all([
                axios.get('/api/v1/di/documents', {
                    params: {
                        search: search || undefined,
                        ...folderFilterParams,
                        department_id: departmentId || undefined,
                        category_id: categoryId || undefined,
                        status: statusFilter || undefined,
                        ai_enabled: activeSection === 'ai_docs' ? 1 : undefined,
                        scope: scopeParam,
                        per_page: (activeSection === 'drive' || activeSection === 'my_department') ? 100 : undefined,
                    },
                }),
                loadLiveItems
                    ? axios.get('/api/v1/di/sheets', {
                          params: {
                              search: search || undefined,
                              ...folderFilterParams,
                              department_id: departmentId || undefined,
                              scope: scopeParam,
                          },
                      })
                    : Promise.resolve({ data: { data: [] } }),
                loadLiveItems
                    ? axios.get('/api/v1/di/word-docs', {
                          params: {
                              search: search || undefined,
                              ...folderFilterParams,
                              department_id: departmentId || undefined,
                              scope: scopeParam,
                          },
                      })
                    : Promise.resolve({ data: { data: [] } }),
                activeSection === 'ai_docs'
                    ? axios.get('/api/v1/di/documents/ai-indexing-status').catch(() => ({ data: { data: null } }))
                    : Promise.resolve({ data: { data: null } }),
            ]);
            if (seq !== fetchSeqRef.current) return; // Ignore stale response from rapid folder switching
            setDocuments(docRes.data?.data ?? []);
            setSheets(sheetRes.data?.data ?? []);
            setWordDocs(wordRes.data?.data ?? []);
            if (activeSection === 'ai_docs') {
                setAiStatusData(aiStatusRes.data?.data ?? null);
            }
        } catch {
            if (seq === fetchSeqRef.current) {
                toast.error('Failed to load drive items.');
            }
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoadingDocs(false);
            }
        }
    }, [search, selectedFolderId, departmentId, categoryId, statusFilter, activeSection]);

    const fetchBin = useCallback(async () => {
        if (!isManager) return;
        setLoadingBin(true);
        try {
            const res = await axios.get('/api/v1/di/bin', {
                params: { search: search || undefined },
            });
            setBinItems(res.data?.data ?? []);
        } catch {
            toast.error('Failed to load Bin items.');
        } finally {
            setLoadingBin(false);
        }
    }, [isManager, search]);

    useEffect(() => {
        if (activeSection === 'bin') {
            fetchBin();
        } else if (activeSection !== 'qa' && activeSection !== 'governance') {
            fetchDocuments();
        }
    }, [fetchDocuments, fetchBin, activeSection]);

    useEffect(() => {
        if (activeSection !== 'drive') return undefined;
        const recordOpenedLink = (event) => {
            const anchor = event.target.closest?.('a[href]');
            if (!anchor) return;
            let pathname;
            try {
                pathname = new URL(anchor.href, window.location.origin).pathname;
            } catch {
                return;
            }
            const match = pathname.match(/^\/document-intelligence\/(docs|sheets)\/([^/]+)$|^\/document-intelligence\/([^/]+)$/);
            if (!match) return;
            const type = match[1] === 'docs' ? 'word' : match[1] === 'sheets' ? 'sheet' : 'file';
            const uuid = match[2] || match[3];
            const item = type === 'word'
                ? wordDocs.find((entry) => entry.uuid === uuid)
                : type === 'sheet'
                  ? sheets.find((entry) => entry.uuid === uuid)
                  : documents.find((entry) => entry.uuid === uuid);
            if (item) recordRecentOpen(type, item);
        };
        document.addEventListener('click', recordOpenedLink, true);
        return () => document.removeEventListener('click', recordOpenedLink, true);
    }, [activeSection, documents, wordDocs, sheets]);

    useEffect(() => {
        if (!contextMenu) return;
        const close = () => setContextMenu(null);
        const onKey = (e) => {
            if (e.key === 'Escape') close();
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', close);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', close);
        };
    }, [contextMenu]);

    const handlePaneContextMenu = (e) => {
        if (activeSection !== 'drive' && activeSection !== 'my_department') return;
        e.preventDefault();
        if (!canUpload) return;

        // Ignore right-clicks directly on interactive items/buttons so it triggers on empty pane space
        if (e.target.closest('[data-drive-item="true"]')) {
            setContextMenu(null);
            return;
        }

        const zoom = parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
        const menuW = 224;
        const menuH = 190;
        const rawX = e.clientX / zoom;
        const rawY = e.clientY / zoom;
        const maxX = window.innerWidth / zoom - menuW - 12;
        const maxY = window.innerHeight / zoom - menuH - 12;

        setContextMenu({
            x: Math.max(12, Math.min(rawX, maxX)),
            y: Math.max(12, Math.min(rawY, maxY)),
        });
    };

    const currentFolder = useMemo(
        () => folders.find((f) => Number(f.id) === Number(selectedFolderId)) || null,
        [folders, selectedFolderId]
    );

    const { driveRootFolders, myDeptRootFolders } = useMemo(() => {
        const orgRoots = [];
        const deptRoots = [];
        const deptIdNum = currentUserDepartment?.id ? Number(currentUserDepartment.id) : null;
        for (const f of folders) {
            const pid = f.parent_id ? Number(f.parent_id) : null;
            if (pid) continue;
            if (isOrgLevelFolder(f)) {
                orgRoots.push(f);
            } else if (deptIdNum && Number(f.department_id) === deptIdNum) {
                deptRoots.push(f);
            }
        }
        return { driveRootFolders: orgRoots, myDeptRootFolders: deptRoots };
    }, [folders, currentUserDepartment]);

    const breadcrumbFolders = useMemo(() => {
        if (!selectedFolderId) return [];
        const trail = [];
        const guard = new Set();
        let cursor = folders.find((f) => Number(f.id) === Number(selectedFolderId));
        while (cursor && !guard.has(cursor.id)) {
            guard.add(cursor.id);
            trail.unshift(cursor);
            cursor = cursor.parent_id ? folders.find((f) => Number(f.id) === Number(cursor.parent_id)) : null;
        }
        return trail;
    }, [folders, selectedFolderId]);

    const driveHome = activeSection === 'drive' && !selectedFolderId;
    const recentCreatedFiles = useMemo(() => {
        if (!driveHome) return [];
        const today = new Date().toDateString();
        return [
            ...documents.map((item) => ({ type: 'file', item, extension: item.current_version?.file_extension })),
            ...wordDocs.map((item) => ({ type: 'word', item, extension: 'docx' })),
            ...sheets.map((item) => ({ type: 'sheet', item, extension: 'xlsx' })),
        ]
            .filter(({ item }) => item.created_at && new Date(item.created_at).toDateString() === today)
            .sort((a, b) => new Date(b.item.created_at) - new Date(a.item.created_at))
            .slice(0, 8)
            .map(({ type, item, extension }) => ({
                type,
                uuid: item.uuid,
                title: item.title,
                extension,
                url: buildFileUrl(type, item.uuid),
                timestamp: item.created_at,
            }));
    }, [driveHome, documents, wordDocs, sheets, buildFileUrl]);

    const recentlyOpenedFiles = driveHome ? recentOpened.slice(0, 5) : [];

    // Keep URL & sessionStorage in sync with active tab + folder so Back restores exact folder
    const navigateDrive = useCallback((nextSection, nextFolderId = null, { replace = false } = {}) => {
        const safeSection = VALID_DRIVE_SECTIONS.includes(nextSection) ? nextSection : 'drive';
        const safeFolderId = nextFolderId ? Number(nextFolderId) : null;
        setActiveSection(safeSection);
        setSelectedFolderId(safeFolderId);
        setSelectedDoc(null);
        setInspectedFolder(null);
        setShowInspector(false);
        setMobileSidebarOpen(false);
        if (typeof window !== 'undefined') {
            const targetUrl = buildDriveUrl(safeSection, safeFolderId);
            const currentUrl = window.location.pathname + window.location.search;
            if (currentUrl !== targetUrl) {
                window.history[replace ? 'replaceState' : 'pushState']({ section: safeSection, folderId: safeFolderId }, '', targetUrl);
            }
            try {
                window.sessionStorage.setItem('di_last_drive_url', targetUrl);
            } catch {}
        }
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        try {
            window.sessionStorage.setItem('di_last_drive_url', buildDriveUrl(activeSection, selectedFolderId));
        } catch {}
        const onPopState = () => {
            const params = new URLSearchParams(window.location.search);
            const sec = params.get('section');
            const fParam = params.get('folder');
            setActiveSection(sec && VALID_DRIVE_SECTIONS.includes(sec) ? sec : 'drive');
            setSelectedFolderId(fParam && /^\d+$/.test(fParam) ? Number(fParam) : null);
            setSelectedDoc(null);
            setInspectedFolder(null);
            setShowInspector(false);
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, [activeSection, selectedFolderId]);

    const selectFolderWithPath = (folderId, targetSection = null) => {
        const nextSection = targetSection || (activeSection === 'my_department' || activeSection === 'shared' ? activeSection : 'drive');
        navigateDrive(nextSection, folderId);
    };

    const toggleDeptGroup = (deptKey) => {
        setCollapsedDeptGroups((prev) => {
            const next = new Set(prev);
            if (next.has(deptKey)) next.delete(deptKey);
            else next.add(deptKey);
            return next;
        });
    };

    const toggleBinGroup = (deptKey) => {
        setCollapsedBinGroups((prev) => {
            const next = new Set(prev);
            if (next.has(deptKey)) next.delete(deptKey);
            else next.add(deptKey);
            return next;
        });
    };

    const openFolderInspector = (folder, tab = 'details') => {
        if (!folder) return;
        setSelectedDoc(null);
        setInspectedFolder(folder);
        setFolderInspectorTab(tab);
        setInspectorType('folder');
        setShowInspector(true);
    };

    const visibleSubFolders = useMemo(() => {
        if (activeSection === 'my_department') {
            if (selectedFolderId) {
                return folders.filter((f) => Number(f.parent_id) === Number(selectedFolderId));
            }
            return myDeptRootFolders;
        }
        if (activeSection === 'shared') {
            if (selectedFolderId) {
                return folders.filter((f) => Number(f.parent_id) === Number(selectedFolderId));
            }
            return folders.filter((f) => Boolean(f.is_shared_with_me));
        }
        if (activeSection !== 'drive') return [];
        return selectedFolderId
            ? folders.filter((f) => Number(f.parent_id) === Number(selectedFolderId))
            : driveRootFolders;
    }, [folders, selectedFolderId, activeSection, myDeptRootFolders, driveRootFolders]);

    const companyDriveDeptGroups = useMemo(() => {
        if (!driveHome) return [];
        const groups = new Map();
        const ensureGroup = (deptObj) => {
            const name = deptObj?.name || 'Organization / General';
            if (!groups.has(name)) {
                groups.set(name, {
                    key: name,
                    name,
                    folders: [],
                    wordDocs: [],
                    sheets: [],
                    documents: [],
                });
            }
            return groups.get(name);
        };
        visibleSubFolders.forEach((f) => ensureGroup(f.department).folders.push(f));
        wordDocs.forEach((w) => ensureGroup(w.department).wordDocs.push(w));
        sheets.forEach((s) => ensureGroup(s.department).sheets.push(s));
        documents.forEach((d) => ensureGroup(d.department).documents.push(d));

        return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [driveHome, visibleSubFolders, wordDocs, sheets, documents]);

    const binDepartments = useMemo(() => {
        const set = new Set();
        binItems.forEach((it) => set.add(it.department_name || 'Unassigned / Organization'));
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [binItems]);

    const groupedBinItems = useMemo(() => {
        const map = new Map();
        for (const item of binItems) {
            const deptName = item.department_name || 'Unassigned / Organization';
            if (binDepartmentFilter && deptName !== binDepartmentFilter) continue;
            if (!map.has(deptName)) map.set(deptName, []);
            map.get(deptName).push(item);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, items]) => ({ key: name, name, items }));
    }, [binItems, binDepartmentFilter]);

    const openUploadWithFile = (file) => {
        if (!canUpload) {
            toast.error('You do not have upload permission.');
            return;
        }
        const baseTitle = file ? file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ') : '';
        setUploadForm((prev) => ({
            ...prev,
            file: file || prev.file,
            title: prev.title || baseTitle,
            folder_id: selectedFolderId ? String(selectedFolderId) : prev.folder_id,
        }));
        setUploadProgress(0);
        setShowUpload(true);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setDragActive(false);
        const dropped = e.dataTransfer?.files?.[0];
        if (dropped) {
            openUploadWithFile(dropped);
        }
    };

    const handleUploadSubmit = async (e) => {
        e.preventDefault();
        if (!uploadForm.file || !uploadForm.title.trim()) {
            toast.error('Please enter a title and select a file.');
            return;
        }

        setUploading(true);
        setUploadProgress(0);
        try {
            const fd = new FormData();
            fd.append('title', uploadForm.title.trim());
            if (uploadForm.description) fd.append('description', uploadForm.description);
            fd.append('file', uploadForm.file);
            if (uploadForm.folder_id || selectedFolderId) {
                fd.append('folder_id', uploadForm.folder_id || selectedFolderId);
            }
            if (uploadForm.department_id) {
                fd.append('department_id', uploadForm.department_id);
            } else if (activeSection === 'my_department' && currentUserDepartment?.id) {
                fd.append('department_id', String(currentUserDepartment.id));
            }
            if (uploadForm.company_document_type_id) fd.append('company_document_type_id', uploadForm.company_document_type_id);
            fd.append('status', uploadForm.status);
            fd.append('general_access', uploadForm.general_access || uploadForm.visibility || 'department');
            fd.append('general_access_role', uploadForm.general_access_role || 'viewer');
            fd.append('ai_enabled', '0');

            const res = await axios.post('/api/v1/di/documents', fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
                onUploadProgress: (event) => {
                    if (!event.total) return;
                    setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
                },
            });

            const created = res.data?.data;
            if (created) {
                const targetFolderId = uploadForm.folder_id || selectedFolderId || null;
                if (Number(targetFolderId || 0) === Number(selectedFolderId || 0)) {
                    setDocuments((prev) => [created, ...prev.filter((d) => d.uuid !== created.uuid)]);
                }
            }

            toast.success('File uploaded to Drive.');
            setShowUpload(false);
            setUploadForm((prev) => ({ ...prev, title: '', description: '', file: null }));
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Upload failed.');
        } finally {
            setUploading(false);
        }
    };

    const handleCreateFolder = async (e) => {
        e.preventDefault();
        if (!folderName.trim()) return;
        setCreatingFolder(true);
        try {
            const defaultAccess = activeSection === 'drive' && !selectedFolderId ? 'organization' : folderVisibility;
            const res = await axios.post('/api/v1/di/folders', {
                name: folderName.trim(),
                parent_id: selectedFolderId || null,
                department_id: activeSection === 'my_department' && currentUserDepartment?.id ? currentUserDepartment.id : undefined,
                general_access: defaultAccess,
                general_access_role: folderGeneralAccessRole,
            });
            if (res.data?.data) {
                setFolders((prev) => [...prev, res.data.data]);
            }
            setFolderName('');
            setShowFolderModal(false);
            toast.success('Folder created.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to create folder.');
        } finally {
            setCreatingFolder(false);
        }
    };

    const openRenameFolderModal = (folder) => {
        if (!folder) return;
        setRenamingFolder(folder);
        setRenameFolderName(folder.name || '');
    };

    const removeFolderFromState = (deletedFolder) => {
        if (!deletedFolder?.id) return;
        const deletedId = Number(deletedFolder.id);
        setFolders((prev) => {
            const toRemove = new Set([deletedId]);
            let added = true;
            while (added) {
                added = false;
                prev.forEach((f) => {
                    if (f.parent_id && toRemove.has(Number(f.parent_id)) && !toRemove.has(Number(f.id))) {
                        toRemove.add(Number(f.id));
                        added = true;
                    }
                });
            }
            return prev.filter((f) => !toRemove.has(Number(f.id)));
        });
        if (selectedFolderId && Number(selectedFolderId) === deletedId) {
            navigateDrive(activeSection, deletedFolder.parent_id ? Number(deletedFolder.parent_id) : null, { replace: true });
        }
        if (inspectedFolder && Number(inspectedFolder.id) === deletedId) {
            setInspectedFolder(null);
            setShowInspector(false);
        }
    };

    const handleDeleteFolder = async (folder) => {
        if (!folder?.id) return;
        const isEmpty = folder.is_empty !== undefined ? Boolean(folder.is_empty) : (folder.documents_count ?? 0) === 0;
        if (!isEmpty) {
            toast.error('Folder cannot be deleted because it still contains files.');
            return;
        }
        if (!window.confirm(`Delete empty folder "${folder.name}"?`)) return;
        try {
            await axios.delete(`/api/v1/di/folders/${folder.id}`);
            removeFolderFromState(folder);
            toast.success('Folder deleted.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to delete folder.');
        }
    };

    const handleRenameFolder = async (e) => {
        e.preventDefault();
        if (!renamingFolder || !renameFolderName.trim()) return;
        setSavingFolderRename(true);
        try {
            const res = await axios.patch(`/api/v1/di/folders/${renamingFolder.id}`, {
                name: renameFolderName.trim(),
            });
            const updated = res.data?.data;
            if (updated) {
                setFolders((prev) =>
                    prev
                        .map((f) => (Number(f.id) === Number(updated.id) ? { ...f, ...updated } : f))
                        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                );
            }
            setRenamingFolder(null);
            setRenameFolderName('');
            toast.success('Folder renamed.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to rename folder.');
        } finally {
            setSavingFolderRename(false);
        }
    };

    const refreshAiStatus = async () => {
        setLoadingAiStatus(true);
        try {
            const [statusRes, dashRes] = await Promise.all([
                axios.get('/api/v1/di/documents/ai-indexing-status'),
                axios.get('/api/v1/di/indexing/dashboard').catch(() => null),
            ]);
            setAiStatusData(statusRes.data?.data ?? null);
            if (dashRes?.data?.data) {
                setBulkDashboard(dashRes.data.data);
            }
        } catch {
            toast.error('Failed to refresh AI indexing status.');
        } finally {
            setLoadingAiStatus(false);
        }
    };

    const handleReindexSingle = async (uuid, title) => {
        if (reindexingUuid) return;
        setReindexingUuid(uuid);
        try {
            await axios.post(`/api/v1/di/documents/${uuid}/reindex`, { async: true, force_batch: true });
            toast.success(`Background indexing queued for "${title}".`);
            await refreshAiStatus();
            fetchDocuments();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Re-index request failed.');
        } finally {
            setReindexingUuid(null);
        }
    };

    const handleReindexAllNeeded = async () => {
        const targets = (aiStatusData?.needs_reindex || []).filter((item) => item.can_manage);
        if (targets.length === 0 || reindexingAll) return;
        setReindexingAll(true);
        try {
            const res = await axios.post('/api/v1/di/indexing/sessions', {
                document_uuids: targets.map((item) => item.uuid),
            });
            const data = res.data?.data;
            toast.success(
                res.data?.message || `Started bulk indexing session for ${data?.total_documents ?? targets.length} file(s).`
            );
            await refreshAiStatus();
            fetchDocuments();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to start bulk indexing session.');
        } finally {
            setReindexingAll(false);
        }
    };

    const handleBulkPauseResume = async (shouldPause) => {
        if (bulkActionBusy) return;
        setBulkActionBusy(true);
        try {
            const endpoint = shouldPause ? '/api/v1/di/indexing/pause' : '/api/v1/di/indexing/resume';
            const res = await axios.post(endpoint);
            toast.success(res.data?.message || (shouldPause ? 'Indexing paused.' : 'Indexing resumed.'));
            await refreshAiStatus();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Action failed.');
        } finally {
            setBulkActionBusy(false);
        }
    };

    const handleRetryFailedBatches = async () => {
        if (bulkActionBusy) return;
        setBulkActionBusy(true);
        try {
            const res = await axios.post('/api/v1/di/indexing/retry-failed-batches');
            toast.success(res.data?.message || 'Retried failed batches.');
            await refreshAiStatus();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Retry failed.');
        } finally {
            setBulkActionBusy(false);
        }
    };

    const handleCreateSheet = async (e) => {
        e.preventDefault();
        if (!sheetTitle.trim()) return;
        setCreatingSheet(true);
        try {
            const res = await axios.post('/api/v1/di/documents/create-blank', {
                type: 'xlsx',
                title: sheetTitle.trim(),
                folder_id: selectedFolderId || null,
                department_id: activeSection === 'my_department' && currentUserDepartment?.id ? currentUserDepartment.id : undefined,
                general_access: sheetVisibility,
                general_access_role: sheetGeneralAccessRole,
            });
            const created = res.data?.data;
            setSheetTitle('');
            setShowSheetModal(false);
            if (created?.uuid) {
                setDocuments((prev) => [created, ...prev.filter((d) => d.uuid !== created.uuid)]);
                toast.success('Spreadsheet (.xlsx) created.');
                recordRecentOpen('file', created);
                router.visit(buildFileUrl('file', created.uuid));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to create spreadsheet.');
        } finally {
            setCreatingSheet(false);
        }
    };

    const handleCreateWordDoc = async (e) => {
        e.preventDefault();
        if (!wordTitle.trim()) return;
        setCreatingWord(true);
        try {
            const res = await axios.post('/api/v1/di/documents/create-blank', {
                type: 'docx',
                title: wordTitle.trim(),
                folder_id: selectedFolderId || null,
                department_id: activeSection === 'my_department' && currentUserDepartment?.id ? currentUserDepartment.id : undefined,
                general_access: wordVisibility,
                general_access_role: wordGeneralAccessRole,
                template: wordTemplate,
            });
            const created = res.data?.data;
            setWordTitle('');
            setWordTemplate('blank');
            setShowWordModal(false);
            if (created?.uuid) {
                setDocuments((prev) => [created, ...prev.filter((d) => d.uuid !== created.uuid)]);
                toast.success('Word Document (.docx) created.');
                recordRecentOpen('file', created);
                router.visit(buildFileUrl('file', created.uuid));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to create Word document.');
        } finally {
            setCreatingWord(false);
        }
    };

    const handleCreateExtraFile = async (e) => {
        e.preventDefault();
        if (!newFileModalType || !newFileTitle.trim()) return;
        const targetType = newFileModalType;
        setCreatingNewFile(true);
        try {
            const res = await axios.post('/api/v1/di/documents/create-blank', {
                type: targetType,
                title: newFileTitle.trim(),
                folder_id: selectedFolderId || null,
                department_id: activeSection === 'my_department' && currentUserDepartment?.id ? currentUserDepartment.id : undefined,
                general_access: newFileVisibility,
                general_access_role: newFileGeneralAccessRole,
            });
            const created = res.data?.data;
            setNewFileTitle('');
            setNewFileModalType(null);
            if (created?.uuid) {
                setDocuments((prev) => [created, ...prev.filter((d) => d.uuid !== created.uuid)]);
                toast.success(targetType === 'pptx' ? 'PowerPoint (.pptx) created.' : 'Diagram (.drawio) created.');
                recordRecentOpen('file', created);
                router.visit(buildFileUrl('file', created.uuid));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || `Failed to create ${targetType === 'pptx' ? 'PowerPoint' : 'Diagram'}.`);
        } finally {
            setCreatingNewFile(false);
        }
    };

    const handleMoveItemToBin = async (type, uuid, title) => {
        if (!window.confirm(`Move "${title}" to Bin? Only administrators can restore or permanently delete items from Bin.`)) {
            return;
        }
        const endpoint =
            type === 'file'
                ? `/api/v1/di/documents/${uuid}`
                : type === 'word'
                  ? `/api/v1/di/word-docs/${uuid}`
                  : `/api/v1/di/sheets/${uuid}`;
        try {
            await axios.delete(endpoint);
            toast.success(`"${title}" moved to Bin.`);
            if (selectedDoc?.uuid === uuid) {
                setSelectedDoc(null);
                setShowInspector(false);
            }
            if (type === 'file') {
                setDocuments((prev) => prev.filter((d) => d.uuid !== uuid));
            } else if (type === 'word') {
                setWordDocs((prev) => prev.filter((w) => w.uuid !== uuid));
            } else {
                setSheets((prev) => prev.filter((s) => s.uuid !== uuid));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to move item to Bin.');
        }
    };

    const handleRestoreBinItem = async (item) => {
        try {
            await axios.post(`/api/v1/di/bin/${item.type}/${item.uuid}/restore`);
            toast.success(`Restored "${item.title}" to Company Drive.`);
            fetchBin();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Restore failed.');
        }
    };

    const handleForceDeleteBinItem = async (item) => {
        if (!window.confirm(`Permanently delete "${item.title}"? This action cannot be undone.`)) {
            return;
        }
        try {
            await axios.delete(`/api/v1/di/bin/${item.type}/${item.uuid}/force`);
            toast.success(`"${item.title}" permanently deleted.`);
            fetchBin();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Permanent delete failed.');
        }
    };

    const handleAskDocuments = async (e) => {
        e.preventDefault();
        const q = qaQuestion.trim();
        if (!q || qaAsking) return;

        setQaQuestion('');
        setQaAsking(true);
        setQaHistory((prev) => [...prev, { role: 'user', text: q }]);

        try {
            const res = await axios.post('/api/v1/di/qa/ask', {
                question: q,
                conversation_uuid: qaConversationUuid || undefined,
                department_id: departmentId || undefined,
                category_id: categoryId || undefined,
            });
            const data = res.data?.data;
            if (data?.conversation_uuid) {
                setQaConversationUuid(data.conversation_uuid);
            }
            setQaHistory((prev) => [
                ...prev,
                {
                    role: 'assistant',
                    text: data?.answer || '',
                    insufficient: Boolean(data?.insufficient_evidence),
                    citations: data?.citations ?? [],
                    diagnostic_id: data?.diagnostic_id ?? null,
                    message_id: data?.message_id ?? null,
                },
            ]);
        } catch (err) {
            const msg = err?.response?.data?.message || 'Unable to answer right now.';
            toast.error(msg);
            setQaHistory((prev) => [...prev, { role: 'assistant', text: msg, error: true, citations: [] }]);
        } finally {
            setQaAsking(false);
        }
    };

    const sidebarContent = (
        <div className="flex h-full flex-col bg-[#F8FAFD] dark:bg-slate-950 px-3 py-4 select-none">
            {/* Brand Title */}
            <div className="flex items-center justify-between px-2 mb-4">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                        <HardDrive className="h-4 w-4" />
                    </div>
                    <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white leading-tight">
                            STT Drive
                        </div>
                        <div className="text-[10px] text-slate-500">Company Workspace</div>
                    </div>
                </div>
                {mobileSidebarOpen && (
                    <button type="button" onClick={() => setMobileSidebarOpen(false)} className="md:hidden p-1 text-slate-400">
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {/* Google Drive "+ New" Button */}
            {canUpload && (
                <div className="relative mb-4">
                    <button
                        type="button"
                        onClick={() => setNewMenuOpen((v) => !v)}
                        className="inline-flex items-center gap-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-700 px-5 py-3 text-sm font-medium text-slate-800 dark:text-white shadow-sm hover:shadow hover:bg-blue-50/40 dark:hover:bg-slate-800 transition-all"
                    >
                        <Plus className="h-5 w-5 text-blue-600" />
                        <span>New</span>
                    </button>

                    {newMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-20" onClick={() => setNewMenuOpen(false)} />
                            <div className="absolute left-0 top-full mt-1.5 z-30 w-52 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        setShowFolderModal(true);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <FolderPlus className="h-4 w-4 text-slate-500" />
                                    <span>New folder</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        openUploadWithFile(null);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <Upload className="h-4 w-4 text-blue-600" />
                                    <span>File upload</span>
                                </button>
                                <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        setShowWordModal(true);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <FileText className="h-4 w-4 text-blue-600" />
                                    <span>New Word Document</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        setShowSheetModal(true);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                                    <span>New Knowledge Sheet</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        setNewFileTitle('');
                                        setNewFileModalType('pptx');
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <Presentation className="h-4 w-4 text-amber-600" />
                                    <span>New PowerPoint</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewMenuOpen(false);
                                        setNewFileTitle('');
                                        setNewFileModalType('drawio');
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <Workflow className="h-4 w-4 text-violet-600" />
                                    <span>New Diagram</span>
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Primary Drive Navigation (clean top-level tabs — no subfolder tree) */}
            <nav className="flex-1 overflow-y-auto space-y-0.5 text-[13px] pr-0.5">
                <button
                    type="button"
                    onClick={() => navigateDrive('drive', null)}
                    className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                        activeSection === 'drive' && !selectedFolderId
                            ? 'bg-blue-100/90 text-blue-800 dark:bg-blue-500/25 dark:text-blue-200'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    }`}
                >
                    <HardDrive className="h-4 w-4 shrink-0" />
                    <span className="truncate">Company Drive</span>
                </button>

                <div>
                    <button
                        type="button"
                        onClick={() => navigateDrive('my_department', null)}
                        className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                            activeSection === 'my_department' && !selectedFolderId
                                ? 'bg-indigo-100/90 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Building2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                        <span className="truncate flex-1 text-left">My department</span>
                        <Pin className="h-3 w-3 shrink-0 text-indigo-500/80" title="Pinned folder" />
                    </button>
                    {currentUserDepartment?.name && (
                        <div className="pl-10 pr-3 pb-0.5 text-[10px] text-slate-400 truncate">
                            {currentUserDepartment.name}
                        </div>
                    )}
                </div>

                <div className="my-2 border-t border-stone-200/70 dark:border-slate-800/80" />

                <button
                    type="button"
                    onClick={() => navigateDrive('shared', null)}
                    className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                        activeSection === 'shared'
                            ? 'bg-blue-100/80 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    }`}
                >
                    <Users className="h-4 w-4 shrink-0 text-blue-600" />
                    <span>Shared with me</span>
                </button>

                <button
                    type="button"
                    onClick={() => navigateDrive('ai_docs', null)}
                    className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                        activeSection === 'ai_docs'
                            ? 'bg-blue-100/80 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    }`}
                >
                    <Sparkles className="h-4 w-4 shrink-0 text-indigo-500" />
                    <span>AI-Indexed Files</span>
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setMobileSidebarOpen(false);
                        router.visit('/ai?mode=documents');
                    }}
                    className="flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                >
                    <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
                    <span>Ask Documents (Q&A)</span>
                </button>

                <button
                    type="button"
                    onClick={() => navigateDrive('governance', null)}
                    className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                        activeSection === 'governance'
                            ? 'bg-indigo-100/80 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    }`}
                >
                    <Shield className="h-4 w-4 shrink-0 text-indigo-600" />
                    <span>Security &amp; Governance</span>
                </button>

                {isManager && (
                    <button
                        type="button"
                        onClick={() => navigateDrive('bin', null)}
                        className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 font-medium transition-colors ${
                            activeSection === 'bin'
                                ? 'bg-rose-100/80 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Trash2 className="h-4 w-4 shrink-0 text-rose-500" />
                        <span>Bin</span>
                    </button>
                )}
            </nav>
        </div>
    );

    return (
        <div className="fixed inset-0 flex overflow-hidden bg-[#F8FAFD] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px]">
            <Head title="STT Drive" />
            <Toaster position="top-right" />
            <AppAsideBar showMobileFloatingTrigger={false} />

            {/* Desktop Drive Left Rail */}
            <aside className="hidden md:block w-64 shrink-0 h-full">{sidebarContent}</aside>

            {/* Mobile Drive Drawer */}
            {mobileSidebarOpen && (
                <div className="fixed inset-0 z-[230] md:hidden flex">
                    <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileSidebarOpen(false)} />
                    <div className="relative z-10 w-64 max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
                </div>
            )}

            {/* Main Right Area */}
            <div className="flex flex-1 flex-col min-w-0 h-full pr-0 sm:pr-3 pb-0 sm:pb-3">
                {/* Google Drive Top Search Bar */}
                <header className="flex shrink-0 items-center justify-between gap-3 px-3 sm:px-4 py-2.5">
                    <div className="flex items-center gap-1.5 flex-1 max-w-2xl">
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('toggle-main-aside'))}
                            className="inline-flex lg:hidden rounded-full p-2 text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                            aria-label="Open workspace navigation"
                        >
                            <Menu className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileSidebarOpen(true)}
                            className="inline-flex md:hidden rounded-full p-2 text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                            aria-label="Open Drive folders"
                        >
                            <PanelLeft className="h-4 w-4" />
                        </button>

                        <div className="relative flex-1">
                            <Search className="h-4 w-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search in Company Drive..."
                                className="w-full rounded-full border-0 bg-[#E9EEF6] dark:bg-slate-900 pl-11 pr-9 py-2.5 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/40 transition-all"
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch('')}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-700"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Right Toolbar: View Toggle & Inspector */}
                    {activeSection !== 'qa' && (
                        <div className="flex shrink-0 items-center gap-1.5">
                            <div className="inline-flex rounded-full border border-stone-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                                <button
                                    type="button"
                                    onClick={() => setViewMode('list')}
                                    title="List layout"
                                    className={`rounded-full p-1.5 transition-colors ${
                                        viewMode === 'list' ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' : 'text-slate-500'
                                    }`}
                                >
                                    <LayoutList className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('grid')}
                                    title="Grid layout"
                                    className={`rounded-full p-1.5 transition-colors ${
                                        viewMode === 'grid' ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' : 'text-slate-500'
                                    }`}
                                >
                                    <LayoutGrid className="h-4 w-4" />
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    if (!showInspector && activeSection === 'drive' && currentFolder && !selectedDoc) setInspectorType('folder');
                                    setShowInspector((v) => !v);
                                }}
                                title={activeSection === 'drive' && currentFolder && !selectedDoc ? 'View folder properties' : 'View details'}
                                className={`rounded-full p-2 transition-colors ${
                                    showInspector
                                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                            >
                                <Info className="h-4 w-4" />
                            </button>
                        </div>
                    )}
                </header>

                {/* White Rounded Drive Surface + Optional Right Inspector */}
                <div className="flex flex-1 min-h-0 gap-3">
                    <main
                        onDragOver={(e) => {
                            if (canUpload && activeSection !== 'qa') {
                                e.preventDefault();
                                setDragActive(true);
                            }
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={handleDrop}
                        className={`relative flex-1 flex flex-col min-w-0 rounded-none sm:rounded-2xl bg-white dark:bg-slate-900 border border-stone-200/70 dark:border-slate-800 overflow-hidden ${
                            dragActive ? 'ring-2 ring-blue-500 bg-blue-50/30' : ''
                        }`}
                    >
                        {activeSection === 'qa' ? (
                            /* RAG Q&A Surface */
                            <div className="flex flex-1 flex-col min-h-0">
                                <div className="flex items-center justify-between border-b border-stone-200/80 dark:border-slate-800 px-5 py-3">
                                    <div className="flex items-center gap-2">
                                        <Sparkles className="h-4 w-4 text-blue-600" />
                                        <h1 className="text-sm font-semibold">Ask Documents (Grounded RAG Q&A)</h1>
                                    </div>
                                    <span className="text-[11px] text-slate-400">Only searches approved, authorized files</span>
                                </div>

                                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                                    {qaHistory.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center h-full text-center py-12">
                                            <div className="h-12 w-12 rounded-2xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 flex items-center justify-center mb-3">
                                                <Sparkles className="h-6 w-6" />
                                            </div>
                                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                                Ask anything about your company documents
                                            </h2>
                                            <p className="mt-1 text-xs text-slate-500 max-w-md">
                                                Answers include verified source citations with document version, page number, and section title.
                                            </p>
                                        </div>
                                    ) : (
                                        qaHistory.map((item, i) => (
                                            <div key={i} className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                                <div
                                                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                                                        item.role === 'user'
                                                            ? 'bg-blue-600 text-white'
                                                            : item.insufficient
                                                                ? 'border border-amber-200 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-950/30'
                                                                : 'border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60'
                                                    }`}
                                                >
                                                    <div className="prose prose-sm dark:prose-invert max-w-none">
                                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.text}</ReactMarkdown>
                                                    </div>
                                                    {Array.isArray(item.citations) && item.citations.length > 0 && (
                                                        <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-slate-800 space-y-1.5">
                                                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                                Verified Sources
                                                            </div>
                                                            {item.citations.map((cit) => (
                                                                <a
                                                                    key={`${cit.chunk_id}-${cit.source_index}`}
                                                                    href={`/document-intelligence/${cit.document_uuid}`}
                                                                    rel="noopener noreferrer"
                                                                    className="block rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 hover:border-blue-400 transition-colors"
                                                                >
                                                                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                                                                        <span className="truncate">
                                                                            [SOURCE {cit.source_index}] {cit.document_title} (v{cit.version})
                                                                        </span>
                                                                        <span className="shrink-0 text-[10px] text-slate-400">
                                                                            {cit.page_number ? `Page ${cit.page_number}` : ''}
                                                                            {cit.section_title ? ` · ${cit.section_title}` : ''}
                                                                        </span>
                                                                    </div>
                                                                    <p className="mt-1 text-[11px] text-slate-500 line-clamp-2">{cit.excerpt}</p>
                                                                </a>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {item.role === 'assistant' && item.diagnostic_id && (
                                                        <RagFeedbackBar
                                                            diagnosticId={item.diagnostic_id}
                                                            messageId={item.message_id || null}
                                                            compact
                                                        />
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                    {qaAsking && (
                                        <div className="flex items-center gap-2 text-xs text-slate-400">
                                            <Loader2 className="h-4 w-4 animate-spin" /> Searching authorized documents...
                                        </div>
                                    )}
                                </div>

                                <form
                                    onSubmit={handleAskDocuments}
                                    className="border-t border-stone-200/80 dark:border-slate-800 p-3 flex items-center gap-2"
                                >
                                    <input
                                        type="text"
                                        value={qaQuestion}
                                        onChange={(e) => setQaQuestion(e.target.value)}
                                        placeholder="Ask a question about company policies, SOPs, or guidelines..."
                                        disabled={qaAsking}
                                        className="flex-1 rounded-full border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 px-4 py-2 text-sm focus:border-blue-500 focus:ring-0"
                                    />
                                    <button
                                        type="submit"
                                        disabled={qaAsking || !qaQuestion.trim()}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                                    >
                                        <Send className="h-4 w-4" /> Ask
                                    </button>
                                </form>
                            </div>
                        ) : activeSection === 'governance' ? (
                            <div className="flex-1 min-h-0 overflow-y-auto p-5">
                                <DriveGovernanceView
                                    isManager={isManager}
                                    departments={departments}
                                    users={users}
                                />
                            </div>
                        ) : activeSection === 'bin' && isManager ? (
                            /* Admin-Only Drive Bin Surface */
                            <div className="flex flex-1 flex-col min-h-0">
                                <div className="shrink-0 px-5 pt-4 pb-3 border-b border-stone-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-lg font-medium text-slate-900 dark:text-white flex items-center gap-2">
                                            <Trash2 className="h-5 w-5 text-rose-500" />
                                            Bin (Admin Only)
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Deleted Drive files, Word documents, and Knowledge Sheets grouped by owning department.
                                        </p>
                                    </div>
                                    {binDepartments.length > 0 && (
                                        <select
                                            value={binDepartmentFilter}
                                            onChange={(e) => setBinDepartmentFilter(e.target.value)}
                                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                                        >
                                            <option value="">All Departments ({binItems.length})</option>
                                            {binDepartments.map((name) => (
                                                <option key={name} value={name}>
                                                    {name}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>

                                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                                    {loadingBin ? (
                                        <div className="flex items-center justify-center py-16 text-xs text-slate-400">
                                            <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading Bin...
                                        </div>
                                    ) : groupedBinItems.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center py-20 text-center text-slate-400">
                                            <Trash2 className="h-10 w-10 mb-2 opacity-30" />
                                            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Bin is empty</p>
                                            <p className="text-xs mt-1">Deleted files, Word documents, and Knowledge Sheets will appear here.</p>
                                        </div>
                                    ) : (
                                        groupedBinItems.map((group) => {
                                            const isCollapsed = collapsedBinGroups.has(group.key);
                                            return (
                                                <div
                                                    key={group.key}
                                                    className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleBinGroup(group.key)}
                                                        className="flex w-full items-center justify-between gap-2 bg-stone-50/80 dark:bg-slate-950/60 px-4 py-2.5 text-left hover:bg-stone-100/80 dark:hover:bg-slate-800/60"
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <Building2 className="h-4 w-4 text-rose-500 shrink-0" />
                                                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                                                {group.name}
                                                            </span>
                                                            <span className="rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-2 py-0.5 text-[10px] font-semibold">
                                                                {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                                                            </span>
                                                        </div>
                                                        <span className="text-xs text-slate-400">{isCollapsed ? '▸' : '▾'}</span>
                                                    </button>
                                                    {!isCollapsed && (
                                                        <div className="overflow-x-auto">
                                                            <table className="w-full text-xs text-left">
                                                                <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                                                                    <tr>
                                                                        <th className="py-2.5 pl-4 pr-3">Name</th>
                                                                        <th className="py-2.5 px-2">Type</th>
                                                                        <th className="py-2.5 px-2">Owner</th>
                                                                        <th className="py-2.5 px-2">Deleted At</th>
                                                                        <th className="py-2.5 pl-2 pr-4 text-right">Admin Actions</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                                    {group.items.map((item) => (
                                                                        <tr key={`${item.type}-${item.uuid}`} className="hover:bg-stone-50 dark:hover:bg-slate-800/40">
                                                                            <td className="py-2.5 pl-4 pr-3 font-medium text-slate-800 dark:text-slate-100">
                                                                                {item.title}
                                                                            </td>
                                                                            <td className="py-2.5 px-2">
                                                                                <span className="rounded-full bg-stone-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                                                                                    {item.type === 'word' ? 'Live Word' : item.type === 'sheet' ? 'Live Sheet' : (item.extension || 'File')}
                                                                                </span>
                                                                            </td>
                                                                            <td className="py-2.5 px-2 text-slate-500">{item.owner_name}</td>
                                                                            <td className="py-2.5 px-2 text-slate-500">{formatDate(item.deleted_at)}</td>
                                                                            <td className="py-2.5 pl-2 pr-4 text-right">
                                                                                <div className="inline-flex items-center gap-1.5">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => handleRestoreBinItem(item)}
                                                                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                                                                                    >
                                                                                        <RotateCcw className="h-3 w-3" /> Restore
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => handleForceDeleteBinItem(item)}
                                                                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                                                                                    >
                                                                                        <Trash2 className="h-3 w-3" /> Delete Forever
                                                                                    </button>
                                                                                </div>
                                                                            </td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                        ) : (
                            /* Google Drive Files & Folders Surface */
                            <>
                                {/* Breadcrumb + Filter Chips */}
                                <div className="shrink-0 px-5 pt-4 pb-3 border-b border-stone-100 dark:border-slate-800/80 space-y-2.5">
                                    <div className="flex items-center gap-1.5 text-lg font-normal text-slate-800 dark:text-slate-100">
                                        <button
                                            type="button"
                                            onClick={() => navigateDrive(activeSection, null)}
                                            className="rounded-lg px-2 py-0.5 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                                        >
                                            {activeSection === 'my_department'
                                                ? `My department${currentUserDepartment?.name ? ` (${currentUserDepartment.name})` : ''}`
                                                : activeSection === 'shared'
                                                  ? 'Shared with me'
                                                  : activeSection === 'ai_docs'
                                                    ? 'AI-Indexed Files'
                                                    : 'Company Drive'}
                                        </button>
                                        {breadcrumbFolders.map((bf, idx) => (
                                            <React.Fragment key={bf.id}>
                                                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                                                <button
                                                    type="button"
                                                    onClick={() => selectFolderWithPath(bf.id)}
                                                    className={`rounded-lg px-2 py-0.5 truncate max-w-[200px] hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors ${
                                                        idx === breadcrumbFolders.length - 1
                                                            ? 'font-medium text-slate-900 dark:text-white'
                                                            : 'text-slate-600 dark:text-slate-300'
                                                    }`}
                                                >
                                                    {bf.name}
                                                </button>
                                                {idx === breadcrumbFolders.length - 1 && bf.can_rename && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openRenameFolderModal(bf)}
                                                        className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 hover:text-blue-600 dark:hover:bg-slate-800 transition-colors"
                                                        title="Rename this folder"
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </React.Fragment>
                                        ))}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <select
                                            value={categoryId}
                                            onChange={(e) => setCategoryId(e.target.value)}
                                            className="rounded-lg border border-stone-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                                        >
                                            <option value="">Type: All</option>
                                            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                        <select
                                            value={departmentId}
                                            onChange={(e) => setDepartmentId(e.target.value)}
                                            className="rounded-lg border border-stone-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                                        >
                                            <option value="">Department: All</option>
                                            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                                        </select>
                                        <select
                                            value={statusFilter}
                                            onChange={(e) => setStatusFilter(e.target.value)}
                                            className="rounded-lg border border-stone-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                                        >
                                            <option value="">Status: All</option>
                                            <option value="approved">Approved</option>
                                            <option value="review">In Review</option>
                                            <option value="draft">Draft</option>
                                            <option value="archived">Archived</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Scrollable Drive Body (Right-click empty space for quick "+ New" menu) */}
                                <div
                                    onContextMenu={handlePaneContextMenu}
                                    onClick={() => setContextMenu(null)}
                                    onScroll={() => contextMenu && setContextMenu(null)}
                                    className="flex-1 overflow-y-auto px-5 py-4 space-y-6"
                                >
                                    {/* AI Indexing Completion Rate & Re-index Needed Panel (AI-Indexed Files view) */}
                                    {activeSection === 'ai_docs' && aiStatusData?.summary && (
                                        <section className="space-y-4">
                                            <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-gradient-to-br from-slate-50/90 to-blue-50/40 dark:from-slate-900 dark:to-slate-900/70 p-4 shadow-xs">
                                                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
                                                            <Sparkles className="h-4 w-4" />
                                                        </div>
                                                        <div>
                                                            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                                                AI Indexing Completion Rate
                                                            </h2>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                {aiStatusData.summary.completed_count} of {aiStatusData.summary.total_enabled} AI-enabled files are up to date
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className={`text-xl font-bold tabular-nums ${
                                                                aiStatusData.summary.completion_rate >= 100
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : aiStatusData.summary.completion_rate >= 70
                                                                      ? 'text-blue-600 dark:text-blue-400'
                                                                      : 'text-amber-600 dark:text-amber-400'
                                                            }`}
                                                        >
                                                            {aiStatusData.summary.completion_rate}%
                                                        </span>
                                                        <button
                                                            type="button"
                                                            disabled={loadingAiStatus}
                                                            onClick={refreshAiStatus}
                                                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-700 disabled:opacity-50"
                                                            title="Refresh AI indexing stats"
                                                        >
                                                            <RotateCcw className={`h-3.5 w-3.5 ${loadingAiStatus ? 'animate-spin' : ''}`} />
                                                            <span>Refresh</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Progress Bar */}
                                                <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-200/80 dark:bg-slate-800">
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-500 ${
                                                            aiStatusData.summary.completion_rate >= 100
                                                                ? 'bg-emerald-500'
                                                                : aiStatusData.summary.completion_rate >= 70
                                                                  ? 'bg-blue-600'
                                                                  : 'bg-amber-500'
                                                        }`}
                                                        style={{ width: `${Math.min(100, Math.max(0, aiStatusData.summary.completion_rate))}%` }}
                                                    />
                                                </div>

                                                {/* Breakdown Pills */}
                                                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-2.5 py-0.5 text-slate-700 dark:text-slate-200">
                                                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                                        Uploaded Files Indexed: <strong>{aiStatusData.summary.file_docs_completed}/{aiStatusData.summary.file_docs_enabled}</strong>
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 px-2.5 py-0.5 text-slate-700 dark:text-slate-200">
                                                        <FileText className="h-3 w-3 text-blue-500" />
                                                        Live Word (MySQL Instant): <strong>{aiStatusData.summary.live_word_enabled}</strong>
                                                    </span>
                                                    {aiStatusData.summary.version_mismatch_count > 0 && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 dark:bg-amber-500/20 px-2.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                                                            <AlertCircle className="h-3 w-3" />
                                                            Version Mismatch: {aiStatusData.summary.version_mismatch_count}
                                                        </span>
                                                    )}
                                                    {aiStatusData.summary.pending_count > 0 && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100/80 dark:bg-sky-500/20 px-2.5 py-0.5 font-semibold text-sky-800 dark:text-sky-300">
                                                            <Clock className="h-3 w-3" />
                                                            Queued: {aiStatusData.summary.pending_count}
                                                        </span>
                                                    )}
                                                    {aiStatusData.summary.failed_count > 0 && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 dark:bg-rose-500/20 px-2.5 py-0.5 font-semibold text-rose-800 dark:text-rose-300">
                                                            <AlertCircle className="h-3 w-3" />
                                                            Failed: {aiStatusData.summary.failed_count}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Bulk Free-Tier Quota & Resumable Batch Monitor */}
                                                {bulkDashboard && (
                                                    <div className="mt-4 rounded-xl border border-stone-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/80 p-3.5 text-xs">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span className="font-semibold text-slate-900 dark:text-white">
                                                                    Rate-Limited Batch Queue
                                                                </span>
                                                                <span className="rounded-full bg-blue-50 dark:bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                                                    {bulkDashboard.rate_limiter?.provider} · {bulkDashboard.rate_limiter?.model}
                                                                </span>
                                                                {bulkDashboard.rate_limiter?.is_paused && (
                                                                    <span className="rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                                                        Paused{bulkDashboard.rate_limiter?.pause_reason ? ` (${bulkDashboard.rate_limiter.pause_reason})` : ''}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {bulkDashboard.can_control && (
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        disabled={bulkActionBusy}
                                                                        onClick={() => handleBulkPauseResume(!bulkDashboard.rate_limiter?.is_paused)}
                                                                        className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-50 disabled:opacity-50"
                                                                    >
                                                                        {bulkDashboard.rate_limiter?.is_paused ? 'Resume' : 'Pause'}
                                                                    </button>
                                                                    {bulkDashboard.summary?.batches?.failed > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            disabled={bulkActionBusy}
                                                                            onClick={handleRetryFailedBatches}
                                                                            className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                                                                        >
                                                                            Retry Failed Batches ({bulkDashboard.summary.batches.failed})
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/70 px-2.5 py-1.5">
                                                                <div className="text-slate-500 dark:text-slate-400">Chunks Embedded</div>
                                                                <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                                                    {bulkDashboard.summary?.embedded_chunks ?? 0} / {bulkDashboard.summary?.total_chunks ?? 0}
                                                                </div>
                                                            </div>
                                                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/70 px-2.5 py-1.5">
                                                                <div className="text-slate-500 dark:text-slate-400">Quota (this min)</div>
                                                                <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                                                    {bulkDashboard.rate_limiter?.window_consumed ?? 0} / {bulkDashboard.rate_limiter?.target_rpm ?? 90}
                                                                </div>
                                                            </div>
                                                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/70 px-2.5 py-1.5">
                                                                <div className="text-slate-500 dark:text-slate-400">Batches Pending / Retry</div>
                                                                <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                                                    {(bulkDashboard.summary?.batches?.pending ?? 0) + (bulkDashboard.summary?.batches?.processing ?? 0)} / {bulkDashboard.summary?.batches?.retrying ?? 0}
                                                                </div>
                                                            </div>
                                                            <div className="rounded-lg bg-stone-50 dark:bg-slate-800/70 px-2.5 py-1.5">
                                                                <div className="text-slate-500 dark:text-slate-400">Estimated Remaining</div>
                                                                <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                                                    {bulkDashboard.summary?.estimated_remaining_minutes > 0
                                                                        ? `~${bulkDashboard.summary.estimated_remaining_minutes} min`
                                                                        : 'Idle'}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {bulkDashboard.summary?.last_error?.message && (
                                                            <div className="mt-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300 break-words">
                                                                <strong>Last quota error:</strong> {bulkDashboard.summary.last_error.message}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Re-index Needed Files List */}
                                            {aiStatusData.needs_reindex?.length > 0 ? (
                                                <div className="rounded-2xl border border-amber-200/90 dark:border-amber-800/60 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/70 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2.5">
                                                        <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                                                            <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                                                            <span>Files Needing Re-index ({aiStatusData.needs_reindex.length})</span>
                                                        </div>
                                                        {aiStatusData.needs_reindex.some((item) => item.can_manage) && (
                                                            <button
                                                                type="button"
                                                                disabled={reindexingAll}
                                                                onClick={handleReindexAllNeeded}
                                                                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                                                            >
                                                                {reindexingAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                                                                <span>{reindexingAll ? 'Queueing...' : 'Re-index All Needed'}</span>
                                                            </button>
                                                        )}
                                                    </div>

                                                    <div className="divide-y divide-stone-100 dark:divide-slate-800">
                                                        {aiStatusData.needs_reindex.map((item) => (
                                                            <div
                                                                key={item.uuid}
                                                                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-stone-50/70 dark:hover:bg-slate-800/40"
                                                            >
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex items-center gap-2">
                                                                        <a
                                                                            href={`/document-intelligence/${item.uuid}`}
                                                                            rel="noopener noreferrer"
                                                                            className="truncate font-medium text-slate-900 dark:text-white hover:text-blue-600"
                                                                        >
                                                                            {item.title}
                                                                        </a>
                                                                        {item.file_extension && (
                                                                            <span className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                                                                                .{item.file_extension}
                                                                            </span>
                                                                        )}
                                                                        <span
                                                                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                                                item.reason === 'version_mismatch'
                                                                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                                                                    : item.reason === 'failed'
                                                                                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                                                                                      : item.reason === 'pending' || item.reason === 'processing'
                                                                                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                                                                                        : 'bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                                                            }`}
                                                                        >
                                                                            {item.reason === 'version_mismatch'
                                                                                ? 'Version Mismatch'
                                                                                : item.reason === 'failed'
                                                                                  ? 'Indexing Failed'
                                                                                  : item.reason === 'pending' || item.reason === 'processing'
                                                                                    ? 'Queued'
                                                                                    : 'Not Indexed'}
                                                                        </span>
                                                                    </div>
                                                                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                                                        <span>
                                                                            Indexed:{' '}
                                                                            <strong className="text-slate-700 dark:text-slate-200">
                                                                                {item.indexed_version ? `v${item.indexed_version}` : 'None'}
                                                                            </strong>
                                                                            {' → '}Current:{' '}
                                                                            <strong className="text-slate-700 dark:text-slate-200">
                                                                                {item.current_version ? `v${item.current_version}` : '—'}
                                                                            </strong>
                                                                        </span>
                                                                        {item.department && <span>· {item.department}</span>}
                                                                        {item.indexing_error && (
                                                                            <span className="truncate max-w-[320px] text-rose-600 dark:text-rose-400" title={item.indexing_error}>
                                                                                · {item.indexing_error}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                {item.can_manage && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={reindexingUuid === item.uuid || reindexingAll}
                                                                        onClick={() => handleReindexSingle(item.uuid, item.title)}
                                                                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-500/15 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-50"
                                                                    >
                                                                        {reindexingUuid === item.uuid ? (
                                                                            <Loader2 className="h-3 w-3 animate-spin" />
                                                                        ) : (
                                                                            <RotateCcw className="h-3 w-3" />
                                                                        )}
                                                                        <span>Re-index</span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/60 dark:bg-emerald-950/20 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                                                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                                    <span>All AI-enabled files are indexed and match their latest version.</span>
                                                </div>
                                            )}
                                        </section>
                                    )}

                                    {driveHome && recentCreatedFiles.length > 0 && (
                                        <section>
                                            <div className="mb-2.5 flex items-baseline justify-between gap-2">
                                                <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">Created today</h2>
                                                <span className="text-[10px] text-slate-400">New in Company Drive</span>
                                            </div>
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                                                {recentCreatedFiles.map((entry) => {
                                                    const meta = getFileTypeMeta(entry.extension);
                                                    const EntryIcon = meta.Icon;
                                                    return (
                                                        <a
                                                            key={`created-${entry.type}-${entry.uuid}`}
                                                            href={entry.url}
                                                            onClick={() => recordRecentOpen(entry.type, entry.item || entry)}
                                                            className="flex min-w-0 items-center gap-3 rounded-xl border border-stone-200/80 bg-white px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/5"
                                                        >
                                                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.bg}`}>
                                                                <EntryIcon className={`h-4 w-4 ${meta.color}`} />
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate text-xs font-medium text-slate-800 dark:text-slate-100">{entry.title}</span>
                                                                <span className="mt-0.5 block text-[10px] text-slate-400">{meta.label} · Today</span>
                                                            </span>
                                                        </a>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {driveHome && recentlyOpenedFiles.length > 0 && (
                                        <section>
                                            <div className="mb-2.5 flex items-baseline justify-between gap-2">
                                                <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">Recently opened</h2>
                                                <span className="text-[10px] text-slate-400">Last {recentlyOpenedFiles.length} files</span>
                                            </div>
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
                                                {recentlyOpenedFiles.map((entry) => {
                                                    const meta = getFileTypeMeta(entry.extension);
                                                    const EntryIcon = meta.Icon;
                                                    return (
                                                        <a
                                                            key={`opened-${entry.type}-${entry.uuid}`}
                                                            href={entry.url}
                                                            onClick={() => recordRecentOpen(entry.type, entry)}
                                                            className="flex min-w-0 items-center gap-3 rounded-xl border border-stone-200/80 bg-white px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/5"
                                                        >
                                                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.bg}`}>
                                                                <EntryIcon className={`h-4 w-4 ${meta.color}`} />
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate text-xs font-medium text-slate-800 dark:text-slate-100">{entry.title}</span>
                                                                <span className="mt-0.5 block text-[10px] text-slate-400">{meta.label} · {formatDate(entry.opened_at)}</span>
                                                            </span>
                                                        </a>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {/* Company Drive Root: Organization-level items grouped by Department */}
                                    {driveHome && (
                                        loadingDocs ? (
                                            <div className="space-y-3 animate-pulse">
                                                {[1, 2].map((n) => (
                                                    <div key={`dept-sk-${n}`} className="rounded-2xl border border-stone-200/70 dark:border-slate-800 p-4 space-y-2.5">
                                                        <div className="h-4 w-40 rounded bg-stone-200 dark:bg-slate-700" />
                                                        <div className="h-10 rounded-xl bg-stone-100 dark:bg-slate-800/60" />
                                                        <div className="h-10 rounded-xl bg-stone-100 dark:bg-slate-800/60" />
                                                    </div>
                                                ))}
                                            </div>
                                        ) : companyDriveDeptGroups.length === 0 ? (
                                            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950/40 py-14 px-6 text-center text-slate-500">
                                                <HardDrive className="h-9 w-9 text-blue-400/70 mb-2.5" />
                                                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                                    No organization-level folders or files yet
                                                </p>
                                                <p className="text-xs text-slate-400 mt-1 max-w-md">
                                                    Company Drive displays organization-wide folders and files grouped by department. Department-level folders appear in <strong>My department</strong>.
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="space-y-4">
                                                {companyDriveDeptGroups.map((group) => {
                                                    const isCollapsed = collapsedDeptGroups.has(group.key);
                                                    const totalFiles = group.wordDocs.length + group.sheets.length + group.documents.length;
                                                    return (
                                                        <section
                                                            key={group.key}
                                                            className="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleDeptGroup(group.key)}
                                                                className="flex w-full items-center justify-between gap-2 bg-stone-50/80 dark:bg-slate-950/60 px-4 py-2.5 text-left hover:bg-stone-100/80 dark:hover:bg-slate-800/60"
                                                            >
                                                                <div className="flex items-center gap-2 min-w-0">
                                                                    <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                                                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                                                        {group.name}
                                                                    </span>
                                                                    <span className="rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 px-2 py-0.5 text-[10px] font-medium">
                                                                        {group.folders.length} {group.folders.length === 1 ? 'folder' : 'folders'} · {totalFiles} {totalFiles === 1 ? 'file' : 'files'}
                                                                    </span>
                                                                </div>
                                                                <span className="text-xs text-slate-400">{isCollapsed ? '▸' : '▾'}</span>
                                                            </button>

                                                            {!isCollapsed && (
                                                                <div className="p-3.5 space-y-3">
                                                                    {group.folders.length > 0 && (
                                                                        viewMode === 'list' ? (
                                                                            <div className="overflow-x-auto rounded-xl border border-stone-200/60 dark:border-slate-800">
                                                                                <table className="w-full text-xs text-left">
                                                                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                                                        {group.folders.map((folder) => (
                                                                                            <tr
                                                                                                key={folder.id}
                                                                                                data-drive-item="true"
                                                                                                onClick={() => selectFolderWithPath(folder.id, 'drive')}
                                                                                                className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50"
                                                                                            >
                                                                                                <td className="py-2 pl-3 pr-2">
                                                                                                    <div className="flex items-center gap-2 min-w-0">
                                                                                                        <Folder className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300 fill-slate-500/20" />
                                                                                                        <span className="truncate font-medium text-slate-800 dark:text-slate-100">{folder.name}</span>
                                                                                                        {folder.limited_access && <Lock className="h-3 w-3 text-amber-500 shrink-0" />}
                                                                                                    </div>
                                                                                                </td>
                                                                                                <td className="py-2 px-2 text-slate-400 text-[11px]">{folder.creator?.name || '—'}</td>
                                                                                                <td className="py-2 px-2 text-right tabular-nums text-slate-500 w-24">{folder.documents_count ?? 0} files</td>
                                                                                                <td className="py-2 px-2 text-slate-400 w-28">{formatDate(folder.updated_at)}</td>
                                                                                                <td className="py-2 pl-2 pr-3 text-right w-28">
                                                                                                    <div className="inline-flex items-center gap-0.5">
                                                                                                        <button type="button" onClick={(e) => { e.stopPropagation(); openFolderInspector(folder, 'share'); }} className="rounded p-1 text-slate-400 hover:text-blue-600" title="Share"><Share2 className="h-3.5 w-3.5" /></button>
                                                                                                        <button type="button" onClick={(e) => { e.stopPropagation(); openFolderInspector(folder, 'details'); }} className="rounded p-1 text-slate-400 hover:text-blue-600" title="Info"><Info className="h-3.5 w-3.5" /></button>
                                                                                                        {folder.can_rename && (
                                                                                                            <button type="button" onClick={(e) => { e.stopPropagation(); openRenameFolderModal(folder); }} className="rounded p-1 text-slate-400 hover:text-blue-600" title="Rename"><Pencil className="h-3.5 w-3.5" /></button>
                                                                                                        )}
                                                                                                    </div>
                                                                                                </td>
                                                                                            </tr>
                                                                                        ))}
                                                                                    </tbody>
                                                                                </table>
                                                                            </div>
                                                                        ) : (
                                                                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                                                                                {group.folders.map((folder) => (
                                                                                    <div
                                                                                        key={folder.id}
                                                                                        data-drive-item="true"
                                                                                        onClick={() => selectFolderWithPath(folder.id, 'drive')}
                                                                                        className="group flex items-center justify-between gap-2 rounded-xl bg-[#F0F4F9] dark:bg-slate-800/80 px-3 py-2.5 cursor-pointer hover:bg-[#E2E9F3] dark:hover:bg-slate-800"
                                                                                    >
                                                                                        <div className="flex items-center gap-2 min-w-0">
                                                                                            <Folder className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300 fill-slate-500/20" />
                                                                                            <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">{folder.name}</span>
                                                                                        </div>
                                                                                        <button type="button" onClick={(e) => { e.stopPropagation(); openFolderInspector(folder, 'details'); }} className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-500 hover:text-blue-600">
                                                                                            <Info className="h-3.5 w-3.5" />
                                                                                        </button>
                                                                                    </div>
                                                                                ))}
                                                                            </div>
                                                                        )
                                                                    )}

                                                                    {totalFiles > 0 && (
                                                                        <div className="overflow-x-auto rounded-xl border border-stone-200/60 dark:border-slate-800">
                                                                            <table className="w-full text-xs text-left">
                                                                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                                                    {group.wordDocs.map((wdoc) => (
                                                                                        <tr
                                                                                            key={`gw-${wdoc.uuid}`}
                                                                                            onClick={() => { setInspectorType('word'); setSelectedDoc(wdoc); }}
                                                                                            onDoubleClick={() => { recordRecentOpen('word', wdoc); router.visit(buildFileUrl('word', wdoc.uuid)); }}
                                                                                            className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50"
                                                                                        >
                                                                                            <td className="py-2 pl-3 pr-2">
                                                                                                <a href={buildFileUrl('word', wdoc.uuid)} onClick={(e) => { e.stopPropagation(); recordRecentOpen('word', wdoc); }} className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600">
                                                                                                    <FileText className="h-4 w-4 text-blue-600 shrink-0" />
                                                                                                    <span className="truncate">{wdoc.title}</span>
                                                                                                </a>
                                                                                            </td>
                                                                                            <td className="py-2 px-2 text-blue-600 font-medium w-28">Live Word</td>
                                                                                            <td className="py-2 px-2 text-slate-400 w-28">{formatDate(wdoc.updated_at)}</td>
                                                                                            <td className="py-2 pl-2 pr-3 text-right w-24">
                                                                                                <button type="button" onClick={(e) => { e.stopPropagation(); setInspectorType('word'); setSelectedDoc(wdoc); setShowInspector(true); }} className="rounded p-1 text-slate-400 hover:text-blue-600" title="Info"><Info className="h-3.5 w-3.5" /></button>
                                                                                            </td>
                                                                                        </tr>
                                                                                    ))}
                                                                                    {group.sheets.map((sheet) => (
                                                                                        <tr
                                                                                            key={`gs-${sheet.uuid}`}
                                                                                            onClick={() => { setInspectorType('sheet'); setSelectedDoc(sheet); }}
                                                                                            onDoubleClick={() => { recordRecentOpen('sheet', sheet); router.visit(buildFileUrl('sheet', sheet.uuid)); }}
                                                                                            className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50"
                                                                                        >
                                                                                            <td className="py-2 pl-3 pr-2">
                                                                                                <a href={buildFileUrl('sheet', sheet.uuid)} onClick={(e) => { e.stopPropagation(); recordRecentOpen('sheet', sheet); }} className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-emerald-600">
                                                                                                    <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
                                                                                                    <span className="truncate">{sheet.title}</span>
                                                                                                </a>
                                                                                            </td>
                                                                                            <td className="py-2 px-2 text-emerald-600 font-medium w-28">Live Sheet</td>
                                                                                            <td className="py-2 px-2 text-slate-400 w-28">{formatDate(sheet.updated_at)}</td>
                                                                                            <td className="py-2 pl-2 pr-3 text-right w-24">
                                                                                                <button type="button" onClick={(e) => { e.stopPropagation(); setInspectorType('sheet'); setSelectedDoc(sheet); setShowInspector(true); }} className="rounded p-1 text-slate-400 hover:text-emerald-600" title="Info"><Info className="h-3.5 w-3.5" /></button>
                                                                                            </td>
                                                                                        </tr>
                                                                                    ))}
                                                                                    {group.documents.map((doc) => {
                                                                                        const rev = doc.current_version;
                                                                                        const ft = getFileTypeMeta(rev?.file_extension);
                                                                                        const FileIcon = ft.Icon;
                                                                                        return (
                                                                                            <tr
                                                                                                key={`gd-${doc.uuid}`}
                                                                                                onClick={() => { setInspectorType('file'); setSelectedDoc(doc); }}
                                                                                                onDoubleClick={() => { recordRecentOpen('file', doc); router.visit(buildFileUrl('file', doc.uuid)); }}
                                                                                                className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50"
                                                                                            >
                                                                                                <td className="py-2 pl-3 pr-2">
                                                                                                    <a href={buildFileUrl('file', doc.uuid)} onClick={(e) => { e.stopPropagation(); recordRecentOpen('file', doc); }} className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600">
                                                                                                        <FileIcon className={`h-4 w-4 shrink-0 ${ft.color}`} />
                                                                                                        <span className="truncate">{doc.title}</span>
                                                                                                    </a>
                                                                                                </td>
                                                                                                <td className="py-2 px-2 uppercase text-[10px] font-semibold text-slate-500 w-28">{ft.label}</td>
                                                                                                <td className="py-2 px-2 text-slate-400 w-28">{formatDate(doc.updated_at)}</td>
                                                                                                <td className="py-2 pl-2 pr-3 text-right w-24">
                                                                                                    <button type="button" onClick={(e) => { e.stopPropagation(); setInspectorType('file'); setSelectedDoc(doc); setShowInspector(true); }} className="rounded p-1 text-slate-400 hover:text-blue-600" title="Info"><Info className="h-3.5 w-3.5" /></button>
                                                                                                </td>
                                                                                            </tr>
                                                                                        );
                                                                                    })}
                                                                                </tbody>
                                                                            </table>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </section>
                                                    );
                                                })}
                                            </div>
                                        )
                                    )}

                                    {/* Folders Section (Inside folder, My department, Shared) */}
                                    {activeSection === 'my_department' && !selectedFolderId && visibleSubFolders.length === 0 && (
                                        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 dark:border-slate-800 py-10 px-6 text-center text-slate-500">
                                            <Building2 className="h-8 w-8 text-indigo-400/70 mb-2" />
                                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                                {currentUserDepartment?.name
                                                    ? `No accessible folders in ${currentUserDepartment.name}`
                                                    : 'No department assigned to your profile'}
                                            </p>
                                            <p className="text-xs text-slate-400 mt-1 max-w-sm">
                                                {currentUserDepartment?.name
                                                    ? 'Folders owned by your department that include you in their permission scope will appear here.'
                                                    : 'Ask an administrator to assign your user account to a department.'}
                                            </p>
                                        </div>
                                    )}

                                    {!driveHome && visibleSubFolders.length > 0 && (
                                        <section>
                                            <h2 className="text-xs font-medium text-slate-500 mb-2.5">Folders</h2>
                                            {viewMode === 'list' ? (
                                                <div className="overflow-x-auto rounded-xl border border-stone-200/70 dark:border-slate-800">
                                                    <table className="w-full text-xs text-left">
                                                        <thead className="border-b border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500">
                                                            <tr>
                                                                <th className="py-2.5 pl-3 pr-3">Name</th>
                                                                <th className="py-2.5 px-2">Department / Owner</th>
                                                                <th className="py-2.5 px-2">Access</th>
                                                                <th className="py-2.5 px-2 text-right">Files</th>
                                                                <th className="py-2.5 px-2">Last modified</th>
                                                                <th className="py-2.5 pl-2 pr-3 text-right">Actions</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                            {visibleSubFolders.map((folder) => {
                                                                const isInspected = inspectorType === 'folder' && Number(inspectedFolder?.id) === Number(folder.id) && showInspector;
                                                                return (
                                                                    <tr
                                                                        key={folder.id}
                                                                        data-drive-item="true"
                                                                        onClick={() => selectFolderWithPath(folder.id)}
                                                                        className={`group cursor-pointer transition-colors ${
                                                                            isInspected
                                                                                ? 'bg-blue-50/70 dark:bg-blue-500/15'
                                                                                : 'hover:bg-stone-50 dark:hover:bg-slate-800/50'
                                                                        }`}
                                                                    >
                                                                        <td className="py-2.5 pl-3 pr-3">
                                                                            <div className="flex items-center gap-2.5 min-w-0">
                                                                                <Folder className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300 fill-slate-500/20" />
                                                                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                                                                    {folder.name}
                                                                                </span>
                                                                                {folder.limited_access && (
                                                                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1.5 py-0.5 text-[9px] font-semibold shrink-0">
                                                                                        <Lock className="h-2.5 w-2.5" /> Limited
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-2.5 px-2 text-slate-500">
                                                                            <div className="truncate">{folder.department?.name || 'Company'}</div>
                                                                            {folder.creator?.name && (
                                                                                <div className="text-[10px] text-slate-400 truncate">{folder.creator.name}</div>
                                                                            )}
                                                                        </td>
                                                                        <td className="py-2.5 px-2">
                                                                            <div className="flex items-center gap-2">
                                                                                <SharedAvatarStack avatars={folder.shared_avatars} maxVisible={3} />
                                                                                <span className="text-[10px] text-slate-500 capitalize">
                                                                                    {(folder.general_access || folder.visibility || 'department').replace(/_/g, ' ')}
                                                                                </span>
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-500">
                                                                            {folder.documents_count ?? 0}
                                                                        </td>
                                                                        <td className="py-2.5 px-2 text-slate-500">{formatDate(folder.updated_at)}</td>
                                                                        <td className="py-2.5 pl-2 pr-3 text-right">
                                                                            <div className="inline-flex items-center gap-1">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        openFolderInspector(folder, 'share');
                                                                                    }}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-700"
                                                                                    title="Share & permissions"
                                                                                >
                                                                                    <Share2 className="h-3.5 w-3.5" />
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        openFolderInspector(folder, 'details');
                                                                                    }}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-700"
                                                                                    title="Folder details & comments"
                                                                                >
                                                                                    <Info className="h-3.5 w-3.5" />
                                                                                </button>
                                                                                {folder.can_rename && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            openRenameFolderModal(folder);
                                                                                        }}
                                                                                        className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-700"
                                                                                        title="Rename folder"
                                                                                    >
                                                                                        <Pencil className="h-3.5 w-3.5" />
                                                                                    </button>
                                                                                )}
                                                                                {folder.can?.delete && (folder.is_empty ?? (folder.documents_count ?? 0) === 0) && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            handleDeleteFolder(folder);
                                                                                        }}
                                                                                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-slate-700"
                                                                                        title="Delete empty folder"
                                                                                    >
                                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                                                    {visibleSubFolders.map((folder) => (
                                                        <div
                                                            key={folder.id}
                                                            data-drive-item="true"
                                                            onClick={() => selectFolderWithPath(folder.id)}
                                                            className="group flex items-center justify-between gap-2 rounded-xl bg-[#F0F4F9] dark:bg-slate-800/80 px-3.5 py-3 text-left hover:bg-[#E2E9F3] dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                                        >
                                                            <div className="flex items-center gap-2 min-w-0">
                                                                <Folder className="h-5 w-5 shrink-0 text-slate-600 dark:text-slate-300 fill-slate-500/20" />
                                                                <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                                                                    {folder.name}
                                                                </span>
                                                                {folder.limited_access && (
                                                                    <Lock className="h-3 w-3 shrink-0 text-amber-500" title="Limited access" />
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-0.5 shrink-0">
                                                                <SharedAvatarStack avatars={folder.shared_avatars} maxVisible={2} />
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        openFolderInspector(folder, 'share');
                                                                    }}
                                                                    className="opacity-0 group-hover:opacity-100 rounded-full p-1 text-slate-500 hover:bg-white/80 hover:text-blue-600 dark:hover:bg-slate-700 transition-all"
                                                                    title="Share folder"
                                                                >
                                                                    <Share2 className="h-3.5 w-3.5" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        openFolderInspector(folder, 'details');
                                                                    }}
                                                                    className="opacity-0 group-hover:opacity-100 rounded-full p-1 text-slate-500 hover:bg-white/80 hover:text-blue-600 dark:hover:bg-slate-700 transition-all"
                                                                    title="Folder info"
                                                                >
                                                                    <Info className="h-3.5 w-3.5" />
                                                                </button>
                                                                {folder.can_rename && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            openRenameFolderModal(folder);
                                                                        }}
                                                                        className="opacity-0 group-hover:opacity-100 rounded-full p-1 text-slate-500 hover:bg-white/80 hover:text-blue-600 dark:hover:bg-slate-700 transition-all"
                                                                        title="Rename folder"
                                                                    >
                                                                        <Pencil className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                                {folder.can?.delete && (folder.is_empty ?? (folder.documents_count ?? 0) === 0) && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleDeleteFolder(folder);
                                                                        }}
                                                                        className="opacity-0 group-hover:opacity-100 rounded-full p-1 text-slate-500 hover:bg-white/80 hover:text-rose-600 dark:hover:bg-slate-700 transition-all"
                                                                        title="Delete empty folder"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </section>
                                    )}

                                    {/* Live Word Documents & Knowledge Sheets Section */}
                                    {!driveHome && !loadingDocs && (wordDocs.length > 0 || sheets.length > 0) && (
                                        <section>
                                            <h2 className="text-xs font-medium text-slate-500 mb-2.5">Live Docs &amp; Sheets</h2>
                                            {viewMode === 'grid' ? (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                                                    {wordDocs.map((wdoc) => {
                                                        const isSelected = inspectorType === 'word' && selectedDoc?.uuid === wdoc.uuid;
                                                        return (
                                                            <div
                                                                key={wdoc.uuid}
                                                                data-drive-item="true"
                                                                onClick={() => {
                                                                    setInspectorType('word');
                                                                    setSelectedDoc(wdoc);
                                                                }}
                                                                onDoubleClick={() => {
                                                                    recordRecentOpen('word', wdoc);
                                                                    router.visit(buildFileUrl('word', wdoc.uuid));
                                                                }}
                                                                className={`group relative flex items-center gap-2 rounded-xl border px-3.5 py-3 cursor-pointer transition-colors ${
                                                                    isSelected
                                                                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15'
                                                                        : 'border-blue-200/70 dark:border-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                                                                        <FileText className="h-4 w-4" />
                                                                    </div>
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                                                                            {wdoc.title}
                                                                        </div>
                                                                        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-500">
                                                                            <span>{wdoc.word_count ?? 0} words · Live Word</span>
                                                                            <SharedAvatarStack avatars={wdoc.shared_avatars} maxVisible={2} />
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-0.5 shrink-0">
                                                                    <a
                                                                        href={buildFileUrl('word', wdoc.uuid)}
                                                                        rel="noopener noreferrer"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded-full p-1 text-slate-400 hover:bg-blue-100/80 hover:text-blue-600 transition-opacity`}
                                                                        title="Open file"
                                                                    >
                                                                        <ExternalLink className="h-3.5 w-3.5" />
                                                                    </a>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setInspectorType('word');
                                                                            setSelectedDoc(wdoc);
                                                                            setShowInspector(true);
                                                                        }}
                                                                        className={`${isSelected ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'} rounded-full p-1 transition-colors ${
                                                                            isSelected && showInspector
                                                                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/30 dark:text-blue-200'
                                                                                : 'text-slate-400 hover:bg-blue-100/80 hover:text-blue-600 dark:hover:bg-slate-800'
                                                                        }`}
                                                                        title="Word document info, organize folder, share & history"
                                                                    >
                                                                        <Info className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    {wdoc.can?.delete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleMoveItemToBin('word', wdoc.uuid, wdoc.title);
                                                                            }}
                                                                            className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded-full p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 transition-opacity`}
                                                                            title="Move to Bin"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                    {sheets.map((sheet) => {
                                                        const isSelected = inspectorType === 'sheet' && selectedDoc?.uuid === sheet.uuid;
                                                        return (
                                                            <div
                                                                key={sheet.uuid}
                                                                data-drive-item="true"
                                                                onClick={() => {
                                                                    setInspectorType('sheet');
                                                                    setSelectedDoc(sheet);
                                                                }}
                                                                onDoubleClick={() => {
                                                                    recordRecentOpen('sheet', sheet);
                                                                    router.visit(buildFileUrl('sheet', sheet.uuid));
                                                                }}
                                                                className={`group relative flex items-center gap-2 rounded-xl border px-3.5 py-3 cursor-pointer transition-colors ${
                                                                    isSelected
                                                                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15'
                                                                        : 'border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                                                                        <FileSpreadsheet className="h-4 w-4" />
                                                                    </div>
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                                                                            {sheet.title}
                                                                        </div>
                                                                        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-500">
                                                                            <span>{sheet.rows_count ?? 0} rows · Live Sheet</span>
                                                                            <SharedAvatarStack avatars={sheet.shared_avatars} maxVisible={2} />
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-0.5 shrink-0">
                                                                    <a
                                                                        href={buildFileUrl('sheet', sheet.uuid)}
                                                                        rel="noopener noreferrer"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded-full p-1 text-slate-400 hover:bg-emerald-100/80 hover:text-emerald-700 transition-opacity`}
                                                                        title="Open file"
                                                                    >
                                                                        <ExternalLink className="h-3.5 w-3.5" />
                                                                    </a>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setInspectorType('sheet');
                                                                            setSelectedDoc(sheet);
                                                                            setShowInspector(true);
                                                                        }}
                                                                        className={`${isSelected ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'} rounded-full p-1 transition-colors ${
                                                                            isSelected && showInspector
                                                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/30 dark:text-emerald-200'
                                                                                : 'text-slate-400 hover:bg-emerald-100/80 hover:text-emerald-700 dark:hover:bg-slate-800'
                                                                        }`}
                                                                        title="Sheet info, organize folder, share & history"
                                                                    >
                                                                        <Info className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    {sheet.can?.delete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleMoveItemToBin('sheet', sheet.uuid, sheet.title);
                                                                            }}
                                                                            className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded-full p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 transition-opacity`}
                                                                            title="Move to Bin"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <div className="overflow-x-auto">
                                                    <table className="w-full text-xs text-left">
                                                        <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                                                            <tr>
                                                                <th className="py-2 pr-3">Name</th>
                                                                <th className="py-2 px-2">Type</th>
                                                                <th className="py-2 px-2">Department</th>
                                                                <th className="py-2 px-2">Last modified</th>
                                                                <th className="py-2 pl-2 text-right">Actions</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                            {wordDocs.map((wdoc) => (
                                                                <tr
                                                                    key={wdoc.uuid}
                                                                    onClick={() => {
                                                                        setInspectorType('word');
                                                                        setSelectedDoc(wdoc);
                                                                    }}
                                                                    onDoubleClick={() => {
                                                                        recordRecentOpen('word', wdoc);
                                                                        router.visit(buildFileUrl('word', wdoc.uuid));
                                                                    }}
                                                                    className={`cursor-pointer ${
                                                                        inspectorType === 'word' && selectedDoc?.uuid === wdoc.uuid
                                                                            ? 'bg-blue-50/70 dark:bg-blue-500/15'
                                                                            : 'hover:bg-stone-50 dark:hover:bg-slate-800/50'
                                                                    }`}
                                                                >
                                                                    <td className="py-2 pr-3">
                                                                        <a
                                                                            href={buildFileUrl('word', wdoc.uuid)}
                                                                            rel="noopener noreferrer"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600"
                                                                        >
                                                                            <FileText className="h-4 w-4 text-blue-600 shrink-0" />
                                                                            <span>{wdoc.title}</span>
                                                                        </a>
                                                                    </td>
                                                                    <td className="py-2 px-2 text-blue-600 font-medium">Live Word Doc</td>
                                                                    <td className="py-2 px-2 text-slate-500">
                                                                        <div className="flex items-center gap-2">
                                                                            <SharedAvatarStack avatars={wdoc.shared_avatars} maxVisible={3} />
                                                                            <span className="truncate">{wdoc.department?.name || '—'}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="py-2 px-2 text-slate-500">{formatDate(wdoc.updated_at)}</td>
                                                                    <td className="py-2 pl-2 text-right">
                                                                        <div className="inline-flex items-center gap-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setInspectorType('word');
                                                                                    setSelectedDoc(wdoc);
                                                                                    setShowInspector(true);
                                                                                }}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                                                                                title="Info drawer"
                                                                            >
                                                                                <Info className="h-3.5 w-3.5" />
                                                                            </button>
                                                                            <a
                                                                                href={buildFileUrl('word', wdoc.uuid)}
                                                                                rel="noopener noreferrer"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-200/70 hover:text-blue-600"
                                                                                title="Open file"
                                                                            >
                                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                                            </a>
                                                                            {wdoc.can?.delete && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleMoveItemToBin('word', wdoc.uuid, wdoc.title);
                                                                                    }}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-600"
                                                                                    title="Move to Bin"
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                            {sheets.map((sheet) => (
                                                                <tr
                                                                    key={sheet.uuid}
                                                                    onClick={() => {
                                                                        setInspectorType('sheet');
                                                                        setSelectedDoc(sheet);
                                                                    }}
                                                                    onDoubleClick={() => {
                                                                        recordRecentOpen('sheet', sheet);
                                                                        router.visit(buildFileUrl('sheet', sheet.uuid));
                                                                    }}
                                                                    className={`cursor-pointer ${
                                                                        inspectorType === 'sheet' && selectedDoc?.uuid === sheet.uuid
                                                                            ? 'bg-emerald-50/70 dark:bg-emerald-500/15'
                                                                            : 'hover:bg-stone-50 dark:hover:bg-slate-800/50'
                                                                    }`}
                                                                >
                                                                    <td className="py-2 pr-3">
                                                                        <a
                                                                            href={buildFileUrl('sheet', sheet.uuid)}
                                                                            rel="noopener noreferrer"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-emerald-600"
                                                                        >
                                                                            <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
                                                                            <span>{sheet.title}</span>
                                                                        </a>
                                                                    </td>
                                                                    <td className="py-2 px-2 text-emerald-600 font-medium">Live Sheet</td>
                                                                    <td className="py-2 px-2 text-slate-500">
                                                                        <div className="flex items-center gap-2">
                                                                            <SharedAvatarStack avatars={sheet.shared_avatars} maxVisible={3} />
                                                                            <span className="truncate">{sheet.department?.name || '—'}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="py-2 px-2 text-slate-500">{formatDate(sheet.updated_at)}</td>
                                                                    <td className="py-2 pl-2 text-right">
                                                                        <div className="inline-flex items-center gap-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setInspectorType('sheet');
                                                                                    setSelectedDoc(sheet);
                                                                                    setShowInspector(true);
                                                                                }}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                                                                                title="Info drawer"
                                                                            >
                                                                                <Info className="h-3.5 w-3.5" />
                                                                            </button>
                                                                            <a
                                                                                href={buildFileUrl('sheet', sheet.uuid)}
                                                                                rel="noopener noreferrer"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-200/70 hover:text-emerald-600"
                                                                                title="Open file"
                                                                            >
                                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                                            </a>
                                                                            {sheet.can?.delete && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleMoveItemToBin('sheet', sheet.uuid, sheet.title);
                                                                                    }}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-600"
                                                                                    title="Move to Bin"
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </section>
                                    )}

                                    {/* Files Section */}
                                    {!driveHome && (
                                    <section>
                                        <h2 className="text-xs font-medium text-slate-500 mb-2.5">Files</h2>

                                        {loadingDocs ? (
                                            viewMode === 'grid' ? (
                                                <div className="space-y-5 animate-pulse">
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                                                        {[1, 2, 3, 4].map((n) => (
                                                            <div key={`live-sk-${n}`} className="flex items-center gap-3 rounded-xl border border-stone-200/70 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 px-3.5 py-3">
                                                                <div className="h-9 w-9 shrink-0 rounded-lg bg-stone-200 dark:bg-slate-700" />
                                                                <div className="flex-1 space-y-2">
                                                                    <div className="h-3 w-3/4 rounded bg-stone-200 dark:bg-slate-700" />
                                                                    <div className="h-2.5 w-1/2 rounded bg-stone-200/70 dark:bg-slate-800" />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                                                        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                                                            <div key={`file-sk-${n}`} className="rounded-2xl border border-stone-200/70 dark:border-slate-800 bg-[#F8FAFD] dark:bg-slate-800/40 p-3 space-y-2.5">
                                                                <div className="flex items-center gap-2">
                                                                    <div className="h-4 w-4 rounded bg-stone-200 dark:bg-slate-700" />
                                                                    <div className="h-3 flex-1 rounded bg-stone-200 dark:bg-slate-700" />
                                                                </div>
                                                                <div className="h-28 rounded-xl bg-stone-200/70 dark:bg-slate-800" />
                                                                <div className="flex items-center justify-between">
                                                                    <div className="h-4 w-16 rounded-full bg-stone-200 dark:bg-slate-700" />
                                                                    <div className="h-3 w-14 rounded bg-stone-200/70 dark:bg-slate-800" />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="space-y-2.5 animate-pulse">
                                                    {[1, 2, 3, 4, 5, 6].map((n) => (
                                                        <div key={`row-sk-${n}`} className="flex items-center justify-between gap-4 rounded-lg border border-stone-100 dark:border-slate-800 px-3 py-3">
                                                            <div className="flex items-center gap-3 flex-1">
                                                                <div className="h-4 w-4 rounded bg-stone-200 dark:bg-slate-700" />
                                                                <div className="h-3.5 w-48 rounded bg-stone-200 dark:bg-slate-700" />
                                                            </div>
                                                            <div className="h-3 w-24 rounded bg-stone-200/80 dark:bg-slate-800" />
                                                            <div className="h-4 w-16 rounded-full bg-stone-200/80 dark:bg-slate-800" />
                                                            <div className="h-3 w-20 rounded bg-stone-200/70 dark:bg-slate-800" />
                                                        </div>
                                                    ))}
                                                </div>
                                            )
                                        ) : documents.length === 0 ? (
                                            <div className="flex flex-col items-center justify-center py-16 text-center rounded-2xl border border-dashed border-stone-300 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950/40">
                                                {activeSection === 'shared' ? (
                                                    <>
                                                        <Users className="h-9 w-9 text-slate-300 dark:text-slate-600 mb-2.5" />
                                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                                            No files explicitly shared with you yet
                                                        </p>
                                                        <p className="text-xs text-slate-400 mt-1">
                                                            When teammates share restricted files, Word docs, or sheets with you, they appear here.
                                                        </p>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Upload className="h-9 w-9 text-slate-300 dark:text-slate-600 mb-2.5" />
                                                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                                            Drop files here or right-click to create / upload
                                                        </p>
                                                        <p className="text-xs text-slate-400 mt-1">
                                                            Supports PDF, Word (DOCX), Excel (XLSX), PowerPoint (PPTX), and TXT
                                                        </p>
                                                    </>
                                                )}
                                            </div>
                                        ) : viewMode === 'grid' ? (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                                                {documents.map((doc) => {
                                                    const rev = doc.current_version;
                                                    const ft = getFileTypeMeta(rev?.file_extension);
                                                    const FileIcon = ft.Icon;
                                                    const idx = getIndexingBadge(rev?.indexing_status);
                                                    const IdxIcon = idx.Icon;
                                                    const isSelected = selectedDoc?.uuid === doc.uuid;

                                                    return (
                                                        <div
                                                            key={doc.uuid}
                                                            data-drive-item="true"
                                                            onClick={() => {
                                                                setInspectorType('file');
                                                                setSelectedDoc(doc);
                                                            }}
                                                            onDoubleClick={() => {
                                                                recordRecentOpen('file', doc);
                                                                router.visit(buildFileUrl('file', doc.uuid));
                                                            }}
                                                            className={`group rounded-2xl border p-3 cursor-pointer transition-all ${
                                                                isSelected
                                                                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-500/10'
                                                                    : 'border-stone-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-slate-800/40 hover:bg-[#EDF2FA] dark:hover:bg-slate-800/80'
                                                            }`}
                                                        >
                                                            {/* Card Header */}
                                                            <div className="flex items-center justify-between gap-1.5 mb-2.5">
                                                                <div className="flex items-center gap-2 min-w-0">
                                                                    <FileIcon className={`h-4 w-4 shrink-0 ${ft.color}`} />
                                                                    <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                                                                        {doc.title}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center gap-0.5 shrink-0">
                                                                    <a
                                                                        href={buildFileUrl('file', doc.uuid)}
                                                                        rel="noopener noreferrer"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded p-1 text-slate-400 hover:text-blue-600 transition-opacity`}
                                                                        title="Open file"
                                                                    >
                                                                        <ExternalLink className="h-3.5 w-3.5" />
                                                                    </a>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setInspectorType('file');
                                                                            setSelectedDoc(doc);
                                                                            setShowInspector(true);
                                                                        }}
                                                                        className={`rounded-full p-1 transition-colors ${
                                                                            isSelected && showInspector
                                                                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/25 dark:text-blue-300'
                                                                                : 'text-slate-400 hover:bg-stone-200/70 hover:text-blue-600 dark:hover:bg-slate-700'
                                                                        }`}
                                                                        title="File properties, organize folder, share & AI index"
                                                                    >
                                                                        <Info className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    {doc.can?.delete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleMoveItemToBin('file', doc.uuid, doc.title);
                                                                            }}
                                                                            className={`${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} rounded-full p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 transition-opacity`}
                                                                            title="Move to Bin"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Google Drive Thumbnail Preview Box */}
                                                            <div className={`relative h-28 rounded-xl ${ft.bg} flex flex-col items-center justify-center border border-stone-200/60 dark:border-slate-700/60`}>
                                                                {doc.ai_enabled && rev?.indexing_status === 'completed' && (
                                                                    <span
                                                                        title="Indexed & detectable by AI"
                                                                        className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
                                                                    >
                                                                        <Sparkles className="h-2.5 w-2.5" /> AI
                                                                    </span>
                                                                )}
                                                                <FileIcon className={`h-9 w-9 ${ft.color} opacity-85`} />
                                                                <span className={`mt-1.5 text-[10px] font-bold tracking-wider ${ft.color}`}>
                                                                    {ft.label} · v{rev?.version ?? 1}
                                                                </span>
                                                            </div>

                                                            {/* Card Footer */}
                                                            <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className={`rounded-full px-2 py-0.5 font-medium uppercase ${getStatusPill(doc.status)}`}>
                                                                        {doc.status}
                                                                    </span>
                                                                    <SharedAvatarStack avatars={doc.shared_avatars} maxVisible={3} />
                                                                </div>
                                                                <span className={`inline-flex items-center gap-1 font-medium ${idx.cls}`}>
                                                                    <IdxIcon className="h-3 w-3" />
                                                                    {idx.label}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            /* Google Drive List Table View */
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-xs text-left">
                                                    <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                                                        <tr>
                                                            <th className="py-2.5 pr-3">Name</th>
                                                            <th className="py-2.5 px-2">Department</th>
                                                            <th className="py-2.5 px-2">Status</th>
                                                            <th className="py-2.5 px-2">AI Status</th>
                                                            <th className="py-2.5 px-2">Last modified</th>
                                                            <th className="py-2.5 px-2 text-right">File size</th>
                                                            <th className="py-2.5 pl-2 text-right">Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800/70">
                                                        {documents.map((doc) => {
                                                            const rev = doc.current_version;
                                                            const ft = getFileTypeMeta(rev?.file_extension);
                                                            const FileIcon = ft.Icon;
                                                            const idx = getIndexingBadge(rev?.indexing_status);
                                                            const IdxIcon = idx.Icon;
                                                            const isSelected = selectedDoc?.uuid === doc.uuid;

                                                            return (
                                                                <tr
                                                                    key={doc.uuid}
                                                                    onClick={() => {
                                                                        setInspectorType('file');
                                                                        setSelectedDoc(doc);
                                                                    }}
                                                                    onDoubleClick={() => {
                                                                        recordRecentOpen('file', doc);
                                                                        router.visit(buildFileUrl('file', doc.uuid));
                                                                    }}
                                                                    className={`cursor-pointer transition-colors ${
                                                                        isSelected
                                                                            ? 'bg-blue-50/70 dark:bg-blue-500/15'
                                                                            : 'hover:bg-stone-50 dark:hover:bg-slate-800/50'
                                                                    }`}
                                                                >
                                                                    <td className="py-2.5 pr-3">
                                                                        <div className="flex items-center gap-2.5">
                                                                            <FileIcon className={`h-4 w-4 shrink-0 ${ft.color}`} />
                                                                            <a
                                                                                href={buildFileUrl('file', doc.uuid)}
                                                                                rel="noopener noreferrer"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                className="font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600 truncate max-w-[260px]"
                                                                            >
                                                                                {doc.title}
                                                                            </a>
                                                                            <span className="text-[10px] text-slate-400">v{rev?.version ?? 1}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="py-2.5 px-2 text-slate-500">
                                                                        <div className="flex items-center gap-2">
                                                                            <SharedAvatarStack avatars={doc.shared_avatars} maxVisible={3} />
                                                                            <span className="truncate">{doc.department?.name || '—'}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="py-2.5 px-2">
                                                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${getStatusPill(doc.status)}`}>
                                                                            {doc.status}
                                                                        </span>
                                                                    </td>
                                                                     <td className="py-2.5 px-2">
                                                                        {doc.ai_enabled && rev?.indexing_status === 'completed' ? (
                                                                            <span
                                                                                title="Indexed & detectable by AI"
                                                                                className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-semibold"
                                                                            >
                                                                                <Sparkles className="h-3 w-3" /> AI Indexed
                                                                            </span>
                                                                        ) : (
                                                                            <span className={`inline-flex items-center gap-1 font-medium ${idx.cls}`}>
                                                                                <IdxIcon className="h-3 w-3" /> {idx.label}
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                    <td className="py-2.5 px-2 text-slate-500">{formatDate(doc.updated_at)}</td>
                                                                    <td className="py-2.5 px-2 text-right text-slate-500">{formatBytes(rev?.file_size_bytes)}</td>
                                                                    <td className="py-2.5 pl-2 text-right">
                                                                        <div className="inline-flex items-center gap-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setInspectorType('file');
                                                                                    setSelectedDoc(doc);
                                                                                    setShowInspector(true);
                                                                                }}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                                                                                title="File info drawer"
                                                                            >
                                                                                <Info className="h-3.5 w-3.5" />
                                                                            </button>
                                                                            <a
                                                                                href={buildFileUrl('file', doc.uuid)}
                                                                                rel="noopener noreferrer"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-200/70 hover:text-blue-600"
                                                                                title="Open file"
                                                                            >
                                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                                            </a>
                                                                            {doc.can?.download && rev?.original_filename && (
                                                                                <a
                                                                                    href={`/api/v1/di/documents/${doc.uuid}/download`}
                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-200/70 hover:text-slate-900"
                                                                                    title="Download"
                                                                                >
                                                                                    <Download className="h-3.5 w-3.5" />
                                                                                </a>
                                                                            )}
                                                                            {doc.can?.delete && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleMoveItemToBin('file', doc.uuid, doc.title);
                                                                                    }}
                                                                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-600"
                                                                                    title="Move to Bin"
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </section>
                                    )}
                                </div>
                            </>
                        )}
                    </main>

                    {/* Google Drive Right Details / Organize / Share / AI Index Drawer */}
                    {showInspector && activeSection !== 'qa' && activeSection !== 'bin' && (
                        inspectorType === 'folder' && (inspectedFolder || currentFolder) ? (
                            <FolderInfoDrawer
                                folder={inspectedFolder || currentFolder}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                initialTab={folderInspectorTab}
                                onClose={() => {
                                    setShowInspector(false);
                                    setInspectedFolder(null);
                                }}
                                onFolderUpdated={(updated) => {
                                    setFolders((prev) =>
                                        prev
                                            .map((folder) => (Number(folder.id) === Number(updated.id) ? { ...folder, ...updated } : folder))
                                            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                                    );
                                    if (inspectedFolder && Number(inspectedFolder.id) === Number(updated.id)) {
                                        setInspectedFolder((prev) => ({ ...prev, ...updated }));
                                    }
                                }}
                                onFolderDeleted={removeFolderFromState}
                            />
                        ) : (activeSection === 'drive' || activeSection === 'my_department') && currentFolder && !selectedDoc ? (
                            <FolderInfoDrawer
                                folder={currentFolder}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                initialTab={folderInspectorTab}
                                onClose={() => setShowInspector(false)}
                                onFolderUpdated={(updated) => {
                                    setFolders((prev) =>
                                        prev
                                            .map((folder) => (Number(folder.id) === Number(updated.id) ? { ...folder, ...updated } : folder))
                                            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                                    );
                                }}
                                onFolderDeleted={removeFolderFromState}
                            />
                        ) : inspectorType === 'sheet' ? (
                            <SheetInfoDrawer
                                sheet={selectedDoc}
                                folders={folders}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                showOpenButton={true}
                                onClose={() => setShowInspector(false)}
                                onSheetUpdated={(updated) => {
                                    setSelectedDoc(updated);
                                    if (Number(updated?.folder?.id || 0) !== Number(selectedFolderId || 0)) {
                                        setSheets((prev) => prev.filter((s) => s.uuid !== updated.uuid));
                                    } else {
                                        setSheets((prev) => prev.map((s) => (s.uuid === updated.uuid ? updated : s)));
                                    }
                                }}
                                onSheetDeleted={() => {
                                    const deletedUuid = selectedDoc?.uuid;
                                    setSelectedDoc(null);
                                    setShowInspector(false);
                                    if (deletedUuid) setSheets((prev) => prev.filter((s) => s.uuid !== deletedUuid));
                                }}
                                onFolderCreated={(created) => {
                                    setFolders((prev) => [...prev, created]);
                                }}
                            />
                        ) : inspectorType === 'word' ? (
                            <WordInfoDrawer
                                wordDoc={selectedDoc}
                                folders={folders}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                onClose={() => setShowInspector(false)}
                                onWordUpdated={(updated) => {
                                    setSelectedDoc(updated);
                                    if (Number(updated?.folder?.id || 0) !== Number(selectedFolderId || 0)) {
                                        setWordDocs((prev) => prev.filter((w) => w.uuid !== updated.uuid));
                                    } else {
                                        setWordDocs((prev) => prev.map((w) => (w.uuid === updated.uuid ? updated : w)));
                                    }
                                }}
                                onWordDeleted={() => {
                                    const deletedUuid = selectedDoc?.uuid;
                                    setSelectedDoc(null);
                                    setShowInspector(false);
                                    if (deletedUuid) setWordDocs((prev) => prev.filter((w) => w.uuid !== deletedUuid));
                                }}
                                onFolderCreated={(created) => {
                                    setFolders((prev) => [...prev, created]);
                                }}
                            />
                        ) : (
                            <DriveFileDrawer
                                doc={selectedDoc}
                                folders={folders}
                                departments={departments}
                                branches={branches}
                                users={users}
                                roles={roles}
                                onClose={() => setShowInspector(false)}
                                onDocUpdated={(updated) => {
                                    setSelectedDoc(updated);
                                    if (activeSection === 'drive' && Number(updated?.folder?.id || 0) !== Number(selectedFolderId || 0)) {
                                        setDocuments((prev) => prev.filter((d) => d.uuid !== updated.uuid));
                                    } else {
                                        setDocuments((prev) => prev.map((d) => (d.uuid === updated.uuid ? updated : d)));
                                    }
                                }}
                                onDocDeleted={() => {
                                    const deletedUuid = selectedDoc?.uuid;
                                    setSelectedDoc(null);
                                    setShowInspector(false);
                                    if (deletedUuid) setDocuments((prev) => prev.filter((d) => d.uuid !== deletedUuid));
                                }}
                                onFolderCreated={(created) => {
                                    setFolders((prev) => [...prev, created]);
                                }}
                            />
                        )
                    )}
                </div>
            </div>

            {/* Right-Click Quick Create Context Menu (Empty Drive Pane) */}
            {contextMenu && canUpload && (
                <>
                    <div
                        className="fixed inset-0 z-[275]"
                        onClick={() => setContextMenu(null)}
                        onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu(null);
                        }}
                    />
                    <div
                        style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
                        className="fixed z-[280] w-56 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-xs"
                    >
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                setShowFolderModal(true);
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <FolderPlus className="h-4 w-4 text-slate-500" />
                            <span>New folder</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                openUploadWithFile(null);
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <Upload className="h-4 w-4 text-blue-600" />
                            <span>File upload</span>
                        </button>
                        <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                setShowWordModal(true);
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <FileText className="h-4 w-4 text-blue-600" />
                            <span>New Word Document</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                setShowSheetModal(true);
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                            <span>New Knowledge Sheet</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                setNewFileTitle('');
                                setNewFileModalType('pptx');
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <Presentation className="h-4 w-4 text-amber-600" />
                            <span>New PowerPoint</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setContextMenu(null);
                                setNewFileTitle('');
                                setNewFileModalType('drawio');
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <Workflow className="h-4 w-4 text-violet-600" />
                            <span>New Diagram</span>
                        </button>
                    </div>
                </>
            )}

            {/* Upload Document Modal */}
            {showUpload && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
                    <form
                        onSubmit={handleUploadSubmit}
                        className="w-full max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl text-sm"
                    >
                        <div className="flex items-start justify-between border-b border-stone-100 dark:border-slate-800 px-5 py-4 sm:px-6">
                            <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                                    <FileUp className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="font-semibold text-slate-900 dark:text-white">Upload to Company Drive</h3>
                                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Add a file and set where it can be accessed.</p>
                                </div>
                            </div>
                            <button type="button" disabled={uploading} onClick={() => setShowUpload(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800" aria-label="Close upload dialog">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="space-y-5 px-5 py-5 sm:px-6">
                            <div>
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Choose a file</span>
                                    <span className="text-[11px] text-slate-400">PDF, DOCX, TXT, XLSX, PPTX, DRAWIO</span>
                                </div>
                                <label
                                    htmlFor="drive-upload-file"
                                    onDragOver={(event) => { event.preventDefault(); setUploadDropActive(true); }}
                                    onDragLeave={(event) => { event.preventDefault(); setUploadDropActive(false); }}
                                    onDrop={(event) => {
                                        event.preventDefault();
                                        setUploadDropActive(false);
                                        const file = event.dataTransfer?.files?.[0] || null;
                                        if (file) {
                                            setUploadForm((prev) => ({
                                                ...prev,
                                                file,
                                                title: prev.title || file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
                                            }));
                                        }
                                    }}
                                    className={`flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-6 text-center transition-colors ${
                                        uploadDropActive
                                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10'
                                            : 'border-stone-300 bg-stone-50/70 hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:bg-blue-500/5'
                                    } ${uploading ? 'pointer-events-none opacity-60' : ''}`}
                                >
                                    <input
                                        id="drive-upload-file"
                                        type="file"
                                        accept=".pdf,.docx,.txt,.xlsx,.pptx,.drawio"
                                        disabled={uploading}
                                        onChange={(event) => {
                                            const file = event.target.files?.[0] || null;
                                            setUploadForm((prev) => ({
                                                ...prev,
                                                file,
                                                title: prev.title || (file ? file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ') : ''),
                                            }));
                                            event.target.value = '';
                                        }}
                                        className="sr-only"
                                    />
                                    <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-300">
                                        <Upload className="h-5 w-5" />
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Drop a file here or <span className="text-blue-600 dark:text-blue-400">browse</span></span>
                                    <span className="mt-1 text-xs text-slate-500">Maximum size and supported types follow your Drive policy.</span>
                                </label>
                            </div>

                            {uploadForm.file && (
                                <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 dark:border-blue-500/20 dark:bg-blue-500/5">
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white dark:bg-slate-800">
                                        {(() => {
                                            const ext = uploadForm.file.name.split('.').pop()?.toLowerCase();
                                            const MetaIcon = getFileTypeMeta(ext).Icon;
                                            return <MetaIcon className={`h-5 w-5 ${getFileTypeMeta(ext).color}`} />;
                                        })()}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{uploadForm.file.name}</div>
                                        <div className="mt-0.5 text-[11px] text-slate-500">{formatBytes(uploadForm.file.size)}</div>
                                    </div>
                                    {!uploading && (
                                        <button
                                            type="button"
                                            onClick={() => setUploadForm((prev) => ({ ...prev, file: null }))}
                                            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600 dark:hover:bg-slate-800"
                                            aria-label="Remove selected file"
                                            title="Remove file"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    )}
                                </div>
                            )}

                            <label className="block">
                                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Document title <span className="text-rose-500">*</span></span>
                                <input
                                    type="text"
                                    required
                                    disabled={uploading}
                                    value={uploadForm.title}
                                    onChange={(event) => setUploadForm((prev) => ({ ...prev, title: event.target.value }))}
                                    placeholder="Name this file"
                                    className="mt-1.5 w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                />
                            </label>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <label className="block">
                                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Department</span>
                                    <select
                                        value={uploadForm.department_id}
                                        disabled={uploading}
                                        onChange={(event) => setUploadForm((prev) => ({ ...prev, department_id: event.target.value }))}
                                        className="mt-1.5 w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                    >
                                        <option value="">Default (My Dept)</option>
                                        {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                                    </select>
                                </label>
                                <label className="block">
                                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">General access</span>
                                    <div className="mt-1.5 flex gap-1.5">
                                        <select
                                            value={uploadForm.general_access || uploadForm.visibility}
                                            disabled={uploading}
                                            onChange={(event) => {
                                                const ga = event.target.value;
                                                setUploadForm((prev) => ({
                                                    ...prev,
                                                    general_access: ga,
                                                    visibility: ga === 'organization' ? 'company' : ga === 'department' ? 'department' : 'restricted',
                                                }));
                                            }}
                                            className="flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                        >
                                            <option value="restricted">Restricted</option>
                                            <option value="department">Department</option>
                                            <option value="organization">Your Organization</option>
                                            <option value="anyone_with_link">Anyone with the link</option>
                                        </select>
                                        {(uploadForm.general_access || uploadForm.visibility) !== 'restricted' && (
                                            <select
                                                value={uploadForm.general_access_role || 'viewer'}
                                                disabled={uploading}
                                                onChange={(event) => setUploadForm((prev) => ({ ...prev, general_access_role: event.target.value }))}
                                                className="rounded-lg border border-stone-200 bg-white px-2 py-2.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                            >
                                                <option value="viewer">Viewer</option>
                                                <option value="commenter">Commenter</option>
                                                <option value="editor">Editor</option>
                                            </select>
                                        )}
                                    </div>
                                </label>
                            </div>

                            {uploading && (
                                <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/60 p-3 dark:border-blue-500/20 dark:bg-blue-500/5" aria-live="polite">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="inline-flex items-center gap-2 font-medium text-blue-700 dark:text-blue-300">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading file…
                                        </span>
                                        <span className="tabular-nums text-slate-500">{uploadProgress}%</span>
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded-full bg-blue-100 dark:bg-slate-800">
                                        <div className="h-full rounded-full bg-blue-600 transition-[width] duration-200" style={{ width: `${uploadProgress}%` }} />
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex flex-col-reverse gap-3 border-t border-stone-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-slate-800">
                            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                                Stored privately. Uploading uses no AI tokens.
                            </p>
                            <div className="flex justify-end gap-2">
                                <button type="button" disabled={uploading} onClick={() => setShowUpload(false)} className="rounded-lg border border-stone-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-stone-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                                Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={uploading || !uploadForm.file}
                                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
                                    {uploading ? 'Uploading…' : 'Upload file'}
                                </button>
                            </div>
                        </div>
                    </form>
                </div>
            )}

            {/* New Word Document Modal */}
            {showWordModal && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4">
                    <form
                        onSubmit={handleCreateWordDoc}
                        className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
                    >
                        <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-blue-600" />
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">New Word Document</h3>
                        </div>
                        <input
                            type="text"
                            required
                            placeholder="Document title (e.g. Q4 Branch SOP)"
                            value={wordTitle}
                            onChange={(e) => setWordTitle(e.target.value)}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                        <select
                            value={wordTemplate}
                            onChange={(e) => setWordTemplate(e.target.value)}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                        >
                            <option value="blank">Template: Blank Document</option>
                            <option value="meeting">Template: Meeting Minutes</option>
                            <option value="sop">Template: SOP / Company Policy</option>
                            <option value="proposal">Template: Project Proposal</option>
                        </select>
                        <div className="flex items-center gap-2">
                            <select
                                value={wordVisibility}
                                onChange={(e) => setWordVisibility(e.target.value)}
                                className="min-w-0 flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                            >
                                <option value="restricted">Restricted (Invited only)</option>
                                <option value="department">Department</option>
                                <option value="organization">Your Organization</option>
                                <option value="anyone_with_link">Anyone with the link</option>
                            </select>
                            {wordVisibility !== 'restricted' && (
                                <select
                                    value={wordGeneralAccessRole}
                                    onChange={(e) => setWordGeneralAccessRole(e.target.value)}
                                    className="shrink-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowWordModal(false)} className="rounded-lg border px-3 py-1.5">
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={creatingWord}
                                className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-500"
                            >
                                {creatingWord ? 'Creating...' : 'Create & Open Live'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* New Knowledge Sheet Modal */}
            {showSheetModal && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4">
                    <form
                        onSubmit={handleCreateSheet}
                        className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
                    >
                        <div className="flex items-center gap-2">
                            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">New Live Knowledge Sheet</h3>
                        </div>
                        <input
                            type="text"
                            required
                            placeholder="Sheet title (e.g. Daily Branch Sales Tracker)"
                            value={sheetTitle}
                            onChange={(e) => setSheetTitle(e.target.value)}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                        <div className="flex items-center gap-2">
                            <select
                                value={sheetVisibility}
                                onChange={(e) => setSheetVisibility(e.target.value)}
                                className="min-w-0 flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                            >
                                <option value="restricted">Restricted (Invited only)</option>
                                <option value="department">Department</option>
                                <option value="organization">Your Organization</option>
                                <option value="anyone_with_link">Anyone with the link</option>
                            </select>
                            {sheetVisibility !== 'restricted' && (
                                <select
                                    value={sheetGeneralAccessRole}
                                    onChange={(e) => setSheetGeneralAccessRole(e.target.value)}
                                    className="shrink-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowSheetModal(false)} className="rounded-lg border px-3 py-1.5">
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={creatingSheet}
                                className="rounded-lg bg-emerald-600 px-4 py-1.5 font-medium text-white hover:bg-emerald-500"
                            >
                                {creatingSheet ? 'Creating...' : 'Create & Open Live'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* New PowerPoint / Diagram Modal */}
            {newFileModalType && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4">
                    <form
                        onSubmit={handleCreateExtraFile}
                        className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
                    >
                        <div className="flex items-center gap-2">
                            {newFileModalType === 'pptx' ? (
                                <Presentation className="h-4 w-4 text-amber-600" />
                            ) : (
                                <Workflow className="h-4 w-4 text-violet-600" />
                            )}
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                {newFileModalType === 'pptx' ? 'New PowerPoint (.pptx)' : 'New Diagram (.drawio)'}
                            </h3>
                        </div>
                        <input
                            type="text"
                            required
                            placeholder={
                                newFileModalType === 'pptx'
                                    ? 'Presentation title (e.g. Q4 Sales Review)'
                                    : 'Diagram title (e.g. Order Approval Workflow)'
                            }
                            value={newFileTitle}
                            onChange={(e) => setNewFileTitle(e.target.value)}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                        <div className="flex items-center gap-2">
                            <select
                                value={newFileVisibility}
                                onChange={(e) => setNewFileVisibility(e.target.value)}
                                className="min-w-0 flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                            >
                                <option value="restricted">Restricted (Invited only)</option>
                                <option value="department">Department</option>
                                <option value="organization">Your Organization</option>
                                <option value="anyone_with_link">Anyone with the link</option>
                            </select>
                            {newFileVisibility !== 'restricted' && (
                                <select
                                    value={newFileGeneralAccessRole}
                                    onChange={(e) => setNewFileGeneralAccessRole(e.target.value)}
                                    className="shrink-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setNewFileModalType(null)}
                                className="rounded-lg border px-3 py-1.5"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={creatingNewFile}
                                className={`rounded-lg px-4 py-1.5 font-medium text-white disabled:opacity-50 ${
                                    newFileModalType === 'pptx'
                                        ? 'bg-amber-600 hover:bg-amber-500'
                                        : 'bg-violet-600 hover:bg-violet-500'
                                }`}
                            >
                                {creatingNewFile ? 'Creating...' : 'Create & Open'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* New Folder Modal */}
            {showFolderModal && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4">
                    <form
                        onSubmit={handleCreateFolder}
                        className="w-full max-w-sm rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
                    >
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">New Folder</h3>
                        <input
                            type="text"
                            required
                            placeholder="Untitled folder"
                            value={folderName}
                            onChange={(e) => setFolderName(e.target.value)}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                        <div className="flex gap-1.5">
                            <select
                                value={folderVisibility}
                                onChange={(e) => setFolderVisibility(e.target.value)}
                                className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                            >
                                <option value="restricted">Restricted (Invited only)</option>
                                <option value="department">Department</option>
                                <option value="organization">Your Organization</option>
                                <option value="anyone_with_link">Anyone with the link</option>
                            </select>
                            {folderVisibility !== 'restricted' && (
                                <select
                                    value={folderGeneralAccessRole}
                                    onChange={(e) => setFolderGeneralAccessRole(e.target.value)}
                                    className="rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                            )}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowFolderModal(false)} className="rounded-lg border px-3 py-1.5">
                                Cancel
                            </button>
                            <button type="submit" disabled={creatingFolder} className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white">
                                {creatingFolder ? 'Creating...' : 'Create'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Rename Folder Modal */}
            {renamingFolder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
                    <form
                        onSubmit={handleRenameFolder}
                        className="w-full max-w-sm rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Rename Folder</h3>
                            <button type="button" onClick={() => setRenamingFolder(null)} className="text-slate-400 hover:text-slate-600">
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <input
                            type="text"
                            required
                            autoFocus
                            value={renameFolderName}
                            onChange={(e) => setRenameFolderName(e.target.value)}
                            placeholder="Folder name"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                        />
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                disabled={savingFolderRename}
                                onClick={() => setRenamingFolder(null)}
                                className="rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-1.5"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingFolderRename || !renameFolderName.trim()}
                                className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                                {savingFolderRename ? 'Saving...' : 'Rename'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
