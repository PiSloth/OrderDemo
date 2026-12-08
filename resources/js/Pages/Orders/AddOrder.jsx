import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import AsideLayout from '../../Layouts/AsideLayout';
import {
    AlertTriangle,
    CheckCircle2,
    ChevronDown,
    ExternalLink,
    ImagePlus,
    RefreshCw,
    Search,
    X,
} from 'lucide-react';

function calcMyanmarWeight(gramWeight) {
    const num = parseFloat(gramWeight);
    if (!gramWeight || Number.isNaN(num) || num <= 0) return '';

    const kyat = num * (1 / 16.606);
    const answerKyat = Math.floor(kyat);
    const pae = (kyat - answerKyat) * 16;
    const answerPae = Math.floor(pae);
    const yawe = (pae - answerPae) * 8;
    const answerYawe = yawe.toFixed(2);

    if (answerKyat > 0) {
        return `${answerKyat} ကျပ် ${answerPae} ပဲ ${answerYawe} ရွေး`;
    }
    if (answerPae > 0) {
        return `${answerPae} ပဲ ${answerYawe} ရွေး`;
    }
    return `${answerYawe} ရွေး`;
}

function SearchableSelect({ label, placeholder, options = [], value, onChange, error }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const wrapperRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        const handleOutside = (e) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    useEffect(() => {
        if (open) {
            setTimeout(() => inputRef.current?.focus(), 0);
        } else {
            setQuery('');
        }
    }, [open]);

    const selected = useMemo(
        () => options.find((opt) => String(opt.id) === String(value)) || null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => String(opt.name).toLowerCase().includes(q));
    }, [options, query]);

    return (
        <div ref={wrapperRef} className="relative">
            {label && (
                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                    {label}
                </label>
            )}
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm rounded-xl border bg-slate-50 dark:bg-slate-800 text-left transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    error
                        ? 'border-red-400 dark:border-red-500'
                        : 'border-slate-300 dark:border-slate-600'
                }`}
            >
                <span
                    className={`truncate ${
                        selected
                            ? 'text-slate-900 dark:text-white font-medium'
                            : 'text-slate-400 dark:text-slate-400'
                    }`}
                >
                    {selected ? selected.name : placeholder}
                </span>
                <span className="flex items-center gap-1 shrink-0">
                    {selected && (
                        <span
                            role="button"
                            tabIndex={-1}
                            onClick={(e) => {
                                e.stopPropagation();
                                onChange('');
                            }}
                            className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                            title="Clear selection"
                        >
                            <X className="w-3.5 h-3.5" />
                        </span>
                    )}
                    <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform ${
                            open ? 'rotate-180' : ''
                        }`}
                    />
                </span>
            </button>

            {open && (
                <div className="absolute z-40 mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-slate-100 dark:border-slate-700">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                                ref={inputRef}
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search..."
                                className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                        </div>
                    </div>
                    <ul className="max-h-56 overflow-y-auto py-1">
                        {filtered.length === 0 ? (
                            <li className="px-3 py-3 text-sm text-center text-slate-400">
                                No matching options
                            </li>
                        ) : (
                            filtered.map((opt) => {
                                const isSelected = String(opt.id) === String(value);
                                return (
                                    <li key={opt.id}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onChange(String(opt.id));
                                                setOpen(false);
                                            }}
                                            className={`w-full text-left px-3 py-2 text-sm transition flex items-center justify-between ${
                                                isSelected
                                                    ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold'
                                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                                            }`}
                                        >
                                            <span className="truncate">{opt.name}</span>
                                            {isSelected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                                        </button>
                                    </li>
                                );
                            })
                        )}
                    </ul>
                </div>
            )}

            {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
        </div>
    );
}

export default function AddOrder({
    priorities = [],
    grades = [],
    categories = [],
    qualities = [],
    designs = [],
    userBranch = null,
    initialCategoryId = '',
}) {
    const [form, setForm] = useState({
        priority_id: '',
        grade_id: '',
        category_id: initialCategoryId ? String(initialCategoryId) : '',
        quality_id: '',
        design_id: '',
        detail: '',
        weight: '',
        size: '',
        qty: '',
        counterstock: '',
        sell_rate: '',
        note: '',
    });

    const [productImg, setProductImg] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const fileInputRef = useRef(null);

    const [errors, setErrors] = useState({});
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    // Live similar orders state
    const [similarOrders, setSimilarOrders] = useState([]);
    const [loadingSimilar, setLoadingSimilar] = useState(false);
    const [expandedWeights, setExpandedWeights] = useState({});

    const updateField = (field, value) => {
        setForm((prev) => ({ ...prev, [field]: value }));
        if (errors[field]) {
            setErrors((prev) => {
                const next = { ...prev };
                delete next[field];
                return next;
            });
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0] || null;
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
        }
        setProductImg(file);
        setPreviewUrl(file ? URL.createObjectURL(file) : null);
        if (errors.productImg) {
            setErrors((prev) => {
                const next = { ...prev };
                delete next.productImg;
                return next;
            });
        }
    };

    const clearImage = () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setProductImg(null);
        setPreviewUrl(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    // Fetch similar orders whenever category / quality / design / weight changes
    useEffect(() => {
        if (!form.category_id) {
            setSimilarOrders([]);
            return;
        }

        const timer = setTimeout(async () => {
            setLoadingSimilar(true);
            try {
                const res = await axios.get('/order/add-order/similar', {
                    params: {
                        category_id: form.category_id,
                        quality_id: form.quality_id || undefined,
                        design_id: form.design_id || undefined,
                        weight: form.weight || undefined,
                    },
                });
                setSimilarOrders(res.data?.orders || []);
            } catch (err) {
                console.error('Failed to fetch similar orders:', err);
            } finally {
                setLoadingSimilar(false);
            }
        }, 250);

        return () => clearTimeout(timer);
    }, [form.category_id, form.quality_id, form.design_id, form.weight]);

    const selectedNames = useMemo(() => {
        const findName = (list, id) =>
            list.find((item) => String(item.id) === String(id))?.name || '';
        return {
            priority: findName(priorities, form.priority_id),
            grade: findName(grades, form.grade_id),
            category: findName(categories, form.category_id),
            quality: findName(qualities, form.quality_id),
            design: findName(designs, form.design_id),
        };
    }, [form, priorities, grades, categories, qualities, designs]);

    const mmWeightDisplay = useMemo(() => calcMyanmarWeight(form.weight), [form.weight]);

    const handleSubmitOrder = async () => {
        setSubmitting(true);
        setErrors({});

        const formData = new FormData();
        Object.entries(form).forEach(([key, val]) => {
            formData.append(key, val ?? '');
        });
        if (productImg) {
            formData.append('productImg', productImg);
        }

        try {
            const res = await axios.post('/order/add-order', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });

            toast.success(res.data?.message || 'Your New Order was successfully created!');
            setConfirmOpen(false);
            setForm({
                priority_id: '',
                grade_id: '',
                category_id: '',
                quality_id: '',
                design_id: '',
                detail: '',
                weight: '',
                size: '',
                qty: '',
                counterstock: '',
                sell_rate: '',
                note: '',
            });
            clearImage();
            setSimilarOrders([]);
        } catch (err) {
            const data = err.response?.data;
            if (err.response?.status === 422 && data?.errors) {
                const flatErrors = {};
                Object.entries(data.errors).forEach(([k, v]) => {
                    flatErrors[k] = Array.isArray(v) ? v[0] : v;
                });
                setErrors(flatErrors);
                setConfirmOpen(false);
                toast.error('Please fill in all required fields.');
            } else {
                toast.error(data?.message || 'Failed to create order. Please try again.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const toggleRowMmWeight = (orderId) => {
        setExpandedWeights((prev) => ({
            ...prev,
            [orderId]: !prev[orderId],
        }));
    };

    const inputClass =
        'bg-slate-50 border border-slate-300 text-slate-900 text-sm rounded-xl focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5 dark:bg-slate-800 dark:border-slate-600 dark:placeholder-slate-400 dark:text-white';

    return (
        <AsideLayout>
            <Head title="Add an Order" />

            <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
                {/* Similar Orders Warning Banner */}
                {similarOrders.length > 0 && (
                    <a
                        href="#history"
                        className="flex items-center gap-3 p-4 text-sm text-amber-800 border border-amber-300 rounded-2xl bg-amber-50 hover:bg-amber-100/70 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800 transition"
                        role="alert"
                    >
                        <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
                        <div>
                            <span className="font-bold">Warning alert!</span> အလားတူ တင်ထားသော Order{' '}
                            <span className="font-bold">{similarOrders.length}</span> ခု တွေ့ရှိထားသည်။
                        </div>
                    </a>
                )}

                {/* Main Order Form Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm p-6 sm:p-8">
                    <div className="flex items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                        <div>
                            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                                ပစ္စည်းအော်ဒါတင်ယူရန်
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                Create a new branch order request
                            </p>
                        </div>
                        {loadingSimilar && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                Checking similar orders...
                            </span>
                        )}
                    </div>

                    <div className="space-y-5">
                        {/* Row 1: Priority, Grade, Category */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Priority
                                </label>
                                <select
                                    value={form.priority_id}
                                    onChange={(e) => updateField('priority_id', e.target.value)}
                                    className={inputClass}
                                >
                                    <option value="">Select Priority Level</option>
                                    {priorities.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name}
                                        </option>
                                    ))}
                                </select>
                                {errors.priority_id && (
                                    <p className="mt-1 text-xs text-red-500">{errors.priority_id}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Grade
                                </label>
                                <select
                                    value={form.grade_id}
                                    onChange={(e) => updateField('grade_id', e.target.value)}
                                    className={inputClass}
                                >
                                    <option value="">Select a Grade</option>
                                    {grades.map((g) => (
                                        <option key={g.id} value={g.id}>
                                            {g.name}
                                        </option>
                                    ))}
                                </select>
                                {errors.grade_id && (
                                    <p className="mt-1 text-xs text-red-500">{errors.grade_id}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Category
                                </label>
                                <select
                                    value={form.category_id}
                                    onChange={(e) => updateField('category_id', e.target.value)}
                                    className={inputClass}
                                >
                                    <option value="">Select a Category</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                                {errors.category_id && (
                                    <p className="mt-1 text-xs text-red-500">{errors.category_id}</p>
                                )}
                            </div>
                        </div>

                        {/* Row 2: Quality (searchable), Design (searchable), Detail */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <SearchableSelect
                                label="Quality"
                                placeholder="Choose a quality"
                                options={qualities}
                                value={form.quality_id}
                                onChange={(val) => updateField('quality_id', val)}
                                error={errors.quality_id}
                            />

                            <SearchableSelect
                                label="Design"
                                placeholder="Choose a design"
                                options={designs}
                                value={form.design_id}
                                onChange={(val) => updateField('design_id', val)}
                                error={errors.design_id}
                            />

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Detail
                                </label>
                                <input
                                    type="text"
                                    value={form.detail}
                                    onChange={(e) => updateField('detail', e.target.value)}
                                    placeholder="Detail"
                                    className={inputClass}
                                />
                                {errors.detail && (
                                    <p className="mt-1 text-xs text-red-500">{errors.detail}</p>
                                )}
                            </div>
                        </div>

                        {/* Row 3: Weight/Gram, Size, Qty */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Weight / Gram
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={form.weight}
                                    onChange={(e) => updateField('weight', e.target.value)}
                                    placeholder="Weight"
                                    className={inputClass}
                                />
                                {mmWeightDisplay && (
                                    <p className="mt-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                                        {mmWeightDisplay}
                                    </p>
                                )}
                                {errors.weight && (
                                    <p className="mt-1 text-xs text-red-500">{errors.weight}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Size
                                </label>
                                <input
                                    type="text"
                                    value={form.size}
                                    onChange={(e) => updateField('size', e.target.value)}
                                    placeholder="Size"
                                    className={inputClass}
                                />
                                {errors.size && (
                                    <p className="mt-1 text-xs text-red-500">{errors.size}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Qty
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    value={form.qty}
                                    onChange={(e) => updateField('qty', e.target.value)}
                                    placeholder="Qty"
                                    className={inputClass}
                                />
                                {errors.qty && (
                                    <p className="mt-1 text-xs text-red-500">{errors.qty}</p>
                                )}
                            </div>
                        </div>

                        {/* Row 4: Counter Stock, Sell/Month, Branch */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Counter Stock
                                </label>
                                <input
                                    type="number"
                                    value={form.counterstock}
                                    onChange={(e) => updateField('counterstock', e.target.value)}
                                    placeholder="Counter Stock"
                                    className={inputClass}
                                />
                                {errors.counterstock && (
                                    <p className="mt-1 text-xs text-red-500">{errors.counterstock}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Sell / Month
                                </label>
                                <input
                                    type="number"
                                    value={form.sell_rate}
                                    onChange={(e) => updateField('sell_rate', e.target.value)}
                                    placeholder="Sell Rate"
                                    className={inputClass}
                                />
                                {errors.sell_rate && (
                                    <p className="mt-1 text-xs text-red-500">{errors.sell_rate}</p>
                                )}
                            </div>

                            <div>
                                <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Branch
                                </label>
                                <div className="bg-slate-100 border border-slate-200 text-slate-700 text-sm font-medium rounded-xl block w-full p-2.5 dark:bg-slate-800/70 dark:border-slate-700 dark:text-slate-200">
                                    {userBranch?.name || 'Unassigned'}
                                </div>
                            </div>
                        </div>

                        {/* Note */}
                        <div>
                            <label className="block mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                                Note
                            </label>
                            <textarea
                                rows={4}
                                value={form.note}
                                onChange={(e) => updateField('note', e.target.value)}
                                placeholder="Write your thoughts here..."
                                className={inputClass}
                            />
                            {errors.note && (
                                <p className="mt-1 text-xs text-red-500">{errors.note}</p>
                            )}
                        </div>

                        {/* Product Photo Upload */}
                        <div className="space-y-2">
                            <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                                Product Image (Optional)
                            </label>
                            <div className="flex flex-wrap items-center gap-3">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png,image/webp"
                                    onChange={handleFileChange}
                                    className="hidden"
                                />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                                >
                                    <ImagePlus className="w-4 h-4" />
                                    <span>{productImg ? 'Change Photo' : 'Upload Photo'}</span>
                                </button>
                                {productImg && (
                                    <span className="text-xs text-slate-500 dark:text-slate-400">
                                        {productImg.name}
                                    </span>
                                )}
                            </div>
                            {errors.productImg && (
                                <p className="text-xs text-red-500">{errors.productImg}</p>
                            )}
                            {previewUrl && (
                                <div className="relative inline-block mt-2">
                                    <img
                                        src={previewUrl}
                                        alt="Order preview"
                                        className="w-36 h-36 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                                    />
                                    <button
                                        type="button"
                                        onClick={clearImage}
                                        className="absolute -top-2 -right-2 p-1 rounded-full bg-red-600 text-white hover:bg-red-700 shadow"
                                        title="Remove image"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Create Trigger Button */}
                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={() => setConfirmOpen(true)}
                                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white rounded-xl bg-gradient-to-r from-red-500 via-red-600 to-rose-600 hover:from-red-600 hover:to-rose-700 shadow-md shadow-red-500/25 transition"
                            >
                                <img src="/images/note.png" alt="" className="w-5 h-5" />
                                <span>Create</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Similar Orders Table */}
                {form.category_id && (
                    <div
                        id="history"
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden"
                    >
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                Similar Orders ({similarOrders.length})
                            </h2>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                                Click weight to view Kyat / Pae / Yawe
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left text-slate-600 dark:text-slate-300">
                                <thead className="text-xs text-white uppercase bg-orange-500">
                                    <tr>
                                        <th className="px-6 py-3">Design</th>
                                        <th className="px-6 py-3">Weight (g)</th>
                                        <th className="px-6 py-3">Qty</th>
                                        <th className="px-6 py-3">Status</th>
                                        <th className="px-6 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {similarOrders.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={5}
                                                className="px-6 py-6 text-center text-slate-400"
                                            >
                                                No similar orders found.
                                            </td>
                                        </tr>
                                    ) : (
                                        similarOrders.map((item) => (
                                            <tr
                                                key={item.id}
                                                className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                                            >
                                                <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-white">
                                                    {item.design_name}
                                                </td>
                                                <td className="px-6 py-3.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRowMmWeight(item.id)}
                                                        className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                                    >
                                                        {item.weight}
                                                    </button>
                                                    {expandedWeights[item.id] && (
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                            {calcMyanmarWeight(item.weight)}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-6 py-3.5">{item.qty}</td>
                                                <td className="px-6 py-3.5">
                                                    <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                                        {item.status_name}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-3.5 text-right">
                                                    <a
                                                        href={`/order/detail?order_id=${item.id}`}
                                                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                    >
                                                        <span>Show More</span>
                                                        <ExternalLink className="w-3.5 h-3.5" />
                                                    </a>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* Confirmation Modal */}
            {confirmOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs p-4 flex items-center justify-center"
                    onClick={() => !submitting && setConfirmOpen(false)}
                    role="dialog"
                    aria-modal="true"
                >
                    <div
                        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                အချက်အလက်များကို စစ်ဆေးပါ
                            </h3>
                            <button
                                type="button"
                                onClick={() => !submitting && setConfirmOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="px-6 py-4 overflow-y-auto space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Priority: </span>
                                {selectedNames.priority || (
                                    <span className="text-red-500">ဦးစားပေးအဆင့် သတ်မှတ်ပါ</span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Grade: </span>
                                {selectedNames.grade || (
                                    <span className="text-red-500">ရောင်းအားအဆင့် သတ်မှတ်ပါ</span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Category: </span>
                                {selectedNames.category || (
                                    <span className="text-red-500">Product အမျိုးအစား ခွဲခြားပါ</span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Quality: </span>
                                {selectedNames.quality || (
                                    <span className="text-red-500">ရွှေရည် သတ်မှတ်ပါ</span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Design: </span>
                                {selectedNames.design || (
                                    <span className="text-red-500">ဒီဇိုင်းကာလာ သတ်မှတ်ပါ</span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Detail: </span>
                                {form.detail || <span className="text-red-500">-</span>}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Weight / Gram: </span>
                                {form.weight || <span className="text-red-500">-</span>}
                                {mmWeightDisplay && (
                                    <span className="ml-2 text-xs text-blue-600 dark:text-blue-400">
                                        ({mmWeightDisplay})
                                    </span>
                                )}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Size: </span>
                                {form.size || <span className="text-red-500">-</span>}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Qty: </span>
                                {form.qty || <span className="text-red-500">-</span>}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Counter Stock: </span>
                                {form.counterstock || <span className="text-red-500">-</span>}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Sell / Month: </span>
                                {form.sell_rate || <span className="text-red-500">-</span>}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Branch: </span>
                                {userBranch?.name || 'Unassigned'}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-900 dark:text-white">Note: </span>
                                {form.note || <span className="text-red-500">-</span>}
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
                            <button
                                type="button"
                                onClick={() => setConfirmOpen(false)}
                                disabled={submitting}
                                className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                                ငြင်းပယ်သည်
                            </button>
                            <button
                                type="button"
                                onClick={handleSubmitOrder}
                                disabled={submitting}
                                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-xl bg-green-600 hover:bg-green-700 text-white disabled:opacity-60 transition"
                            >
                                {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
                                <span>{submitting ? 'Creating...' : 'အတည်ပြုသည်'}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AsideLayout>
    );
}
