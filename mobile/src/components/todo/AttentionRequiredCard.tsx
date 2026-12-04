import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { lightColors } from '../../theme';
import { TodoTaskItem } from '../../types';

interface AttentionRequiredCardProps {
  tasks: TodoTaskItem[];
  overdueCount: number;
  togglingId: number | null;
  onToggleComplete: (task: TodoTaskItem) => void;
}

function formatDuration(minutes?: number | null): string {
  if (minutes === null || minutes === undefined) return 'No estimate';
  if (minutes < 60) return `${minutes}m estimated`;
  const hrs = minutes / 60;
  return `${Number.isInteger(hrs) ? hrs : hrs.toFixed(1)}h estimated`;
}

export const AttentionRequiredCard: React.FC<AttentionRequiredCardProps> = ({
  tasks,
  overdueCount,
  togglingId,
  onToggleComplete,
}) => {
  if (tasks.length === 0) {
    return null;
  }

  return (
    <YStack
      bg="#FFFFFF"
      rounded={16}
      p={18}
      borderWidth={1}
      borderColor="#E8E3D8"
      gap={14}
    >
      {/* Header */}
      <XStack items="center" justify="space-between">
        <Text color={lightColors.textPrimary} fontSize={16} fontWeight="800">
          Needs your attention
        </Text>
        {overdueCount > 0 ? (
          <View style={styles.overdueCountPill}>
            <Text color="#BE123C" fontSize={11} fontWeight="700">
              {overdueCount} overdue
            </Text>
          </View>
        ) : null}
      </XStack>

      {/* Attention Items */}
      <YStack gap={12}>
        {tasks.slice(0, 5).map((task, idx) => {
          const isBusy = togglingId === task.id;
          const badgeBg = task.is_overdue
            ? '#FFE4E6'
            : task.priority_level === 'critical'
            ? '#FFE4E6'
            : '#FEF3C7';
          const badgeText = task.is_overdue
            ? '#BE123C'
            : task.priority_level === 'critical'
            ? '#BE123C'
            : '#B45309';

          const badgeLabel = task.is_overdue
            ? `Overdue · ${task.priority}`
            : task.is_due_today
            ? `Due today · ${task.priority}`
            : `Critical`;

          return (
            <YStack
              key={task.id}
              pt={idx === 0 ? 0 : 12}
              borderTopWidth={idx === 0 ? 0 : 1}
              borderTopColor="#F1EEE6"
              gap={6}
            >
              <XStack items="center" justify="space-between" gap={8}>
                <View style={[styles.urgencyPill, { backgroundColor: badgeBg }]}>
                  <Text color={badgeText} fontSize={11} fontWeight="700">
                    {badgeLabel}
                  </Text>
                </View>

                <Text
                  color={task.is_overdue ? '#BE123C' : lightColors.textMuted}
                  fontSize={12}
                  fontWeight={task.is_overdue ? '700' : '500'}
                >
                  {task.due_label}
                </Text>
              </XStack>

              <XStack items="center" justify="space-between" gap={12}>
                <YStack flex={1} gap={2}>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={15}
                    fontWeight="700"
                  >
                    {task.title}
                  </Text>
                  <Text color={lightColors.textMuted} fontSize={12}>
                    {[
                      task.department_name || task.category_name,
                      task.branch_name,
                      formatDuration(task.estimated_minutes),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </YStack>

                <TouchableOpacity
                  style={styles.checkCircle}
                  onPress={() => onToggleComplete(task)}
                  disabled={isBusy}
                  activeOpacity={0.75}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={lightColors.primary} />
                  ) : (
                    <Check size={16} color={lightColors.textMuted} />
                  )}
                </TouchableOpacity>
              </XStack>
            </YStack>
          );
        })}
      </YStack>
    </YStack>
  );
};

const styles = StyleSheet.create({
  overdueCountPill: {
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  urgencyPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  checkCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#D6D0C4',
    backgroundColor: '#FAF8F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
