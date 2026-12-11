import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, CheckCircle2, Clock3, UserRound, X } from 'lucide-react';

function formatDate(value, emptyLabel) {
    if (!value) return emptyLabel;

    return String(value).slice(0, 10);
}

export default function TemplateAssignmentDetailsModal({
    template,
    assignment,
    canEdit = false,
    onClose,
    onEdit,
}) {
    const titleId = useId();
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!assignment || typeof document === 'undefined') return undefined;

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                onCloseRef.current?.();
            }
        };

        window.addEventListener('keydown', handleKeyDown);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [assignment]);

    if (!assignment || typeof document === 'undefined') return null;

    const user = assignment.user;
    const calendarControl = assignment.calendar_control;
    const isActive = Boolean(assignment.is_active);

    return createPortal(
        <div
            className="fixed inset-0 z-[1150] flex items-center justify-center bg-slate-950/50 px-4 py-6 backdrop-blur-[2px]"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose?.();
            }}
        >
            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="max-h-[90vh] w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
                <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                            <UserRound className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <h2 id={titleId} className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">
                                {user?.name || 'Assigned user'}
                            </h2>
                            <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                                {user?.email || 'Assignment details'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close assignment details"
                        className="shrink-0 rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </header>

                <div className="max-h-[calc(90vh-150px)] space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
                    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 dark:border-indigo-900/70 dark:bg-indigo-950/30">
                        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">KPI task template</p>
                        <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{template?.title || 'Unknown template'}</p>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                            {template?.group?.name || 'No group'} · {template?.frequency?.replace('_', ' ') || 'No frequency'}
                        </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <DetailCard label="First approver" value={assignment.first_approver?.name || 'Not assigned'} icon={<UserRound className="h-4 w-4" />} />
                        <DetailCard label="Final approver" value={assignment.final_approver?.name || 'Not assigned'} icon={<UserRound className="h-4 w-4" />} />
                        <DetailCard label="Starts" value={formatDate(assignment.starts_on, 'No start date')} icon={<CalendarDays className="h-4 w-4" />} />
                        <DetailCard label="Ends" value={formatDate(assignment.ends_on, 'No end date')} icon={<CalendarDays className="h-4 w-4" />} />
                        <DetailCard label="Reminder" value={calendarControl?.daily_reminder_enabled ? `Daily from ${String(calendarControl.reminder_start_time || '08:45').slice(0, 5)}` : 'Disabled'} icon={<Clock3 className="h-4 w-4" />} />
                        <DetailCard label="Automatic instance generation" value={isActive ? 'Enabled' : 'Disabled'} icon={<CheckCircle2 className="h-4 w-4" />} valueClass={isActive ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'} />
                    </div>
                </div>

                <footer className="flex justify-end gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                        Close
                    </button>
                    {canEdit && (
                        <button
                            type="button"
                            onClick={onEdit}
                            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                        >
                            Edit Assignment
                        </button>
                    )}
                </footer>
            </section>
        </div>,
        document.body,
    );
}

function DetailCard({ label, value, icon, valueClass = 'text-slate-900 dark:text-slate-100' }) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                {icon}
                {label}
            </div>
            <p className={`mt-2 text-sm font-semibold ${valueClass}`}>{value}</p>
        </div>
    );
}
