import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { lightColors } from '../../theme';
import { TodoOverview } from '../../types';

interface DailyOverviewCardProps {
  overview: TodoOverview;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export const DailyOverviewCard: React.FC<DailyOverviewCardProps> = ({
  overview,
}) => {
  const progressAnim = useRef(
    new Animated.Value(overview.completion_percentage)
  ).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: overview.completion_percentage,
      duration: 500,
      useNativeDriver: false,
    }).start();
  }, [overview.completion_percentage, progressAnim]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  const isOnTrack = overview.overdue === 0;

  return (
    <YStack
      bg="#FFFFFF"
      rounded={16}
      p={20}
      borderWidth={1}
      borderColor="#E8E3D8"
      gap={16}
    >
      {/* Top Greeting & Status Pill */}
      <XStack items="flex-start" justify="space-between" gap={12}>
        <YStack flex={1} gap={3}>
          <Text color={lightColors.textMuted} fontSize={13} fontWeight="600">
            {overview.greeting}
          </Text>
          <Text color={lightColors.textPrimary} fontSize={22} fontWeight="800">
            Let&apos;s get things done.
          </Text>
          <Text color={lightColors.textMuted} fontSize={12}>
            Your work overview · {overview.date_label}
          </Text>
        </YStack>

        <View
          style={[
            styles.statusPill,
            isOnTrack ? styles.statusOnTrack : styles.statusAttention,
          ]}
        >
          <Text
            fontSize={11}
            fontWeight="700"
            color={isOnTrack ? '#047857' : '#BE123C'}
          >
            {overview.status_label}
          </Text>
        </View>
      </XStack>

      {/* 3-Column Metrics */}
      <XStack justify="space-between" pt={4} pb={2}>
        <YStack flex={1} gap={2}>
          <Text color={lightColors.textPrimary} fontSize={28} fontWeight="800">
            {pad2(overview.remaining)}
          </Text>
          <Text color={lightColors.textMuted} fontSize={12} fontWeight="500">
            Remaining
          </Text>
        </YStack>

        <YStack flex={1} gap={2}>
          <Text color="#059669" fontSize={28} fontWeight="800">
            {pad2(overview.completed_today)}
          </Text>
          <Text color={lightColors.textMuted} fontSize={12} fontWeight="500">
            Completed
          </Text>
        </YStack>

        <YStack flex={1} gap={2}>
          <Text
            color={overview.overdue > 0 ? '#E11D48' : lightColors.textMuted}
            fontSize={28}
            fontWeight="800"
          >
            {pad2(overview.overdue)}
          </Text>
          <Text color={lightColors.textMuted} fontSize={12} fontWeight="500">
            Overdue
          </Text>
        </YStack>
      </XStack>

      {/* Progress Bar */}
      <YStack gap={8} pt={4} borderTopWidth={1} borderTopColor="#F1EEE6">
        <XStack items="center" justify="space-between">
          <Text color={lightColors.textPrimary} fontSize={13} fontWeight="700">
            {overview.completed_today} of {overview.total_today} tasks completed
          </Text>
          <Text color="#059669" fontSize={13} fontWeight="800">
            {overview.completion_percentage}%
          </Text>
        </XStack>

        <View style={styles.track}>
          <Animated.View style={[styles.fill, { width: progressWidth }]} />
        </View>

        <Text color={lightColors.textMuted} fontSize={12}>
          {overview.total_today === 0
            ? 'No tasks scheduled yet. Tap + to plan your day.'
            : overview.completion_percentage >= 100
            ? 'All caught up for today — great work!'
            : "You're making progress. Keep going!"}
        </Text>
      </YStack>
    </YStack>
  );
};

const styles = StyleSheet.create({
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusOnTrack: {
    backgroundColor: '#ECFDF5',
  },
  statusAttention: {
    backgroundColor: '#FFE4E6',
  },
  track: {
    height: 8,
    backgroundColor: '#F1EEE6',
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 999,
  },
});
