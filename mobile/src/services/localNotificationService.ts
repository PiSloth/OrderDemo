import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import api from './api';
import {
  TaskInstance,
  TodoDashboardPayload,
  TodoTaskItem,
  UpcomingTrainingSessionItem,
} from '../types';

const KNOWN_TASK_IDS_KEY = '@todo_known_task_ids_v1';
const MORNING_ALARM_HOUR = 8;
const MORNING_ALARM_MINUTE = 30;
const KPI_REMINDER_HOUR = 8;
const KPI_REMINDER_MINUTE = 35;
const DUE_REMINDER_LEAD_MS = 30 * 60 * 1000; // 30 minutes before due time
const EAS_PROJECT_ID = 'a38e33f0-8a0f-4f3b-a009-39fba69459e8';

let handlerConfigured = false;
let permissionGrantedCache: boolean | null = null;
let hasRemotePushToken = false;

function ensureForegroundHandler() {
  if (handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

async function setupAndroidChannels() {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync('todo-new-tasks', {
    name: 'New Tasks',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#C67C16',
  });

  await Notifications.setNotificationChannelAsync('todo-reminders', {
    name: 'Task Due Reminders (30 min)',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 200, 300],
    lightColor: '#E11D48',
  });

  await Notifications.setNotificationChannelAsync('todo-morning', {
    name: 'Morning Daily Briefing',
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 200, 150, 200],
    lightColor: '#C67C16',
  });

  await Notifications.setNotificationChannelAsync('kpi-reminders', {
    name: 'KPI Task Reminders',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#E5941A',
  });

  await Notifications.setNotificationChannelAsync('training-reminders', {
    name: 'Training Reminders',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#6D28D9',
  });
}

function collectAllOpenTasks(dashboard: TodoDashboardPayload): TodoTaskItem[] {
  const map = new Map<number, TodoTaskItem>();
  const sources = [
    ...dashboard.today_tasks,
    ...dashboard.upcoming.tomorrow,
    ...dashboard.upcoming.next_3_days,
    ...dashboard.upcoming.next_7_days,
    ...dashboard.upcoming.later,
  ];
  for (const t of sources) {
    if (!t.is_completed) {
      map.set(t.id, t);
    }
  }
  return Array.from(map.values());
}

export const localNotificationService = {
  /**
   * Initialize notification channels, request OS permission, and attempt
   * to register an Expo Push Token with Laravel (gracefully ignored if FCM is not configured).
   */
  async initializeAndRegisterPush(): Promise<boolean> {
    try {
      ensureForegroundHandler();
      await setupAndroidChannels();

      const existing = await Notifications.getPermissionsAsync();
      let finalStatus = existing.status;
      if (finalStatus !== 'granted') {
        const req = await Notifications.requestPermissionsAsync();
        finalStatus = req.status;
      }

      permissionGrantedCache = finalStatus === 'granted';
      if (!permissionGrantedCache) {
        return false;
      }

      // Register remote Expo push token if available (requires FCM on Android standalone builds)
      try {
        const tokenRes = await Notifications.getExpoPushTokenAsync({
          projectId: EAS_PROJECT_ID,
        });
        if (tokenRes?.data) {
          await api.post('/push-token', { expo_push_token: tokenRes.data });
          hasRemotePushToken = true;
        }
      } catch {
        // Safe fallback: local scheduled notifications still work 100% without FCM
      }

      return true;
    } catch {
      return false;
    }
  },

  /**
   * Schedule:
   * 1) 30-minute pre-due reminders for every upcoming open task.
   * 2) 8:30 AM morning pre-alarm summarizing the day's tasks.
   */
  async syncTaskReminders(dashboard: TodoDashboardPayload): Promise<void> {
    try {
      if (permissionGrantedCache === false) return;
      if (permissionGrantedCache === null) {
        const ok = await this.initializeAndRegisterPush();
        if (!ok) return;
      }

      const scheduled = await Notifications.getAllScheduledNotificationsAsync();

      // Cancel old todo reminders and morning briefings before re-scheduling fresh ones
      await Promise.all(
        scheduled
          .filter((item) => {
            const type = item.content.data?.type;
            return (
              type === 'todo_due_30m' ||
              type === 'todo_morning_brief' ||
              type === 'todo_morning_daily'
            );
          })
          .map((item) =>
            Notifications.cancelScheduledNotificationAsync(item.identifier)
          )
      );

      const nowMs = Date.now();
      const openTasks = collectAllOpenTasks(dashboard);

      // 1. Schedule "30 minutes before due" reminders (skip tasks already submitted / pending close approval)
      const tasksWithFutureReminder = openTasks
        .filter((t) => Boolean(t.due_date) && !t.has_pending_close_request)
        .map((t) => ({
          task: t,
          triggerMs: new Date(t.due_date as string).getTime() - DUE_REMINDER_LEAD_MS,
        }))
        .filter((entry) => !Number.isNaN(entry.triggerMs) && entry.triggerMs > nowMs + 5000)
        .sort((a, b) => a.triggerMs - b.triggerMs)
        .slice(0, 40);

      for (const { task, triggerMs } of tasksWithFutureReminder) {
        const dueTimeStr = new Date(task.due_date as string).toLocaleTimeString(
          'en-US',
          { hour: 'numeric', minute: '2-digit' }
        );

        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Due in 30 minutes',
            body: `${task.title} (Due ${dueTimeStr})`,
            sound: true,
            data: {
              type: 'todo_due_30m',
              todo_id: task.id,
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(triggerMs),
            channelId: 'todo-reminders',
          },
        });
      }

      // 2. Schedule next 8:30 AM exact morning briefing with task count
      const now = new Date();
      const nextMorning = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        MORNING_ALARM_HOUR,
        MORNING_ALARM_MINUTE,
        0,
        0
      );
      const isForTomorrow = nextMorning.getTime() <= nowMs;
      if (isForTomorrow) {
        nextMorning.setDate(nextMorning.getDate() + 1);
      }

      const morningCount = isForTomorrow
        ? dashboard.upcoming.counts.tomorrow + dashboard.overview.overdue
        : dashboard.overview.due_today + dashboard.overview.overdue;

      const morningBody =
        morningCount > 0
          ? `Good morning! You have ${morningCount} task${morningCount === 1 ? '' : 's'} to focus on today.`
          : 'Good morning! Check your Today list to plan your day.';

      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Morning Task Briefing',
          body: morningBody,
          sound: true,
          data: {
            type: 'todo_morning_brief',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextMorning,
          channelId: 'todo-morning',
        },
      });

      // Also keep a recurring daily 8:30 AM fallback in case app isn't opened for a few days
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Today’s Tasks Ready',
          body: 'Review your tasks and deadlines for today.',
          sound: true,
          data: {
            type: 'todo_morning_daily',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: MORNING_ALARM_HOUR,
          minute: MORNING_ALARM_MINUTE,
          channelId: 'todo-morning',
        },
      });
    } catch {
      // Never break dashboard UX if notification scheduling fails on an emulator/device
    }
  },

  /**
   * Schedule local reminders for open KPI daily tasks and KPI tasks due this week:
   * 1) 30-minute pre-cutoff reminder for each open daily / this-week due KPI task.
   * 2) Next 8:35 AM daily KPI summary reminder covering daily + this-week due KPI tasks.
   */
  async syncKpiReminders(tasks: TaskInstance[]): Promise<void> {
    try {
      if (permissionGrantedCache === false) return;
      if (permissionGrantedCache === null) {
        const ok = await this.initializeAndRegisterPush();
        if (!ok) return;
      }

      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((item) => {
            const type = item.content.data?.type;
            return type === 'kpi_due_30m' || type === 'kpi_daily_week_brief';
          })
          .map((item) =>
            Notifications.cancelScheduledNotificationAsync(item.identifier)
          )
      );

      const now = new Date();
      const nowMs = now.getTime();
      const endOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999
      );
      // End of current week (Sunday 23:59:59)
      const dayOfWeek = now.getDay(); // 0 = Sun, 1 = Mon, ...
      const daysUntilSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
      const endOfWeek = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + daysUntilSunday,
        23,
        59,
        59,
        999
      );

      // Skip KPI tasks that are already submitted / pending approval (unless rejected for resubmission)
      const openKpiTasks = tasks.filter((t) => {
        if (t.is_waiting_approval || t.category === 'waiting') {
          return false;
        }
        if (
          [
            'pending_approval',
            'submitted',
            'waiting_approval',
            'first_approved',
            'approved',
            'passed',
            'cancelled',
            'failed_missed',
            'failed_late',
          ].includes(t.status)
        ) {
          return false;
        }
        if (t.submitted_at && !t.is_rejected) {
          return false;
        }
        return true;
      });

      const dailyKpiTasks = openKpiTasks.filter((t) => {
        if (t.category === 'daily' || t.period_type === 'daily' || t.is_due_today) {
          return true;
        }
        if (t.due_at) {
          const dueMs = new Date(t.due_at).getTime();
          if (!Number.isNaN(dueMs) && dueMs <= endOfToday.getTime()) {
            return true;
          }
        }
        return false;
      });

      const dailyIdSet = new Set(dailyKpiTasks.map((t) => t.id));

      const thisWeekDueKpiTasks = openKpiTasks.filter((t) => {
        if (dailyIdSet.has(t.id)) return false;
        const dueStr = t.due_at || t.period_end;
        if (!dueStr) return false;
        const dueMs = new Date(dueStr).getTime();
        if (Number.isNaN(dueMs)) return false;
        return dueMs <= endOfWeek.getTime();
      });

      const relevantTasks = [...dailyKpiTasks, ...thisWeekDueKpiTasks];

      // 1. Schedule 30-minute pre-cutoff reminders for daily & this-week due KPI tasks
      const upcomingWithCutoff = relevantTasks
        .filter((t) => Boolean(t.due_at))
        .map((t) => ({
          task: t,
          triggerMs: new Date(t.due_at as string).getTime() - DUE_REMINDER_LEAD_MS,
        }))
        .filter((entry) => !Number.isNaN(entry.triggerMs) && entry.triggerMs > nowMs + 5000)
        .sort((a, b) => a.triggerMs - b.triggerMs)
        .slice(0, 25);

      for (const { task, triggerMs } of upcomingWithCutoff) {
        const title = task.template?.title || task.title || 'KPI Task';
        const dueTimeStr = new Date(task.due_at as string).toLocaleTimeString(
          'en-US',
          { hour: 'numeric', minute: '2-digit' }
        );

        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'KPI Due in 30 minutes',
            body: `${title} (Due ${dueTimeStr})`,
            sound: true,
            data: {
              type: 'kpi_due_30m',
              kpi_task_id: task.id,
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(triggerMs),
            channelId: 'kpi-reminders',
          },
        });
      }

      // 2. Schedule next 8:35 AM KPI Daily & This-Week Due Summary Reminder
      if (relevantTasks.length > 0) {
        const nextBrief = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          KPI_REMINDER_HOUR,
          KPI_REMINDER_MINUTE,
          0,
          0
        );
        if (nextBrief.getTime() <= nowMs) {
          nextBrief.setDate(nextBrief.getDate() + 1);
        }

        const parts: string[] = [];
        if (dailyKpiTasks.length > 0) {
          parts.push(
            `${dailyKpiTasks.length} daily KPI ${
              dailyKpiTasks.length === 1 ? 'task' : 'tasks'
            }`
          );
        }
        if (thisWeekDueKpiTasks.length > 0) {
          parts.push(
            `${thisWeekDueKpiTasks.length} KPI ${
              thisWeekDueKpiTasks.length === 1 ? 'task' : 'tasks'
            } due this week`
          );
        }

        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'KPI Task Reminder',
            body: `You have ${parts.join(' and ')} to complete.`,
            sound: true,
            data: {
              type: 'kpi_daily_week_brief',
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: nextBrief,
            channelId: 'kpi-reminders',
          },
        });
      }
    } catch {
      // Never break app UX if KPI notification scheduling fails
    }
  },

  /**
   * Detect newly assigned open tasks since the last sync and fire an immediate
   * local notification banner for each new task.
   */
  async notifyNewTasks(dashboard: TodoDashboardPayload): Promise<void> {
    try {
      const openTasks = collectAllOpenTasks(dashboard);
      const currentIds = openTasks.map((t) => t.id);

      const storedRaw = await AsyncStorage.getItem(KNOWN_TASK_IDS_KEY);
      await AsyncStorage.setItem(KNOWN_TASK_IDS_KEY, JSON.stringify(currentIds));

      // First run after login establishes baseline without spamming old tasks
      if (!storedRaw) {
        return;
      }

      const knownSet = new Set<number>(JSON.parse(storedRaw));
      const newlyAdded = openTasks.filter(
        (t) => !knownSet.has(t.id) && !t.can_direct_close
      );

      if (newlyAdded.length === 0 || permissionGrantedCache === false) {
        return;
      }

      for (const task of newlyAdded.slice(0, 3)) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'New Task Assigned',
            body: task.requester_name
              ? `${task.requester_name}: ${task.title}`
              : task.title,
            sound: true,
            data: {
              type: 'todo_new_task',
              todo_id: task.id,
            },
          },
          trigger: null,
        });
      }
    } catch {
      // Ignore storage/notification errors gracefully
    }
  },

  /**
   * Offline-safe local Burmese reminder fallback for approved upcoming training sessions:
   * 1) 1 day before training day at 09:00 AM.
   * 2) 30 minutes before training start time.
   * Skipped when remote Expo Push is active to avoid duplicate banners.
   */
  async syncTrainingSessionReminders(
    sessions: UpcomingTrainingSessionItem[]
  ): Promise<void> {
    try {
      if (hasRemotePushToken) return;
      if (permissionGrantedCache === false) return;
      if (permissionGrantedCache === null) {
        const ok = await this.initializeAndRegisterPush();
        if (!ok) return;
      }

      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((item) => {
            const type = item.content.data?.type;
            return type === 'training_1d' || type === 'training_30m';
          })
          .map((item) =>
            Notifications.cancelScheduledNotificationAsync(item.identifier)
          )
      );

      const nowMs = Date.now();

      for (const session of sessions || []) {
        const titleText =
          session.title || session.training?.title || 'သင်တန်း';
        const locationText =
          session.channel === 'online'
            ? 'အွန်လိုင်း (Online)'
            : [session.place_label, session.venue].filter(Boolean).join(' · ') ||
              'သင်တန်းခန်းမ (သတ်မှတ်ရန်)';

        const slots =
          Array.isArray(session.schedule_slots) &&
          session.schedule_slots.length > 0
            ? session.schedule_slots.filter(
                (s) => s.date && s.status !== 'COMPLETED'
              )
            : (session.session_dates || []).map((d) => ({
                id: d,
                date: d,
                time: session.scheduled_at
                  ? session.scheduled_at.substring(11, 16)
                  : '09:00',
                trainer_name: session.trainer_name || null,
                status: 'PENDING',
                notes: null,
              }));

        for (const slot of slots) {
          if (!slot.date) continue;
          const parts = String(slot.date).substring(0, 10).split('-').map(Number);
          if (parts.length !== 3 || parts.some(Number.isNaN)) continue;

          const timeMatch = String(slot.time || '09:00').match(
            /^(\d{1,2}):(\d{2})/
          );
          const hour = timeMatch ? Number(timeMatch[1]) : 9;
          const minute = timeMatch ? Number(timeMatch[2]) : 0;

          const slotStart = new Date(
            parts[0],
            parts[1] - 1,
            parts[2],
            hour,
            minute,
            0,
            0
          );
          const timeLabel = slotStart.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
          });

          // 1 day before at 09:00 AM
          const dayBefore = new Date(
            parts[0],
            parts[1] - 1,
            parts[2] - 1,
            9,
            0,
            0,
            0
          );
          if (dayBefore.getTime() > nowMs + 5000) {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: 'မနက်ဖြန် သင်တန်းတက်ရောက်ရန် သတိပေးချက်',
                body: `မနက်ဖြန် (${slot.date}) တွင် "${titleText}" သင်တန်း ရှိပါသည်။ အချိန် - ${timeLabel}၊ နေရာ - ${locationText}။ ကြိုတင်ပြင်ဆင်ထားပါရန် သတိပေးအပ်ပါသည်။`,
                sound: true,
                data: {
                  type: 'training_1d',
                  session_id: session.id,
                  invite_token: session.invite_token || null,
                },
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: dayBefore,
                channelId: 'training-reminders',
              },
            });
          }

          // 30 minutes before start
          const thirtyMinBeforeMs = slotStart.getTime() - DUE_REMINDER_LEAD_MS;
          if (thirtyMinBeforeMs > nowMs + 5000) {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: 'သင်တန်းစတင်ရန် မိနစ် ၃၀ သာလိုတော့သည်',
                body: `"${titleText}" သင်တန်းသည် ${timeLabel} တွင် စတင်တော့မည်ဖြစ်ပါသည်။ နေရာ - ${locationText}။ အချိန်မီ (၁၀ မိနစ်ကြိုတင်၍) တက်ရောက်ပေးပါရန် သတိပေးအပ်ပါသည်။`,
                sound: true,
                data: {
                  type: 'training_30m',
                  session_id: session.id,
                  invite_token: session.invite_token || null,
                },
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: new Date(thirtyMinBeforeMs),
                channelId: 'training-reminders',
              },
            });
          }
        }
      }
    } catch {
      // Never break app UX if training reminder scheduling fails
    }
  },

  /**
   * Clear scheduled notifications & known task baseline on sign-out.
   */
  async clearOnLogout(): Promise<void> {
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await AsyncStorage.removeItem(KNOWN_TASK_IDS_KEY);
    } catch {
      // Ignore
    }
  },
};
