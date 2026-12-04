import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Text, XStack, YStack } from 'tamagui';
import { ArrowLeft } from '@tamagui/lucide-icons-2/icons/ArrowLeft';
import { Camera } from '@tamagui/lucide-icons-2/icons/Camera';
import { ChevronLeft } from '@tamagui/lucide-icons-2/icons/ChevronLeft';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { Image as ImageIcon } from '@tamagui/lucide-icons-2/icons/Image';
import { Trash2 } from '@tamagui/lucide-icons-2/icons/Trash2';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { SubmissionPhotoItem, taskService } from '../services/taskService';
import { getApiErrorMessage } from '../services/api';
import { autoSizeAndCompressPhoto } from '../services/imageCompressor';
import { AppButton } from '../components/ui';
import { lightColors } from '../theme';
import { TaskInstance } from '../types';

interface TaskSubmitScreenProps {
  task: TaskInstance;
  onBack: () => void;
  onSubmitSuccess: () => void;
}

function getStatusTag(task: TaskInstance) {
  if (task.is_waiting_approval) {
    return { label: 'Waiting Approval', color: '#92400E', bg: '#FEF3C7' } as const;
  }
  if (task.is_rejected) {
    return { label: 'Rejected', color: '#C2410C', bg: '#FFEDD5' } as const;
  }
  if (task.is_overdue) {
    return { label: 'Overdue', color: '#BE123C', bg: '#FFE4E6' } as const;
  }
  if (task.is_due_today) {
    return { label: 'Due Today', color: '#92400E', bg: '#FEF3C7' } as const;
  }
  return { label: 'Open', color: '#0369A1', bg: '#E0F2FE' } as const;
}

export const TaskSubmitScreen: React.FC<TaskSubmitScreenProps> = ({
  task,
  onBack,
  onSubmitSuccess,
}) => {
  const [remark, setRemark] = useState('');
  const [images, setImages] = useState<SubmissionPhotoItem[]>([]);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const template = task.template;
  const requiresImages = Boolean(template?.requires_images);
  const requiredImageCount = requiresImages
    ? Math.max(1, task.required_image_count ?? template?.min_images ?? 1)
    : 0;
  const maxImageCount =
    task.required_image_count !== null && task.required_image_count !== undefined
      ? task.required_image_count
      : template?.max_images ?? null;
  const photoRemarkRequired = Boolean(template?.image_remark_required);
  const displayTitle = template?.title || task.title || 'Assigned KPI Task';
  const groupName = template?.group_name || 'KPI';
  const periodLabel = String(task.period_type || 'task').replace(/_/g, ' ');
  const statusTag = getStatusTag(task);
  const rejectionNote = task.latest_rejection_reason || task.failure_reason;

  const handleSelectPhoto = async (useCamera: boolean) => {
    try {
      const remainingSlots =
        maxImageCount !== null
          ? Math.max(0, maxImageCount - images.length)
          : null;

      if (remainingSlots !== null && remainingSlots <= 0) {
        Alert.alert(
          'Photo Limit Reached',
          `This task allows a maximum of ${maxImageCount} photo(s).`
        );
        return;
      }

      let result: ImagePicker.ImagePickerResult;

      if (useCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert(
            'Permission Required',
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
          selectionLimit: remainingSlots ?? 0,
          quality: 1,
        });
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const assetsToProcess =
          remainingSlots !== null
            ? result.assets.slice(0, remainingSlots)
            : result.assets;

        if (
          remainingSlots !== null &&
          result.assets.length > remainingSlots
        ) {
          Alert.alert(
            'Photo Limit Applied',
            `Only the first ${remainingSlots} photo(s) were added (maximum ${maxImageCount}).`
          );
        }

        setCompressing(true);

        const compressedItems: SubmissionPhotoItem[] = [];
        for (const asset of assetsToProcess) {
          const compressed = await autoSizeAndCompressPhoto(asset.uri);
          compressedItems.push({
            ...compressed,
            title: '',
            remark: '',
          });
        }

        setImages((prev) => [...prev, ...compressedItems]);
      }
    } catch {
      Alert.alert('Error', 'Failed to process evidence photo.');
    } finally {
      setCompressing(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    setImages((prev) => {
      const next = prev.filter((_, i) => i !== index);
      setPreviewIndex((current) => {
        if (current === null) return null;
        if (next.length === 0) return null;
        if (current === index) return Math.min(index, next.length - 1);
        if (current > index) return current - 1;
        return current;
      });
      return next;
    });
  };

  const handleUpdatePhotoField = (
    index: number,
    field: 'title' | 'remark',
    value: string
  ) => {
    setImages((prev) =>
      prev.map((img, i) => (i === index ? { ...img, [field]: value } : img))
    );
  };

  const handleSubmitTask = async () => {
    if (requiresImages && images.length < requiredImageCount) {
      Alert.alert(
        'Evidence Missing',
        `This task requires at least ${requiredImageCount} evidence photo(s).`
      );
      return;
    }

    if (maxImageCount !== null && images.length > maxImageCount) {
      Alert.alert(
        'Too Many Photos',
        `This task allows a maximum of ${maxImageCount} photo(s).`
      );
      return;
    }

    if (requiresImages) {
      const missingTitleIdx = images.findIndex((img) => !(img.title || '').trim());
      if (missingTitleIdx !== -1) {
        setPreviewIndex(missingTitleIdx);
        Alert.alert(
          'Photo Label Required',
          `Please enter a label/title for Photo ${missingTitleIdx + 1}.`
        );
        return;
      }
    }

    if (photoRemarkRequired && images.length > 0) {
      const missingRemarkIdx = images.findIndex(
        (img) => !(img.remark || '').trim()
      );
      if (missingRemarkIdx !== -1) {
        setPreviewIndex(missingRemarkIdx);
        Alert.alert(
          'Photo Remark Required',
          `Please enter a remark for Photo ${missingRemarkIdx + 1}.`
        );
        return;
      }
    } else if (photoRemarkRequired && !remark.trim()) {
      Alert.alert(
        'Remark Required',
        'Please enter execution remarks before submitting this task.'
      );
      return;
    }

    setSubmitting(true);

    try {
      await taskService.submit(task.id, { remark: remark.trim(), images });

      Alert.alert(
        'Submitted',
        'Task submitted successfully and sent for approval.',
        [{ text: 'OK', onPress: onSubmitSuccess }]
      );
    } catch (error) {
      const msg = getApiErrorMessage(
        error,
        'Failed to submit task. Please try again.'
      );
      Alert.alert('Submission Error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Minimalist Things-style Header */}
        <XStack items="center" justify="space-between" mb={16} gap={12}>
          <XStack items="center" gap={12} flex={1}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onBack}
              activeOpacity={0.75}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <ArrowLeft size={18} color={lightColors.textPrimary} />
            </TouchableOpacity>
            <YStack flex={1} gap={1}>
              <Text
                color={lightColors.textPrimary}
                fontSize={24}
                fontWeight="800"
                letterSpacing={-0.4}
              >
                {task.is_waiting_approval ? 'Resubmit KPI' : 'Submit KPI'}
              </Text>
              <Text color="#8C857B" fontSize={12} numberOfLines={1}>
                {groupName} · {periodLabel}
              </Text>
            </YStack>
          </XStack>

          <View style={[styles.statusPill, { backgroundColor: statusTag.bg }]}>
            <Text color={statusTag.color} fontSize={11} fontWeight="700">
              {statusTag.label}
            </Text>
          </View>
        </XStack>

        {/* Soft Task Summary Box (matches TodoDashboardScreen summary box) */}
        <YStack
          bg={lightColors.inputBg}
          rounded={12}
          px={14}
          py={13}
          mb={22}
          gap={8}
        >
          <Text
            color={lightColors.textPrimary}
            fontSize={16}
            fontWeight="700"
            lineHeight={22}
          >
            {displayTitle}
          </Text>

          {template?.description ? (
            <Text color={lightColors.textSecondary} fontSize={13} lineHeight={19}>
              {template.description}
            </Text>
          ) : null}

          {template?.guideline ? (
            <Text color="#8C857B" fontSize={12} lineHeight={18}>
              Guideline: {template.guideline}
            </Text>
          ) : null}

          <XStack items="center" gap={12} flexWrap="wrap" pt={2}>
            <XStack items="center" gap={4}>
              <Clock size={12} color="#8C857B" />
              <Text color="#8C857B" fontSize={12} fontWeight="600">
                Due: {task.due_label || 'No cutoff'}
              </Text>
            </XStack>

            <Text color="#8C857B" fontSize={12} fontWeight="600">
              Photos:{' '}
              {requiresImages ? `${requiredImageCount} required` : 'Optional'}
            </Text>

            {task.approvers?.first ? (
              <Text color="#8C857B" fontSize={12} fontWeight="600">
                Approver: {task.approvers.first}
              </Text>
            ) : null}
          </XStack>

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
        </YStack>

        {/* Section 1: Evidence Photos */}
        <YStack mb={22} gap={10}>
          <View style={styles.sectionHeader}>
            <XStack items="center" gap={6}>
              <Text
                color={lightColors.textPrimary}
                fontSize={14}
                fontWeight="700"
              >
                Evidence Photos
              </Text>
              {requiresImages ? (
                <Text
                  color={
                    images.length >= requiredImageCount ? '#059669' : '#BE123C'
                  }
                  fontSize={12}
                  fontWeight="700"
                >
                  {images.length}/{requiredImageCount}
                </Text>
              ) : (
                <Text color="#9A9389" fontSize={12} fontWeight="600">
                  {images.length} added
                </Text>
              )}
            </XStack>
            <Text color="#9A9389" fontSize={11} fontWeight="600">
              Auto-resized &lt; 800KB
            </Text>
          </View>

          {images.length === 0 && !compressing ? (
            <YStack
              bg="#F6F3EC"
              rounded={10}
              px={14}
              py={14}
              items="center"
              gap={3}
            >
              <Text color="#8C857B" fontSize={13} fontWeight="600">
                No photos attached yet
              </Text>
              <Text color="#9A9389" fontSize={11}>
                Tap the camera or gallery button at the bottom-right to upload.
              </Text>
            </YStack>
          ) : null}

          {compressing ? (
            <XStack
              items="center"
              gap={8}
              bg="#F6F3EC"
              rounded={10}
              px={12}
              py={9}
            >
              <ActivityIndicator size="small" color={lightColors.primary} />
              <Text color="#8C857B" fontSize={12} fontWeight="600">
                Optimizing photo resolution...
              </Text>
            </XStack>
          ) : null}

          {images.length > 0 ? (
            <YStack gap={8}>
              <View style={styles.galleryGrid}>
                {images.map((img, idx) => {
                  const hasLabel = Boolean((img.title || '').trim());
                  const hasRemark = Boolean((img.remark || '').trim());
                  const needsInfo =
                    (requiresImages && !hasLabel) ||
                    (photoRemarkRequired && !hasRemark);

                  return (
                    <View
                      key={`${img.uri}-${idx}`}
                      style={[
                        styles.galleryTile,
                        needsInfo && styles.galleryTileNeedsInfo,
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.galleryTileTap}
                        onPress={() => setPreviewIndex(idx)}
                        activeOpacity={0.85}
                      >
                        <Image
                          source={{ uri: img.uri }}
                          style={styles.photoPreview}
                          resizeMode="cover"
                        />
                        <View
                          style={[
                            styles.galleryCaptionBar,
                            needsInfo && styles.galleryCaptionBarAlert,
                          ]}
                        >
                          <Text
                            color="#FFFFFF"
                            fontSize={10}
                            fontWeight="700"
                            numberOfLines={1}
                          >
                            {hasLabel
                              ? img.title
                              : needsInfo
                              ? 'Tap to add label'
                              : `Photo ${idx + 1}`}
                          </Text>
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.galleryRemoveBadge}
                        onPress={() => handleRemovePhoto(idx)}
                        disabled={submitting}
                        activeOpacity={0.8}
                      >
                        <X size={11} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
              <Text color="#9A9389" fontSize={11}>
                Tap any photo to preview and edit its label & remark.
              </Text>
            </YStack>
          ) : null}
        </YStack>

        {/* Section 2: Remarks & Notes */}
        <YStack mb={16} gap={10}>
          <View style={styles.sectionHeader}>
            <Text
              color={lightColors.textPrimary}
              fontSize={14}
              fontWeight="700"
            >
              Remarks & Notes
              {template?.image_remark_required ? ' *' : ''}
            </Text>
            <Text color="#9A9389" fontSize={11} fontWeight="600">
              {template?.image_remark_required ? 'Required' : 'Optional'}
            </Text>
          </View>

          <TextInput
            style={styles.textArea}
            placeholder="Enter execution notes, remarks, or observations..."
            placeholderTextColor={lightColors.placeholder}
            value={remark}
            onChangeText={setRemark}
            multiline
            numberOfLines={4}
            editable={!submitting}
          />
        </YStack>
      </ScrollView>

      {/* Frozen Bottom Submit Footer */}
      <View style={styles.stickyFooter}>
        <AppButton
          label={
            task.is_waiting_approval
              ? 'Resubmit for Approval'
              : 'Submit for Approval'
          }
          variant="primary"
          onPress={handleSubmitTask}
          loading={submitting}
          disabled={submitting || compressing}
        />
      </View>

      {/* Bottom-Right Vertical Floating Photo Upload Buttons (Gallery & Camera) */}
      <View style={styles.fabStack} pointerEvents="box-none">
        <TouchableOpacity
          style={[
            styles.fabBtn,
            styles.fabGalleryBtn,
            (compressing || submitting) && styles.fabDisabled,
          ]}
          onPress={() => handleSelectPhoto(false)}
          disabled={compressing || submitting}
          activeOpacity={0.8}
          accessibilityLabel="Upload photos from gallery"
        >
          <ImageIcon size={21} color={lightColors.textPrimary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.fabBtn,
            styles.fabCameraBtn,
            (compressing || submitting) && styles.fabDisabled,
          ]}
          onPress={() => handleSelectPhoto(true)}
          disabled={compressing || submitting}
          activeOpacity={0.8}
          accessibilityLabel="Take photo with camera"
        >
          <Camera size={21} color={lightColors.textOnPrimary} />
        </TouchableOpacity>
      </View>

      {/* Full-Screen Image Preview & Label/Remark Editor */}
      <Modal
        visible={previewIndex !== null && Boolean(images[previewIndex])}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewIndex(null)}
      >
        <KeyboardAvoidingView
          style={styles.previewOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          {previewIndex !== null && images[previewIndex] ? (
            <>
              <XStack
                items="center"
                justify="space-between"
                px={20}
                pt={48}
                pb={12}
              >
                <YStack>
                  <Text color="#FFFFFF" fontSize={15} fontWeight="700">
                    Photo {previewIndex + 1} of {images.length}
                  </Text>
                  <Text color="#CBD5E1" fontSize={12}>
                    {images[previewIndex].width} × {images[previewIndex].height}
                  </Text>
                </YStack>
                <XStack items="center" gap={10}>
                  <TouchableOpacity
                    style={styles.previewDeleteIconBtn}
                    onPress={() => handleRemovePhoto(previewIndex)}
                    disabled={submitting}
                    activeOpacity={0.8}
                    accessibilityLabel="Remove photo"
                  >
                    <Trash2 size={17} color="#FCA5A5" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.previewCloseBtn}
                    onPress={() => setPreviewIndex(null)}
                    activeOpacity={0.8}
                    accessibilityLabel="Close preview"
                  >
                    <X size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </XStack>
              </XStack>

              <View style={styles.previewImageWrap}>
                <Image
                  source={{ uri: images[previewIndex].uri }}
                  style={styles.previewFullImage}
                  resizeMode="contain"
                />

                {images.length > 1 && previewIndex > 0 ? (
                  <TouchableOpacity
                    style={[styles.previewSideArrow, styles.previewSideArrowLeft]}
                    onPress={() =>
                      setPreviewIndex((i) => (i !== null && i > 0 ? i - 1 : i))
                    }
                    activeOpacity={0.8}
                  >
                    <ChevronLeft size={22} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}

                {images.length > 1 && previewIndex < images.length - 1 ? (
                  <TouchableOpacity
                    style={[
                      styles.previewSideArrow,
                      styles.previewSideArrowRight,
                    ]}
                    onPress={() =>
                      setPreviewIndex((i) =>
                        i !== null && i < images.length - 1 ? i + 1 : i
                      )
                    }
                    activeOpacity={0.8}
                  >
                    <ChevronRight size={22} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Bottom Label & Remark Editor Sheet */}
              <YStack style={styles.previewCaptionSheet} gap={10}>
                <YStack gap={6}>
                  <Text color="#E2E8F0" fontSize={12} fontWeight="700">
                    Photo Label / Action Title
                    {requiresImages ? ' *' : ''}
                  </Text>
                  <TextInput
                    style={styles.previewInput}
                    placeholder={
                      requiresImages
                        ? 'Enter photo label (required)...'
                        : 'Enter photo label (optional)...'
                    }
                    placeholderTextColor="#94A3B8"
                    value={images[previewIndex].title || ''}
                    onChangeText={(val) =>
                      handleUpdatePhotoField(previewIndex, 'title', val)
                    }
                    editable={!submitting}
                  />
                </YStack>

                <YStack gap={6}>
                  <Text color="#E2E8F0" fontSize={12} fontWeight="700">
                    Photo Remark
                    {photoRemarkRequired ? ' *' : ''}
                  </Text>
                  <TextInput
                    style={[styles.previewInput, styles.previewRemarkInput]}
                    placeholder={
                      photoRemarkRequired
                        ? 'Enter remark for this photo (required)...'
                        : 'Enter remark for this photo (optional)...'
                    }
                    placeholderTextColor="#94A3B8"
                    value={images[previewIndex].remark || ''}
                    onChangeText={(val) =>
                      handleUpdatePhotoField(previewIndex, 'remark', val)
                    }
                    multiline
                    numberOfLines={2}
                    editable={!submitting}
                  />
                </YStack>

                <XStack items="center" justify="space-between" pt={4} gap={10}>
                  {images.length > 1 && previewIndex < images.length - 1 ? (
                    <TouchableOpacity
                      style={styles.previewNextBtn}
                      onPress={() =>
                        setPreviewIndex((i) =>
                          i !== null && i < images.length - 1 ? i + 1 : i
                        )
                      }
                      activeOpacity={0.85}
                    >
                      <Text
                        color={lightColors.textOnPrimary}
                        fontSize={14}
                        fontWeight="700"
                      >
                        Next Photo ({previewIndex + 2}/{images.length})
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.previewNextBtn}
                      onPress={() => setPreviewIndex(null)}
                      activeOpacity={0.85}
                    >
                      <Text
                        color={lightColors.textOnPrimary}
                        fontSize={14}
                        fontWeight="700"
                      >
                        Done
                      </Text>
                    </TouchableOpacity>
                  )}
                </XStack>
              </YStack>
            </>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 140,
  },
  stickyFooter: {
    backgroundColor: lightColors.background,
    borderTopWidth: 1,
    borderTopColor: '#E8E3D8',
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 18,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  rejectionBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E8E3D8',
  },
  fabStack: {
    position: 'absolute',
    right: 20,
    bottom: 94,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  fabBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 5,
  },
  fabGalleryBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5DFD3',
  },
  fabCameraBtn: {
    backgroundColor: lightColors.primary,
  },
  fabDisabled: {
    opacity: 0.5,
  },
  galleryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  galleryTile: {
    position: 'relative',
    width: '31.5%',
    aspectRatio: 1,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: lightColors.inputBg,
    borderWidth: 1,
    borderColor: '#E8E3D8',
  },
  galleryTileNeedsInfo: {
    borderColor: '#F59E0B',
    borderWidth: 1.5,
  },
  galleryTileTap: {
    width: '100%',
    height: '100%',
  },
  galleryCaptionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(17, 24, 39, 0.72)',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  galleryCaptionBarAlert: {
    backgroundColor: 'rgba(180, 83, 9, 0.88)',
  },
  galleryRemoveBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(17, 24, 39, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreview: {
    width: '100%',
    height: '100%',
  },
  previewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
  },
  previewDeleteIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(225, 29, 72, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImageWrap: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  previewFullImage: {
    width: '100%',
    height: '100%',
  },
  previewSideArrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewSideArrowLeft: {
    left: 14,
  },
  previewSideArrowRight: {
    right: 14,
  },
  previewCaptionSheet: {
    backgroundColor: '#1E293B',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  previewInput: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14,
  },
  previewRemarkInput: {
    minHeight: 58,
    textAlignVertical: 'top',
  },
  previewNextBtn: {
    flex: 1,
    backgroundColor: lightColors.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePhotoBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: 'rgba(17, 24, 39, 0.78)',
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoMetaText: {
    position: 'absolute',
    bottom: 3,
    left: 4,
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '600',
    backgroundColor: 'rgba(17, 24, 39, 0.6)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  textArea: {
    backgroundColor: lightColors.inputBg,
    borderRadius: 10,
    padding: 14,
    color: lightColors.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
    minHeight: 110,
  },
});
