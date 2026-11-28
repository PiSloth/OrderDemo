import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router, usePage } from '@inertiajs/react';
import toast from 'react-hot-toast';
import {
    AlertTriangle,
    Calendar,
    Camera,
    CheckCircle2,
    Clock,
    FileWarning,
    ImagePlus,
    Info,
    Loader2,
    RotateCcw,
    Search,
    Send,
    Sparkles,
    Trash2,
    Upload,
    User as UserIcon,
    X,
} from 'lucide-react';
import KpiLayout from '../../Layouts/KpiLayout';
import { compressImageFile, formatFileSize } from '../../utils/imageResizer';

function TaskSubmissionModal({ task, isResubmission = false, onClose }) {
    const [photos, setPhotos] = useState([]);
    const [previewLightboxIndex, setPreviewLightboxIndex] = useState(null);
    const [employeeRemark, setEmployeeRemark] = useState('');
    const [compressing, setCompressing] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState({});

    const cameraInputRef = useRef(null);
    const galleryInputRef = useRef(null);

    const template = task?.template || {};
    const requiresImages = Boolean(template.requires_images);
    const minImages = Number(template.min_images ?? 0);
    const maxImages = template.max_images !== null && template.max_images !== undefined ? Number(template.max_images) : null;
    const remarkRequired = Boolean(template.image_remark_required);

    // Revoke object URLs on unmount
    useEffect(() => {
        return () => {
            photos.forEach((p) => {
                if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
            });
        };
    }, []);

    // Escape key to close (lightbox first, then modal)
    useEffect(() => {
        const handler = (e) => {
            if (e.key === 'Escape' && !submitting) {
                if (previewLightboxIndex !== null) {
                    setPreviewLightboxIndex(null);
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [submitting, previewLightboxIndex, onClose]);

    const handleFilesSelected = async (fileList, source) => {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;

        if (maxImages !== null && photos.length + files.length > maxImages) {
            toast.error(`Maximum ${maxImages} photo(s) allowed for this task.`);
            return;
        }

        setCompressing(true);
        setErrors({});

        try {
            const compressedResults = await Promise.all(
                files.map(async (rawFile) => {
                    const result = await compressImageFile(rawFile, { maxDimension: 900, quality: 0.82 });
                    return {
                        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        source,
                        file: result.file,
                        previewUrl: result.previewUrl,
                        originalSize: result.originalSize,
                        compressedSize: result.compressedSize,
                        title: '',
                        remark: '',
                    };
                })
            );

            setPhotos((prev) => [...prev, ...compressedResults]);
        } catch (err) {
            toast.error(err?.message || 'Failed to process image.');
        } finally {
            setCompressing(false);
            if (cameraInputRef.current) cameraInputRef.current.value = '';
            if (galleryInputRef.current) galleryInputRef.current.value = '';
        }
    };

    const removePhoto = (id) => {
        setPhotos((prev) => {
            const target = prev.find((p) => p.id === id);
            if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
            return prev.filter((p) => p.id !== id);
        });
    };

    const updatePhotoField = (id, field, value) => {
        setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const clientErrors = {};

        if (requiresImages) {
            if (photos.length < minImages) {
                clientErrors.photos = `Please upload at least ${minImages} photo(s).`;
            }
            if (maxImages !== null && photos.length > maxImages) {
                clientErrors.photos = `Maximum ${maxImages} photo(s) allowed.`;
            }
            photos.forEach((p, idx) => {
                if (!p.title.trim()) {
                    clientErrors[`photo_titles.${idx}`] = 'Action title is required.';
                }
                if (remarkRequired && !p.remark.trim()) {
                    clientErrors[`photo_remarks.${idx}`] = 'Remark is required for this photo.';
                }
            });
        }

        if (Object.keys(clientErrors).length > 0) {
            setErrors(clientErrors);
            toast.error('Please complete the required fields.');
            return;
        }

        const formData = new FormData();
        formData.append('employee_remark', employeeRemark);
        formData.append('is_resubmission', isResubmission ? '1' : '0');

        photos.forEach((p, idx) => {
            formData.append(`photos[${idx}]`, p.file);
            formData.append(`photo_titles[${idx}]`, p.title.trim());
            formData.append(`photo_remarks[${idx}]`, p.remark.trim());
        });

        setSubmitting(true);
        setErrors({});

        router.post(`/kpi/tasks/${task.id}/submit`, formData, {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                setSubmitting(false);
                onClose();
            },
            onError: (serverErrors) => {
                setErrors(serverErrors || {});
                setSubmitting(false);
                const firstErr = Object.values(serverErrors || {})[0];
                if (firstErr) toast.error(String(firstErr));
            },
        });
    };

    if (!task || typeof document === 'undefined') return null;

    const totalOriginalBytes = photos.reduce((acc, p) => acc + (p.originalSize || 0), 0);
    const totalCompressedBytes = photos.reduce((acc, p) => acc + (p.compressedSize || 0), 0);

    return createPortal(
        <>
        <div
            style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9000, backgroundColor: 'rgba(2, 6, 23, 0.65)' }}
            className="zoom-fullscreen-modal flex items-center justify-center p-4 backdrop-blur-xs"
            onClick={() => !submitting && onClose()}
        >
            <div
                style={{ position: 'relative', zIndex: 9001 }}
                className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                {template.group_name}
                            </span>
                            {isResubmission && (
                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                    Super Admin Overdue Resubmission
                                </span>
                            )}
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white">
                            {template.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Due {task.due_label} • Window closes {task.submission_window_label}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => !submitting && onClose()}
                        className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
                    {template.guideline && (
                        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200/70 bg-sky-50/70 p-3.5 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                            <div>
                                <p className="font-bold">Guideline</p>
                                <p className="mt-0.5 whitespace-pre-line">{template.guideline}</p>
                            </div>
                        </div>
                    )}

                    {errors.task && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                            {errors.task}
                        </div>
                    )}

                    {/* Evidence Photos Section */}
                    {requiresImages && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                        Evidence Photos ({photos.length}
                                        {maxImages !== null ? ` / ${maxImages}` : ''})
                                    </label>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {minImages > 0 ? `Minimum ${minImages} photo(s) required.` : 'Optional photos.'}{' '}
                                        Photos ≤ 100 KB keep original quality; larger photos auto-resize in browser. Click any preview to enlarge.
                                    </p>
                                </div>

                                {photos.length > 0 && totalOriginalBytes > totalCompressedBytes && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                        <Sparkles className="h-3 w-3" />
                                        {formatFileSize(totalOriginalBytes)} → {formatFileSize(totalCompressedBytes)}
                                    </span>
                                )}
                            </div>

                            {/* Hidden Inputs */}
                            <input
                                ref={cameraInputRef}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                onChange={(e) => handleFilesSelected(e.target.files, 'camera')}
                            />
                            <input
                                ref={galleryInputRef}
                                type="file"
                                accept="image/*"
                                multiple
                                className="hidden"
                                onChange={(e) => handleFilesSelected(e.target.files, 'gallery')}
                            />

                            {/* Upload Buttons */}
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    disabled={compressing || submitting || (maxImages !== null && photos.length >= maxImages)}
                                    onClick={() => cameraInputRef.current?.click()}
                                    className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100/70 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300 cursor-pointer"
                                >
                                    {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                                    Take Photo
                                </button>
                                <button
                                    type="button"
                                    disabled={compressing || submitting || (maxImages !== null && photos.length >= maxImages)}
                                    onClick={() => galleryInputRef.current?.click()}
                                    className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 cursor-pointer"
                                >
                                    {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                                    Choose Gallery
                                </button>
                            </div>

                            {errors.photos && (
                                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errors.photos}</p>
                            )}

                            {/* Wider Photo Cards with Click-to-Enlarge Preview */}
                            {photos.length > 0 && (
                                <div className={`grid gap-4 ${photos.length === 1 ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                                    {photos.map((photo, idx) => (
                                        <div
                                            key={photo.id}
                                            className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                                        >
                                            <div className={`relative w-full overflow-hidden rounded-xl bg-slate-200/80 dark:bg-slate-900 ${photos.length === 1 ? 'h-72 sm:h-80' : 'h-52'}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewLightboxIndex(idx)}
                                                    className="group relative h-full w-full cursor-zoom-in focus:outline-none"
                                                    title="Click to inspect full-size preview"
                                                >
                                                    <img
                                                        src={photo.previewUrl}
                                                        alt={`Evidence ${idx + 1}`}
                                                        className="h-full w-full object-contain bg-slate-100 dark:bg-slate-950"
                                                    />
                                                    <div className="absolute inset-0 flex items-center justify-center bg-slate-900/0 transition group-hover:bg-slate-900/25">
                                                        <span className="rounded-lg bg-slate-900/80 px-2.5 py-1 text-[11px] font-bold text-white opacity-0 transition group-hover:opacity-100">
                                                            🔍 Click to Zoom
                                                        </span>
                                                    </div>
                                                </button>
                                                <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold text-white">
                                                    {formatFileSize(photo.compressedSize)}
                                                    {photo.originalSize <= 100 * 1024 ? ' (Original)' : ''}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => removePhoto(photo.id)}
                                                    className="absolute right-1.5 top-1.5 rounded-lg bg-rose-600/90 p-1.5 text-white shadow-sm transition hover:bg-rose-700 cursor-pointer"
                                                    title="Remove photo"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>

                                            <div className="flex-1 space-y-2">
                                                <div>
                                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                                                        Action Title <span className="text-rose-500">*</span>
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={photo.title}
                                                        onChange={(e) => updatePhotoField(photo.id, 'title', e.target.value)}
                                                        placeholder="e.g. Storefront opening check"
                                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                    />
                                                    {errors[`photo_titles.${idx}`] && (
                                                        <p className="mt-1 text-[11px] text-rose-500">
                                                            {errors[`photo_titles.${idx}`]}
                                                        </p>
                                                    )}
                                                </div>

                                                <div>
                                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                                                        Photo Remark{' '}
                                                        {remarkRequired ? (
                                                            <span className="text-rose-500">*</span>
                                                        ) : (
                                                            <span className="font-normal text-slate-400">(optional)</span>
                                                        )}
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={photo.remark}
                                                        onChange={(e) => updatePhotoField(photo.id, 'remark', e.target.value)}
                                                        placeholder="Short note for approver..."
                                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                                    />
                                                    {errors[`photo_remarks.${idx}`] && (
                                                        <p className="mt-1 text-[11px] text-rose-500">
                                                            {errors[`photo_remarks.${idx}`]}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Employee Remark */}
                    <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            General Remark <span className="font-normal normal-case text-slate-400">(optional)</span>
                        </label>
                        <textarea
                            rows={2}
                            value={employeeRemark}
                            onChange={(e) => setEmployeeRemark(e.target.value)}
                            placeholder="Any additional note for your approver..."
                            className="mt-1.5 w-full resize-none rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                    </div>

                    {/* Footer Buttons */}
                    <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={onClose}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting || compressing}
                            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Submitting...
                                </>
                            ) : (
                                <>
                                    <Upload className="h-4 w-4" />
                                    {isResubmission ? 'Resubmit Task' : 'Submit for Approval'}
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>

        {/* Fullscreen Photo Preview Lightbox */}
        {previewLightboxIndex !== null && photos[previewLightboxIndex] && (
            <div
                style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 9200 }}
                className="zoom-fullscreen-modal flex flex-col items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
                onClick={() => setPreviewLightboxIndex(null)}
            >
                <div className="flex w-full max-w-5xl items-center justify-between pb-3 text-white" onClick={(e) => e.stopPropagation()}>
                    <span className="text-xs font-bold">
                        Preview {previewLightboxIndex + 1} / {photos.length} • {formatFileSize(photos[previewLightboxIndex].compressedSize)}
                    </span>
                    <button
                        type="button"
                        onClick={() => setPreviewLightboxIndex(null)}
                        className="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 cursor-pointer"
                    >
                        Close ✕
                    </button>
                </div>
                <div className="relative flex max-h-[82vh] w-full max-w-5xl items-center justify-center" onClick={(e) => e.stopPropagation()}>
                    {photos.length > 1 && previewLightboxIndex > 0 && (
                        <button
                            type="button"
                            onClick={() => setPreviewLightboxIndex((i) => Math.max(0, i - 1))}
                            className="absolute left-2 z-10 rounded-full bg-slate-900/80 px-3 py-2 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
                        >
                            ←
                        </button>
                    )}
                    <img
                        src={photos[previewLightboxIndex].previewUrl}
                        alt={`Full preview ${previewLightboxIndex + 1}`}
                        className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl"
                    />
                    {photos.length > 1 && previewLightboxIndex < photos.length - 1 && (
                        <button
                            type="button"
                            onClick={() => setPreviewLightboxIndex((i) => Math.min(photos.length - 1, i + 1))}
                            className="absolute right-2 z-10 rounded-full bg-slate-900/80 px-3 py-2 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
                        >
                            →
                        </button>
                    )}
                </div>
            </div>
        )}
        </>,
        document.body
    );
}

export default function MyTasks({
    selectedMonth = '',
    monthOptions = [],
    selectedUserId = null,
    isSuperAdmin = false,
    canModify = true,
    employeeOptions = [],
    tasks = [],
    mustDoSummary = { total: 0, overdue: 0, rejected: 0, due_today: 0, waiting: 0 },
}) {
    const { flash } = usePage().props;

    const [activeTab, setActiveTab] = useState(mustDoSummary.total > 0 ? 'must_do' : 'all');
    const [mustDoFilter, setMustDoFilter] = useState('all'); // 'all' | 'overdue' | 'rejected' | 'due_today'
    const [searchQuery, setSearchQuery] = useState('');
    const [modalState, setModalState] = useState({ task: null, isResubmission: false });
    const [quickSubmittingId, setQuickSubmittingId] = useState(null);

    useEffect(() => {
        if (flash?.success) toast.success(flash.success);
        if (flash?.message) toast.success(flash.message);
        if (flash?.error) toast.error(flash.error);
    }, [flash]);

    const handleFilterNavigate = (nextMonth, nextUserId) => {
        const params = { month: nextMonth ?? selectedMonth };
        if (isSuperAdmin && (nextUserId ?? selectedUserId)) {
            params.user_id = nextUserId ?? selectedUserId;
        }
        router.get('/kpi/tasks', params, { preserveScroll: true });
    };

    const handleQuickSubmit = (task, isResubmission = false) => {
        if (!confirm(`Submit "${task.template?.title}" for approval without evidence?`)) return;

        setQuickSubmittingId(task.id);
        router.post(
            `/kpi/tasks/${task.id}/submit`,
            { is_resubmission: isResubmission ? 1 : 0 },
            {
                preserveScroll: true,
                onFinish: () => setQuickSubmittingId(null),
                onError: (errors) => {
                    const firstErr = Object.values(errors || {})[0];
                    if (firstErr) toast.error(String(firstErr));
                },
            }
        );
    };

    const tabCounts = useMemo(
        () => ({
            must_do: tasks.filter((t) => t.is_must_do).length,
            all: tasks.length,
            daily: tasks.filter((t) => t.category === 'daily').length,
            weekly: tasks.filter((t) => t.category === 'weekly').length,
            monthly: tasks.filter((t) => t.category === 'monthly').length,
            on_demand: tasks.filter((t) => t.category === 'on_demand').length,
            waiting: tasks.filter((t) => t.category === 'waiting').length,
        }),
        [tasks]
    );

    const visibleTasks = useMemo(() => {
        let list = tasks;

        if (activeTab === 'must_do') {
            list = list.filter((t) => t.is_must_do);
            if (mustDoFilter === 'overdue') list = list.filter((t) => t.is_overdue);
            if (mustDoFilter === 'rejected') list = list.filter((t) => t.is_rejected);
            if (mustDoFilter === 'due_today') list = list.filter((t) => t.is_due_today);
        } else if (activeTab !== 'all') {
            list = list.filter((t) => t.category === activeTab);
        }

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter(
                (t) =>
                    (t.template?.title || '').toLowerCase().includes(q) ||
                    (t.template?.group_name || '').toLowerCase().includes(q) ||
                    (t.todo_task_text || '').toLowerCase().includes(q)
            );
        }

        return list;
    }, [tasks, activeTab, mustDoFilter, searchQuery]);

    const jumpToMustDo = (subFilter) => {
        setActiveTab('must_do');
        setMustDoFilter(subFilter);
    };

    return (
        <KpiLayout title="My KPI Tasks">
            <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
                {/* ── Header & Controls ── */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                            My KPI Tasks
                        </h1>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Check urgent tasks first and submit evidence with instant browser-side image compression.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {/* Month Selector */}
                        <div className="relative">
                            <Calendar className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                            <select
                                value={selectedMonth}
                                onChange={(e) => handleFilterNavigate(e.target.value, undefined)}
                                className="h-9 rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs font-semibold text-slate-700 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                                {monthOptions.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Super Admin User Switcher */}
                        {isSuperAdmin && employeeOptions.length > 0 && (
                            <div className="relative">
                                <UserIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                                <select
                                    value={selectedUserId ?? ''}
                                    onChange={(e) => handleFilterNavigate(undefined, Number(e.target.value))}
                                    className="h-9 max-w-[220px] rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs font-semibold text-slate-700 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                    {employeeOptions.map((emp) => (
                                        <option key={emp.id} value={emp.id}>
                                            {emp.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                </div>

                {/* Read-only banner when Super Admin views another employee */}
                {!canModify && (
                    <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                        <Info className="h-4 w-4 shrink-0" />
                        <span>
                            Viewing another employee&apos;s tasks. Normal submission is read-only; Super Admin can still resubmit overdue tasks.
                        </span>
                    </div>
                )}

                {/* ── MUST DO ALERT BANNER ── */}
                {mustDoSummary.total > 0 ? (
                    <section className="rounded-3xl border border-rose-200 bg-gradient-to-r from-rose-50 via-amber-50/70 to-white p-5 shadow-xs dark:border-rose-900/60 dark:from-rose-950/40 dark:via-amber-950/20 dark:to-slate-900">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex items-start gap-3.5">
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-900/60 dark:text-rose-300">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                                            Action Required: {mustDoSummary.total} Must-Do Task{mustDoSummary.total === 1 ? '' : 's'}
                                        </h2>
                                        <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                            Check Up
                                        </span>
                                    </div>
                                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                                        Click any alert pill below to filter and complete your urgent tasks first.
                                    </p>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {mustDoSummary.overdue > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => jumpToMustDo('overdue')}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                                            activeTab === 'must_do' && mustDoFilter === 'overdue'
                                                ? 'bg-rose-600 text-white shadow-sm'
                                                : 'bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-900/50 dark:text-rose-200'
                                        }`}
                                    >
                                        <Clock className="h-3.5 w-3.5" />
                                        {mustDoSummary.overdue} Overdue
                                    </button>
                                )}

                                {mustDoSummary.rejected > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => jumpToMustDo('rejected')}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                                            activeTab === 'must_do' && mustDoFilter === 'rejected'
                                                ? 'bg-orange-600 text-white shadow-sm'
                                                : 'bg-orange-100 text-orange-700 hover:bg-orange-200 dark:bg-orange-900/50 dark:text-orange-200'
                                        }`}
                                    >
                                        <RotateCcw className="h-3.5 w-3.5" />
                                        {mustDoSummary.rejected} Rejected
                                    </button>
                                )}

                                {mustDoSummary.due_today > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => jumpToMustDo('due_today')}
                                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                                            activeTab === 'must_do' && mustDoFilter === 'due_today'
                                                ? 'bg-amber-600 text-white shadow-sm'
                                                : 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-900/50 dark:text-amber-200'
                                        }`}
                                    >
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        {mustDoSummary.due_today} Due Today
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => jumpToMustDo('all')}
                                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                                >
                                    Show All Must-Do
                                </button>
                            </div>
                        </div>
                    </section>
                ) : (
                    <section className="flex items-center justify-between gap-4 rounded-3xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-900/60 dark:text-emerald-300">
                                <CheckCircle2 className="h-5 w-5" />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                                    All Must-Do Tasks Cleared!
                                </p>
                                <p className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                                    No overdue, rejected, or due-today tasks right now.
                                    {mustDoSummary.waiting > 0
                                        ? ` ${mustDoSummary.waiting} task(s) are currently waiting for approval.`
                                        : ''}
                                </p>
                            </div>
                        </div>
                    </section>
                )}

                {/* ── Category Tabs & Search ── */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-white p-1.5 shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
                        {[
                            { key: 'must_do', label: 'Must Do', highlight: tabCounts.must_do > 0 },
                            { key: 'all', label: 'All Open' },
                            { key: 'daily', label: 'Daily' },
                            { key: 'weekly', label: 'Weekly' },
                            { key: 'monthly', label: 'Monthly' },
                            { key: 'on_demand', label: 'On-Demand' },
                            { key: 'waiting', label: 'Waiting Approval' },
                        ].map((tab) => {
                            const active = activeTab === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => {
                                        setActiveTab(tab.key);
                                        setMustDoFilter('all');
                                    }}
                                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                                        active
                                            ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                                            active
                                                ? 'bg-white/20 text-white'
                                                : tab.highlight
                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300'
                                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                        }`}
                                    >
                                        {tabCounts[tab.key]}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="relative w-full lg:w-64">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search tasks or groups..."
                            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                    </div>
                </div>

                {/* ── Task List ── */}
                {visibleTasks.length === 0 ? (
                    <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
                        <CheckCircle2 className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
                        <p className="mt-3 text-sm font-bold text-slate-700 dark:text-slate-300">
                            No tasks in this view
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Try switching tabs or clearing your search filter.
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                        {visibleTasks.map((task) => {
                            const template = task.template || {};
                            const isQuickLoading = quickSubmittingId === task.id;

                            const borderTone = task.is_overdue
                                ? 'border-rose-200 dark:border-rose-900/60'
                                : task.is_rejected
                                ? 'border-orange-200 dark:border-orange-900/60'
                                : task.is_due_today
                                ? 'border-amber-200 dark:border-amber-900/60'
                                : 'border-slate-200 dark:border-slate-800';

                            return (
                                <article
                                    key={task.id}
                                    className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition hover:shadow-md dark:bg-slate-900 ${borderTone}`}
                                >
                                    <div className="space-y-3">
                                        {/* Top badges */}
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                    {template.group_name || 'No KPI Group'}
                                                </span>
                                                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                                    {String(task.period_type || '').replace(/_/g, ' ')}
                                                </span>
                                            </div>

                                            {/* Status pill */}
                                            {task.is_waiting_approval ? (
                                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                                    Waiting Approval
                                                </span>
                                            ) : task.is_rejected ? (
                                                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-800 dark:bg-orange-900/40 dark:text-orange-300">
                                                    Rejected
                                                </span>
                                            ) : task.is_overdue ? (
                                                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                                                    Overdue
                                                </span>
                                            ) : task.is_due_today ? (
                                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                                    Due Today
                                                </span>
                                            ) : (
                                                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                                                    Open
                                                </span>
                                            )}
                                        </div>

                                        {/* Title & Meta */}
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                                {template.title || 'Untitled Task'}
                                            </h3>
                                            {task.todo_task_text && (
                                                <p className="mt-1 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                                                    Todo: {task.todo_task_text}
                                                </p>
                                            )}
                                            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                                <span className="inline-flex items-center gap-1">
                                                    <Clock className="h-3.5 w-3.5" />
                                                    Due: <strong className="text-slate-700 dark:text-slate-200">{task.due_label}</strong>
                                                </span>
                                                {template.requires_images && (
                                                    <span>
                                                        Photos: <strong>{template.min_images}{template.max_images ? `–${template.max_images}` : '+'}</strong>
                                                    </span>
                                                )}
                                                {task.approvers?.first && (
                                                    <span>Approver: {task.approvers.first}</span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Rejection Reason */}
                                        {task.is_rejected && (task.latest_rejection_reason || task.failure_reason) && (
                                            <div className="rounded-xl border border-orange-200 bg-orange-50/80 px-3 py-2 text-xs text-orange-800 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-200">
                                                <span className="font-bold">Rejection note: </span>
                                                {task.latest_rejection_reason || task.failure_reason}
                                            </div>
                                        )}

                                        {/* Todo Blocker */}
                                        {!task.todo_closed && (
                                            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                                                <FileWarning className="h-4 w-4 shrink-0" />
                                                <span>Close the linked Todo task first before submitting.</span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Footer Actions */}
                                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                                        {task.can_direct_submit_no_evidence && (
                                            <button
                                                type="button"
                                                disabled={isQuickLoading}
                                                onClick={() => handleQuickSubmit(task, false)}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                                            >
                                                {isQuickLoading ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                ) : (
                                                    <Send className="h-3.5 w-3.5" />
                                                )}
                                                Quick Submit
                                            </button>
                                        )}

                                        {task.can_submit && (
                                            <button
                                                type="button"
                                                onClick={() => setModalState({ task, isResubmission: false })}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 cursor-pointer"
                                            >
                                                <Upload className="h-3.5 w-3.5" />
                                                {template.requires_images ? 'Submit Evidence' : 'Submit with Remark'}
                                            </button>
                                        )}

                                        {!task.can_submit && task.can_resubmit_overdue && (
                                            <button
                                                type="button"
                                                onClick={() => setModalState({ task, isResubmission: true })}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 cursor-pointer"
                                            >
                                                <RotateCcw className="h-3.5 w-3.5" />
                                                Resubmit Overdue (Admin)
                                            </button>
                                        )}

                                        {!task.can_submit && !task.can_resubmit_overdue && task.is_waiting_approval && (
                                            <span className="text-xs font-medium text-slate-400">
                                                Submitted • Pending review
                                            </span>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Submission Modal */}
            {modalState.task && (
                <TaskSubmissionModal
                    task={modalState.task}
                    isResubmission={modalState.isResubmission}
                    onClose={() => setModalState({ task: null, isResubmission: false })}
                />
            )}
        </KpiLayout>
    );
}
