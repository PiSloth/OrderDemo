import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { FileWarning } from '@tamagui/lucide-icons-2/icons/FileWarning';
import { Send } from '@tamagui/lucide-icons-2/icons/Send';
import { Upload } from '@tamagui/lucide-icons-2/icons/Upload';
import { lightColors } from '../theme';
import { TaskInstance } from '../types';

interface TaskCardProps {
  task: TaskInstance;
  quickSubmitting?: boolean;
  onSubmitPress: (task: TaskInstance) => void;
  onQuickSubmitPress?: (task: TaskInstance) => void;
}

function getStatusPill(task: TaskInstance) {
  if (task.is_waiting_approval) {
    return { label: 'Waiting Approval', bg: '#FEF3C7', text: '#92400E' } as const;
  }
  if (task.is_rejected) {
    return { label: 'Rejected', bg: '#FFEDD5', text: '#9A3412' } as const;
  }
  if (task.is_overdue) {
    return { label: 'Overdue', bg: '#FFE4E6', text: '#BE123C' } as const;
  }
  if (task.is_due_today) {
    return { label: 'Due Today', bg: '#FEF3C7', text: '#92400E' } as const;
  }
  return { label: 'Open', bg: '#E0F2FE', text: '#0369A1' } as const;
}

function getBorderAccent(task: TaskInstance) {
  if (task.is_overdue) return '#FECDD3';
  if (task.is_rejected) return '#FED7AA';
  if (task.is_due_today) return '#FDE68A';
  return '#E8E3D8';
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  quickSubmitting = false,
  onSubmitPress,
  onQuickSubmitPress,
}) => {
  const template = task.template;
  const displayTitle = template?.title || task.title || 'Untitled Task';
  const groupName = template?.group_name || 'No KPI Group';
  const periodLabel = String(task.period_type || 'task').replace(/_/g, ' ');
  const statusPill = getStatusPill(task);
  const borderColor = getBorderAccent(task);
  const rejectionNote = task.latest_rejection_reason || task.failure_reason;

  const photoRangeLabel = template?.requires_images
    ? `${template.min_images ?? 0}${
        template.max_images ? `–${template.max_images}` : '+'
      }`
    : null;

  return (
    <YStack
      bg="#FFFFFF"
      rounded={12}
      p={16}
      mb={12}
      borderWidth={1}
      borderColor={borderColor}
      gap={10}
    >
      {/* Top Row: KPI Group + Period Type + Status Pill */}
      <XStack items="center" justify="space-between" gap={8} flexWrap="wrap">
        <XStack items="center" gap={6} flexWrap="wrap" flex={1}>
          <View style={styles.groupPill}>
            <Text color={lightColors.textSecondary} fontSize={11} fontWeight="600">
              {groupName}
            </Text>
          </View>
          <View style={styles.periodPill}>
            <Text
              color={lightColors.accent}
              fontSize={10}
              fontWeight="700"
              textTransform="uppercase"
              letterSpacing={0.5}
            >
              {periodLabel}
            </Text>
          </View>
        </XStack>

        <View style={[styles.statusPill, { backgroundColor: statusPill.bg }]}>
          <Text color={statusPill.text} fontSize={11} fontWeight="700">
            {statusPill.label}
          </Text>
        </View>
      </XStack>

      {/* Title & Linked Todo */}
      <YStack gap={4}>
        <Text color={lightColors.textPrimary} fontSize={15} fontWeight="700">
          {displayTitle}
        </Text>

        {task.todo_task_text ? (
          <Text color={lightColors.accent} fontSize={12} fontWeight="600">
            Todo: {task.todo_task_text}
          </Text>
        ) : null}

        {/* Meta Row */}
        <XStack items="center" gap={12} flexWrap="wrap" mt={4}>
          <XStack items="center" gap={4}>
            <Clock size={13} color={lightColors.textMuted} />
            <Text color={lightColors.textMuted} fontSize={12}>
              Due:{' '}
              <Text color={lightColors.textPrimary} fontSize={12} fontWeight="600">
                {task.due_label || 'No cutoff'}
              </Text>
            </Text>
          </XStack>

          {photoRangeLabel ? (
            <Text color={lightColors.textMuted} fontSize={12}>
              Photos:{' '}
              <Text color={lightColors.textPrimary} fontSize={12} fontWeight="600">
                {photoRangeLabel}
              </Text>
            </Text>
          ) : null}

          {task.approvers?.first ? (
            <Text color={lightColors.textMuted} fontSize={12}>
              Approver: {task.approvers.first}
            </Text>
          ) : null}
        </XStack>
      </YStack>

      {/* Rejection Note */}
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

      {/* Todo Blocker Warning */}
      {task.todo_closed === false ? (
        <XStack items="center" gap={8} style={styles.blockerBox}>
          <FileWarning size={15} color="#92400E" />
          <Text color="#92400E" fontSize={12} flex={1}>
            Close the linked Todo task first before submitting.
          </Text>
        </XStack>
      ) : null}

      {/* Footer Actions */}
      <XStack
        items="center"
        justify="flex-end"
        gap={8}
        pt={10}
        borderTopWidth={1}
        borderTopColor="#F1EEE6"
      >
        {task.can_direct_submit_no_evidence && onQuickSubmitPress ? (
          <TouchableOpacity
            style={[styles.actionBtn, styles.quickSubmitBtn]}
            onPress={() => onQuickSubmitPress(task)}
            disabled={quickSubmitting}
            activeOpacity={0.8}
          >
            {quickSubmitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Send size={13} color="#FFFFFF" />
                <Text color="#FFFFFF" fontSize={12} fontWeight="700">
                  Quick Submit
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}

        {task.can_submit ? (
          <TouchableOpacity
            style={[styles.actionBtn, styles.primarySubmitBtn]}
            onPress={() => onSubmitPress(task)}
            activeOpacity={0.8}
          >
            <Upload size={13} color={lightColors.textOnPrimary} />
            <Text color={lightColors.textOnPrimary} fontSize={12} fontWeight="700">
              {template?.requires_images
                ? 'Submit Evidence'
                : 'Submit with Remark'}
            </Text>
          </TouchableOpacity>
        ) : task.is_waiting_approval ? (
          <Text color={lightColors.textMuted} fontSize={12} fontWeight="500">
            Submitted • Pending review
          </Text>
        ) : null}
      </XStack>
    </YStack>
  );
};

const styles = StyleSheet.create({
  groupPill: {
    backgroundColor: '#F1EEE6',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  periodPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  rejectionBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  blockerBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
  },
  quickSubmitBtn: {
    backgroundColor: '#059669',
  },
  primarySubmitBtn: {
    backgroundColor: lightColors.primary,
  },
});
