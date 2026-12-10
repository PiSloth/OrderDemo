import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { AppFilterPopover } from '../../Components/UI/AppFilterPopover';
import { ProductSelect } from '../../Components/UI/ProductSelect';
import {
    Building2,
    Edit3,
    Package,
    Phone,
    Plus,
    RefreshCw,
    Save,
    Search,
    Truck,
    X,
} from 'lucide-react';

// Helper: convert grams to Myanmar Kyat / Pae / Yway (1 Kyat = 16.606g, 16 Pae = 1 Kyat, 8 Yway = 1 Pae)
function gramsToKpy(grams) {
    const g = Number(grams);
    if (!Number.isFinite(g) || g <= 0) return '';
    const totalKyat = g / 16.606;
    const kyat = Math.floor(totalKyat);
    const remPae = (totalKyat - kyat) * 16;
    const pae = Math.floor(remPae);
    const yway = Math.round((remPae - pae) * 8 * 100) / 100;
    const parts = [];
    if (kyat > 0) parts.push(`${kyat} ကျပ်`);
    if (pae > 0) parts.push(`${pae} ပဲ`);
    if (yway > 0 || parts.length === 0) parts.push(`${yway} ရွေး`);
    return parts.join(' ');
}

const EMPTY_SUPPLIER_FORM = {
    id: null,
    name: '',
    phone: '',
    address: '',
    error_rate: '0',
    remark: '',
};

const EMPTY_PRODUCT_FORM = {
    id: null,
    supplier_id: '',
    product_id: '',
    quality_id: '',
    design_id: '',
    detail: '',
    color: '',
    weight: '',
    weight_in_kpy: '',
    youktwat: '',
    youktwat_in_kpy: '',
    laukkha: '',
    lead_time_days: '30',
    product_remark: '',
};

export default function SupplierConfig({
    suppliers = [],
    supplierProducts = [],
    qualities = [],
    designs = [],
    products = [],
    filters = {},
}) {
    const [activeTab, setActiveTab] = useState('products'); // 'products' | 'suppliers'
    const [search, setSearch] = useState(filters.search || '');
    const [submitting, setSubmitting] = useState(false);

    // Supplier Right Drawer
    const [supplierDrawerOpen, setSupplierDrawerOpen] = useState(false);
    const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER_FORM);

    // Supplier Product Right Drawer
    const [productDrawerOpen, setProductDrawerOpen] = useState(false);
    const [productForm, setProductForm] = useState(EMPTY_PRODUCT_FORM);
    const [selectedLinkedProduct, setSelectedLinkedProduct] = useState(null);

    const visitWithFilters = (patch) => {
        const next = { ...filters, ...patch };
        const query = {};
        Object.entries(next).forEach(([k, v]) => {
            if (v !== '' && v !== null && v !== undefined) query[k] = v;
        });
        router.get('/order/addsupplier', query, { preserveState: true, replace: true });
    };

    useEffect(() => {
        if (search === (filters.search || '')) return;
        const t = setTimeout(() => visitWithFilters({ search }), 300);
        return () => clearTimeout(t);
    }, [search, filters.search]);

    useEffect(() => {
        if (!supplierDrawerOpen && !productDrawerOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setSupplierDrawerOpen(false);
                setProductDrawerOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [supplierDrawerOpen, productDrawerOpen]);

    const filteredSuppliers = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return suppliers;
        return suppliers.filter((s) =>
            [s.name, s.phone, s.address, s.remark].filter(Boolean).join(' ').toLowerCase().includes(q)
        );
    }, [suppliers, search]);

    const openNewSupplier = () => {
        setSupplierForm(EMPTY_SUPPLIER_FORM);
        setSupplierDrawerOpen(true);
    };

    const openEditSupplier = (s) => {
        setSupplierForm({
            id: s.id,
            name: s.name || '',
            phone: s.phone || '',
            address: s.address || '',
            error_rate: s.error_rate ?? '0',
            remark: s.remark || '',
        });
        setSupplierDrawerOpen(true);
    };

    const openNewProduct = () => {
        setSelectedLinkedProduct(null);
        setProductForm({
            ...EMPTY_PRODUCT_FORM,
            supplier_id: filters.supplier_id || String(suppliers[0]?.id || ''),
            quality_id: String(qualities[0]?.id || ''),
            design_id: String(designs[0]?.id || ''),
        });
        setProductDrawerOpen(true);
    };

    const openEditProduct = (sp) => {
        setSelectedLinkedProduct(sp.product || null);
        setProductForm({
            id: sp.id,
            supplier_id: String(sp.supplier_id || ''),
            product_id: sp.product_id ? String(sp.product_id) : '',
            quality_id: String(sp.quality_id || ''),
            design_id: String(sp.design_id || ''),
            detail: sp.detail || '',
            color: sp.color || '',
            weight: sp.weight ?? '',
            weight_in_kpy: sp.weight_in_kpy || '',
            youktwat: sp.youktwat ?? '',
            youktwat_in_kpy: sp.youktwat_in_kpy || '',
            laukkha: sp.laukkha ?? '',
            lead_time_days: sp.lead_time_days ?? '',
            product_remark: sp.product_remark || '',
        });
        setProductDrawerOpen(true);
    };

    const handleSaveSupplier = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = {
                name: supplierForm.name,
                phone: supplierForm.phone,
                address: supplierForm.address,
                error_rate: supplierForm.error_rate === '' ? 0 : Number(supplierForm.error_rate),
                remark: supplierForm.remark,
            };
            const res = supplierForm.id
                ? await axios.put(`/order/suppliers/${supplierForm.id}`, payload)
                : await axios.post('/order/suppliers', payload);
            toast.success(res.data?.message || 'Supplier saved.');
            setSupplierDrawerOpen(false);
            router.reload({ preserveScroll: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to save supplier.';
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleSaveProduct = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = {
                supplier_id: Number(productForm.supplier_id),
                product_id: productForm.product_id ? Number(productForm.product_id) : null,
                quality_id: Number(productForm.quality_id),
                design_id: Number(productForm.design_id),
                detail: productForm.detail,
                color: productForm.color,
                weight: Number(productForm.weight || 0),
                weight_in_kpy: productForm.weight_in_kpy || gramsToKpy(productForm.weight),
                youktwat: productForm.youktwat === '' ? 0 : Number(productForm.youktwat),
                youktwat_in_kpy: productForm.youktwat_in_kpy || gramsToKpy(productForm.youktwat),
                laukkha: productForm.laukkha === '' ? 0 : Number(productForm.laukkha),
                lead_time_days: productForm.lead_time_days === '' ? null : Number(productForm.lead_time_days),
                product_remark: productForm.product_remark,
            };
            const res = productForm.id
                ? await axios.put(`/order/supplier-products/${productForm.id}`, payload)
                : await axios.post('/order/supplier-products', payload);
            toast.success(res.data?.message || 'Supplier product saved.');
            setProductDrawerOpen(false);
            router.reload({ preserveScroll: true });
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to save supplier product.';
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const activeFilterCount = filters.supplier_id ? 1 : 0;

    return (
        <AppLayout
            title="Supplier Config"
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        Supplier Configuration
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {suppliers.length} supplier(s) · {supplierProducts.length} catalog item(s)
                    </p>
                </div>
            }
            actions={
                <div className="flex items-center gap-2">
                    <div className="relative hidden md:block w-52 lg:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search supplier, detail, design..."
                            className="w-full h-9 pl-8 pr-7 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <AppFilterPopover
                        activeCount={activeFilterCount}
                        onClear={() => visitWithFilters({ supplier_id: '' })}
                    >
                        <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Filter by Supplier
                            </label>
                            <select
                                value={filters.supplier_id || ''}
                                onChange={(e) => visitWithFilters({ supplier_id: e.target.value })}
                                className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                            >
                                <option value="">All Suppliers</option>
                                {suppliers.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </AppFilterPopover>

                    <AppButton
                        variant="outline"
                        size="sm"
                        iconOnlyOnMobile
                        title="Add New Supplier"
                        aria-label="Add New Supplier"
                        leftIcon={<Building2 className="w-3.5 h-3.5" />}
                        onClick={openNewSupplier}
                    >
                        New Supplier
                    </AppButton>

                    <AppButton
                        variant="primary"
                        size="sm"
                        iconOnlyOnMobile
                        title="Add Supplier Product"
                        aria-label="Add Supplier Product"
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                        onClick={openNewProduct}
                    >
                        Add Product
                    </AppButton>
                </div>
            }
        >
            <div className="space-y-5">
                {/* Tabs */}
                <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setActiveTab('products')}
                            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                                activeTab === 'products'
                                    ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            Supplier Products ({supplierProducts.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('suppliers')}
                            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                                activeTab === 'suppliers'
                                    ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            Suppliers ({filteredSuppliers.length})
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => router.reload()}
                        className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        title="Refresh"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                </div>

                {activeTab === 'products' ? (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="px-4 py-3 text-left font-semibold">Supplier</th>
                                        <th className="px-3 py-3 text-left font-semibold">Quality / Design</th>
                                        <th className="px-3 py-3 text-left font-semibold">Detail &amp; Product</th>
                                        <th className="px-3 py-3 text-right font-semibold">Weight</th>
                                        <th className="px-3 py-3 text-right font-semibold">အလျော့တွက်</th>
                                        <th className="px-3 py-3 text-right font-semibold">လက်ခ</th>
                                        <th className="px-3 py-3 text-center font-semibold">Lead Time</th>
                                        <th className="px-3 py-3 text-left font-semibold">Remark</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {supplierProducts.map((sp) => (
                                        <tr key={sp.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                            <td className="px-4 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                {sp.supplier?.name || '—'}
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap">
                                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                                    {sp.quality?.name || '—'}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                    {sp.design?.name || '—'}
                                                </div>
                                            </td>
                                            <td className="px-3 py-3">
                                                <div className="font-medium text-slate-900 dark:text-white">
                                                    {sp.detail}
                                                    {sp.color && sp.color.trim() !== '' && (
                                                        <span className="ml-1.5 text-[11px] text-slate-400">
                                                            ({sp.color})
                                                        </span>
                                                    )}
                                                </div>
                                                {sp.product && (
                                                    <div className="text-[11px] text-indigo-600 dark:text-indigo-400">
                                                        {sp.product.odoo_reference ? `[${sp.product.odoo_reference}] ` : ''}
                                                        {sp.product.product_name}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-3 text-right whitespace-nowrap">
                                                <div className="font-semibold text-slate-900 dark:text-white">
                                                    {sp.weight} g
                                                </div>
                                                {sp.weight_in_kpy && (
                                                    <div className="text-[10px] text-teal-600 dark:text-teal-400">
                                                        {sp.weight_in_kpy}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-3 text-right whitespace-nowrap">
                                                <div className="font-medium">{sp.youktwat ?? 0}</div>
                                                {sp.youktwat_in_kpy && (
                                                    <div className="text-[10px] text-slate-400">
                                                        {sp.youktwat_in_kpy}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                                                {Number(sp.laukkha || 0).toLocaleString()}
                                            </td>
                                            <td className="px-3 py-3 text-center whitespace-nowrap">
                                                {sp.lead_time_days ? (
                                                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px]">
                                                        {sp.lead_time_days}d
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-3 text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                                                {sp.product_remark || '—'}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditProduct(sp)}
                                                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                                                >
                                                    <Edit3 className="w-3.5 h-3.5" />
                                                    Edit
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {supplierProducts.length === 0 && (
                                        <tr>
                                            <td colSpan={9} className="py-12 text-center text-slate-400">
                                                No supplier products configured yet. Click &ldquo;Add Product&rdquo; to create one.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-stone-200 dark:divide-slate-800 text-xs">
                                <thead className="bg-stone-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                                    <tr>
                                        <th className="px-4 py-3 text-left font-semibold">Supplier Name</th>
                                        <th className="px-3 py-3 text-left font-semibold">Phone</th>
                                        <th className="px-3 py-3 text-left font-semibold">Address</th>
                                        <th className="px-3 py-3 text-right font-semibold">Error Rate</th>
                                        <th className="px-3 py-3 text-right font-semibold">Catalog Items</th>
                                        <th className="px-3 py-3 text-left font-semibold">Remark</th>
                                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {filteredSuppliers.map((s) => (
                                        <tr key={s.id} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40">
                                            <td className="px-4 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                <span className="inline-flex items-center gap-2">
                                                    <Truck className="w-3.5 h-3.5 text-indigo-500" />
                                                    {s.name}
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                <span className="inline-flex items-center gap-1">
                                                    <Phone className="w-3 h-3 text-slate-400" />
                                                    {s.phone || '—'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 text-slate-600 dark:text-slate-300 max-w-[240px] truncate">
                                                {s.address || '—'}
                                            </td>
                                            <td className="px-3 py-3 text-right font-semibold">
                                                {s.error_rate ?? 0}%
                                            </td>
                                            <td className="px-3 py-3 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setActiveTab('products');
                                                        visitWithFilters({ supplier_id: String(s.id) });
                                                    }}
                                                    className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold hover:underline"
                                                >
                                                    {s.products_count ?? 0} item(s)
                                                </button>
                                            </td>
                                            <td className="px-3 py-3 text-slate-500 max-w-[200px] truncate">
                                                {s.remark || '—'}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditSupplier(s)}
                                                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                                                >
                                                    <Edit3 className="w-3.5 h-3.5" />
                                                    Edit
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredSuppliers.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-slate-400">
                                                No suppliers found.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* Right Drawer: Add / Edit Supplier */}
            {supplierDrawerOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <>
                        <div
                            onClick={() => setSupplierDrawerOpen(false)}
                            className="fixed inset-0 !m-0 z-[1400] bg-slate-900/35 dark:bg-black/55 backdrop-blur-sm"
                        />
                        <aside className="fixed top-0 right-0 bottom-0 !m-0 z-[1410] w-full max-w-md bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col">
                            <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <Building2 className="w-4 h-4 text-indigo-500" />
                                    {supplierForm.id ? 'Edit Supplier' : 'Add New Supplier'}
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setSupplierDrawerOpen(false)}
                                    className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveSupplier} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Supplier Name <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={supplierForm.name}
                                        onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                                        placeholder="Enter supplier name..."
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Phone Number <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={supplierForm.phone}
                                        onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                                        placeholder="Enter phone number..."
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Address <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={supplierForm.address}
                                        onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })}
                                        placeholder="Enter supplier address..."
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Error Rate (%)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min={0}
                                        max={100}
                                        value={supplierForm.error_rate}
                                        onChange={(e) => setSupplierForm({ ...supplierForm, error_rate: e.target.value })}
                                        className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Remark
                                    </label>
                                    <textarea
                                        rows={3}
                                        value={supplierForm.remark}
                                        onChange={(e) => setSupplierForm({ ...supplierForm, remark: e.target.value })}
                                        placeholder="Optional remark..."
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-sm"
                                    />
                                </div>

                                <div className="pt-3 flex justify-end gap-2">
                                    <AppButton
                                        type="button"
                                        variant="outline"
                                        onClick={() => setSupplierDrawerOpen(false)}
                                    >
                                        Cancel
                                    </AppButton>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        {submitting ? 'Saving...' : 'Save Supplier'}
                                    </button>
                                </div>
                            </form>
                        </aside>
                    </>,
                    document.body
                )}

            {/* Right Drawer: Add / Edit Supplier Product */}
            {productDrawerOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <>
                        <div
                            onClick={() => setProductDrawerOpen(false)}
                            className="fixed inset-0 !m-0 z-[1400] bg-slate-900/35 dark:bg-black/55 backdrop-blur-sm"
                        />
                        <aside className="fixed top-0 right-0 bottom-0 !m-0 z-[1410] w-full max-w-lg bg-[#FAF8F5] dark:bg-slate-900 border-l border-stone-200 dark:border-slate-800 shadow-2xl flex flex-col">
                            <div className="px-5 py-4 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <Package className="w-4 h-4 text-indigo-500" />
                                    {productForm.id ? 'Edit Supplier Product' : 'Add Supplier Product'}
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => setProductDrawerOpen(false)}
                                    className="p-1.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveProduct} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Supplier <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            required
                                            value={productForm.supplier_id}
                                            onChange={(e) => setProductForm({ ...productForm, supplier_id: e.target.value })}
                                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        >
                                            <option value="">Choose supplier...</option>
                                            {suppliers.map((s) => (
                                                <option key={s.id} value={s.id}>
                                                    {s.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Link Product (Optional)
                                        </label>
                                        <ProductSelect
                                            initialProducts={products}
                                            value={productForm.product_id}
                                            selectedProduct={selectedLinkedProduct}
                                            placeholder="Any / Unlinked (Search Odoo Ref)..."
                                            clearable
                                            onChange={(p) => {
                                                setSelectedLinkedProduct(p);
                                                setProductForm((prev) => ({
                                                    ...prev,
                                                    product_id: p ? String(p.id) : '',
                                                }));
                                            }}
                                        />
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Quality <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            required
                                            value={productForm.quality_id}
                                            onChange={(e) => setProductForm({ ...productForm, quality_id: e.target.value })}
                                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        >
                                            <option value="">Choose quality...</option>
                                            {qualities.map((q) => (
                                                <option key={q.id} value={q.id}>
                                                    {q.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Design <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            required
                                            value={productForm.design_id}
                                            onChange={(e) => setProductForm({ ...productForm, design_id: e.target.value })}
                                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        >
                                            <option value="">Choose design...</option>
                                            {designs.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Detail <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={productForm.detail}
                                            onChange={(e) => setProductForm({ ...productForm, detail: e.target.value })}
                                            placeholder="Enter detail..."
                                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Color
                                        </label>
                                        <input
                                            type="text"
                                            value={productForm.color}
                                            onChange={(e) => setProductForm({ ...productForm, color: e.target.value })}
                                            placeholder="Enter color..."
                                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Weight (g) <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min={0}
                                            required
                                            value={productForm.weight}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setProductForm({
                                                    ...productForm,
                                                    weight: val,
                                                    weight_in_kpy: gramsToKpy(val),
                                                });
                                            }}
                                            placeholder="gram"
                                            className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                        {productForm.weight_in_kpy && (
                                            <p className="mt-1 text-[11px] font-medium text-teal-600 dark:text-teal-400">
                                                {productForm.weight_in_kpy}
                                            </p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            အလျော့တွက် (g)
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min={0}
                                            value={productForm.youktwat}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setProductForm({
                                                    ...productForm,
                                                    youktwat: val,
                                                    youktwat_in_kpy: gramsToKpy(val),
                                                });
                                            }}
                                            placeholder="gram"
                                            className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                        {productForm.youktwat_in_kpy && (
                                            <p className="mt-1 text-[11px] font-medium text-teal-600 dark:text-teal-400">
                                                {productForm.youktwat_in_kpy}
                                            </p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            လက်ခ
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={productForm.laukkha}
                                            onChange={(e) => setProductForm({ ...productForm, laukkha: e.target.value })}
                                            placeholder="Enter လက်ခ"
                                            className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            Lead Time (Days)
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={365}
                                            value={productForm.lead_time_days}
                                            onChange={(e) => setProductForm({ ...productForm, lead_time_days: e.target.value })}
                                            placeholder="e.g. 30"
                                            className="no-spinner w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                        Remark
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={productForm.product_remark}
                                        onChange={(e) => setProductForm({ ...productForm, product_remark: e.target.value })}
                                        placeholder="Optional product remark..."
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-xs"
                                    />
                                </div>

                                <div className="pt-3 flex justify-end gap-2">
                                    <AppButton
                                        type="button"
                                        variant="outline"
                                        onClick={() => setProductDrawerOpen(false)}
                                    >
                                        Cancel
                                    </AppButton>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        {submitting ? 'Saving...' : 'Save Product'}
                                    </button>
                                </div>
                            </form>
                        </aside>
                    </>,
                    document.body
                )}
        </AppLayout>
    );
}
