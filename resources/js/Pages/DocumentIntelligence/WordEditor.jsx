import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import Image from '@tiptap/extension-image';

const ResizableImage = Image.extend({
    draggable: true,
    addAttributes() {
        return {
            ...this.parent?.(),
            width: {
                default: null,
                parseHTML: (element) => element.style?.width || element.getAttribute('width') || null,
                renderHTML: (attributes) => {
                    if (!attributes.width) return {};
                    return { style: `width: ${attributes.width};` };
                },
            },
        };
    },
});
import {
    AlignCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    Bold,
    CheckCircle2,
    Columns3,
    Download,
    FileText,
    Heading1,
    Heading2,
    Heading3,
    HelpCircle,
    History,
    ImagePlus,
    Info,
    Italic,
    Link2,
    List,
    ListOrdered,
    Loader2,
    Lock,
    Minus,
    Plus,
    Printer,
    Quote,
    Redo2,
    RefreshCw,
    Rows3,
    Save,
    Scissors,
    Shield,
    Strikethrough,
    Table as TableIcon,
    Trash2,
    Underline as UnderlineIcon,
    Undo2,
    X,
} from 'lucide-react';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import WordInfoDrawer from '../../components/documentIntelligence/WordInfoDrawer';
import DocumentUnlockScreen from '../../components/documentIntelligence/DocumentUnlockScreen';
import OnlyOfficeEditor from '../../components/documentIntelligence/OnlyOfficeEditor';
import DocumentQuestionStudio from '../../components/Document/DocumentQuestionStudio';
import {
    decryptStringWithDek,
    E2EE_MODE,
    encryptStringWithDek,
} from '../../utils/documentCrypto';

function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function ToolbarBtn({ active = false, disabled = false, onClick, title, children }) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            title={title}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-xs transition-colors disabled:opacity-35 ${
                active
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/25 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
        >
            {children}
        </button>
    );
}

export default function WordEditor({
    docUuid,
    canEdit: rawCanEdit = false,
    canManage = false,
    onlyOfficeEnabled = false,
    questionPermissions = {},
    folders: initialFolders = [],
    departments = [],
    users = [],
    roles = [],
}) {
    const canEdit = Boolean(rawCanEdit && canManage);
    const canViewQuestions = Boolean(questionPermissions?.view || canManage);
    const canCreateQuestions = Boolean(questionPermissions?.create);
    const canUpdateQuestions = Boolean(questionPermissions?.update);
    const canDeleteQuestions = Boolean(questionPermissions?.delete);
    const [doc, setDoc] = useState(null);
    const [folders, setFolders] = useState(initialFolders);
    const [loading, setLoading] = useState(true);
    const [title, setTitle] = useState('');
    const [wordCount, setWordCount] = useState(0);
    const [activities, setActivities] = useState([]);

    const [saveState, setSaveState] = useState('saved'); // 'saved' | 'saving' | 'dirty' | 'error'
    const [lastSavedAt, setLastSavedAt] = useState(null);

    const [showInfoDrawer, setShowInfoDrawer] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [showShare, setShowShare] = useState(false);
    const [visibility, setVisibility] = useState('department');
    const [grants, setGrants] = useState([]);
    const [savingShare, setSavingShare] = useState(false);
    const [unlockedDek, setUnlockedDek] = useState(null);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [questions, setQuestions] = useState([]);
    const [questionStudioOpen, setQuestionStudioOpen] = useState(false);
    const [forceFallbackEditor, setForceFallbackEditor] = useState(false);

    const saveTimerRef = useRef(null);
    const titleRef = useRef('');
    const htmlRef = useRef('');
    const dekRef = useRef(null);
    const docModeRef = useRef('none');
    const isHydratingRef = useRef(true);
    const useOnlyOfficeRef = useRef(false);
    const imageInputRef = useRef(null);
    const replaceImageInputRef = useRef(null);
    const editorInstanceRef = useRef(null);

    const uploadAndInsertImage = useCallback(async (file, replaceSelected = false) => {
        if (!file || !canEdit) return;
        setUploadingImage(true);
        try {
            const fd = new FormData();
            fd.append('image', file);
            const res = await axios.post('/api/v1/di/word-docs/upload-image', fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            const url = res.data?.url;
            if (url && editorInstanceRef.current) {
                if (replaceSelected && editorInstanceRef.current.isActive('image')) {
                    editorInstanceRef.current
                        .chain()
                        .focus()
                        .updateAttributes('image', { src: url, alt: file.name || 'image' })
                        .run();
                    toast.success('Image replaced.');
                } else {
                    editorInstanceRef.current.chain().focus().setImage({ src: url, alt: file.name || 'image' }).run();
                    toast.success('Image inserted.');
                }
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Image upload failed.');
        } finally {
            setUploadingImage(false);
        }
    }, [canEdit]);

    const handleMoveSelectedImage = useCallback((direction) => {
        const ed = editorInstanceRef.current;
        if (!ed || !ed.isActive('image')) return;
        const { state, view } = ed;
        const { selection } = state;
        const pos = selection.from;
        const node = state.doc.nodeAt(pos);
        if (!node || node.type.name !== 'image') return;

        const $pos = state.doc.resolve(pos);
        const index = $pos.index($pos.depth);
        const parent = $pos.parent;

        if (direction === 'up' && index > 0) {
            const prevNode = parent.child(index - 1);
            const targetPos = pos - prevNode.nodeSize;
            const tr = state.tr
                .delete(pos, pos + node.nodeSize)
                .insert(targetPos, node);
            view.dispatch(tr.scrollIntoView());
            ed.commands.setNodeSelection(targetPos);
        } else if (direction === 'down' && index < parent.childCount - 1) {
            const nextNode = parent.child(index + 1);
            const insertPos = pos + nextNode.nodeSize;
            const tr = state.tr
                .delete(pos, pos + node.nodeSize)
                .insert(insertPos, node);
            view.dispatch(tr.scrollIntoView());
            ed.commands.setNodeSelection(insertPos);
        }
    }, []);

    const handleCutSelectedImage = useCallback(async () => {
        const ed = editorInstanceRef.current;
        if (!ed || !ed.isActive('image')) return;
        const attrs = ed.getAttributes('image');
        try {
            if (attrs?.src && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(attrs.src);
            }
        } catch {}
        ed.chain().focus().deleteSelection().run();
        toast.success('Image cut (removed from document).');
    }, []);

    const isE2ee = doc?.encryption_mode === E2EE_MODE;
    const isLocked = isE2ee && !unlockedDek;
    const canDownload = Boolean(doc?.can?.download);
    const useOnlyOffice = Boolean(onlyOfficeEnabled && !forceFallbackEditor && doc && !isE2ee);
    useOnlyOfficeRef.current = useOnlyOffice;

    const updateWordCountFromText = useCallback((text) => {
        const trimmed = (text || '').trim();
        setWordCount(trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0);
    }, []);

    const persistNow = useCallback(
        async (overrideTitle, overrideHtml) => {
            if (!canEdit) return;
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
            setSaveState('saving');
            try {
                const plainHtml = overrideHtml ?? htmlRef.current;
                const plainWords = plainHtml.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
                let contentToSend = plainHtml;

                if (docModeRef.current === E2EE_MODE) {
                    if (!dekRef.current) {
                        setSaveState('error');
                        toast.error('Document is locked. Unlock to save changes.');
                        return;
                    }
                    contentToSend = await encryptStringWithDek({
                        dek: dekRef.current,
                        uuid: docUuid,
                        contentType: 'word_html',
                        plaintext: plainHtml,
                    });
                }

                const payload = useOnlyOfficeRef.current
                    ? {
                        title: (overrideTitle ?? titleRef.current).trim() || 'Untitled Document',
                    }
                    : {
                        title: (overrideTitle ?? titleRef.current).trim() || 'Untitled Document',
                        content_html: contentToSend,
                        word_count: plainWords,
                    };

                const res = await axios.put(`/api/v1/di/word-docs/${docUuid}/autosave`, payload);
                const updated = res.data?.data;
                if (updated) {
                    setDoc(updated);
                    setActivities(updated.activities || []);
                    setWordCount(updated.word_count ?? plainWords);
                }
                setSaveState('saved');
                setLastSavedAt(res.data?.saved_at || new Date().toISOString());
            } catch {
                setSaveState('error');
                toast.error('Auto-save failed.');
            }
        },
        [canEdit, docUuid]
    );

    const scheduleAutoSave = useCallback(() => {
        if (!canEdit || isHydratingRef.current) return;
        setSaveState('dirty');
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            persistNow();
        }, 1200);
    }, [canEdit, persistNow]);

    const editor = useEditor({
        editable: canEdit,
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
            }),
            TextStyle,
            Color,
            TextAlign.configure({
                types: ['heading', 'paragraph'],
            }),
            Table.configure({
                resizable: true,
            }),
            TableRow,
            TableHeader,
            TableCell,
            ResizableImage.configure({
                inline: false,
                allowBase64: true,
                HTMLAttributes: {
                    class: 'max-w-full h-auto rounded-lg my-3 border border-stone-200 dark:border-slate-700 cursor-pointer transition-all',
                },
            }),
            Placeholder.configure({
                placeholder: 'Start writing your company document, SOP, or meeting notes...',
            }),
        ],
        content: '',
        editorProps: {
            attributes: {
                class: 'word-doc-editor focus:outline-none min-h-[820px] prose prose-slate dark:prose-invert max-w-none [&_.ProseMirror-selectednode]:ring-2 [&_.ProseMirror-selectednode]:ring-blue-500 [&_.ProseMirror-selectednode]:ring-offset-2',
            },
            handlePaste: (view, event) => {
                if (!canEdit) return false;
                const items = Array.from(event.clipboardData?.items || []);
                const imageItem = items.find((item) => item.type?.startsWith('image/'));
                if (!imageItem) return false;
                const file = imageItem.getAsFile();
                if (!file) return false;
                event.preventDefault();
                uploadAndInsertImage(file);
                return true;
            },
        },
        onUpdate: ({ editor: ed }) => {
            if (isHydratingRef.current) return;
            htmlRef.current = ed.getHTML();
            updateWordCountFromText(ed.getText());
            scheduleAutoSave();
        },
    });

    useEffect(() => {
        editorInstanceRef.current = editor;
    }, [editor]);

    const loadDoc = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axios.get(`/api/v1/di/word-docs/${docUuid}`);
            const data = res.data?.data;
            if (data) {
                isHydratingRef.current = true;
                setDoc(data);
                docModeRef.current = data.encryption_mode || 'none';
                setTitle(data.title || 'Untitled Document');
                titleRef.current = data.title || 'Untitled Document';
                setWordCount(data.word_count ?? 0);
                setActivities(data.activities || []);
                setQuestions(Array.isArray(data.questions) ? data.questions : []);
                setVisibility(data.visibility || 'department');
                setGrants(data.permissions || []);
                setLastSavedAt(data.updated_at);

                if (data.encryption_mode === E2EE_MODE) {
                    if (dekRef.current) {
                        const decrypted = await decryptStringWithDek({
                            dek: dekRef.current,
                            uuid: data.uuid,
                            contentType: 'word_html',
                            envelope: data.content_html,
                        });
                        htmlRef.current = decrypted;
                        if (editor) {
                            editor.commands.setContent(decrypted, false);
                            editor.setEditable(Boolean(canEdit));
                        }
                    } else {
                        htmlRef.current = '';
                        if (editor) {
                            editor.commands.setContent('', false);
                            editor.setEditable(false);
                        }
                    }
                } else {
                    htmlRef.current = data.content_html || '';
                    if (editor) {
                        editor.commands.setContent(data.content_html || '', false);
                        editor.setEditable(Boolean(canEdit));
                    }
                }
                setTimeout(() => {
                    isHydratingRef.current = false;
                }, 50);
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to load document.');
        } finally {
            setLoading(false);
        }
    }, [docUuid, editor, canEdit]);

    useEffect(() => {
        if (editor) {
            loadDoc();
        }
    }, [editor, loadDoc]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (canEdit) persistNow();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        };
    }, [canEdit, persistNow]);

    const handleUnlocked = async (dek) => {
        if (!doc) return;
        const decrypted = await decryptStringWithDek({
            dek,
            uuid: doc.uuid,
            contentType: 'word_html',
            envelope: doc.content_html,
        });
        isHydratingRef.current = true;
        dekRef.current = dek;
        setUnlockedDek(dek);
        htmlRef.current = decrypted;
        if (editor) {
            editor.commands.setContent(decrypted, false);
            editor.setEditable(Boolean(canEdit));
        }
        updateWordCountFromText(decrypted.replace(/<[^>]+>/g, ' '));
        setTimeout(() => {
            isHydratingRef.current = false;
        }, 50);
    };

    const handleLockNow = () => {
        dekRef.current = null;
        setUnlockedDek(null);
        htmlRef.current = '';
        if (editor) {
            editor.commands.setContent('', false);
            editor.setEditable(false);
        }
        toast.success('Document locked in memory.');
    };

    const handleInsertLink = () => {
        if (!editor) return;
        const prev = editor.getAttributes('link')?.href || '';
        const url = window.prompt('Enter URL (https://...)', prev);
        if (url === null) return;
        if (url.trim() === '') {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
            return;
        }
        editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
    };

    const handleSavePermissions = async (e) => {
        e.preventDefault();
        setSavingShare(true);
        try {
            const res = await axios.put(`/api/v1/di/word-docs/${docUuid}/permissions`, {
                visibility,
                grants: grants.map((g) => ({
                    grantee_type: g.grantee_type,
                    grantee_id: Number(g.grantee_id),
                    can_view: Boolean(g.can_view),
                    can_edit: Boolean(g.can_edit),
                    can_manage: Boolean(g.can_manage),
                })),
            });
            setDoc(res.data?.data);
            setShowShare(false);
            toast.success('Document permissions updated.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update permissions.');
        } finally {
            setSavingShare(false);
        }
    };

    return (
        <div className="fixed inset-0 z-20 flex bg-[#F9FBFD] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px] print:static print:pl-0 print:bg-white">
            <Head title={`${title || 'Word Document'} — STT Drive`} />
            <Toaster position="top-right" />
            <div className="print:hidden">
                <AppAsideBar />
            </div>

            <div className="flex flex-1 min-w-0 flex-col h-full">
                {/* Google Docs–style Top Bar */}
                <header className="shrink-0 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Link
                            href="/document-intelligence"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                            title="Back to STT Drive"
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </Link>
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                            <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                            <input
                                type="text"
                                value={title}
                                disabled={!canEdit}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                    titleRef.current = e.target.value;
                                    scheduleAutoSave();
                                }}
                                onBlur={() => {
                                    if (canEdit && saveState === 'dirty') persistNow();
                                }}
                                className="bg-transparent text-sm font-semibold text-slate-900 dark:text-white border-0 p-0 focus:ring-0 w-48 sm:w-72 truncate"
                            />
                            <div className="flex items-center gap-2 text-[11px] text-slate-400">
                                {saveState === 'saving' && (
                                    <span className="inline-flex items-center gap-1 text-blue-600">
                                        <Loader2 className="h-3 w-3 animate-spin" /> Saving...
                                    </span>
                                )}
                                {saveState === 'saved' && (
                                    <span className="inline-flex items-center gap-1 text-emerald-600">
                                        <CheckCircle2 className="h-3 w-3" /> Saved {lastSavedAt ? `· ${formatDateTime(lastSavedAt)}` : ''}
                                    </span>
                                )}
                                {saveState === 'dirty' && <span className="text-amber-600">Unsaved changes...</span>}
                                {saveState === 'error' && <span className="text-rose-600">Save error</span>}
                                <span>· {wordCount} words</span>
                                {doc?.is_encrypted && (
                                    <span
                                        className="inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                                        title="Server-side AES-256-GCM encryption at rest"
                                    >
                                        <Shield className="h-2.5 w-2.5" /> Encrypted
                                    </span>
                                )}
                                {!canEdit && <span className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">View Only</span>}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {isE2ee && unlockedDek && (
                            <button
                                type="button"
                                onClick={handleLockNow}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                                title="Clear decryption key from memory and lock document"
                            >
                                <Lock className="h-3.5 w-3.5" />
                                <span>Lock</span>
                            </button>
                        )}
                        {canViewQuestions && !isLocked && (
                            <button
                                type="button"
                                onClick={() => setQuestionStudioOpen(true)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                                    questions.length > 0
                                        ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25'
                                        : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                                }`}
                                title="Review or create test questions side-by-side with this document"
                            >
                                <HelpCircle className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span className="hidden sm:inline">Test Questions</span>
                                <span className="rounded-full bg-indigo-600 text-white px-1.5 py-0.5 text-[10px] font-bold leading-none">
                                    {questions.length}
                                </span>
                            </button>
                        )}
                        {canDownload && !isE2ee && (
                            <a
                                href={`/api/v1/di/word-docs/${docUuid}/export-docx`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                                title="Download as Microsoft Word (.docx)"
                            >
                                <Download className="h-3.5 w-3.5 text-blue-600" />
                                <span>Export .docx</span>
                            </a>
                        )}
                        {canDownload && !isLocked && (
                            <button
                                type="button"
                                onClick={() => window.print()}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-2.5 py-1.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                <Printer className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Print / PDF</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setShowInfoDrawer((v) => !v);
                                setShowHistory(false);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                                showInfoDrawer
                                    ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                    : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                            }`}
                            title="Document Info, Sharing & Encryption"
                        >
                            <Info className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Info</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setShowHistory((v) => !v);
                                setShowInfoDrawer(false);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                                showHistory
                                    ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                    : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <History className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">History</span>
                        </button>
                        {canManage && (
                            <button
                                type="button"
                                onClick={() => setShowShare(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
                            >
                                <Shield className="h-3.5 w-3.5" />
                                <span>Share</span>
                            </button>
                        )}
                        {canEdit && !useOnlyOffice && (
                            <button
                                type="button"
                                onClick={() => persistNow()}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
                            >
                                <Save className="h-3.5 w-3.5" />
                                <span>Save</span>
                            </button>
                        )}
                    </div>
                </header>

                {/* Google Docs–style Formatting Toolbar (TipTap fallback / E2EE mode) */}
                {canEdit && editor && !isLocked && !useOnlyOffice && (
                    <div className="shrink-0 border-b border-stone-200/90 dark:border-slate-800 bg-[#EDF2FA] dark:bg-slate-900/90 px-3 py-1.5 flex flex-wrap items-center gap-1 print:hidden">
                        <div className="flex items-center gap-0.5 rounded-full bg-white dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 px-2 py-0.5 shadow-2xs flex-wrap">
                            <ToolbarBtn
                                title="Undo"
                                disabled={!editor.can().undo()}
                                onClick={() => editor.chain().focus().undo().run()}
                            >
                                <Undo2 className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Redo"
                                disabled={!editor.can().redo()}
                                onClick={() => editor.chain().focus().redo().run()}
                            >
                                <Redo2 className="h-3.5 w-3.5" />
                            </ToolbarBtn>

                            <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />

                            <ToolbarBtn
                                title="Heading 1"
                                active={editor.isActive('heading', { level: 1 })}
                                onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
                            >
                                <Heading1 className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Heading 2"
                                active={editor.isActive('heading', { level: 2 })}
                                onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                            >
                                <Heading2 className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Heading 3"
                                active={editor.isActive('heading', { level: 3 })}
                                onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                            >
                                <Heading3 className="h-3.5 w-3.5" />
                            </ToolbarBtn>

                            <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />

                            <ToolbarBtn
                                title="Bold (Ctrl+B)"
                                active={editor.isActive('bold')}
                                onClick={() => editor.chain().focus().toggleBold().run()}
                            >
                                <Bold className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Italic (Ctrl+I)"
                                active={editor.isActive('italic')}
                                onClick={() => editor.chain().focus().toggleItalic().run()}
                            >
                                <Italic className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Underline (Ctrl+U)"
                                active={editor.isActive('underline')}
                                onClick={() => editor.chain().focus().toggleUnderline().run()}
                            >
                                <UnderlineIcon className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Strikethrough"
                                active={editor.isActive('strike')}
                                onClick={() => editor.chain().focus().toggleStrike().run()}
                            >
                                <Strikethrough className="h-3.5 w-3.5" />
                            </ToolbarBtn>

                            <label
                                className="inline-flex h-7 items-center px-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="Text Color"
                            >
                                <input
                                    type="color"
                                    value={editor.getAttributes('textStyle')?.color || '#0f172a'}
                                    onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
                                    className="h-4 w-4 border-0 bg-transparent p-0 cursor-pointer"
                                />
                            </label>

                            <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />

                            <ToolbarBtn
                                title="Align Left"
                                active={editor.isActive({ textAlign: 'left' })}
                                onClick={() => editor.chain().focus().setTextAlign('left').run()}
                            >
                                <AlignLeft className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Align Center"
                                active={editor.isActive({ textAlign: 'center' })}
                                onClick={() => editor.chain().focus().setTextAlign('center').run()}
                            >
                                <AlignCenter className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Align Right"
                                active={editor.isActive({ textAlign: 'right' })}
                                onClick={() => editor.chain().focus().setTextAlign('right').run()}
                            >
                                <AlignRight className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Justify"
                                active={editor.isActive({ textAlign: 'justify' })}
                                onClick={() => editor.chain().focus().setTextAlign('justify').run()}
                            >
                                <AlignJustify className="h-3.5 w-3.5" />
                            </ToolbarBtn>

                            <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />

                            <ToolbarBtn
                                title="Bullet List"
                                active={editor.isActive('bulletList')}
                                onClick={() => editor.chain().focus().toggleBulletList().run()}
                            >
                                <List className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Numbered List"
                                active={editor.isActive('orderedList')}
                                onClick={() => editor.chain().focus().toggleOrderedList().run()}
                            >
                                <ListOrdered className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Quote"
                                active={editor.isActive('blockquote')}
                                onClick={() => editor.chain().focus().toggleBlockquote().run()}
                            >
                                <Quote className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Horizontal Divider"
                                onClick={() => editor.chain().focus().setHorizontalRule().run()}
                            >
                                <Minus className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Insert Link"
                                active={editor.isActive('link')}
                                onClick={handleInsertLink}
                            >
                                <Link2 className="h-3.5 w-3.5" />
                            </ToolbarBtn>
                            <ToolbarBtn
                                title="Insert Image"
                                disabled={uploadingImage}
                                onClick={() => imageInputRef.current?.click()}
                            >
                                {uploadingImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                            </ToolbarBtn>
                            <input
                                ref={imageInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (file) uploadAndInsertImage(file);
                                }}
                            />
                            <input
                                ref={replaceImageInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (file) uploadAndInsertImage(file, true);
                                }}
                            />
                            <ToolbarBtn
                                title="Insert 3x3 Table"
                                onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
                            >
                                <TableIcon className="h-3.5 w-3.5" />
                            </ToolbarBtn>

                            {editor.isActive('image') && (
                                <>
                                    <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />
                                    <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400 px-1">
                                        Image:
                                    </span>
                                    {['25%', '50%', '75%', '100%'].map((w) => (
                                        <button
                                            key={w}
                                            type="button"
                                            title={`Set image width to ${w}`}
                                            onClick={() => editor.chain().focus().updateAttributes('image', { width: w }).run()}
                                            className={`h-6 px-1.5 rounded text-[10px] font-medium transition-colors ${
                                                editor.getAttributes('image')?.width === w
                                                    ? 'bg-blue-600 text-white'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            {w}
                                        </button>
                                    ))}
                                    <ToolbarBtn
                                        title="Replace Selected Image"
                                        disabled={uploadingImage}
                                        onClick={() => replaceImageInputRef.current?.click()}
                                    >
                                        <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Move Image Up"
                                        onClick={() => handleMoveSelectedImage('up')}
                                    >
                                        <ArrowUp className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Move Image Down"
                                        onClick={() => handleMoveSelectedImage('down')}
                                    >
                                        <ArrowDown className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Cut Image"
                                        onClick={handleCutSelectedImage}
                                    >
                                        <Scissors className="h-3.5 w-3.5 text-amber-600" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Delete Image"
                                        onClick={() => editor.chain().focus().deleteSelection().run()}
                                    >
                                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                    </ToolbarBtn>
                                </>
                            )}

                            {editor.isActive('table') && (
                                <>
                                    <span className="mx-1 h-4 w-px bg-stone-200 dark:bg-slate-700" />
                                    <ToolbarBtn
                                        title="Add Row Below"
                                        onClick={() => editor.chain().focus().addRowAfter().run()}
                                    >
                                        <Rows3 className="h-3.5 w-3.5 text-emerald-600" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Add Column Right"
                                        onClick={() => editor.chain().focus().addColumnAfter().run()}
                                    >
                                        <Columns3 className="h-3.5 w-3.5 text-emerald-600" />
                                    </ToolbarBtn>
                                    <ToolbarBtn
                                        title="Delete Table"
                                        onClick={() => editor.chain().focus().deleteTable().run()}
                                    >
                                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                    </ToolbarBtn>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* Document Page Canvas + Optional History Drawer */}
                <div className="flex flex-1 min-h-0 overflow-hidden">
                    {useOnlyOffice ? (
                        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                            <OnlyOfficeEditor
                                type="word"
                                uuid={doc.uuid}
                                onStateChange={(st) => {
                                    if (st === 'saved' || st === 'dirty' || st === 'error') {
                                        setSaveState(st);
                                        if (st === 'saved') {
                                            setLastSavedAt(new Date().toISOString());
                                        }
                                    }
                                }}
                                onFallback={() => setForceFallbackEditor(true)}
                            />
                        </main>
                    ) : (
                        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 print:p-0 print:overflow-visible flex flex-col">
                            {loading ? (
                                <div className="flex h-full items-center justify-center text-xs text-slate-400">
                                    <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading Word document...
                                </div>
                            ) : isLocked ? (
                                <DocumentUnlockScreen
                                    targetType="word"
                                    docUuid={doc.uuid}
                                    docTitle={doc.title}
                                    encryptionMetadata={doc.encryption_metadata}
                                    onUnlocked={handleUnlocked}
                                />
                            ) : (
                                <div className="mx-auto w-full max-w-[816px] shrink-0 h-auto min-h-[1056px] mb-10 rounded-sm border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-8 py-10 sm:px-16 sm:py-14 shadow-sm print:border-0 print:shadow-none print:px-0 print:py-0">
                                    <EditorContent editor={editor} />
                                </div>
                            )}
                        </main>
                    )}

                    {showInfoDrawer && doc && (
                        <div className="print:hidden flex">
                            <WordInfoDrawer
                                wordDoc={doc}
                                folders={folders}
                                departments={departments}
                                users={users}
                                roles={roles}
                                showOpenButton={false}
                                unlockedDek={unlockedDek}
                                currentPlainHtml={isLocked ? null : htmlRef.current}
                                onDekChanged={(nextDek) => {
                                    dekRef.current = nextDek;
                                    setUnlockedDek(nextDek);
                                }}
                                onClose={() => setShowInfoDrawer(false)}
                                onWordUpdated={(updated) => {
                                    setDoc(updated);
                                    docModeRef.current = updated?.encryption_mode || 'none';
                                    if (updated?.activities) setActivities(updated.activities);
                                }}
                                onWordDeleted={() => {
                                    window.location.href = '/document-intelligence';
                                }}
                                onFolderCreated={(newFolder) => {
                                    setFolders((prev) => [...prev, newFolder]);
                                }}
                            />
                        </div>
                    )}

                    {showHistory && (
                        <aside className="w-72 shrink-0 border-l border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col print:hidden">
                            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 dark:border-slate-800">
                                <span className="text-xs font-semibold">Activity & Change History</span>
                                <button type="button" onClick={() => setShowHistory(false)} className="text-slate-400 hover:text-slate-600">
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                                {activities.length === 0 ? (
                                    <p className="text-slate-400 text-center py-8">No activity recorded yet.</p>
                                ) : (
                                    activities.map((a) => (
                                        <div key={a.id} className="rounded-lg border border-stone-100 dark:border-slate-800 p-2.5">
                                            <div className="font-medium text-slate-800 dark:text-slate-100">{a.user_name}</div>
                                            <div className="text-slate-600 dark:text-slate-300 mt-0.5">{a.summary}</div>
                                            <div className="text-[10px] text-slate-400 mt-1">{formatDateTime(a.created_at)}</div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </aside>
                    )}
                </div>
            </div>

            {/* Share / Permissions Modal */}
            {showShare && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/40 p-4 print:hidden">
                    <form
                        onSubmit={handleSavePermissions}
                        className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold">Share "{title}"</h3>
                            <button type="button" onClick={() => setShowShare(false)} className="text-slate-400">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <label className="block">
                            <span className="font-medium">General Access</span>
                            <select
                                value={visibility}
                                onChange={(e) => setVisibility(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                            >
                                <option value="department">Department (Members can view & edit)</option>
                                <option value="company">Company-wide (All employees can view)</option>
                                <option value="restricted">Restricted (Only explicitly granted users/departments)</option>
                            </select>
                        </label>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="font-medium">Specific Grants</span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setGrants((prev) => [
                                            ...prev,
                                            { grantee_type: 'department', grantee_id: departments[0]?.id || 1, can_view: true, can_edit: true, can_manage: false },
                                        ])
                                    }
                                    className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-stone-50 dark:hover:bg-slate-800"
                                >
                                    <Plus className="h-3 w-3" /> Add Grant
                                </button>
                            </div>
                            {grants.map((g, idx) => (
                                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-stone-200 dark:border-slate-800 p-2">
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
                                        className="col-span-3 rounded border px-1.5 py-1 bg-white dark:bg-slate-950"
                                    >
                                        <option value="department">Dept</option>
                                        <option value="user">User</option>
                                        <option value="role">Role</option>
                                    </select>
                                    <select
                                        value={g.grantee_id}
                                        onChange={(e) =>
                                            setGrants((prev) => prev.map((item, i) => (i === idx ? { ...item, grantee_id: Number(e.target.value) } : item)))
                                        }
                                        className="col-span-4 rounded border px-1.5 py-1 bg-white dark:bg-slate-950"
                                    >
                                        {g.grantee_type === 'department' && departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                                        {g.grantee_type === 'user' && users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                                        {g.grantee_type === 'role' && roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                                    </select>
                                    <label className="col-span-2 flex items-center gap-1">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(g.can_view)}
                                            onChange={(e) =>
                                                setGrants((prev) => prev.map((item, i) => (i === idx ? { ...item, can_view: e.target.checked } : item)))
                                            }
                                        />
                                        View
                                    </label>
                                    <label className="col-span-2 flex items-center gap-1">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(g.can_edit)}
                                            onChange={(e) =>
                                                setGrants((prev) => prev.map((item, i) => (i === idx ? { ...item, can_edit: e.target.checked } : item)))
                                            }
                                        />
                                        Edit
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setGrants((prev) => prev.filter((_, i) => i !== idx))}
                                        className="col-span-1 text-rose-500 flex justify-center"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowShare(false)} className="rounded-lg border px-3 py-1.5">
                                Cancel
                            </button>
                            <button type="submit" disabled={savingShare} className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white">
                                {savingShare ? 'Saving...' : 'Save Access'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {canViewQuestions && doc && !isLocked && (
                <DocumentQuestionStudio
                    open={questionStudioOpen}
                    onClose={() => setQuestionStudioOpen(false)}
                    document={{
                        id: doc.id,
                        title: title || doc.title,
                        body: htmlRef.current || doc.content_html || '',
                        department: doc.department,
                        type: { name: 'Live Word SOP' },
                        questions,
                    }}
                    syncUrl={`/api/v1/di/word-docs/${doc.uuid}/questions/sync`}
                    canCreate={canCreateQuestions}
                    canUpdate={canUpdateQuestions}
                    canDelete={canDeleteQuestions}
                    onQuestionsUpdated={(updatedQuestions) => {
                        setQuestions(updatedQuestions || []);
                    }}
                />
            )}
        </div>
    );
}
