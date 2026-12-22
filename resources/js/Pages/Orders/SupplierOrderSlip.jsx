import React, { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import toast from 'react-hot-toast';
import {
    ArrowLeft,
    ArrowRight,
    Download,
    Layers,
    List,
    Loader2,
    Printer,
} from 'lucide-react';
import { exportSupplierOrderSlipPdf } from '../../utils/supplierOrderSlipPdfExport';

function formatGramRange(minW, maxW) {
    if (minW === null || minW === undefined || minW === '') {
        if (maxW === null || maxW === undefined || maxW === '') return '—';
        return `${maxW} g`;
    }
    if (maxW === null || maxW === undefined || maxW === '' || Number(minW) === Number(maxW)) {
        return `${minW} g`;
    }
    return `${minW} – ${maxW} g`;
}

export default function SupplierOrderSlip({ spo, lines = [] }) {
    const [viewMode, setViewMode] = useState('grouped'); // 'grouped' | 'detailed'
    const [exportingPdf, setExportingPdf] = useState(false);

    // Consolidated by product + weight range + detail so the order slip shows clean item totals
    const groupedItems = useMemo(() => {
        const map = new Map();
        lines.forEach((line) => {
            const key = [
                line.product_id || line.odoo_reference || line.product_name || '',
                line.weight_min ?? '',
                line.weight_max ?? '',
                line.product_detail || '',
                line.size_min || '',
                line.size_max || '',
            ].join('|');

            if (!map.has(key)) {
                map.set(key, {
                    key,
                    product_id: line.product_id,
                    odoo_reference: line.odoo_reference,
                    product_name: line.product_name,
                    item_name: line.item_name,
                    gold_type: line.gold_type,
                    category: line.category,
                    length: line.length,
                    product_detail: line.product_detail,
                    weight_min: line.weight_min,
                    weight_max: line.weight_max,
                    size_min: line.size_min,
                    size_max: line.size_max,
                    note: line.note || '',
                    ordered_qty: 0,
                    est_grams: 0,
                    orders: [],
                });
            }

            const entry = map.get(key);
            entry.ordered_qty += Number(line.ordered_qty || 0);
            entry.est_grams = Math.round((entry.est_grams + Number(line.est_grams || 0)) * 1000) / 1000;
            entry.orders.push({
                id: line.id,
                order_id: line.order_id,
                order_number: line.order_number,
                branch_name: line.branch_name,
                ordered_qty: Number(line.ordered_qty || 0),
            });
            if (line.note && !entry.note.includes(line.note)) {
                entry.note = entry.note ? `${entry.note}; ${line.note}` : line.note;
            }
        });

        return Array.from(map.values());
    }, [lines]);

    const activeRows = viewMode === 'grouped' ? groupedItems : lines;

    const totals = useMemo(() => {
        let totalQty = 0;
        let totalGrams = 0;
        activeRows.forEach((r) => {
            totalQty += Number(r.ordered_qty || 0);
            totalGrams += Number(r.est_grams || 0);
        });
        return {
            itemCount: activeRows.length,
            totalQty,
            totalGrams: Math.round(totalGrams * 1000) / 1000,
        };
    }, [activeRows]);

    const handlePrint = () => {
        window.print();
    };

    const handleDownloadPdf = async () => {
        if (exportingPdf) return;
        setExportingPdf(true);
        try {
            await exportSupplierOrderSlipPdf({
                spo,
                rows: activeRows,
                viewMode,
            });
            toast.success('Order Slip PDF downloaded.');
        } catch (err) {
            console.error('Order slip PDF export failed:', err);
            toast.error('Failed to generate Order Slip PDF.');
        } finally {
            setExportingPdf(false);
        }
    };

    const orderedDateStr =
        spo?.ordered_date ||
        (spo?.ordered_at ? new Date(spo.ordered_at).toLocaleDateString() : '—');
    const printedDateStr = useMemo(() => new Date().toLocaleDateString(), []);

    return (
        <div className="min-h-screen bg-stone-100 text-slate-900 print:bg-white">
            <Head title={`Order Slip · ${spo?.spo_number || ''}`} />

            <style>{`
                @page {
                    size: A4 portrait;
                    margin: 10mm;
                }
                @media print {
                    html {
                        zoom: 1 !important;
                    }
                    body {
                        background: #ffffff !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    .a4-sheet {
                        width: 100% !important;
                        min-height: auto !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        box-shadow: none !important;
                        border: none !important;
                    }
                }
            `}</style>

            {/* Top Action Toolbar (hidden when printing) */}
            <div className="print:hidden sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
                <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => router.visit('/order/arrivals?tab=issued')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 transition"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Back to Arrivals
                        </button>
                        <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                                Order Slip · {spo?.spo_number}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                                A4 Printable Template · {spo?.supplier?.name || '-'}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* View Mode Toggle */}
                        <div className="inline-flex rounded-lg border border-stone-300 bg-stone-100 p-0.5 text-xs">
                            <button
                                type="button"
                                onClick={() => setViewMode('grouped')}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition ${
                                    viewMode === 'grouped'
                                        ? 'bg-white text-indigo-700 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <Layers className="w-3.5 h-3.5" />
                                By Item
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('detailed')}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition ${
                                    viewMode === 'detailed'
                                        ? 'bg-white text-indigo-700 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <List className="w-3.5 h-3.5" />
                                By Branch Order
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleDownloadPdf}
                            disabled={exportingPdf}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 disabled:opacity-50 transition"
                        >
                            {exportingPdf ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Download className="w-3.5 h-3.5" />
                            )}
                            {exportingPdf ? 'Generating...' : 'Download PDF'}
                        </button>

                        <button
                            type="button"
                            onClick={handlePrint}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition shadow-xs"
                        >
                            <Printer className="w-3.5 h-3.5" />
                            Print A4
                        </button>

                        <Link
                            href={`/order/arrivals?tab=form&spo_id=${spo.id}${spo.supplier?.id ? `&supplier_id=${spo.supplier.id}` : ''}${spo.spo_number ? `&spo=${encodeURIComponent(spo.spo_number)}` : ''}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition"
                        >
                            Receive / Return
                            <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                    </div>
                </div>
            </div>

            {/* Centered A4 Paper Sheet Preview */}
            <div className="py-6 px-4 print:p-0 flex justify-center">
                <div
                    className="a4-sheet bg-white w-[210mm] min-h-[297mm] p-[12mm] shadow-lg border border-stone-200 flex flex-col justify-between"
                    style={{ fontFamily: "'Pyidaungsu', 'Inter', system-ui, sans-serif" }}
                >
                    <div className="space-y-5">
                        {/* Slip Header */}
                        <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-slate-900">
                            <div>
                                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-700">
                                    Purchase Order Document
                                </div>
                                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 mt-0.5">
                                    SUPPLIER ORDER SLIP
                                </h1>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {viewMode === 'grouped'
                                        ? 'Consolidated Item List & Ordered Quantities'
                                        : 'Branch Order Line Breakdown & Ordered Quantities'}
                                </p>
                            </div>
                            <div className="text-right space-y-1">
                                <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                                    {spo?.spo_number}
                                </div>
                                <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide border border-slate-300 bg-slate-100 text-slate-800">
                                    {String(spo?.status || 'ordered').replace('_', ' ')}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    Printed: {printedDateStr}
                                </div>
                            </div>
                        </div>

                        {/* Supplier & Order Info Box */}
                        <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-300 bg-slate-50/70 p-4 text-xs">
                            <div className="space-y-2">
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Supplier
                                    </div>
                                    <div className="text-sm font-bold text-slate-900 mt-0.5">
                                        {spo?.supplier?.name || '—'}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Prepared By
                                    </div>
                                    <div className="font-semibold text-slate-800 mt-0.5">
                                        {spo?.created_by?.name || '—'}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2 border-l border-slate-200 pl-4">
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Ordered Date
                                        </div>
                                        <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                                            {orderedDateStr}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Expected ETA
                                        </div>
                                        <div className="font-semibold text-emerald-700 mt-0.5 tabular-nums">
                                            {spo?.expected_arrival_date || '—'}
                                        </div>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Total Ordered Qty
                                        </div>
                                        <div className="text-sm font-extrabold text-indigo-700 mt-0.5 tabular-nums">
                                            {totals.totalQty} pcs
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Total Est. Weight
                                        </div>
                                        <div className="text-sm font-extrabold text-amber-700 mt-0.5 tabular-nums">
                                            {Number(totals.totalGrams || 0).toLocaleString()} g
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {spo?.note && (
                            <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs text-slate-800">
                                <span className="font-bold text-amber-900">Order Note: </span>
                                {spo.note}
                            </div>
                        )}

                        {/* Item List & Ordered Qty Table */}
                        <div className="border border-slate-300 rounded-lg overflow-hidden">
                            <table className="w-full border-collapse text-xs">
                                <thead>
                                    <tr className="bg-slate-900 text-white">
                                        <th className="py-2.5 px-2.5 text-center font-bold w-10 border-r border-slate-700">
                                            #
                                        </th>
                                        <th className="py-2.5 px-3 text-left font-bold border-r border-slate-700">
                                            Item / Product
                                        </th>
                                        <th className="py-2.5 px-2.5 text-center font-bold w-28 border-r border-slate-700">
                                            Weight (g)
                                        </th>
                                        <th className="py-2.5 px-2.5 text-left font-bold w-40 border-r border-slate-700">
                                            Branch / Order
                                        </th>
                                        <th className="py-2.5 px-2.5 text-center font-bold w-24 border-r border-slate-700">
                                            Ordered Qty
                                        </th>
                                        <th className="py-2.5 px-2.5 text-center font-bold w-20">
                                            Check
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                    {activeRows.map((row, idx) => (
                                        <tr
                                            key={row.key || row.id}
                                            className={idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}
                                        >
                                            <td className="py-2.5 px-2.5 text-center font-semibold text-slate-500 border-r border-slate-200 tabular-nums align-top">
                                                {idx + 1}
                                            </td>
                                            <td className="py-2.5 px-3 border-r border-slate-200 align-top">
                                                <div className="font-bold text-slate-900 leading-snug">
                                                    {row.odoo_reference && (
                                                        <span className="text-indigo-700 mr-1">
                                                            [{row.odoo_reference}]
                                                        </span>
                                                    )}
                                                    {row.product_name}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-slate-600">
                                                    {row.gold_type && (
                                                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                                            {row.gold_type}
                                                        </span>
                                                    )}
                                                    {row.item_name && (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-medium">
                                                            {row.item_name}
                                                        </span>
                                                    )}
                                                    {row.length && (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                                                            Len: {row.length}
                                                        </span>
                                                    )}
                                                    {(row.size_min || row.size_max) && (
                                                        <span className="text-slate-600">
                                                            Size: {row.size_min || '-'}–{row.size_max || '-'}
                                                        </span>
                                                    )}
                                                </div>
                                                {row.product_detail && (
                                                    <div className="text-[11px] text-slate-700 mt-1">
                                                        <span className="text-slate-400">Detail:</span> {row.product_detail}
                                                    </div>
                                                )}
                                                {row.note && (
                                                    <div className="text-[10px] text-slate-500 italic mt-0.5">
                                                        Note: {row.note}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center whitespace-nowrap font-medium text-slate-800 border-r border-slate-200 tabular-nums align-top">
                                                {formatGramRange(row.weight_min, row.weight_max)}
                                            </td>
                                            <td className="py-2.5 px-2.5 text-[11px] text-slate-700 border-r border-slate-200 align-top">
                                                {viewMode === 'grouped' ? (
                                                    <div className="space-y-0.5">
                                                        {(row.orders || []).map((o) => (
                                                            <div key={o.id} className="leading-tight">
                                                                <span className="font-semibold text-slate-800">
                                                                    {o.branch_name}
                                                                </span>{' '}
                                                                <span className="text-slate-500">
                                                                    ({o.order_number}: {o.ordered_qty})
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <div className="font-semibold text-slate-800">
                                                            {row.branch_name || '—'}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500">
                                                            {row.order_number}
                                                        </div>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center border-r border-slate-200 align-top">
                                                <div className="text-base font-extrabold text-slate-900 tabular-nums">
                                                    {row.ordered_qty}
                                                </div>
                                                <div className="text-[10px] text-slate-400">pcs</div>
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center align-middle">
                                                <div className="w-5 h-5 mx-auto rounded border-2 border-slate-400" />
                                            </td>
                                        </tr>
                                    ))}
                                    {activeRows.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="py-8 text-center text-slate-400">
                                                No items in this Supplier Purchase Order.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-slate-100 border-t-2 border-slate-900 font-bold text-slate-900">
                                        <td colSpan={2} className="py-2.5 px-3 text-left">
                                            Total ({totals.itemCount}{' '}
                                            {viewMode === 'grouped' ? 'item(s)' : 'line(s)'})
                                        </td>
                                        <td className="py-2.5 px-2.5 text-center tabular-nums">
                                            {Number(totals.totalGrams || 0).toLocaleString()} g
                                        </td>
                                        <td className="py-2.5 px-2.5" />
                                        <td className="py-2.5 px-2.5 text-center text-sm font-extrabold text-indigo-800 tabular-nums">
                                            {totals.totalQty} pcs
                                        </td>
                                        <td className="py-2.5 px-2.5" />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>

                    {/* Signature / Handover Footer */}
                    <div className="pt-10 mt-8">
                        <div className="grid grid-cols-3 gap-6 text-center text-xs">
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Prepared By</div>
                                <div className="text-[10px] text-slate-500">
                                    {spo?.created_by?.name || 'Name & Signature'}
                                </div>
                                <div className="text-[10px] text-slate-400">Date: ____ / ____ / 20____</div>
                            </div>
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Supplier / Delivered By</div>
                                <div className="text-[10px] text-slate-500">
                                    {spo?.supplier?.name || 'Name & Signature'}
                                </div>
                                <div className="text-[10px] text-slate-400">Date: ____ / ____ / 20____</div>
                            </div>
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Received &amp; Checked By</div>
                                <div className="text-[10px] text-slate-500">Warehouse / QC Signature</div>
                                <div className="text-[10px] text-slate-400">Date: ____ / ____ / 20____</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
