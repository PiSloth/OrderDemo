import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { AppButton, CalendarDatePicker } from '../ui';
import { todoDashboardService } from '../../services/todoDashboardService';
import { getApiErrorMessage } from '../../services/api';
import { lightColors } from '../../theme';
import { TodoTaskItem } from '../../types';

interface DueDateChangeModalProps {
  visible: boolean;
  task: TodoTaskItem | null;
  onClose: () => void;
  onSuccess: () => void;
}

function formatDateSql(d: Date): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function createInitialProposedDate(currentIso?: string | null): Date {
  if (currentIso) {
    const parsed = new Date(currentIso);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
      parsed.setDate(parsed.getDate() + 1);
      return parsed;
    }
  }
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(17, 0, 0, 0);
  return d;
}

export const DueDateChangeModal: React.FC<DueDateChangeModalProps> = ({
  visible,
  task,
  onClose,
  onSuccess,
}) => {
  const [proposedDate, setProposedDate] = useState<Date>(() =>
    createInitialProposedDate(task?.due_date)
  );
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible && task) {
      setProposedDate(createInitialProposedDate(task.due_date));
      setReason('');
      setSubmitting(false);
    }
  }, [visible, task]);

  if (!task) return null;

  const handleSubmit = async () => {
    if (!reason.trim()) {
      Alert.alert(
        'Reason Required',
        'Please explain why you need to change the due date.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await todoDashboardService.requestDueDateChange(task.id, {
        original_due_date: task.due_date,
        new_due_date: formatDateSql(proposedDate),
        reason: reason.trim(),
      });
      onClose();
      onSuccess();
      Alert.alert('Request Sent', res.message);
    } catch (err) {
      Alert.alert(
        'Request Failed',
        getApiErrorMessage(err, 'Could not submit due date change request.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            Keyboard.dismiss();
            onClose();
          }}
        />

        <Pressable style={styles.sheet} onPress={Keyboard.dismiss}>
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <XStack items="center" justify="space-between" mb={12}>
            <YStack gap={2} flex={1} pr={10}>
              <Text color={lightColors.textPrimary} fontSize={18} fontWeight="800">
                Request Due Date Change
              </Text>
              <Text color={lightColors.textMuted} fontSize={12} numberOfLines={1}>
                {task.title}
              </Text>
            </YStack>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
            >
              <X size={18} color={lightColors.textSecondary} />
            </TouchableOpacity>
          </XStack>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.body}
          >
            {/* Current Due Date Strip */}
            <XStack
              bg={lightColors.inputBg}
              rounded={10}
              px={14}
              py={10}
              items="center"
              justify="space-between"
              mb={14}
            >
              <XStack items="center" gap={6}>
                <Calendar size={14} color={lightColors.textMuted} />
                <Text color={lightColors.textMuted} fontSize={12} fontWeight="600">
                  Current Due Date
                </Text>
              </XStack>
              <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                {task.due_label}
              </Text>
            </XStack>

            {/* Proposed New Due Date & Time (Pop-out Picker) */}
            <YStack gap={6} mb={14}>
              <Text
                color={lightColors.textMuted}
                fontSize={11}
                fontWeight="700"
                textTransform="uppercase"
                letterSpacing={0.6}
              >
                Proposed New Due Date & Time
              </Text>
              <CalendarDatePicker
                value={proposedDate}
                onChange={setProposedDate}
              />
            </YStack>

            {/* Reason */}
            <YStack gap={6} mb={12}>
              <Text
                color={lightColors.textMuted}
                fontSize={11}
                fontWeight="700"
                textTransform="uppercase"
                letterSpacing={0.6}
              >
                Reason *
              </Text>
              <TextInput
                style={styles.reasonInput}
                placeholder={`Explain why you need more time for ${task.requester_name || 'the requester'}...`}
                placeholderTextColor={lightColors.placeholder}
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={3}
                editable={!submitting}
              />
            </YStack>

            <Text color="#8C857B" fontSize={12} mb={10}>
              This request will be sent to{' '}
              {task.requester_name || 'the task requester'} for approval.
            </Text>
          </ScrollView>

          <XStack pt={12} borderTopWidth={1} borderTopColor="#E8E3D8" gap={10}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={submitting}
              activeOpacity={0.8}
            >
              <Text color={lightColors.textSecondary} fontSize={14} fontWeight="700">
                Cancel
              </Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <AppButton
                label="Send Request"
                variant="primary"
                loading={submitting}
                disabled={!reason.trim()}
                onPress={handleSubmit}
              />
            </View>
          </XStack>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.45)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  sheet: {
    backgroundColor: lightColors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 22,
    maxHeight: '82%',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D6D0C4',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingBottom: 6,
  },
  reasonInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: lightColors.textPrimary,
    textAlignVertical: 'top',
    minHeight: 88,
  },
  cancelBtn: {
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
