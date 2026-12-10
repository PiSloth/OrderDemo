import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../../Components/UI/AppButton';
import { Plus, Search, X } from 'lucide-react';

const blank = { product_name: '', odoo_reference: '', gold_type: '', item_name: '', category: '', goldsmith: '', length: '' };
const fields = [
    ['product_name', 'Product name', true], ['odoo_reference', 'Odoo reference'], ['gold_type', 'Gold type'],
    ['item_name', 'Item name'], ['category', 'Category'], ['goldsmith', 'Goldsmith'], ['length', 'Length'],
];

export default function ProductList({ products, filters = {} }) {
    const [search, setSearch] = useState(filters.search || '');
    const [drawer, setDrawer] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(blank);
    const open = (product = null) => { setEditing(product); setForm(product ? Object.fromEntries(Object.keys(blank).map(k => [k, product[k] || ''])) : blank); setDrawer(true); };
    const save = (e) => {
        e.preventDefault();
        const options = { onSuccess: () => setDrawer(false), preserveScroll: true };
        editing ? router.put(`/order/products/${editing.id}`, form, options) : router.post('/order/products', form, options);
    };
    const remove = (product) => { if (window.confirm(`Delete ${product.product_name}?`)) router.delete(`/order/products/${product.id}`, { preserveScroll: true }); };

    return <AppLayout title="Product List"><Head title="Product List" />
        <main className="mx-auto max-w-7xl p-5 md:p-8 space-y-5">
            <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900 dark:text-white">Product List</h1><p className="text-sm text-slate-500">Manage products used in orders.</p></div><AppButton leftIcon={<Plus className="h-4 w-4" />} onClick={() => open()}>Add Product</AppButton></header>
            <div className="flex gap-2"><div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-900"><Search className="h-4 w-4 text-slate-400"/><input className="w-full border-0 bg-transparent py-2 text-sm outline-none" placeholder="Search name, reference, category" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && router.get('/order/products', { search }, { preserveState: true })}/></div><AppButton variant="outline" onClick={() => router.get('/order/products', { search }, { preserveState: true })}>Search</AppButton></div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800"><tr>{['Reference','Product','Category','Gold type','Item','Goldsmith','Length',''].map(x => <th key={x} className="px-4 py-3">{x}</th>)}</tr></thead><tbody>{products.data?.map(p => <tr key={p.id} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-3">{p.odoo_reference || '—'}</td><td className="px-4 py-3 font-medium">{p.product_name}</td><td className="px-4 py-3">{p.category || '—'}</td><td className="px-4 py-3">{p.gold_type || '—'}</td><td className="px-4 py-3">{p.item_name || '—'}</td><td className="px-4 py-3">{p.goldsmith || '—'}</td><td className="px-4 py-3">{p.length || '—'}</td><td className="px-4 py-3 whitespace-nowrap"><button className="text-indigo-600" onClick={() => open(p)}>Edit</button><button className="ml-3 text-rose-600" onClick={() => remove(p)}>Delete</button></td></tr>)}{!products.data?.length && <tr><td colSpan="8" className="p-8 text-center text-slate-500">No products found.</td></tr>}</tbody></table></div>
            <div className="flex items-center justify-between text-sm text-slate-500"><span>{products.from || 0}–{products.to || 0} of {products.total || 0}</span><div className="flex gap-2">{products.links?.map((l,i) => <button key={i} disabled={!l.url} className={`rounded border px-3 py-1 ${l.active ? 'bg-indigo-600 text-white' : ''}`} dangerouslySetInnerHTML={{ __html: l.label }} onClick={() => l.url && router.visit(l.url, { preserveState: true })}/>)}</div></div>
        </main>
        {drawer && <div className="fixed inset-0 z-[100] flex justify-end bg-black/40" onMouseDown={e => e.target === e.currentTarget && setDrawer(false)}><form onSubmit={save} className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl dark:bg-slate-900"><div className="flex items-center justify-between border-b p-5 dark:border-slate-700"><h2 className="text-lg font-bold">{editing ? 'Edit Product' : 'Add Product'}</h2><button type="button" onClick={() => setDrawer(false)} aria-label="Close"><X/></button></div><div className="flex-1 space-y-4 overflow-y-auto p-5">{fields.map(([key,label,required]) => <label key={key} className="block text-sm font-medium">{label}{required && ' *'}<input required={required} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" value={form[key]} onChange={e => setForm({...form,[key]:e.target.value})}/></label>)}</div><div className="flex justify-end gap-2 border-t p-5 dark:border-slate-700"><AppButton type="button" variant="outline" onClick={() => setDrawer(false)}>Cancel</AppButton><AppButton type="submit">Save Product</AppButton></div></form></div>}
    </AppLayout>;
}
