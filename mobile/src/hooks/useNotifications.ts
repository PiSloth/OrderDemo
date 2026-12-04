import { useCallback, useEffect, useState } from 'react';
import { notificationService } from '../services/notificationService';
import { alertReadStorage, getAlertKey } from '../services/alertReadStorage';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../services/api';
import { TaskNotificationItem } from '../types';

export function useNotifications(onCountChange?: (count: number) => void) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [notifications, setNotifications] = useState<TaskNotificationItem[]>(
    []
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [res, readMap] = await Promise.all([
          notificationService.list(),
          alertReadStorage.loadReadMap(userId),
        ]);

        const { items, unreadCount: localUnread } =
          alertReadStorage.applyLocalState(res.notifications || [], readMap);

        setNotifications(items);
        setUnreadCount(localUnread);
        onCountChange?.(localUnread);
      } catch (err) {
        setError(getApiErrorMessage(err, 'Failed to load alerts.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onCountChange, userId]
  );

  useEffect(() => {
    loadNotifications(false);
  }, [loadNotifications]);

  const refresh = useCallback(() => {
    loadNotifications(true);
  }, [loadNotifications]);

  const markAsRead = useCallback(
    async (targetOrId: TaskNotificationItem | number) => {
      const target =
        typeof targetOrId === 'number'
          ? notifications.find((n) => n.id === targetOrId)
          : targetOrId;

      if (!target || target.read) return;

      const key = getAlertKey(target);

      // Optimistic local state + persist to mobile AsyncStorage immediately
      setNotifications((prev) => {
        const next = prev.map((n) =>
          getAlertKey(n) === key ? { ...n, read: true } : n
        );
        const nextUnread = next.reduce((acc, n) => acc + (n.read ? 0 : 1), 0);
        setUnreadCount(nextUnread);
        onCountChange?.(nextUnread);
        return next;
      });

      await alertReadStorage.markRead([key], userId);

      // Sync to backend for persisted server TaskNotification records
      if (!target.is_virtual && target.id > 0) {
        try {
          await notificationService.markAsRead(target.id);
        } catch (err) {
          console.warn('Failed to sync notification read to server:', err);
        }
      }
    },
    [notifications, onCountChange, userId]
  );

  const markAllAsRead = useCallback(async () => {
    const unreadKeys = notifications
      .filter((n) => !n.read)
      .map((n) => getAlertKey(n));

    if (unreadKeys.length === 0) return;

    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    onCountChange?.(0);

    await alertReadStorage.markRead(unreadKeys, userId);

    try {
      await notificationService.markAllAsRead();
    } catch (err) {
      console.warn('Failed to sync read-all to server:', err);
    }
  }, [notifications, onCountChange, userId]);

  return {
    notifications,
    unreadCount,
    loading,
    refreshing,
    error,
    refresh,
    markAsRead,
    markAllAsRead,
  };
}
