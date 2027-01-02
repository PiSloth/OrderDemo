import React, { useMemo, useRef, useState } from 'react';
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
import { Bell } from '@tamagui/lucide-icons-2/icons/Bell';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { CheckCheck } from '@tamagui/lucide-icons-2/icons/CheckCheck';
import { CheckCircle2 } from '@tamagui/lucide-icons-2/icons/CheckCircle2';
import { ChevronDown } from '@tamagui/lucide-icons-2/icons/ChevronDown';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { MessageSquare } from '@tamagui/lucide-icons-2/icons/MessageSquare';
import { Search } from '@tamagui/lucide-icons-2/icons/Search';
import { SlidersHorizontal } from '@tamagui/lucide-icons-2/icons/SlidersHorizontal';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { useNotifications } from '../hooks/useNotifications';
import { getAlertKey } from '../services/alertReadStorage';
import { notificationService } from '../services/notificationService';
import { getApiErrorMessage } from '../services/api';
import { EmptyState } from '../components/EmptyState';
import { EvidenceImageStrip } from '../components/todo/EvidenceImageStrip';
import { TrainingInvitationModal } from '../components/training/TrainingInvitationModal';
import { lightColors } from '../theme';
import { AlertCategory, TaskNotificationItem } from '../types';

interface NotificationScreenProps {
  onBack: () => void;
  onCountChange: (count: number) => void;
}

type FilterKey = 'all' | 'unread' | AlertCategory;

const FILTER_CHIPS: readonly { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'pending_request', label: 'Pending' },
  { key: 'approved_back', label: 'Approved' },
  { key: 'comment', label: 'Comments' },
  { key: 'closed_by_other', label: 'Closed' },
  { key: 'other', label: 'Other' },
];

const SWIPE_THRESHOLD = 72;
const SWIPE_MAX = 128;

function resolveCategory(item: TaskNotificationItem): AlertCategory {
  if (
    item.action_status === 'accepted' ||
    item.action_status === 'rejected'
  ) {
    return 'approved_back';
  }
  if (item.alert_category) {
    return item.alert_category;
  }
  switch (item.type) {
    case 'action_step':
    case 'negotiation_proposal':
    case 'close_request':
    case 'due_date_change':
      return 'pending_request';
    case 'action_accepted':
    case 'action_rejected':
    case 'negotiation_accepted':
    case 'negotiation_rejected':
    case 'task_approved':
    case 'task_rejected':
      return 'approved_back';
    case 'comment':
    case 'reply':
      return 'comment';
    case 'task_closed':
      return 'closed_by_other';
    default:
      return 'other';
  }
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function getCategoryAccent(category: AlertCategory, item: TaskNotificationItem): string {
  if (category === 'pending_request') return '#BE123C';
  if (category === 'approved_back') {
    return item.type.includes('reject') ? '#E11D48' : '#059669';
  }
  if (category === 'comment') return '#0284C7';
  if (category === 'closed_by_other') return '#059669';
  return '#C67C16';
}

interface SwipeableAlertRowProps {
  item: TaskNotificationItem;
  category: AlertCategory;
  isExpanded: boolean;
  respondingAction?: 'accept' | 'reject' | null;
  onToggleExpand: () => void;
  onMarkRead: () => void;
  onRespondAction?: (action: 'accept' | 'reject') => void;
  onOpenInvitation?: (token: string) => void;
}

const SwipeableAlertRow: React.FC<SwipeableAlertRowProps> = ({
  item,
  category,
  isExpanded,
  respondingAction = null,
  onToggleExpand,
  onMarkRead,
  onRespondAction,
  onOpenInvitation,
}) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const canSwipe = !item.read;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          canSwipe &&
          gesture.dx > 10 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderMove: (_, gesture) => {
          if (!canSwipe) return;
          const clamped = Math.max(0, Math.min(SWIPE_MAX, gesture.dx));
          translateX.setValue(clamped);
        },
        onPanResponderRelease: (_, gesture) => {
          if (canSwipe && gesture.dx >= SWIPE_THRESHOLD) {
            onMarkRead();
          }
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            friction: 8,
            tension: 90,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            friction: 8,
            tension: 90,
          }).start();
        },
      }),
    [canSwipe, onMarkRead, translateX]
  );

  const accent = getCategoryAccent(category, item);
  const timeLabel = formatRelativeTime(item.created_at);

  const revealOpacity = translateX.interpolate({
    inputRange: [0, 20, SWIPE_THRESHOLD],
    outputRange: [0, 0.5, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.swipeContainer}>
      {canSwipe ? (
        <Animated.View
          style={[styles.swipeRevealBg, { opacity: revealOpacity }]}
          pointerEvents="none"
        >
          <Check size={16} color="#059669" />
          <Text color="#059669" fontSize={12} fontWeight="800">
            Mark Read
          </Text>
        </Animated.View>
      ) : null}

      <Animated.View
        style={[
          styles.rowWrap,
          isExpanded && styles.rowExpanded,
          { transform: [{ translateX }] },
        ]}
        {...panResponder.panHandlers}
      >
        <TouchableOpacity
          style={styles.alertRow}
          onPress={onToggleExpand}
          activeOpacity={0.7}
        >
          {/* Left Status Indicator */}
          <View
            style={[
              styles.statusDotWrap,
              !item.read
                ? { backgroundColor: `${accent}18`, borderColor: accent }
                : styles.statusDotRead,
            ]}
          >
            {item.read ? (
              <Check size={12} color="#9A9389" />
            ) : (
              <View style={[styles.unreadInnerDot, { backgroundColor: accent }]} />
            )}
          </View>

          {/* Main Alert Body */}
          <YStack flex={1} gap={3}>
            <XStack items="center" justify="space-between" gap={8}>
              <Text
                color={item.read ? '#8C857B' : lightColors.textPrimary}
                fontSize={14}
                fontWeight={item.read ? '500' : '700'}
                flex={1}
                numberOfLines={isExpanded ? 3 : 1}
              >
                {item.title}
              </Text>
              <Text color="#9A9389" fontSize={11} fontWeight="600">
                {timeLabel}
              </Text>
            </XStack>

            <Text
              color={item.read ? '#9A9389' : lightColors.textSecondary}
              fontSize={13}
              lineHeight={18}
              numberOfLines={isExpanded ? undefined : 2}
            >
              {item.message}
            </Text>

            {category === 'pending_request' && item.request_message ? (
              <View style={styles.requestMessageBox}>
                <Text color={lightColors.textPrimary} fontSize={12} lineHeight={17}>
                  "{item.request_message}"
                </Text>
              </View>
            ) : null}

            {category === 'pending_request' &&
            item.evidence_images &&
            item.evidence_images.length > 0 ? (
              <EvidenceImageStrip images={item.evidence_images} />
            ) : null}

            {item.task_title || item.actor_name ? (
              <XStack items="center" gap={6} pt={1} flexWrap="wrap">
                {item.task_title ? (
                  <Text
                    color="#8C857B"
                    fontSize={11}
                    fontWeight="600"
                    numberOfLines={1}
                  >
                    {item.task_title}
                  </Text>
                ) : null}
                {item.task_title && item.actor_name ? (
                  <Text color="#C7C1B5" fontSize={11}>
                    ·
                  </Text>
                ) : null}
                {item.actor_name ? (
                  <Text color="#8C857B" fontSize={11}>
                    {item.actor_name}
                  </Text>
                ) : null}
              </XStack>
            ) : null}

            {/* Inline Accept / Reject buttons for actionable pending Todo requests */}
            {category === 'pending_request' &&
            item.can_respond &&
            item.task_comment_id &&
            onRespondAction ? (
              <XStack items="center" gap={8} pt={6}>
                <TouchableOpacity
                  style={[
                    styles.respondBtn,
                    styles.respondRejectBtn,
                    respondingAction !== null && styles.respondBtnDisabled,
                  ]}
                  onPress={() => onRespondAction('reject')}
                  disabled={respondingAction !== null}
                  activeOpacity={0.8}
                >
                  {respondingAction === 'reject' ? (
                    <ActivityIndicator size="small" color="#BE123C" />
                  ) : (
                    <>
                      <X size={13} color="#BE123C" />
                      <Text color="#BE123C" fontSize={12} fontWeight="700">
                        Reject
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.respondBtn,
                    styles.respondAcceptBtn,
                    respondingAction !== null && styles.respondBtnDisabled,
                  ]}
                  onPress={() => onRespondAction('accept')}
                  disabled={respondingAction !== null}
                  activeOpacity={0.8}
                >
                  {respondingAction === 'accept' ? (
                    <ActivityIndicator size="small" color={lightColors.textOnPrimary} />
                  ) : (
                    <>
                      <Check size={13} color={lightColors.textOnPrimary} />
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
            ) : null}

            {/* Inline Expanded Actions */}
            {isExpanded ? (
              <YStack gap={6} pt={8}>
                {typeof item.data?.invite_token === 'string' &&
                item.data.invite_token.trim() &&
                onOpenInvitation ? (
                  <TouchableOpacity
                    style={styles.inlineInviteBtn}
                    onPress={() =>
                      onOpenInvitation(String(item.data?.invite_token))
                    }
                    activeOpacity={0.8}
                  >
                    <Text color="#6D28D9" fontSize={12} fontWeight="700">
                      View Training Invitation
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <XStack items="center" justify="space-between" gap={8}>
                  <Text color="#9A9389" fontSize={11}>
                    {new Date(item.created_at).toLocaleString()}
                  </Text>
                  {!item.read ? (
                    <TouchableOpacity
                      style={styles.inlineReadBtn}
                      onPress={onMarkRead}
                      activeOpacity={0.8}
                    >
                      <Check size={13} color="#059669" />
                      <Text color="#059669" fontSize={12} fontWeight="700">
                        Mark Read
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text color="#9A9389" fontSize={11} fontWeight="600">
                      Read
                    </Text>
                  )}
                </XStack>
              </YStack>
            ) : null}
          </YStack>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
};

export const NotificationScreen: React.FC<NotificationScreenProps> = ({
  onCountChange,
}) => {
  const {
    notifications,
    unreadCount,
    loading,
    refreshing,
    error,
    refresh,
    markAsRead,
    markAllAsRead,
  } = useNotifications(onCountChange);

  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [invitationToken, setInvitationToken] = useState<string | null>(null);
  const [respondingState, setRespondingState] = useState<{
    key: string;
    action: 'accept' | 'reject';
  } | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<AlertCategory, boolean>
  >({
    pending_request: false,
    approved_back: false,
    comment: false,
    closed_by_other: false,
    other: false,
  });

  const handleRespondAction = (
    item: TaskNotificationItem,
    action: 'accept' | 'reject'
  ) => {
    if (!item.task_comment_id) return;
    const alertKey = getAlertKey(item);
    const label = action === 'accept' ? 'Accept Request' : 'Reject Request';
    const body =
      action === 'accept'
        ? `Accept this request on "${item.task_title || item.title}"?`
        : `Reject this request on "${item.task_title || item.title}"?`;

    Alert.alert(label, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'accept' ? 'Accept' : 'Reject',
        style: action === 'reject' ? 'destructive' : 'default',
        onPress: async () => {
          setRespondingState({ key: alertKey, action });
          try {
            const res = await notificationService.respondActionStep(
              item.task_comment_id as number,
              action
            );
            setExpandedKey((prev) => (prev === alertKey ? null : prev));
            await markAsRead(item);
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
            setRespondingState(null);
          }
        },
      },
    ]);
  };

  const toggleSection = (key: AlertCategory) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      const cat = resolveCategory(item);
      if (activeFilter === 'unread' && item.read) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'unread' &&
        cat !== activeFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q) ||
        (item.task_title || '').toLowerCase().includes(q) ||
        (item.actor_name || '').toLowerCase().includes(q)
      );
    });
  }, [notifications, searchQuery, activeFilter]);

  const grouped = useMemo(() => {
    const buckets: Record<AlertCategory, TaskNotificationItem[]> = {
      pending_request: [],
      approved_back: [],
      comment: [],
      closed_by_other: [],
      other: [],
    };

    for (const item of filtered) {
      buckets[resolveCategory(item)].push(item);
    }

    // Prioritize unread items first in Comments so unread comments stay at the top
    buckets.comment.sort((a, b) => Number(a.read) - Number(b.read));

    return buckets;
  }, [filtered]);

  const totalCount = notifications.length;
  const readCount = Math.max(0, totalCount - unreadCount);
  const readPercentage =
    totalCount > 0 ? Math.round((readCount / totalCount) * 100) : 100;

  if (loading && notifications.length === 0) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={lightColors.primary} />
      </View>
    );
  }

  if (error && notifications.length === 0) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="⚠️"
          title="Unable to Load Alerts"
          subtitle={error}
          actionLabel="Retry"
          onAction={refresh}
        />
      </View>
    );
  }

  const renderSectionHeader = (
    key: AlertCategory,
    title: string,
    count: number,
    options?: {
      color?: '#BE123C' | '#059669' | '#0284C7' | '#8C857B' | '#C67C16' | typeof lightColors.textPrimary;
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

  const renderSection = (
    key: AlertCategory,
    title: string,
    items: TaskNotificationItem[],
    options?: {
      color?: '#BE123C' | '#059669' | '#0284C7' | '#8C857B' | '#C67C16' | typeof lightColors.textPrimary;
      icon?: React.ReactNode;
    }
  ) => {
    if (items.length === 0) return null;
    return (
      <YStack mb={18}>
        {renderSectionHeader(key, title, items.length, options)}
        {!collapsedSections[key] ? (
          <YStack>
            {items.map((item) => {
              const alertKey = getAlertKey(item);
              const activeResp =
                respondingState && respondingState.key === alertKey
                  ? respondingState.action
                  : null;
              return (
                <SwipeableAlertRow
                  key={alertKey}
                  item={item}
                  category={key}
                  isExpanded={expandedKey === alertKey}
                  respondingAction={activeResp}
                  onToggleExpand={() =>
                    setExpandedKey((prev) => (prev === alertKey ? null : alertKey))
                  }
                  onOpenInvitation={(token) => setInvitationToken(token)}
                  onMarkRead={() => markAsRead(item)}
                  onRespondAction={(action) => handleRespondAction(item, action)}
                />
              );
            })}
          </YStack>
        ) : null}
      </YStack>
    );
  };

  const hasVisibleAlerts = filtered.length > 0;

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
        {/* Compact Sub-Header Row (Page title & icon moved to TopAppBar) */}
        <XStack items="center" justify="space-between" mb={14}>
          <Text color="#8C857B" fontSize={13} flex={1} pr={10} numberOfLines={2}>
            {unreadCount > 0
              ? `${unreadCount} unread · Swipe right to read`
              : 'All caught up · Last 30 days'}
          </Text>

          <XStack items="center" gap={8}>
            {unreadCount > 0 ? (
              <TouchableOpacity
                style={styles.iconActionBtn}
                onPress={markAllAsRead}
                activeOpacity={0.75}
                accessibilityLabel="Mark all alerts as read"
              >
                <CheckCheck size={16} color={lightColors.primary} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                (showFilters || searchQuery || activeFilter !== 'all') &&
                  styles.iconActionBtnActive,
              ]}
              onPress={() => setShowFilters((prev) => !prev)}
              activeOpacity={0.75}
              accessibilityLabel="Toggle alert filters"
            >
              <SlidersHorizontal
                size={16}
                color={
                  showFilters || searchQuery || activeFilter !== 'all'
                    ? lightColors.textOnPrimary
                    : lightColors.textSecondary
                }
              />
            </TouchableOpacity>
          </XStack>
        </XStack>

        {/* Collapsible Minimal Search & Category Filter */}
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
                placeholder="Search alerts..."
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
              {FILTER_CHIPS.map((f) => {
                const active = activeFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[
                      styles.filterChip,
                      active && styles.filterChipActive,
                    ]}
                    onPress={() => setActiveFilter(f.key)}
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
                color={
                  grouped.pending_request.length > 0
                    ? '#BE123C'
                    : lightColors.textPrimary
                }
                fontSize={12}
                fontWeight="700"
              >
                {grouped.pending_request.length} pending
              </Text>
              <Text color="#059669" fontSize={12} fontWeight="700">
                {grouped.approved_back.length} approved
              </Text>
              <Text color="#0284C7" fontSize={12} fontWeight="700">
                {grouped.comment.length} comments
              </Text>
              <Text color="#8C857B" fontSize={12} fontWeight="700">
                {grouped.closed_by_other.length} closed
              </Text>
            </XStack>
            <Text color="#8C857B" fontSize={11} fontWeight="600">
              30-day window
            </Text>
          </XStack>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.min(100, readPercentage)}%` },
              ]}
            />
          </View>
        </YStack>

        {/* Empty State */}
        {!hasVisibleAlerts ? (
          <YStack py={36} items="center" gap={4}>
            <Text
              color={lightColors.textPrimary}
              fontSize={15}
              fontWeight="600"
            >
              All clear
            </Text>
            <Text color="#8C857B" fontSize={13} text="center">
              {activeFilter !== 'all' || searchQuery
                ? 'No alerts match your current filter.'
                : 'No alerts from the last 30 days.'}
            </Text>
          </YStack>
        ) : null}

        {/* 1. Pending Requests */}
        {renderSection('pending_request', 'Pending Requests', grouped.pending_request, {
          color: '#BE123C',
          icon: <Clock size={13} color="#BE123C" />,
        })}

        {/* 2. Recently Approved / Rejected Back */}
        {renderSection(
          'approved_back',
          'Recently Approved / Rejected',
          grouped.approved_back,
          {
            color: '#059669',
            icon: <CheckCircle2 size={13} color="#059669" />,
          }
        )}

        {/* 3. Unread & Recent Comments */}
        {renderSection('comment', 'Comments', grouped.comment, {
          color: '#0284C7',
          icon: <MessageSquare size={13} color="#0284C7" />,
        })}

        {/* 4. Recently Closed by Others */}
        {renderSection(
          'closed_by_other',
          'Recently Closed by Others',
          grouped.closed_by_other,
          {
            color: '#8C857B',
            icon: <Check size={13} color="#8C857B" />,
          }
        )}

        {/* 5. Other Alerts (New Assignments, KPI Updates) */}
        {renderSection('other', 'Task & KPI Updates', grouped.other, {
          color: '#C67C16',
          icon: <Bell size={13} color="#C67C16" />,
        })}
      </ScrollView>

      <TrainingInvitationModal
        visible={Boolean(invitationToken)}
        token={invitationToken}
        onClose={() => setInvitationToken(null)}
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
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtnActive: {
    backgroundColor: lightColors.primary,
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
  swipeContainer: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 10,
  },
  swipeRevealBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#DCFCE7',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    gap: 6,
  },
  rowWrap: {
    backgroundColor: lightColors.background,
    borderRadius: 10,
  },
  rowExpanded: {
    backgroundColor: '#F6F3EC',
    paddingHorizontal: 8,
    marginVertical: 2,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 11,
    gap: 12,
  },
  statusDotWrap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  statusDotRead: {
    backgroundColor: 'transparent',
    borderColor: '#D6D1C6',
  },
  unreadInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  inlineReadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  inlineInviteBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  requestMessageBox: {
    backgroundColor: '#FFFDF9',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 3,
  },
  respondBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  respondRejectBtn: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  respondAcceptBtn: {
    backgroundColor: lightColors.primary,
  },
  respondBtnDisabled: {
    opacity: 0.55,
  },
});
