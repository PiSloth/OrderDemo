import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppLayout } from '../../Layouts/AppLayout';
import { ArrowLeft, Image as ImageIcon, Plus, Save } from 'lucide-react';

const inputCls =
    'w-full h-9 px-3 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

export default function CreateProduct({
    uoms = [],
    categories = [],
    qualities = [],
    designs = [],
    shapes: initialShapes = [],
    techniques = [],
}) {
    const [shapes, setShapes] = useState(initialShapes);
    const [newShapeName, setNewShapeName] = useState('');
    const [creatingShape, setCreatingShape] = useState(false);

    const [form, setForm] = useState({
        category_id: '',
        quality_id: '',
        design_id: '',
        shape_id: '',
        length: '',
        uom_id: '',
        manufacture_technique_id: '',
        weight: '',
        remark: '',
        product_img: null,
        preview: null,
    });
    const [saving, setSaving] = useState(false);

    const handleCreateShape = async () => {
        if (!newShapeName.trim()) return;
        setCreatingShape(true);
        try {
            const res = await axios.post('/psi/create/product/shape', { name: newShapeName.trim() });
            const created = res.data?.shape;
            if (created) {
                setShapes((prev) => {
                    if (prev.some((s) => s.id === created.id)) return prev;
                    return [...prev, created].sort((a, b) => a.name.localeCompare(b.name));
                });
                setForm((p) => ({ ...p, shape_id: String(created.id) }));
            }
            setNewShapeName('');
            toast.success(res.data?.message || 'Shape created.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to create shape.');
        } finally {
            setCreatingShape(false);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.product_img) {
            toast.error('Please upload a product photo.');
            return;
        }
        setSaving(true);
        try {
            const fd = new FormData();
            Object.entries(form).forEach(([k, v]) => {
                if (k === 'preview' || v === null || v === '') return;
                fd.append(k, v);
            });
            const res = await axios.post('/psi/create/product', fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            toast.success(res.data?.message || 'Product created successfully!');
            setForm({
                category_id: '',
                quality_id: '',
                design_id: '',
                shape_id: '',
                length: '',
                uom_id: '',
                manufacture_technique_id: '',
                weight: '',
                remark: '',
                product_img: null,
                preview: null,
            });
        } catch (err) {
            const msg =
                err?.response?.data?.message ||
                Object.values(err?.response?.data?.errors || {}).flat()[0] ||
                'Failed to create product.';
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    return (
        <AppLayout
            title="Create Signature Product"
            header={
                <div>
                    <h1 className="text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                        PSI အတွက် Product သတ်မှတ်ပါ
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Create a new PSI signature product</p>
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
                        <div className="w-full aspect-square max-w-[260px] rounded-2xl border-2 border-dashed border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 overflow-hidden flex items-center justify-center mb-3">
                            {form.preview ? (
                                <img src={form.preview} alt="Preview" className="w-full h-full object-cover" />
                            ) : (
                                <div className="flex flex-col items-center gap-2 text-slate-400 text-xs">
                                    <ImageIcon className="w-10 h-10" />
                                    <span>Upload product photo</span>
                                </div>
                            )}
                        </div>
                        <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                setForm((p) => ({
                                    ...p,
                                    product_img: file,
                                    preview: file ? URL.createObjectURL(file) : null,
                                }));
                            }}
                            className="block w-full max-w-[260px] text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                        />
                    </div>

                    <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Category *</label>
                            <select required value={form.category_id} onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))} className={inputCls}>
                                <option value="">Select a Category</option>
                                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Quality *</label>
                            <select required value={form.quality_id} onChange={(e) => setForm((p) => ({ ...p, quality_id: e.target.value }))} className={inputCls}>
                                <option value="">Select Quality</option>
                                {qualities.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Design *</label>
                            <select required value={form.design_id} onChange={(e) => setForm((p) => ({ ...p, design_id: e.target.value }))} className={inputCls}>
                                <option value="">Choose a design</option>
                                {designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">ပုံသဏ္ဍာန် (Shape) *</label>
                            <select required value={form.shape_id} onChange={(e) => setForm((p) => ({ ...p, shape_id: e.target.value }))} className={inputCls}>
                                <option value="">Select Shape</option>
                                {shapes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                            <div className="mt-1.5 flex gap-1.5">
                                <input
                                    type="text"
                                    value={newShapeName}
                                    onChange={(e) => setNewShapeName(e.target.value)}
                                    placeholder="New shape name..."
                                    className="flex-1 h-8 px-2.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                                />
                                <button
                                    type="button"
                                    disabled={creatingShape || !newShapeName.trim()}
                                    onClick={handleCreateShape}
                                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold disabled:opacity-40"
                                >
                                    <Plus className="w-3 h-3" /> Add
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">အတိုင်းအတာ (Length &amp; UOM) *</label>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    step="any"
                                    value={form.length}
                                    onChange={(e) => setForm((p) => ({ ...p, length: e.target.value }))}
                                    placeholder="0.00"
                                    className={`${inputCls} flex-1`}
                                />
                                <select
                                    required
                                    value={form.uom_id}
                                    onChange={(e) => setForm((p) => ({ ...p, uom_id: e.target.value }))}
                                    className={`${inputCls} w-28`}
                                >
                                    <option value="">UOM</option>
                                    {uoms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">ပြုလုပ် အမျိုးအစား *</label>
                            <select required value={form.manufacture_technique_id} onChange={(e) => setForm((p) => ({ ...p, manufacture_technique_id: e.target.value }))} className={inputCls}>
                                <option value="">Select a technique</option>
                                {techniques.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Weight (gram) *</label>
                            <input
                                type="number"
                                step="any"
                                required
                                value={form.weight}
                                onChange={(e) => setForm((p) => ({ ...p, weight: e.target.value }))}
                                placeholder="gram"
                                className={inputCls}
                            />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">Remark</label>
                            <input
                                type="text"
                                value={form.remark}
                                onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
                                placeholder="Enter optional remark"
                                className={inputCls}
                            />
                        </div>

                        <div className="sm:col-span-2 flex justify-end pt-2">
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition"
                            >
                                <Save className="w-4 h-4" />
                                <span>{saving ? 'Creating...' : 'Create Product'}</span>
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </AppLayout>
    );
}
