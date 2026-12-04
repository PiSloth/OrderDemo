import AsyncStorage from '@react-native-async-storage/async-storage';
import { TaskNotificationItem } from '../types';

const READ_STORAGE_KEY_PREFIX = '@alerts_read_map_v1_user_';
export const ALERT_RETENTION_DAYS = 30;
const ALERT_RETENTION_MS = ALERT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

type ReadMap = Record<string, number>; // alertKey -> readAt timestamp (ms)

function storageKey(userId?: number | null): string {
  return `${READ_STORAGE_KEY_PREFIX}${userId ?? 'default'}`;
}

export function getAlertKey(item: Pick<TaskNotificationItem, 'id' | 'alert_key'>): string {
  return item.alert_key || `notif:${item.id}`;
}

export function isAlertWithinOneMonth(createdAt?: string | null, nowMs = Date.now()): boolean {
  if (!createdAt) return false;
  const ts = new Date(createdAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts <= ALERT_RETENTION_MS;
}

function pruneExpired(map: ReadMap, nowMs = Date.now()): ReadMap {
  const next: ReadMap = {};
  for (const [key, readAt] of Object.entries(map)) {
    if (typeof readAt === 'number' && nowMs - readAt <= ALERT_RETENTION_MS) {
      next[key] = readAt;
    }
  }
  return next;
}

export const alertReadStorage = {
  async loadReadMap(userId?: number | null): Promise<ReadMap> {
    try {
      const raw = await AsyncStorage.getItem(storageKey(userId));
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      const pruned = pruneExpired(parsed as ReadMap);
      if (Object.keys(pruned).length !== Object.keys(parsed).length) {
        await AsyncStorage.setItem(storageKey(userId), JSON.stringify(pruned));
      }
      return pruned;
    } catch {
      return {};
    }
  },

  async markRead(alertKeys: string[], userId?: number | null): Promise<ReadMap> {
    const nowMs = Date.now();
    const current = await this.loadReadMap(userId);
    let changed = false;
    for (const key of alertKeys) {
      if (!current[key]) {
        current[key] = nowMs;
        changed = true;
      }
    }
    if (changed) {
      try {
        await AsyncStorage.setItem(storageKey(userId), JSON.stringify(pruneExpired(current, nowMs)));
      } catch {
        // Ignore storage write error
      }
    }
    return current;
  },

  applyLocalState(
    items: TaskNotificationItem[],
    readMap: ReadMap,
    nowMs = Date.now()
  ): { items: TaskNotificationItem[]; unreadCount: number } {
    const filtered = items
      .filter((item) => isAlertWithinOneMonth(item.created_at, nowMs))
      .map((item) => {
        const key = getAlertKey(item);
        const isRead = Boolean(item.read || readMap[key]);
        return {
          ...item,
          alert_key: key,
          read: isRead,
        };
      });

    const unreadCount = filtered.reduce((acc, item) => acc + (item.read ? 0 : 1), 0);
    return { items: filtered, unreadCount };
  },
};
