import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft, Image as ImageIcon, Save } from 'lucide-react';

const inputCls =
    'w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

export default function EditProduct({
    product,
    categories = [],
    qualities = [],
    designs = [],
    shapes = [],
    uoms = [],
    techniques = [],
}) {
    const [form, setForm] = useState({
        category_id: product.category_id ? String(product.category_id) : '',
        quality_id: product.quality_id ? String(product.quality_id) : '',
        design_id: product.design_id ? String(product.design_id) : '',
        weight: product.weight !== null && product.weight !== undefined ? String(product.weight) : '',
        shape_id: product.shape_id ? String(product.shape_id) : '',
        uom_id: product.uom_id ? String(product.uom_id) : '',
        manufacture_technique_id: product.manufacture_technique_id ? String(product.manufacture_technique_id) : '',
        length: product.length !== null && product.length !== undefined ? String(product.length) : '',
        remark: product.remark || '',
        is_suspended: Boolean(product.is_suspended),
        photo: null,
        preview: product.photo ? `/storage/${product.photo}` : null,
    });
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const fd = new FormData();
            fd.append('category_id', form.category_id);
            fd.append('quality_id', form.quality_id);
            fd.append('design_id', form.design_id);
            fd.append('weight', form.weight);
            fd.append('shape_id', form.shape_id);
            fd.append('uom_id', form.uom_id);
            fd.append('manufacture_technique_id', form.manufacture_technique_id);
            if (form.length !== '') fd.append('length', form.length);
            if (form.remark !== '') fd.append('remark', form.remark);
            fd.append('is_suspended', form.is_suspended ? '1' : '0');
            if (form.photo) fd.append('photo', form.photo);

            const res = await axios.post(`/psi/edit/product/${product.id}`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Product updated successfully!');
            router.visit('/psi/mainboard');
        } catch (err) {
            const msg =
                err?.response?.data?.message ||
                Object.values(err?.response?.data?.errors || {}).flat()[0] ||
                'Failed to update product.';
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    return (
        <AppLayout
            title="Edit PSI Product"
            header={
                <div>
                    <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                        Edit PSI Product #{product.id}
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Update product attributes or photo</p>
                </div>
            }
            actions={
                <Link
                    href="/psi/mainboard"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Mainboard
                </Link>
            }
        >
            <div className="rounded-2xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs">
                <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-4 flex flex-col items-center">
                        <div className="w-48 h-48 rounded-full border-2 border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center mb-4">
                            {form.preview ? (
                                <img src={form.preview} alt="Product" className="w-full h-full object-cover" />
                            ) : (
                                <ImageIcon className="w-10 h-10 text-slate-400" />
                            )}
                        </div>
                        <label className="cursor-pointer inline-flex items-center h-9 px-4 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-stone-50 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <span>Change Photo</span>
                            <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0] || null;
                                    setForm((p) => ({
                                        ...p,
                                        photo: file,
                                        preview: file ? URL.createObjectURL(file) : p.preview,
                                    }));
                                }}
                            />
                        </label>
                    </div>

                    <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Category *</label>
                            <select required value={form.category_id} onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))} className={inputCls}>
                                <option value="">Select category</option>
                                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Quality *</label>
                            <select required value={form.quality_id} onChange={(e) => setForm((p) => ({ ...p, quality_id: e.target.value }))} className={inputCls}>
                                <option value="">Select quality</option>
                                {qualities.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Design *</label>
                            <select required value={form.design_id} onChange={(e) => setForm((p) => ({ ...p, design_id: e.target.value }))} className={inputCls}>
                                <option value="">Select design</option>
                                {designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Weight *</label>
                            <input type="number" step="any" required value={form.weight} onChange={(e) => setForm((p) => ({ ...p, weight: e.target.value }))} className={inputCls} />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Shape *</label>
                            <select required value={form.shape_id} onChange={(e) => setForm((p) => ({ ...p, shape_id: e.target.value }))} className={inputCls}>
                                <option value="">Select shape</option>
                                {shapes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">UOM *</label>
                            <select required value={form.uom_id} onChange={(e) => setForm((p) => ({ ...p, uom_id: e.target.value }))} className={inputCls}>
                                <option value="">Select UOM</option>
                                {uoms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Manufacture Technique *</label>
                            <select required value={form.manufacture_technique_id} onChange={(e) => setForm((p) => ({ ...p, manufacture_technique_id: e.target.value }))} className={inputCls}>
                                <option value="">Select technique</option>
                                {techniques.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Length</label>
                            <input type="number" step="any" value={form.length} onChange={(e) => setForm((p) => ({ ...p, length: e.target.value }))} className={inputCls} />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Remark</label>
                            <input type="text" value={form.remark} onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))} className={inputCls} />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={form.is_suspended}
                                    onChange={(e) => setForm((p) => ({ ...p, is_suspended: e.target.checked }))}
                                    className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span>Is Suspended (also suspends all branch PSI products)</span>
                            </label>
                        </div>

                        <div className="sm:col-span-2 flex justify-end pt-2">
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition"
                            >
                                <Save className="w-4 h-4" />
                                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </AppLayout>
    );
}
