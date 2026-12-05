import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloseTodoPayload,
  CreateQuickTodoPayload,
  todoDashboardService,
} from '../services/todoDashboardService';
import { localNotificationService } from '../services/localNotificationService';
import { getApiErrorMessage } from '../services/api';
import {
  TodoDashboardPayload,
  TodoPriorityLevel,
  TodoScope,
  TodoTaskItem,
} from '../types';

export function useTodoDashboard() {
  const [scope, setScopeState] = useState<TodoScope>('personal');
  const hasResolvedDefaultScopeRef = useRef(false);
  const [data, setData] = useState<TodoDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [lastCompletedTask, setLastCompletedTask] =
    useState<TodoTaskItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<
    'all' | TodoPriorityLevel
  >('all');

  const loadDashboard = useCallback(
    async (isRefresh = false, targetScope: TodoScope = scope) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const payload = await todoDashboardService.fetchDashboard(targetScope);
        setData(payload);

        // Non-blocking sync for 30-min reminders, 8:30 AM briefing, and new-task alerts (personal only)
        if (targetScope === 'personal') {
          localNotificationService.syncTaskReminders(payload);
          localNotificationService.notifyNewTasks(payload);

          // On initial load, default to Personal; if Personal has 0 tasks, auto-switch to Department
          if (!hasResolvedDefaultScopeRef.current) {
            hasResolvedDefaultScopeRef.current = true;
            const personalTaskCount =
              (payload.overview?.remaining ?? 0) +
              (payload.today_tasks?.length ?? 0) +
              (payload.upcoming?.counts?.total ?? 0) +
              (payload.approval_needed?.length ?? 0);

            if (personalTaskCount === 0) {
              setScopeState('department');
              return;
            }
          }
        }
      } catch (err) {
        setError(getApiErrorMessage(err, 'Unable to load your dashboard.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scope]
  );

  useEffect(() => {
    loadDashboard(false, scope);
  }, [loadDashboard, scope]);

  const setScope = useCallback(
    (nextScope: TodoScope) => {
      hasResolvedDefaultScopeRef.current = true;
      if (nextScope === scope) return;
      setScopeState(nextScope);
    },
    [scope]
  );

  const refresh = useCallback(() => {
    loadDashboard(true, scope);
  }, [loadDashboard, scope]);

  const toggleComplete = useCallback(
    async (task: TodoTaskItem) => {
      setTogglingId(task.id);
      try {
        const updated = await todoDashboardService.toggleComplete(task.id);
        if (updated.is_completed) {
          setLastCompletedTask(updated);
        } else {
          setLastCompletedTask(null);
        }
        await loadDashboard(true);
      } catch (err) {
        setError(getApiErrorMessage(err, 'Failed to update task status.'));
      } finally {
        setTogglingId(null);
      }
    },
    [loadDashboard]
  );

  const undoLastCompletion = useCallback(async () => {
    if (!lastCompletedTask) return;
    const target = lastCompletedTask;
    setLastCompletedTask(null);
    await toggleComplete(target);
  }, [lastCompletedTask, toggleComplete]);

  const createQuickTask = useCallback(
    async (payload: CreateQuickTodoPayload) => {
      const created = await todoDashboardService.createQuickTask(payload);
      await loadDashboard(true);
      return created;
    },
    [loadDashboard]
  );

  const closeTaskWithEvidence = useCallback(
    async (taskId: number, payload: CloseTodoPayload) => {
      const result = await todoDashboardService.closeTask(taskId, payload);
      if (result.closed && result.task.is_completed) {
        setLastCompletedTask(result.task);
      }
      await loadDashboard(true);
      return result;
    },
    [loadDashboard]
  );

  const filteredTodayTasks = useMemo(() => {
    const list = data?.today_tasks || [];
    return list.filter((task) => {
      if (priorityFilter !== 'all' && task.priority_level !== priorityFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          task.title.toLowerCase().includes(q) ||
          task.category_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data, priorityFilter, searchQuery]);

  return {
    scope,
    setScope,
    data,
    loading,
    refreshing,
    error,
    togglingId,
    lastCompletedTask,
    clearUndoBanner: () => setLastCompletedTask(null),
    undoLastCompletion,
    searchQuery,
    setSearchQuery,
    priorityFilter,
    setPriorityFilter,
    filteredTodayTasks,
    refresh,
    toggleComplete,
    createQuickTask,
    closeTaskWithEvidence,
  };
}
