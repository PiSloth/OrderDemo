import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
    AlertTriangle,
    ArrowLeft,
    Calendar,
    CheckCircle2,
    Clock,
    Download,
    FileSpreadsheet,
    History,
    Info,
    Loader2,
    Lock,
    RefreshCw,
    Save,
    Shield,
    Users,
    X,
} from 'lucide-react';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import SheetInfoDrawer from '../../components/documentIntelligence/SheetInfoDrawer';
import DriveSharePanel from '../../components/documentIntelligence/DriveSharePanel';
import DocumentUnlockScreen from '../../components/documentIntelligence/DocumentUnlockScreen';
import OnlyOfficeEditor from '../../components/documentIntelligence/OnlyOfficeEditor';
import DriveWatermarkOverlay from '../../components/documentIntelligence/DriveWatermarkOverlay';
import DriveReauthModal from '../../components/documentIntelligence/DriveReauthModal';
import useDriveContentProtection from '../../Hooks/useDriveContentProtection';
import {
    decryptJsonWithDek,
    E2EE_MODE,
    encryptJsonWithDek,
    exportWorkbookToCsv,
} from '../../utils/documentCrypto';

const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86400000;

function isDateNumberFormat(pattern) {
    if (!pattern || typeof pattern !== 'string') return false;
    const lower = pattern.toLowerCase().replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
    if (lower === 'general' || lower === '@' || lower.includes('#') || lower.includes('0.0')) {
        return false;
    }
    const hasYear = lower.includes('yy');
    const hasDay = /(^|[^a-z])d{1,4}([^a-z]|$)/.test(lower);
    const hasMonth = /(^|[^a-z])m{1,5}([^a-z]|$)/.test(lower);
    return (hasYear && (hasMonth || hasDay)) || (hasMonth && hasDay);
}

function cellValueToIsoDate(val) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 1 && val < 2958466) {
        const dt = new Date(EXCEL_EPOCH_UTC_MS + Math.floor(val) * MS_PER_DAY);
        return dt.toISOString().slice(0, 10);
    }
    if (typeof val === 'string' && val.trim() !== '') {
        const trimmed = val.trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
            return trimmed.slice(0, 10);
        }
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) {
            const y = parsed.getFullYear();
            const m = String(parsed.getMonth() + 1).padStart(2, '0');
            const d = String(parsed.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
    }
    return '';
}

function isoDateToExcelSerial(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
    const [y, m, d] = isoDate.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - EXCEL_EPOCH_UTC_MS) / MS_PER_DAY);
}

/**
 * Convert legacy/starter columns_schema + rows into an initial Univer IWorkbookData snapshot.
 */
function buildInitialWorkbookData(sheetData) {
    if (sheetData?.workbook_data && typeof sheetData.workbook_data === 'object' && sheetData.workbook_data.sheets) {
        return sheetData.workbook_data;
    }

    const columns = Array.isArray(sheetData?.columns_schema) && sheetData.columns_schema.length > 0
        ? sheetData.columns_schema
        : [
            { key: 'date', label: 'Date', width: 130 },
            { key: 'item', label: 'Item / Task', width: 240 },
            { key: 'qty', label: 'Qty', width: 100 },
            { key: 'unit_price', label: 'Unit Price', width: 130 },
            { key: 'total', label: 'Total', width: 130, type: 'formula' },
            { key: 'status', label: 'Status', width: 130 },
            { key: 'notes', label: 'Notes', width: 220 },
        ];

    const rows = Array.isArray(sheetData?.rows) ? sheetData.rows : [];
    const cellData = { 0: {} };
    const columnData = {};

    columns.forEach((col, cIdx) => {
        columnData[cIdx] = { w: col.width || 150 };
        cellData[0][cIdx] = {
            v: col.label || col.key,
            s: {
                bl: 1,
                bg: { rgb: '#F0F4F9' },
                cl: { rgb: '#1E293B' },
            },
        };
    });

    rows.forEach((row, rIdx) => {
        const excelRow = rIdx + 1;
        cellData[excelRow] = {};
        columns.forEach((col, cIdx) => {
            const val = row.cells?.[col.key];
            if (col.type === 'formula' && col.key === 'total') {
                cellData[excelRow][cIdx] = { f: `=C${excelRow + 1}*D${excelRow + 1}` };
            } else if (val !== undefined && val !== null && val !== '') {
                const num = Number(val);
                cellData[excelRow][cIdx] = {
                    v: (col.type === 'number' || col.type === 'currency') && Number.isFinite(num) ? num : val,
                };
            }
        });
    });

    return {
        id: sheetData?.uuid || 'stt-workbook',
        name: sheetData?.title || 'Untitled Sheet',
        sheetOrder: ['sheet-01'],
        sheets: {
            'sheet-01': {
                id: 'sheet-01',
                name: 'Sheet 1',
                rowCount: Math.max(100, rows.length + 30),
                columnCount: Math.max(26, columns.length + 10),
                columnData,
                cellData,
            },
        },
    };
}

export default function SheetEditor({
    sheetUuid,
    canEdit = false,
    canManage = false,
    onlyOfficeEnabled = false,
    folders: initialFolders = [],
    departments = [],
    branches = [],
    users = [],
    roles = [],
}) {
    const [loading, setLoading] = useState(true);
    const [sheetData, setSheetData] = useState(null);
    const [folders, setFolders] = useState(initialFolders);
    const [title, setTitle] = useState('Untitled Sheet');
    const [activities, setActivities] = useState([]);
    const [visibility, setVisibility] = useState('department');
    const [grants, setGrants] = useState([]);

    const [saveState, setSaveState] = useState('saved'); // 'saved' | 'dirty' | 'saving' | 'error'
    const [showInfoDrawer, setShowInfoDrawer] = useState(false);
    const [infoDrawerTab, setInfoDrawerTab] = useState('details');
    const [showHistory, setShowHistory] = useState(false);
    const [showPermissions, setShowPermissions] = useState(false);
    const [newGrantType, setNewGrantType] = useState('department');
    const [newGrantId, setNewGrantId] = useState('');
    const [unlockedDek, setUnlockedDek] = useState(null);
    const [decryptedWorkbook, setDecryptedWorkbook] = useState(null);
    const [datePickerState, setDatePickerState] = useState(null); // { row, column, value, pattern, top, left }
    const [participants, setParticipants] = useState([]);
    const [conflictInfo, setConflictInfo] = useState(null);
    const [remoteUpdateNotice, setRemoteUpdateNotice] = useState(null);
    const [forceFallbackEditor, setForceFallbackEditor] = useState(false);
    const [onlyOfficeReloadKey, setOnlyOfficeReloadKey] = useState(0);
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
        if (sheetData?.folder?.id) {
            return `/document-intelligence?folder=${sheetData.folder.id}`;
        }
        if (typeof window !== 'undefined') {
            try {
                const saved = window.sessionStorage.getItem('di_last_drive_url');
                if (saved && saved.startsWith('/document-intelligence')) return saved;
            } catch {}
        }
        return '/document-intelligence';
    })();

    const containerRef = useRef(null);
    const univerRef = useRef(null);
    const univerApiRef = useRef(null);
    const saveTimerRef = useRef(null);
    const titleRef = useRef(title);
    const dekRef = useRef(null);
    const sheetModeRef = useRef('none');
    const readyForAutoSaveRef = useRef(false);
    const lastVersionRef = useRef(null);
    const saveStateRef = useRef('saved');
    const useOnlyOfficeRef = useRef(false);

    const isE2ee = sheetData?.encryption_mode === E2EE_MODE;
    const isLocked = isE2ee && !unlockedDek;
    const canDownload = Boolean(sheetData?.can?.download);
    const canExport = Boolean(sheetData?.can?.export ?? sheetData?.can?.download);
    const useOnlyOffice = Boolean(onlyOfficeEnabled && !forceFallbackEditor && sheetData && !isE2ee);
    useOnlyOfficeRef.current = useOnlyOffice;

    useDriveContentProtection({
        canPrint: useOnlyOffice || sheetData?.can?.print !== false,
        canCopy: useOnlyOffice || sheetData?.can?.copy !== false,
        auditContext: sheetUuid ? { itemType: 'sheet', itemIdentifier: sheetUuid } : null,
    });

    useEffect(() => {
        titleRef.current = title;
    }, [title]);

    useEffect(() => {
        saveStateRef.current = saveState;
    }, [saveState]);

    const loadSheet = useCallback(async (silent = false) => {
        if (!silent) {
            setLoading(true);
        }
        try {
            const res = await axios.get(`/api/v1/di/sheets/${sheetUuid}`);
            const data = res.data?.data;
            if (data) {
                lastVersionRef.current = data.updated_at || null;
                setSheetData(data);
                sheetModeRef.current = data.encryption_mode || 'none';
                setTitle(data.title || 'Untitled Sheet');
                setActivities(Array.isArray(data.activities) ? data.activities : []);
                setVisibility(data.visibility || 'department');
                setGrants(Array.isArray(data.permissions) ? data.permissions : []);
                setConflictInfo(null);
                setRemoteUpdateNotice(null);
                setSaveState('saved');
                if (data.encryption_mode !== E2EE_MODE) {
                    setDecryptedWorkbook(null);
                } else if (dekRef.current && data.workbook_data) {
                    const wb = await decryptJsonWithDek({
                        dek: dekRef.current,
                        uuid: data.uuid,
                        contentType: 'sheet_workbook',
                        envelope: data.workbook_data,
                    });
                    setDecryptedWorkbook(wb);
                }
            }
        } catch (err) {
            if (err?.response?.status === 423 && err?.response?.data?.requires_reauth) {
                setReauthState({
                    title: err.response.data.title || 'Protected Sheet',
                    sensitivityLabel: err.response.data.sensitivity_label || 'strictly_confidential',
                });
            } else if (!silent) {
                toast.error('Unable to load knowledge sheet.');
            }
        } finally {
            if (!silent) {
                setLoading(false);
            }
        }
    }, [sheetUuid]);

    useEffect(() => {
        loadSheet();
    }, [loadSheet]);

    const persistWorkbook = useCallback(async (overrideTitle = null, forceOverwrite = false) => {
        if (!canEdit) return;
        const api = univerApiRef.current;
        const activeWorkbook = api?.getActiveWorkbook?.();
        const snapshot = activeWorkbook?.save ? activeWorkbook.save() : null;

        setSaveState('saving');
        try {
            let workbookToSend = snapshot;
            if (sheetModeRef.current === E2EE_MODE) {
                if (!dekRef.current) {
                    setSaveState('error');
                    toast.error('Sheet is locked. Unlock to save changes.');
                    return;
                }
                if (snapshot) {
                    workbookToSend = await encryptJsonWithDek({
                        dek: dekRef.current,
                        uuid: sheetUuid,
                        contentType: 'sheet_workbook',
                        data: snapshot,
                    });
                }
            }

            const res = await axios.put(`/api/v1/di/sheets/${sheetUuid}/autosave`, {
                title: overrideTitle ?? titleRef.current,
                ...(!useOnlyOfficeRef.current && workbookToSend ? { workbook_data: workbookToSend } : {}),
                expected_version: lastVersionRef.current,
                force_overwrite: forceOverwrite,
            });
            const updated = res.data?.data;
            const nextVersion = res.data?.version || updated?.updated_at || null;
            if (nextVersion) {
                lastVersionRef.current = nextVersion;
            }
            if (updated?.activities) {
                setActivities(updated.activities);
            }
            setConflictInfo(null);
            setRemoteUpdateNotice(null);
            setSaveState('saved');
        } catch (err) {
            if (err?.response?.status === 409 && err?.response?.data?.code === 'version_conflict') {
                setSaveState('error');
                setConflictInfo({
                    message: err.response.data.message || 'Another colleague saved newer changes.',
                    updated_by_name: err.response.data.updated_by_name || 'Another colleague',
                    server_version: err.response.data.server_version || null,
                });
                return;
            }
            setSaveState('error');
            toast.error('Auto-save failed. Please click Save.');
        }
    }, [canEdit, sheetUuid]);

    // Lightweight live presence heartbeat & viewer auto-refresh (every 8s, PHP + Cache only)
    useEffect(() => {
        if (loading || !sheetData || isLocked || useOnlyOffice) return undefined;

        let active = true;

        const sendHeartbeat = async () => {
            if (!active || document.hidden) return;
            try {
                const mode =
                    canEdit && (saveStateRef.current === 'dirty' || saveStateRef.current === 'saving')
                        ? 'editing'
                        : 'viewing';
                const res = await axios.post(`/api/v1/di/sheets/${sheetUuid}/presence`, { mode });
                if (!active) return;

                if (Array.isArray(res.data?.participants)) {
                    setParticipants(res.data.participants);
                }

                const serverVersion = res.data?.version;
                if (serverVersion && lastVersionRef.current && serverVersion !== lastVersionRef.current) {
                    const editorName = res.data?.updated_by_name || 'A colleague';
                    if (!canEdit || saveStateRef.current === 'saved') {
                        await loadSheet(true);
                        toast.success(`Updated by ${editorName}`, { duration: 2500 });
                    } else {
                        setRemoteUpdateNotice({ updated_by_name: editorName });
                    }
                }
            } catch {
                // Silent fail on transient network blips
            }
        };

        sendHeartbeat();
        const interval = setInterval(sendHeartbeat, 8000);

        return () => {
            active = false;
            clearInterval(interval);
        };
    }, [loading, sheetData?.uuid, isLocked, useOnlyOffice, canEdit, sheetUuid, loadSheet]);

    const scheduleAutoSave = useCallback((overrideTitle = null) => {
        if (!canEdit) return;
        if (!useOnlyOfficeRef.current && !readyForAutoSaveRef.current) return;
        setSaveState('dirty');
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = setTimeout(() => {
            persistWorkbook(overrideTitle);
        }, 1200);
    }, [canEdit, persistWorkbook]);

    // Mount Univer Sheets lazily (code-split so other pages stay fast)
    useEffect(() => {
        if (loading || !sheetData || isLocked || useOnlyOffice || !containerRef.current) return;

        let cancelled = false;
        let readyTimer = null;
        let commandDisposable = null;
        let editStartDisposable = null;
        readyForAutoSaveRef.current = false;

        (async () => {
            try {
                const [
                    { createUniver, LocaleType, mergeLocales },
                    { UniverSheetsCorePreset },
                    { default: UniverPresetSheetsCoreEnUS },
                    { UniverSheetsDataValidationPreset },
                    { default: UniverPresetSheetsDataValidationEnUS },
                ] = await Promise.all([
                    import('@univerjs/presets'),
                    import('@univerjs/preset-sheets-core'),
                    import('@univerjs/preset-sheets-core/locales/en-US'),
                    import('@univerjs/preset-sheets-data-validation'),
                    import('@univerjs/preset-sheets-data-validation/locales/en-US'),
                    import('@univerjs/preset-sheets-core/lib/index.css'),
                    import('@univerjs/preset-sheets-data-validation/lib/index.css'),
                ]);

                if (cancelled || !containerRef.current) return;

                const { univer, univerAPI } = createUniver({
                    locale: LocaleType.EN_US,
                    locales: {
                        [LocaleType.EN_US]: mergeLocales(
                            UniverPresetSheetsCoreEnUS,
                            UniverPresetSheetsDataValidationEnUS
                        ),
                    },
                    presets: [
                        UniverSheetsCorePreset({
                            container: containerRef.current,
                            toolbar: canEdit,
                            formulaBar: true,
                            footer: {
                                sheetBar: true,
                                statisticBar: true,
                                menus: true,
                                zoomSlider: true,
                            },
                        }),
                        UniverSheetsDataValidationPreset({
                            showEditOnDropdown: canEdit,
                            showSearchOnDropdown: true,
                        }),
                    ],
                });

                univerRef.current = univer;
                univerApiRef.current = univerAPI;

                const effectiveSheetData =
                    sheetData.encryption_mode === E2EE_MODE
                        ? { ...sheetData, workbook_data: decryptedWorkbook }
                        : sheetData;
                const workbookData = buildInitialWorkbookData(effectiveSheetData);
                const workbook = univerAPI.createWorkbook(workbookData);

                if (!canEdit && workbook?.setEditable) {
                    try {
                        workbook.setEditable(false);
                    } catch {
                        // Ignore if version uses permission API
                    }
                }

                const handleCommandExecuted = (event) => {
                    if (!readyForAutoSaveRef.current) return;
                    const cmdId = String(event?.id || '');
                    // Ignore pure selection/viewport/UI operations; trigger on actual data/format/validation mutations
                    const isMutation =
                        event?.type === 2 ||
                        cmdId.includes('.mutation.') ||
                        cmdId.includes('data-validation.command.');

                    if (isMutation) {
                        scheduleAutoSave();
                    }
                };

                if (canEdit) {
                    if (univerAPI.Event?.CommandExecuted && typeof univerAPI.addEvent === 'function') {
                        commandDisposable = univerAPI.addEvent(
                            univerAPI.Event.CommandExecuted,
                            handleCommandExecuted
                        );
                    } else if (typeof univerAPI.onCommandExecuted === 'function') {
                        commandDisposable = univerAPI.onCommandExecuted(handleCommandExecuted);
                    }
                }

                // Double-clicking a date-formatted cell opens a floating Date Picker popover
                if (canEdit && univerAPI.Event?.BeforeSheetEditStart && typeof univerAPI.addEvent === 'function') {
                    editStartDisposable = univerAPI.addEvent(
                        univerAPI.Event.BeforeSheetEditStart,
                        (params) => {
                            try {
                                // Only intercept pointer double-click (not keyboard typing)
                                if (params?.keycode !== undefined && params?.keycode !== null) {
                                    return;
                                }
                                const ws = params?.worksheet;
                                if (!ws) return;
                                const range = ws.getRange(params.row, params.column, 1, 1);
                                if (!range) return;

                                // If cell already has a Data Validation rule, let Univer's built-in picker handle it
                                const existingRule = typeof range.getDataValidation === 'function'
                                    ? range.getDataValidation()
                                    : null;
                                if (existingRule) return;

                                const pattern = typeof range.getNumberFormat === 'function'
                                    ? range.getNumberFormat()
                                    : '';

                                if (!isDateNumberFormat(pattern)) {
                                    return;
                                }

                                params.cancel = true;

                                const rawValue = typeof range.getValue === 'function' ? range.getValue() : '';
                                const isoDate = cellValueToIsoDate(rawValue);
                                const rect = typeof range.getCellRect === 'function' ? range.getCellRect() : null;
                                const containerRect = containerRef.current?.getBoundingClientRect();

                                const rawLeft = rect
                                    ? (rect.left < 50 && containerRect ? containerRect.left + rect.left : rect.left)
                                    : (containerRect ? containerRect.left + 120 : 160);
                                const rawTop = rect
                                    ? (rect.top < 50 && containerRect ? containerRect.top + rect.bottom + 4 : rect.bottom + 4)
                                    : (containerRect ? containerRect.top + 120 : 160);

                                const clampedLeft = Math.max(12, Math.min(rawLeft, window.innerWidth - 280));
                                const clampedTop = Math.max(60, Math.min(rawTop, window.innerHeight - 170));

                                setDatePickerState({
                                    row: params.row,
                                    column: params.column,
                                    value: isoDate,
                                    pattern,
                                    top: clampedTop,
                                    left: clampedLeft,
                                });
                            } catch {
                                // Fall back to standard Univer text editing
                            }
                        }
                    );
                }

                readyTimer = setTimeout(() => {
                    readyForAutoSaveRef.current = true;
                }, 600);
            } catch {
                if (!cancelled) {
                    toast.error('Failed to initialize Univer spreadsheet engine.');
                }
            }
        })();

        return () => {
            cancelled = true;
            if (readyTimer) clearTimeout(readyTimer);
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
            commandDisposable?.dispose?.();
            editStartDisposable?.dispose?.();
            try {
                univerRef.current?.dispose();
            } catch {
                // Ignore cleanup errors
            }
            univerRef.current = null;
            univerApiRef.current = null;
        };
    }, [loading, sheetData, isLocked, decryptedWorkbook, canEdit, scheduleAutoSave]);

    const applyPickedDate = useCallback((isoDate) => {
        if (!datePickerState) return;
        const api = univerApiRef.current;
        const sheet = api?.getActiveWorkbook?.()?.getActiveSheet?.();
        if (sheet) {
            const range = sheet.getRange(datePickerState.row, datePickerState.column, 1, 1);
            if (range) {
                if (!isoDate) {
                    range.setValue('');
                } else {
                    const serial = isoDateToExcelSerial(isoDate);
                    if (serial !== null) {
                        range.setValue(serial);
                        if (datePickerState.pattern && typeof range.setNumberFormat === 'function') {
                            range.setNumberFormat(datePickerState.pattern);
                        }
                    }
                }
                scheduleAutoSave();
            }
        }
        setDatePickerState(null);
    }, [datePickerState, scheduleAutoSave]);

    const handleUnlocked = async (dek) => {
        if (!sheetData) return;
        const wb = sheetData.workbook_data
            ? await decryptJsonWithDek({
                  dek,
                  uuid: sheetData.uuid,
                  contentType: 'sheet_workbook',
                  envelope: sheetData.workbook_data,
              })
            : null;
        dekRef.current = dek;
        setDecryptedWorkbook(wb);
        setUnlockedDek(dek);
    };

    const handleLockNow = () => {
        dekRef.current = null;
        setUnlockedDek(null);
        setDecryptedWorkbook(null);
        toast.success('Sheet locked in memory.');
    };

    const handleExportCsv = () => {
        if (!canExport) {
            toast.error('You do not have export permission for this sheet.');
            return;
        }
        if (isE2ee) {
            if (isLocked) {
                toast.error('Unlock the sheet first to export CSV.');
                return;
            }
            const activeWb = univerApiRef.current?.getActiveWorkbook?.();
            const snapshot = activeWb?.save ? activeWb.save() : decryptedWorkbook;
            exportWorkbookToCsv(snapshot, title);
            return;
        }
        if (useOnlyOffice) {
            window.location.href = `/api/v1/di/sheets/${sheetUuid}/export-xlsx`;
            return;
        }
        window.location.href = `/api/v1/di/sheets/${sheetUuid}/export-csv`;
    };

    // Ctrl+S shortcut to save immediately (fallback Univer mode only; OnlyOffice handles Ctrl+S natively)
    useEffect(() => {
        if (useOnlyOffice) return undefined;
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (canEdit) {
                    persistWorkbook();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [canEdit, persistWorkbook, useOnlyOffice]);

    const handleTitleChange = (val) => {
        setTitle(val);
        scheduleAutoSave(val);
    };

    const handleSavePermissions = async () => {
        try {
            await axios.put(`/api/v1/di/sheets/${sheetUuid}/permissions`, {
                visibility,
                grants,
            });
            toast.success('Sheet permissions updated.');
            setShowPermissions(false);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update permissions.');
        }
    };

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#F8FAFD] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px]">
            <Head title={`${title} — Knowledge Sheet`} />
            <Toaster position="top-right" />
            <AppAsideBar showMobileFloatingTrigger={false} />

            {/* Google Sheets–Style Top Bar */}
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <Link
                        href={backToDriveUrl}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
                        title="Back to STT Drive"
                    >
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                        <FileSpreadsheet className="h-4 w-4" />
                    </div>
                    <input
                        type="text"
                        value={title}
                        disabled={!canEdit}
                        onChange={(e) => handleTitleChange(e.target.value)}
                        className="min-w-0 max-w-xs sm:max-w-md rounded-lg border border-transparent hover:border-stone-200 focus:border-blue-500 focus:ring-0 bg-transparent px-2 py-1 text-sm font-semibold text-slate-900 dark:text-white"
                    />

                    {/* Auto-save indicator */}
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400">
                        {saveState === 'saving' && (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                                <span>Saving...</span>
                            </>
                        )}
                        {saveState === 'saved' && (
                            <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                <span>All changes saved</span>
                            </>
                        )}
                        {saveState === 'dirty' && (
                            <>
                                <Clock className="h-3.5 w-3.5 text-amber-500" />
                                <span>Unsaved...</span>
                            </>
                        )}
                    </span>

                    {sheetData?.is_encrypted && (
                        <span
                            className="hidden md:inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-700/50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                            title="Server-side AES-256-GCM encryption at rest"
                        >
                            <Shield className="h-3 w-3" /> Encrypted
                        </span>
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-xs">
                    {/* Active Collaborators Presence Indicator */}
                    {participants.filter((p) => !p.is_self).length > 0 && (
                        <div
                            className="hidden md:flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/80 px-2.5 py-1 text-[11px] font-medium text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200"
                            title={participants
                                .filter((p) => !p.is_self)
                                .map((p) => `${p.name} (${p.mode})`)
                                .join(', ')}
                        >
                            <Users className="h-3.5 w-3.5 shrink-0" />
                            <span className="max-w-[160px] truncate">
                                {(() => {
                                    const others = participants.filter((p) => !p.is_self);
                                    const editing = others.filter((p) => p.mode === 'editing');
                                    if (editing.length > 0) {
                                        return `${editing[0].name} editing${others.length > 1 ? ` +${others.length - 1}` : ''}`;
                                    }
                                    return `${others[0].name}${others.length > 1 ? ` +${others.length - 1}` : ''} viewing`;
                                })()}
                            </span>
                        </div>
                    )}

                    {remoteUpdateNotice && !conflictInfo && (
                        <button
                            type="button"
                            onClick={() => loadSheet(false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
                        >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>New update by {remoteUpdateNotice.updated_by_name}</span>
                        </button>
                    )}

                    {canEdit && !useOnlyOffice && (
                        <button
                            type="button"
                            onClick={() => persistWorkbook()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
                        >
                            <Save className="h-3.5 w-3.5" />
                            <span>Save</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowHistory((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium ${
                            showHistory
                                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                        title="Activity & Change History"
                    >
                        <History className="h-3.5 w-3.5" />
                    </button>

                    {canManage && (
                        <button
                            type="button"
                            onClick={() => setShowPermissions(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
                        >
                            <Shield className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Share</span>
                        </button>
                    )}

                    {isE2ee && unlockedDek && (
                        <button
                            type="button"
                            onClick={handleLockNow}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1.5 font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                            title="Clear decryption key from memory and lock sheet"
                        >
                            <Lock className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Lock</span>
                        </button>
                    )}

                    {canExport && !isLocked && (
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                            title={isE2ee ? 'Export CSV (Client-Side Decrypted)' : useOnlyOffice ? 'Download Excel (.xlsx)' : 'Export CSV'}
                        >
                            <Download className="h-3.5 w-3.5" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => {
                            setShowHistory(false);
                            setInfoDrawerTab('details');
                            setShowInfoDrawer((v) => !v);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                            showInfoDrawer
                                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                        title="Sheet Info, Folder Organize, Share & Activity"
                    >
                        <Info className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">File Info</span>
                    </button>
                </div>
            </header>

            {/* Full-Height Univer Spreadsheet + Optional Activity Drawer */}
            <div className="flex flex-1 min-h-0 overflow-hidden relative">
                {loading && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/80 dark:bg-slate-950/80 text-sm text-slate-400">
                        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading Univer spreadsheet...
                    </div>
                )}

                <div className="flex-1 min-w-0 h-full overflow-hidden bg-white dark:bg-slate-950 flex flex-col">
                    {isLocked && sheetData ? (
                        <DocumentUnlockScreen
                            targetType="sheet"
                            docUuid={sheetData.uuid}
                            docTitle={sheetData.title}
                            encryptionMetadata={sheetData.encryption_metadata}
                            onUnlocked={handleUnlocked}
                        />
                    ) : useOnlyOffice ? (
                        <OnlyOfficeEditor
                            type="sheet"
                            uuid={sheetData.uuid}
                            reloadKey={onlyOfficeReloadKey}
                            onStateChange={(st) => {
                                if (st === 'saved' || st === 'dirty' || st === 'error') {
                                    setSaveState(st);
                                }
                            }}
                            onFallback={() => setForceFallbackEditor(true)}
                        />
                    ) : (
                        <div ref={containerRef} className="univer-canvas-host w-full h-full" />
                    )}
                </div>

                {showInfoDrawer && (
                    <SheetInfoDrawer
                        sheet={sheetData}
                        folders={folders}
                        departments={departments}
                        branches={branches}
                        users={users}
                        roles={roles}
                        activities={activities}
                        canEdit={canEdit}
                        canManage={canManage}
                        initialTab={infoDrawerTab}
                        unlockedDek={unlockedDek}
                        getCurrentWorkbookData={() => {
                            const wb = univerApiRef.current?.getActiveWorkbook?.();
                            return wb?.save ? wb.save() : decryptedWorkbook;
                        }}
                        onDekChanged={(nextDek) => {
                            dekRef.current = nextDek;
                            setUnlockedDek(nextDek);
                        }}
                        onClose={() => setShowInfoDrawer(false)}
                        onSheetUpdated={(updated) => {
                            const prevControls = JSON.stringify(sheetData?.security_controls || null);
                            const prevCan = JSON.stringify(sheetData?.can || null);
                            setSheetData(updated);
                            sheetModeRef.current = updated?.encryption_mode || 'none';
                            setActivities(updated.activities || []);
                            setVisibility(updated.visibility || 'department');
                            setGrants(updated.permissions || []);
                            if (
                                JSON.stringify(updated?.security_controls || null) !== prevControls ||
                                JSON.stringify(updated?.can || null) !== prevCan
                            ) {
                                setOnlyOfficeReloadKey((k) => k + 1);
                            }
                        }}
                        onSheetDeleted={() => router.visit(backToDriveUrl)}
                        onFolderCreated={(created) => setFolders((prev) => [...prev, created])}
                    />
                )}

                {showHistory && !showInfoDrawer && (
                    <aside className="w-80 shrink-0 border-l border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-slate-800">
                            <span className="text-xs font-semibold">Activity & Change History</span>
                            <button type="button" onClick={() => setShowHistory(false)} className="text-slate-400">
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
                            {activities.length === 0 ? (
                                <div className="py-8 text-center text-slate-400">No changes recorded yet.</div>
                            ) : (
                                activities.map((act) => (
                                    <div key={act.id} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5">
                                        <div className="font-medium text-slate-800 dark:text-slate-100">{act.user_name}</div>
                                        <div className="text-slate-600 dark:text-slate-300 mt-0.5">{act.summary}</div>
                                    </div>
                                ))
                            )}
                        </div>
                    </aside>
                )}
            </div>

            {/* Share / Permissions Modal */}
            {showPermissions && canManage && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4">
                    <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold">Share Knowledge Sheet</h3>
                            <button type="button" onClick={() => setShowPermissions(false)}><X className="h-4 w-4" /></button>
                        </div>
                        <DriveSharePanel
                            itemType="sheet"
                            itemIdentifier={sheetUuid}
                            permissionState={sheetData?.permission_state || null}
                            canShare={Boolean(sheetData?.can?.share)}
                            users={users}
                            departments={departments}
                            branches={branches}
                            roles={roles}
                            onSaved={(updated) => {
                                if (updated) {
                                    const prevControls = JSON.stringify(sheetData?.security_controls || null);
                                    const prevCan = JSON.stringify(sheetData?.can || null);
                                    setSheetData(updated);
                                    setVisibility(updated.visibility || 'department');
                                    setGrants(updated.permissions || []);
                                    if (
                                        JSON.stringify(updated?.security_controls || null) !== prevControls ||
                                        JSON.stringify(updated?.can || null) !== prevCan
                                    ) {
                                        setOnlyOfficeReloadKey((k) => k + 1);
                                    }
                                }
                                setShowPermissions(false);
                            }}
                        />
                    </div>
                </div>
            )}

            {/* Concurrent Edit Conflict Modal */}
            {conflictInfo && (
                <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl dark:border-amber-500/30 dark:bg-slate-900">
                        <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Concurrent Edit Detected
                                </h3>
                                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                                    {conflictInfo.message} Choose whether to reload their latest version or overwrite with your changes.
                                </p>
                            </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => loadSheet(false)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>Reload Latest Version</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => persistWorkbook(null, true)}
                                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                            >
                                Keep Mine &amp; Overwrite
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Floating Date Picker for double-clicked Date-formatted cells */}
            {datePickerState && (
                <div
                    className="fixed inset-0 z-[1350]"
                    onMouseDown={() => setDatePickerState(null)}
                >
                    <div
                        style={{ top: datePickerState.top, left: datePickerState.left }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="fixed w-64 rounded-2xl border border-stone-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                    >
                        <div className="mb-2 flex items-center justify-between">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                                <Calendar className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                <span>Select Date</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDatePickerState(null)}
                                className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>

                        <input
                            type="date"
                            autoFocus
                            value={datePickerState.value || ''}
                            onChange={(e) => {
                                const nextVal = e.target.value;
                                setDatePickerState((prev) => (prev ? { ...prev, value: nextVal } : null));
                                if (nextVal) {
                                    applyPickedDate(nextVal);
                                }
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setDatePickerState(null);
                                } else if (e.key === 'Enter') {
                                    applyPickedDate(datePickerState.value);
                                }
                            }}
                            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />

                        <div className="mt-2.5 flex items-center justify-between gap-1.5">
                            <button
                                type="button"
                                onClick={() => {
                                    const now = new Date();
                                    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                                    applyPickedDate(todayIso);
                                }}
                                className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
                            >
                                Today
                            </button>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => applyPickedDate('')}
                                    className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                    Clear
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyPickedDate(datePickerState.value)}
                                    className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                                >
                                    Apply
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <DriveWatermarkOverlay enabled={Boolean(sheetData?.watermark?.enabled)} text={sheetData?.watermark?.text || ''} />
            <DriveReauthModal
                open={Boolean(reauthState)}
                title={reauthState?.title || 'Protected Sheet'}
                sensitivityLabel={reauthState?.sensitivityLabel}
                onVerified={() => {
                    setReauthState(null);
                    setOnlyOfficeReloadKey((k) => k + 1);
                    loadSheet();
                }}
                onCancel={() => router.visit(backToDriveUrl)}
            />
        </div>
    );
}
