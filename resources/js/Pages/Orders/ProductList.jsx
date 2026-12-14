import React, { useState, useMemo, useEffect } from 'react';
import { router } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';
import { Package, Pencil, Plus, Trash2, X } from 'lucide-react';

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

        if (can.edit || can.delete) {
            cols.push({
                id: 'actions',
                header: 'Actions',
                meta: { align: 'right' },
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div
                            className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                        >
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
        }

        return cols;
    }, [can.edit, can.delete]);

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
        </>
    );
}
