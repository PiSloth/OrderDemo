import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
import * as ImagePicker from 'expo-image-picker';
import { Text, XStack, YStack } from 'tamagui';
import { Camera } from '@tamagui/lucide-icons-2/icons/Camera';
import { CheckCircle2 } from '@tamagui/lucide-icons-2/icons/CheckCircle2';
import { Image as ImageIcon } from '@tamagui/lucide-icons-2/icons/Image';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { AppButton } from '../ui';
import {
  autoSizeAndCompressPhoto,
  CompressedImageResult,
} from '../../services/imageCompressor';
import {
  CloseTodoPayload,
  CloseTodoResponse,
} from '../../services/todoDashboardService';
import { getApiErrorMessage } from '../../services/api';
import { lightColors } from '../../theme';
import { TodoTaskItem } from '../../types';

interface CloseTodoModalProps {
  visible: boolean;
  task: TodoTaskItem | null;
  onClose: () => void;
  onSubmit: (
    taskId: number,
    payload: CloseTodoPayload
  ) => Promise<CloseTodoResponse>;
}

export const CloseTodoModal: React.FC<CloseTodoModalProps> = ({
  visible,
  task,
  onClose,
  onSubmit,
}) => {
  const [note, setNote] = useState('');
  const [images, setImages] = useState<CompressedImageResult[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setNote('');
      setImages([]);
      setCompressing(false);
      setSubmitting(false);
    }
  }, [visible, task?.id]);

  if (!task) return null;

  const requiresImages = Boolean(task.requires_images);
  const requiredCount = requiresImages
    ? Math.max(1, task.required_image_count ?? 1)
    : 0;
  const remarkRequired = Boolean(task.image_remark_required);
  const showPhotoSection = requiresImages || Boolean(task.has_kpi_link);
  const isDirectClose = Boolean(task.can_direct_close);

  const handleSelectPhoto = async (useCamera: boolean) => {
    try {
      let result: ImagePicker.ImagePickerResult;

      if (useCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert(
            'Camera Permission',
            'Camera permission is required to capture evidence photos.'
          );
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          allowsEditing: false,
          quality: 1,
        });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          allowsEditing: false,
          allowsMultipleSelection: true,
          selectionLimit: 10,
          quality: 1,
        });
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setCompressing(true);
        const compressedBatch: CompressedImageResult[] = [];
        for (const asset of result.assets) {
          const compressed = await autoSizeAndCompressPhoto(asset.uri);
          compressedBatch.push(compressed);
        }
        setImages((prev) => [...prev, ...compressedBatch]);
      }
    } catch {
      Alert.alert('Photo Error', 'Could not process the selected photo.');
    } finally {
      setCompressing(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    setImages((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleConfirm = async () => {
    if (requiresImages && images.length < requiredCount) {
      Alert.alert(
        'Evidence Photo Required',
        `Please upload at least ${requiredCount} photo(s) for the linked KPI task.`
      );
      return;
    }

    if (remarkRequired && !note.trim()) {
      Alert.alert(
        'Note Required',
        'Please enter a completion note before submitting.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmit(task.id, {
        note: note.trim(),
        images,
      });
      onClose();
      Alert.alert(
        res.closed ? 'Task Closed' : 'Request Sent',
        res.message
      );
    } catch (err) {
      Alert.alert(
        'Unable to Close Task',
        getApiErrorMessage(err, 'Please try again.')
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
          {/* Handle */}
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          {/* Header */}
          <XStack items="center" justify="space-between" mb={12}>
            <YStack gap={2} flex={1} pr={10}>
              <Text color={lightColors.textPrimary} fontSize={18} fontWeight="800">
                Close Task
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
            contentContainerStyle={styles.scrollBody}
          >
            {/* Status & Requester Summary */}
            <XStack
              bg={lightColors.inputBg}
              rounded={12}
              px={14}
              py={11}
              items="center"
              justify="space-between"
              mb={14}
            >
              <YStack gap={2} flex={1}>
                <Text color={lightColors.textMuted} fontSize={11} fontWeight="700">
                  TARGET STATUS
                </Text>
                <XStack items="center" gap={6}>
                  <CheckCircle2 size={15} color="#059669" />
                  <Text color="#059669" fontSize={14} fontWeight="800">
                    Success
                  </Text>
                </XStack>
              </YStack>

              {task.requester_name ? (
                <YStack items="flex-end" gap={2}>
                  <Text color={lightColors.textMuted} fontSize={11} fontWeight="700">
                    REQUESTER
                  </Text>
                  <Text color={lightColors.textPrimary} fontSize={13} fontWeight="700">
                    {task.requester_name}
                  </Text>
                </YStack>
              ) : null}
            </XStack>

            {/* KPI Photo Evidence Section */}
            {showPhotoSection ? (
              <YStack gap={8} mb={16}>
                <XStack items="center" justify="space-between">
                  <Text
                    color={lightColors.textMuted}
                    fontSize={11}
                    fontWeight="700"
                    textTransform="uppercase"
                    letterSpacing={0.6}
                  >
                    KPI Photo Evidence{requiresImages ? ' *' : ' (Optional)'}
                  </Text>
                  {requiresImages ? (
                    <Text
                      color={
                        images.length >= requiredCount
                          ? '#059669'
                          : lightColors.accent
                      }
                      fontSize={11}
                      fontWeight="700"
                    >
                      {images.length}/{requiredCount} required
                    </Text>
                  ) : null}
                </XStack>

                <Text color="#8C857B" fontSize={12}>
                  {task.kpi_template_title
                    ? `Linked KPI: ${task.kpi_template_title}. `
                    : ''}
                  Uploaded photos will auto-submit to your KPI task.
                </Text>

                {/* Camera & Gallery Buttons */}
                <XStack gap={10}>
                  <TouchableOpacity
                    style={styles.mediaBtn}
                    onPress={() => handleSelectPhoto(true)}
                    disabled={compressing || submitting}
                    activeOpacity={0.8}
                  >
                    <Camera size={17} color={lightColors.primary} />
                    <Text
                      color={lightColors.textPrimary}
                      fontSize={13}
                      fontWeight="700"
                    >
                      Camera
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.mediaBtn}
                    onPress={() => handleSelectPhoto(false)}
                    disabled={compressing || submitting}
                    activeOpacity={0.8}
                  >
                    <ImageIcon size={17} color={lightColors.primary} />
                    <Text
                      color={lightColors.textPrimary}
                      fontSize={13}
                      fontWeight="700"
                    >
                      Gallery
                    </Text>
                  </TouchableOpacity>
                </XStack>

                {compressing ? (
                  <XStack items="center" gap={8} py={4}>
                    <ActivityIndicator size="small" color={lightColors.primary} />
                    <Text color={lightColors.textMuted} fontSize={12}>
                      Optimizing photo...
                    </Text>
                  </XStack>
                ) : null}

                {/* Thumbnail Strip */}
                {images.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.thumbRow}
                  >
                    {images.map((img, idx) => (
                      <View key={`${img.uri}-${idx}`} style={styles.thumbWrap}>
                        <Image
                          source={{ uri: img.uri }}
                          style={styles.thumbImg}
                        />
                        <TouchableOpacity
                          style={styles.thumbRemove}
                          onPress={() => handleRemovePhoto(idx)}
                          hitSlop={6}
                        >
                          <X size={12} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}
              </YStack>
            ) : null}

            {/* Completion Note */}
            <YStack gap={6} mb={14}>
              <Text
                color={lightColors.textMuted}
                fontSize={11}
                fontWeight="700"
                textTransform="uppercase"
                letterSpacing={0.6}
              >
                Note{remarkRequired ? ' *' : ''}
              </Text>
              <TextInput
                style={styles.noteInput}
                placeholder={
                  isDirectClose
                    ? 'Add completion note (optional)...'
                    : `Add note for ${task.requester_name || 'task requester'}...`
                }
                placeholderTextColor={lightColors.placeholder}
                value={note}
                onChangeText={setNote}
                multiline
                numberOfLines={3}
                editable={!submitting}
              />
            </YStack>

            {!isDirectClose ? (
              <Text color="#8C857B" fontSize={12} mb={12}>
                A close request with status &quot;Success&quot; will be sent to{' '}
                {task.requester_name || 'the task requester'} for approval.
              </Text>
            ) : null}
          </ScrollView>

          {/* Footer Submit */}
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
                label={isDirectClose ? 'Complete Task' : 'Send Close Request'}
                variant="primary"
                loading={submitting}
                disabled={
                  compressing ||
                  (requiresImages && images.length < requiredCount)
                }
                onPress={handleConfirm}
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
    maxHeight: '86%',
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
  scrollBody: {
    paddingBottom: 8,
  },
  mediaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingVertical: 12,
  },
  thumbRow: {
    gap: 10,
    paddingTop: 6,
  },
  thumbWrap: {
    position: 'relative',
  },
  thumbImg: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: lightColors.inputBg,
  },
  thumbRemove: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#1C1917',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: lightColors.textPrimary,
    textAlignVertical: 'top',
    minHeight: 86,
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
