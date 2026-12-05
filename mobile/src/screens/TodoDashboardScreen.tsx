import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  PanResponder,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { ChevronDown } from '@tamagui/lucide-icons-2/icons/ChevronDown';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { Flag } from '@tamagui/lucide-icons-2/icons/Flag';
import { MessageSquare } from '@tamagui/lucide-icons-2/icons/MessageSquare';
import { RotateCcw } from '@tamagui/lucide-icons-2/icons/RotateCcw';
import { Search } from '@tamagui/lucide-icons-2/icons/Search';
import { SlidersHorizontal } from '@tamagui/lucide-icons-2/icons/SlidersHorizontal';
import { Star } from '@tamagui/lucide-icons-2/icons/Star';
import { User } from '@tamagui/lucide-icons-2/icons/User';
import { UserCheck } from '@tamagui/lucide-icons-2/icons/UserCheck';
import { Users } from '@tamagui/lucide-icons-2/icons/Users';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { useTodoDashboard } from '../hooks/useTodoDashboard';
import { notificationService } from '../services/notificationService';
import { getApiErrorMessage } from '../services/api';
import { QuickAddTodoModal } from '../components/todo/QuickAddTodoModal';
import { CloseTodoModal } from '../components/todo/CloseTodoModal';
import { DueDateChangeModal } from '../components/todo/DueDateChangeModal';
import { TaskCommentsModal } from '../components/todo/TaskCommentsModal';
import { EmptyState } from '../components/EmptyState';
import { lightColors } from '../theme';
import {
  TodoApprovalNeededItem,
  TodoPriorityLevel,
  TodoTaskItem,
} from '../types';

const PRIORITY_FILTERS: readonly {
  key: 'all' | TodoPriorityLevel;
  label: string;
}[] = [
  { key: 'all', label: 'All' },
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];

type SectionKey =
  | 'approval_needed'
  | 'attention'
  | 'today'
  | 'tomorrow'
  | 'upcoming'
  | 'completed';

interface TodoDashboardScreenProps {
  quickAddSignal?: number;
  onQuickAddHandled?: () => void;
}

function formatShortTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatShortDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function stripDeptPrefix(name?: string | null): string | null {
  if (!name) return null;
  return name.replace(/^(dep(t|artment)?\.?\s*)/i, '').trim() || null;
}

export const TodoDashboardScreen: React.FC<TodoDashboardScreenProps> = ({
  quickAddSignal = 0,
  onQuickAddHandled,
}) => {
  const {
    scope,
    setScope,
    data,
    loading,
    refreshing,
    error,
    togglingId,
    lastCompletedTask,
    clearUndoBanner,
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
  } = useTodoDashboard();

  const [scopeTrackWidth, setScopeTrackWidth] = useState(0);
  const scopeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scopeAnim, {
      toValue: scope === 'department' ? 1 : 0,
      useNativeDriver: true,
      friction: 9,
      tension: 110,
    }).start();
  }, [scope, scopeAnim]);

  const scopePanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.3,
        onPanResponderRelease: (_, g) => {
          if (g.dx > 20 && scope === 'personal') {
            setScope('department');
          } else if (g.dx < -20 && scope === 'department') {
            setScope('personal');
          }
        },
      }),
    [scope, setScope]
  );

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [closingTask, setClosingTask] = useState<TodoTaskItem | null>(null);
  const [dueDateTask, setDueDateTask] = useState<TodoTaskItem | null>(null);
  const [commentTask, setCommentTask] = useState<TodoTaskItem | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);
  const [respondingApproval, setRespondingApproval] = useState<{
    commentId: number;
    action: 'accept' | 'reject';
  } | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<SectionKey, boolean>
  >({
    approval_needed: false,
    attention: false,
    today: false,
    tomorrow: false,
    upcoming: false,
    completed: true,
  });

  const handleRespondApproval = (
    item: TodoApprovalNeededItem,
    action: 'accept' | 'reject'
  ) => {
    const title = action === 'accept' ? 'Accept Request' : 'Reject Request';
    const body =
      action === 'accept'
        ? `Accept ${item.request_label.toLowerCase()} for "${item.task_title}"?`
        : `Reject ${item.request_label.toLowerCase()} for "${item.task_title}"?`;

    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'accept' ? 'Accept' : 'Reject',
        style: action === 'reject' ? 'destructive' : 'default',
        onPress: async () => {
          setRespondingApproval({ commentId: item.comment_id, action });
          try {
            const res = await notificationService.respondActionStep(
              item.comment_id,
              action
            );
            refresh();
            Alert.alert(
              action === 'accept' ? 'Accepted' : 'Rejected',
              res.message
            );
          } catch (err) {
            Alert.alert(
              'Action Failed',
              getApiErrorMessage(err, 'Could not respond to this request.')
            );
          } finally {
            setRespondingApproval(null);
          }
        },
      },
    ]);
  };

  useEffect(() => {
    if (quickAddSignal > 0) {
      setQuickAddOpen(true);
      onQuickAddHandled?.();
    }
  }, [quickAddSignal, onQuickAddHandled]);

  const toggleSection = (key: SectionKey) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const { overdueOrCritical, regularOpen, completedToday, timedToday } =
    useMemo(() => {
      const overdueCrit: TodoTaskItem[] = [];
      const open: TodoTaskItem[] = [];
      const done: TodoTaskItem[] = [];
      const timed: TodoTaskItem[] = [];

      for (const task of filteredTodayTasks) {
        if (task.is_completed) {
          done.push(task);
          continue;
        }
        if (task.is_due_today && task.due_date) {
          timed.push(task);
        }
        if (task.is_overdue || task.priority_level === 'critical') {
          overdueCrit.push(task);
        } else {
          open.push(task);
        }
      }

      return {
        overdueOrCritical: overdueCrit,
        regularOpen: open,
        completedToday: done,
        timedToday: timed,
      };
    }, [filteredTodayTasks]);

  const { tomorrowTasks, laterUpcomingTasks } = useMemo(() => {
    if (!data) {
      return { tomorrowTasks: [] as TodoTaskItem[], laterUpcomingTasks: [] as TodoTaskItem[] };
    }
    const q = searchQuery.trim().toLowerCase();
    const matches = (task: TodoTaskItem) => {
      if (priorityFilter !== 'all' && task.priority_level !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.category_name.toLowerCase().includes(q) ||
        (task.department_name || '').toLowerCase().includes(q)
      );
    };

    const tomorrow = (data.upcoming.tomorrow || []).filter(matches);
    const later = [
      ...(data.upcoming.next_3_days || []),
      ...(data.upcoming.next_7_days || []),
      ...(data.upcoming.later || []),
    ].filter(matches);

    return { tomorrowTasks: tomorrow, laterUpcomingTasks: later };
  }, [data, searchQuery, priorityFilter]);

  if (loading && !data) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={lightColors.primary} />
      </View>
    );
  }

  if (error && !data) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="⚠️"
          title="Unable to Load Tasks"
          subtitle={error}
          actionLabel="Retry"
          onAction={refresh}
        />
      </View>
    );
  }

  if (!data) return null;

  const { overview } = data;

  const renderSectionHeader = (
    key: SectionKey,
    title: string,
    count: number,
    options?: {
      color?: '#BE123C' | '#8C857B' | typeof lightColors.textPrimary;
      icon?: React.ReactNode;
    }
  ) => {
    const isCollapsed = collapsedSections[key];
    const headerColor = options?.color ?? lightColors.textPrimary;

    return (
      <TouchableOpacity
        style={styles.sectionHeader}
        onPress={() => toggleSection(key)}
        activeOpacity={0.7}
      >
        <XStack items="center" gap={6} flex={1}>
          {options?.icon}
          <Text color={headerColor} fontSize={14} fontWeight="700">
            {title}
          </Text>
          <Text color="#9A9389" fontSize={12} fontWeight="600">
            {count}
          </Text>
        </XStack>
        {isCollapsed ? (
          <ChevronRight size={16} color="#9A9389" />
        ) : (
          <ChevronDown size={16} color="#9A9389" />
        )}
      </TouchableOpacity>
    );
  };

  const renderMinimalTaskRow = (
    task: TodoTaskItem,
    isUpcomingRow = false
  ) => {
    const isBusy = togglingId === task.id;
    const isExpanded = expandedTaskId === task.id;
    const deptClean = stripDeptPrefix(task.department_name);
    const subtitleParts = [deptClean, task.category_name].filter(Boolean);
    const subtitle =
      subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'General';

    const flagInfo = task.is_completed
      ? null
      : task.has_pending_close_request
      ? { color: '#D97706' as const, label: 'pending' }
      : task.is_overdue
      ? {
          color: '#E11D48' as const,
          label:
            task.days_overdue > 1 ? `${task.days_overdue}d late` : 'overdue',
        }
      : task.priority_level === 'critical'
      ? { color: '#E11D48' as const, label: 'critical' }
      : task.is_due_today
      ? { color: '#D97706' as const, label: 'today' }
      : null;

    const upcomingDateTag =
      isUpcomingRow && !flagInfo
        ? formatShortDate(task.due_date) || task.due_label
        : null;

    const handleCheckboxPress = () => {
      if (task.is_completed) {
        toggleComplete(task);
        return;
      }
      if (task.has_pending_close_request && !task.can_direct_close) {
        Alert.alert(
          'Close Request Pending',
          `Waiting for ${task.requester_name || 'the task requester'} to approve your close request.`
        );
        return;
      }
      setClosingTask(task);
    };

    return (
      <View
        key={task.id}
        style={[styles.taskRowWrap, isExpanded && styles.taskRowExpanded]}
      >
        <View style={styles.taskRow}>
          {/* Rounded-square checkbox (tap to open Close Modal or reopen) */}
          <TouchableOpacity
            style={[
              styles.checkbox,
              task.is_completed && styles.checkboxChecked,
            ]}
            onPress={handleCheckboxPress}
            disabled={isBusy}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={lightColors.primary} />
            ) : task.is_completed ? (
              <Check size={13} color={lightColors.textOnPrimary} />
            ) : null}
          </TouchableOpacity>

          {/* Title & Sub-header (tap to expand/collapse details) */}
          <TouchableOpacity
            style={styles.taskBody}
            onPress={() =>
              setExpandedTaskId((prev) => (prev === task.id ? null : task.id))
            }
            activeOpacity={0.7}
          >
            <YStack flex={1} gap={2}>
              <Text
                color={
                  task.is_completed
                    ? lightColors.textMuted
                    : lightColors.textPrimary
                }
                fontSize={15}
                fontWeight="500"
                textDecorationLine={task.is_completed ? 'line-through' : 'none'}
              >
                {task.title}
              </Text>
              <Text color="#8C857B" fontSize={12} numberOfLines={1}>
                {subtitle}
              </Text>
            </YStack>

            {/* Right-aligned subtle Flag or Date */}
            {flagInfo ? (
              <XStack items="center" gap={4} pl={8}>
                <Flag size={12} color={flagInfo.color} />
                <Text color={flagInfo.color} fontSize={12} fontWeight="600">
                  {flagInfo.label}
                </Text>
              </XStack>
            ) : upcomingDateTag ? (
              <Text color="#8C857B" fontSize={12} fontWeight="600" pl={8}>
                {upcomingDateTag}
              </Text>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Quiet Collapsible Detail Drawer with Due Date Request & Comment Actions */}
        {isExpanded ? (
          <YStack pl={33} pt={4} pb={8} gap={8}>
            {task.description ? (
              <Text color={lightColors.textSecondary} fontSize={13}>
                {task.description}
              </Text>
            ) : null}
            <XStack flexWrap="wrap" gap={10}>
              <Text color="#8C857B" fontSize={11} fontWeight="600">
                Due: {task.due_label}
                {formatShortTime(task.due_date)
                  ? ` · ${formatShortTime(task.due_date)}`
                  : ''}
              </Text>
              <Text color="#8C857B" fontSize={11} fontWeight="600">
                Priority: {task.priority}
              </Text>
              {task.branch_name ? (
                <Text color="#8C857B" fontSize={11} fontWeight="600">
                  {task.branch_name}
                </Text>
              ) : null}
            </XStack>

            {/* Expanded Action Buttons */}
            <XStack gap={8} pt={2}>
              {!task.is_completed ? (
                <TouchableOpacity
                  style={[
                    styles.expandedActionBtn,
                    task.has_pending_due_date_request &&
                      styles.expandedActionBtnPending,
                  ]}
                  onPress={() => {
                    if (task.has_pending_due_date_request) {
                      Alert.alert(
                        'Request Pending',
                        'A due date change request is already pending approval from the requester.'
                      );
                      return;
                    }
                    if (task.is_overdue) {
                      Alert.alert(
                        'Not Allowed',
                        'Due date change requests are not allowed because this task is already overdue.'
                      );
                      return;
                    }
                    setDueDateTask(task);
                  }}
                  activeOpacity={0.75}
                >
                  <Calendar
                    size={13}
                    color={
                      task.has_pending_due_date_request
                        ? '#D97706'
                        : lightColors.textPrimary
                    }
                  />
                  <Text
                    color={
                      task.has_pending_due_date_request
                        ? '#D97706'
                        : lightColors.textPrimary
                    }
                    fontSize={12}
                    fontWeight="700"
                  >
                    {task.has_pending_due_date_request
                      ? 'Date Pending'
                      : 'Due Date'}
                  </Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.expandedActionBtn}
                onPress={() => setCommentTask(task)}
                activeOpacity={0.75}
              >
                <MessageSquare size={13} color={lightColors.textPrimary} />
                <Text
                  color={lightColors.textPrimary}
                  fontSize={12}
                  fontWeight="700"
                >
                  Comment
                  {task.comments_count && task.comments_count > 0
                    ? ` (${task.comments_count})`
                    : ''}
                </Text>
              </TouchableOpacity>
            </XStack>
          </YStack>
        ) : null}
      </View>
    );
  };

  const approvalNeededItems = data.approval_needed || [];
  const hasAnyOpenTasks =
    approvalNeededItems.length > 0 ||
    overdueOrCritical.length > 0 ||
    regularOpen.length > 0 ||
    tomorrowTasks.length > 0 ||
    laterUpcomingTasks.length > 0;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={lightColors.primary}
          />
        }
      >
        {/* Minimalist Things-style Header */}
        <XStack items="center" justify="space-between" mb={16}>
          <YStack gap={2} flex={1} pr={10}>
            <XStack items="center" gap={8}>
              <Star size={24} color="#E5941A" fill="#E5941A" />
              <Text
                color={lightColors.textPrimary}
                fontSize={28}
                fontWeight="800"
                letterSpacing={-0.5}
              >
                Today
              </Text>
            </XStack>
            <Text color="#8C857B" fontSize={13} pl={32}>
              {overview.date_label} · {overview.completed_today} of{' '}
              {overview.total_today} done ({overview.completion_percentage}%)
            </Text>
          </YStack>

          <XStack items="center" gap={8}>
            {/* Compact Icon-Only Swipeable Personal / Department Toggle */}
            <View
              style={styles.scopeTrack}
              onLayout={(e) => setScopeTrackWidth(e.nativeEvent.layout.width)}
              {...scopePanResponder.panHandlers}
            >
              {scopeTrackWidth > 6 ? (
                <Animated.View
                  style={[
                    styles.scopeThumb,
                    {
                      width: (scopeTrackWidth - 6) / 2,
                      transform: [
                        {
                          translateX: scopeAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, (scopeTrackWidth - 6) / 2],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ) : null}

              <TouchableOpacity
                style={styles.scopeSegment}
                onPress={() => setScope('personal')}
                activeOpacity={0.8}
                accessibilityLabel="Personal Todo"
              >
                <User
                  size={16}
                  color={
                    scope === 'personal'
                      ? lightColors.textOnPrimary
                      : lightColors.textSecondary
                  }
                />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.scopeSegment}
                onPress={() => setScope('department')}
                activeOpacity={0.8}
                accessibilityLabel="Department Todo"
              >
                <Users
                  size={16}
                  color={
                    scope === 'department'
                      ? lightColors.textOnPrimary
                      : lightColors.textSecondary
                  }
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[
                styles.filterToggleBtn,
                (showFilters || searchQuery || priorityFilter !== 'all') &&
                  styles.filterToggleBtnActive,
              ]}
              onPress={() => setShowFilters((prev) => !prev)}
              activeOpacity={0.75}
            >
              <SlidersHorizontal
                size={16}
                color={
                  showFilters || searchQuery || priorityFilter !== 'all'
                    ? lightColors.textOnPrimary
                    : lightColors.textSecondary
                }
              />
            </TouchableOpacity>
          </XStack>
        </XStack>

        {/* Collapsible Minimal Search & Priority Filter */}
        {showFilters ? (
          <YStack gap={10} mb={16}>
            <XStack
              items="center"
              bg={lightColors.inputBg}
              rounded={10}
              px={12}
              minH={42}
              gap={8}
            >
              <Search size={15} color={lightColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search tasks..."
                placeholderTextColor={lightColors.placeholder}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </XStack>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              {PRIORITY_FILTERS.map((f) => {
                const active = priorityFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[
                      styles.filterChip,
                      active && styles.filterChipActive,
                    ]}
                    onPress={() => setPriorityFilter(f.key)}
                    activeOpacity={0.8}
                  >
                    <Text
                      fontSize={11}
                      fontWeight="700"
                      color={
                        active
                          ? lightColors.textOnPrimary
                          : lightColors.textSecondary
                      }
                    >
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </YStack>
        ) : null}

        {/* Things-style Soft Schedule & Progress Summary Box */}
        <YStack
          bg={lightColors.inputBg}
          rounded={12}
          px={14}
          py={12}
          mb={20}
          gap={8}
        >
          <XStack items="center" justify="space-between">
            <XStack items="center" gap={12}>
              <Text
                color={lightColors.textPrimary}
                fontSize={12}
                fontWeight="700"
              >
                {overview.remaining} remaining
              </Text>
              <Text color="#059669" fontSize={12} fontWeight="700">
                {overview.completed_today} done
              </Text>
              {overview.overdue > 0 ? (
                <Text color="#E11D48" fontSize={12} fontWeight="700">
                  {overview.overdue} overdue
                </Text>
              ) : null}
            </XStack>
            <Text color="#8C857B" fontSize={11} fontWeight="600">
              {overview.status_label}
            </Text>
          </XStack>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.min(100, overview.completion_percentage)}%` },
              ]}
            />
          </View>

          {timedToday.length > 0 ? (
            <YStack gap={5} pt={4}>
              {timedToday.slice(0, 4).map((t) => (
                <XStack key={`sched-${t.id}`} items="center" gap={8}>
                  <Text
                    color={
                      t.priority_level === 'critical' ? '#E11D48' : '#0284C7'
                    }
                    fontSize={12}
                    fontWeight="700"
                    width={64}
                  >
                    {formatShortTime(t.due_date) || 'Today'}
                  </Text>
                  <Text
                    color={lightColors.textSecondary}
                    fontSize={13}
                    flex={1}
                    numberOfLines={1}
                  >
                    {t.title}
                  </Text>
                </XStack>
              ))}
            </YStack>
          ) : null}
        </YStack>

        {/* Empty State */}
        {!hasAnyOpenTasks && completedToday.length === 0 ? (
          <YStack py={32} items="center" gap={4}>
            <Text
              color={lightColors.textPrimary}
              fontSize={15}
              fontWeight="600"
            >
              All clear
            </Text>
            <Text color="#8C857B" fontSize={13}>
              Tap + below to create a new task.
            </Text>
          </YStack>
        ) : null}

        {/* 0. Approval Needed (Pending resolver requests awaiting our department's decision) */}
        {approvalNeededItems.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'approval_needed',
              'Approval Needed',
              approvalNeededItems.length,
              {
                color: '#BE123C',
                icon: <UserCheck size={13} color="#BE123C" />,
              }
            )}
            {!collapsedSections.approval_needed ? (
              <YStack gap={8} pt={4}>
                {approvalNeededItems.map((item) => {
                  const busyAction =
                    respondingApproval &&
                    respondingApproval.commentId === item.comment_id
                      ? respondingApproval.action
                      : null;

                  return (
                    <View
                      key={`approval-${item.comment_id}`}
                      style={styles.approvalCard}
                    >
                      <XStack items="center" justify="space-between" gap={8}>
                        <Text
                          color={lightColors.textPrimary}
                          fontSize={14}
                          fontWeight="700"
                          flex={1}
                          numberOfLines={2}
                        >
                          {item.task_title}
                        </Text>
                        <View style={styles.approvalTypePill}>
                          <Text color="#92400E" fontSize={10} fontWeight="700">
                            {item.request_label}
                          </Text>
                        </View>
                      </XStack>

                      <Text color="#8C857B" fontSize={12}>
                        Requested by {item.requested_by_name}
                        {item.created_at_label
                          ? ` · ${item.created_at_label}`
                          : ''}
                      </Text>

                      <View style={styles.approvalMessageBox}>
                        <Text
                          color={lightColors.textPrimary}
                          fontSize={12}
                          lineHeight={17}
                        >
                          "{item.request_message}"
                        </Text>
                      </View>

                      <XStack items="center" gap={8} pt={2}>
                        <TouchableOpacity
                          style={[
                            styles.approvalBtn,
                            styles.approvalRejectBtn,
                            busyAction !== null && styles.approvalBtnDisabled,
                          ]}
                          onPress={() => handleRespondApproval(item, 'reject')}
                          disabled={busyAction !== null}
                          activeOpacity={0.8}
                        >
                          {busyAction === 'reject' ? (
                            <ActivityIndicator size="small" color="#BE123C" />
                          ) : (
                            <>
                              <X size={13} color="#BE123C" />
                              <Text
                                color="#BE123C"
                                fontSize={12}
                                fontWeight="700"
                              >
                                Reject
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.approvalBtn,
                            styles.approvalAcceptBtn,
                            busyAction !== null && styles.approvalBtnDisabled,
                          ]}
                          onPress={() => handleRespondApproval(item, 'accept')}
                          disabled={busyAction !== null}
                          activeOpacity={0.8}
                        >
                          {busyAction === 'accept' ? (
                            <ActivityIndicator
                              size="small"
                              color={lightColors.textOnPrimary}
                            />
                          ) : (
                            <>
                              <Check
                                size={13}
                                color={lightColors.textOnPrimary}
                              />
                              <Text
                                color={lightColors.textOnPrimary}
                                fontSize={12}
                                fontWeight="700"
                              >
                                Accept
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </XStack>
                    </View>
                  );
                })}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 1. Needs Attention (Collapsible) */}
        {overdueOrCritical.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'attention',
              'Needs Attention',
              overdueOrCritical.length,
              {
                color: '#BE123C',
                icon: <Flag size={13} color="#BE123C" />,
              }
            )}
            {!collapsedSections.attention ? (
              <YStack>
                {overdueOrCritical.map((t) => renderMinimalTaskRow(t, false))}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 2. Today's Tasks (Collapsible) */}
        {regularOpen.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader('today', 'Today', regularOpen.length)}
            {!collapsedSections.today ? (
              <YStack>
                {regularOpen.map((t) => renderMinimalTaskRow(t, false))}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 3. Tomorrow (Collapsible Minimalist List) */}
        {tomorrowTasks.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader('tomorrow', 'Tomorrow', tomorrowTasks.length, {
              icon: <Calendar size={13} color={lightColors.accent} />,
            })}
            {!collapsedSections.tomorrow ? (
              <YStack>
                {tomorrowTasks.map((t) => renderMinimalTaskRow(t, true))}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 4. Upcoming (Collapsible Minimalist List) */}
        {laterUpcomingTasks.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'upcoming',
              'Upcoming',
              laterUpcomingTasks.length,
              {
                icon: <Calendar size={13} color="#8C857B" />,
              }
            )}
            {!collapsedSections.upcoming ? (
              <YStack>
                {laterUpcomingTasks.map((t) => renderMinimalTaskRow(t, true))}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 5. Completed Today (Collapsible, collapsed by default) */}
        {completedToday.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'completed',
              'Completed Today',
              completedToday.length,
              { color: '#8C857B' }
            )}
            {!collapsedSections.completed ? (
              <YStack>
                {completedToday.map((t) => renderMinimalTaskRow(t, false))}
              </YStack>
            ) : null}
          </YStack>
        ) : null}
      </ScrollView>

      {/* Subtle Undo Toast */}
      {lastCompletedTask ? (
        <View style={styles.undoBar}>
          <Text
            color={lightColors.textOnPrimary}
            fontSize={13}
            fontWeight="600"
            flex={1}
            numberOfLines={1}
          >
            Completed: {lastCompletedTask.title}
          </Text>
          <TouchableOpacity
            style={styles.undoBtn}
            onPress={undoLastCompletion}
            activeOpacity={0.8}
          >
            <RotateCcw size={13} color={lightColors.primary} />
            <Text color={lightColors.primary} fontSize={12} fontWeight="800">
              Undo
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={clearUndoBanner} hitSlop={8}>
            <Text color="#A8A29E" fontSize={12} fontWeight="700">
              ✕
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 4-Step Quick Add Task Modal */}
      <QuickAddTodoModal
        visible={quickAddOpen}
        options={data.options}
        onClose={() => setQuickAddOpen(false)}
        onSubmit={createQuickTask}
      />

      {/* Close Task Modal (Status: Success + KPI Photo Evidence + Requester Note) */}
      <CloseTodoModal
        visible={closingTask !== null}
        task={closingTask}
        onClose={() => setClosingTask(null)}
        onSubmit={closeTaskWithEvidence}
      />

      {/* Due Date Change Request Modal (Web-aligned action_step) */}
      <DueDateChangeModal
        visible={dueDateTask !== null}
        task={dueDateTask}
        onClose={() => setDueDateTask(null)}
        onSuccess={refresh}
      />

      {/* Task Comments Modal */}
      <TaskCommentsModal
        visible={commentTask !== null}
        task={commentTask}
        onClose={() => setCommentTask(null)}
        onCommentAdded={refresh}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  centered: {
    flex: 1,
    backgroundColor: lightColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 32,
  },
  filterToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterToggleBtnActive: {
    backgroundColor: lightColors.primary,
  },
  scopeTrack: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: lightColors.inputBg,
    borderRadius: 18,
    padding: 3,
    width: 82,
    height: 36,
  },
  scopeThumb: {
    position: 'absolute',
    left: 3,
    top: 3,
    bottom: 3,
    borderRadius: 15,
    backgroundColor: lightColors.primary,
  },
  scopeSegment: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  searchInput: {
    flex: 1,
    color: lightColors.textPrimary,
    fontSize: 14,
    paddingVertical: 6,
  },
  filterRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
  },
  filterChipActive: {
    backgroundColor: lightColors.primary,
  },
  progressTrack: {
    height: 4,
    backgroundColor: '#E5E0D5',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 999,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E8E3D8',
  },
  taskRowWrap: {
    borderRadius: 10,
  },
  taskRowExpanded: {
    backgroundColor: '#F6F3EC',
    paddingHorizontal: 8,
    marginHorizontal: -8,
    marginVertical: 2,
  },
  expandedActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5DFD3',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  expandedActionBtnPending: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F5D08A',
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    gap: 12,
  },
  taskBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  checkbox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.6,
    borderColor: '#C7C1B5',
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: lightColors.primary,
    borderColor: lightColors.primary,
  },
  undoBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 12,
    backgroundColor: lightColors.primary,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  undoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: lightColors.textOnPrimary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  approvalCard: {
    backgroundColor: '#F6F3EC',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  approvalTypePill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  approvalMessageBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  approvalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  approvalRejectBtn: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  approvalAcceptBtn: {
    backgroundColor: lightColors.primary,
  },
  approvalBtnDisabled: {
    opacity: 0.55,
  },
});
