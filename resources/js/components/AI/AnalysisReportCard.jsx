import React from 'react';
import { BarChart3, Calendar, Database, ShieldCheck } from 'lucide-react';

function formatMetricLabel(key) {
    return String(key)
        .replace(/_/g, ' ')
        .replace(/\bpct\b/gi, '%')
        .replace(/\bg\b/gi, '(g)')
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatMetricValue(val) {
    if (val === null || val === undefined) return '—';
    if (typeof val === 'number') {
        return Number.isInteger(val) ? val.toLocaleString() : val.toLocaleString(undefined, { maximumFractionDigits: 2 });
    }
    return String(val);
}

export default function AnalysisReportCard({ report }) {
    if (!report || !report.source_analysis) {
        return null;
    }

    const metrics = Object.entries(report.summary_metrics || {}).slice(0, 6);
    const chart = report.chart;
    const rows = Array.isArray(report.rows) ? report.rows : [];
    const periodText = report.period?.date_from && report.period?.date_to
        ? `${report.period.date_from} → ${report.period.date_to}`
        : report.period?.snapshot_at
            ? `Snapshot: ${report.period.snapshot_at}`
            : null;

    const chartRows = chart?.label_key && chart?.value_key
        ? rows.slice(0, 8)
        : [];
    const maxVal = chartRows.length > 0
        ? Math.max(1, ...chartRows.map((r) => Math.abs(Number(r[chart.value_key] || 0))))
        : 1;

    return (
        <div className="mb-3 rounded-xl border border-blue-200/70 dark:border-blue-500/30 bg-blue-50/40 dark:bg-slate-950/60 p-3 text-xs">
            {/* Header & Traceability Badge */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-blue-200/50 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                    <Database className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>{report.title || report.source_analysis}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                    {periodText && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-white dark:bg-slate-900 px-1.5 py-0.5 border border-stone-200 dark:border-slate-800">
                            <Calendar className="h-3 w-3" />
                            {periodText}
                        </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-md bg-white dark:bg-slate-900 px-1.5 py-0.5 border border-stone-200 dark:border-slate-800 uppercase">
                        <ShieldCheck className="h-3 w-3 text-emerald-500" />
                        {report.scope_applied?.level || 'scoped'}
                    </span>
                </div>
            </div>

            {/* Verified Laravel Key Metrics */}
            {metrics.length > 0 && (
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {metrics.map(([key, value]) => (
                        <div
                            key={key}
                            className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200/70 dark:border-slate-800 px-2.5 py-1.5"
                        >
                            <div className="text-[10px] text-slate-400 truncate">
                                {formatMetricLabel(key)}
                            </div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5">
                                {formatMetricValue(value)}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Compact Chart Visualization */}
            {chartRows.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-blue-200/40 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                        <BarChart3 className="h-3 w-3 text-blue-500" />
                        <span>{chart.series_label || 'Breakdown'}</span>
                    </div>
                    <div className="space-y-1.5">
                        {chartRows.map((row, idx) => {
                            const label = String(row[chart.label_key] ?? `#${idx + 1}`);
                            const rawNum = Number(row[chart.value_key] || 0);
                            const widthPct = Math.max(2, Math.round((Math.abs(rawNum) / maxVal) * 100));
                            return (
                                <div key={`${label}-${idx}`} className="flex items-center gap-2">
                                    <span className="w-28 sm:w-36 truncate text-[11px] text-slate-700 dark:text-slate-300" title={label}>
                                        {label}
                                    </span>
                                    <div className="flex-1 h-2 rounded-full bg-stone-200/80 dark:bg-slate-800 overflow-hidden">
                                        <div
                                            style={{ width: `${widthPct}%` }}
                                            className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                                        />
                                    </div>
                                    <span className="w-20 text-right font-mono text-[11px] text-slate-700 dark:text-slate-200 shrink-0">
                                        {formatMetricValue(rawNum)}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            <div className="mt-2 pt-1.5 text-[10px] text-slate-400 flex items-center justify-between">
                <span>
                    Source: <code>{report.source_dataset}</code> / <code>{report.source_analysis}</code>
                </span>
                <span>{report.row_count ?? rows.length} row(s)</span>
            </div>
        </div>
    );
}
