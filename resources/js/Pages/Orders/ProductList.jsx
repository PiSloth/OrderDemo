import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';
import { Building2, Clock, History, Loader2, Package, Pencil, Plus, Trash2, Truck, X } from 'lucide-react';

const BLANK_FORM = {
    product_name: '',
    odoo_reference: '',
    gold_type: '',
    item_name: '',
    category: '',
    goldsmith: '',
    length: '',
};

const FORM_FIELDS = [
    { key: 'product_name', label: 'Product Name', required: true, placeholder: 'e.g. Gold Chain 18K' },
    { key: 'odoo_reference', label: 'Odoo Reference', required: false, placeholder: 'e.g. ODOO-GD-102' },
    { key: 'category', label: 'Category', required: false, placeholder: 'e.g. Chain, Ring, Bangle' },
    { key: 'gold_type', label: 'Gold Type', required: false, placeholder: 'e.g. 16P, 15P, 18K' },
    { key: 'item_name', label: 'Item Name', required: false, placeholder: 'Item sub-name' },
    { key: 'goldsmith', label: 'Goldsmith', required: false, placeholder: 'Goldsmith name' },
    { key: 'length', label: 'Length', required: false, placeholder: 'e.g. 18", 20cm' },
];

export default function ProductList({
    products = [],
    meta = { current_page: 1, per_page: 25, total: 0 },
    filters = {},
    categories = [],
    goldTypes = [],
    can = { create: false, edit: false, delete: false },
}) {
    const [search, setSearch] = useState(filters.search || '');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(BLANK_FORM);
    const [saving, setSaving] = useState(false);

    // Product Supplier Order & Price History Right Drawer
    const [historyProduct, setHistoryProduct] = useState(null);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historySummary, setHistorySummary] = useState(null);
    const [historyRows, setHistoryRows] = useState([]);
    const [historySupplierFilter, setHistorySupplierFilter] = useState('');

    const openHistoryDrawer = useCallback(async (product) => {
        setHistoryProduct(product);
        setHistorySupplierFilter('');
        setHistoryRows([]);
        setHistorySummary(null);
        setHistoryLoading(true);
        try {
            const res = await axios.get(`/order/products/${product.id}/order-history`);
            setHistorySummary(res.data?.summary || null);
            setHistoryRows(res.data?.histories || []);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to load order price history.');
        } finally {
            setHistoryLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!historyProduct) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setHistoryProduct(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [historyProduct]);

    const historySuppliers = useMemo(() => {
        const set = new Set();
        historyRows.forEach((r) => {
            if (r.supplier_name) set.add(r.supplier_name);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [historyRows]);

    const filteredHistoryRows = useMemo(() => {
        if (!historySupplierFilter) return historyRows;
        return historyRows.filter((r) => r.supplier_name === historySupplierFilter);
    }, [historyRows, historySupplierFilter]);

    const visitWithFilters = (patch, resetPage = true) => {
        const next = {
            ...filters,
            ...patch,
            page: resetPage ? 1 : patch.page ?? meta.current_page,
        };
        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined) {
                query[k] = v;
            }
        });
        router.get('/order/products', query, { preserveState: true, replace: true });
    };

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const timer = setTimeout(() => {
            visitWithFilters({ search });
        }, 300);
        return () => clearTimeout(timer);
    }, [search]);

    const openDrawer = (product = null) => {
        if (product && !can.edit) return;
        if (!product && !can.create) return;
        setEditing(product);
        setForm(
            product
                ? Object.fromEntries(Object.keys(BLANK_FORM).map((k) => [k, product[k] || '']))
                : BLANK_FORM
        );
        setDrawerOpen(true);
    };

    const handleSave = (e) => {
        e.preventDefault();
        setSaving(true);
        const options = {
            preserveScroll: true,
            onSuccess: () => {
                toast.success(editing ? 'Product updated.' : 'Product created.');
                setDrawerOpen(false);
                setEditing(null);
            },
            onError: (errors) => {
                const firstErr = Object.values(errors || {})[0];
                toast.error(firstErr || 'Failed to save product.');
            },
            onFinish: () => setSaving(false),
        };
        if (editing) {
            router.put(`/order/products/${editing.id}`, form, options);
        } else {
            router.post('/order/products', form, options);
        }
    };

    const handleDelete = (product) => {
        if (!can.delete) return;
        if (!window.confirm(`Delete "${product.product_name}"?`)) return;
        router.delete(`/order/products/${product.id}`, {
            preserveScroll: true,
            onSuccess: () => toast.success('Product deleted.'),
            onError: (errors) => {
                const firstErr = Object.values(errors || {})[0];
                toast.error(firstErr || 'Cannot delete this product.');
            },
        });
    };

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (filters.category) {
            chips.push({
                key: 'category',
                label: `Category: ${filters.category}`,
                onRemove: () => visitWithFilters({ category: '' }),
            });
        }
        if (filters.gold_type) {
            chips.push({
                key: 'gold_type',
                label: `Gold Type: ${filters.gold_type}`,
                onRemove: () => visitWithFilters({ gold_type: '' }),
            });
        }
        return chips;
    }, [filters.category, filters.gold_type]);

    const clearAllFilters = () => {
        setSearch('');
        router.get('/order/products', {}, { preserveState: true, replace: true });
    };

    const columns = useMemo(() => {
        const cols = [
            {
                id: 'product',
                header: 'Product',
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div className="flex items-center gap-2.5 min-w-[220px]">
                            {p.image_path ? (
                                <img
                                    src={`/storage/${p.image_path}`}
                                    alt=""
                                    className="w-8 h-8 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
                                />
                            ) : (
                                <div className="w-8 h-8 rounded-lg bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                    <Package className="w-4 h-4" />
                                </div>
                            )}
                            <div className="min-w-0">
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
                                {p.item_name && (
                                    <div className="text-[11px] text-slate-500 truncate">{p.item_name}</div>
                                )}
                            </div>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'category',
                header: 'Category',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-700 dark:text-slate-300">{getValue() || '—'}</span>
                ),
            },
            {
                accessorKey: 'gold_type',
                header: 'Gold Type',
                cell: ({ getValue }) =>
                    getValue() ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                            {getValue()}
                        </span>
                    ) : (
                        <span className="text-slate-400">—</span>
                    ),
            },
            {
                accessorKey: 'goldsmith',
                header: 'Goldsmith',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-600 dark:text-slate-400">{getValue() || '—'}</span>
                ),
            },
            {
                accessorKey: 'length',
                header: 'Length',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {getValue() || '—'}
                    </span>
                ),
            },
        ];

        cols.push({
            id: 'actions',
            header: 'Actions',
            meta: { align: 'right' },
            cell: ({ row }) => {
                const p = row.original;
                const historyCount = Number(p.supplier_order_histories_count || 0);
                return (
                    <div
                        className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => openHistoryDrawer(p)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition"
                            title="View supplier order & price history"
                        >
                            <History className="w-3.5 h-3.5" />
                            <span>History</span>
                            {historyCount > 0 && (
                                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">
                                    {historyCount}
                                </span>
                            )}
                        </button>
                        {can.edit && (
                            <button
                                type="button"
                                onClick={() => openDrawer(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                            >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit
                            </button>
                        )}
                        {can.delete && (
                            <button
                                type="button"
                                onClick={() => handleDelete(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                            </button>
                        )}
                    </div>
                );
            },
        });

        return cols;
    }, [can.edit, can.delete, openHistoryDrawer]);

    const filterContent = (
        <>
            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Category
                </label>
                <select
                    value={filters.category || ''}
                    onChange={(e) => visitWithFilters({ category: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="">All Categories</option>
                    {categories.map((c) => (
                        <option key={c} value={c}>
                            {c}
                        </option>
                    ))}
                </select>
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Gold Type
                </label>
                <select
                    value={filters.gold_type || ''}
                    onChange={(e) => visitWithFilters({ gold_type: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                >
                    <option value="">All Gold Types</option>
                    {goldTypes.map((gt) => (
                        <option key={gt} value={gt}>
                            {gt}
                        </option>
                    ))}
                </select>
            </div>
        </>
    );

    return (
        <>
            <AppListPage
                title="Product List"
                subtitle="Manage catalog products used in orders and supplier quotes."
                headerEndActions={
                    can.create ? (
                        <AppButton
                            variant="primary"
                            size="sm"
                            iconOnlyOnMobile
                            title="Add Product"
                            aria-label="Add Product"
                            leftIcon={<Plus className="h-3.5 w-3.5" />}
                            onClick={() => openDrawer()}
                        >
                            Add Product
                        </AppButton>
                    ) : null
                }
                filterContent={filterContent}
                activeFilterChips={activeFilterChips}
                onClearAllFilters={clearAllFilters}
                data={products}
                columns={columns}
                getRowId={(row) => String(row.id)}
                onRowClick={can.edit ? (row) => openDrawer(row) : undefined}
                searchValue={search}
                onSearchChange={setSearch}
                searchPlaceholder="Search name, Odoo ref, category, length..."
                emptyMessage="No products match the selected filters."
                pagination={{
                    currentPage: meta.current_page,
                    perPage: meta.per_page,
                    total: meta.total,
                }}
                onPageChange={(page, perPage) => visitWithFilters({ page, per_page: perPage }, false)}
                summary={{
                    leftLabel: 'Total Products',
                    leftValue: meta.total,
                }}
            />

            {/* Create / Edit Right Drawer */}
            {drawerOpen && (
                <div
                    className="fixed inset-0 z-[1400] flex justify-end bg-black/40 backdrop-blur-[2px]"
                    onMouseDown={(e) => e.target === e.currentTarget && setDrawerOpen(false)}
                >
                    <form
                        onSubmit={handleSave}
                        className="flex h-full w-full max-w-lg flex-col bg-[#FAF8F5] dark:bg-slate-900 shadow-2xl border-l border-stone-200 dark:border-slate-800"
                    >
                        <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                    {editing ? 'Edit Product' : 'Add Product'}
                                </h2>
                                <p className="text-xs text-slate-500">
                                    {editing
                                        ? `Update details for ${editing.product_name}`
                                        : 'Create a new product in the order catalog.'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDrawerOpen(false)}
                                aria-label="Close"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-stone-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex-1 space-y-4 overflow-y-auto p-5">
                            {FORM_FIELDS.map(({ key, label, required, placeholder }) => (
                                <label key={key} className="block">
                                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                        {label}
                                        {required && <span className="text-rose-500 ml-0.5">*</span>}
                                    </span>
                                    <input
                                        type="text"
                                        required={required}
                                        placeholder={placeholder}
                                        value={form[key]}
                                        onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                                        className="mt-1.5 w-full h-9 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    />
                                </label>
                            ))}
                        </div>

                        <div className="flex items-center justify-end gap-2 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
                            <AppButton type="button" variant="outline" size="sm" onClick={() => setDrawerOpen(false)}>
                                Cancel
                            </AppButton>
                            <AppButton type="submit" variant="primary" size="sm" disabled={saving}>
                                {saving ? 'Saving...' : editing ? 'Update Product' : 'Create Product'}
                            </AppButton>
                        </div>
                    </form>
                </div>
            )}

            {/* Product Supplier Order & Price History Right Drawer */}
            {historyProduct && (
                <div
                    className="fixed inset-0 z-[1400] flex justify-end bg-black/40 backdrop-blur-[2px]"
                    onMouseDown={(e) => e.target === e.currentTarget && setHistoryProduct(null)}
                >
                    <aside
                        aria-label="Product Order & Price History"
                        className="flex h-full w-full max-w-2xl flex-col bg-[#FAF8F5] dark:bg-slate-900 shadow-2xl border-l border-stone-200 dark:border-slate-800"
                    >
                        <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
                            <div className="min-w-0">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                                    <History className="w-3.5 h-3.5" />
                                    Supplier Order &amp; Price History
                                </div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                                    {historyProduct.length && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                                            {historyProduct.length}
                                        </span>
                                    )}
                                    {historyProduct.odoo_reference && (
                                        <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                            [{historyProduct.odoo_reference}]
                                        </span>
                                    )}
                                    {historyProduct.product_name}
                                </h2>
                                <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                                    {historyProduct.gold_type && <span>{historyProduct.gold_type}</span>}
                                    {historyProduct.category && <span>· {historyProduct.category}</span>}
                                    {historyProduct.item_name && <span>· {historyProduct.item_name}</span>}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setHistoryProduct(null)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Summary Strip */}
                        {historySummary && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 px-5 py-3 bg-white/80 dark:bg-slate-900/80 border-b border-stone-200 dark:border-slate-800 text-xs">
                                <div className="rounded-xl border border-stone-200 dark:border-slate-800 px-3 py-2">
                                    <div className="text-[10px] text-slate-500">Approved Orders</div>
                                    <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                                        {historySummary.record_count}
                                    </div>
                                </div>
                                <div className="rounded-xl border border-stone-200 dark:border-slate-800 px-3 py-2">
                                    <div className="text-[10px] text-slate-500">Total Qty</div>
                                    <div className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                        {historySummary.total_qty} pcs
                                    </div>
                                </div>
                                <div className="rounded-xl border border-stone-200 dark:border-slate-800 px-3 py-2">
                                    <div className="text-[10px] text-slate-500">Total Grams</div>
                                    <div className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                                        {Number(historySummary.total_grams || 0).toLocaleString()} g
                                    </div>
                                </div>
                                <div className="rounded-xl border border-stone-200 dark:border-slate-800 px-3 py-2">
                                    <div className="text-[10px] text-slate-500">Suppliers Used</div>
                                    <div className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                        {historySummary.supplier_count}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Filter by supplier inside drawer */}
                        {historySuppliers.length > 1 && (
                            <div className="px-5 py-2.5 border-b border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-500 font-medium">Filter Supplier:</span>
                                <select
                                    value={historySupplierFilter}
                                    onChange={(e) => setHistorySupplierFilter(e.target.value)}
                                    className="h-8 px-2.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                                >
                                    <option value="">All Suppliers ({historySuppliers.length})</option>
                                    {historySuppliers.map((sup) => (
                                        <option key={sup} value={sup}>
                                            {sup}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* History List */}
                        <div className="flex-1 overflow-y-auto p-5 space-y-3">
                            {historyLoading ? (
                                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
                                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                                    Loading supplier order history...
                                </div>
                            ) : filteredHistoryRows.length === 0 ? (
                                <div className="rounded-2xl border border-dashed border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-10 text-center space-y-1.5">
                                    <History className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                        No approved supplier order history yet
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                        History is recorded automatically whenever an approver confirms a supplier to order this product.
                                    </p>
                                </div>
                            ) : (
                                filteredHistoryRows.map((h) => (
                                    <div
                                        key={h.id}
                                        className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 p-3.5 space-y-2 text-xs shadow-2xs"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                                    <Truck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                                    <span className="truncate">{h.supplier_name}</span>
                                                </div>
                                                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                                    <Link
                                                        href={`/order/orders/${h.order_id}`}
                                                        className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                    >
                                                        {h.order_number}
                                                    </Link>
                                                    <span className="inline-flex items-center gap-0.5">
                                                        <Building2 className="w-3 h-3" />
                                                        {h.branch_name}
                                                    </span>
                                                    <span className="px-1.5 py-0.5 rounded-full bg-stone-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                                                        {h.order_status_name}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums">
                                                    <Clock className="w-3 h-3" />
                                                    {h.approved_at || '-'}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    by {h.approved_by_name}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-stone-100 dark:border-slate-700/70 tabular-nums">
                                            <div>
                                                <span className="block text-[10px] text-slate-400">Qty</span>
                                                <span className="font-bold text-slate-900 dark:text-white">
                                                    {h.qty} pcs
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-slate-400">အလျော့တွက်</span>
                                                <span className="font-semibold text-amber-700 dark:text-amber-300">
                                                    {h.youktwat} g
                                                    {h.youktwat_in_kpy ? ` (${h.youktwat_in_kpy})` : ''}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-slate-400">လက်ခ / Unit</span>
                                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                    {Number(h.laukkha || 0).toLocaleString()}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-slate-400">Total လက်ခ</span>
                                                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                                    {Number(h.total_laukkha || 0).toLocaleString()}
                                                </span>
                                            </div>
                                        </div>

                                        {(h.supplier_detail || h.remark || h.total_grams > 0) && (
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 pt-1">
                                                {h.total_grams > 0 && (
                                                    <div>
                                                        Est. Total Grams: <strong>{Number(h.total_grams).toLocaleString()} g</strong>
                                                        {(h.weight_min !== null || h.weight_max !== null) &&
                                                            ` (${h.weight_min ?? '-'} – ${h.weight_max ?? '-'} g/unit)`}
                                                    </div>
                                                )}
                                                {h.supplier_detail && (
                                                    <div>
                                                        Detail: <span className="text-slate-700 dark:text-slate-300">{h.supplier_detail}</span>
                                                    </div>
                                                )}
                                                {h.remark && (
                                                    <div className="italic text-slate-400">Remark: {h.remark}</div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>
                    </aside>
                </div>
            )}
        </>
    );
}
