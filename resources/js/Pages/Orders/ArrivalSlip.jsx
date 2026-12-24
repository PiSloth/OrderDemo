import React, { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { ArrowLeft, Download, Loader2, Printer } from 'lucide-react';
import { exportArrivalSlipPdf } from '../../utils/arrivalSlipPdfExport';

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

export default function ArrivalSlip({ arrival, lines = [] }) {
    const [exportingPdf, setExportingPdf] = useState(false);

    const totals = useMemo(() => {
        let arrived = 0;
        let returned = 0;
        let mapped = 0;
        let grams = 0;
        lines.forEach((l) => {
            arrived += Number(l.arrived_qty || 0);
            returned += Number(l.return_qty || 0);
            mapped += Number(l.mapped_qty || 0);
            grams += Number(l.est_grams || 0);
        });
        return {
            lineCount: lines.length,
            arrived,
            returned,
            mapped,
            remaining: Math.max(0, arrived - mapped),
            grams: Math.round(grams * 1000) / 1000,
        };
    }, [lines]);

    const printedDateStr = useMemo(() => new Date().toLocaleDateString(), []);

    const handleDownloadPdf = async () => {
        if (exportingPdf) return;
        setExportingPdf(true);
        try {
            await exportArrivalSlipPdf({ arrival, lines });
            toast.success('Arrival Slip PDF downloaded.');
        } catch (err) {
            console.error('Arrival slip PDF export failed:', err);
            toast.error('Failed to generate Arrival Slip PDF.');
        } finally {
            setExportingPdf(false);
        }
    };

    return (
        <div className="min-h-screen bg-stone-100 text-slate-900 print:bg-white">
            <Head title={`Arrival Slip · ${arrival?.arrival_number || ''}`} />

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

            {/* Top Action Toolbar (hidden on print) */}
            <div className="print:hidden sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
                <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => router.visit('/order/arrivals?tab=list')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-slate-700 hover:bg-stone-50 transition"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Back to Arrivals
                        </button>
                        <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                                Arrival Slip · {arrival?.arrival_number}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                                A4 Printable Template · {arrival?.supplier?.name || '-'}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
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
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition shadow-xs"
                        >
                            <Printer className="w-3.5 h-3.5" />
                            Print A4
                        </button>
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
                                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-700">
                                    Warehouse Receiving Document
                                </div>
                                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 mt-0.5">
                                    PRODUCT ARRIVAL SLIP
                                </h1>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Arrived Item Quantities &amp; Branch Order Mapping Record
                                </p>
                            </div>
                            <div className="text-right space-y-1">
                                <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                                    {arrival?.arrival_number}
                                </div>
                                <div className="text-xs font-semibold text-slate-600 tabular-nums">
                                    Date: {arrival?.arrival_date || '—'}
                                </div>
                                <div className="text-[11px] text-slate-500">Printed: {printedDateStr}</div>
                            </div>
                        </div>

                        {/* Metadata Grid */}
                        <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-300 bg-slate-50/70 p-4 text-xs">
                            <div className="space-y-2">
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Supplier
                                    </div>
                                    <div className="text-sm font-bold text-slate-900 mt-0.5">
                                        {arrival?.supplier?.name || '—'}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Received Location
                                    </div>
                                    <div className="font-semibold text-slate-800 mt-0.5">
                                        {arrival?.received_branch?.name || '—'} ·{' '}
                                        {arrival?.received_location?.name || '—'}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2 border-l border-slate-200 pl-4">
                                <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Recorded By
                                    </div>
                                    <div className="font-semibold text-slate-900 mt-0.5">
                                        {arrival?.created_by?.name || '—'}
                                    </div>
                                </div>
                                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Arrived
                                        </div>
                                        <div className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                                            {totals.arrived} pcs
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Return
                                        </div>
                                        <div className="text-sm font-extrabold text-rose-600 mt-0.5 tabular-nums">
                                            {totals.returned} pcs
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Mapped
                                        </div>
                                        <div className="text-sm font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                                            {totals.mapped} pcs
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {Array.isArray(arrival?.supplier_purchase_orders) &&
                            arrival.supplier_purchase_orders.length > 0 && (
                                <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3.5 py-2 text-xs text-slate-800 flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-indigo-900">Supplier Order Numbers:</span>
                                    {arrival.supplier_purchase_orders.map((spo) => (
                                        <Link
                                            key={spo.id}
                                            href={`/order/arrivals/spo/${spo.id}/slip`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-indigo-200 text-indigo-700 font-bold hover:underline print:border-slate-300 print:text-slate-900 print:no-underline"
                                        >
                                            {spo.spo_number}
                                            {spo.is_fully_closed && (
                                                <span className="text-[10px] font-semibold text-emerald-700">
                                                    (Closed)
                                                </span>
                                            )}
                                        </Link>
                                    ))}
                                </div>
                            )}

                        {arrival?.remark && (
                            <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-slate-800">
                                <span className="font-bold text-sky-900">Remark: </span>
                                {arrival.remark}
                            </div>
                        )}

                        {/* Items Table */}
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
                                        <th className="py-2.5 px-2.5 text-center font-bold w-20 border-r border-slate-700">
                                            Arrived
                                        </th>
                                        <th className="py-2.5 px-2.5 text-center font-bold w-16 border-r border-slate-700">
                                            Return
                                        </th>
                                        <th className="py-2.5 px-2.5 text-left font-bold w-44">
                                            Mapped Orders
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                    {lines.map((line, idx) => (
                                        <tr
                                            key={line.id}
                                            className={idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}
                                        >
                                            <td className="py-2.5 px-2.5 text-center font-semibold text-slate-500 border-r border-slate-200 tabular-nums align-top">
                                                {idx + 1}
                                            </td>
                                            <td className="py-2.5 px-3 border-r border-slate-200 align-top">
                                                <div className="font-bold text-slate-900 leading-snug">
                                                    {line.odoo_reference && (
                                                        <span className="text-indigo-700 mr-1">
                                                            [{line.odoo_reference}]
                                                        </span>
                                                    )}
                                                    {line.product_name}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-slate-600">
                                                    {line.gold_type && (
                                                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                                            {line.gold_type}
                                                        </span>
                                                    )}
                                                    {line.item_name && (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-medium">
                                                            {line.item_name}
                                                        </span>
                                                    )}
                                                    {line.length && (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                                                            Len: {line.length}
                                                        </span>
                                                    )}
                                                </div>
                                                {line.note && (
                                                    <div className="text-[10px] text-slate-500 italic mt-1">
                                                        Note: {line.note}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center whitespace-nowrap font-medium text-slate-800 border-r border-slate-200 tabular-nums align-top">
                                                {formatGramRange(line.weight_min, line.weight_max)}
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center border-r border-slate-200 align-top">
                                                <div className="text-base font-extrabold text-slate-900 tabular-nums">
                                                    {line.arrived_qty}
                                                </div>
                                                <div className="text-[10px] text-slate-400">pcs</div>
                                            </td>
                                            <td className="py-2.5 px-2.5 text-center border-r border-slate-200 align-top tabular-nums">
                                                <span
                                                    className={
                                                        line.return_qty > 0
                                                            ? 'font-bold text-rose-600'
                                                            : 'text-slate-400'
                                                    }
                                                >
                                                    {line.return_qty}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-2.5 text-[11px] text-slate-700 align-top">
                                                {(line.mappings || []).length > 0 ? (
                                                    <div className="space-y-0.5">
                                                        {line.mappings.map((m) => (
                                                            <div key={m.id} className="leading-tight">
                                                                <Link
                                                                    href={`/order/orders/${m.order_id}`}
                                                                    className="font-bold text-indigo-700 hover:underline print:text-slate-900 print:no-underline"
                                                                >
                                                                    {m.order_number}
                                                                </Link>{' '}
                                                                <span className="text-slate-600">
                                                                    ({m.branch_name}: {m.mapped_qty} pcs)
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400 italic">Unmapped</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                    {lines.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="py-8 text-center text-slate-400">
                                                No arrival lines recorded.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-slate-100 border-t-2 border-slate-900 font-bold text-slate-900">
                                        <td colSpan={2} className="py-2.5 px-3 text-left">
                                            Total ({totals.lineCount} line(s))
                                        </td>
                                        <td className="py-2.5 px-2.5 text-center tabular-nums">
                                            {Number(totals.grams || 0).toLocaleString()} g
                                        </td>
                                        <td className="py-2.5 px-2.5 text-center text-sm font-extrabold text-emerald-800 tabular-nums">
                                            {totals.arrived} pcs
                                        </td>
                                        <td className="py-2.5 px-2.5 text-center text-rose-700 tabular-nums">
                                            {totals.returned}
                                        </td>
                                        <td className="py-2.5 px-2.5 text-left text-[11px] text-slate-600">
                                            Mapped: {totals.mapped} / {totals.arrived} pcs
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>

                    {/* Signature Footer */}
                    <div className="pt-10 mt-8">
                        <div className="grid grid-cols-3 gap-6 text-center text-xs">
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Recorded By</div>
                                <div className="text-[10px] text-slate-500">
                                    {arrival?.created_by?.name || 'Name & Signature'}
                                </div>
                                <div className="text-[10px] text-slate-400">Date: ____ / ____ / 20____</div>
                            </div>
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Supplier / Delivered By</div>
                                <div className="text-[10px] text-slate-500">
                                    {arrival?.supplier?.name || 'Name & Signature'}
                                </div>
                                <div className="text-[10px] text-slate-400">Date: ____ / ____ / 20____</div>
                            </div>
                            <div className="space-y-1.5">
                                <div className="h-10 border-b border-slate-400" />
                                <div className="font-bold text-slate-800">Verified &amp; Checked By</div>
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
