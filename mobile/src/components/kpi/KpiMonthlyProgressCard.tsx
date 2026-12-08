import React, { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Text, XStack, YStack } from 'tamagui';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { CalendarDays } from '@tamagui/lucide-icons-2/icons/CalendarDays';
import { ChevronDown } from '@tamagui/lucide-icons-2/icons/ChevronDown';
import { ClipboardCheck } from '@tamagui/lucide-icons-2/icons/ClipboardCheck';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { lightColors } from '../../theme';
import { KpiMonthlyProgress } from '../../types';

interface KpiMonthlyProgressCardProps {
  progress: KpiMonthlyProgress;
}

type TooltipKey = 'groups' | 'daily' | 'weekly' | 'monthly';

interface TooltipRowItem {
  title: string;
  subtitle?: string;
  passed: number;
  total: number;
  percentage: number;
}

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CHART_SIZE = 130;
const CENTER = CHART_SIZE / 2;
const OUTER_RADIUS = 54;
const INNER_RADIUS = 44;
const INNER_CIRCUMFERENCE = 2 * Math.PI * INNER_RADIUS;

export const KpiMonthlyProgressCard: React.FC<KpiMonthlyProgressCardProps> = ({
  progress,
}) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [activeTooltip, setActiveTooltip] = useState<TooltipKey | null>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);

  const chartRef = useRef<View | null>(null);
  const dailyRef = useRef<View | null>(null);
  const weeklyRef = useRef<View | null>(null);
  const monthlyRef = useRef<View | null>(null);

  const pct = Math.max(0, Math.min(100, Math.round(progress.passed_percentage)));
  const strokeDashoffset = INNER_CIRCUMFERENCE * (1 - pct / 100);
  const arcColor = pct >= 100 ? '#10B981' : lightColors.accent;

  // Knob position at the tip of the progress arc (clockwise from 12 o'clock)
  const angleRad = ((-90 + (pct / 100) * 360) * Math.PI) / 180;
  const knobX = CENTER + INNER_RADIUS * Math.cos(angleRad);
  const knobY = CENTER + INNER_RADIUS * Math.sin(angleRad);

  const shortMonth = progress.month_label.split(' ')[0] || 'Monthly';

  const openTooltip = (key: TooltipKey, targetRef: React.RefObject<View | null>) => {
    if (activeTooltip === key) {
      setActiveTooltip(null);
      return;
    }

    const node = targetRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        setAnchor({ x, y, width, height });
        setActiveTooltip(key);
      });
    } else {
      setAnchor(null);
      setActiveTooltip(key);
    }
  };

  const tooltipConfig: {
    title: string;
    subtitle: string;
    items: TooltipRowItem[];
  } | null =
    activeTooltip === 'daily'
      ? {
          title: 'Daily KPI Templates',
          subtitle: `${progress.daily.passed}/${progress.daily.total} passed`,
          items: (progress.daily.templates || []).map((t) => ({
            title: t.template_title,
            subtitle: t.group_name,
            passed: t.passed,
            total: t.total,
            percentage: t.percentage,
          })),
        }
      : activeTooltip === 'weekly'
      ? {
          title: 'Weekly KPI Templates',
          subtitle: `${progress.weekly.passed}/${progress.weekly.total} passed`,
          items: (progress.weekly.templates || []).map((t) => ({
            title: t.template_title,
            subtitle: t.group_name,
            passed: t.passed,
            total: t.total,
            percentage: t.percentage,
          })),
        }
      : activeTooltip === 'monthly'
      ? {
          title: 'Monthly KPI Templates',
          subtitle: `${progress.monthly.passed}/${progress.monthly.total} passed`,
          items: (progress.monthly.templates || []).map((t) => ({
            title: t.template_title,
            subtitle: t.group_name,
            passed: t.passed,
            total: t.total,
            percentage: t.percentage,
          })),
        }
      : activeTooltip === 'groups'
      ? {
          title: 'KPI Groups Overview',
          subtitle: `${progress.passed_groups}/${progress.total_groups} groups passed (${pct}%)`,
          items: (progress.groups || []).map((g) => ({
            title: g.group_name,
            passed: g.passed,
            total: g.total,
            percentage: g.percentage,
          })),
        }
      : null;

  // Compute safe floating tooltip position right below the tapped row
  const tooltipWidth = Math.min(310, screenWidth - 36);
  const rawLeft = anchor
    ? anchor.x + anchor.width / 2 - tooltipWidth / 2
    : (screenWidth - tooltipWidth) / 2;
  const tooltipLeft = Math.max(
    18,
    Math.min(screenWidth - tooltipWidth - 18, rawLeft)
  );
  const rawTop = anchor ? anchor.y + anchor.height + 8 : 220;
  const tooltipTop = Math.min(screenHeight - 280, Math.max(70, rawTop));
  const arrowLeft = anchor
    ? Math.max(
        18,
        Math.min(tooltipWidth - 28, anchor.x + anchor.width / 2 - tooltipLeft - 6)
      )
    : tooltipWidth / 2 - 6;

  return (
    <View style={styles.card}>
      {/* Header */}
      <XStack items="center" justify="space-between" mb={14}>
        <Text
          color={lightColors.textPrimary}
          fontSize={16}
          fontWeight="800"
          letterSpacing={-0.2}
        >
          {shortMonth} Progress
        </Text>
        <View style={styles.pctBadge}>
          <Text
            color={pct >= 100 ? '#059669' : lightColors.accent}
            fontSize={11}
            fontWeight="800"
          >
            {pct}% Passed
          </Text>
        </View>
      </XStack>

      {/* Main Content: Donut Chart | Vertical Divider | Daily / Weekly / Monthly */}
      <XStack items="center" justify="space-between" gap={12}>
        {/* Left: Tappable Concentric Ring Chart */}
        <View ref={chartRef} collapsable={false}>
          <TouchableOpacity
            style={styles.chartWrap}
            onPress={() => openTooltip('groups', chartRef)}
            activeOpacity={0.8}
          >
            <Svg width={CHART_SIZE} height={CHART_SIZE}>
              {/* Crisp White Outer Ring */}
              <Circle
                cx={CENTER}
                cy={CENTER}
                r={OUTER_RADIUS}
                stroke="#FFFFFF"
                strokeWidth={11}
                fill="none"
              />

              {/* Soft Warm-Stone Inner Track */}
              <Circle
                cx={CENTER}
                cy={CENTER}
                r={INNER_RADIUS}
                stroke="#E5E0D5"
                strokeWidth={10}
                fill="none"
              />

              {/* Gold / Emerald Passed-Group Progress Arc */}
              {pct > 0 ? (
                <Circle
                  cx={CENTER}
                  cy={CENTER}
                  r={INNER_RADIUS}
                  stroke={arcColor}
                  strokeWidth={10}
                  fill="none"
                  strokeDasharray={`${INNER_CIRCUMFERENCE} ${INNER_CIRCUMFERENCE}`}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  rotation={-90}
                  origin={`${CENTER}, ${CENTER}`}
                />
              ) : null}

              {/* Signature End-Cap Knob */}
              {pct > 0 && pct < 100 ? (
                <Circle
                  cx={knobX}
                  cy={knobY}
                  r={6.5}
                  fill={arcColor}
                  stroke={lightColors.inputBg}
                  strokeWidth={2.5}
                />
              ) : null}
            </Svg>

            {/* Center of Pie Chart: Finished / Total KPI Groups */}
            <View style={styles.chartCenter} pointerEvents="none">
              <Text
                color={lightColors.textPrimary}
                fontSize={22}
                fontWeight="800"
                letterSpacing={-0.5}
              >
                {progress.passed_groups}/{progress.total_groups}
              </Text>
              <Text color="#8C857B" fontSize={10} fontWeight="600">
                KPI Groups
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Subtle Vertical Divider */}
        <View style={styles.divider} />

        {/* Right: Tappable Daily / Weekly / Monthly with Chevron Icon */}
        <YStack flex={1} gap={6}>
          {/* Daily (Month Start -> Today) */}
          <View ref={dailyRef} collapsable={false}>
            <TouchableOpacity
              style={[
                styles.metricRow,
                activeTooltip === 'daily' && styles.metricRowActive,
              ]}
              onPress={() => openTooltip('daily', dailyRef)}
              activeOpacity={0.75}
            >
              <View
                style={[
                  styles.metricIconCircle,
                  activeTooltip === 'daily' && styles.metricIconCircleActive,
                ]}
              >
                <ClipboardCheck
                  size={15}
                  color={
                    activeTooltip === 'daily'
                      ? lightColors.textOnPrimary
                      : lightColors.primary
                  }
                />
              </View>
              <YStack flex={1}>
                <XStack items="center" gap={4}>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={15}
                    fontWeight="800"
                  >
                    {progress.daily.passed}/{progress.daily.total}
                  </Text>
                  <ChevronDown size={14} color="#8C857B" />
                </XStack>
                <Text color="#8C857B" fontSize={11} fontWeight="500" numberOfLines={1}>
                  Daily Task
                </Text>
              </YStack>
            </TouchableOpacity>
          </View>

          {/* Weekly (Month Start -> Current Week End) */}
          <View ref={weeklyRef} collapsable={false}>
            <TouchableOpacity
              style={[
                styles.metricRow,
                activeTooltip === 'weekly' && styles.metricRowActive,
              ]}
              onPress={() => openTooltip('weekly', weeklyRef)}
              activeOpacity={0.75}
            >
              <View
                style={[
                  styles.metricIconCircle,
                  activeTooltip === 'weekly' && styles.metricIconCircleActive,
                ]}
              >
                <CalendarDays
                  size={15}
                  color={
                    activeTooltip === 'weekly'
                      ? lightColors.textOnPrimary
                      : lightColors.primary
                  }
                />
              </View>
              <YStack flex={1}>
                <XStack items="center" gap={4}>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={15}
                    fontWeight="800"
                  >
                    {progress.weekly.passed}/{progress.weekly.total}
                  </Text>
                  <ChevronDown size={14} color="#8C857B" />
                </XStack>
                <Text color="#8C857B" fontSize={11} fontWeight="500" numberOfLines={1}>
                  Weekly Task
                </Text>
              </YStack>
            </TouchableOpacity>
          </View>

          {/* Monthly (Current Month) */}
          <View ref={monthlyRef} collapsable={false}>
            <TouchableOpacity
              style={[
                styles.metricRow,
                activeTooltip === 'monthly' && styles.metricRowActive,
              ]}
              onPress={() => openTooltip('monthly', monthlyRef)}
              activeOpacity={0.75}
            >
              <View
                style={[
                  styles.metricIconCircle,
                  activeTooltip === 'monthly' && styles.metricIconCircleActive,
                ]}
              >
                <Calendar
                  size={15}
                  color={
                    activeTooltip === 'monthly'
                      ? lightColors.textOnPrimary
                      : lightColors.primary
                  }
                />
              </View>
              <YStack flex={1}>
                <XStack items="center" gap={4}>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={15}
                    fontWeight="800"
                  >
                    {progress.monthly.passed}/{progress.monthly.total}
                  </Text>
                  <ChevronDown size={14} color="#8C857B" />
                </XStack>
                <Text color="#8C857B" fontSize={11} fontWeight="500" numberOfLines={1}>
                  Monthly Task
                </Text>
              </YStack>
            </TouchableOpacity>
          </View>
        </YStack>
      </XStack>

      {/* Floating Tooltip Popover (Overlay Modal — no inline div layout shift) */}
      <Modal
        visible={tooltipConfig !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setActiveTooltip(null)}
      >
        <View style={styles.tooltipOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveTooltip(null)}
          />

          {tooltipConfig ? (
            <View
              style={[
                styles.tooltipPopover,
                {
                  top: tooltipTop,
                  left: tooltipLeft,
                  width: tooltipWidth,
                },
              ]}
            >
              {/* Upward Tooltip Caret */}
              <View style={[styles.tooltipCaret, { left: arrowLeft }]} />

              <XStack items="center" justify="space-between" mb={10}>
                <YStack gap={1} flex={1} pr={8}>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={13}
                    fontWeight="800"
                  >
                    {tooltipConfig.title}
                  </Text>
                  <Text color="#8C857B" fontSize={11} fontWeight="600">
                    {tooltipConfig.subtitle}
                  </Text>
                </YStack>
                <TouchableOpacity
                  style={styles.tooltipClose}
                  onPress={() => setActiveTooltip(null)}
                  hitSlop={8}
                >
                  <X size={13} color={lightColors.textSecondary} />
                </TouchableOpacity>
              </XStack>

              {tooltipConfig.items.length === 0 ? (
                <Text color="#8C857B" fontSize={12} py={4}>
                  No KPI templates recorded for this period yet.
                </Text>
              ) : (
                <ScrollView
                  style={styles.tooltipScroll}
                  showsVerticalScrollIndicator={false}
                >
                  <YStack gap={10}>
                    {tooltipConfig.items.map((item, idx) => {
                      const itemPct = Math.max(
                        0,
                        Math.min(100, Math.round(item.percentage))
                      );
                      const barColor =
                        itemPct >= 100 ? '#10B981' : lightColors.accent;

                      return (
                        <YStack key={`${item.title}-${idx}`} gap={4}>
                          <XStack items="center" justify="space-between" gap={8}>
                            <YStack flex={1}>
                              <Text
                                color={lightColors.textPrimary}
                                fontSize={12}
                                fontWeight="700"
                                numberOfLines={2}
                              >
                                {item.title}
                              </Text>
                              {item.subtitle ? (
                                <Text
                                  color="#8C857B"
                                  fontSize={10}
                                  fontWeight="500"
                                  numberOfLines={1}
                                >
                                  {item.subtitle}
                                </Text>
                              ) : null}
                            </YStack>

                            <XStack items="center" gap={6}>
                              <Text
                                color={lightColors.textSecondary}
                                fontSize={12}
                                fontWeight="700"
                              >
                                {item.passed}/{item.total}
                              </Text>
                              <View style={styles.groupPctChip}>
                                <Text
                                  color={
                                    itemPct >= 100
                                      ? '#059669'
                                      : lightColors.accent
                                  }
                                  fontSize={10}
                                  fontWeight="800"
                                >
                                  {itemPct}%
                                </Text>
                              </View>
                            </XStack>
                          </XStack>

                          <View style={styles.miniTrack}>
                            <View
                              style={[
                                styles.miniFill,
                                { width: `${itemPct}%`, backgroundColor: barColor },
                              ]}
                            />
                          </View>
                        </YStack>
                      );
                    })}
                  </YStack>
                </ScrollView>
              )}
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: lightColors.inputBg,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E8E3D8',
  },
  pctBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chartWrap: {
    width: CHART_SIZE,
    height: CHART_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chartCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    width: 1,
    height: 112,
    backgroundColor: '#E5E0D5',
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 10,
  },
  metricRowActive: {
    backgroundColor: '#FFFFFF',
  },
  metricIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricIconCircleActive: {
    backgroundColor: lightColors.primary,
    borderColor: lightColors.primary,
  },
  tooltipOverlay: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.18)',
  },
  tooltipPopover: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5DFD3',
    padding: 14,
    elevation: 10,
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
  tooltipCaret: {
    position: 'absolute',
    top: -6,
    width: 12,
    height: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: '#E5DFD3',
    transform: [{ rotate: '45deg' }],
  },
  tooltipScroll: {
    maxHeight: 220,
  },
  tooltipClose: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupPctChip: {
    backgroundColor: lightColors.inputBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    minWidth: 36,
    alignItems: 'center',
  },
  miniTrack: {
    height: 4,
    borderRadius: 999,
    backgroundColor: '#EFECE4',
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 999,
  },
});
