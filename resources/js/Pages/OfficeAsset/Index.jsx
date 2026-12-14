import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import {
    ChevronDown,
    ChevronRight,
    Download,
    FolderTree,
    Image as ImageIcon,
    Laptop,
    Layers,
    Loader2,
    Minus,
    Package,
    Pencil,
    Plus,
    Search,
    Tags,
    Trash2,
    X,
} from 'lucide-react';

function formatMoney(value) {
    if (value === null || value === undefined || value === '') return '-';
    const n = Number(value);
    if (!Number.isFinite(n)) return '-';
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatInt(value) {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
}

function extractErrorMessage(err, fallback = 'Operation failed.') {
    return (
        err?.response?.data?.message ||
        Object.values(err?.response?.data?.errors || {}).flat()[0] ||
        fallback
    );
}

function ModalShell({ open, onClose, title, maxWidth = 'max-w-xl', children, footer }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
            <div
                className={`relative z-10 w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden`}
            >
                <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-stone-200 dark:border-slate-800">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-stone-100 dark:hover:bg-slate-800 transition"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <div className="p-5 overflow-y-auto flex-1">{children}</div>
                {footer && (
                    <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/60 flex justify-end gap-2">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

const inputCls =
    'w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

export default function Index({
    assets = null,
    groupedAssets = [],
    categories = [],
    items = [],
    batches = [],
    branches = [],
    departments = [],
    filters = {},
}) {
    const [search, setSearch] = useState(filters.search || '');
    const searchInitialized = useRef(false);

    // Category tree collapse state (default all collapsed like Livewire)
    const [collapsedCategories, setCollapsedCategories] = useState({});
    const [collapsedBranches, setCollapsedBranches] = useState({});
    const [collapsedItems, setCollapsedItems] = useState({});

    useEffect(() => {
        if (filters.groupBy !== 'category') return;
        const cats = {};
        const brs = {};
        const its = {};
        (groupedAssets || []).forEach((c) => {
            cats[c.key] = true;
            (c.branches || []).forEach((b) => {
                brs[b.key] = true;
                (b.items || []).forEach((it) => {
                    its[it.key] = true;
                });
            });
        });
        setCollapsedCategories(cats);
        setCollapsedBranches(brs);
        setCollapsedItems(its);
    }, [filters.groupBy, groupedAssets]);

    // Sync local search input if filters.search changes via URL navigation
    useEffect(() => {
        setSearch(filters.search || '');
    }, [filters.search]);

    const visitWithFilters = useCallback(
        (patch) => {
            const next = { ...filters, ...patch };
            const query = {};
            Object.entries(next).forEach(([k, v]) => {
                if (v !== '' && v !== null && v !== undefined && !(k === 'level' && v === 'all') && !(k === 'groupBy' && v === 'none')) {
                    query[k] = v;
                }
            });
            router.get('/office-asset', query, {
                preserveState: true,
                replace: true,
            });
        },
        [filters]
    );

    useEffect(() => {
        if (!searchInitialized.current) {
            searchInitialized.current = true;
            return;
        }
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            visitWithFilters({ search, page: undefined });
        }, 300);
        return () => clearTimeout(timer);
    }, [search, filters.search, visitWithFilters]);

    const reloadAll = useCallback(() => {
        router.reload({ preserveScroll: true });
    }, []);

    // Asset Modal
    const [assetModalOpen, setAssetModalOpen] = useState(false);
    const [editingAssetId, setEditingAssetId] = useState(null);
    const [assetForm, setAssetForm] = useState({
        office_asset_item_id: '',
        asset_batch_id: '',
        branch_id: '',
        department_id: '',
        cost: '',
        balance: '0',
        minimum_balance: '',
        photo: null,
        photoPreview: null,
    });
    const [savingAsset, setSavingAsset] = useState(false);

    // CRUD List Modals
    const [categoryCrudOpen, setCategoryCrudOpen] = useState(false);
    const [itemCrudOpen, setItemCrudOpen] = useState(false);
    const [batchCrudOpen, setBatchCrudOpen] = useState(false);

    // Category Form Modal
    const [categoryModalOpen, setCategoryModalOpen] = useState(false);
    const [editingCategoryId, setEditingCategoryId] = useState(null);
    const [categoryForm, setCategoryForm] = useState({ name: '', description: '' });
    const [savingCategory, setSavingCategory] = useState(false);

    // Item Form Modal
    const [itemModalOpen, setItemModalOpen] = useState(false);
    const [editingItemId, setEditingItemId] = useState(null);
    const [itemForm, setItemForm] = useState({
        asset_category_id: '',
        name: '',
        photo: null,
        photoPreview: null,
    });
    const [savingItem, setSavingItem] = useState(false);

    // Batch Form Modal
    const [batchModalOpen, setBatchModalOpen] = useState(false);
    const [editingBatchId, setEditingBatchId] = useState(null);
    const [batchForm, setBatchForm] = useState({
        name: '',
        department_id: '',
        minimum_cost: '',
        maximum_cost: '',
    });
    const [savingBatch, setSavingBatch] = useState(false);

    // Transaction Modal
    const [txModalOpen, setTxModalOpen] = useState(false);
    const [txForm, setTxForm] = useState({
        office_asset_id: null,
        assetName: '',
        type: 'in',
        quantity: '1',
        date: new Date().toISOString().slice(0, 10),
        remark: '',
        image: null,
        imagePreview: null,
    });
    const [savingTx, setSavingTx] = useState(false);

    // Export Modal
    const [exportModalOpen, setExportModalOpen] = useState(false);
    const [exportForm, setExportForm] = useState({
        start_date: '',
        end_date: '',
        branch_id: '',
        category_id: '',
        type: 'all',
        format: 'xlsx',
    });
    const [exportCount, setExportCount] = useState(0);
    const [loadingExportCount, setLoadingExportCount] = useState(false);

    // Live export count when modal is open
    useEffect(() => {
        if (!exportModalOpen) return;
        let cancelled = false;
        setLoadingExportCount(true);
        axios
            .get('/office-asset/export/count', {
                params: {
                    start_date: exportForm.start_date || undefined,
                    end_date: exportForm.end_date || undefined,
                    branch_id: exportForm.branch_id || undefined,
                    category_id: exportForm.category_id || undefined,
                    type: exportForm.type || 'all',
                },
            })
            .then((res) => {
                if (!cancelled) setExportCount(Number(res.data?.count || 0));
            })
            .catch(() => {
                if (!cancelled) setExportCount(0);
            })
            .finally(() => {
                if (!cancelled) setLoadingExportCount(false);
            });
        return () => {
            cancelled = true;
        };
    }, [exportModalOpen, exportForm.start_date, exportForm.end_date, exportForm.branch_id, exportForm.category_id, exportForm.type]);

    // Open handlers
    const openCreateAsset = () => {
        setEditingAssetId(null);
        setAssetForm({
            office_asset_item_id: '',
            asset_batch_id: '',
            branch_id: '',
            department_id: '',
            cost: '',
            balance: '0',
            minimum_balance: '',
            photo: null,
            photoPreview: null,
        });
        setAssetModalOpen(true);
    };

    const openEditAsset = (asset) => {
        setEditingAssetId(asset.id);
        setAssetForm({
            office_asset_item_id: asset.office_asset_item_id ? String(asset.office_asset_item_id) : '',
            asset_batch_id: asset.asset_batch_id ? String(asset.asset_batch_id) : '',
            branch_id: asset.branch_id ? String(asset.branch_id) : '',
            department_id: asset.department_id ? String(asset.department_id) : '',
            cost: asset.cost !== null && asset.cost !== undefined ? String(asset.cost) : '',
            balance: String(asset.balance ?? 0),
            minimum_balance:
                asset.minimum_balance !== null && asset.minimum_balance !== undefined
                    ? String(asset.minimum_balance)
                    : '',
            photo: null,
            photoPreview: asset.photo_url || null,
        });
        setAssetModalOpen(true);
    };

    const handleSaveAsset = async (e) => {
        e.preventDefault();
        setSavingAsset(true);
        try {
            const fd = new FormData();
            fd.append('office_asset_item_id', assetForm.office_asset_item_id);
            if (assetForm.asset_batch_id) fd.append('asset_batch_id', assetForm.asset_batch_id);
            fd.append('branch_id', assetForm.branch_id);
            fd.append('department_id', assetForm.department_id);
            if (assetForm.cost !== '') fd.append('cost', assetForm.cost);
            fd.append('balance', assetForm.balance || '0');
            if (assetForm.minimum_balance !== '') fd.append('minimum_balance', assetForm.minimum_balance);
            if (assetForm.photo) fd.append('photo', assetForm.photo);

            const url = editingAssetId ? `/office-asset/assets/${editingAssetId}` : '/office-asset/assets';
            const res = await axios.post(url, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Asset saved.');
            setAssetModalOpen(false);
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Failed to save asset.'));
        } finally {
            setSavingAsset(false);
        }
    };

    // Category handlers
    const openCreateCategory = () => {
        setEditingCategoryId(null);
        setCategoryForm({ name: '', description: '' });
        setCategoryModalOpen(true);
    };

    const openEditCategory = (cat) => {
        setEditingCategoryId(cat.id);
        setCategoryForm({ name: cat.name || '', description: cat.description || '' });
        setCategoryModalOpen(true);
    };

    const handleSaveCategory = async (e) => {
        e.preventDefault();
        setSavingCategory(true);
        try {
            const res = editingCategoryId
                ? await axios.put(`/office-asset/categories/${editingCategoryId}`, categoryForm)
                : await axios.post('/office-asset/categories', categoryForm);
            toast.success(res.data?.message || 'Category saved.');
            const savedId = res.data?.category?.id;
            if (savedId && itemModalOpen) {
                setItemForm((prev) => ({ ...prev, asset_category_id: String(savedId) }));
            }
            setCategoryModalOpen(false);
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Failed to save category.'));
        } finally {
            setSavingCategory(false);
        }
    };

    const handleDeleteCategory = async (cat) => {
        if (!window.confirm(`Delete category "${cat.name}"?`)) return;
        try {
            const res = await axios.delete(`/office-asset/categories/${cat.id}`);
            toast.success(res.data?.message || 'Category deleted.');
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Cannot delete category.'));
        }
    };

    // Item handlers
    const openCreateItem = () => {
        setEditingItemId(null);
        setItemForm({ asset_category_id: '', name: '', photo: null, photoPreview: null });
        setItemModalOpen(true);
    };

    const openEditItem = (item) => {
        setEditingItemId(item.id);
        setItemForm({
            asset_category_id: item.asset_category_id ? String(item.asset_category_id) : '',
            name: item.name || '',
            photo: null,
            photoPreview: item.photo ? `/storage/${item.photo}` : null,
        });
        setItemModalOpen(true);
    };

    const handleSaveItem = async (e) => {
        e.preventDefault();
        setSavingItem(true);
        try {
            const fd = new FormData();
            fd.append('asset_category_id', itemForm.asset_category_id);
            fd.append('name', itemForm.name);
            if (itemForm.photo) fd.append('photo', itemForm.photo);

            const url = editingItemId ? `/office-asset/items/${editingItemId}` : '/office-asset/items';
            const res = await axios.post(url, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Item saved.');
            const savedId = res.data?.item?.id;
            if (savedId && assetModalOpen) {
                setAssetForm((prev) => ({ ...prev, office_asset_item_id: String(savedId) }));
            }
            setItemModalOpen(false);
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Failed to save item.'));
        } finally {
            setSavingItem(false);
        }
    };

    const handleDeleteItem = async (item) => {
        if (!window.confirm(`Delete item "${item.name}"?`)) return;
        try {
            const res = await axios.delete(`/office-asset/items/${item.id}`);
            toast.success(res.data?.message || 'Item deleted.');
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Cannot delete item.'));
        }
    };

    // Batch handlers
    const openCreateBatch = () => {
        setEditingBatchId(null);
        setBatchForm({ name: '', department_id: '', minimum_cost: '', maximum_cost: '' });
        setBatchModalOpen(true);
    };

    const openEditBatch = (batch) => {
        setEditingBatchId(batch.id);
        setBatchForm({
            name: batch.name || '',
            department_id: batch.department_id ? String(batch.department_id) : '',
            minimum_cost: batch.minimum_cost !== undefined ? String(batch.minimum_cost) : '',
            maximum_cost: batch.maximum_cost !== undefined ? String(batch.maximum_cost) : '',
        });
        setBatchModalOpen(true);
    };

    const handleSaveBatch = async (e) => {
        e.preventDefault();
        setSavingBatch(true);
        try {
            const res = editingBatchId
                ? await axios.put(`/office-asset/batches/${editingBatchId}`, batchForm)
                : await axios.post('/office-asset/batches', batchForm);
            toast.success(res.data?.message || 'Batch saved.');
            setBatchModalOpen(false);
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Failed to save batch.'));
        } finally {
            setSavingBatch(false);
        }
    };

    const handleDeleteBatch = async (batch) => {
        if (!window.confirm(`Delete batch "${batch.name}"?`)) return;
        try {
            const res = await axios.delete(`/office-asset/batches/${batch.id}`);
            toast.success(res.data?.message || 'Batch deleted.');
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Cannot delete batch.'));
        }
    };

    // Transaction handlers
    const openCreateTransaction = (asset, type) => {
        setTxForm({
            office_asset_id: asset.id,
            assetName: asset.name,
            type,
            quantity: '1',
            date: new Date().toISOString().slice(0, 10),
            remark: '',
            image: null,
            imagePreview: null,
        });
        setTxModalOpen(true);
    };

    const handleSaveTransaction = async (e) => {
        e.preventDefault();
        setSavingTx(true);
        try {
            const fd = new FormData();
            fd.append('office_asset_id', txForm.office_asset_id);
            fd.append('type', txForm.type);
            fd.append('quantity', txForm.quantity);
            fd.append('date', txForm.date);
            if (txForm.remark) fd.append('remark', txForm.remark);
            if (txForm.image) fd.append('image', txForm.image);

            const res = await axios.post('/office-asset/transactions', fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Transaction recorded.');
            setTxModalOpen(false);
            reloadAll();
        } catch (err) {
            toast.error(extractErrorMessage(err, 'Failed to record transaction.'));
        } finally {
            setSavingTx(false);
        }
    };

    // Export modal handlers
    const openExportModal = () => {
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
        const today = now.toISOString().slice(0, 10);
        setExportForm({
            start_date: startOfMonth,
            end_date: today,
            branch_id: filters.branch || '',
            category_id: filters.category || '',
            type: 'all',
            format: 'xlsx',
        });
        setExportModalOpen(true);
    };

    const applyDatePreset = (preset) => {
        const now = new Date();
        const fmt = (d) => d.toISOString().slice(0, 10);
        if (preset === 'this_month') {
            setExportForm((p) => ({
                ...p,
                start_date: fmt(new Date(now.getFullYear(), now.getMonth(), 1)),
                end_date: fmt(now),
            }));
        } else if (preset === 'last_month') {
            setExportForm((p) => ({
                ...p,
                start_date: fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
                end_date: fmt(new Date(now.getFullYear(), now.getMonth(), 0)),
            }));
        } else if (preset === 'last_30_days') {
            const start = new Date(now);
            start.setDate(start.getDate() - 30);
            setExportForm((p) => ({ ...p, start_date: fmt(start), end_date: fmt(now) }));
        } else if (preset === 'this_year') {
            setExportForm((p) => ({
                ...p,
                start_date: fmt(new Date(now.getFullYear(), 0, 1)),
                end_date: fmt(now),
            }));
        } else if (preset === 'all') {
            setExportForm((p) => ({ ...p, start_date: '', end_date: '' }));
        }
    };

    const handleDownloadExport = () => {
        if (exportForm.start_date && exportForm.end_date && exportForm.start_date > exportForm.end_date) {
            toast.error('The To Date must be after or equal to From Date.');
            return;
        }
        if (exportCount === 0) {
            toast.error('No transactions match the selected criteria.');
            return;
        }
        const params = new URLSearchParams();
        if (exportForm.start_date) params.set('start_date', exportForm.start_date);
        if (exportForm.end_date) params.set('end_date', exportForm.end_date);
        if (exportForm.branch_id) params.set('branch_id', exportForm.branch_id);
        if (exportForm.category_id) params.set('category_id', exportForm.category_id);
        params.set('type', exportForm.type || 'all');
        params.set('format', exportForm.format || 'xlsx');
        window.location.href = `/office-asset/export?${params.toString()}`;
        setExportModalOpen(false);
    };

    const isCategoryView = filters.groupBy === 'category';
    const assetRows = assets?.data || [];

    return (
        <AppLayout
            title="Office Assets"
            fullWidth
            header={
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                            Office Assets
                        </h1>
                        <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                            {isCategoryView ? (
                                <>
                                    <FolderTree className="w-3 h-3" />
                                    Category Summary
                                </>
                            ) : (
                                <>
                                    <Laptop className="w-3 h-3" />
                                    {assets?.total ?? 0} assets
                                </>
                            )}
                        </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Manage office asset inventory, batches, stock transactions, and category summaries
                    </p>
                </div>
            }
            actions={
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setCategoryCrudOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                    >
                        <Tags className="w-3.5 h-3.5" />
                        <span>Category</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setItemCrudOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                    >
                        <Package className="w-3.5 h-3.5" />
                        <span>Item</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setBatchCrudOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                    >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Batch</span>
                    </button>
                    <button
                        type="button"
                        onClick={openExportModal}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export Transactions</span>
                    </button>
                    <button
                        type="button"
                        onClick={openCreateAsset}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Asset</span>
                    </button>
                </div>
            }
        >
            <div className="space-y-5 pb-10">
                {/* Filters Bar */}
                <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search assets..."
                                className={`${inputCls} pl-8 pr-7`}
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        <select
                            value={filters.category || ''}
                            onChange={(e) => visitWithFilters({ category: e.target.value, page: undefined })}
                            className={inputCls}
                        >
                            <option value="">All Categories</option>
                            {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={filters.level || 'all'}
                            onChange={(e) => visitWithFilters({ level: e.target.value, page: undefined })}
                            className={inputCls}
                        >
                            <option value="all">All Levels</option>
                            <option value="low">Lower Minimum Cost Level</option>
                            <option value="high">Over Maximum Cost Level</option>
                            <option value="healthy">Healthy Cost Level</option>
                        </select>

                        <select
                            value={filters.branch || ''}
                            onChange={(e) => visitWithFilters({ branch: e.target.value, page: undefined })}
                            className={inputCls}
                        >
                            <option value="">All Branches</option>
                            {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={filters.department || ''}
                            onChange={(e) => visitWithFilters({ department: e.target.value, page: undefined })}
                            className={inputCls}
                        >
                            <option value="">All Departments</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={filters.groupBy || 'none'}
                            onChange={(e) => visitWithFilters({ groupBy: e.target.value, page: undefined })}
                            className={inputCls}
                        >
                            <option value="none">No Group</option>
                            <option value="category">Group By Category</option>
                        </select>
                    </div>
                </div>

                {/* Main Content: Category Tree OR Paginated Table */}
                {isCategoryView ? (
                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                        <div className="px-5 py-4 border-b border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                            <div>
                                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                    Category Summary
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Inventory grouped by category, branch, and item.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={openExportModal}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition self-start sm:self-auto"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span>Export Transactions</span>
                            </button>
                        </div>

                        <div className="p-4 space-y-3">
                            {(groupedAssets || []).length > 0 ? (
                                groupedAssets.map((category) => {
                                    const catCollapsed = !!collapsedCategories[category.key];
                                    return (
                                        <div
                                            key={category.key}
                                            className="border border-stone-200 dark:border-slate-700 rounded-xl overflow-hidden"
                                        >
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setCollapsedCategories((p) => ({
                                                        ...p,
                                                        [category.key]: !p[category.key],
                                                    }))
                                                }
                                                className="w-full px-4 py-3 flex items-center justify-between text-left bg-stone-50 dark:bg-slate-800/60 hover:bg-stone-100/80 dark:hover:bg-slate-800 transition"
                                            >
                                                <div>
                                                    <div className="font-semibold text-sm text-slate-900 dark:text-white">
                                                        {category.name}
                                                    </div>
                                                    <div className="text-xs text-slate-500 dark:text-slate-400">
                                                        Total Balance: {formatInt(category.total_balance)} | Total Cost:{' '}
                                                        {formatMoney(category.total_cost)}
                                                    </div>
                                                </div>
                                                {catCollapsed ? (
                                                    <ChevronRight className="w-4 h-4 text-slate-500" />
                                                ) : (
                                                    <ChevronDown className="w-4 h-4 text-slate-500" />
                                                )}
                                            </button>

                                            {!catCollapsed && (
                                                <div className="p-3 space-y-2">
                                                    {(category.branches || []).map((branch) => {
                                                        const brCollapsed = !!collapsedBranches[branch.key];
                                                        return (
                                                            <div
                                                                key={branch.key}
                                                                className="border border-stone-200 dark:border-slate-700 rounded-lg overflow-hidden"
                                                            >
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setCollapsedBranches((p) => ({
                                                                            ...p,
                                                                            [branch.key]: !p[branch.key],
                                                                        }))
                                                                    }
                                                                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-left bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800/50 transition"
                                                                >
                                                                    <div>
                                                                        <div className="font-medium text-sm text-slate-800 dark:text-slate-100">
                                                                            {branch.name}
                                                                        </div>
                                                                        <div className="text-xs text-slate-500 dark:text-slate-400">
                                                                            Total Balance: {formatInt(branch.total_balance)} | Total Cost:{' '}
                                                                            {formatMoney(branch.total_cost)}
                                                                        </div>
                                                                    </div>
                                                                    {brCollapsed ? (
                                                                        <ChevronRight className="w-4 h-4 text-slate-500" />
                                                                    ) : (
                                                                        <ChevronDown className="w-4 h-4 text-slate-500" />
                                                                    )}
                                                                </button>

                                                                {!brCollapsed && (
                                                                    <div className="px-3 pb-3 space-y-2">
                                                                        {(branch.items || []).map((item) => {
                                                                            const itCollapsed = !!collapsedItems[item.key];
                                                                            return (
                                                                                <div
                                                                                    key={item.key}
                                                                                    className="border border-stone-200/80 dark:border-slate-700 rounded-lg overflow-hidden"
                                                                                >
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            setCollapsedItems((p) => ({
                                                                                                ...p,
                                                                                                [item.key]: !p[item.key],
                                                                                            }))
                                                                                        }
                                                                                        className="w-full px-3 py-2 flex items-center justify-between text-left bg-stone-50/70 dark:bg-slate-800/30 hover:bg-stone-100/70 dark:hover:bg-slate-800/60 transition"
                                                                                    >
                                                                                        <div>
                                                                                            <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                                                                                {item.name}
                                                                                            </div>
                                                                                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                                                                                Total Balance: {formatInt(item.total_balance)} | Total Cost:{' '}
                                                                                                {formatMoney(item.total_cost)}
                                                                                            </div>
                                                                                        </div>
                                                                                        {itCollapsed ? (
                                                                                            <ChevronRight className="w-4 h-4 text-slate-500" />
                                                                                        ) : (
                                                                                            <ChevronDown className="w-4 h-4 text-slate-500" />
                                                                                        )}
                                                                                    </button>

                                                                                    {!itCollapsed && (
                                                                                        <div className="overflow-x-auto">
                                                                                            <table className="min-w-full text-xs">
                                                                                                <thead className="bg-white dark:bg-slate-900 border-y border-stone-200 dark:border-slate-700 text-slate-500 uppercase">
                                                                                                    <tr>
                                                                                                        <th className="px-3 py-2 text-left">Department</th>
                                                                                                        <th className="px-3 py-2 text-left">Batch</th>
                                                                                                        <th className="px-3 py-2 text-right">Cost</th>
                                                                                                        <th className="px-3 py-2 text-right">Balance</th>
                                                                                                        <th className="px-3 py-2 text-right">Total</th>
                                                                                                    </tr>
                                                                                                </thead>
                                                                                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                                                                                    {(item.assets || []).map((a) => (
                                                                                                        <tr key={a.id} className="text-slate-700 dark:text-slate-200">
                                                                                                            <td className="px-3 py-2">{a.department_name}</td>
                                                                                                            <td className="px-3 py-2">{a.batch_name}</td>
                                                                                                            <td className="px-3 py-2 text-right tabular-nums">
                                                                                                                {formatMoney(a.cost)}
                                                                                                            </td>
                                                                                                            <td className="px-3 py-2 text-right tabular-nums">
                                                                                                                {formatInt(a.balance)}
                                                                                                            </td>
                                                                                                            <td className="px-3 py-2 text-right tabular-nums font-medium">
                                                                                                                {formatMoney(a.total)}
                                                                                                            </td>
                                                                                                        </tr>
                                                                                                    ))}
                                                                                                </tbody>
                                                                                            </table>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            ) : (
                                <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                                    No assets found.
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800">
                                <thead className="bg-stone-50 dark:bg-slate-800/80">
                                    <tr className="text-left text-xs font-semibold text-slate-500 dark:text-slate-300 uppercase tracking-wider">
                                        <th className="px-5 py-3">Photo</th>
                                        <th className="px-5 py-3">Name</th>
                                        <th className="px-5 py-3">Category</th>
                                        <th className="px-5 py-3">Batch</th>
                                        <th className="px-5 py-3">Branch / Dept</th>
                                        <th className="px-5 py-3">Balance</th>
                                        <th className="px-5 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                                    {assetRows.length > 0 ? (
                                        assetRows.map((asset) => {
                                            const batchStatus = asset.batch
                                                ? asset.batch.total_cost < asset.batch.minimum_cost
                                                    ? 'low'
                                                    : asset.batch.total_cost > asset.batch.maximum_cost
                                                      ? 'high'
                                                      : 'healthy'
                                                : null;
                                            const isLowBalance =
                                                asset.minimum_balance !== null &&
                                                asset.minimum_balance !== undefined &&
                                                asset.balance <= asset.minimum_balance;

                                            return (
                                                <tr
                                                    key={asset.id}
                                                    className="hover:bg-stone-50/70 dark:hover:bg-slate-800/50 transition"
                                                >
                                                    <td className="px-5 py-3.5 whitespace-nowrap">
                                                        {asset.photo_url ? (
                                                            <img
                                                                src={asset.photo_url}
                                                                alt={asset.name}
                                                                className="h-10 w-10 rounded-full object-cover border border-stone-200 dark:border-slate-700"
                                                            />
                                                        ) : (
                                                            <div className="h-10 w-10 rounded-full bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                                                                <ImageIcon className="h-5 w-5" />
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap">
                                                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                                                            {asset.name}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400">
                                                            Cost: {formatMoney(asset.cost)}
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap text-sm text-slate-600 dark:text-slate-300">
                                                        {asset.category_name}
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">
                                                        {asset.batch ? (
                                                            <div className="space-y-0.5">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="font-semibold text-sm text-slate-800 dark:text-slate-100">
                                                                        {asset.batch.name}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openEditBatch(asset.batch)}
                                                                        title="Edit Batch"
                                                                        className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                                                                    >
                                                                        <Pencil className="w-3 h-3" />
                                                                    </button>
                                                                </div>
                                                                <div>Dept: {asset.batch.department_name}</div>
                                                                <div>
                                                                    Cost range: {formatMoney(asset.batch.minimum_cost)} -{' '}
                                                                    {formatMoney(asset.batch.maximum_cost)}
                                                                </div>
                                                                <div>Total cost: {formatMoney(asset.batch.total_cost)}</div>
                                                                <div className="pt-0.5">
                                                                    <span
                                                                        className={`px-2 py-0.5 inline-flex text-[10px] font-bold uppercase rounded-full ${
                                                                            batchStatus === 'high'
                                                                                ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                                                                : batchStatus === 'low'
                                                                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                                                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                                        }`}
                                                                    >
                                                                        {batchStatus}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            '-'
                                                        )}
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap text-sm text-slate-700 dark:text-slate-200">
                                                        <div>{asset.branch_name}</div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400">
                                                            {asset.department_name}
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap">
                                                        <span
                                                            className={`px-2.5 py-0.5 inline-flex text-xs font-semibold rounded-full tabular-nums ${
                                                                isLowBalance
                                                                    ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                            }`}
                                                        >
                                                            {asset.balance}
                                                        </span>
                                                        {asset.minimum_balance ? (
                                                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                                Min: {asset.minimum_balance}
                                                            </div>
                                                        ) : null}
                                                    </td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap text-right">
                                                        <div className="inline-flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => openCreateTransaction(asset, 'in')}
                                                                title="Asset In"
                                                                className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition"
                                                            >
                                                                <Plus className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => openCreateTransaction(asset, 'out')}
                                                                title="Asset Out"
                                                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition"
                                                            >
                                                                <Minus className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => openEditAsset(asset)}
                                                                title="Edit Asset"
                                                                className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition"
                                                            >
                                                                <Pencil className="w-4 h-4" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td
                                                colSpan={7}
                                                className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                                            >
                                                No assets found.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination */}
                        {assets?.links && assets.links.length > 3 && (
                            <div className="px-5 py-3.5 border-t border-stone-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    Showing <span className="font-semibold">{assets.from || 0}</span> to{' '}
                                    <span className="font-semibold">{assets.to || 0}</span> of{' '}
                                    <span className="font-semibold">{assets.total || 0}</span> results
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                    {assets.links.map((link, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            disabled={!link.url}
                                            onClick={() => link.url && router.visit(link.url, { preserveState: true })}
                                            dangerouslySetInnerHTML={{ __html: link.label }}
                                            className={`min-w-[32px] h-8 px-2.5 rounded-lg text-xs font-medium transition ${
                                                link.active
                                                    ? 'bg-indigo-600 text-white'
                                                    : link.url
                                                      ? 'border border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                                                      : 'text-slate-400 opacity-50 cursor-not-allowed'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Create / Edit Asset Modal */}
            <ModalShell
                open={assetModalOpen}
                onClose={() => setAssetModalOpen(false)}
                title={editingAssetId ? 'Edit Asset' : 'Create Asset'}
                maxWidth="max-w-xl"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setAssetModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="asset-form"
                            disabled={savingAsset}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                        >
                            {savingAsset ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="asset-form" onSubmit={handleSaveAsset} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2 flex gap-2 items-end">
                        <div className="flex-1">
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                Item *
                            </label>
                            <select
                                required
                                value={assetForm.office_asset_item_id}
                                onChange={(e) =>
                                    setAssetForm((p) => ({ ...p, office_asset_item_id: e.target.value }))
                                }
                                className={inputCls}
                            >
                                <option value="">Select Item</option>
                                {items.map((item) => (
                                    <option key={item.id} value={item.id}>
                                        {item.name} ({item.category?.name || '-'})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button
                            type="button"
                            onClick={openCreateItem}
                            className="h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 shrink-0"
                        >
                            + New Item
                        </button>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Batch
                        </label>
                        <select
                            value={assetForm.asset_batch_id}
                            onChange={(e) => setAssetForm((p) => ({ ...p, asset_batch_id: e.target.value }))}
                            className={inputCls}
                        >
                            <option value="">No Batch</option>
                            {batches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.name} ({b.department?.name || '-'})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Branch *
                        </label>
                        <select
                            required
                            value={assetForm.branch_id}
                            onChange={(e) => setAssetForm((p) => ({ ...p, branch_id: e.target.value }))}
                            className={inputCls}
                        >
                            <option value="">Select Branch</option>
                            {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Department *
                        </label>
                        <select
                            required
                            value={assetForm.department_id}
                            onChange={(e) => setAssetForm((p) => ({ ...p, department_id: e.target.value }))}
                            className={inputCls}
                        >
                            <option value="">Select Department</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Cost
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={assetForm.cost}
                            onChange={(e) => setAssetForm((p) => ({ ...p, cost: e.target.value }))}
                            className={inputCls}
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Initial Balance *
                        </label>
                        <input
                            type="number"
                            min="0"
                            required
                            value={assetForm.balance}
                            onChange={(e) => setAssetForm((p) => ({ ...p, balance: e.target.value }))}
                            className={inputCls}
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Minimum Balance
                        </label>
                        <input
                            type="number"
                            min="0"
                            value={assetForm.minimum_balance}
                            onChange={(e) => setAssetForm((p) => ({ ...p, minimum_balance: e.target.value }))}
                            className={inputCls}
                        />
                    </div>

                    <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Photo
                        </label>
                        <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                setAssetForm((p) => ({
                                    ...p,
                                    photo: file,
                                    photoPreview: file ? URL.createObjectURL(file) : p.photoPreview,
                                }));
                            }}
                            className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                        />
                        {assetForm.photoPreview && (
                            <img
                                src={assetForm.photoPreview}
                                alt="Preview"
                                className="mt-2 h-20 w-20 object-cover rounded-xl border border-stone-200 dark:border-slate-700"
                            />
                        )}
                    </div>
                </form>
            </ModalShell>

            {/* Category CRUD Modal */}
            <ModalShell
                open={categoryCrudOpen}
                onClose={() => setCategoryCrudOpen(false)}
                title="Category Management"
                maxWidth="max-w-lg"
            >
                <div className="mb-3 flex justify-end">
                    <button
                        type="button"
                        onClick={openCreateCategory}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Category</span>
                    </button>
                </div>
                <div className="max-h-96 overflow-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-700">
                        <thead className="bg-stone-50 dark:bg-slate-800">
                            <tr className="text-xs font-semibold text-slate-500 dark:text-slate-300 uppercase">
                                <th className="px-4 py-2.5 text-left">Name</th>
                                <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                            {categories.length > 0 ? (
                                categories.map((cat) => (
                                    <tr key={cat.id}>
                                        <td className="px-4 py-2.5 text-sm text-slate-800 dark:text-slate-200">
                                            <div className="font-medium">{cat.name}</div>
                                            {cat.description && (
                                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                                    {cat.description}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                                            <button
                                                type="button"
                                                onClick={() => openEditCategory(cat)}
                                                className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                                            >
                                                <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteCategory(cat)}
                                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={2} className="px-4 py-6 text-center text-xs text-slate-400">
                                        No categories
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </ModalShell>

            {/* Item CRUD Modal */}
            <ModalShell
                open={itemCrudOpen}
                onClose={() => setItemCrudOpen(false)}
                title="Item Management"
                maxWidth="max-w-lg"
            >
                <div className="mb-3 flex justify-end">
                    <button
                        type="button"
                        onClick={openCreateItem}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Item</span>
                    </button>
                </div>
                <div className="max-h-96 overflow-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-700">
                        <thead className="bg-stone-50 dark:bg-slate-800">
                            <tr className="text-xs font-semibold text-slate-500 dark:text-slate-300 uppercase">
                                <th className="px-4 py-2.5 text-left">Name</th>
                                <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                            {items.length > 0 ? (
                                items.map((item) => (
                                    <tr key={item.id}>
                                        <td className="px-4 py-2.5 text-sm text-slate-800 dark:text-slate-200">
                                            <div className="font-medium">{item.name}</div>
                                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                                {item.category?.name || '-'}
                                            </div>
                                        </td>
                                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                                            <button
                                                type="button"
                                                onClick={() => openEditItem(item)}
                                                className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                                            >
                                                <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteItem(item)}
                                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={2} className="px-4 py-6 text-center text-xs text-slate-400">
                                        No items
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </ModalShell>

            {/* Batch CRUD Modal */}
            <ModalShell
                open={batchCrudOpen}
                onClose={() => setBatchCrudOpen(false)}
                title="Batch Management"
                maxWidth="max-w-lg"
            >
                <div className="mb-3 flex justify-end">
                    <button
                        type="button"
                        onClick={openCreateBatch}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Batch</span>
                    </button>
                </div>
                <div className="max-h-96 overflow-auto rounded-xl border border-stone-200 dark:border-slate-700">
                    <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-700">
                        <thead className="bg-stone-50 dark:bg-slate-800">
                            <tr className="text-xs font-semibold text-slate-500 dark:text-slate-300 uppercase">
                                <th className="px-4 py-2.5 text-left">Name</th>
                                <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                            {batches.length > 0 ? (
                                batches.map((batch) => (
                                    <tr key={batch.id}>
                                        <td className="px-4 py-2.5 text-sm text-slate-800 dark:text-slate-200">
                                            <div className="font-medium">{batch.name}</div>
                                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                                {batch.department?.name || '-'} · {formatMoney(batch.minimum_cost)} –{' '}
                                                {formatMoney(batch.maximum_cost)}
                                            </div>
                                        </td>
                                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                                            <button
                                                type="button"
                                                onClick={() => openEditBatch(batch)}
                                                className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100"
                                            >
                                                <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteBatch(batch)}
                                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={2} className="px-4 py-6 text-center text-xs text-slate-400">
                                        No batches
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </ModalShell>

            {/* Category Form Modal */}
            <ModalShell
                open={categoryModalOpen}
                onClose={() => setCategoryModalOpen(false)}
                title={editingCategoryId ? 'Edit Category' : 'Create Category'}
                maxWidth="max-w-md"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setCategoryModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="category-form"
                            disabled={savingCategory}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                            {savingCategory ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="category-form" onSubmit={handleSaveCategory} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Category Name *
                        </label>
                        <input
                            type="text"
                            required
                            value={categoryForm.name}
                            onChange={(e) => setCategoryForm((p) => ({ ...p, name: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Description
                        </label>
                        <textarea
                            rows={3}
                            value={categoryForm.description}
                            onChange={(e) => setCategoryForm((p) => ({ ...p, description: e.target.value }))}
                            className="w-full p-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Item Form Modal */}
            <ModalShell
                open={itemModalOpen}
                onClose={() => setItemModalOpen(false)}
                title={editingItemId ? 'Edit Item' : 'Create Item'}
                maxWidth="max-w-lg"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setItemModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="item-form"
                            disabled={savingItem}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                            {savingItem ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="item-form" onSubmit={handleSaveItem} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Item Name *
                        </label>
                        <input
                            type="text"
                            required
                            value={itemForm.name}
                            onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div className="flex gap-2 items-end">
                        <div className="flex-1">
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                Category *
                            </label>
                            <select
                                required
                                value={itemForm.asset_category_id}
                                onChange={(e) => setItemForm((p) => ({ ...p, asset_category_id: e.target.value }))}
                                className={inputCls}
                            >
                                <option value="">Select Category</option>
                                {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button
                            type="button"
                            onClick={openCreateCategory}
                            className="h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 shrink-0"
                        >
                            + New Category
                        </button>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Item Photo
                        </label>
                        <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                setItemForm((p) => ({
                                    ...p,
                                    photo: file,
                                    photoPreview: file ? URL.createObjectURL(file) : p.photoPreview,
                                }));
                            }}
                            className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                        />
                        {itemForm.photoPreview && (
                            <img
                                src={itemForm.photoPreview}
                                alt="Preview"
                                className="mt-2 h-20 w-20 object-cover rounded-xl border border-stone-200 dark:border-slate-700"
                            />
                        )}
                    </div>
                </form>
            </ModalShell>

            {/* Batch Form Modal */}
            <ModalShell
                open={batchModalOpen}
                onClose={() => setBatchModalOpen(false)}
                title={editingBatchId ? 'Edit Batch' : 'Create Batch'}
                maxWidth="max-w-lg"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setBatchModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="batch-form"
                            disabled={savingBatch}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                            {savingBatch ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="batch-form" onSubmit={handleSaveBatch} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Batch Name *
                        </label>
                        <input
                            type="text"
                            required
                            value={batchForm.name}
                            onChange={(e) => setBatchForm((p) => ({ ...p, name: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Department *
                        </label>
                        <select
                            required
                            value={batchForm.department_id}
                            onChange={(e) => setBatchForm((p) => ({ ...p, department_id: e.target.value }))}
                            className={inputCls}
                        >
                            <option value="">Select Department</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Minimum Cost *
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={batchForm.minimum_cost}
                            onChange={(e) => setBatchForm((p) => ({ ...p, minimum_cost: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Maximum Cost *
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={batchForm.maximum_cost}
                            onChange={(e) => setBatchForm((p) => ({ ...p, maximum_cost: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                </form>
            </ModalShell>

            {/* Transaction Modal */}
            <ModalShell
                open={txModalOpen}
                onClose={() => setTxModalOpen(false)}
                title={`Record Transaction (${txForm.type === 'in' ? 'In' : 'Out'}) · ${txForm.assetName}`}
                maxWidth="max-w-md"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setTxModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="tx-form"
                            disabled={savingTx}
                            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                            {savingTx ? 'Saving...' : 'Save'}
                        </button>
                    </>
                }
            >
                <form id="tx-form" onSubmit={handleSaveTransaction} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Quantity *
                        </label>
                        <input
                            type="number"
                            min="1"
                            required
                            value={txForm.quantity}
                            onChange={(e) => setTxForm((p) => ({ ...p, quantity: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Date *
                        </label>
                        <input
                            type="date"
                            required
                            value={txForm.date}
                            onChange={(e) => setTxForm((p) => ({ ...p, date: e.target.value }))}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Remark
                        </label>
                        <textarea
                            rows={3}
                            value={txForm.remark}
                            onChange={(e) => setTxForm((p) => ({ ...p, remark: e.target.value }))}
                            className="w-full p-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                            Attach Image
                        </label>
                        <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                setTxForm((p) => ({
                                    ...p,
                                    image: file,
                                    imagePreview: file ? URL.createObjectURL(file) : null,
                                }));
                            }}
                            className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                        />
                        {txForm.imagePreview && (
                            <img
                                src={txForm.imagePreview}
                                alt="Preview"
                                className="mt-2 h-20 w-20 object-cover rounded-xl border border-stone-200 dark:border-slate-700"
                            />
                        )}
                    </div>
                </form>
            </ModalShell>

            {/* Export Transactions Modal */}
            <ModalShell
                open={exportModalOpen}
                onClose={() => setExportModalOpen(false)}
                title="Export Transaction History Report"
                maxWidth="max-w-lg"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setExportModalOpen(false)}
                            className="h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleDownloadExport}
                            disabled={loadingExportCount || exportCount === 0}
                            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                        >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download Report</span>
                        </button>
                    </>
                }
            >
                <div className="space-y-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Filter and export office asset transaction history (Stock In / Stock Out) with branch name,
                        product name, quantities, and dates.
                    </p>

                    <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                            Date Range Filter
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">From Date</label>
                                <input
                                    type="date"
                                    value={exportForm.start_date}
                                    onChange={(e) => setExportForm((p) => ({ ...p, start_date: e.target.value }))}
                                    className={inputCls}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">To Date</label>
                                <input
                                    type="date"
                                    value={exportForm.end_date}
                                    onChange={(e) => setExportForm((p) => ({ ...p, end_date: e.target.value }))}
                                    className={inputCls}
                                />
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                            {[
                                ['this_month', 'This Month'],
                                ['last_month', 'Last Month'],
                                ['last_30_days', 'Last 30 Days'],
                                ['this_year', 'This Year'],
                                ['all', 'All Time'],
                            ].map(([key, label]) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => applyDatePreset(key)}
                                    className="px-2.5 py-1 text-[11px] font-medium rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-stone-200 dark:border-slate-800">
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                Branch
                            </label>
                            <select
                                value={exportForm.branch_id}
                                onChange={(e) => setExportForm((p) => ({ ...p, branch_id: e.target.value }))}
                                className={inputCls}
                            >
                                <option value="">All Branches</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                Category
                            </label>
                            <select
                                value={exportForm.category_id}
                                onChange={(e) => setExportForm((p) => ({ ...p, category_id: e.target.value }))}
                                className={inputCls}
                            >
                                <option value="">All Categories</option>
                                {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                Transaction Type
                            </label>
                            <select
                                value={exportForm.type}
                                onChange={(e) => setExportForm((p) => ({ ...p, type: e.target.value }))}
                                className={inputCls}
                            >
                                <option value="all">All Types (In &amp; Out)</option>
                                <option value="in">In (Stock In)</option>
                                <option value="out">Out (Stock Out)</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                                File Format
                            </label>
                            <select
                                value={exportForm.format}
                                onChange={(e) => setExportForm((p) => ({ ...p, format: e.target.value }))}
                                className={inputCls}
                            >
                                <option value="xlsx">Excel (.xlsx)</option>
                                <option value="csv">CSV (.csv)</option>
                            </select>
                        </div>
                    </div>

                    <div className="bg-stone-50 dark:bg-slate-800/60 p-3 rounded-xl flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">Matching Transactions:</span>
                        {loadingExportCount ? (
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                        ) : (
                            <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                    exportCount > 0
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                        : 'bg-stone-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                }`}
                            >
                                {formatInt(exportCount)} record(s) found
                            </span>
                        )}
                    </div>
                </div>
            </ModalShell>
        </AppLayout>
    );
}
