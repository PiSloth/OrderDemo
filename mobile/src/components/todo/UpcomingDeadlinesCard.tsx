import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { lightColors } from '../../theme';
import { TodoTaskItem, TodoUpcomingBuckets } from '../../types';

type BucketKey = 'tomorrow' | 'next_3_days' | 'next_7_days' | 'later';

const BUCKETS: readonly { key: BucketKey; label: string }[] = [
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'next_3_days', label: 'Next 3d' },
  { key: 'next_7_days', label: 'Next 7d' },
  { key: 'later', label: 'Later' },
];

interface UpcomingDeadlinesCardProps {
  upcoming: TodoUpcomingBuckets;
}

export const UpcomingDeadlinesCard: React.FC<UpcomingDeadlinesCardProps> = ({
  upcoming,
}) => {
  const [selectedBucket, setSelectedBucket] = useState<BucketKey>('tomorrow');
  const [showAll, setShowAll] = useState(false);

  const items: TodoTaskItem[] = showAll
    ? [
        ...upcoming.tomorrow,
        ...upcoming.next_3_days,
        ...upcoming.next_7_days,
        ...upcoming.later,
      ]
    : upcoming[selectedBucket] || [];

  return (
    <YStack
      bg="#FFFFFF"
      rounded={16}
      p={18}
      borderWidth={1}
      borderColor="#E8E3D8"
      gap={14}
    >
      <XStack items="center" justify="space-between">
        <Text color={lightColors.textPrimary} fontSize={16} fontWeight="800">
          Upcoming deadlines
        </Text>
        {upcoming.counts.total > 0 ? (
          <TouchableOpacity
            onPress={() => setShowAll((prev) => !prev)}
            activeOpacity={0.7}
          >
            <Text color={lightColors.accent} fontSize={12} fontWeight="700">
              {showAll ? 'By bucket' : `View all (${upcoming.counts.total})`}
            </Text>
          </TouchableOpacity>
        ) : null}
      </XStack>

      {/* Bucket Selector */}
      {!showAll ? (
        <XStack gap={6}>
          {BUCKETS.map((b) => {
            const active = selectedBucket === b.key;
            const count = upcoming.counts[b.key];
            return (
              <TouchableOpacity
                key={b.key}
                style={[styles.bucketChip, active && styles.bucketChipActive]}
                onPress={() => setSelectedBucket(b.key)}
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
                  {b.label} ({count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </XStack>
      ) : null}

      {/* Items */}
      {items.length === 0 ? (
        <Text color={lightColors.textMuted} fontSize={13} py={6}>
          No upcoming deadlines in this window.
        </Text>
      ) : (
        <YStack gap={10}>
          {items.slice(0, showAll ? 12 : 5).map((task, idx) => (
            <XStack
              key={task.id}
              items="center"
              justify="space-between"
              pt={idx === 0 ? 0 : 10}
              borderTopWidth={idx === 0 ? 0 : 1}
              borderTopColor="#F1EEE6"
              gap={10}
            >
              <YStack flex={1} gap={2}>
                <Text
                  color={lightColors.textPrimary}
                  fontSize={14}
                  fontWeight="600"
                  numberOfLines={1}
                >
                  {task.title}
                </Text>
                <Text color={lightColors.textMuted} fontSize={12}>
                  {task.due_label} · {task.category_name}
                </Text>
              </YStack>

              <View style={styles.priorityTag}>
                <Text
                  color={lightColors.textSecondary}
                  fontSize={11}
                  fontWeight="700"
                >
                  {task.priority}
                </Text>
              </View>
            </XStack>
          ))}
        </YStack>
      )}
    </YStack>
  );
};

const styles = StyleSheet.create({
  bucketChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F1EEE6',
  },
  bucketChipActive: {
    backgroundColor: lightColors.primary,
  },
  priorityTag: {
    backgroundColor: '#F1EEE6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
});
