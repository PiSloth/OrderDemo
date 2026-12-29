import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  History,
  Lock,
  MapPin,
  Plus,
  Trash2,
  Unlock,
  Users,
  Video,
  Wrench,
} from 'lucide-react';
import { AppListPage } from '../../../components/Business/AppListPage';
import { AppButton } from '../../../components/UI/AppButton';
import { exportSessionAnnouncementPdf } from '../../../utils/trainingPdfExport';

const STATUS_BADGE_MAP = {
  PENDING: {
    label: 'Pending',
    className:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  },
  OPEN: {
    label: 'Open',
    className:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    className:
      'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
  },
  COMPLETED: {
    label: 'Completed',
    className:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
  CANCELLED: {
    label: 'Cancelled',
    className:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  },
};

const MISSING_LABELS = {
  date: 'Date',
  trainer: 'Trainer',
  channel: 'Channel',
  meeting_link: 'Meet Link',
  place: 'Place',
};

function getDisplayTrainer(session) {
  const slotTrainers = Array.isArray(session.schedule_slots)
    ? [...new Set(session.schedule_slots.map((sl) => sl.trainer_name).filter(Boolean))]
    : [];
  if (slotTrainers.length > 0) return slotTrainers.join(', ');
  return session.trainer?.name || '';
}

function getParticipantTestStats(session) {
  const participants = session.participants || [];
  let passed = 0;
  let pendingGrading = 0;

  participants.forEach((p) => {
    const attempts = p.assignment?.test_attempts || p.assignment?.testAttempts || [];
    const latest = p.assignment?.latest_attempt || p.assignment?.latestAttempt || attempts[0];
    if (latest?.result === 'PASSED') {
      passed += 1;
    } else if (latest?.result === 'PENDING_GRADING') {
      pendingGrading += 1;
    }
  });

  return { passed, pendingGrading };
}

export default function SessionsIndex({
  sessions = {},
  counts = { all: 0, ongoing: 0, upcoming: 0, needs_setup: 0, completed: 0 },
  trainings = [],
  trainers = [],
  places = [],
  statuses = [],
  permissions = {},
  filters = {},
}) {
  const { flash = {} } = usePage().props;
  const [search, setSearch] = useState(filters.search || '');

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'training-sessions-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    setSearch(filters.search || '');
  }, [filters.search]);

  const visitWithFilters = (patch, resetPage = true) => {
    const next = {
      ...filters,
      ...patch,
      page: resetPage ? 1 : patch.page ?? sessions.current_page ?? 1,
    };
    const query = {};
    Object.entries(next).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        query[k] = v;
      }
    });
    router.get('/training/sessions', query, {
      preserveState: true,
      preserveScroll: true,
      replace: true,
    });
  };

  useEffect(() => {
    const currentSearch = filters.search || '';
    if (search === currentSearch) return;
    const timer = setTimeout(() => {
      visitWithFilters({ search: search.trim() });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const handleDelete = (s) => {
    if (s.attempt_results_count > 0) {
      toast.error(
        `Cannot delete "${s.title}" because employees have already submitted test results.`
      );
      return;
    }
    if (
      confirm(
        `Delete session "${s.title}" (${s.session_code})? Unattempted test data and attendance records for this session will be removed.`
      )
    ) {
      router.delete(`/training/sessions/${s.id}`, {
        preserveScroll: true,
        onError: (errs) => {
          toast.error(String(Object.values(errs || {})[0] || 'Failed to delete session.'));
        },
      });
    }
  };

  const clearAllFilters = () => {
    setSearch('');
    router.get(
      '/training/sessions',
      {},
      { preserveState: true, preserveScroll: true, replace: true }
    );
  };

  const activeFilterChips = useMemo(() => {
    const chips = [];
    if (filters.training_id) {
      const t = trainings.find((x) => String(x.id) === String(filters.training_id));
      chips.push({
        key: 'training_id',
        label: `Training: ${t ? t.code : filters.training_id}`,
        onRemove: () => visitWithFilters({ training_id: '' }),
      });
    }
    if (filters.trainer_id) {
      const tr = trainers.find((x) => String(x.id) === String(filters.trainer_id));
      chips.push({
        key: 'trainer_id',
        label: `Trainer: ${tr ? tr.name : filters.trainer_id}`,
        onRemove: () => visitWithFilters({ trainer_id: '' }),
      });
    }
    if (filters.channel) {
      chips.push({
        key: 'channel',
        label: `Channel: ${filters.channel === 'online' ? 'Online' : 'On-Ground'}`,
        onRemove: () => visitWithFilters({ channel: '' }),
      });
    }
    if (filters.training_place_id) {
      const p = places.find((x) => String(x.id) === String(filters.training_place_id));
      chips.push({
        key: 'training_place_id',
        label: `Place: ${p ? p.name : filters.training_place_id}`,
        onRemove: () => visitWithFilters({ training_place_id: '' }),
      });
    }
    if (filters.status) {
      chips.push({
        key: 'status',
        label: `Status: ${filters.status}`,
        onRemove: () => visitWithFilters({ status: '' }),
      });
    }
    return chips;
  }, [filters, trainings, trainers, places]);

  const filterContent = (
    <div className="space-y-3 p-1">
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Training Catalog
        </label>
        <select
          value={filters.training_id ? String(filters.training_id) : ''}
          onChange={(e) => visitWithFilters({ training_id: e.target.value })}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Training Catalogs</option>
          {trainings.map((t) => (
            <option key={t.id} value={String(t.id)}>
              {t.code} — {t.title}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Trainer
        </label>
        <select
          value={filters.trainer_id ? String(filters.trainer_id) : ''}
          onChange={(e) => visitWithFilters({ trainer_id: e.target.value })}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Trainers</option>
          {trainers.map((tr) => (
            <option key={tr.id} value={String(tr.id)}>
              {tr.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Channel
        </label>
        <select
          value={filters.channel || ''}
          onChange={(e) => visitWithFilters({ channel: e.target.value })}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Channels</option>
          <option value="online">Online (Meet Link)</option>
          <option value="ground">On-Ground (Physical Place)</option>
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Training Place
        </label>
        <select
          value={filters.training_place_id ? String(filters.training_place_id) : ''}
          onChange={(e) => visitWithFilters({ training_place_id: e.target.value })}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Places</option>
          {places.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.full_label || p.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Workflow Status
        </label>
        <select
          value={filters.status || ''}
          onChange={(e) => visitWithFilters({ status: e.target.value })}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Statuses</option>
          {statuses.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const columns = useMemo(
    () => [
      {
        id: 'session',
        accessorFn: (row) => `${row.session_code} ${row.title}`,
        header: 'Session',
        cell: ({ row }) => {
          const s = row.original;
          const parentSession = s.parent_session || s.parentSession;
          return (
            <div className="min-w-[210px] max-w-xs space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                  {s.session_code}
                </span>
                {parentSession && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800">
                    <History className="h-2.5 w-2.5" />
                    Remedial
                  </span>
                )}
              </div>
              <div className="text-sm font-semibold leading-snug text-slate-900 dark:text-white">
                {s.title}
              </div>
              {s.training && (
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-medium text-stone-600 dark:text-slate-300">
                    {s.training.code}
                  </span>{' '}
                  · {s.training.title}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'schedule',
        accessorFn: (row) => row.start_date || row.scheduled_at || '',
        header: 'Training Date',
        cell: ({ row }) => {
          const s = row.original;
          const start = s.start_date || (s.scheduled_at ? s.scheduled_at.substring(0, 10) : null);
          const end = s.end_date || start;
          const slots = Array.isArray(s.schedule_slots) ? s.schedule_slots : [];
          const doneSlots = slots.filter((sl) => sl.status === 'COMPLETED').length;
          const state = s.schedule_state;

          return (
            <div className="whitespace-nowrap space-y-1 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                <Calendar className="h-3.5 w-3.5 text-stone-400" />
                {start ? (
                  <span>
                    {start}
                    {end && end !== start ? ` → ${end}` : ''}
                  </span>
                ) : (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Date missing
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{s.duration_days || 1} day(s)</span>
                {slots.length > 0 && (
                  <span className="font-mono text-[10px] text-stone-500">
                    · {doneSlots}/{slots.length} slots
                  </span>
                )}
                {state === 'ongoing' && (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Ongoing
                  </span>
                )}
                {state === 'upcoming' && (
                  <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                    Upcoming
                  </span>
                )}
                {state === 'expired' && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    Overdue
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'trainer',
        accessorFn: (row) => getDisplayTrainer(row),
        header: 'Trainer',
        cell: ({ row }) => {
          const name = getDisplayTrainer(row.original);
          if (!name) {
            return (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Unassigned
              </span>
            );
          }
          return (
            <div className="flex max-w-[180px] items-center gap-2 text-xs">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[10px] font-bold text-sky-700 dark:bg-sky-950 dark:text-sky-300">
                {name.charAt(0).toUpperCase()}
              </span>
              <span className="truncate font-medium text-slate-800 dark:text-slate-200" title={name}>
                {name}
              </span>
            </div>
          );
        },
      },
      {
        id: 'channel',
        accessorFn: (row) =>
          row.channel === 'online'
            ? `online ${row.meeting_link || ''}`
            : row.channel === 'ground'
            ? `ground ${row.place?.name || ''} ${row.venue || ''}`
            : 'unset',
        header: 'Channel & Place',
        cell: ({ row }) => {
          const s = row.original;
          if (s.channel === 'online') {
            return (
              <div className="max-w-[210px] space-y-1 text-xs" onClick={(e) => e.stopPropagation()}>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                  <Video className="h-3 w-3" />
                  Online
                </span>
                {s.meeting_link ? (
                  <a
                    href={s.meeting_link}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 truncate text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
                    title={s.meeting_link}
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">Open Meeting Link</span>
                  </a>
                ) : (
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    Meet link missing
                  </div>
                )}
              </div>
            );
          }

          if (s.channel === 'ground') {
            const branchLoc = [s.place?.branch?.name, s.place?.location?.name]
              .filter(Boolean)
              .join(' · ');
            return (
              <div className="max-w-[220px] space-y-0.5 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <MapPin className="h-3 w-3" />
                  On-Ground
                </span>
                {s.place ? (
                  <>
                    <div className="truncate font-semibold text-slate-800 dark:text-slate-100" title={s.place.name}>
                      {s.place.name}
                    </div>
                    {(branchLoc || s.venue) && (
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {[branchLoc, s.venue].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    Place missing
                  </div>
                )}
              </div>
            );
          }

          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              Channel not set
            </span>
          );
        },
      },
      {
        id: 'followup',
        accessorFn: (row) => row.participants_count ?? 0,
        header: 'Follow-Up',
        cell: ({ row }) => {
          const s = row.original;
          const total = s.participants_count ?? 0;
          const attended = s.attended_count ?? 0;
          const { passed, pendingGrading } = getParticipantTestStats(s);
          return (
            <div className="whitespace-nowrap space-y-0.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Users className="h-3.5 w-3.5 text-stone-400" />
                <span className="tabular-nums">
                  {attended}/{total} attended
                </span>
                {total > 0 && (
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    · {passed}/{total} passed
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {s.approved_at ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                    <Unlock className="h-3 w-3" />
                    Tests Unlocked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                    <Lock className="h-3 w-3" />
                    Awaiting Approval
                  </span>
                )}
                {pendingGrading > 0 && (
                  <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    {pendingGrading} to grade
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorFn: (row) => row.status || '',
        header: 'Status',
        cell: ({ row }) => {
          const s = row.original;
          const badge = STATUS_BADGE_MAP[s.status] || {
            label: s.status || '—',
            className: 'border-slate-200 bg-slate-100 text-slate-600',
          };
          const missing = Array.isArray(s.setup_missing) ? s.setup_missing : [];
          return (
            <div className="space-y-1">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${badge.className}`}
              >
                {badge.label}
              </span>
              {missing.length > 0 && !['COMPLETED', 'CANCELLED'].includes(s.status) && (
                <div className="flex flex-wrap gap-1 max-w-[160px]">
                  {missing.map((m) => (
                    <span
                      key={m}
                      className="rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800"
                    >
                      Need {MISSING_LABELS[m] || m}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const s = row.original;
          const hasResults = (s.attempt_results_count ?? 0) > 0;
          return (
            <div
              className="flex items-center justify-end gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              <Link
                href={`/training/sessions/${s.id}`}
                className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50/70 px-2.5 py-1 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300"
              >
                <Wrench className="h-3.5 w-3.5" />
                Manage
              </Link>
              <button
                type="button"
                title="Download Announcement PDF"
                aria-label="Download Announcement PDF"
                onClick={() => exportSessionAnnouncementPdf(s)}
                className="inline-flex items-center justify-center rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <FileText className="h-3.5 w-3.5" />
              </button>
              {permissions?.can_delete && (
                <button
                  type="button"
                  disabled={hasResults}
                  title={
                    hasResults
                      ? 'Cannot delete session with submitted test results'
                      : 'Delete session'
                  }
                  aria-label="Delete session"
                  onClick={() => handleDelete(s)}
                  className="inline-flex items-center justify-center rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-35 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [permissions?.can_delete]
  );

  const tabs = [
    { key: 'ongoing', label: 'Ongoing', count: counts.ongoing ?? 0, icon: Clock },
    { key: 'upcoming', label: 'Upcoming', count: counts.upcoming ?? 0, icon: Calendar },
    {
      key: 'needs_setup',
      label: 'Needs Setup',
      count: counts.needs_setup ?? 0,
      icon: AlertTriangle,
      alert: (counts.needs_setup ?? 0) > 0,
    },
    { key: 'completed', label: 'Completed', count: counts.completed ?? 0, icon: CheckCircle2 },
    { key: 'all', label: 'All', count: counts.all ?? 0 },
  ];

  const activeTab = filters.time_filter || 'all';

  return (
    <AppListPage
      title="Training Sessions"
      pageTitle="Training Sessions - HR Management"
      subtitle="Track ongoing and upcoming sessions, complete required settings (date, trainer, channel), and follow up on attendance and exams."
      headerActions={
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-[#E6DFCE] bg-[#FFFDF7] p-0.5 dark:border-slate-700 dark:bg-slate-800">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => visitWithFilters({ time_filter: tab.key })}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-violet-700 text-white shadow-sm'
                    : tab.alert
                    ? 'text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40'
                    : 'text-slate-600 hover:bg-[#F5F1E6] hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none ${
                    active
                      ? 'bg-white/20 text-white'
                      : tab.alert
                      ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200'
                      : 'bg-stone-100 text-stone-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      }
      headerEndActions={
        permissions?.can_create ? (
          <AppButton
            variant="primary"
            size="sm"
            iconOnlyOnMobile
            title="New Session"
            aria-label="New Session"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => router.visit('/training/sessions/create')}
          >
            New Session
          </AppButton>
        ) : null
      }
      filterContent={filterContent}
      activeFilterChips={activeFilterChips}
      onClearAllFilters={clearAllFilters}
      data={sessions.data || []}
      columns={columns}
      onRowClick={(row) => router.visit(`/training/sessions/${row.id}`)}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search by session code, title, training, trainer, or place..."
      emptyMessage={
        search.trim() || activeFilterChips.length > 0 || activeTab !== 'all'
          ? 'No training sessions match your selected tab or filters.'
          : 'No training sessions found. Click New Session to schedule one.'
      }
      pagination={{
        currentPage: sessions.current_page || 1,
        perPage: sessions.per_page || 20,
        total: sessions.total || 0,
      }}
      onPageChange={(page, perPage) =>
        visitWithFilters({ page, per_page: perPage }, false)
      }
      summary={{
        leftLabel: 'Showing',
        leftValue: (sessions.data || []).length,
        centerLabel: 'Total Sessions',
        centerValue: sessions.total ?? (sessions.data || []).length,
      }}
    />
  );
}
