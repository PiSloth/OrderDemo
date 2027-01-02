import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  StyleSheet,
  View,
  ActivityIndicator,
  StatusBar,
  BackHandler,
} from 'react-native';
import * as Updates from 'expo-updates';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { TamaguiProvider } from 'tamagui';
import tamaguiConfig from './tamagui.config';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { LoginScreen } from './src/screens/LoginScreen';
import { TodoDashboardScreen } from './src/screens/TodoDashboardScreen';
import { TaskListScreen } from './src/screens/TaskListScreen';
import { TaskSubmitScreen } from './src/screens/TaskSubmitScreen';
import { KpiApprovalReviewScreen } from './src/screens/KpiApprovalReviewScreen';
import { NotificationScreen } from './src/screens/NotificationScreen';
import { MySkillPerformanceScreen } from './src/screens/MySkillPerformanceScreen';
import { TakeTestScreen } from './src/screens/TakeTestScreen';
import { TopAppBar } from './src/components/TopAppBar';
import { LeftDrawerMenu } from './src/components/LeftDrawerMenu';
import { UserProfileModal } from './src/components/UserProfileModal';
import {
  ActiveNavTab,
  FooterAppBar,
} from './src/components/FooterAppBar';
import { notificationService } from './src/services/notificationService';
import { alertReadStorage } from './src/services/alertReadStorage';
import { taskService } from './src/services/taskService';
import { todoDashboardService } from './src/services/todoDashboardService';
import { trainingService } from './src/services/trainingService';
import { localNotificationService } from './src/services/localNotificationService';
import { lightColors } from './src/theme';
import {
  KpiApprovalItem,
  SelectedTestTarget,
  TaskInstance,
} from './src/types';

type ScreenName =
  | ActiveNavTab
  | 'taskSubmit'
  | 'kpiApprovalReview'
  | 'takeTest';

const AppNavigator: React.FC = () => {
  const { user, loading, logout, updateUser, refreshProfile } = useAuth();
  const [currentScreen, setCurrentScreen] = useState<ScreenName>('home');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskInstance | null>(null);
  const [selectedApproval, setSelectedApproval] =
    useState<KpiApprovalItem | null>(null);
  const [selectedTest, setSelectedTest] =
    useState<SelectedTestTarget | null>(null);
  const [skillRefreshKey, setSkillRefreshKey] = useState(0);
  const [approvalQueue, setApprovalQueue] = useState<KpiApprovalItem[]>([]);
  const [homeDueCount, setHomeDueCount] = useState(0);
  const [kpiDueCount, setKpiDueCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [quickAddSignal, setQuickAddSignal] = useState(0);

  const fetchUnreadCount = useCallback(async () => {
    try {
      const [res, readMap] = await Promise.all([
        notificationService.list(),
        alertReadStorage.loadReadMap(user?.id ?? null),
      ]);
      const { unreadCount: localUnread } = alertReadStorage.applyLocalState(
        res.notifications || [],
        readMap
      );
      setUnreadCount(localUnread);
    } catch (e) {
      console.warn('Failed to fetch unread count:', e);
    }
  }, [user?.id]);

  useEffect(() => {
    if (user) {
      fetchUnreadCount();
      localNotificationService.initializeAndRegisterPush();
    } else {
      setCurrentScreen('home');
      setSelectedTask(null);
      setSelectedApproval(null);
      setSelectedTest(null);
      setHomeDueCount(0);
      setKpiDueCount(0);
      setUnreadCount(0);
    }
  }, [user, fetchUnreadCount]);

  const syncBadgeCounts = useCallback(async () => {
    try {
      const [payload, kpiRes, trainingRes] = await Promise.all([
        todoDashboardService.fetchDashboard().catch(() => null),
        taskService.list().catch(() => null),
        trainingService.fetchMySkillPerformance().catch(() => null),
      ]);
      if (payload) {
        setHomeDueCount(payload.overview?.due_today || 0);
        await localNotificationService.notifyNewTasks(payload);
        await localNotificationService.syncTaskReminders(payload);
      }
      if (kpiRes) {
        setKpiDueCount(kpiRes.must_do_summary?.due_today || 0);
        if (kpiRes.data) {
          await localNotificationService.syncKpiReminders(kpiRes.data);
        }
      }
      if (trainingRes?.upcoming_sessions) {
        await localNotificationService.syncTrainingSessionReminders(
          trainingRes.upcoming_sessions
        );
      }
      fetchUnreadCount();
    } catch {
      // Silent background sync
    }
  }, [fetchUnreadCount]);

  // Background/foreground sync for new-task alerts, due badges, and reminders
  useEffect(() => {
    if (!user) return;

    syncBadgeCounts();

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncBadgeCounts();
      }
    });

    const intervalId = setInterval(syncBadgeCounts, 60000);

    return () => {
      appStateSub.remove();
      clearInterval(intervalId);
    };
  }, [user, syncBadgeCounts]);

  const handleLogout = useCallback(async () => {
    await localNotificationService.clearOnLogout();
    await logout();
  }, [logout]);

  // Handle Android hardware back button
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (currentScreen === 'taskSubmit') {
          setCurrentScreen('taskList');
          setSelectedTask(null);
          return true;
        }
        if (currentScreen === 'kpiApprovalReview') {
          setCurrentScreen('taskList');
          setSelectedApproval(null);
          return true;
        }
        if (currentScreen === 'takeTest') {
          setCurrentScreen('mySkillPerformance');
          setSelectedTest(null);
          return true;
        }
        if (currentScreen !== 'home') {
          setCurrentScreen('home');
          return true;
        }
        return false;
      }
    );

    return () => subscription.remove();
  }, [currentScreen]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={lightColors.primary} />
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  const showFooterBar =
    currentScreen !== 'taskSubmit' &&
    currentScreen !== 'kpiApprovalReview' &&
    currentScreen !== 'takeTest';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={lightColors.background}
      />

      {showFooterBar ? (
        <TopAppBar
          activeTab={currentScreen as ActiveNavTab}
          user={user}
          onPressAvatar={() => {
            setProfileModalOpen(true);
            refreshProfile();
          }}
        />
      ) : null}

      <View style={styles.content}>
        {currentScreen === 'home' && (
          <TodoDashboardScreen
            quickAddSignal={quickAddSignal}
            onQuickAddHandled={() => setQuickAddSignal(0)}
          />
        )}

        {currentScreen === 'taskList' && (
          <TaskListScreen
            onSelectTask={(task) => {
              setSelectedTask(task);
              setCurrentScreen('taskSubmit');
            }}
            onSelectApproval={(item, queue) => {
              setSelectedApproval(item);
              setApprovalQueue(queue && queue.length > 0 ? queue : [item]);
              setCurrentScreen('kpiApprovalReview');
            }}
            onTaskSubmitted={syncBadgeCounts}
          />
        )}

        {currentScreen === 'kpiApprovalReview' && selectedApproval && (
          <KpiApprovalReviewScreen
            item={selectedApproval}
            queue={approvalQueue}
            onBack={() => {
              setCurrentScreen('taskList');
              setSelectedApproval(null);
              setApprovalQueue([]);
            }}
            onQueueUpdated={syncBadgeCounts}
            onDecisionSuccess={() => {
              setCurrentScreen('taskList');
              setSelectedApproval(null);
              setApprovalQueue([]);
              syncBadgeCounts();
            }}
          />
        )}

        {currentScreen === 'taskSubmit' && selectedTask && (
          <TaskSubmitScreen
            task={selectedTask}
            onBack={() => {
              setCurrentScreen('taskList');
              setSelectedTask(null);
            }}
            onSubmitSuccess={() => {
              setCurrentScreen('taskList');
              setSelectedTask(null);
              syncBadgeCounts();
            }}
          />
        )}

        {currentScreen === 'notifications' && (
          <NotificationScreen
            onBack={() => setCurrentScreen('home')}
            onCountChange={setUnreadCount}
          />
        )}

        {currentScreen === 'mySkillPerformance' && (
          <MySkillPerformanceScreen
            refreshKey={skillRefreshKey}
            onOpenTest={(target) => {
              setSelectedTest(target);
              setCurrentScreen('takeTest');
            }}
          />
        )}

        {currentScreen === 'takeTest' && selectedTest && (
          <TakeTestScreen
            target={selectedTest}
            userId={user.id}
            onBack={() => {
              setSelectedTest(null);
              setCurrentScreen('mySkillPerformance');
            }}
            onSubmitted={() => {
              setSkillRefreshKey((k) => k + 1);
            }}
          />
        )}
      </View>

      {showFooterBar && (
        <FooterAppBar
          activeTab={currentScreen as ActiveNavTab}
          homeDueCount={homeDueCount}
          kpiDueCount={kpiDueCount}
          unreadCount={unreadCount}
          onOpenMenu={() => setDrawerOpen(true)}
          onSelectTab={(tab) => {
            setSelectedTask(null);
            setSelectedTest(null);
            setQuickAddSignal(0);
            setCurrentScreen(tab);
          }}
          onQuickAdd={() => {
            setSelectedTask(null);
            setSelectedTest(null);
            setCurrentScreen('home');
            setQuickAddSignal((n) => n + 1);
          }}
        />
      )}

      <LeftDrawerMenu
        visible={drawerOpen}
        user={user}
        activeScreen={currentScreen}
        onSelectScreen={(screen) => {
          setSelectedTask(null);
          setSelectedApproval(null);
          setSelectedTest(null);
          setQuickAddSignal(0);
          setCurrentScreen(screen);
        }}
        onClose={() => setDrawerOpen(false)}
      />

      <UserProfileModal
        visible={profileModalOpen}
        user={user}
        onClose={() => setProfileModalOpen(false)}
        onUserUpdated={updateUser}
        onLogout={handleLogout}
      />
    </SafeAreaView>
  );
};

export default function App() {
  const checkingUpdateRef = useRef(false);
  const lastUpdateCheckRef = useRef(0);
  const promptedUpdateRef = useRef(false);

  const checkForOtaUpdate = useCallback(async () => {
    if (__DEV__ || !Updates.isEnabled) return;
    if (checkingUpdateRef.current || promptedUpdateRef.current) return;

    const now = Date.now();
    if (now - lastUpdateCheckRef.current < 60_000) return;

    checkingUpdateRef.current = true;
    lastUpdateCheckRef.current = now;

    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        const fetched = await Updates.fetchUpdateAsync();
        if (fetched.isNew) {
          promptedUpdateRef.current = true;
          Alert.alert(
            'Update Ready',
            'A new version of Excellent Workspace has been downloaded. Restart now to apply?',
            [
              {
                text: 'Later',
                style: 'cancel',
                onPress: () => {
                  promptedUpdateRef.current = false;
                },
              },
              {
                text: 'Restart Now',
                onPress: async () => {
                  try {
                    await Updates.reloadAsync();
                  } catch {
                    promptedUpdateRef.current = false;
                  }
                },
              },
            ]
          );
        }
      }
    } catch {
      // Never interrupt app UX if offline or EAS update server is unreachable
    } finally {
      checkingUpdateRef.current = false;
    }
  }, []);

  useEffect(() => {
    checkForOtaUpdate();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkForOtaUpdate();
      }
    });

    return () => sub.remove();
  }, [checkForOtaUpdate]);

  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="light">
      <SafeAreaProvider>
        <AuthProvider>
          <AppNavigator />
        </AuthProvider>
      </SafeAreaProvider>
    </TamaguiProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  content: {
    flex: 1,
  },
  centered: {
    flex: 1,
    backgroundColor: lightColors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
