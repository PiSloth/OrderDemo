import { useCallback, useEffect, useMemo, useState } from 'react';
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
  TodoTaskItem,
} from '../types';

export function useTodoDashboard() {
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

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const payload = await todoDashboardService.fetchDashboard();
      setData(payload);
      // Non-blocking sync for 30-min reminders, 8:30 AM briefing, and new-task alerts
      localNotificationService.syncTaskReminders(payload);
      localNotificationService.notifyNewTasks(payload);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load your dashboard.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  const refresh = useCallback(() => {
    loadDashboard(true);
  }, [loadDashboard]);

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
