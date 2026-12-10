import React, { useState, useMemo } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Package, Plus } from 'lucide-react';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';

const MOVEMENT_TYPES = [
    { value: 'ordered', label: 'Ordered' },
    { value: 'arrived', label: 'Arrived (Order)' },
    { value: 'direct_arrival', label: 'Direct Arrival (No Order)' },
    { value: 'closed', label: 'Closed' },
    { value: 'returned', label: 'Returned' },
    { value: 'adjustment', label: 'Adjustment' },
];

export default function ProductMovements({
    movements = [],
    filters = {},
    products = [],
    departments = [],
    branches = [],
}) {
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        product_id: '',
        qty: 1,
        actual_weight_g: '',
        branch_id: '',
        department_id: '',
        remark: '',
    });

    const visitWithFilters = (patch) => {
        const next = { ...filters, ...patch };
        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined) query[k] = v;
        });
        router.get('/order/movements', query, { preserveState: true, replace: true });
    };

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return movements;
        return movements.filter(
            (m) =>
                String(m.product?.odoo_reference || '').toLowerCase().includes(q) ||
                String(m.product?.product_name || '').toLowerCase().includes(q) ||
                String(m.movement_type || '').toLowerCase().includes(q) ||
                String(m.remark || '').toLowerCase().includes(q)
        );
    }, [movements, search]);

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (filters.movement_type) {
            chips.push({
                key: 'movement_type',
                label: `Type: ${filters.movement_type}`,
                onRemove: () => visitWithFilters({ movement_type: '' }),
            });
        }
        if (filters.product_id) {
            const p = products.find((x) => String(x.id) === String(filters.product_id));
            chips.push({
                key: 'product_id',
                label: `Product: ${p?.product_name || filters.product_id}`,
                onRemove: () => visitWithFilters({ product_id: '' }),
            });
        }
        if (filters.department_id) {
            const d = departments.find((x) => String(x.id) === String(filters.department_id));
            chips.push({
                key: 'department_id',
                label: `Dept: ${d?.name || filters.department_id}`,
                onRemove: () => visitWithFilters({ department_id: '' }),
            });
        }
        if (filters.branch_id) {
            const b = branches.find((x) => String(x.id) === String(filters.branch_id));
            chips.push({
                key: 'branch_id',
                label: `Branch: ${b?.name || filters.branch_id}`,
                onRemove: () => visitWithFilters({ branch_id: '' }),
            });
        }
        return chips;
    }, [filters, products, departments, branches]);

    const columns = useMemo(
        () => [
            {
                accessorKey: 'occurred_at',
                header: 'Date',
                cell: ({ getValue }) => (
                    <span className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {getValue() ? new Date(getValue()).toLocaleString() : '-'}
                    </span>
                ),
            },
            {
                id: 'product',
                header: 'Product',
                accessorFn: (row) => `${row.product?.odoo_reference || ''} ${row.product?.product_name || ''}`,
                cell: ({ row }) => (
                    <span className="font-medium text-slate-900 dark:text-white">
                        {row.original.product?.odoo_reference ? (
                            <span className="text-indigo-600 dark:text-indigo-400 mr-1">
                                [{row.original.product.odoo_reference}]
                            </span>
                        ) : null}
                        {row.original.product?.product_name || '-'}
                    </span>
                ),
            },
            {
                accessorKey: 'movement_type',
                header: 'Type',
                cell: ({ getValue }) => {
                    const t = getValue();
                    return (
                        <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                                t === 'direct_arrival'
                                    ? 'bg-sky-100 text-sky-800'
                                    : t === 'arrived'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : t === 'returned'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                        >
                            {t}
                        </span>
                    );
                },
            },
            {
                accessorKey: 'qty',
                header: 'Qty',
                cell: ({ getValue }) => <span className="font-bold tabular-nums">{getValue()}</span>,
            },
            {
                accessorKey: 'actual_weight_g',
                header: 'Weight (g)',
                cell: ({ getValue }) => <span className="tabular-nums">{getValue() ?? '—'}</span>,
            },
            {
                accessorKey: 'order_id',
                header: 'Order',
                cell: ({ row, getValue }) =>
                    getValue() ? (
                        <Link
                            href={`/order/orders/${getValue()}`}
                            className="text-indigo-600 hover:underline font-semibold whitespace-nowrap"
                        >
                            {row.original.order?.order_number || `Order #${getValue()}`}
                        </Link>
                    ) : (
                        <span className="text-slate-400 text-xs">No Order</span>
                    ),
            },
            {
                id: 'remark',
                header: 'By / Remark',
                accessorFn: (row) => `${row.user?.name || 'System'} ${row.remark || ''}`,
                cell: ({ row }) => (
                    <span className="text-xs text-slate-500">
                        {row.original.user?.name || 'System'}
                        {row.original.remark ? ` · ${row.original.remark}` : ''}
                    </span>
                ),
            },
        ],
        []
    );

    const handleDirectArrival = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await axios.post('/order/movements/direct-arrival', {
                ...form,
                branch_id: form.branch_id || null,
                department_id: form.department_id || null,
                actual_weight_g: form.actual_weight_g || null,
            });
            toast.success('Direct arrival recorded.');
            setModalOpen(false);
            setForm({ product_id: '', qty: 1, actual_weight_g: '', branch_id: '', department_id: '', remark: '' });
            router.reload();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to record direct arrival.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <AppListPage
            title="Product Movement Ledger"
            subtitle="Tracks ordered, arrived, closed, returned, and non-order direct arrivals per product."
            headerEndActions={
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    title="Direct Arrival (No Order)"
                    aria-label="Direct Arrival (No Order)"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setModalOpen(true)}
                >
                    Direct Arrival (No Order)
                </AppButton>
            }
            filterContent={
                <>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Movement Type
                        </label>
                        <select
                            value={filters.movement_type || ''}
                            onChange={(e) => visitWithFilters({ movement_type: e.target.value })}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Types</option>
                            {MOVEMENT_TYPES.map((mt) => (
                                <option key={mt.value} value={mt.value}>
                                    {mt.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Product
                        </label>
                        <select
                            value={filters.product_id || ''}
                            onChange={(e) => visitWithFilters({ product_id: e.target.value })}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Products</option>
                            {products.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.odoo_reference ? `[${p.odoo_reference}] ` : ''}
                                    {p.product_name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Department
                        </label>
                        <select
                            value={filters.department_id || ''}
                            onChange={(e) => visitWithFilters({ department_id: e.target.value })}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Departments</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Branch
                        </label>
                        <select
                            value={filters.branch_id || ''}
                            onChange={(e) => visitWithFilters({ branch_id: e.target.value })}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Branches</option>
                            {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.name}
                                </option>
                            ))}
                        </select>
                    </div>
                </>
            }
            activeFilterChips={activeFilterChips}
            onClearAllFilters={() => router.get('/order/movements', {}, { preserveState: true, replace: true })}
            data={filteredRows}
            columns={columns}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search product, Odoo ref, type, remark..."
            emptyMessage="No product movements recorded yet."
            summary={{
                leftLabel: 'Movements Shown',
                leftValue: filteredRows.length,
                centerLabel: 'Total Qty',
                centerValue: filteredRows.reduce((s, m) => s + Number(m.qty || 0), 0),
            }}
        >
            {/* Direct Arrival Modal */}
            {modalOpen && (
                <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
                    <form
                        onSubmit={handleDirectArrival}
                        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4"
                    >
                        <h3 className="text-base font-bold flex items-center gap-2">
                            <Package className="w-4 h-4 text-indigo-500" />
                            Record Direct Arrival (Without Order)
                        </h3>

                        <div>
                            <label className="block text-xs font-semibold mb-1">Product *</label>
                            <select
                                required
                                value={form.product_id}
                                onChange={(e) => setForm({ ...form, product_id: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                            >
                                <option value="">Select Product...</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.odoo_reference ? `[${p.odoo_reference}] ` : ''}
                                        {p.product_name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold mb-1">Arrived Qty *</label>
                                <input
                                    type="number"
                                    min={1}
                                    required
                                    value={form.qty}
                                    onChange={(e) => setForm({ ...form, qty: e.target.value })}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Actual Weight (g)</label>
                                <input
                                    type="number"
                                    step="0.001"
                                    min={0}
                                    value={form.actual_weight_g}
                                    onChange={(e) => setForm({ ...form, actual_weight_g: e.target.value })}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold mb-1">Branch</label>
                                <select
                                    value={form.branch_id}
                                    onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                                >
                                    <option value="">My Branch</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Department</label>
                                <select
                                    value={form.department_id}
                                    onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                                >
                                    <option value="">My Department</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>
                                            {d.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold mb-1">Remark</label>
                            <input
                                type="text"
                                value={form.remark}
                                onChange={(e) => setForm({ ...form, remark: e.target.value })}
                                placeholder="e.g. Direct goldsmith delivery"
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                            />
                        </div>

                        <div className="flex justify-end gap-2">
                            <AppButton variant="outline" onClick={() => setModalOpen(false)}>
                                Cancel
                            </AppButton>
                            <AppButton type="submit" variant="primary" disabled={saving}>
                                {saving ? 'Saving...' : 'Save Direct Arrival'}
                            </AppButton>
                        </div>
                    </form>
                </div>
            )}
        </AppListPage>
    );
}
