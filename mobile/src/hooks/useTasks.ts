import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { taskService } from '../services/taskService';
import { getApiErrorMessage } from '../services/api';
import {
  KpiMonthlyProgress,
  MonthOption,
  MustDoSubFilter,
  MustDoSummary,
  TaskInstance,
  TaskTabKey,
} from '../types';

const PAGE_SIZE = 20;

const EMPTY_SUMMARY: MustDoSummary = {
  total: 0,
  overdue: 0,
  rejected: 0,
  due_today: 0,
  waiting: 0,
};

export function useTasks() {
  const [tasks, setTasks] = useState<TaskInstance[]>([]);
  const [mustDoSummary, setMustDoSummary] =
    useState<MustDoSummary>(EMPTY_SUMMARY);
  const [monthlyProgress, setMonthlyProgress] =
    useState<KpiMonthlyProgress | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [monthOptions, setMonthOptions] = useState<MonthOption[]>([]);
  const [activeTab, setActiveTab] = useState<TaskTabKey>('must_do');
  const [mustDoFilter, setMustDoFilter] = useState<MustDoSubFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const hasInitializedTab = useRef(false);
  const isLoadingMoreRef = useRef(false);

  const loadTasks = useCallback(
    async (
      month?: string,
      page = 1,
      mode: 'initial' | 'refresh' | 'append' = 'initial'
    ) => {
      if (mode === 'append') {
        if (isLoadingMoreRef.current) return;
        isLoadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (mode === 'refresh') {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      if (mode !== 'append') {
        setError(null);
      }

      try {
        const res = await taskService.list(
          month || undefined,
          page,
          PAGE_SIZE
        );
        const list = res.data || [];
        const summary = res.must_do_summary || EMPTY_SUMMARY;
        const pagination = res.pagination;

        if (mode === 'append') {
          setTasks((prev) => {
            const seen = new Set(prev.map((item) => item.id));
            const uniqueNext = list.filter((item) => !seen.has(item.id));
            return uniqueNext.length > 0 ? [...prev, ...uniqueNext] : prev;
          });
        } else {
          setTasks(list);
        }

        setMustDoSummary(summary);
        if (res.monthly_progress) {
          setMonthlyProgress(res.monthly_progress);
        }
        setSelectedMonth(res.selected_month || month || '');
        setMonthOptions(res.month_options || []);
        setCurrentPage(pagination?.current_page ?? page);
        setHasMore(Boolean(pagination?.has_more));
        setTotalCount(pagination?.total ?? list.length);

        if (!hasInitializedTab.current) {
          hasInitializedTab.current = true;
          setActiveTab(summary.total > 0 ? 'must_do' : 'all');
        }
      } catch (err) {
        if (mode !== 'append') {
          setError(getApiErrorMessage(err, 'Failed to load KPI tasks.'));
        }
      } finally {
        if (mode === 'append') {
          isLoadingMoreRef.current = false;
          setLoadingMore(false);
        } else {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadTasks(undefined, 1, 'initial');
  }, [loadTasks]);

  const changeMonth = useCallback(
    (month: string) => {
      setSelectedMonth(month);
      setCurrentPage(1);
      setHasMore(false);
      loadTasks(month, 1, 'initial');
    },
    [loadTasks]
  );

  const refresh = useCallback(() => {
    loadTasks(selectedMonth || undefined, 1, 'refresh');
  }, [selectedMonth, loadTasks]);

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore || loading || refreshing) return;
    loadTasks(selectedMonth || undefined, currentPage + 1, 'append');
  }, [hasMore, loadingMore, loading, refreshing, selectedMonth, currentPage, loadTasks]);

  const jumpToMustDo = useCallback((subFilter: MustDoSubFilter) => {
    setActiveTab('must_do');
    setMustDoFilter(subFilter);
  }, []);

  const tabCounts = useMemo(
    () => ({
      must_do: tasks.filter((t) => t.is_must_do).length,
      all: tasks.length,
      daily: tasks.filter((t) => t.category === 'daily').length,
      weekly: tasks.filter((t) => t.category === 'weekly').length,
      monthly: tasks.filter((t) => t.category === 'monthly').length,
      on_demand: tasks.filter((t) => t.category === 'on_demand').length,
      waiting: tasks.filter((t) => t.category === 'waiting').length,
    }),
    [tasks]
  );

  const visibleTasks = useMemo(() => {
    let list = tasks;

    if (activeTab === 'must_do') {
      list = list.filter((t) => t.is_must_do);
      if (mustDoFilter === 'overdue') list = list.filter((t) => t.is_overdue);
      if (mustDoFilter === 'rejected') list = list.filter((t) => t.is_rejected);
      if (mustDoFilter === 'due_today') list = list.filter((t) => t.is_due_today);
    } else if (activeTab !== 'all') {
      list = list.filter((t) => t.category === activeTab);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (t) =>
          (t.template?.title || t.title || '').toLowerCase().includes(q) ||
          (t.template?.group_name || '').toLowerCase().includes(q) ||
          (t.todo_task_text || '').toLowerCase().includes(q)
      );
    }

    return list;
  }, [tasks, activeTab, mustDoFilter, searchQuery]);

  return {
    tasks,
    visibleTasks,
    mustDoSummary,
    monthlyProgress,
    tabCounts,
    selectedMonth,
    monthOptions,
    changeMonth,
    activeTab,
    setActiveTab,
    mustDoFilter,
    setMustDoFilter,
    jumpToMustDo,
    searchQuery,
    setSearchQuery,
    loading,
    refreshing,
    loadingMore,
    hasMore,
    totalCount,
    loadMore,
    error,
    refresh,
  };
}
