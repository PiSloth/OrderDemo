import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Download,
    Edit3,
    Loader2,
    Menu,
    Merge,
    Mic,
    PanelLeft,
    Pause,
    Play,
    RefreshCw,
    Repeat,
    RotateCcw,
    Save,
    Scissors,
    Search,
    SkipBack,
    SkipForward,
    Sparkles,
    X,
} from 'lucide-react';
import AppAsideBar from '../../navigation/AppAsideBar';
import MeetingConversationSidebar from './MeetingConversationSidebar';
import MeetingRecorderComposer from './MeetingRecorderComposer';
import useMeetingRecorder from '../../../Hooks/useMeetingRecorder';
import useSegmentAudioPlayer from '../../../Hooks/useSegmentAudioPlayer';
import { deleteSession, listRecoverableSessions } from '../../../utils/meetingRecorderDb';

function formatTimestampShort(ms) {
    const totalSeconds = Math.floor(Math.max(0, Number(ms || 0)) / 1000);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    if (h > 0) {
        return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
    }
    return [m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatDuration(seconds) {
    const total = Math.max(0, Number(seconds || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function highlightText(text, query) {
    const q = (query || '').trim();
    if (!q) return text;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = String(text || '').split(regex);
    return parts.map((part, idx) =>
        part.toLowerCase() === q.toLowerCase() ? (
            <mark key={idx} className="rounded bg-amber-200/80 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-white">
                {part}
            </mark>
        ) : (
            part
        )
    );
}

function normalizeSegments(raw) {
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.data)) return raw.data;
    return [];
}

function ReviewBadge({ status }) {
    if (status === 'reviewed') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Reviewed
            </span>
        );
    }
    if (status === 'needs_review') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Needs review
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Not reviewed
        </span>
    );
}

export default function MeetingWorkspace({
    initialRecordings = null,
    initialRecording = null,
    recorderConfig = {},
    transcriptionEnabled = true,
    transcriptionModel = 'gemini-3.5-flash-lite',
    recoverUuid = null,
}) {
    // Sidebar recordings list state
    const [recordings, setRecordings] = useState(() => initialRecordings?.data || []);
    const [listPage, setListPage] = useState(() => initialRecordings?.meta?.current_page || 1);
    const [hasMore, setHasMore] = useState(() =>
        (initialRecordings?.meta?.current_page || 1) < (initialRecordings?.meta?.last_page || 1)
    );
    const [listSearch, setListSearch] = useState('');
    const [loadingList, setLoadingList] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    const [recoverableSessions, setRecoverableSessions] = useState([]);

    // Active meeting conversation state
    const [activeRecording, setActiveRecording] = useState(initialRecording);
    const [segments, setSegments] = useState(() => normalizeSegments(initialRecording?.transcripts));
    const [loadingRecording, setLoadingRecording] = useState(false);
    const [draftTitle, setDraftTitle] = useState('');
    const [editingHeaderTitle, setEditingHeaderTitle] = useState(false);
    const [headerTitleInput, setHeaderTitleInput] = useState(initialRecording?.title || '');

    // Review & transcript controls
    const [searchQuery, setSearchQuery] = useState('');
    const [viewLayer, setViewLayer] = useState('corrected'); // 'corrected' | 'original' | 'compare'
    const [reviewFilter, setReviewFilter] = useState('all'); // 'all' | 'needs_review' | 'not_reviewed' | 'reviewed'
    const [editingId, setEditingId] = useState(null);
    const [editingText, setEditingText] = useState('');
    const [editingOriginalText, setEditingOriginalText] = useState('');
    const [savingId, setSavingId] = useState(null);
    const editingIdRef = useRef(null);
    const skipBlurSaveRef = useRef(false);
    const inlineTextareaRef = useRef(null);

    const [splittingId, setSplittingId] = useState(null);
    const [splitTimeMs, setSplitTimeMs] = useState(0);
    const [splitFirstText, setSplitFirstText] = useState('');
    const [splitSecondText, setSplitSecondText] = useState('');
    const [splittingBusy, setSplittingBusy] = useState(false);

    const [mergingId, setMergingId] = useState(null);
    const [selectedIds, setSelectedIds] = useState([]);
    const [lastSelectedId, setLastSelectedId] = useState(null);
    const [mergingSelected, setMergingSelected] = useState(false);
    const [aiCorrecting, setAiCorrecting] = useState(false);
    const [aiCorrectingId, setAiCorrectingId] = useState(null);
    const [retrying, setRetrying] = useState(false);
    const [copied, setCopied] = useState(false);
    const [exportLayer, setExportLayer] = useState('corrected');

    const scrollContainerRef = useRef(null);
    const segmentCardRefs = useRef(new Map());
    const playerResetRef = useRef(() => {});
    const recoveredRef = useRef(false);

    const upsertSidebarRecording = useCallback((rec) => {
        if (!rec?.uuid) return;
        setRecordings((prev) => {
            const exists = prev.some((item) => item.uuid === rec.uuid);
            if (!exists) return [rec, ...prev];
            return prev.map((item) => (item.uuid === rec.uuid ? { ...item, ...rec } : item));
        });
    }, []);

    const loadRecoverable = useCallback(async () => {
        const list = await listRecoverableSessions();
        setRecoverableSessions(list);
    }, []);

    useEffect(() => {
        loadRecoverable();
    }, [loadRecoverable]);

    const replaceUrlForUuid = useCallback((uuid) => {
        if (typeof window === 'undefined') return;
        const target = uuid ? `/ai/meetings/${uuid}` : '/ai/meetings';
        if (window.location.pathname !== target) {
            window.history.replaceState({}, '', target);
        }
    }, []);

    const fetchRecordings = useCallback(async (page = 1, append = false, search = '') => {
        if (append) setLoadingMore(true);
        else setLoadingList(true);
        try {
            const res = await axios.get('/api/v1/ai/meetings', {
                params: { page, per_page: 30, search: search.trim() || undefined },
            });
            const items = res.data?.data || [];
            const meta = res.data?.meta || {};
            setRecordings((prev) => (append ? [...prev, ...items] : items));
            setListPage(meta.current_page ?? page);
            setHasMore((meta.current_page ?? page) < (meta.last_page ?? 1));
        } catch {
            toast.error('Failed to load meeting recordings.');
        } finally {
            setLoadingList(false);
            setLoadingMore(false);
        }
    }, []);

    // Debounced sidebar search
    const searchInitRef = useRef(true);
    useEffect(() => {
        if (searchInitRef.current) {
            searchInitRef.current = false;
            return undefined;
        }
        const timer = window.setTimeout(() => {
            fetchRecordings(1, false, listSearch);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [listSearch, fetchRecordings]);

    const selectRecording = useCallback(
        async (uuid) => {
            if (!uuid) return;
            setLoadingRecording(true);
            setEditingId(null);
            editingIdRef.current = null;
            skipBlurSaveRef.current = false;
            setEditingOriginalText('');
            setEditingText('');
            setSplittingId(null);
            setEditingHeaderTitle(false);
            setSelectedIds([]);
            setLastSelectedId(null);
            playerResetRef.current();
            try {
                const res = await axios.get(`/api/v1/ai/meetings/${uuid}`);
                const data = res.data?.data;
                if (data) {
                    setActiveRecording(data);
                    setSegments(normalizeSegments(data.transcripts));
                    setHeaderTitleInput(data.title || '');
                    upsertSidebarRecording(data);
                    replaceUrlForUuid(data.uuid);
                }
            } catch {
                toast.error('Unable to load meeting transcript.');
            } finally {
                setLoadingRecording(false);
            }
        },
        [replaceUrlForUuid, upsertSidebarRecording]
    );

    const handleNewMeeting = useCallback(() => {
        setActiveRecording(null);
        setSegments([]);
        setDraftTitle('');
        setHeaderTitleInput('');
        setEditingHeaderTitle(false);
        setEditingId(null);
        editingIdRef.current = null;
        skipBlurSaveRef.current = false;
        setEditingOriginalText('');
        setEditingText('');
        setSplittingId(null);
        setSelectedIds([]);
        setLastSelectedId(null);
        playerResetRef.current();
        setSearchQuery('');
        setReviewFilter('all');
        replaceUrlForUuid(null);
    }, [replaceUrlForUuid]);

    const recorder = useMeetingRecorder({
        recorderConfig,
        onFinalized: (finalizedRec) => {
            if (!finalizedRec?.uuid) return;
            setActiveRecording(finalizedRec);
            setHeaderTitleInput(finalizedRec.title || '');
            setDraftTitle('');
            upsertSidebarRecording(finalizedRec);
            replaceUrlForUuid(finalizedRec.uuid);
            loadRecoverable();
            toast.success('Recording saved & queued for transcription.');
            // Fetch full record with existing segments preserved (important when continuing a conversation)
            axios.get(`/api/v1/ai/meetings/${finalizedRec.uuid}`)
                .then((res) => {
                    const data = res.data?.data;
                    if (data) {
                        setActiveRecording(data);
                        setSegments(normalizeSegments(data.transcripts));
                        upsertSidebarRecording(data);
                    }
                })
                .catch(() => {});
        },
    });

    const isRecordingActive = ['creating', 'recording', 'paused', 'stopping', 'finalizing'].includes(
        recorder.recordingStatus
    );

    useEffect(() => {
        if (recoverUuid && !recoveredRef.current) {
            recoveredRef.current = true;
            recorder.recoverSession(recoverUuid);
        }
    }, [recoverUuid, recorder]);

    const player = useSegmentAudioPlayer({
        audioPlaybackSegments: activeRecording?.audio_playback_segments || [],
        segments,
    });

    useEffect(() => {
        playerResetRef.current = player.reset;
    }, [player.reset]);

    // Auto-scroll active playing segment card into view when auto-advancing
    useEffect(() => {
        const activeId = player.activeSegmentId;
        if (!activeId) return;
        const el = segmentCardRefs.current.get(activeId);
        const container = scrollContainerRef.current;
        if (!el || !container) return;

        const elRect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const topPad = 96; // account for sticky audio bar
        const bottomPad = 24;
        if (elRect.top < containerRect.top + topPad || elRect.bottom > containerRect.bottom - bottomPad) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }, [player.activeSegmentId, player.isPlaying]);

    // Prune stale selected segment IDs whenever segments list changes
    useEffect(() => {
        const validSet = new Set(segments.map((s) => s.id));
        setSelectedIds((prev) => {
            const next = prev.filter((id) => validSet.has(id));
            return next.length === prev.length ? prev : next;
        });
    }, [segments]);

    // Escape clears active multi-selection when not editing or splitting
    useEffect(() => {
        if (selectedIds.length === 0) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && editingId === null && splittingId === null) {
                setSelectedIds([]);
                setLastSelectedId(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedIds.length, editingId, splittingId]);

    // Auto-poll every 4s while active recording is queued or processing
    const shouldPoll =
        activeRecording?.status === 'finalized' &&
        ['queued', 'processing'].includes(activeRecording?.transcription_status);

    useEffect(() => {
        if (!shouldPoll || !activeRecording?.uuid) return undefined;

        const interval = window.setInterval(async () => {
            try {
                const res = await axios.get(`/api/v1/ai/meetings/${activeRecording.uuid}`);
                const data = res.data?.data;
                if (data) {
                    setActiveRecording(data);
                    if (data.transcripts !== undefined) {
                        setSegments(normalizeSegments(data.transcripts));
                    }
                    upsertSidebarRecording(data);
                }
            } catch {
                // Silent poll retry
            }
        }, 4000);

        return () => window.clearInterval(interval);
    }, [shouldPoll, activeRecording?.uuid, upsertSidebarRecording]);

    const handleDeleteRecording = async (rec) => {
        if (!window.confirm(`Delete "${rec.title || 'Untitled Meeting'}" and its private audio file permanently?`)) {
            return;
        }
        try {
            await axios.delete(`/api/v1/ai/meetings/${rec.uuid}`);
            setRecordings((prev) => prev.filter((item) => item.uuid !== rec.uuid));
            await deleteSession(rec.uuid);
            loadRecoverable();
            if (activeRecording?.uuid === rec.uuid) {
                handleNewMeeting();
            }
            toast.success('Recording deleted.');
        } catch {
            toast.error('Unable to delete recording.');
        }
    };

    const handleDiscardLocal = async (uuid) => {
        if (!window.confirm('Discard locally buffered audio for this interrupted session?')) return;
        await deleteSession(uuid);
        loadRecoverable();
        toast.success('Local recovery buffer cleared.');
    };

    const handleSaveHeaderTitle = async () => {
        const nextTitle = headerTitleInput.trim();
        if (!activeRecording?.uuid || !nextTitle) {
            setEditingHeaderTitle(false);
            setHeaderTitleInput(activeRecording?.title || '');
            return;
        }
        try {
            const res = await axios.patch(`/api/v1/ai/meetings/${activeRecording.uuid}`, { title: nextTitle });
            const updated = res.data?.data;
            if (updated) {
                setActiveRecording((prev) => ({ ...prev, ...updated }));
                upsertSidebarRecording(updated);
            }
            setEditingHeaderTitle(false);
            toast.success('Meeting title updated.');
        } catch {
            toast.error('Unable to rename meeting.');
        }
    };

    const reviewCounts = useMemo(() => {
        const counts = { all: segments.length, needs_review: 0, not_reviewed: 0, reviewed: 0 };
        for (const seg of segments) {
            const st = seg.review_status || 'not_reviewed';
            if (st === 'reviewed') counts.reviewed += 1;
            else if (st === 'needs_review') counts.needs_review += 1;
            else counts.not_reviewed += 1;
        }
        return counts;
    }, [segments]);

    const filteredSegments = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return segments.filter((seg) => {
            if (reviewFilter !== 'all' && (seg.review_status || 'not_reviewed') !== reviewFilter) {
                return false;
            }
            if (!q) return true;
            return (
                String(seg.corrected_text ?? seg.text ?? '').toLowerCase().includes(q) ||
                String(seg.original_text ?? '').toLowerCase().includes(q) ||
                String(seg.speaker_label ?? '').toLowerCase().includes(q)
            );
        });
    }, [segments, searchQuery, reviewFilter]);

    const toggleSelectSegment = useCallback(
        (seg, event) => {
            if (!seg) return;
            if (event?.shiftKey && lastSelectedId !== null) {
                let list = filteredSegments;
                let idxA = list.findIndex((s) => s.id === lastSelectedId);
                let idxB = list.findIndex((s) => s.id === seg.id);
                if (idxA < 0 || idxB < 0) {
                    list = segments;
                    idxA = list.findIndex((s) => s.id === lastSelectedId);
                    idxB = list.findIndex((s) => s.id === seg.id);
                }
                if (idxA >= 0 && idxB >= 0) {
                    const start = Math.min(idxA, idxB);
                    const end = Math.max(idxA, idxB);
                    const rangeIds = list.slice(start, end + 1).map((s) => s.id);
                    setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
                    setLastSelectedId(seg.id);
                    return;
                }
            }
            setSelectedIds((prev) =>
                prev.includes(seg.id) ? prev.filter((id) => id !== seg.id) : [...prev, seg.id]
            );
            setLastSelectedId(seg.id);
        },
        [filteredSegments, lastSelectedId, segments]
    );

    const clearSelection = useCallback(() => {
        setSelectedIds([]);
        setLastSelectedId(null);
    }, []);

    const selectionMeta = useMemo(() => {
        const empty = {
            selectedSegments: [],
            sameAudioSegment: true,
            isContiguous: false,
            canMerge: false,
            canFillRange: false,
            rangeSpanIds: [],
            rangeLabel: '',
            spanLabel: '',
        };
        if (selectedIds.length === 0) return empty;

        const idSet = new Set(selectedIds);
        const selectedSegments = [];
        const indices = [];
        segments.forEach((seg, idx) => {
            if (idSet.has(seg.id)) {
                selectedSegments.push(seg);
                indices.push(idx);
            }
        });
        if (selectedSegments.length === 0) return empty;

        const firstAudioIdx = Number(selectedSegments[0]?.segment_index ?? 0);
        const sameAudioSegment = selectedSegments.every(
            (s) => Number(s?.segment_index ?? 0) === firstAudioIdx
        );
        const minIdx = indices[0];
        const maxIdx = indices[indices.length - 1];
        const isContiguous =
            selectedSegments.length >= 2 && maxIdx - minIdx + 1 === selectedSegments.length;
        const canMerge = selectedSegments.length >= 2 && sameAudioSegment && isContiguous;

        const spanSlice = segments.slice(minIdx, maxIdx + 1);
        const spanAllSameAudio =
            spanSlice.length > 0 &&
            spanSlice.every((s) => Number(s?.segment_index ?? 0) === firstAudioIdx);
        const canFillRange =
            selectedSegments.length >= 2 && sameAudioSegment && !isContiguous && spanAllSameAudio;

        const firstSeq = String(selectedSegments[0]?.sequence ?? '').padStart(2, '0');
        const lastSeq = String(selectedSegments[selectedSegments.length - 1]?.sequence ?? '').padStart(2, '0');
        const spanLabel = selectedSegments.length === 1 ? `SEG ${firstSeq}` : `SEG ${firstSeq}–${lastSeq}`;

        return {
            selectedSegments,
            sameAudioSegment,
            isContiguous,
            canMerge,
            canFillRange,
            rangeSpanIds: canFillRange ? spanSlice.map((s) => s.id) : [],
            rangeLabel: `SEG ${firstSeq}–${lastSeq}`,
            spanLabel,
        };
    }, [segments, selectedIds]);

    const autoResizeInlineTextarea = useCallback((el) => {
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, []);

    useEffect(() => {
        editingIdRef.current = editingId;
        if (editingId === null) return;
        const el = inlineTextareaRef.current;
        if (!el) return;
        el.focus();
        const len = el.value.length;
        try {
            el.setSelectionRange(len, len);
        } catch {
            // ignore
        }
        autoResizeInlineTextarea(el);
    }, [editingId, autoResizeInlineTextarea]);

    const startEdit = (seg) => {
        if (!seg) return;
        if (viewLayer === 'original') {
            setViewLayer('compare');
        }
        const initial = String(seg.corrected_text ?? seg.original_text ?? seg.text ?? '');
        skipBlurSaveRef.current = false;
        setSplittingId(null);
        editingIdRef.current = seg.id;
        setEditingId(seg.id);
        setEditingOriginalText(initial);
        setEditingText(initial);
    };

    const discardEdit = () => {
        skipBlurSaveRef.current = true;
        editingIdRef.current = null;
        setEditingId(null);
        setEditingText('');
        setEditingOriginalText('');
    };

    const saveEdit = async (seg, reviewStatus = null, { auto = false } = {}) => {
        const draft = editingText.trim();
        const initial = editingOriginalText.trim();

        if (!draft) {
            toast.error('Corrected reading text cannot be empty.');
            if (auto) {
                discardEdit();
            }
            return;
        }

        if (!reviewStatus && draft === initial) {
            if (editingIdRef.current === seg.id) {
                editingIdRef.current = null;
                setEditingId(null);
                setEditingText('');
                setEditingOriginalText('');
            }
            return;
        }

        setSavingId(seg.id);
        try {
            const payload = { corrected_text: draft };
            if (reviewStatus) payload.review_status = reviewStatus;
            const res = await axios.patch(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/${seg.id}`,
                payload
            );
            const updated = res.data?.data;
            if (updated) setSegments((prev) => prev.map((it) => (it.id === seg.id ? updated : it)));
            if (editingIdRef.current === seg.id) {
                editingIdRef.current = null;
                setEditingId(null);
                setEditingText('');
                setEditingOriginalText('');
            }
            toast.success(
                reviewStatus === 'reviewed'
                    ? 'Saved & marked as Reviewed.'
                    : auto
                        ? 'Changes auto-saved.'
                        : 'Correction saved.'
            );
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to save transcript correction.');
        } finally {
            setSavingId(null);
        }
    };

    const handleInlineEditorBlur = (e, seg) => {
        if (e.currentTarget.contains(e.relatedTarget)) {
            return;
        }
        if (skipBlurSaveRef.current) {
            skipBlurSaveRef.current = false;
            return;
        }
        if (savingId === seg.id) {
            return;
        }
        saveEdit(seg, null, { auto: true });
    };

    const handleResetToOriginal = async (seg) => {
        if (!window.confirm('Revert reading text back to the immutable Original STT transcript?')) return;
        setSavingId(seg.id);
        try {
            const res = await axios.patch(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/${seg.id}`,
                { reset_to_original: true }
            );
            const updated = res.data?.data;
            if (updated) setSegments((prev) => prev.map((it) => (it.id === seg.id ? updated : it)));
            editingIdRef.current = null;
            setEditingId(null);
            setEditingText('');
            setEditingOriginalText('');
            toast.success('Reverted to original transcript.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to reset segment.');
        } finally {
            setSavingId(null);
        }
    };

    const handleQuickReview = async (seg, nextStatus) => {
        setSavingId(seg.id);
        try {
            const res = await axios.patch(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/${seg.id}`,
                { review_status: nextStatus }
            );
            const updated = res.data?.data;
            if (updated) setSegments((prev) => prev.map((it) => (it.id === seg.id ? updated : it)));
            toast.success(nextStatus === 'reviewed' ? 'Marked as Reviewed.' : 'Status updated.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to update review status.');
        } finally {
            setSavingId(null);
        }
    };

    const handleAiCorrect = async (transcriptIds = null) => {
        if (!activeRecording?.uuid) return;
        if (transcriptIds?.length === 1) setAiCorrectingId(transcriptIds[0]);
        else setAiCorrecting(true);
        try {
            const res = await axios.post(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/ai-correct`,
                transcriptIds ? { transcript_ids: transcriptIds } : {}
            );
            const updatedList = normalizeSegments(res.data?.data);
            if (updatedList.length > 0) {
                const mapById = new Map(updatedList.map((u) => [u.id, u]));
                setSegments((prev) => prev.map((item) => mapById.get(item.id) || item));
                const flagged = updatedList.filter((u) => u.review_status === 'needs_review').length;
                toast.success(
                    flagged > 0
                        ? `AI corrected ${updatedList.length} segment(s) — ${flagged} flagged for your review.`
                        : `AI polished ${updatedList.length} segment(s). Original STT preserved.`
                );
                if (transcriptIds && transcriptIds.length > 1) {
                    clearSelection();
                }
            } else {
                toast('No unreviewed segments to correct.');
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'AI correction failed.');
        } finally {
            setAiCorrecting(false);
            setAiCorrectingId(null);
        }
    };

    const openSplit = (seg) => {
        setEditingId(null);
        const start = Number(seg.start_time_ms || 0);
        const end = Number(seg.end_time_ms || start + 2000);
        if (end - start < 400) {
            toast.error('Segment is too short to split.');
            return;
        }
        const mid = Math.round((start + end) / 2);
        const baseText = String(seg.corrected_text ?? seg.original_text ?? seg.text ?? '');
        const words = baseText.split(/\s+/);
        const midWord = Math.max(1, Math.floor(words.length / 2));
        setSplittingId(seg.id);
        setSplitTimeMs(mid);
        setSplitFirstText(words.slice(0, midWord).join(' '));
        setSplitSecondText(words.slice(midWord).join(' ') || baseText);
    };

    const confirmSplit = async (seg) => {
        if (!splitFirstText.trim() || !splitSecondText.trim()) {
            toast.error('Both split parts must contain text.');
            return;
        }
        setSplittingBusy(true);
        try {
            const res = await axios.post(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/${seg.id}/split`,
                {
                    split_time_ms: Number(splitTimeMs),
                    first_text: splitFirstText.trim(),
                    second_text: splitSecondText.trim(),
                }
            );
            const list = normalizeSegments(res.data?.data);
            if (list.length > 0) setSegments(list);
            setSplittingId(null);
            toast.success('Segment split with adjusted timestamps.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to split segment.');
        } finally {
            setSplittingBusy(false);
        }
    };

    const handleMergeWithNext = async (seg, nextSeg) => {
        if (!nextSeg) return;
        if (!window.confirm(`Merge Segment ${String(seg.sequence).padStart(2, '0')} and Segment ${String(nextSeg.sequence).padStart(2, '0')}?`)) {
            return;
        }
        setMergingId(seg.id);
        try {
            const res = await axios.post(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/merge`,
                { transcript_ids: [seg.id, nextSeg.id] }
            );
            const list = normalizeSegments(res.data?.data);
            if (list.length > 0) setSegments(list);
            if ([seg.id, nextSeg.id].includes(player.activeSegmentId)) {
                player.pause();
            }
            clearSelection();
            toast.success('Segments merged.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to merge segments.');
        } finally {
            setMergingId(null);
        }
    };

    const handleMergeSelected = async () => {
        if (!selectionMeta.canMerge || mergingSelected || !activeRecording?.uuid) return;
        const count = selectionMeta.selectedSegments.length;
        if (!window.confirm(`Merge ${count} segments (${selectionMeta.spanLabel}) into one segment?`)) {
            return;
        }
        setMergingSelected(true);
        const idsToMerge = selectionMeta.selectedSegments.map((s) => s.id);
        try {
            const res = await axios.post(
                `/api/v1/ai/meetings/${activeRecording.uuid}/transcripts/merge`,
                { transcript_ids: idsToMerge }
            );
            const list = normalizeSegments(res.data?.data);
            if (list.length > 0) setSegments(list);
            if (idsToMerge.includes(player.activeSegmentId)) {
                player.pause();
            }
            clearSelection();
            toast.success(`Merged ${count} segments.`);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to merge selected segments.');
        } finally {
            setMergingSelected(false);
        }
    };

    const handleRetry = async () => {
        if (!activeRecording?.uuid) return;
        setRetrying(true);
        try {
            const res = await axios.post(`/api/v1/ai/meetings/${activeRecording.uuid}/retry-transcription`);
            const data = res.data?.data;
            if (data) {
                setActiveRecording((prev) => ({ ...prev, ...data }));
                upsertSidebarRecording(data);
            }
            toast.success('Transcription queued for retry.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Unable to retry transcription.');
        } finally {
            setRetrying(false);
        }
    };

    const handleCopy = async () => {
        const plain = segments
            .map((seg) => {
                const ts = `${formatTimestampShort(seg.start_time_ms)}–${formatTimestampShort(seg.end_time_ms)}`;
                const content = viewLayer === 'original'
                    ? (seg.original_text ?? seg.text)
                    : (seg.corrected_text ?? seg.original_text ?? seg.text);
                return seg.speaker_label ? `[${ts}] ${seg.speaker_label}: ${content}` : `[${ts}] ${content}`;
            })
            .join('\n');

        try {
            await navigator.clipboard.writeText(plain);
            setCopied(true);
            toast.success(`Copied ${viewLayer === 'original' ? 'Raw STT' : 'Reading Text'} transcript.`);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error('Failed to copy transcript.');
        }
    };

    const progressPercent =
        activeRecording?.total_segments > 0
            ? Math.min(100, Math.round((Number(activeRecording.transcribed_segments || 0) / Number(activeRecording.total_segments)) * 100))
            : 0;

    const activeSeg = player.activeSegment;
    const activeSegDuration = activeSeg
        ? Math.max(1, Number(activeSeg.end_time_ms || 0) - Number(activeSeg.start_time_ms || 0))
        : 1;
    const rawAudioTotalMs = player.rawAudioDurationMs > 0
        ? player.rawAudioDurationMs
        : Math.max(1, Number(activeRecording?.duration_seconds || 0) * 1000);
    const activeSegProgress = activeSeg
        ? Math.max(0, Math.min(100, ((player.currentTimeMs - Number(activeSeg.start_time_ms || 0)) / activeSegDuration) * 100))
        : segments.length === 0 && player.hasAudio
            ? Math.max(0, Math.min(100, (player.currentTimeMs / rawAudioTotalMs) * 100))
            : 0;

    return (
        <div className="fixed inset-0 flex overflow-hidden bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px]">
            <Head title={activeRecording?.title ? `${activeRecording.title} — Meeting Recorder` : 'Meeting Recorder'} />
            <Toaster position="top-right" />
            <AppAsideBar showMobileFloatingTrigger={false} />

            {/* Left Recorded Conversations Sidebar */}
            <MeetingConversationSidebar
                recordings={recordings}
                activeUuid={activeRecording?.uuid ?? null}
                searchQuery={listSearch}
                onSearchChange={setListSearch}
                loading={loadingList}
                loadingMore={loadingMore}
                hasMore={hasMore}
                recoverableSessions={recoverableSessions}
                onRecoverSession={(uuid) => recorder.recoverSession(uuid)}
                onDiscardLocal={handleDiscardLocal}
                onSelect={selectRecording}
                onNewMeeting={handleNewMeeting}
                onDelete={handleDeleteRecording}
                onLoadMore={() => fetchRecordings(listPage + 1, true, listSearch)}
                mobileOpen={mobileSidebarOpen}
                onCloseMobile={() => setMobileSidebarOpen(false)}
                disableSwitch={isRecordingActive}
            />

            {/* Right Main Column: Header + Scrollable Transcript + Compact Bottom Composer */}
            <div className="flex flex-1 flex-col min-w-0 h-full">
                {/* Top Header (matching /ai/Index.jsx) */}
                <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 backdrop-blur px-3 sm:px-5 py-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('toggle-main-aside'))}
                            aria-label="Open workspace navigation"
                            className="inline-flex lg:hidden shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                        >
                            <Menu className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileSidebarOpen(true)}
                            aria-label="Open recorded meetings sidebar"
                            className="inline-flex md:hidden shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                        >
                            <PanelLeft className="h-4 w-4" />
                        </button>

                        <Mic className="hidden sm:block h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                        {activeRecording && editingHeaderTitle ? (
                            <input
                                type="text"
                                autoFocus
                                value={headerTitleInput}
                                onChange={(e) => setHeaderTitleInput(e.target.value)}
                                onBlur={handleSaveHeaderTitle}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveHeaderTitle();
                                    if (e.key === 'Escape') {
                                        setEditingHeaderTitle(false);
                                        setHeaderTitleInput(activeRecording.title || '');
                                    }
                                }}
                                className="min-w-0 flex-1 max-w-sm rounded-lg border border-blue-400 bg-white px-2 py-0.5 text-sm font-semibold text-slate-900 focus:ring-0 dark:bg-slate-900 dark:text-white"
                            />
                        ) : (
                            <div className="min-w-0 flex items-center gap-2">
                                <h1
                                    onClick={() => {
                                        if (activeRecording) {
                                            setHeaderTitleInput(activeRecording.title || '');
                                            setEditingHeaderTitle(true);
                                        }
                                    }}
                                    title={activeRecording ? 'Click to rename meeting' : undefined}
                                    className={`truncate text-sm font-semibold text-slate-900 dark:text-white ${
                                        activeRecording ? 'cursor-pointer hover:text-blue-600 dark:hover:text-blue-400' : ''
                                    }`}
                                >
                                    {activeRecording?.title || 'New Meeting'}
                                </h1>
                                {activeRecording && (
                                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums shrink-0">
                                        <Clock className="h-3 w-3" />
                                        {formatDuration(activeRecording.duration_seconds)}
                                        <span>· {reviewCounts.reviewed}/{segments.length} reviewed</span>
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                        {activeRecording && segments.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={handleCopy}
                                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                                    title="Copy active layer transcript"
                                >
                                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                                    <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
                                </button>
                                <div className="hidden sm:inline-flex items-center overflow-hidden rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
                                    <select
                                        value={exportLayer}
                                        onChange={(e) => setExportLayer(e.target.value)}
                                        aria-label="Export layer"
                                        className="border-0 bg-transparent py-1 pl-2 pr-5 text-[11px] font-medium text-slate-600 focus:ring-0 dark:text-slate-300"
                                    >
                                        <option value="corrected">Reading</option>
                                        <option value="original">Raw STT</option>
                                        <option value="both">Both</option>
                                    </select>
                                    <a
                                        href={`/api/v1/ai/meetings/${activeRecording.uuid}/export/txt?layer=${exportLayer}`}
                                        className="inline-flex items-center gap-1 bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                                    >
                                        <Download className="h-3 w-3" />
                                        TXT
                                    </a>
                                </div>
                            </>
                        )}

                        <Link
                            href="/ai"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                            <span className="hidden md:inline">AI Chat</span>
                        </Link>
                    </div>
                </header>

                {/* Scrollable Middle Area */}
                <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
                    <div className="mx-auto max-w-3xl space-y-3.5">
                        {!transcriptionEnabled && (
                            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                <span>AI transcription is disabled (`GEMINI_TRANSCRIPTION_ENABLED=false`). Recordings are still stored privately.</span>
                            </div>
                        )}

                        {loadingRecording ? (
                            <div className="flex items-center justify-center py-20 text-xs text-slate-400">
                                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                                Loading meeting transcript...
                            </div>
                        ) : !activeRecording ? (
                            /* Empty / New Meeting Welcome State (like /ai) */
                            <div className="flex flex-col items-center justify-center py-16 text-center space-y-4">
                                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/10 text-red-600 dark:bg-red-500/15 dark:text-red-400">
                                    <Mic className="h-6 w-6" />
                                </div>
                                <div className="space-y-1">
                                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                                        STT Meeting Recorder
                                    </h2>
                                    <p className="max-w-md text-xs text-slate-500 dark:text-slate-400 leading-5">
                                        Record live conversations with verbatim Burmese &amp; English transcription — no translation, immutable Raw STT preserved alongside editable Reading Text.
                                    </p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-xl w-full text-left pt-2">
                                    {[
                                        { step: '1. Record', desc: 'Pick mic & optional Meet tab audio below, then press Record.' },
                                        { step: '2. Transcribe', desc: 'Gemini produces verbatim timestamped Burmese/English segments.' },
                                        { step: '3. Review', desc: 'Play each segment, edit Reading Text, or press Continue to keep recording.' },
                                    ].map((card) => (
                                        <div
                                            key={card.step}
                                            className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-3 text-xs"
                                        >
                                            <div className="font-semibold text-slate-800 dark:text-slate-100">{card.step}</div>
                                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-4">{card.desc}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <>
                                {/* Status Banners */}
                                {shouldPoll && (
                                    <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 space-y-1.5 dark:border-blue-500/30 dark:bg-blue-500/10">
                                        <div className="flex items-center justify-between text-xs text-blue-800 dark:text-blue-200">
                                            <span className="inline-flex items-center gap-2 font-medium">
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                {activeRecording.transcription_status === 'processing'
                                                    ? `Transcribing segment ${Math.min(activeRecording.total_segments || 1, (activeRecording.transcribed_segments || 0) + 1)} of ${activeRecording.total_segments || 1}...`
                                                    : 'Queued for Gemini transcription...'}
                                            </span>
                                            <span className="tabular-nums font-semibold">{progressPercent}%</span>
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900/60">
                                            <div
                                                className="h-full bg-blue-600 transition-all duration-300 dark:bg-blue-400"
                                                style={{ width: `${Math.max(5, progressPercent)}%` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                {activeRecording.transcription_status === 'failed' && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                                        <div className="flex items-start gap-2 min-w-0">
                                            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                            <span className="truncate">{activeRecording.transcription_error || 'Transcription failed.'}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleRetry}
                                            disabled={retrying || !transcriptionEnabled}
                                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                                        >
                                            <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                                            Retry
                                        </button>
                                    </div>
                                )}

                                {/* Compact Sticky Audio Player Bar */}
                                {player.hasAudio && (
                                    <section className="sticky top-0 z-10 rounded-xl border border-stone-200 bg-white/95 backdrop-blur px-3.5 py-2 shadow-sm dark:border-slate-800 dark:bg-slate-900/95">
                                        <div className="flex flex-wrap items-center gap-2.5">
                                            <div className="flex items-center gap-0.5">
                                                <button type="button" onClick={player.playPrevSegment} disabled={segments.length === 0} title="Previous segment" className="rounded-lg p-1 text-slate-600 hover:bg-stone-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800">
                                                    <SkipBack className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (player.isPlaying) player.pause();
                                                        else if (activeSeg) player.playSegment(activeSeg);
                                                        else if (segments.length > 0) player.playSegment(segments[0]);
                                                        else if (player.hasAudio) player.playRawAudio(0);
                                                    }}
                                                    disabled={segments.length === 0 && !player.hasAudio}
                                                    title={player.isPlaying ? 'Pause' : 'Play'}
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
                                                >
                                                    {player.loadingAudio ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : player.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
                                                </button>
                                                <button type="button" onClick={player.replayActiveSegment} disabled={segments.length === 0 && !player.hasAudio} title={segments.length === 0 ? 'Replay recording' : 'Replay segment'} className="rounded-lg p-1 text-slate-600 hover:bg-stone-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800">
                                                    <RotateCcw className="h-3.5 w-3.5" />
                                                </button>
                                                <button type="button" onClick={player.playNextSegment} disabled={segments.length === 0} title="Next segment" className="rounded-lg p-1 text-slate-600 hover:bg-stone-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800">
                                                    <SkipForward className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                            <div className="min-w-0 flex-1 space-y-1">
                                                <div className="flex items-center justify-between text-[11px]">
                                                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                                        {activeSeg
                                                            ? `SEGMENT ${String(activeSeg.sequence).padStart(2, '0')} · ${formatTimestampShort(activeSeg.start_time_ms)}–${formatTimestampShort(activeSeg.end_time_ms)}`
                                                            : segments.length === 0
                                                                ? 'Recording audio (no transcript segments yet)'
                                                                : 'Select Play on any segment to listen'}
                                                    </span>
                                                    {activeSeg ? (
                                                        <span className="tabular-nums text-slate-400">
                                                            {formatTimestampShort(player.currentTimeMs)} / {formatTimestampShort(activeSeg.end_time_ms)}
                                                        </span>
                                                    ) : segments.length === 0 && player.hasAudio ? (
                                                        <span className="tabular-nums text-slate-400">
                                                            {formatTimestampShort(player.currentTimeMs)} / {formatTimestampShort(rawAudioTotalMs)}
                                                        </span>
                                                    ) : null}
                                                </div>
                                                <div
                                                    className="relative h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800"
                                                    onClick={(e) => {
                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                                                        if (activeSeg) {
                                                            player.seekWithinActiveSegment(Number(activeSeg.start_time_ms || 0) + ratio * activeSegDuration);
                                                        } else if (segments.length === 0 && player.hasAudio) {
                                                            player.seekWithinActiveSegment(ratio * rawAudioTotalMs);
                                                        }
                                                    }}
                                                >
                                                    <div className="h-full bg-blue-600 transition-all duration-75 dark:bg-blue-400" style={{ width: `${activeSegProgress}%` }} />
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={player.toggleContinuousPlay}
                                                aria-pressed={player.continuousPlay}
                                                title="Continuously play next segment and auto-select"
                                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                                    player.continuousPlay
                                                        ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300'
                                                        : 'border-stone-200 bg-stone-50 text-slate-500 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                                                }`}
                                            >
                                                <Repeat className="h-3 w-3" />
                                                <span className="hidden sm:inline">Auto-next</span>
                                            </button>
                                            <select
                                                value={player.playbackRate}
                                                onChange={(e) => player.setPlaybackRate(Number(e.target.value))}
                                                aria-label="Playback speed"
                                                className="rounded-lg border border-stone-200 bg-stone-50 py-0.5 pl-2 pr-5 text-[11px] font-medium text-slate-700 focus:ring-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                            >
                                                <option value={0.75}>0.75x</option>
                                                <option value={1}>1x</option>
                                                <option value={1.25}>1.25x</option>
                                                <option value={1.5}>1.5x</option>
                                                <option value={2}>2x</option>
                                            </select>
                                        </div>
                                        {player.audioError && (
                                            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{player.audioError}</p>
                                        )}
                                    </section>
                                )}

                                {/* Compact Sticky Multi-Select Action Bar */}
                                {selectedIds.length > 0 && (
                                    <div className="sticky top-[62px] z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/95 backdrop-blur px-3.5 py-2 text-xs shadow-sm dark:border-indigo-500/40 dark:bg-indigo-950/90">
                                        <div className="flex flex-wrap items-center gap-2 text-indigo-900 dark:text-indigo-200">
                                            <span className="font-semibold">
                                                {selectedIds.length} selected
                                            </span>
                                            {selectionMeta.spanLabel && (
                                                <span className="font-mono text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                                                    ({selectionMeta.spanLabel})
                                                </span>
                                            )}
                                            {selectedIds.length >= 2 && !selectionMeta.sameAudioSegment && (
                                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                                    <AlertTriangle className="h-3 w-3" />
                                                    Different recording takes cannot be merged
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {selectionMeta.canFillRange && (
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedIds(selectionMeta.rangeSpanIds)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-slate-900 dark:text-indigo-300"
                                                >
                                                    Select range ({selectionMeta.rangeLabel})
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={handleMergeSelected}
                                                disabled={!selectionMeta.canMerge || mergingSelected}
                                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                                            >
                                                {mergingSelected ? <Loader2 className="h-3 w-3 animate-spin" /> : <Merge className="h-3 w-3" />}
                                                Merge {selectedIds.length} Segments
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleAiCorrect(selectedIds)}
                                                disabled={aiCorrecting}
                                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-500/40 dark:bg-slate-900 dark:text-indigo-300"
                                            >
                                                {aiCorrecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                                                AI Clean ({selectedIds.length})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={clearSelection}
                                                title="Clear selection (Esc)"
                                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                            >
                                                <X className="h-3 w-3" />
                                                Clear
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Compact Layer + Review + Search Toolbar */}
                                {segments.length > 0 && (
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                                                {[
                                                    { id: 'corrected', label: 'Reading' },
                                                    { id: 'original', label: 'Raw STT' },
                                                    { id: 'compare', label: 'Compare' },
                                                ].map((opt) => (
                                                    <button
                                                        key={opt.id}
                                                        type="button"
                                                        onClick={() => setViewLayer(opt.id)}
                                                        className={`rounded-md px-2 py-1 font-medium ${
                                                            viewLayer === opt.id
                                                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                                                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                            {[
                                                { id: 'all', label: `All ${reviewCounts.all}` },
                                                { id: 'needs_review', label: `Review ${reviewCounts.needs_review}` },
                                                { id: 'reviewed', label: `Done ${reviewCounts.reviewed}` },
                                            ].map((f) => (
                                                <button
                                                    key={f.id}
                                                    type="button"
                                                    onClick={() => setReviewFilter(f.id)}
                                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                                        reviewFilter === f.id
                                                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                                                            : 'border-stone-200 bg-white text-slate-600 hover:bg-stone-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            <div className="relative">
                                                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                                <input
                                                    type="text"
                                                    value={searchQuery}
                                                    onChange={(e) => setSearchQuery(e.target.value)}
                                                    placeholder="Search..."
                                                    className="w-36 sm:w-44 rounded-lg border border-stone-200 bg-white py-1 pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-0 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleAiCorrect(null)}
                                                disabled={aiCorrecting || reviewCounts.reviewed === segments.length}
                                                title="AI clean spacing, punctuation & obvious ASR typos (no translation)"
                                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                                            >
                                                {aiCorrecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                                                AI Clean
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Segment Conversation Cards */}
                                {filteredSegments.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-3">
                                        <p>
                                            {segments.length === 0
                                                ? shouldPoll
                                                    ? 'Transcript segments will appear here as Gemini finishes transcribing...'
                                                    : 'No transcript segments yet. Click Continue below to record into this meeting.'
                                                : 'No segments match your filter/search.'}
                                        </p>
                                        {segments.length === 0 && activeRecording.transcription_status === 'completed' && player.hasAudio && (
                                            <button
                                                type="button"
                                                onClick={handleRetry}
                                                disabled={retrying || !transcriptionEnabled}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                            >
                                                <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
                                                Retry Transcription
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {filteredSegments.map((seg) => {
                                            const fullIdx = segments.findIndex((s) => s.id === seg.id);
                                            const nextSeg = fullIdx >= 0 && fullIdx < segments.length - 1 ? segments[fullIdx + 1] : null;
                                            const canMergeNext = nextSeg && Number(nextSeg.segment_index) === Number(seg.segment_index);

                                            const isEditing = editingId === seg.id;
                                            const isSplitting = splittingId === seg.id;
                                            const isSelected = selectedIds.includes(seg.id);
                                            const isThisActive = player.activeSegmentId === seg.id;
                                            const isThisPlaying = isThisActive && player.isPlaying;
                                            const rawText = seg.original_text ?? seg.text ?? '';
                                            const correctedText = seg.corrected_text ?? rawText;
                                            const hasCorrection = seg.corrected_text !== null && seg.corrected_text !== undefined && seg.corrected_text !== rawText;
                                            const uncertainTerms = Array.isArray(seg.uncertain_terms) ? seg.uncertain_terms : [];

                                            const isDirty = isEditing && editingText.trim() !== editingOriginalText.trim();
                                            const renderInlineEditor = () => (
                                                <div onBlur={(e) => handleInlineEditorBlur(e, seg)} className="space-y-1.5">
                                                    <textarea
                                                        ref={inlineTextareaRef}
                                                        rows={1}
                                                        value={editingText}
                                                        onChange={(e) => {
                                                            setEditingText(e.target.value);
                                                            autoResizeInlineTextarea(e.target);
                                                        }}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Escape') {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                discardEdit();
                                                            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                                                e.preventDefault();
                                                                skipBlurSaveRef.current = true;
                                                                saveEdit(seg, null);
                                                            }
                                                        }}
                                                        className="block w-full resize-none overflow-hidden rounded-md border-0 bg-blue-50/50 px-1.5 py-0.5 -mx-1.5 -my-0.5 text-sm leading-7 text-slate-900 ring-1 ring-blue-400/70 focus:ring-2 focus:ring-blue-500 dark:bg-blue-500/10 dark:text-slate-100 font-[Pyidaungsu,system-ui,sans-serif]"
                                                    />
                                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                        {isDirty ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onMouseDown={(e) => {
                                                                        e.preventDefault();
                                                                        skipBlurSaveRef.current = true;
                                                                    }}
                                                                    onClick={() => saveEdit(seg, null)}
                                                                    disabled={savingId === seg.id}
                                                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                                                >
                                                                    {savingId === seg.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                                                                    Save
                                                                </button>
                                                                {seg.review_status !== 'reviewed' && (
                                                                    <button
                                                                        type="button"
                                                                        onMouseDown={(e) => {
                                                                            e.preventDefault();
                                                                            skipBlurSaveRef.current = true;
                                                                        }}
                                                                        onClick={() => saveEdit(seg, 'reviewed')}
                                                                        disabled={savingId === seg.id}
                                                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                                                    >
                                                                        <CheckCircle2 className="h-3 w-3" />
                                                                        Save &amp; Reviewed
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onMouseDown={(e) => {
                                                                        e.preventDefault();
                                                                        skipBlurSaveRef.current = true;
                                                                    }}
                                                                    onClick={discardEdit}
                                                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                                                                >
                                                                    <X className="h-3 w-3" />
                                                                    Discard
                                                                </button>
                                                                <span className="text-[10px] text-slate-400">
                                                                    Esc to discard · Click outside to auto-save
                                                                </span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                {hasCorrection && (
                                                                    <button
                                                                        type="button"
                                                                        onMouseDown={(e) => {
                                                                            e.preventDefault();
                                                                            skipBlurSaveRef.current = true;
                                                                        }}
                                                                        onClick={() => handleResetToOriginal(seg)}
                                                                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-stone-100 dark:border-slate-700 dark:text-slate-300"
                                                                    >
                                                                        <RotateCcw className="h-3 w-3" />
                                                                        Reset to Raw STT
                                                                    </button>
                                                                )}
                                                                <span className="text-[10px] text-slate-400">
                                                                    Editing inline · Esc to close
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            );

                                            return (
                                                <article
                                                    key={seg.id}
                                                    ref={(el) => {
                                                        if (el) segmentCardRefs.current.set(seg.id, el);
                                                        else segmentCardRefs.current.delete(seg.id);
                                                    }}
                                                    className={`rounded-xl border bg-white px-4 py-3 transition-colors dark:bg-slate-900 space-y-2 ${
                                                        isThisActive
                                                            ? 'border-blue-500 ring-2 ring-blue-500/25 dark:border-blue-400'
                                                            : isSelected
                                                                ? 'border-indigo-400 bg-indigo-50/30 dark:border-indigo-500/60 dark:bg-indigo-500/10'
                                                                : 'border-stone-200/90 dark:border-slate-800'
                                                    }`}
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                                            <input
                                                                type="checkbox"
                                                                checked={isSelected}
                                                                onClick={(e) => toggleSelectSegment(seg, e)}
                                                                onChange={() => {}}
                                                                aria-label={`Select segment ${seg.sequence}`}
                                                                title="Click to select, Shift+Click to select a range"
                                                                className="h-3.5 w-3.5 rounded border-stone-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer dark:border-slate-600 dark:bg-slate-800"
                                                            />
                                                            <span className="font-mono font-semibold text-slate-500 dark:text-slate-400">
                                                                SEGMENT {String(seg.sequence).padStart(2, '0')} · {formatTimestampShort(seg.start_time_ms)}–{formatTimestampShort(seg.end_time_ms)}
                                                            </span>
                                                            <ReviewBadge status={seg.review_status} />
                                                            {seg.speaker_label && (
                                                                <span className="font-semibold text-slate-700 dark:text-slate-200">{seg.speaker_label}</span>
                                                            )}
                                                            {seg.language && (
                                                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                                                    {seg.language}
                                                                </span>
                                                            )}
                                                            {hasCorrection && (
                                                                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                                                                    Edited
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div className="flex items-center gap-1">
                                                            {player.hasAudio && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => player.toggleSegment(seg)}
                                                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                                                                        isThisPlaying
                                                                            ? 'border-blue-600 bg-blue-600 text-white'
                                                                            : 'border-stone-200 bg-stone-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                                                    }`}
                                                                >
                                                                    {isThisPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                                                                    {isThisPlaying ? 'Pause' : 'Play'}
                                                                </button>
                                                            )}
                                                            {seg.review_status !== 'reviewed' && !isEditing && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleQuickReview(seg, 'reviewed')}
                                                                    disabled={savingId === seg.id}
                                                                    title="Mark Reviewed"
                                                                    className="rounded-lg border border-emerald-200 bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                                                                >
                                                                    <Check className="h-3 w-3" />
                                                                </button>
                                                            )}
                                                            {!isEditing && !isSplitting && (
                                                                <>
                                                                    <button type="button" onClick={() => handleAiCorrect([seg.id])} disabled={aiCorrectingId === seg.id} title="AI Clean" className="rounded-lg p-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/10">
                                                                        {aiCorrectingId === seg.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                                                                    </button>
                                                                    <button type="button" onClick={() => startEdit(seg)} title="Edit Reading Text" className="rounded-lg p-1 text-slate-500 hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800">
                                                                        <Edit3 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button type="button" onClick={() => openSplit(seg)} title="Split segment" className="rounded-lg p-1 text-slate-500 hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800">
                                                                        <Scissors className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    {canMergeNext && (
                                                                        <button type="button" onClick={() => handleMergeWithNext(seg, nextSeg)} disabled={mergingId === seg.id} title="Merge with next" className="rounded-lg p-1 text-slate-500 hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800">
                                                                            <Merge className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {isSplitting ? (
                                                        <div className="space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/40 p-2.5 text-xs dark:border-blue-500/30 dark:bg-blue-500/5">
                                                            <div className="flex items-center justify-between font-medium">
                                                                <span>Split at {formatTimestampShort(splitTimeMs)}</span>
                                                                <span className="tabular-nums text-slate-500">{formatTimestampShort(seg.start_time_ms)}–{formatTimestampShort(seg.end_time_ms)}</span>
                                                            </div>
                                                            <input
                                                                type="range"
                                                                min={Number(seg.start_time_ms) + 200}
                                                                max={Number(seg.end_time_ms) - 200}
                                                                step={100}
                                                                value={splitTimeMs}
                                                                onChange={(e) => setSplitTimeMs(Number(e.target.value))}
                                                                className="w-full accent-blue-600"
                                                            />
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                                <textarea value={splitFirstText} onChange={(e) => setSplitFirstText(e.target.value)} rows={2} className="w-full rounded-lg border border-stone-300 bg-white p-2 text-xs leading-6 dark:border-slate-700 dark:bg-slate-950 font-[Pyidaungsu,system-ui,sans-serif]" />
                                                                <textarea value={splitSecondText} onChange={(e) => setSplitSecondText(e.target.value)} rows={2} className="w-full rounded-lg border border-stone-300 bg-white p-2 text-xs leading-6 dark:border-slate-700 dark:bg-slate-950 font-[Pyidaungsu,system-ui,sans-serif]" />
                                                            </div>
                                                            <div className="flex gap-1.5">
                                                                <button type="button" onClick={() => confirmSplit(seg)} disabled={splittingBusy} className="rounded-lg bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                                                                    {splittingBusy ? 'Splitting...' : 'Confirm Split'}
                                                                </button>
                                                                <button type="button" onClick={() => setSplittingId(null)} className="rounded-lg border border-stone-200 px-2.5 py-1 text-slate-600 dark:border-slate-700 dark:text-slate-300">Cancel</button>
                                                            </div>
                                                        </div>
                                                    ) : viewLayer === 'compare' ? (
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                                            <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                                                                <span className="text-[10px] font-semibold uppercase text-slate-400 block mb-0.5">Original (Raw STT)</span>
                                                                <p className="whitespace-pre-wrap text-sm leading-7 text-slate-600 dark:text-slate-300 font-[Pyidaungsu,system-ui,sans-serif]">{highlightText(rawText, searchQuery)}</p>
                                                            </div>
                                                            <div className="rounded-lg border border-blue-200/80 bg-blue-50/40 p-2 dark:border-blue-500/20 dark:bg-blue-500/5">
                                                                <span className="text-[10px] font-semibold uppercase text-blue-600 dark:text-blue-400 block mb-0.5">Corrected Reading Text</span>
                                                                {isEditing ? (
                                                                    renderInlineEditor()
                                                                ) : (
                                                                    <p
                                                                        title="Click to edit inline"
                                                                        onClick={() => {
                                                                            if (window.getSelection()?.toString()) return;
                                                                            startEdit(seg);
                                                                        }}
                                                                        className="cursor-text whitespace-pre-wrap rounded-md px-1.5 py-0.5 -mx-1.5 -my-0.5 text-sm leading-7 text-slate-900 transition-colors hover:bg-blue-100/50 dark:text-slate-100 dark:hover:bg-blue-500/15 font-[Pyidaungsu,system-ui,sans-serif]"
                                                                    >
                                                                        {highlightText(correctedText, searchQuery)}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ) : viewLayer === 'original' ? (
                                                        <p className="whitespace-pre-wrap text-sm leading-7 text-slate-800 dark:text-slate-100 font-[Pyidaungsu,system-ui,sans-serif]">
                                                            {highlightText(rawText, searchQuery)}
                                                        </p>
                                                    ) : isEditing ? (
                                                        renderInlineEditor()
                                                    ) : (
                                                        <p
                                                            title="Click inside text to edit"
                                                            onClick={() => {
                                                                if (window.getSelection()?.toString()) return;
                                                                startEdit(seg);
                                                            }}
                                                            className="cursor-text whitespace-pre-wrap rounded-md px-1.5 py-0.5 -mx-1.5 -my-0.5 text-sm leading-7 text-slate-800 transition-colors hover:bg-stone-100/70 dark:text-slate-100 dark:hover:bg-slate-800/50 font-[Pyidaungsu,system-ui,sans-serif]"
                                                        >
                                                            {highlightText(correctedText, searchQuery)}
                                                        </p>
                                                    )}

                                                    {uncertainTerms.length > 0 && (
                                                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                                                            <span className="font-semibold">Flagged for review:</span>{' '}
                                                            {uncertainTerms.map((t, i) => (
                                                                <span key={i}>
                                                                    {i > 0 ? '; ' : ''}
                                                                    &ldquo;{t.original}&rdquo;{t.suggestion ? ` → "${t.suggestion}"` : ''} ({t.reason})
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </article>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* Compact Bottom Recorder Composer */}
                <MeetingRecorderComposer
                    recorder={recorder}
                    activeRecording={activeRecording}
                    draftTitle={draftTitle}
                    onDraftTitleChange={setDraftTitle}
                    transcriptionModel={transcriptionModel}
                />
            </div>
        </div>
    );
}
