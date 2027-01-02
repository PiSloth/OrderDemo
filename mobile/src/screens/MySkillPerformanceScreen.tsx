import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Text, XStack, YStack } from 'tamagui';
import { AlertCircle } from '@tamagui/lucide-icons-2/icons/AlertCircle';
import { ArrowUpRight } from '@tamagui/lucide-icons-2/icons/ArrowUpRight';
import { Award } from '@tamagui/lucide-icons-2/icons/Award';
import { BookOpen } from '@tamagui/lucide-icons-2/icons/BookOpen';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { CalendarClock } from '@tamagui/lucide-icons-2/icons/CalendarClock';
import { CheckCircle2 } from '@tamagui/lucide-icons-2/icons/CheckCircle2';
import { ClipboardList } from '@tamagui/lucide-icons-2/icons/ClipboardList';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { ExternalLink } from '@tamagui/lucide-icons-2/icons/ExternalLink';
import { Eye } from '@tamagui/lucide-icons-2/icons/Eye';
import { Hourglass } from '@tamagui/lucide-icons-2/icons/Hourglass';
import { Layers } from '@tamagui/lucide-icons-2/icons/Layers';
import { Lock } from '@tamagui/lucide-icons-2/icons/Lock';
import { MapPin } from '@tamagui/lucide-icons-2/icons/MapPin';
import { PlayCircle } from '@tamagui/lucide-icons-2/icons/PlayCircle';
import { Star } from '@tamagui/lucide-icons-2/icons/Star';
import { Target } from '@tamagui/lucide-icons-2/icons/Target';
import { TrendingUp } from '@tamagui/lucide-icons-2/icons/TrendingUp';
import { User } from '@tamagui/lucide-icons-2/icons/User';
import { Video } from '@tamagui/lucide-icons-2/icons/Video';
import { useMySkillPerformance } from '../hooks/useMySkillPerformance';
import { TrainingInvitationModal } from '../components/training/TrainingInvitationModal';
import { resolveWebUrl } from '../services/api';
import { lightColors } from '../theme';
import {
  ActionQueueItem,
  SelectedTestTarget,
  SkillLevelDistributionItem,
  SkillLevelTone,
} from '../types';

const OVERALL_TONE_STYLES: Record<
  SkillLevelTone,
  { bg: string; border: string; text: string }
> = {
  amber: { bg: '#FFFBEB', border: '#FCD34D', text: '#92400E' },
  emerald: { bg: '#ECFDF5', border: '#6EE7B7', text: '#065F46' },
  sky: { bg: '#F0F9FF', border: '#7DD3FC', text: '#075985' },
  violet: { bg: '#F5F3FF', border: '#C4B5FD', text: '#5B21B6' },
  rose: { bg: '#FFF1F2', border: '#FDA4AF', text: '#9F1239' },
  slate: { bg: '#F5F5F4', border: '#D6D3D1', text: '#44403C' },
};

const TASK_STATUS_STYLES: Record<
  string,
  { bg: string; border: string; text: string }
> = {
  PENDING: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
  IN_PROGRESS: { bg: '#F0F9FF', border: '#BAE6FD', text: '#0369A1' },
  OVERDUE: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' },
  FAILED: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' },
  PENDING_GRADING: { bg: '#EEF2FF', border: '#C7D2FE', text: '#4338CA' },
};

function formatDateShort(value?: string | null): string | null {
  if (!value) return null;
  const str = String(value).substring(0, 10);
  const parts = str.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return str;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTime12h(timeStr?: string | null): string | null {
  if (!timeStr) return null;
  const match = String(timeStr).match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(timeStr);
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${suffix}`;
}

async function openExternalLink(pathOrUrl?: string | null, label = 'link') {
  const url = resolveWebUrl(pathOrUrl);
  if (!url) {
    Alert.alert('Unavailable', `No valid ${label} URL is available.`);
    return;
  }

  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('Cannot Open Link', `Unable to open this ${label}.`);
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Error', `Failed to open ${label}. Please try again.`);
  }
}

interface SkillLevelPieChartProps {
  distribution: SkillLevelDistributionItem[];
  totalSkills: number;
  completionRate: number;
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
}

const SkillLevelPieChart: React.FC<SkillLevelPieChartProps> = ({
  distribution,
  totalSkills,
  completionRate,
  selectedKey,
  onSelectKey,
}) => {
  const size = 188;
  const center = size / 2;
  const radius = 68;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    const nonZero = distribution.filter((d) => Number(d.count) > 0);
    const total = nonZero.reduce((sum, d) => sum + Number(d.count), 0);
    if (total === 0) return [];

    let offset = 0;
    return nonZero.map((item) => {
      const ratio = Number(item.count) / total;
      const length = ratio * circumference;
      const gap = nonZero.length > 1 ? 2.5 : 0;
      const seg = {
        ...item,
        ratio,
        percent: Math.round(ratio * 100),
        dasharray: `${Math.max(0, length - gap)} ${circumference}`,
        dashoffset: -offset,
      };
      offset += length;
      return seg;
    });
  }, [distribution, circumference]);

  const activeItem = selectedKey
    ? distribution.find((d) => d.key === selectedKey) || null
    : null;
  const activePercent =
    activeItem && totalSkills > 0
      ? Math.round((Number(activeItem.count) / totalSkills) * 100)
      : 0;

  return (
    <YStack gap={16} items="center">
      {/* SVG Donut Chart */}
      <View style={{ width: size, height: size, position: 'relative' }}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <G rotation={-90} origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke="#EFE9DA"
              strokeWidth={strokeWidth}
            />
            {segments.map((seg) => {
              const isHighlighted = selectedKey === seg.key;
              const isDimmed = Boolean(selectedKey && !isHighlighted);
              return (
                <Circle
                  key={seg.key}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={seg.dasharray}
                  strokeDashoffset={seg.dashoffset}
                  strokeLinecap="butt"
                  opacity={isDimmed ? 0.35 : 1}
                  onPress={() =>
                    onSelectKey(selectedKey === seg.key ? null : seg.key)
                  }
                />
              );
            })}
          </G>
        </Svg>

        {/* Center Readout */}
        <View style={styles.donutCenter} pointerEvents="none">
          {activeItem ? (
            <>
              <Text
                fontSize={28}
                fontWeight="800"
                color={activeItem.color as `#${string}`}
                lineHeight={30}
              >
                {activeItem.count}
              </Text>
              <Text
                fontSize={10}
                fontWeight="800"
                color="#78716C"
                textTransform="uppercase"
                letterSpacing={0.6}
                mt={2}
              >
                {activePercent}%
              </Text>
              <Text
                fontSize={10}
                fontWeight="600"
                color="#57534E"
                text="center"
                numberOfLines={2}
                mt={2}
              >
                {activeItem.label}
              </Text>
            </>
          ) : (
            <>
              <Text
                fontSize={28}
                fontWeight="800"
                color="#0F172A"
                lineHeight={30}
              >
                {totalSkills > 0 ? `${completionRate}%` : '0'}
              </Text>
              <Text
                fontSize={10}
                fontWeight="800"
                color="#78716C"
                textTransform="uppercase"
                letterSpacing={0.6}
                mt={2}
              >
                {totalSkills > 0 ? 'Certified' : 'No Skills'}
              </Text>
              <Text fontSize={10} color="#A8A29E" mt={2}>
                {totalSkills} total skill{totalSkills === 1 ? '' : 's'}
              </Text>
            </>
          )}
        </View>
      </View>

      {/* Interactive Legend */}
      <YStack width="100%" gap={8}>
        {distribution.map((item) => {
          const count = Number(item.count) || 0;
          const pct = totalSkills > 0 ? Math.round((count / totalSkills) * 100) : 0;
          const isSelected = selectedKey === item.key;

          return (
            <TouchableOpacity
              key={item.key}
              activeOpacity={0.75}
              onPress={() => onSelectKey(isSelected ? null : item.key)}
              style={[
                styles.legendRow,
                isSelected && styles.legendRowSelected,
              ]}
            >
              <XStack items="center" gap={10} flex={1} pr={8}>
                <View
                  style={[styles.legendDot, { backgroundColor: item.color }]}
                />
                <Text
                  fontSize={12}
                  fontWeight="700"
                  color="#1E293B"
                  numberOfLines={1}
                  flex={1}
                >
                  {item.label}
                </Text>
              </XStack>
              <XStack items="center" gap={8}>
                <Text fontSize={12} fontWeight="800" color="#0F172A">
                  {count}
                </Text>
                <Text
                  fontSize={11}
                  fontWeight="600"
                  color="#78716C"
                  width={34}
                  text="right"
                >
                  {pct}%
                </Text>
              </XStack>
            </TouchableOpacity>
          );
        })}

        {selectedKey ? (
          <TouchableOpacity
            onPress={() => onSelectKey(null)}
            activeOpacity={0.7}
            style={styles.clearFilterBtn}
          >
            <Text fontSize={11.5} fontWeight="700" color="#6D28D9">
              Clear level filter
            </Text>
          </TouchableOpacity>
        ) : null}
      </YStack>
    </YStack>
  );
};

interface MySkillPerformanceScreenProps {
  refreshKey?: number;
  onOpenTest?: (target: SelectedTestTarget) => void;
}

export const MySkillPerformanceScreen: React.FC<MySkillPerformanceScreenProps> = ({
  refreshKey = 0,
  onOpenTest,
}) => {
  const { data, loading, refreshing, error, refresh } = useMySkillPerformance();

  useEffect(() => {
    if (refreshKey > 0) {
      refresh();
    }
  }, [refreshKey, refresh]);
  const [selectedLevelKey, setSelectedLevelKey] = useState<string | null>(null);
  const [competencyTab, setCompetencyTab] = useState<
    'all' | 'certified' | 'attention'
  >('all');
  const [queueFilter, setQueueFilter] = useState<
    'all' | 'sessions' | 'assessments'
  >('all');
  const [invitationToken, setInvitationToken] = useState<string | null>(null);

  const summary = data?.skill_dashboard?.summary || {
    total_skills: 0,
    certified_skills: 0,
    mastery_skills: 0,
    pending_tasks: 0,
    completion_rate: 0,
    overall_level: 'No Skills Assigned',
    overall_description: 'You currently have no assigned training competencies.',
    overall_tone: 'slate' as SkillLevelTone,
  };
  const levelDistribution = data?.skill_dashboard?.level_distribution || [];
  const categoryBreakdown = data?.skill_dashboard?.category_breakdown || [];
  const competencies = data?.skill_dashboard?.competencies || [];
  const actionQueue: ActionQueueItem[] = data?.action_queue || [];
  const employeeProfile = data?.employee_profile || null;

  const queueSessionCount = useMemo(
    () => actionQueue.filter((item) => item.has_upcoming_session).length,
    [actionQueue]
  );
  const queueAssessmentCount = useMemo(
    () => actionQueue.filter((item) => item.has_test_task).length,
    [actionQueue]
  );
  const filteredQueue = useMemo(() => {
    if (queueFilter === 'sessions') {
      return actionQueue.filter((item) => item.has_upcoming_session);
    }
    if (queueFilter === 'assessments') {
      return actionQueue.filter((item) => item.has_test_task);
    }
    return actionQueue;
  }, [actionQueue, queueFilter]);

  const filteredCompetencies = useMemo(() => {
    return competencies.filter((comp) => {
      if (selectedLevelKey && comp.level_key !== selectedLevelKey) return false;
      if (competencyTab === 'certified') return comp.is_certified;
      if (competencyTab === 'attention') return !comp.is_certified;
      return true;
    });
  }, [competencies, selectedLevelKey, competencyTab]);

  const handlePieSelect = (key: string | null) => {
    setSelectedLevelKey(key);
    if (key) setCompetencyTab('all');
  };

  if (loading && !data) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={lightColors.accent} />
        <Text fontSize={13} color={lightColors.textMuted} mt={10}>
          Loading your skills &amp; performance...
        </Text>
      </View>
    );
  }

  if (error && !data) {
    return (
      <View style={styles.centered}>
        <View style={styles.errorCard}>
          <AlertCircle size={28} color="#BE123C" />
          <Text fontSize={15} fontWeight="800" color="#0F172A" mt={10}>
            Could not load dashboard
          </Text>
          <Text
            fontSize={12.5}
            color="#57534E"
            text="center"
            mt={4}
            lineHeight={18}
          >
            {error}
          </Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={refresh}
            activeOpacity={0.8}
          >
            <Text fontSize={13} fontWeight="700" color="#FFFFFF">
              Retry
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const toneStyle =
    OVERALL_TONE_STYLES[summary.overall_tone] || OVERALL_TONE_STYLES.slate;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          colors={[lightColors.accent]}
          tintColor={lightColors.accent}
        />
      }
    >
      {error ? (
        <View style={styles.inlineErrorBanner}>
          <AlertCircle size={15} color="#BE123C" />
          <Text fontSize={12} color="#9F1239" flex={1}>
            {error}
          </Text>
        </View>
      ) : null}

      {/* Section 1: Top Profile & Overall Skill Tier Card */}
      <View style={styles.card}>
        <Text style={styles.eyebrow}>SELF SKILL &amp; COMPETENCIES</Text>

        <Text fontSize={20} fontWeight="800" color="#0F172A" mt={4}>
          {employeeProfile?.name || 'My Competency Profile'}
        </Text>

        <View
          style={[
            styles.tierBadge,
            { backgroundColor: toneStyle.bg, borderColor: toneStyle.border },
          ]}
        >
          <Award size={13} color={toneStyle.text as `#${string}`} />
          <Text
            fontSize={11.5}
            fontWeight="800"
            color={toneStyle.text as `#${string}`}
          >
            {summary.overall_level}
          </Text>
        </View>

        {employeeProfile ? (
          <Text fontSize={12} fontWeight="600" color="#78716C" mt={6}>
            {employeeProfile.department} · {employeeProfile.office_position}
          </Text>
        ) : null}

        <Text fontSize={12} color="#475569" lineHeight={18} mt={4}>
          {summary.overall_description}
        </Text>

        {/* 2x2 KPI Grid */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiTile}>
            <XStack items="center" gap={4}>
              <CheckCircle2 size={13} color="#059669" />
              <Text style={styles.kpiLabel}>CERTIFIED</Text>
            </XStack>
            <XStack items="baseline" gap={2} mt={4}>
              <Text fontSize={20} fontWeight="800" color="#0F172A">
                {summary.certified_skills}
              </Text>
              <Text fontSize={12} fontWeight="600" color="#A8A29E">
                /{summary.total_skills}
              </Text>
            </XStack>
          </View>

          <View style={styles.kpiTile}>
            <XStack items="center" gap={4}>
              <Star size={13} color="#F59E0B" />
              <Text style={styles.kpiLabel}>MASTERY</Text>
            </XStack>
            <Text fontSize={20} fontWeight="800" color="#D97706" mt={4}>
              {summary.mastery_skills}
            </Text>
          </View>

          <View style={styles.kpiTile}>
            <XStack items="center" gap={4}>
              <TrendingUp size={13} color="#0284C7" />
              <Text style={styles.kpiLabel}>COMPLETION</Text>
            </XStack>
            <Text fontSize={20} fontWeight="800" color="#0369A1" mt={4}>
              {summary.completion_rate}%
            </Text>
          </View>

          <View style={styles.kpiTile}>
            <XStack items="center" gap={4}>
              <ClipboardList size={13} color="#7C3AED" />
              <Text style={styles.kpiLabel}>NEED TO TAKE</Text>
            </XStack>
            <Text fontSize={20} fontWeight="800" color="#6D28D9" mt={4}>
              {summary.pending_tasks}
            </Text>
          </View>
        </View>
      </View>

      {/* Section 2: Self Skill Level Distribution (Interactive SVG Donut) */}
      <View style={styles.card}>
        <XStack items="center" gap={7}>
          <Target size={16} color="#7C3AED" />
          <Text fontSize={15} fontWeight="800" color="#0F172A">
            Self Skill Level Distribution
          </Text>
        </XStack>
        <Text fontSize={11.5} color="#78716C" mt={2} mb={14}>
          Tap any slice or legend row to filter your competency records below.
        </Text>

        <SkillLevelPieChart
          distribution={levelDistribution}
          totalSkills={summary.total_skills}
          completionRate={summary.completion_rate}
          selectedKey={selectedLevelKey}
          onSelectKey={handlePieSelect}
        />
      </View>

      {/* Section 3: Competencies by Category */}
      <View style={styles.card}>
        <XStack items="center" gap={7}>
          <Layers size={16} color="#0284C7" />
          <Text fontSize={15} fontWeight="800" color="#0F172A">
            Competencies by Category
          </Text>
        </XStack>
        <Text fontSize={11.5} color="#78716C" mt={2} mb={14}>
          Certified progress across each assigned skill domain.
        </Text>

        {categoryBreakdown.length === 0 ? (
          <View style={styles.emptyDashedBox}>
            <Text fontSize={12} color="#78716C" text="center">
              No competency categories assigned yet.
            </Text>
          </View>
        ) : (
          <YStack gap={12}>
            {categoryBreakdown.map((cat) => {
              const barColor =
                cat.rate === 100
                  ? '#10B981'
                  : cat.rate >= 50
                  ? '#0EA5E9'
                  : '#7C3AED';
              return (
                <YStack key={cat.category} gap={5}>
                  <XStack items="center" justify="space-between" gap={8}>
                    <Text
                      fontSize={12.5}
                      fontWeight="700"
                      color="#1E293B"
                      numberOfLines={1}
                      flex={1}
                    >
                      {cat.category}
                    </Text>
                    <Text fontSize={12} color="#78716C" fontWeight="600">
                      <Text fontWeight="800" color="#0F172A">
                        {cat.certified}
                      </Text>
                      /{cat.total} ({cat.rate}%)
                    </Text>
                  </XStack>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.max(0, Math.min(100, cat.rate))}%`,
                          backgroundColor: barColor,
                        },
                      ]}
                    />
                  </View>
                </YStack>
              );
            })}
          </YStack>
        )}
      </View>

      {/* Section 4 (Bundled): Upcoming Sessions & Need to Take */}
      <View style={styles.card}>
        <View style={styles.sectionHeader}>
          <XStack items="center" gap={7}>
            <CalendarClock size={16} color="#7C3AED" />
            <Text fontSize={15} fontWeight="800" color="#0F172A" shrink={1}>
              Upcoming Sessions &amp; Need to Take
            </Text>
            <View style={[styles.countBadge, { backgroundColor: '#EDE9FE' }]}>
              <Text fontSize={11} fontWeight="800" color="#6D28D9">
                {actionQueue.length}
              </Text>
            </View>
          </XStack>
          <Text fontSize={11.5} color="#78716C" mt={3}>
            Your approved training sessions and pending assessments together in one place.
          </Text>

          {actionQueue.length > 0 ? (
            <XStack flexWrap="wrap" gap={6} mt={10}>
              {(
                [
                  { id: 'all', label: `All (${actionQueue.length})` },
                  { id: 'sessions', label: `Sessions (${queueSessionCount})` },
                  {
                    id: 'assessments',
                    label: `Assessments (${queueAssessmentCount})`,
                  },
                ] as const
              ).map((tab) => {
                const active = queueFilter === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    activeOpacity={0.75}
                    onPress={() => setQueueFilter(tab.id)}
                    style={[
                      styles.filterPill,
                      active && styles.filterPillActive,
                    ]}
                  >
                    <Text
                      fontSize={11.5}
                      fontWeight="700"
                      color={active ? '#FFFFFF' : '#475569'}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </XStack>
          ) : null}
        </View>

        {filteredQueue.length === 0 ? (
          <View style={styles.allCaughtUpBox}>
            <CheckCircle2 size={20} color="#059669" />
            <YStack flex={1}>
              <Text fontSize={12.5} fontWeight="800" color="#065F46">
                All caught up!
              </Text>
              <Text fontSize={11.5} color="#047857" mt={2}>
                {queueFilter === 'all'
                  ? 'You have no upcoming approved sessions or pending assessments right now.'
                  : 'No items match the selected filter.'}
              </Text>
            </YStack>
          </View>
        ) : (
          <YStack gap={12}>
            {filteredQueue.map((item) => {
              const session = item.session || null;
              const task = item.task || null;
              const isUpcomingApproved = Boolean(
                item.has_upcoming_session && session
              );
              const isOngoing =
                isUpcomingApproved && session?.schedule_state === 'ongoing';
              const isOnline = session?.channel === 'online';
              const isGround = session?.channel === 'ground';
              const startLabel = formatDateShort(session?.start_date);
              const endLabel = formatDateShort(session?.end_date);
              const dateRange = startLabel
                ? endLabel && session?.end_date !== session?.start_date
                  ? `${startLabel} – ${endLabel}`
                  : startLabel
                : 'To Be Announced';
              const days = Number(session?.duration_days) || 1;
              const slots = Array.isArray(session?.schedule_slots)
                ? session.schedule_slots
                : [];
              const displayTitle =
                session?.title ||
                task?.training_title ||
                session?.training?.title ||
                'Training';
              const trainingSubtitle =
                task?.training_title || session?.training?.title || '';
              const showTrainingSubtitle = Boolean(
                session?.title &&
                  trainingSubtitle &&
                  session.title !== trainingSubtitle
              );
              const codeBadge =
                task?.training_code || session?.training?.code || null;
              const categoryBadge =
                task?.category_name || session?.training?.category_name || null;
              const statusStyle = task
                ? TASK_STATUS_STYLES[task.display_status_key] ||
                  TASK_STATUS_STYLES.PENDING
                : null;

              return (
                <View
                  key={item.key}
                  style={[
                    styles.sessionCard,
                    isOngoing && styles.sessionCardOngoing,
                  ]}
                >
                  {/* Badges Row */}
                  <XStack items="center" flexWrap="wrap" gap={6}>
                    {isUpcomingApproved ? (
                      isOngoing ? (
                        <View style={styles.ongoingBadge}>
                          <View style={styles.liveDot} />
                          <Text fontSize={10} fontWeight="800" color="#065F46">
                            ONGOING
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.upcomingBadge}>
                          <Text fontSize={10} fontWeight="800" color="#0369A1">
                            UPCOMING
                          </Text>
                        </View>
                      )
                    ) : null}

                    {isUpcomingApproved || session?.is_approved ? (
                      <View style={styles.approvedBadge}>
                        <Text fontSize={10} fontWeight="800" color="#6D28D9">
                          APPROVED
                        </Text>
                      </View>
                    ) : null}

                    {codeBadge ? (
                      <View style={styles.codeBadge}>
                        <Text fontSize={10} fontWeight="800" color="#0369A1">
                          {codeBadge}
                        </Text>
                      </View>
                    ) : null}

                    {categoryBadge ? (
                      <View style={styles.categoryPill}>
                        <Text fontSize={10} fontWeight="600" color="#57534E">
                          {categoryBadge}
                        </Text>
                      </View>
                    ) : null}

                    {session?.session_code ? (
                      <View style={styles.sessionCodePill}>
                        <Text fontSize={10} fontWeight="600" color="#57534E">
                          {session.session_code}
                        </Text>
                      </View>
                    ) : null}

                    {isOnline ? (
                      <View style={styles.onlinePill}>
                        <Video size={11} color="#4338CA" />
                        <Text fontSize={10} fontWeight="700" color="#4338CA">
                          Online
                        </Text>
                      </View>
                    ) : null}

                    {isGround ? (
                      <View style={styles.groundPill}>
                        <MapPin size={11} color="#92400E" />
                        <Text fontSize={10} fontWeight="700" color="#92400E">
                          On-Ground
                        </Text>
                      </View>
                    ) : null}

                    {task?.is_test_only ? (
                      <View style={styles.testOnlyPill}>
                        <Text fontSize={9.5} fontWeight="800" color="#6D28D9">
                          TEST ONLY
                        </Text>
                      </View>
                    ) : null}

                    {task && statusStyle ? (
                      <View
                        style={[
                          styles.statusPill,
                          {
                            backgroundColor: statusStyle.bg,
                            borderColor: statusStyle.border,
                          },
                        ]}
                      >
                        <Text
                          fontSize={9.5}
                          fontWeight="800"
                          color={statusStyle.text as `#${string}`}
                        >
                          {task.display_status_label}
                        </Text>
                      </View>
                    ) : null}
                  </XStack>

                  {/* Title */}
                  <YStack mt={8} gap={2}>
                    <Text fontSize={14} fontWeight="800" color="#0F172A">
                      {displayTitle}
                    </Text>
                    {showTrainingSubtitle ? (
                      <Text fontSize={12} color="#78716C">
                        {trainingSubtitle}
                      </Text>
                    ) : null}
                  </YStack>

                  {/* Session Logistics */}
                  {session ? (
                    <YStack mt={8} gap={5}>
                      <XStack items="center" gap={6}>
                        <Calendar size={13} color="#78716C" />
                        <Text fontSize={12} color="#57534E">
                          <Text fontWeight="700" color="#1E293B">
                            {dateRange}
                          </Text>
                          {startLabel ? ` (${days} day${days > 1 ? 's' : ''})` : ''}
                        </Text>
                      </XStack>

                      {session.trainer_name ? (
                        <XStack items="center" gap={6}>
                          <User size={13} color="#78716C" />
                          <Text fontSize={12} color="#57534E">
                            Trainer:{' '}
                            <Text fontWeight="700" color="#1E293B">
                              {session.trainer_name}
                            </Text>
                          </Text>
                        </XStack>
                      ) : null}

                      {isGround && (session.place_label || session.venue) ? (
                        <XStack items="center" gap={6}>
                          <MapPin size={13} color="#78716C" />
                          <Text
                            fontSize={12}
                            color="#1E293B"
                            fontWeight="700"
                            flex={1}
                          >
                            {[session.place_label, session.venue]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </XStack>
                      ) : null}

                      {session.my_attendance_status ? (
                        <XStack mt={2}>
                          <View style={styles.attendancePill}>
                            <Text fontSize={10} fontWeight="800" color="#334155">
                              {String(session.my_attendance_status).replace(
                                /_/g,
                                ' '
                              )}
                            </Text>
                          </View>
                        </XStack>
                      ) : null}
                    </YStack>
                  ) : null}

                  {/* Schedule Slots */}
                  {slots.length > 0 ? (
                    <XStack flexWrap="wrap" gap={6} mt={10}>
                      {slots.map((slot, idx) => {
                        const sDate = formatDateShort(slot.date);
                        const sTime = formatTime12h(slot.time);
                        return (
                          <View key={slot.id || idx} style={styles.slotChip}>
                            <Clock size={11} color="#0284C7" />
                            <Text fontSize={11} fontWeight="700" color="#1E293B">
                              {sDate || 'TBD'}
                            </Text>
                            {sTime ? (
                              <Text fontSize={11} color="#78716C">
                                · {sTime}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </XStack>
                  ) : null}

                  {/* Assessment Meta */}
                  {task ? (
                    <XStack flexWrap="wrap" items="center" gap={12} mt={8}>
                      <XStack items="center" gap={4}>
                        <Clock size={12} color="#A8A29E" />
                        <Text fontSize={11.5} color="#78716C">
                          Due:{' '}
                          <Text fontWeight="700" color="#334155">
                            {formatDateShort(task.due_date) || 'N/A'}
                          </Text>
                        </Text>
                      </XStack>
                      <Text fontSize={11.5} color="#78716C">
                        Pass:{' '}
                        <Text fontWeight="700" color="#334155">
                          {task.passing_score ?? 80}%
                        </Text>
                      </Text>
                    </XStack>
                  ) : null}

                  {/* Unified Action Buttons */}
                  <XStack flexWrap="wrap" gap={8} mt={12}>
                    {isOnline && session?.meeting_link && isUpcomingApproved ? (
                      <TouchableOpacity
                        style={styles.joinMeetingBtn}
                        activeOpacity={0.8}
                        onPress={() =>
                          openExternalLink(session.meeting_link, 'meeting')
                        }
                      >
                        <Video size={13} color="#FFFFFF" />
                        <Text fontSize={12} fontWeight="700" color="#FFFFFF">
                          Join Meeting
                        </Text>
                        <ExternalLink size={12} color="#FFFFFF" />
                      </TouchableOpacity>
                    ) : null}

                    {session?.invite_token ? (
                      <TouchableOpacity
                        style={styles.secondaryActionBtn}
                        activeOpacity={0.75}
                        onPress={() =>
                          setInvitationToken(session.invite_token || null)
                        }
                      >
                        <Text fontSize={12} fontWeight="700" color="#334155">
                          Invitation
                        </Text>
                        <ArrowUpRight size={13} color="#6D28D9" />
                      </TouchableOpacity>
                    ) : null}

                    {task ? (
                      !task.has_test ? (
                        <Text fontSize={11.5} color="#A8A29E" fontWeight="600">
                          No test attached
                        </Text>
                      ) : task.is_pending_grading ? (
                        <View style={styles.awaitingGradingBadge}>
                          <Hourglass size={13} color="#4338CA" />
                          <Text fontSize={11.5} fontWeight="700" color="#4338CA">
                            Awaiting Grading
                          </Text>
                        </View>
                      ) : task.is_failed_final ? (
                        <View style={styles.remedialBadge}>
                          <AlertCircle size={13} color="#BE123C" />
                          <Text fontSize={11.5} fontWeight="700" color="#BE123C">
                            Remedial Scheduled
                          </Text>
                        </View>
                      ) : task.is_test_unlocked ? (
                        <TouchableOpacity
                          style={styles.takeTestBtn}
                          activeOpacity={0.8}
                          onPress={() => {
                            if (onOpenTest && task.test_id) {
                              onOpenTest({
                                assignmentId: task.id,
                                testId: task.test_id,
                                initialTab: 'test',
                              });
                              return;
                            }
                            openExternalLink(
                              task.take_test_path ||
                                `/training/assignments/${task.id}/tests/${task.test_id}/take`,
                              'assessment'
                            );
                          }}
                        >
                          <PlayCircle size={14} color="#FFFFFF" />
                          <Text fontSize={12} fontWeight="700" color="#FFFFFF">
                            {task.has_previous_attempt
                              ? 'Retake Test'
                              : 'Take Test'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.lockedBadge}>
                          <Lock size={12} color="#78716C" />
                          <Text fontSize={11.5} fontWeight="600" color="#78716C">
                            {task.is_absent
                              ? 'Locked (Absent)'
                              : 'Awaiting Approval'}
                          </Text>
                        </View>
                      )
                    ) : null}
                  </XStack>
                </View>
              );
            })}
          </YStack>
        )}
      </View>

      {/* Section 6: My Skill & Competency Records */}
      <View style={styles.card}>
        <View style={styles.sectionHeader}>
          <XStack items="center" gap={7}>
            <BookOpen size={16} color="#059669" />
            <Text fontSize={15} fontWeight="800" color="#0F172A">
              My Skill &amp; Competency Records
            </Text>
          </XStack>
          <Text fontSize={11.5} color="#78716C" mt={3}>
            Summary of all assigned competencies and your current certification level.
          </Text>

          <XStack flexWrap="wrap" gap={6} mt={10}>
            {(
              [
                { id: 'all', label: `All (${competencies.length})` },
                {
                  id: 'certified',
                  label: `Certified (${competencies.filter((c) => c.is_certified).length})`,
                },
                {
                  id: 'attention',
                  label: `Needs Attention (${
                    competencies.filter((c) => !c.is_certified).length
                  })`,
                },
              ] as const
            ).map((tab) => {
              const active = competencyTab === tab.id && !selectedLevelKey;
              return (
                <TouchableOpacity
                  key={tab.id}
                  activeOpacity={0.75}
                  onPress={() => {
                    setSelectedLevelKey(null);
                    setCompetencyTab(tab.id);
                  }}
                  style={[
                    styles.filterPill,
                    active && styles.filterPillActive,
                  ]}
                >
                  <Text
                    fontSize={11.5}
                    fontWeight="700"
                    color={active ? '#FFFFFF' : '#475569'}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </XStack>

          {selectedLevelKey ? (
            <TouchableOpacity
              onPress={() => setSelectedLevelKey(null)}
              activeOpacity={0.7}
              style={styles.activeChartFilterChip}
            >
              <Text fontSize={11} fontWeight="700" color="#6D28D9">
                Filtered by:{' '}
                {levelDistribution.find((d) => d.key === selectedLevelKey)
                  ?.label || selectedLevelKey}{' '}
                ✕
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {filteredCompetencies.length === 0 ? (
          <View style={styles.emptyDashedBox}>
            <Text fontSize={12} color="#78716C" text="center">
              No competency records match the current filter.
            </Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filteredCompetencies.map((comp, idx) => {
              const isExpired = Boolean(comp.self_result_expired);
              const canReviewResult =
                comp.is_certified && !isExpired && Boolean(comp.assignment_id);

              return (
                <View
                  key={comp.training_id}
                  style={[
                    styles.listRow,
                    idx < filteredCompetencies.length - 1 &&
                      styles.listRowBorder,
                  ]}
                >
                  <XStack items="center" flexWrap="wrap" gap={6}>
                    <View style={styles.codeBadge}>
                      <Text fontSize={10} fontWeight="800" color="#0369A1">
                        {comp.code}
                      </Text>
                    </View>
                    <View style={styles.categoryPill}>
                      <Text fontSize={10} fontWeight="600" color="#57534E">
                        {comp.category}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.levelPill,
                        { backgroundColor: comp.level_color },
                      ]}
                    >
                      <Text fontSize={10} fontWeight="800" color="#FFFFFF">
                        {comp.level_label}
                      </Text>
                    </View>
                  </XStack>

                  <Text
                    fontSize={13.5}
                    fontWeight="700"
                    color="#0F172A"
                    mt={6}
                  >
                    {comp.title}
                  </Text>

                  <XStack flexWrap="wrap" gap={10} mt={4}>
                    {comp.completed_at ? (
                      <Text fontSize={11} color="#78716C">
                        Completed:{' '}
                        <Text fontWeight="700" color="#334155">
                          {formatDateShort(comp.completed_at)}
                        </Text>
                      </Text>
                    ) : (
                      <Text fontSize={11} color="#78716C">
                        Due:{' '}
                        <Text fontWeight="700" color="#334155">
                          {formatDateShort(comp.due_date) || 'N/A'}
                        </Text>
                      </Text>
                    )}

                    {comp.is_certified &&
                    !isExpired &&
                    comp.self_result_expires_at ? (
                      <Text fontSize={11} color="#B45309" fontWeight="600">
                        Viewable until{' '}
                        {formatDateShort(comp.self_result_expires_at)}
                      </Text>
                    ) : null}
                  </XStack>

                  <XStack flexWrap="wrap" items="center" gap={8} mt={10}>
                    {comp.is_certified && isExpired ? (
                      <View style={styles.expiredBadge}>
                        <Text fontSize={11} fontWeight="600" color="#78716C">
                          Result view expired (2-day limit)
                        </Text>
                      </View>
                    ) : canReviewResult ? (
                      <>
                        {comp.score !== null && comp.score !== undefined ? (
                          <View style={styles.scoreBadge}>
                            <Text
                              fontSize={12}
                              fontWeight="800"
                              color="#047857"
                            >
                              {comp.score}%
                            </Text>
                          </View>
                        ) : null}
                        <TouchableOpacity
                          style={styles.secondaryActionBtn}
                          activeOpacity={0.75}
                          onPress={() =>
                            openExternalLink(
                              `/training/assignments/${comp.assignment_id}/scorecard`,
                              'scorecard'
                            )
                          }
                        >
                          <Award size={13} color="#F59E0B" />
                          <Text fontSize={11.5} fontWeight="700" color="#334155">
                            Scorecard
                          </Text>
                        </TouchableOpacity>
                        {comp.test_id ? (
                          <TouchableOpacity
                            style={styles.secondaryActionBtn}
                            activeOpacity={0.75}
                            onPress={() => {
                              if (onOpenTest && comp.test_id) {
                                onOpenTest({
                                  assignmentId: comp.assignment_id,
                                  testId: comp.test_id,
                                  initialTab: 'history',
                                });
                                return;
                              }
                              openExternalLink(
                                `/training/assignments/${comp.assignment_id}/tests/${comp.test_id}/take`,
                                'review'
                              );
                            }}
                          >
                            <Eye size={13} color="#6D28D9" />
                            <Text
                              fontSize={11.5}
                              fontWeight="700"
                              color="#334155"
                            >
                              Review
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </>
                    ) : (
                      <Text fontSize={11.5} color="#A8A29E" fontWeight="600">
                        {comp.assignment_status === 'FAILED'
                          ? 'Retraining needed'
                          : 'Not yet certified'}
                      </Text>
                    )}
                  </XStack>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <TrainingInvitationModal
        visible={Boolean(invitationToken)}
        token={invitationToken}
        onClose={() => setInvitationToken(null)}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 14,
  },
  centered: {
    flex: 1,
    backgroundColor: lightColors.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  errorCard: {
    width: '100%',
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
  },
  retryBtn: {
    marginTop: 14,
    backgroundColor: '#6D28D9',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  inlineErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  card: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: '#7C3AED',
  },
  tierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 8,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  kpiTile: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderColor: '#EAE3D2',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: '#78716C',
  },
  donutCenter: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderColor: '#EAE3D2',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  legendRowSelected: {
    borderColor: '#8B5CF6',
    backgroundColor: '#F5F3FF',
  },
  legendDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  clearFilterBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  progressTrack: {
    height: 9,
    borderRadius: 999,
    backgroundColor: '#EFE9DA',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  sectionHeader: {
    borderBottomWidth: 1,
    borderBottomColor: '#EAE3D2',
    paddingBottom: 12,
    marginBottom: 12,
  },
  countBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  emptyDashedBox: {
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#DDD5C3',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionCard: {
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderColor: '#EAE3D2',
    borderRadius: 14,
    padding: 13,
  },
  sessionCardOngoing: {
    backgroundColor: '#F0FDF4',
    borderColor: '#A7F3D0',
  },
  ongoingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  upcomingBadge: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  approvedBadge: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  codeBadge: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  categoryPill: {
    backgroundColor: '#EFE9DA',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  sessionCodePill: {
    backgroundColor: '#F5F5F4',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  groundPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  attendancePill: {
    backgroundColor: '#FFFDF8',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  slotChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#EAE3D2',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  joinMeetingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0284C7',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFDF8',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  allCaughtUpBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 13,
  },
  listContainer: {
    borderWidth: 1,
    borderColor: '#EAE3D2',
    borderRadius: 12,
    backgroundColor: '#FAF7EF',
    overflow: 'hidden',
  },
  listRow: {
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  listRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#EAE3D2',
  },
  testOnlyPill: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  awaitingGradingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  remedialBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  takeTestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#6D28D9',
    borderRadius: 9,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFDF8',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  filterPill: {
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FAF7EF',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  filterPillActive: {
    backgroundColor: '#6D28D9',
    borderColor: '#6D28D9',
  },
  activeChartFilterChip: {
    alignSelf: 'flex-start',
    marginTop: 8,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  levelPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  expiredBadge: {
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  scoreBadge: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
});
