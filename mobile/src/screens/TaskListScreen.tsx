import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  NativeScrollEvent,
  NativeSyntheticEvent,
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
import { ClipboardCheck } from '@tamagui/lucide-icons-2/icons/ClipboardCheck';
import { FileWarning } from '@tamagui/lucide-icons-2/icons/FileWarning';
import { Flag } from '@tamagui/lucide-icons-2/icons/Flag';
import { RotateCcw } from '@tamagui/lucide-icons-2/icons/RotateCcw';
import { Search } from '@tamagui/lucide-icons-2/icons/Search';
import { Send } from '@tamagui/lucide-icons-2/icons/Send';
import { SlidersHorizontal } from '@tamagui/lucide-icons-2/icons/SlidersHorizontal';
import { Upload } from '@tamagui/lucide-icons-2/icons/Upload';
import { UserCheck } from '@tamagui/lucide-icons-2/icons/UserCheck';
import { useTasks } from '../hooks/useTasks';
import { taskService } from '../services/taskService';
import { getApiErrorMessage } from '../services/api';
import { EmptyState } from '../components/EmptyState';
import { lightColors } from '../theme';
import {
  KpiApprovalEmployee,
  KpiApprovalItem,
  TaskInstance,
  TaskTabKey,
} from '../types';

const CATEGORY_FILTERS: readonly { key: TaskTabKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'must_do', label: 'Must Do' },
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'on_demand', label: 'On-Demand' },
  { key: 'waiting', label: 'Submitted Today' },
];

type KpiSectionKey =
  | 'approvals'
  | 'attention'
  | 'due_today'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'on_demand'
  | 'waiting';

interface TaskListScreenProps {
  onSelectTask: (task: TaskInstance) => void;
  onSelectApproval?: (item: KpiApprovalItem, queue?: KpiApprovalItem[]) => void;
  onTaskSubmitted?: () => void;
}

const AUDIT_GROUP_COLORS = [
  { accent: '#2563EB', bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  { accent: '#059669', bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' },
  { accent: '#D97706', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  { accent: '#7C3AED', bg: '#F5F3FF', text: '#6D28D9', border: '#DDD6FE' },
  { accent: '#E11D48', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
  { accent: '#0891B2', bg: '#ECFEFF', text: '#0E7490', border: '#A5F3FC' },
  { accent: '#EA580C', bg: '#FFF7ED', text: '#C2410C', border: '#FED7AA' },
  { accent: '#4F46E5', bg: '#EEF2FF', text: '#4338CA', border: '#C7D2FE' },
] as const;

function getGroupColor(groupName: string) {
  let hash = 0;
  for (let i = 0; i < groupName.length; i += 1) {
    hash = (hash * 31 + groupName.charCodeAt(i)) | 0;
  }
  return AUDIT_GROUP_COLORS[Math.abs(hash) % AUDIT_GROUP_COLORS.length];
}

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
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

function isSubmittedTask(task: TaskInstance): boolean {
  return Boolean(
    task.is_waiting_approval ||
      task.category === 'waiting' ||
      task.status === 'submitted' ||
      task.status === 'pending_approval' ||
      task.status === 'waiting_first_approval' ||
      task.status === 'waiting_final_approval'
  );
}

function isSubmittedToday(task: TaskInstance): boolean {
  if (!isSubmittedTask(task)) return false;
  if (typeof task.is_submitted_today === 'boolean') {
    return task.is_submitted_today;
  }
  const iso = task.submitted_at || task.latest_submission?.submitted_at;
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const KpiSkeletonRows: React.FC<{ count?: number }> = ({ count = 4 }) => {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <YStack gap={4}>
      {Array.from({ length: count }).map((_, idx) => (
        <Animated.View
          key={`kpi-skel-${idx}`}
          style={[styles.skeletonRow, { opacity: pulse }]}
        >
          <View style={styles.skeletonCheckbox} />
          <YStack flex={1} gap={7}>
            <View
              style={[
                styles.skeletonTitleBar,
                { width: idx % 2 === 0 ? '74%' : '58%' },
              ]}
            />
            <View
              style={[
                styles.skeletonSubtitleBar,
                { width: idx % 2 === 0 ? '48%' : '40%' },
              ]}
            />
          </YStack>
          <View style={styles.skeletonTagBar} />
        </Animated.View>
      ))}
    </YStack>
  );
};

export const TaskListScreen: React.FC<TaskListScreenProps> = ({
  onSelectTask,
  onSelectApproval,
  onTaskSubmitted,
}) => {
  const {
    tasks,
    mustDoSummary,
    selectedMonth,
    monthOptions,
    changeMonth,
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
  } = useTasks();

  const [approvals, setApprovals] = useState<KpiApprovalItem[]>([]);
  const [approvalsPage, setApprovalsPage] = useState(1);
  const [approvalsHasMore, setApprovalsHasMore] = useState(false);
  const [approvalsTotal, setApprovalsTotal] = useState(0);
  const [approvalsTotalAll, setApprovalsTotalAll] = useState(0);
  const [serverApprovalEmployees, setServerApprovalEmployees] = useState<
    KpiApprovalEmployee[]
  >([]);
  const [loadingMoreApprovals, setLoadingMoreApprovals] = useState(false);
  const [selectedApproverEmployee, setSelectedApproverEmployee] = useState<
    string | null
  >(null);
  const [selectedApproverUserId, setSelectedApproverUserId] = useState<
    number | null
  >(null);
  const [categoryFilter, setCategoryFilter] = useState<TaskTabKey>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);
  const [quickSubmittingId, setQuickSubmittingId] = useState<number | null>(
    null
  );
  const approvalDotPulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(approvalDotPulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(approvalDotPulse, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [approvalDotPulse]);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<KpiSectionKey, boolean>
  >({
    approvals: false,
    attention: false,
    due_today: false,
    daily: false,
    weekly: false,
    monthly: false,
    on_demand: false,
    waiting: false,
  });

  const loadApprovals = useCallback(
    async (page = 1, append = false, userId?: number | null) => {
      if (append) {
        setLoadingMoreApprovals(true);
      }
      try {
        const res = await taskService.listApprovals(
          page,
          20,
          undefined,
          userId ?? null
        );
        const items = res.data || [];
        if (append) {
          setApprovals((prev) => {
            const seen = new Set(prev.map((a) => a.step_id));
            const next = items.filter((a) => !seen.has(a.step_id));
            return next.length > 0 ? [...prev, ...next] : prev;
          });
        } else {
          setApprovals(items);
        }
        setApprovalsPage(res.pagination?.current_page ?? page);
        setApprovalsHasMore(Boolean(res.pagination?.has_more));
        setApprovalsTotal(res.pagination?.total ?? res.count ?? items.length);
        if (typeof res.total_all === 'number') {
          setApprovalsTotalAll(res.total_all);
        } else if (!userId) {
          setApprovalsTotalAll(
            res.pagination?.total ?? res.count ?? items.length
          );
        }
        if (Array.isArray(res.employees)) {
          setServerApprovalEmployees(res.employees);
        }
      } catch {
        // Non-blocking if user has no approver queue
      } finally {
        if (append) {
          setLoadingMoreApprovals(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadApprovals(1, false, selectedApproverUserId);
  }, [loadApprovals, selectedApproverUserId]);

  const handleLoadMoreApprovals = useCallback(() => {
    if (!approvalsHasMore || loadingMoreApprovals) return;
    loadApprovals(approvalsPage + 1, true, selectedApproverUserId);
  }, [
    approvalsHasMore,
    loadingMoreApprovals,
    approvalsPage,
    loadApprovals,
    selectedApproverUserId,
  ]);

  const handleRefreshAll = useCallback(() => {
    refresh();
    loadApprovals(1, false, selectedApproverUserId);
  }, [refresh, loadApprovals, selectedApproverUserId]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!hasMore || loadingMore || loading || refreshing) return;
      const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
      const distanceFromBottom =
        contentSize.height - (layoutMeasurement.height + contentOffset.y);
      if (distanceFromBottom <= 220) {
        loadMore();
      }
    },
    [hasMore, loadingMore, loading, refreshing, loadMore]
  );

  const toggleSection = (key: KpiSectionKey) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleQuickSubmit = (task: TaskInstance) => {
    const title = task.template?.title || task.title || 'this task';
    Alert.alert(
      'Quick Submit',
      `Submit "${title}" for approval without photo evidence?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit',
          onPress: async () => {
            setQuickSubmittingId(task.id);
            try {
              await taskService.quickSubmit(task.id);
              Alert.alert('Submitted', 'Task submitted for approval.');
              refresh();
              onTaskSubmitted?.();
            } catch (err) {
              Alert.alert(
                'Submission Failed',
                getApiErrorMessage(err, 'Could not submit task.')
              );
            } finally {
              setQuickSubmittingId(null);
            }
          },
        },
      ]
    );
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      // Submitted tasks are shown only on the same day they were submitted;
      // on the next day they are hidden from the KPI list.
      if (isSubmittedTask(t) && !isSubmittedToday(t)) {
        return false;
      }
      if (categoryFilter === 'must_do' && !t.is_must_do) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'must_do' &&
        t.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (t.template?.title || t.title || '').toLowerCase().includes(q) ||
        (t.template?.group_name || '').toLowerCase().includes(q) ||
        (t.todo_task_text || '').toLowerCase().includes(q)
      );
    });
  }, [tasks, categoryFilter, searchQuery]);

  const sections = useMemo(() => {
    const buckets: Record<Exclude<KpiSectionKey, 'approvals'>, TaskInstance[]> = {
      attention: [],
      due_today: [],
      daily: [],
      weekly: [],
      monthly: [],
      on_demand: [],
      waiting: [],
    };

    for (const task of filteredTasks) {
      if (isSubmittedTask(task)) {
        buckets.waiting.push(task);
      } else if (task.is_overdue || task.is_rejected) {
        buckets.attention.push(task);
      } else if (task.is_due_today) {
        buckets.due_today.push(task);
      } else if (task.category === 'daily') {
        buckets.daily.push(task);
      } else if (task.category === 'weekly') {
        buckets.weekly.push(task);
      } else if (task.category === 'monthly') {
        buckets.monthly.push(task);
      } else {
        buckets.on_demand.push(task);
      }
    }

    return buckets;
  }, [filteredTasks]);

  const employeesNeedingApproval = useMemo<KpiApprovalEmployee[]>(() => {
    if (serverApprovalEmployees.length > 0) {
      return serverApprovalEmployees;
    }
    const counts = new Map<string, { id: number; count: number }>();
    for (const item of approvals) {
      const name = item.submitter_name || 'Unknown';
      const existing = counts.get(name);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(name, { id: item.submitter_user_id ?? 0, count: 1 });
      }
    }
    return Array.from(counts.entries())
      .map(([name, info]) => ({ id: info.id, name, count: info.count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [serverApprovalEmployees, approvals]);

  useEffect(() => {
    if (
      selectedApproverEmployee &&
      !employeesNeedingApproval.some((e) => e.name === selectedApproverEmployee)
    ) {
      setSelectedApproverEmployee(null);
      setSelectedApproverUserId(null);
    }
  }, [employeesNeedingApproval, selectedApproverEmployee]);

  const filteredApprovals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvals.filter((a) => {
      if (
        selectedApproverEmployee &&
        a.submitter_name !== selectedApproverEmployee
      ) {
        return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.submitter_name.toLowerCase().includes(q) ||
        a.group_name.toLowerCase().includes(q)
      );
    });
  }, [approvals, searchQuery, selectedApproverEmployee]);

  const activeMonthLabel =
    monthOptions.find((m) => m.value === selectedMonth)?.label ||
    selectedMonth ||
    'This Month';

  const submittedTodayCount = tasks.filter(isSubmittedToday).length;
  const openCount = tasks.filter((t) => !isSubmittedTask(t)).length;
  const visibleTotal = openCount + submittedTodayCount;
  const progressPct =
    visibleTotal > 0 ? Math.round((submittedTodayCount / visibleTotal) * 100) : 100;

  if (loading && tasks.length === 0) {
    return (
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <XStack items="center" justify="space-between" mb={16}>
            <YStack gap={6}>
              <View style={styles.skeletonHeaderTitle} />
              <View style={styles.skeletonHeaderSub} />
            </YStack>
            <View style={styles.skeletonHeaderCircle} />
          </XStack>
          <View style={styles.skeletonSummaryBox} />
          <View style={styles.skeletonSectionBar} />
          <KpiSkeletonRows count={6} />
        </ScrollView>
      </View>
    );
  }

  if (error && tasks.length === 0) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="⚠️"
          title="Unable to Load KPI Tasks"
          subtitle={error}
          actionLabel="Retry"
          onAction={refresh}
        />
      </View>
    );
  }

  const renderSectionHeader = (
    key: KpiSectionKey,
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

  const renderMinimalKpiRow = (task: TaskInstance) => {
    const isBusy = quickSubmittingId === task.id;
    const isExpanded = expandedTaskId === task.id;
    const template = task.template;
    const displayTitle = template?.title || task.title || 'Untitled KPI Task';
    const groupName = template?.group_name || 'KPI';
    const periodLabel = String(task.period_type || 'task').replace(/_/g, ' ');
    const subtitleParts = [
      groupName,
      periodLabel,
      task.todo_task_text ? `Todo: ${task.todo_task_text}` : null,
    ].filter(Boolean);
    const subtitle = subtitleParts.join(' · ');

    const photoRangeLabel = template?.requires_images
      ? `${template.min_images ?? 0}${
          template.max_images ? `–${template.max_images}` : '+'
        }`
      : null;

    const rejectionNote = task.latest_rejection_reason || task.failure_reason;

    const submitted = isSubmittedTask(task);

    const flagInfo = submitted
      ? null
      : task.is_rejected
      ? { color: '#C2410C' as const, label: 'rejected', kind: 'rejected' as const }
      : task.is_overdue
      ? { color: '#E11D48' as const, label: 'overdue', kind: 'flag' as const }
      : task.is_due_today
      ? { color: '#D97706' as const, label: 'today', kind: 'flag' as const }
      : null;

    const dateTag =
      !submitted && !flagInfo
        ? formatShortDate(task.due_at) || task.due_label || null
        : null;

    const handleCheckboxPress = () => {
      if (submitted) {
        if (task.can_submit) {
          onSelectTask(task);
          return;
        }
        Alert.alert(
          'Submitted Today',
          'This KPI submission is pending approver review.'
        );
        return;
      }
      if (task.todo_closed === false) {
        Alert.alert(
          'Linked Todo Open',
          'Please close the linked Todo task first before submitting this KPI.'
        );
        return;
      }
      if (task.can_direct_submit_no_evidence) {
        handleQuickSubmit(task);
        return;
      }
      if (task.can_submit) {
        onSelectTask(task);
        return;
      }
      setExpandedTaskId((prev) => (prev === task.id ? null : task.id));
    };

    return (
      <View
        key={task.id}
        style={[styles.taskRowWrap, isExpanded && styles.taskRowExpanded]}
      >
        <View style={styles.taskRow}>
          {/* Rounded-square checkbox (exact match to TodoDashboardScreen) */}
          <TouchableOpacity
            style={[
              styles.checkbox,
              submitted && styles.checkboxWaiting,
            ]}
            onPress={handleCheckboxPress}
            disabled={isBusy}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={lightColors.primary} />
            ) : submitted ? (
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
                  submitted
                    ? lightColors.textMuted
                    : lightColors.textPrimary
                }
                fontSize={15}
                fontWeight="500"
                textDecorationLine={submitted ? 'line-through' : 'none'}
              >
                {displayTitle}
              </Text>
              <Text color="#8C857B" fontSize={12} numberOfLines={1}>
                {subtitle}
              </Text>
            </YStack>

            {/* Right-aligned subtle Flag or Date */}
            {flagInfo ? (
              <XStack items="center" gap={4} pl={8}>
                {flagInfo.kind === 'rejected' ? (
                  <RotateCcw size={12} color={flagInfo.color} />
                ) : (
                  <Flag size={12} color={flagInfo.color} />
                )}
                <Text color={flagInfo.color} fontSize={12} fontWeight="600">
                  {flagInfo.label}
                </Text>
              </XStack>
            ) : dateTag ? (
              <Text color="#8C857B" fontSize={12} fontWeight="600" pl={8}>
                {dateTag}
              </Text>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Quiet Collapsible Detail Drawer (matches TodoDashboardScreen) */}
        {isExpanded ? (
          <YStack pl={33} pt={4} pb={8} gap={8}>
            <XStack flexWrap="wrap" gap={10}>
              <Text color="#8C857B" fontSize={11} fontWeight="600">
                Due: {task.due_label || 'No cutoff'}
              </Text>
              {photoRangeLabel ? (
                <Text color="#8C857B" fontSize={11} fontWeight="600">
                  Photos: {photoRangeLabel}
                </Text>
              ) : null}
              {task.approvers?.first ? (
                <Text color="#8C857B" fontSize={11} fontWeight="600">
                  Approver: {task.approvers.first}
                </Text>
              ) : null}
            </XStack>

            {task.is_rejected && rejectionNote ? (
              <View style={styles.rejectionBox}>
                <Text color="#9A3412" fontSize={12}>
                  <Text color="#9A3412" fontSize={12} fontWeight="700">
                    Rejection note:{' '}
                  </Text>
                  {rejectionNote}
                </Text>
              </View>
            ) : null}

            {task.todo_closed === false ? (
              <XStack items="center" gap={6} style={styles.blockerBox}>
                <FileWarning size={14} color="#92400E" />
                <Text color="#92400E" fontSize={12} flex={1}>
                  Close the linked Todo task first before submitting.
                </Text>
              </XStack>
            ) : null}

            {/* Expanded Action Buttons */}
            <XStack gap={8} pt={2} flexWrap="wrap">
              {task.can_direct_submit_no_evidence ? (
                <TouchableOpacity
                  style={[styles.expandedActionBtn, styles.quickSubmitBtn]}
                  onPress={() => handleQuickSubmit(task)}
                  disabled={isBusy}
                  activeOpacity={0.75}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#059669" />
                  ) : (
                    <>
                      <Send size={13} color="#059669" />
                      <Text color="#059669" fontSize={12} fontWeight="700">
                        Quick Submit
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}

              {task.can_submit ? (
                <TouchableOpacity
                  style={[styles.expandedActionBtn, styles.primaryActionBtn]}
                  onPress={() => onSelectTask(task)}
                  activeOpacity={0.75}
                >
                  {submitted ? (
                    <RotateCcw size={13} color={lightColors.textOnPrimary} />
                  ) : (
                    <Upload size={13} color={lightColors.textOnPrimary} />
                  )}
                  <Text
                    color={lightColors.textOnPrimary}
                    fontSize={12}
                    fontWeight="700"
                  >
                    {submitted
                      ? 'Resubmit'
                      : template?.requires_images
                      ? 'Submit Evidence'
                      : 'Submit with Remark'}
                  </Text>
                </TouchableOpacity>
              ) : submitted ? (
                <Text color="#8C857B" fontSize={12} fontWeight="600">
                  Submitted · Pending approver review
                </Text>
              ) : null}
            </XStack>
          </YStack>
        ) : null}
      </View>
    );
  };

  const hasAnyVisible = filteredTasks.length > 0 || filteredApprovals.length > 0;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={200}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefreshAll}
            tintColor={lightColors.primary}
          />
        }
      >
        {/* Minimalist Things-style Header (matches TodoDashboardScreen) */}
        <XStack items="center" justify="space-between" mb={16}>
          <YStack gap={2} flex={1} pr={10}>
            <XStack items="center" gap={8}>
              <ClipboardCheck size={24} color="#E5941A" />
              <Text
                color={lightColors.textPrimary}
                fontSize={28}
                fontWeight="800"
                letterSpacing={-0.5}
              >
                KPI
              </Text>
            </XStack>
            <Text color="#8C857B" fontSize={13} pl={32}>
              {activeMonthLabel} · {mustDoSummary.total} must-do ·{' '}
              {submittedTodayCount} submitted today
            </Text>
          </YStack>

          <XStack items="center" gap={8}>
            {approvals.length > 0 ? (
              <TouchableOpacity
                style={styles.toApproveQuickBtn}
                onPress={() => {
                  const activeQueue =
                    filteredApprovals.length > 0
                      ? filteredApprovals
                      : approvals;
                  onSelectApproval?.(activeQueue[0], activeQueue);
                }}
                activeOpacity={0.85}
              >
                <Animated.View
                  style={[
                    styles.toApprovePulseDot,
                    { opacity: approvalDotPulse },
                  ]}
                />
                <Text color="#FFFFFF" fontSize={12} fontWeight="800">
                  To Approve
                </Text>
                <View style={styles.toApproveCountBadge}>
                  <Text color="#FFFFFF" fontSize={11} fontWeight="800">
                    {approvalsTotalAll || approvalsTotal || approvals.length}
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.filterToggleBtn,
                (showFilters || searchQuery || categoryFilter !== 'all') &&
                  styles.filterToggleBtnActive,
              ]}
              onPress={() => setShowFilters((prev) => !prev)}
              activeOpacity={0.75}
            >
              <SlidersHorizontal
                size={16}
                color={
                  showFilters || searchQuery || categoryFilter !== 'all'
                    ? lightColors.textOnPrimary
                    : lightColors.textSecondary
                }
              />
            </TouchableOpacity>
          </XStack>
        </XStack>

        {/* Collapsible Minimal Search, Category & Month Filter */}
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
                placeholder="Search KPI tasks or groups..."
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
              {CATEGORY_FILTERS.map((f) => {
                const active = categoryFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[
                      styles.filterChip,
                      active && styles.filterChipActive,
                    ]}
                    onPress={() => setCategoryFilter(f.key)}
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

            {monthOptions.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {monthOptions.map((opt) => {
                  const active = selectedMonth === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.filterChip,
                        styles.monthFilterChip,
                        active && styles.filterChipActive,
                      ]}
                      onPress={() => changeMonth(opt.value)}
                      activeOpacity={0.8}
                    >
                      <Calendar
                        size={11}
                        color={
                          active
                            ? lightColors.textOnPrimary
                            : lightColors.textMuted
                        }
                      />
                      <Text
                        fontSize={11}
                        fontWeight="700"
                        color={
                          active
                            ? lightColors.textOnPrimary
                            : lightColors.textSecondary
                        }
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
          </YStack>
        ) : null}

        {/* Things-style Soft Summary Box */}
        <YStack
          bg={lightColors.inputBg}
          rounded={12}
          px={14}
          py={12}
          mb={20}
          gap={8}
        >
          <XStack items="center" justify="space-between" flexWrap="wrap" gap={6}>
            <XStack items="center" gap={12} flexWrap="wrap">
              <Text
                color={lightColors.textPrimary}
                fontSize={12}
                fontWeight="700"
              >
                {openCount} open
              </Text>
              <Text color="#059669" fontSize={12} fontWeight="700">
                {submittedTodayCount} submitted today
              </Text>
              {mustDoSummary.overdue > 0 ? (
                <Text color="#E11D48" fontSize={12} fontWeight="700">
                  {mustDoSummary.overdue} overdue
                </Text>
              ) : null}
              {mustDoSummary.rejected > 0 ? (
                <Text color="#C2410C" fontSize={12} fontWeight="700">
                  {mustDoSummary.rejected} rejected
                </Text>
              ) : null}
            </XStack>
            <Text color="#8C857B" fontSize={11} fontWeight="600">
              {mustDoSummary.total > 0 ? 'Action needed' : 'All clear'}
            </Text>
          </XStack>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.min(100, progressPct)}%` },
              ]}
            />
          </View>
        </YStack>

        {/* Empty State */}
        {!hasAnyVisible ? (
          <YStack py={36} items="center" gap={4}>
            <Text
              color={lightColors.textPrimary}
              fontSize={15}
              fontWeight="600"
            >
              All clear
            </Text>
            <Text color="#8C857B" fontSize={13}>
              {categoryFilter !== 'all' || searchQuery
                ? 'No KPI tasks match your current filter.'
                : 'No open KPI tasks for this month.'}
            </Text>
          </YStack>
        ) : null}

        {/* 0. Awaiting My Approval (Audit-inspired, current month only, paginated 20 per page) */}
        {approvals.length > 0 ? (
          <YStack mb={20}>
            {renderSectionHeader(
              'approvals',
              'Awaiting My Approval (This Month)',
              approvalsTotal || approvals.length,
              {
                color: '#BE123C',
                icon: <UserCheck size={13} color="#BE123C" />,
              }
            )}
            {!collapsedSections.approvals ? (
              <YStack gap={10} pt={4}>
                {/* Audit-inspired Quick Employee Selector Bar */}
                {employeesNeedingApproval.length > 1 ? (
                  <YStack style={styles.approverFilterBox} gap={7}>
                    <XStack items="center" gap={6}>
                      <Animated.View
                        style={[
                          styles.approverFilterDot,
                          { opacity: approvalDotPulse },
                        ]}
                      />
                      <Text color="#92400E" fontSize={11} fontWeight="800">
                        Employees Needing Your Approval
                      </Text>
                    </XStack>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.approverChipRow}
                    >
                      <TouchableOpacity
                        style={[
                          styles.approverChip,
                          selectedApproverEmployee === null &&
                            styles.approverChipActive,
                        ]}
                        onPress={() => {
                          setSelectedApproverEmployee(null);
                          setSelectedApproverUserId(null);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          color={
                            selectedApproverEmployee === null
                              ? '#FFFFFF'
                              : '#92400E'
                          }
                          fontSize={12}
                          fontWeight="700"
                        >
                          All
                        </Text>
                        <View
                          style={[
                            styles.approverChipBadge,
                            selectedApproverEmployee === null &&
                              styles.approverChipBadgeActive,
                          ]}
                        >
                          <Text
                            color={
                              selectedApproverEmployee === null
                                ? '#FFFFFF'
                                : '#78350F'
                            }
                            fontSize={10}
                            fontWeight="800"
                          >
                            {approvalsTotalAll || approvalsTotal || approvals.length}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      {employeesNeedingApproval.map((emp) => {
                        const isSelected =
                          selectedApproverEmployee === emp.name;
                        return (
                          <TouchableOpacity
                            key={`${emp.id}-${emp.name}`}
                            style={[
                              styles.approverChip,
                              isSelected && styles.approverChipActive,
                            ]}
                            onPress={() => {
                              if (isSelected) {
                                setSelectedApproverEmployee(null);
                                setSelectedApproverUserId(null);
                              } else {
                                setSelectedApproverEmployee(emp.name);
                                setSelectedApproverUserId(
                                  emp.id > 0 ? emp.id : null
                                );
                              }
                            }}
                            activeOpacity={0.8}
                          >
                            <Text
                              color={isSelected ? '#FFFFFF' : '#92400E'}
                              fontSize={12}
                              fontWeight="700"
                              numberOfLines={1}
                            >
                              {emp.name}
                            </Text>
                            <View
                              style={[
                                styles.approverChipBadge,
                                isSelected && styles.approverChipBadgeActive,
                              ]}
                            >
                              <Text
                                color={isSelected ? '#FFFFFF' : '#78350F'}
                                fontSize={10}
                                fontWeight="800"
                              >
                                {emp.count}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </YStack>
                ) : null}

                {/* Flat Minimalist Todo-Style Approval Rows */}
                {filteredApprovals.length === 0 ? (
                  <YStack py={14} items="center">
                    <Text color="#8C857B" fontSize={12} fontWeight="600">
                      No awaiting approvals match your filter.
                    </Text>
                  </YStack>
                ) : (
                  <YStack>
                    {filteredApprovals.map((item) => {
                      const groupColor = getGroupColor(
                        item.group_name || 'KPI'
                      );
                      const photoCount = item.images?.length ?? 0;
                      const metaParts = [
                        item.submitter_name,
                        item.group_name || 'KPI',
                        item.role_label,
                        photoCount > 0
                          ? `${photoCount} photo${photoCount === 1 ? '' : 's'}`
                          : null,
                      ].filter(Boolean);

                      return (
                        <TouchableOpacity
                          key={`approval-${item.step_id}`}
                          style={styles.taskRow}
                          onPress={() =>
                            onSelectApproval?.(item, filteredApprovals)
                          }
                          activeOpacity={0.7}
                        >
                          <View
                            style={[
                              styles.approvalIconBox,
                              {
                                backgroundColor: groupColor.bg,
                                borderColor: groupColor.border,
                              },
                            ]}
                          >
                            <UserCheck size={12} color={groupColor.accent} />
                          </View>

                          <YStack flex={1} gap={2}>
                            <Text
                              color={lightColors.textPrimary}
                              fontSize={15}
                              fontWeight="500"
                            >
                              {item.title}
                            </Text>
                            <Text
                              color="#8C857B"
                              fontSize={12}
                              numberOfLines={1}
                            >
                              {metaParts.join(' · ')}
                            </Text>
                          </YStack>

                          <XStack items="center" gap={4} pl={8}>
                            {item.is_late ? (
                              <Text
                                color="#E11D48"
                                fontSize={12}
                                fontWeight="600"
                              >
                                late
                              </Text>
                            ) : (
                              <Text
                                color="#C67C16"
                                fontSize={12}
                                fontWeight="600"
                              >
                                Review
                              </Text>
                            )}
                            <ChevronRight
                              size={14}
                              color={item.is_late ? '#E11D48' : '#C67C16'}
                            />
                          </XStack>
                        </TouchableOpacity>
                      );
                    })}
                  </YStack>
                )}

                {loadingMoreApprovals ? (
                  <YStack pt={4}>
                    <KpiSkeletonRows count={2} />
                  </YStack>
                ) : approvalsHasMore ? (
                  <TouchableOpacity
                    style={styles.loadMoreBtn}
                    onPress={handleLoadMoreApprovals}
                    activeOpacity={0.75}
                  >
                    <Text
                      color={lightColors.textSecondary}
                      fontSize={12}
                      fontWeight="700"
                    >
                      Load more approvals ({approvals.length} of {approvalsTotal})
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 1. Needs Attention (Overdue & Rejected) */}
        {sections.attention.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'attention',
              'Needs Attention',
              sections.attention.length,
              {
                color: '#BE123C',
                icon: <Flag size={13} color="#BE123C" />,
              }
            )}
            {!collapsedSections.attention ? (
              <YStack>{sections.attention.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 2. Due Today */}
        {sections.due_today.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'due_today',
              'Due Today',
              sections.due_today.length
            )}
            {!collapsedSections.due_today ? (
              <YStack>{sections.due_today.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 3. Daily */}
        {sections.daily.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader('daily', 'Daily', sections.daily.length, {
              icon: <Calendar size={13} color={lightColors.accent} />,
            })}
            {!collapsedSections.daily ? (
              <YStack>{sections.daily.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 4. Weekly */}
        {sections.weekly.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader('weekly', 'Weekly', sections.weekly.length, {
              icon: <Calendar size={13} color="#8C857B" />,
            })}
            {!collapsedSections.weekly ? (
              <YStack>{sections.weekly.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 5. Monthly */}
        {sections.monthly.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'monthly',
              'Monthly',
              sections.monthly.length,
              {
                icon: <Calendar size={13} color="#8C857B" />,
              }
            )}
            {!collapsedSections.monthly ? (
              <YStack>{sections.monthly.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 6. On-Demand */}
        {sections.on_demand.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'on_demand',
              'On-Demand',
              sections.on_demand.length,
              {
                icon: <Calendar size={13} color="#8C857B" />,
              }
            )}
            {!collapsedSections.on_demand ? (
              <YStack>{sections.on_demand.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* 7. Submitted Today (hidden automatically on next day) */}
        {sections.waiting.length > 0 ? (
          <YStack mb={18}>
            {renderSectionHeader(
              'waiting',
              'Submitted Today',
              sections.waiting.length,
              { color: '#8C857B' }
            )}
            {!collapsedSections.waiting ? (
              <YStack>{sections.waiting.map(renderMinimalKpiRow)}</YStack>
            ) : null}
          </YStack>
        ) : null}

        {/* Pagination Loading Skeleton (appends in place without scrolling up) */}
        {loadingMore ? (
          <YStack pt={6} pb={12}>
            <KpiSkeletonRows count={3} />
          </YStack>
        ) : hasMore ? (
          <TouchableOpacity
            style={styles.loadMoreBtn}
            onPress={loadMore}
            activeOpacity={0.75}
          >
            <Text color={lightColors.textSecondary} fontSize={12} fontWeight="700">
              Load more KPI tasks ({tasks.length} of {totalCount})
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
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
  toApproveQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E5941A',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  toApprovePulseDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  toApproveCountBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  approverFilterBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  approverFilterDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#F59E0B',
  },
  approverChipRow: {
    gap: 6,
    paddingRight: 4,
  },
  approverChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 170,
  },
  approverChipActive: {
    backgroundColor: '#E5941A',
    borderColor: '#D97706',
  },
  approverChipBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  approverChipBadgeActive: {
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  approvalCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 12,
    overflow: 'hidden',
  },
  approvalAccentBar: {
    width: 4,
  },
  auditGroupPill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: 130,
  },
  auditStepPill: {
    backgroundColor: '#FEF3C7',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  auditLatePill: {
    backgroundColor: '#FFE4E6',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  submitterAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F6F3EC',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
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
  monthFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  checkboxWaiting: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  approvalIconBox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.4,
    borderColor: '#F5D08A',
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  rejectionBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  blockerBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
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
  quickSubmitBtn: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  primaryActionBtn: {
    backgroundColor: lightColors.primary,
    borderColor: lightColors.primary,
  },
  loadMoreBtn: {
    alignSelf: 'center',
    backgroundColor: lightColors.inputBg,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    marginTop: 4,
    marginBottom: 8,
  },
  skeletonHeaderTitle: {
    width: 110,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#EAE5D9',
  },
  skeletonHeaderSub: {
    width: 190,
    height: 13,
    borderRadius: 6,
    backgroundColor: '#EFECE3',
  },
  skeletonHeaderCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EAE5D9',
  },
  skeletonSummaryBox: {
    height: 62,
    borderRadius: 12,
    backgroundColor: '#EFECE3',
    marginBottom: 20,
  },
  skeletonSectionBar: {
    width: 120,
    height: 14,
    borderRadius: 6,
    backgroundColor: '#EAE5D9',
    marginBottom: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 12,
  },
  skeletonCheckbox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    backgroundColor: '#E5E0D5',
  },
  skeletonTitleBar: {
    height: 14,
    borderRadius: 6,
    backgroundColor: '#E5E0D5',
  },
  skeletonSubtitleBar: {
    height: 11,
    borderRadius: 5,
    backgroundColor: '#EFECE3',
  },
  skeletonTagBar: {
    width: 46,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#EAE5D9',
  },
});
