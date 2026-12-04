import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import { Send } from '@tamagui/lucide-icons-2/icons/Send';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { todoDashboardService } from '../../services/todoDashboardService';
import { getApiErrorMessage } from '../../services/api';
import { lightColors } from '../../theme';
import { TodoCommentItem, TodoTaskItem } from '../../types';

interface TaskCommentsModalProps {
  visible: boolean;
  task: TodoTaskItem | null;
  onClose: () => void;
  onCommentAdded: () => void;
}

export const TaskCommentsModal: React.FC<TaskCommentsModalProps> = ({
  visible,
  task,
  onClose,
  onCommentAdded,
}) => {
  const [comments, setComments] = useState<TodoCommentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const loadComments = useCallback(async () => {
    if (!task) return;
    setLoading(true);
    try {
      const list = await todoDashboardService.fetchComments(task.id);
      setComments(list);
    } catch (err) {
      Alert.alert(
        'Error',
        getApiErrorMessage(err, 'Could not load comments.')
      );
    } finally {
      setLoading(false);
    }
  }, [task]);

  useEffect(() => {
    if (visible && task) {
      setDraft('');
      loadComments();
    }
  }, [visible, task, loadComments]);

  if (!task) return null;

  const handleSend = async () => {
    if (!draft.trim() || sending) return;

    setSending(true);
    try {
      const res = await todoDashboardService.addComment(task.id, draft.trim());
      setComments((prev) => [...prev, res.comment]);
      setDraft('');
      onCommentAdded();
    } catch (err) {
      Alert.alert(
        'Error',
        getApiErrorMessage(err, 'Could not post comment.')
      );
    } finally {
      setSending(false);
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

        <View style={styles.sheet}>
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <XStack items="center" justify="space-between" mb={12}>
            <YStack gap={2} flex={1} pr={10}>
              <Text color={lightColors.textPrimary} fontSize={18} fontWeight="800">
                Comments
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

          {/* Comments List */}
          <ScrollView
            style={styles.listScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
          >
            {loading ? (
              <YStack py={32} items="center">
                <ActivityIndicator size="small" color={lightColors.primary} />
              </YStack>
            ) : comments.length === 0 ? (
              <YStack py={32} items="center" gap={4}>
                <Text color={lightColors.textPrimary} fontSize={14} fontWeight="600">
                  No comments yet
                </Text>
                <Text color="#8C857B" fontSize={12}>
                  Start a conversation about this task below.
                </Text>
              </YStack>
            ) : (
              <YStack gap={10}>
                {comments.map((c) => {
                  const isAction = c.comment_type === 'action_step';
                  const actionStatusColor =
                    c.action_status === 'accepted'
                      ? '#059669'
                      : c.action_status === 'rejected'
                      ? '#E11D48'
                      : '#D97706';

                  return (
                    <YStack
                      key={c.id}
                      style={[
                        styles.commentCard,
                        isAction && styles.actionCard,
                      ]}
                      gap={4}
                    >
                      <XStack items="center" justify="space-between" gap={8}>
                        <Text
                          color={lightColors.textPrimary}
                          fontSize={12}
                          fontWeight="700"
                        >
                          {c.user_name}
                        </Text>
                        <XStack items="center" gap={6}>
                          {isAction && c.action_status ? (
                            <View style={styles.statusPill}>
                              <Text
                                color={actionStatusColor}
                                fontSize={10}
                                fontWeight="800"
                                textTransform="uppercase"
                              >
                                {c.action_status}
                              </Text>
                            </View>
                          ) : null}
                          <Text color="#8C857B" fontSize={11}>
                            {c.created_at_label}
                          </Text>
                        </XStack>
                      </XStack>

                      <Text color={lightColors.textSecondary} fontSize={13}>
                        {c.comment}
                      </Text>
                    </YStack>
                  );
                })}
              </YStack>
            )}
          </ScrollView>

          {/* Pinned Comment Composer */}
          <XStack
            pt={10}
            borderTopWidth={1}
            borderTopColor="#E8E3D8"
            items="center"
            gap={8}
          >
            <TextInput
              style={styles.composerInput}
              placeholder="Write a comment..."
              placeholderTextColor={lightColors.placeholder}
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={2000}
              editable={!sending}
            />
            <TouchableOpacity
              style={[
                styles.sendBtn,
                (!draft.trim() || sending) && styles.sendBtnDisabled,
              ]}
              onPress={handleSend}
              disabled={!draft.trim() || sending}
              activeOpacity={0.8}
            >
              {sending ? (
                <ActivityIndicator size="small" color={lightColors.textOnPrimary} />
              ) : (
                <Send size={16} color={lightColors.textOnPrimary} />
              )}
            </TouchableOpacity>
          </XStack>
        </View>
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
    paddingBottom: 20,
    height: '76%',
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
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 12,
  },
  commentCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE6DC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  actionCard: {
    backgroundColor: '#FAF5EB',
    borderColor: '#EBD9B7',
  },
  statusPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  composerInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: lightColors.textPrimary,
    maxHeight: 90,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: lightColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
});
