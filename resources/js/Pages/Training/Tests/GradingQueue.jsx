import React, { useEffect, useMemo, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { ClipboardCheck, Clock, Eye, CheckCircle2, XCircle } from 'lucide-react';
import { AppListPage } from '../../../components/Business/AppListPage';

export default function GradingQueue({
  attempts = {},
  assignedTrainings = [],
  counts = { pending: 0, graded: 0 },
  filters = { status: 'PENDING', search: null, training_id: null },
}) {
  const { flash = {} } = usePage().props;
  const [search, setSearch] = useState(filters.search || '');

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'grading-queue-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    setSearch(filters.search || '');
  }, [filters.search]);

  const visitWithFilters = (patch, resetPage = true) => {
    const next = {
      ...filters,
      ...patch,
      page: resetPage ? 1 : patch.page ?? attempts.current_page ?? 1,
    };
    const query = {};
    Object.entries(next).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        query[k] = v;
      }
    });
    router.get('/training/grading', query, {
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

  const clearAllFilters = () => {
    setSearch('');
    router.get('/training/grading', { status: 'PENDING' }, { preserveScroll: true, replace: true });
  };

  const activeFilterChips = useMemo(() => {
    const chips = [];
    if (filters.training_id) {
      const tr = assignedTrainings.find(
        (t) => String(t.id) === String(filters.training_id)
      );
      chips.push({
        key: 'training_id',
        label: `Catalog: ${tr ? tr.code : filters.training_id}`,
        onRemove: () => visitWithFilters({ training_id: null }),
      });
    }
    return chips;
  }, [filters.training_id, assignedTrainings]);

  const filterContent = (
    <div className="space-y-3 p-1">
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
          Training Catalog
        </label>
        <select
          value={filters.training_id || ''}
          onChange={(e) => visitWithFilters({ training_id: e.target.value || null })}
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">All Assigned Catalogs</option>
          {assignedTrainings.map((tr) => (
            <option key={tr.id} value={tr.id}>
              {tr.code} — {tr.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const columns = useMemo(
    () => [
      {
        id: 'candidate',
        accessorFn: (row) => row.user?.name || '',
        header: 'Candidate',
        cell: ({ row }) => {
          const item = row.original;
          const u = item.user || {};
          const meta = [u.office_position?.name, u.department?.name]
            .filter(Boolean)
            .join(' · ');
          return (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {u.name || '—'}
              </div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                {meta || u.email || '—'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'training',
        accessorFn: (row) => row.test?.training?.code || '',
        header: 'Training & Assessment',
        cell: ({ row }) => {
          const item = row.original;
          const tr = item.test?.training || {};
          return (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                  {tr.code}
                </span>
                <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {tr.title}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {item.test?.title}
              </div>
            </div>
          );
        },
      },
      {
        id: 'attempt',
        accessorFn: (row) => row.submitted_at || '',
        header: 'Attempt / Submitted',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Attempt #{item.attempt_number}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {item.submitted_at
                  ? new Date(item.submitted_at).toLocaleString()
                  : '—'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'score',
        accessorFn: (row) => Number(row.percentage ?? 0),
        header: 'Progress',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-xs">
              <div className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {item.score} / {item.max_score} ({item.percentage}%)
              </div>
              {item.pending_answers_count > 0 ? (
                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  {item.pending_answers_count} question(s) awaiting review
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {item.grader?.name ? `Graded by ${item.grader.name}` : 'All graded'}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorFn: (row) => row.result || row.grading_status || '',
        header: 'Status',
        cell: ({ row }) => {
          const item = row.original;
          if (item.result === 'PENDING_GRADING' || item.grading_status === 'PENDING') {
            return (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                Pending Grading
              </span>
            );
          }
          if (item.result === 'PASSED') {
            return (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Passed
              </span>
            );
          }
          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              <XCircle className="h-3 w-3" />
              Failed
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const isPending = item.grading_status === 'PENDING';
          return (
            <div
              className="flex items-center justify-end"
              onClick={(e) => e.stopPropagation()}
            >
              <Link
                href={`/training/attempts/${item.id}/grade`}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isPending
                    ? 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {isPending ? (
                  <>
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Grade Sheet
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    View Sheet
                  </>
                )}
              </Link>
            </div>
          );
        },
      },
    ],
    []
  );

  const statusTabs = [
    { key: 'PENDING', label: `Pending Review (${counts.pending})` },
    { key: 'COMPLETED', label: `Graded (${counts.graded})` },
    { key: 'ALL', label: 'All' },
  ];

  return (
    <AppListPage
      title="Grading Queue"
      pageTitle="Grading Queue - Training Master"
      subtitle="Review and finalize written exam submissions for training catalogs assigned to you."
      headerActions={
        <div className="inline-flex items-center rounded-lg border border-[#E6DFCE] bg-[#FFFDF7] p-0.5 dark:border-slate-700 dark:bg-slate-800">
          {statusTabs.map((tab) => {
            const active = (filters.status || 'PENDING') === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => visitWithFilters({ status: tab.key })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-violet-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      }
      filterContent={filterContent}
      activeFilterChips={activeFilterChips}
      onClearAllFilters={clearAllFilters}
      data={attempts.data || []}
      columns={columns}
      onRowClick={(row) => router.visit(`/training/attempts/${row.id}/grade`)}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search candidate name, email, or training code..."
      emptyMessage={
        assignedTrainings.length === 0
          ? 'You are not currently assigned as a grader on any training catalog.'
          : filters.status === 'PENDING'
          ? 'No submissions are currently awaiting your review.'
          : 'No grading submissions found matching your filters.'
      }
      pagination={{
        currentPage: attempts.current_page || 1,
        perPage: attempts.per_page || 20,
        total: attempts.total || 0,
      }}
      onPageChange={(page, perPage) =>
        visitWithFilters({ page, per_page: perPage }, false)
      }
      summary={{
        leftLabel: 'Showing',
        leftValue: (attempts.data || []).length,
        centerLabel: 'Pending Review',
        centerValue: counts.pending,
      }}
    />
  );
}
