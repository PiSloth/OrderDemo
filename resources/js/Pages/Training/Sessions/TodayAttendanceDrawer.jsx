import React, { useEffect, useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  Check,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Save,
  Search,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';

const ABSENT_REASON_PRESETS = [
  'Medical Leave',
  'Emergency Leave',
  'Work Duty',
  'Personal Leave',
  'No Show',
];

export default function TodayAttendanceDrawer({
  open,
  onClose,
  session,
  todayDate,
  todaySlotIndex = 0,
  participants = [],
}) {
  const [draftRows, setDraftRows] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | PRESENT | ABSENT
  const [saving, setSaving] = useState(false);

  // Initialize local draft whenever drawer opens
  useEffect(() => {
    if (!open) return;
    setSearch('');
    setStatusFilter('ALL');
    setDraftRows(
      (participants || []).map((p) => {
        const savedToday = p.daily_attendance?.[todayDate];
        const isAbsent = savedToday?.status === 'ABSENT';
        return {
          id: p.id,
          user_id: p.user_id,
          user_name: p.user_name || p.user?.name || 'Employee',
          department: p.department || p.user?.department?.name || '',
          office_position:
            p.office_position ||
            p.user?.office_position?.name ||
            p.user?.officePosition?.name ||
            '',
          email: p.email || p.user?.email || '',
          today_status: isAbsent ? 'ABSENT' : 'ATTENDED',
          today_reason: isAbsent ? String(savedToday?.notes || '') : '',
        };
      })
    );
  }, [open, participants, todayDate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const stats = useMemo(() => {
    const total = draftRows.length;
    const absent = draftRows.filter((r) => r.today_status === 'ABSENT').length;
    const present = total - absent;
    const pct = total > 0 ? Math.round((present / total) * 100) : 0;
    const missingReasons = draftRows.filter(
      (r) => r.today_status === 'ABSENT' && !String(r.today_reason || '').trim()
    ).length;
    return { total, present, absent, pct, missingReasons };
  }, [draftRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return draftRows.filter((r) => {
      if (statusFilter === 'PRESENT' && r.today_status !== 'ATTENDED') return false;
      if (statusFilter === 'ABSENT' && r.today_status !== 'ABSENT') return false;
      if (!q) return true;
      const hay = [r.user_name, r.department, r.office_position, r.email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [draftRows, search, statusFilter]);

  const setRowStatus = (id, status) => {
    setDraftRows((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              today_status: status,
              today_reason: status === 'ABSENT' ? r.today_reason : '',
            }
          : r
      )
    );
  };

  const setRowReason = (id, reason) => {
    setDraftRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, today_reason: reason } : r))
    );
  };

  const handleResetAllPresent = () => {
    setDraftRows((prev) =>
      prev.map((r) => ({ ...r, today_status: 'ATTENDED', today_reason: '' }))
    );
  };

  const handleSave = () => {
    if (!session) return;
    const missing = draftRows.find(
      (r) => r.today_status === 'ABSENT' && !String(r.today_reason || '').trim()
    );
    if (missing) {
      setStatusFilter('ABSENT');
      toast.error(`Please enter a reason for marking ${missing.user_name} absent.`);
      return;
    }

    setSaving(true);
    router.put(
      `/training/sessions/${session.id}/attendance`,
      {
        date: todayDate,
        participants: draftRows.map((r) => ({
          id: r.id,
          today_status: r.today_status === 'ABSENT' ? 'ABSENT' : 'ATTENDED',
          reason:
            r.today_status === 'ABSENT'
              ? String(r.today_reason || '').trim()
              : '',
        })),
      },
      {
        preserveScroll: true,
        onSuccess: () => onClose(),
        onFinish: () => setSaving(false),
        onError: (errs) => {
          toast.error(
            String(Object.values(errs || {})[0] || 'Failed to save attendance.')
          );
        },
      }
    );
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1380] flex justify-end bg-black/35 backdrop-blur-[1.5px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Today's Attendance Drawer"
        className="flex h-full w-full max-w-2xl flex-col border-l border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Sticky Header */}
        <div className="space-y-3 border-b border-[#EAE3D2] bg-[#FAF7EF] px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-sky-100 p-1.5 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                <ClipboardCheck className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Today&apos;s Attendance — Day {Math.max(1, todaySlotIndex + 1)} ({todayDate})
                </h2>
                <p className="text-[11px] text-stone-500 dark:text-slate-400">
                  {session?.session_code} · Everyone defaults to Present. Mark Absent only with one required reason.
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close attendance drawer"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Live Summary Pills */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-slate-700 ring-1 ring-[#E6DFCE] dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
              Total: <strong className="tabular-nums">{stats.total}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800">
              <UserCheck className="h-3 w-3" />
              Present: <strong className="tabular-nums">{stats.present}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
              <UserX className="h-3 w-3" />
              Absent: <strong className="tabular-nums">{stats.absent}</strong>
            </span>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 font-bold tabular-nums text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800">
              Rate: {stats.pct}%
            </span>
          </div>
        </div>

        {/* Sticky Search & Filter Bar */}
        <div className="space-y-2.5 border-b border-[#EAE3D2] bg-[#FFFDF7] px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee by name, department, or position..."
              className="w-full rounded-xl border border-[#DDD5C3] bg-white py-2 pl-9 pr-9 text-xs text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-[#E6DFCE] bg-[#FAF7EF] p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {[
                { key: 'ALL', label: `All (${stats.total})` },
                { key: 'PRESENT', label: `Present (${stats.present})` },
                { key: 'ABSENT', label: `Absent (${stats.absent})` },
              ].map((tab) => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-violet-700 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {stats.absent > 0 && (
              <button
                type="button"
                onClick={handleResetAllPresent}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
              >
                <RotateCcw className="h-3 w-3" />
                Reset All Present
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Employee List */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {filteredRows.length === 0 ? (
            <div className="py-14 text-center text-xs italic text-stone-400 dark:text-slate-500">
              {search.trim()
                ? `No employees match "${search}".`
                : statusFilter === 'ABSENT'
                ? 'No absent employees marked — everyone is Present.'
                : 'No employees found.'}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredRows.map((row, idx) => {
                const isAbsent = row.today_status === 'ABSENT';
                const missingReason = isAbsent && !String(row.today_reason || '').trim();
                return (
                  <li
                    key={row.id}
                    className={`rounded-xl border px-4 py-3 transition-colors ${
                      isAbsent
                        ? missingReason
                          ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700 dark:bg-amber-950/20'
                          : 'border-rose-200 bg-rose-50/35 dark:border-rose-900 dark:bg-rose-950/20'
                        : 'border-[#E6DFCE] bg-white dark:border-slate-800 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="w-6 shrink-0 font-mono text-[11px] text-stone-400">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {row.user_name}
                          </div>
                          <div className="truncate text-[11px] text-stone-500 dark:text-slate-400">
                            {[row.department, row.office_position].filter(Boolean).join(' · ') ||
                              row.email ||
                              '—'}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        {isAbsent ? (
                          <>
                            <span className="text-xs font-bold text-rose-700 dark:text-rose-400">
                              Absent
                            </span>
                            <button
                              type="button"
                              onClick={() => setRowStatus(row.id, 'ATTENDED')}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              <Check className="h-3 w-3" />
                              Set Present
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                              Present
                            </span>
                            <button
                              type="button"
                              onClick={() => setRowStatus(row.id, 'ABSENT')}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
                            >
                              <UserX className="h-3 w-3" />
                              Mark Absent
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Inline Single Reason Selector (only shown when Absent) */}
                    {isAbsent && (
                      <div className="mt-3 space-y-2 border-t border-rose-200/70 pt-2.5 pl-9 dark:border-rose-900/60">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-[10.5px] font-semibold text-stone-500 dark:text-slate-400">
                            Quick reason:
                          </span>
                          {ABSENT_REASON_PRESETS.map((preset) => {
                            const selected =
                              String(row.today_reason || '').trim() === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setRowReason(row.id, preset)}
                                className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                                  selected
                                    ? 'border-rose-600 bg-rose-600 text-white'
                                    : 'border-[#DDD5C3] bg-[#FFFDF7] text-slate-700 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={row.today_reason}
                            onChange={(e) => setRowReason(row.id, e.target.value)}
                            placeholder="Enter one required absence reason..."
                            className={`w-full rounded-lg border bg-white px-3 py-1.5 text-xs text-slate-800 focus:outline-none dark:bg-slate-900 dark:text-slate-100 ${
                              missingReason
                                ? 'border-amber-400 focus:border-amber-500'
                                : 'border-rose-200 focus:border-rose-500 dark:border-rose-800'
                            }`}
                          />
                        </div>
                        {missingReason && (
                          <p className="flex items-center gap-1 text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="h-3 w-3" />
                            Reason is required before saving.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE3D2] bg-[#FAF7EF] px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs">
            {stats.missingReasons > 0 ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {stats.missingReasons} absent employee(s) need a reason
              </span>
            ) : (
              <span className="text-slate-600 dark:text-slate-300">
                Ready: <strong className="text-emerald-700 dark:text-emerald-400">{stats.present} Present</strong> ·{' '}
                <strong className="text-rose-700 dark:text-rose-400">{stats.absent} Absent</strong> ({stats.pct}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || stats.missingReasons > 0 || stats.total === 0}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Today&apos;s Attendance
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
