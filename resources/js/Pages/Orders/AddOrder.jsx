import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import {
    ArrowLeft,
    Building2,
    Calendar,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Copy,
    Flag,
    GitBranch,
    Hash,
    ImagePlus,
    Loader2,
    Package,
    Plus,
    Quote,
    Search,
    ShieldCheck,
    Trash2,
    User,
    Users,
    X,
} from 'lucide-react';

function getPriorityFlagStyle(priority) {
    const raw = `${priority?.color || ''} ${priority?.name || ''}`.toLowerCase();
    if (raw.includes('red') || raw.includes('rose') || raw.includes('urgent') || raw.includes('high') || raw.includes('အရေးကြီး')) {
        return { icon: 'text-rose-500 fill-rose-500/20', badge: 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300' };
    }
    if (raw.includes('amber') || raw.includes('orange') || raw.includes('yellow') || raw.includes('medium') || raw.includes('အမြန်')) {
        return { icon: 'text-amber-500 fill-amber-500/20', badge: 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300' };
    }
    if (raw.includes('green') || raw.includes('emerald') || raw.includes('low')) {
        return { icon: 'text-emerald-500 fill-emerald-500/20', badge: 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300' };
    }
    return { icon: 'text-indigo-500 fill-indigo-500/20', badge: 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300' };
}

const ONE_MB = 1024 * 1024;
const TARGET_MAX_BYTES = 800 * 1024;

function formatFileSize(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
}

async function resizeImageIfNeeded(file) {
    if (!file || file.size < ONE_MB) {
        return { file, resized: false, originalSize: file?.size || 0 };
    }

    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = dataUrl;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    let scale = 1;
    const maxDim = 1920;
    if (img.width > maxDim || img.height > maxDim) {
        scale = Math.min(maxDim / img.width, maxDim / img.height);
    }

    let blob = null;
    for (let attempt = 0; attempt < 6; attempt++) {
        const w = Math.max(320, Math.round(img.width * scale));
        const h = Math.max(320, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        for (let q = 0.85; q >= 0.45; q -= 0.1) {
            blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
            if (blob && blob.size <= TARGET_MAX_BYTES) {
                break;
            }
        }
        if (blob && blob.size <= TARGET_MAX_BYTES) {
            break;
        }
        scale *= 0.8;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '');
    const resizedFile = new File([blob], `${baseName}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
    });

    return { file: resizedFile, resized: true, originalSize: file.size };
}

function calcMyanmarWeight(gramWeight) {
    const num = parseFloat(gramWeight);
    if (!gramWeight || Number.isNaN(num) || num <= 0) return '';
    const kyat = num * (1 / 16.606);
    const answerKyat = Math.floor(kyat);
    const pae = (kyat - answerKyat) * 16;
    const answerPae = Math.floor(pae);
    const yawe = (pae - answerPae) * 8;
    const answerYawe = yawe.toFixed(2);
    if (answerKyat > 0) return `${answerKyat} ကျပ် ${answerPae} ပဲ ${answerYawe} ရွေး`;
    if (answerPae > 0) return `${answerPae} ပဲ ${answerYawe} ရွေး`;
    return `${answerYawe} ရွေး`;
}

function createEmptyLine() {
    return {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        product_id: '',
        product: null,
        product_detail: '',
        counter_stock: 0,
        sell_rate: 0,
        weight_min: '',
        weight_max: '',
        size_min: '',
        size_max: '',
        requested_qty: 1,
        note: '',
    };
}

function useAnchoredDropdown(open, triggerRef, popupRef, onClose, minWidth = 240, maxHeight = 320) {
    const [coords, setCoords] = useState(null);

    const updatePosition = useCallback(() => {
        if (!triggerRef.current) return;
        const zoom = parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
        const rect = triggerRef.current.getBoundingClientRect();

        const rectLeft = rect.left / zoom;
        const rectTop = rect.top / zoom;
        const rectBottom = rect.bottom / zoom;
        const rectWidth = rect.width / zoom;
        const vw = window.innerWidth / zoom;
        const vh = window.innerHeight / zoom;

        const spaceBelow = vh - rectBottom;
        const openUp = spaceBelow < Math.min(maxHeight, 240) && rectTop > spaceBelow;
        const width = Math.max(rectWidth, minWidth);
        const left = Math.min(rectLeft, Math.max(8, vw - width - 8));

        setCoords({
            position: 'fixed',
            left,
            width,
            top: openUp ? undefined : rectBottom + 4,
            bottom: openUp ? vh - rectTop + 4 : undefined,
            zIndex: 1500,
        });
    }, [triggerRef, minWidth, maxHeight]);

    useEffect(() => {
        if (!open) return;
        updatePosition();

        const handleOutside = (e) => {
            if (
                triggerRef.current?.contains(e.target) ||
                popupRef.current?.contains(e.target)
            ) {
                return;
            }
            onClose();
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') onClose();
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKey);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKey);
        };
    }, [open, updatePosition, triggerRef, popupRef, onClose]);

    return coords;
}

function ProductPicker({ initialProducts, value, selectedProduct, onChange }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [remoteResults, setRemoteResults] = useState(null);
    const [searching, setSearching] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const close = useCallback(() => setOpen(false), []);
    const coords = useAnchoredDropdown(open, triggerRef, popupRef, close, 320, 320);

    useEffect(() => {
        if (!open) return;
        const trimmed = query.trim();
        if (!trimmed) {
            setRemoteResults(null);
            return;
        }
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const res = await axios.get('/order/products/search', { params: { q: trimmed } });
                setRemoteResults(res.data?.products || []);
            } catch {
                // fallback to client filter
            } finally {
                setSearching(false);
            }
        }, 200);
        return () => clearTimeout(timer);
    }, [query, open]);

    const options = useMemo(() => {
        if (remoteResults !== null) return remoteResults;
        const q = query.trim().toLowerCase();
        if (!q) return initialProducts.slice(0, 60);
        return initialProducts
            .filter(
                (p) =>
                    String(p.length || '').toLowerCase().includes(q) ||
                    String(p.odoo_reference || '').toLowerCase().includes(q) ||
                    String(p.product_name || '').toLowerCase().includes(q)
            )
            .slice(0, 60);
    }, [initialProducts, remoteResults, query]);

    const selected =
        selectedProduct ||
        initialProducts.find((p) => String(p.id) === String(value)) ||
        null;

    return (
        <div className="min-w-[230px]">
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="w-full h-9 flex items-center justify-between gap-2 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-left hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
                <span className="flex items-center gap-2 truncate">
                    {selected?.image_path ? (
                        <img
                            src={`/storage/${selected.image_path}`}
                            alt=""
                            className="w-6 h-6 rounded object-cover shrink-0 border border-slate-200"
                        />
                    ) : (
                        <Package className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    {selected ? (
                        <span className="truncate font-medium text-slate-900 dark:text-white">
                            {selected.length && (
                                <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                    {selected.length}
                                </span>
                            )}
                            {selected.odoo_reference && (
                                <span className="text-indigo-600 dark:text-indigo-400 font-bold mr-1">
                                    [{selected.odoo_reference}]
                                </span>
                            )}
                            {selected.product_name}
                        </span>
                    ) : (
                        <span className="text-slate-400">Pick Product (Odoo Ref)...</span>
                    )}
                </span>
            </button>

            {open && coords && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          ref={popupRef}
                          style={coords}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-2"
                      >
                          <div className="relative mb-2">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                              <input
                                  type="text"
                                  autoFocus
                                  value={query}
                                  onChange={(e) => setQuery(e.target.value)}
                                  placeholder="Search length, Odoo ref or product name..."
                                  className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                              {searching && (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 absolute right-2.5 top-2.5" />
                              )}
                          </div>
                          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                              {options.map((p) => (
                                  <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => {
                                          onChange(p);
                                          setOpen(false);
                                          setQuery('');
                                      }}
                                      className="w-full flex items-center gap-2.5 px-2 py-2 text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg"
                                  >
                                      {p.image_path ? (
                                          <img
                                              src={`/storage/${p.image_path}`}
                                              alt=""
                                              className="w-8 h-8 rounded object-cover shrink-0 border border-slate-200"
                                          />
                                      ) : (
                                          <div className="w-8 h-8 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                              <Package className="w-3.5 h-3.5 text-slate-400" />
                                          </div>
                                      )}
                                      <div className="min-w-0 flex-1">
                                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                                              {p.length && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                                      {p.length}
                                                  </span>
                                              )}
                                              {p.odoo_reference && (
                                                  <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                                      [{p.odoo_reference}]
                                                  </span>
                                              )}
                                              {p.product_name}
                                          </div>
                                          <div className="text-[10px] text-slate-400 truncate">
                                              {p.category || 'Uncategorized'} · {p.gold_type || '-'}
                                          </div>
                                      </div>
                                  </button>
                              ))}
                              {options.length === 0 && (
                                  <div className="py-5 text-center text-xs text-slate-400">No matching products</div>
                              )}
                          </div>
                      </div>,
                      document.body
                  )
                : null}
        </div>
    );
}

function ProductDetailCombobox({ options = [], value, onChange }) {
    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);

    const trimmed = String(value || '').trim();
    const exists = options.some((o) => String(o).toLowerCase() === trimmed.toLowerCase());
    const filtered = options.filter(
        (o) => !trimmed || String(o).toLowerCase().includes(trimmed.toLowerCase())
    );
    const shouldShow = open && (filtered.length > 0 || (trimmed !== '' && !exists));

    const close = useCallback(() => setOpen(false), []);
    const coords = useAnchoredDropdown(shouldShow, triggerRef, popupRef, close, 220, 220);

    return (
        <div className="min-w-[160px]">
            <input
                ref={triggerRef}
                type="text"
                value={value}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                    onChange(e.target.value);
                    setOpen(true);
                }}
                placeholder="Select or add detail..."
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />

            {shouldShow && coords && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          ref={popupRef}
                          style={coords}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl max-h-48 overflow-y-auto p-1"
                      >
                          {filtered.map((opt, i) => (
                              <button
                                  key={i}
                                  type="button"
                                  onMouseDown={(e) => {
                                      e.preventDefault();
                                      onChange(opt);
                                      setOpen(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-xs rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-800 dark:text-slate-200"
                              >
                                  {opt}
                              </button>
                          ))}
                          {trimmed !== '' && !exists && (
                              <button
                                  type="button"
                                  onMouseDown={(e) => {
                                      e.preventDefault();
                                      onChange(trimmed);
                                      setOpen(false);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                              >
                                  + Add &ldquo;{trimmed}&rdquo;
                              </button>
                          )}
                      </div>,
                      document.body
                  )
                : null}
        </div>
    );
}

export default function AddOrder({
    priorities = [],
    grades = [],
    products = [],
    userBranch = null,
    orderByName = '',
    orderDate = '',
    orderNumberPreview = null,
    userDepartmentId = '',
    effectiveTodoRules = [],
}) {
    const { auth = {} } = usePage().props;
    const currentUserName = auth?.user?.name || orderByName || '-';
    const [priorityId, setPriorityId] = useState(priorities[0]?.id || '');
    const [gradeId, setGradeId] = useState(grades[0]?.id || '');
    const departmentId = userDepartmentId || '';
    const [note, setNote] = useState('');
    const [images, setImages] = useState([]); // [{ id, file, previewUrl, resized, originalSize }]
    const [processingImages, setProcessingImages] = useState(false);
    const [lines, setLines] = useState([createEmptyLine()]);
    const [submitting, setSubmitting] = useState(false);
    const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
    const [previewIndex, setPreviewIndex] = useState(null);

    useEffect(() => {
        if (previewIndex === null) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setPreviewIndex(null);
            if (e.key === 'ArrowRight' && images.length > 1) {
                setPreviewIndex((i) => (i + 1) % images.length);
            }
            if (e.key === 'ArrowLeft' && images.length > 1) {
                setPreviewIndex((i) => (i - 1 + images.length) % images.length);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [previewIndex, images.length]);

    useEffect(() => {
        return () => {
            images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
        };
    }, []);

    const selectedPriority = useMemo(
        () => priorities.find((p) => String(p.id) === String(priorityId)) || priorities[0] || null,
        [priorities, priorityId]
    );
    const priorityFlag = getPriorityFlagStyle(selectedPriority);

    const updateLine = (key, patch) => {
        setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    };

    const addLine = () => setLines((prev) => [...prev, createEmptyLine()]);

    const duplicateLine = (line) => {
        setLines((prev) => [
            ...prev,
            {
                ...line,
                key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            },
        ]);
    };

    const removeLine = (key) => {
        setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
    };

    const incompleteLineCount = useMemo(() => {
        return lines.filter((l) => {
            const minW = parseFloat(l.weight_min);
            const maxW = parseFloat(l.weight_max);
            const hasProduct = Boolean(l.product_id);
            const hasCounterStock = l.counter_stock !== '' && l.counter_stock !== null && Number(l.counter_stock) >= 0;
            const hasSellRate = l.sell_rate !== '' && l.sell_rate !== null && Number(l.sell_rate) >= 0;
            const hasValidWeight =
                l.weight_min !== '' &&
                l.weight_max !== '' &&
                !Number.isNaN(minW) &&
                !Number.isNaN(maxW) &&
                minW >= 0 &&
                maxW >= minW;
            const hasValidQty = Number(l.requested_qty) >= 1;

            return !(hasProduct && hasCounterStock && hasSellRate && hasValidWeight && hasValidQty);
        }).length;
    }, [lines]);

    const completeLineCount = Math.max(0, lines.length - incompleteLineCount);
    const canSubmit = Boolean(priorityId) && lines.length > 0 && incompleteLineCount === 0;

    const handleImagesSelected = async (e) => {
        const picked = Array.from(e.target.files || []);
        e.target.value = '';
        if (picked.length === 0) return;

        if (completeLineCount <= 0) {
            toast.error('Complete at least 1 order line before uploading reference photos.');
            return;
        }

        const remainingSlots = Math.max(0, completeLineCount - images.length);
        if (remainingSlots <= 0) {
            toast.error(`Maximum ${completeLineCount} photo(s) allowed (1 per completed order line).`);
            return;
        }

        const toProcess = picked.slice(0, remainingSlots);
        if (picked.length > remainingSlots) {
            toast(`Only ${remainingSlots} more photo(s) can be added (limit: ${completeLineCount}).`, {
                icon: '⚠️',
            });
        }

        setProcessingImages(true);
        try {
            const processed = [];
            for (const rawFile of toProcess) {
                const { file, resized, originalSize } = await resizeImageIfNeeded(rawFile);
                processed.push({
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    file,
                    previewUrl: URL.createObjectURL(file),
                    resized,
                    originalSize,
                });
            }
            setImages((prev) => [...prev, ...processed]);
        } catch {
            toast.error('Failed to process one or more selected images.');
        } finally {
            setProcessingImages(false);
        }
    };

    const removeImage = (id) => {
        setImages((prev) => {
            const target = prev.find((i) => i.id === id);
            if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
            return prev.filter((i) => i.id !== id);
        });
    };

    const totals = useMemo(() => {
        let totalQty = 0;
        let totalGrams = 0;
        lines.forEach((l) => {
            const qty = Math.max(0, Number(l.requested_qty || 0));
            const minW = parseFloat(l.weight_min);
            const maxW = parseFloat(l.weight_max);
            totalQty += qty;
            if (!Number.isNaN(minW) && !Number.isNaN(maxW)) {
                totalGrams += ((minW + maxW) / 2) * qty;
            }
        });
        return {
            lineCount: lines.length,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
        };
    }, [lines]);

    const handleSubmit = async (e) => {
        if (e) e.preventDefault();

        // Client-side guard before sending
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i];
            if (!l.product_id) {
                toast.error(`Line #${i + 1}: Please select a product.`);
                return;
            }
            if (l.weight_min === '' || l.weight_max === '') {
                toast.error(`Line #${i + 1}: Weight range (min and max) is required.`);
                return;
            }
            if (parseFloat(l.weight_max) < parseFloat(l.weight_min)) {
                toast.error(`Line #${i + 1}: Weight max must be greater than or equal to weight min.`);
                return;
            }
        }

        setSubmitting(true);
        try {
            const formData = new FormData();
            formData.append('priority_id', priorityId);
            if (gradeId) formData.append('grade_id', gradeId);
            if (departmentId) formData.append('department_id', departmentId);
            formData.append('note', note);
            images.slice(0, completeLineCount).forEach((img) => {
                formData.append('productImgs[]', img.file);
            });

            lines.forEach((line, idx) => {
                formData.append(`lines[${idx}][product_id]`, line.product_id);
                formData.append(`lines[${idx}][product_detail]`, line.product_detail || '');
                formData.append(`lines[${idx}][counter_stock]`, line.counter_stock ?? 0);
                formData.append(`lines[${idx}][sell_rate]`, line.sell_rate ?? 0);
                formData.append(`lines[${idx}][weight_min]`, line.weight_min);
                formData.append(`lines[${idx}][weight_max]`, line.weight_max);
                if (line.size_min) formData.append(`lines[${idx}][size_min]`, line.size_min);
                if (line.size_max) formData.append(`lines[${idx}][size_max]`, line.size_max);
                formData.append(`lines[${idx}][requested_qty]`, line.requested_qty);
                if (line.note) formData.append(`lines[${idx}][note]`, line.note);
            });

            const res = await axios.post('/order/add-order', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });

            toast.success(
                res.data?.spawned_todo_count
                    ? `Order #${res.data.order_id} created (${res.data.spawned_todo_count} Todo(s) triggered)!`
                    : `Order #${res.data.order_id} created!`
            );
            router.visit(res.data?.detail_url || `/order/orders/${res.data.order_id}`);
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to create order.';
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AppLayout
            title="New Product Order"
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        Create Product Order
                    </h1>
                    <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Branch: <strong>{userBranch?.name || 'Unassigned'}</strong> · One order form supports multiple
                        product order lines.
                    </p>
                </div>
            }
            actions={
                <>
                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Order List"
                        aria-label="Order List"
                        leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                        onClick={() => router.visit('/order/list')}
                    >
                        Order List
                    </AppButton>
                    <AppButton
                        variant={effectiveTodoRules.length > 0 ? 'primary' : 'outline'}
                        size="sm"
                        iconOnlyOnMobile
                        title="Effective Todo Rules"
                        aria-label="Effective Todo Rules"
                        leftIcon={
                            <span className="relative inline-flex items-center">
                                <GitBranch className="w-3.5 h-3.5" />
                                {effectiveTodoRules.length > 0 && (
                                    <span className="sm:hidden -top-1.5 -right-1.5 absolute h-3.5 min-w-[14px] rounded-full bg-white text-indigo-700 text-[9px] font-bold flex items-center justify-center px-0.5 leading-none">
                                        {effectiveTodoRules.length}
                                    </span>
                                )}
                            </span>
                        }
                        onClick={() => setRulesDrawerOpen(true)}
                    >
                        Todo Rules
                        <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none">
                            {effectiveTodoRules.length}
                        </span>
                    </AppButton>
                </>
            }
            footer={
                <div className="flex flex-wrap items-center justify-between gap-4 text-xs tabular-nums">
                    <div className="flex flex-wrap items-center gap-6">
                        <div>
                            <span className="text-slate-500">Order Lines: </span>
                            <strong className="text-sm text-slate-900 dark:text-white">{totals.lineCount}</strong>
                        </div>
                        <div>
                            <span className="text-slate-500">Total Qty: </span>
                            <strong className="text-sm text-slate-900 dark:text-white">{totals.totalQty}</strong>
                        </div>
                        <div>
                            <span className="text-slate-500">Est. Total Grams: </span>
                            <strong className="text-sm text-amber-700 dark:text-amber-300">
                                {totals.totalGrams.toLocaleString()} g
                            </strong>
                            {totals.totalGrams > 0 && (
                                <span className="ml-2 text-[11px] text-indigo-600 dark:text-indigo-400">
                                    ({calcMyanmarWeight(totals.totalGrams)})
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        {incompleteLineCount > 0 && (
                            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                {incompleteLineCount} incomplete line{incompleteLineCount > 1 ? 's' : ''}
                            </span>
                        )}
                        <AppButton
                            variant="primary"
                            size="md"
                            disabled={submitting || !canSubmit}
                            title={!canSubmit ? 'Complete all required fields on every order line first' : undefined}
                            leftIcon={<CheckCircle2 className="w-4 h-4" />}
                            onClick={handleSubmit}
                        >
                            {submitting ? 'Creating Order...' : 'Create Order (Draft)'}
                        </AppButton>
                    </div>
                </div>
            }
        >
            <form onSubmit={handleSubmit} className="space-y-5">
                {/* Redesigned Top Voucher Info Card */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
                    {/* Meta Info Strip: Order Number, Branch, Order By, Order Date */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-stone-100 dark:border-slate-800">
                        <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                                <Hash className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[11px] font-medium text-slate-400">Order Number</div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <span className="text-sm font-bold tracking-tight text-indigo-700 dark:text-indigo-300 tabular-nums">
                                        {orderNumberPreview || 'Auto-generated'}
                                    </span>
                                    <span
                                        title="Final sequence number is locked when the order is saved"
                                        className="rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                                    >
                                        Est.
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                <Building2 className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[11px] font-medium text-slate-400">Branch</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                                    {userBranch?.name || 'Unassigned'}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                <User className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[11px] font-medium text-slate-400">Order By</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                                    {currentUserName}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                <Calendar className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[11px] font-medium text-slate-400">Order Date</div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                                    {orderDate || new Date().toISOString().slice(0, 10)}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Editable Order Attributes: Grade & Priority (with Flag icon) */}
                    <div className="flex flex-wrap items-end gap-5">
                        <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                Grade *
                            </label>
                            <select
                                required
                                value={gradeId}
                                onChange={(e) => setGradeId(e.target.value)}
                                className="w-48 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            >
                                <option value="">Select Grade...</option>
                                {grades.map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                Priority *
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {priorities.map((p) => {
                                    const active = String(p.id) === String(priorityId);
                                    const st = getPriorityFlagStyle(p);
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => setPriorityId(p.id)}
                                            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold transition ${
                                                active
                                                    ? `${st.badge} ring-2 ring-offset-1 ring-indigo-500/20`
                                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                                            }`}
                                        >
                                            <Flag className={`h-3.5 w-3.5 ${st.icon}`} />
                                            <span>{p.name}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Multi-Line Order Items Table */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-visible">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <div>
                            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                                Order Lines ({lines.length})
                            </h2>
                            <p className="text-[11px] text-slate-500">
                                Weight range is required; size range is optional. New product details are saved
                                automatically to the product.
                            </p>
                        </div>
                        <AppButton
                            variant="outline"
                            size="sm"
                            leftIcon={<Plus className="w-3.5 h-3.5" />}
                            onClick={addLine}
                        >
                            Add Order Line
                        </AppButton>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                            <thead className="bg-slate-50/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                <tr>
                                    <th className="px-3 py-2.5 text-left font-semibold w-10">#</th>
                                    <th className="px-3 py-2.5 text-left font-semibold">Product (Odoo Ref) *</th>
                                    <th className="px-3 py-2.5 text-left font-semibold">Detail (JSON)</th>
                                    <th className="px-2 py-2.5 text-center font-semibold w-24">Counter Stock *</th>
                                    <th className="px-2 py-2.5 text-center font-semibold w-24">Sale / Mo *</th>
                                    <th className="px-2 py-2.5 text-left font-semibold">Weight Min – Max (g) *</th>
                                    <th className="px-2 py-2.5 text-left font-semibold">Size Min – Max</th>
                                    <th className="px-2 py-2.5 text-center font-semibold w-20">Qty *</th>
                                    <th className="px-2 py-2.5 text-right font-semibold w-24">Est. Grams</th>
                                    <th className="px-3 py-2.5 text-right font-semibold w-20">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {lines.map((line, idx) => {
                                    const detailOptions = Array.isArray(line.product?.details)
                                        ? line.product.details
                                        : [];
                                    const minW = parseFloat(line.weight_min);
                                    const maxW = parseFloat(line.weight_max);
                                    const lineEstGrams =
                                        !Number.isNaN(minW) && !Number.isNaN(maxW)
                                            ? Math.round(((minW + maxW) / 2) * Number(line.requested_qty || 0) * 1000) /
                                              1000
                                            : 0;

                                    return (
                                        <tr
                                            key={line.key}
                                            className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 align-top"
                                        >
                                            <td className="px-3 py-3 font-semibold text-slate-400 tabular-nums">
                                                {idx + 1}
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <ProductPicker
                                                    initialProducts={products}
                                                    value={line.product_id}
                                                    selectedProduct={line.product}
                                                    onChange={(p) =>
                                                        updateLine(line.key, {
                                                            product_id: p.id,
                                                            product: p,
                                                            product_detail: '',
                                                        })
                                                    }
                                                />
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <ProductDetailCombobox
                                                    options={detailOptions}
                                                    value={line.product_detail}
                                                    onChange={(val) => updateLine(line.key, { product_detail: val })}
                                                />
                                            </td>
                                            <td className="px-2 py-2.5">
                                                <input
                                                    type="number"
                                                    min={0}
                                                    required
                                                    value={line.counter_stock}
                                                    onChange={(e) =>
                                                        updateLine(line.key, { counter_stock: e.target.value })
                                                    }
                                                    className="w-20 h-9 px-2 text-center text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                />
                                            </td>
                                            <td className="px-2 py-2.5">
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min={0}
                                                    required
                                                    value={line.sell_rate}
                                                    onChange={(e) =>
                                                        updateLine(line.key, { sell_rate: e.target.value })
                                                    }
                                                    className="w-20 h-9 px-2 text-center text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                />
                                            </td>
                                            <td className="px-2 py-2.5">
                                                <div className="flex items-center gap-1.5">
                                                    <input
                                                        type="number"
                                                        step="0.001"
                                                        min={0}
                                                        required
                                                        placeholder="Min"
                                                        value={line.weight_min}
                                                        onChange={(e) =>
                                                            updateLine(line.key, { weight_min: e.target.value })
                                                        }
                                                        className="w-20 h-9 px-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                    />
                                                    <span className="text-slate-400">–</span>
                                                    <input
                                                        type="number"
                                                        step="0.001"
                                                        min={0}
                                                        required
                                                        placeholder="Max"
                                                        value={line.weight_max}
                                                        onChange={(e) =>
                                                            updateLine(line.key, { weight_max: e.target.value })
                                                        }
                                                        className="w-20 h-9 px-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                    />
                                                </div>
                                                {(line.weight_min || line.weight_max) && (
                                                    <div className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-1 truncate max-w-[180px]">
                                                        {calcMyanmarWeight(line.weight_min || line.weight_max)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-2 py-2.5">
                                                <div className="flex items-center gap-1.5">
                                                    <input
                                                        type="text"
                                                        placeholder="Min"
                                                        value={line.size_min}
                                                        onChange={(e) =>
                                                            updateLine(line.key, { size_min: e.target.value })
                                                        }
                                                        className="w-16 h-9 px-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                                    />
                                                    <span className="text-slate-400">–</span>
                                                    <input
                                                        type="text"
                                                        placeholder="Max"
                                                        value={line.size_max}
                                                        onChange={(e) =>
                                                            updateLine(line.key, { size_max: e.target.value })
                                                        }
                                                        className="w-16 h-9 px-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                                    />
                                                </div>
                                            </td>
                                            <td className="px-2 py-2.5">
                                                <input
                                                    type="number"
                                                    min={1}
                                                    required
                                                    value={line.requested_qty}
                                                    onChange={(e) =>
                                                        updateLine(line.key, { requested_qty: e.target.value })
                                                    }
                                                    className="w-16 h-9 px-2 text-center text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                                                />
                                            </td>
                                            <td className="px-2 py-3 text-right font-semibold tabular-nums text-amber-700 dark:text-amber-300 whitespace-nowrap">
                                                {lineEstGrams > 0 ? `${lineEstGrams.toLocaleString()} g` : '—'}
                                            </td>
                                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        title="Duplicate line"
                                                        onClick={() => duplicateLine(line)}
                                                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                                    >
                                                        <Copy className="w-3.5 h-3.5" />
                                                    </button>
                                                    {lines.length > 1 && (
                                                        <button
                                                            type="button"
                                                            title="Remove line"
                                                            onClick={() => removeLine(line.key)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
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

                    <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                        <button
                            type="button"
                            onClick={addLine}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            Add another product line
                        </button>
                    </div>
                </div>

                {/* Separate Quote-Style Order Note & Multi Reference Photos */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
                        <div className="flex items-start gap-3 border-l-4 border-amber-400/90 dark:border-amber-500/80 pl-4">
                            <Quote className="h-5 w-5 text-amber-500/80 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                    Order Note / Remark
                                </label>
                                <textarea
                                    rows={3}
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    placeholder="Write any special instructions, goldsmith preferences, or delivery notes for this order..."
                                    className="w-full resize-none border-0 bg-transparent p-0 text-sm italic text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0 focus:outline-none"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="lg:col-span-5 rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                    Reference Photos
                                </div>
                                <div className="text-[11px] text-slate-400">
                                    Max {completeLineCount} photo{completeLineCount === 1 ? '' : 's'} (1 per completed
                                    line) · ≥1 MB auto-resized under 800 KB
                                </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                                {images.length} / {completeLineCount}
                            </span>
                        </div>

                        <label
                            className={`flex items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-3 text-xs font-medium transition ${
                                completeLineCount === 0 || images.length >= completeLineCount || processingImages
                                    ? 'border-slate-200 dark:border-slate-800 text-slate-400 bg-slate-50/60 dark:bg-slate-800/30 cursor-not-allowed'
                                    : 'border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50 cursor-pointer'
                            }`}
                        >
                            {processingImages ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Resizing images...</span>
                                </>
                            ) : (
                                <>
                                    <ImagePlus className="w-4 h-4" />
                                    <span>
                                        {completeLineCount === 0
                                            ? 'Complete an order line to upload photos'
                                            : images.length >= completeLineCount
                                            ? 'Photo limit reached'
                                            : 'Select reference photos (multiple)'}
                                    </span>
                                </>
                            )}
                            <input
                                type="file"
                                multiple
                                accept="image/*"
                                disabled={completeLineCount === 0 || images.length >= completeLineCount || processingImages}
                                className="hidden"
                                onChange={handleImagesSelected}
                            />
                        </label>

                        {images.length > 0 && (
                            <div className="flex flex-wrap gap-2.5 pt-1">
                                {images.map((img, idx) => (
                                    <div
                                        key={img.id}
                                        className="group relative w-20 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 overflow-hidden"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setPreviewIndex(idx)}
                                            className="block w-20 h-20 focus:outline-none"
                                            title="Click to preview image"
                                        >
                                            <img
                                                src={img.previewUrl}
                                                alt={img.file.name}
                                                className="w-20 h-20 object-cover transition-transform duration-200 group-hover:scale-105 cursor-zoom-in"
                                            />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (previewIndex === idx) setPreviewIndex(null);
                                                removeImage(img.id);
                                            }}
                                            aria-label="Remove photo"
                                            className="absolute top-1 right-1 rounded-full bg-black/65 p-0.5 text-white hover:bg-rose-600 transition"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                        <div
                                            title={
                                                img.resized
                                                    ? `Resized from ${formatFileSize(img.originalSize)} to ${formatFileSize(img.file.size)}`
                                                    : formatFileSize(img.file.size)
                                            }
                                            className="px-1 py-0.5 text-[9px] text-center truncate bg-white/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 tabular-nums"
                                        >
                                            {formatFileSize(img.file.size)}
                                            {img.resized ? ' ✓' : ''}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </form>

            {/* Right Slide-Over Drawer: Effective Todo Rules & Trigger Recipients */}
            <div
                aria-hidden={!rulesDrawerOpen}
                onClick={() => setRulesDrawerOpen(false)}
                className={`fixed inset-0 z-[1400] bg-stone-900/25 backdrop-blur-[3px] transition-opacity duration-300 ease-out ${
                    rulesDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
            />
            <aside
                aria-hidden={!rulesDrawerOpen}
                className={`fixed top-0 right-0 bottom-0 z-[1410] w-full max-w-md bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200/90 dark:border-slate-800 shadow-2xl flex flex-col transition-transform duration-300 ease-out ${
                    rulesDrawerOpen ? 'translate-x-0' : 'translate-x-full'
                }`}
            >
                <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <GitBranch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                Effective Todo Rules
                            </h2>
                            <p className="text-[11px] text-slate-500">
                                Triggered automatically when this Draft order is created
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setRulesDrawerOpen(false)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-black/5 dark:hover:bg-slate-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                    {effectiveTodoRules.length > 0 ? (
                        effectiveTodoRules.map((rule) => (
                            <div
                                key={rule.id}
                                className="rounded-xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-800/60 p-4 shadow-xs space-y-3"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                                            {rule.name}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                {rule.department_name}
                                            </span>
                                            {rule.assignees.length > 1 && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                                                    {rule.completion_logic}
                                                </span>
                                            )}
                                            {rule.target_status_name && (
                                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                                    → {rule.target_status_name}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <span
                                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                            rule.allow_skip_approval
                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        }`}
                                    >
                                        {rule.allow_skip_approval ? 'Skip OK' : 'Approval Req.'}
                                    </span>
                                </div>

                                {rule.sla_hours && (
                                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                                        <span>Due Time SLA: {rule.sla_hours} hour(s)</span>
                                    </div>
                                )}

                                <div className="space-y-1.5 pt-2 border-t border-stone-100 dark:border-slate-700/60">
                                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                        <Users className="w-3.5 h-3.5 text-indigo-500" />
                                        Will trigger Todo to ({rule.assignees.length}):
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {rule.assignees.length > 0 ? (
                                            rule.assignees.map((u) => (
                                                <span
                                                    key={u.id}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200"
                                                >
                                                    <span>{u.name}</span>
                                                    {u.position && (
                                                        <span className="text-[10px] font-normal text-slate-500">
                                                            · {u.position}
                                                        </span>
                                                    )}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-[11px] text-rose-600">
                                                No active users matched this scope
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {rule.approvers.length > 0 && (
                                    <div className="space-y-1.5 pt-2 border-t border-stone-100 dark:border-slate-700/60">
                                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                                            Approver ({rule.approvers.length}):
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {rule.approvers.map((a) => (
                                                <span
                                                    key={a.id}
                                                    className="px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                                                >
                                                    {a.name}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {rule.editable_fields?.length > 0 && (
                                    <div className="text-[11px] text-slate-500 pt-1">
                                        Editable fields:{' '}
                                        <span className="font-medium text-slate-700 dark:text-slate-300">
                                            {rule.editable_fields.join(', ')}
                                        </span>
                                    </div>
                                )}
                            </div>
                        ))
                    ) : (
                        <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/50 p-4 text-xs text-slate-500 dark:text-slate-400">
                            No active Draft Todo rule matches your department. Creating this order will save it as Draft
                            without auto-assigning a Todo.
                        </div>
                    )}
                </div>

                <div className="px-5 py-3.5 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between">
                    <Link
                        href="/todo/rules"
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                        Manage Todo Rules →
                    </Link>
                    <AppButton variant="outline" size="sm" onClick={() => setRulesDrawerOpen(false)}>
                        Close
                    </AppButton>
                </div>
            </aside>

            {/* Full-Size Image Preview Modal */}
            {previewIndex !== null && images[previewIndex] && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={() => setPreviewIndex(null)}
                    className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="relative max-w-4xl w-full flex flex-col items-center gap-3"
                    >
                        <div className="w-full flex items-center justify-between text-white text-xs px-1">
                            <div className="truncate font-medium">
                                {images[previewIndex].file.name}
                                <span className="ml-2 text-white/70 tabular-nums">
                                    ({formatFileSize(images[previewIndex].file.size)}
                                    {images[previewIndex].resized
                                        ? ` · resized from ${formatFileSize(images[previewIndex].originalSize)}`
                                        : ''}
                                    )
                                </span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                                {images.length > 1 && (
                                    <span className="text-white/70 tabular-nums">
                                        {previewIndex + 1} / {images.length}
                                    </span>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setPreviewIndex(null)}
                                    aria-label="Close preview"
                                    className="rounded-full bg-white/15 hover:bg-white/25 p-1.5 text-white transition"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <div className="relative flex items-center justify-center w-full">
                            {images.length > 1 && (
                                <button
                                    type="button"
                                    aria-label="Previous image"
                                    onClick={() =>
                                        setPreviewIndex((i) => (i - 1 + images.length) % images.length)
                                    }
                                    className="absolute left-2 z-10 rounded-full bg-black/50 hover:bg-black/75 p-2 text-white transition"
                                >
                                    <ChevronLeft className="w-5 h-5" />
                                </button>
                            )}

                            <img
                                src={images[previewIndex].previewUrl}
                                alt={images[previewIndex].file.name}
                                className="max-h-[80vh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/10"
                            />

                            {images.length > 1 && (
                                <button
                                    type="button"
                                    aria-label="Next image"
                                    onClick={() => setPreviewIndex((i) => (i + 1) % images.length)}
                                    className="absolute right-2 z-10 rounded-full bg-black/50 hover:bg-black/75 p-2 text-white transition"
                                >
                                    <ChevronRight className="w-5 h-5" />
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </AppLayout>
    );
}
