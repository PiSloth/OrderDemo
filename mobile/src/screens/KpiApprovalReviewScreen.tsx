import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { ArrowLeft } from '@tamagui/lucide-icons-2/icons/ArrowLeft';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { ChevronLeft } from '@tamagui/lucide-icons-2/icons/ChevronLeft';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { taskService } from '../services/taskService';
import { getApiErrorMessage } from '../services/api';
import { lightColors } from '../theme';
import { KpiApprovalItem } from '../types';

interface KpiApprovalReviewScreenProps {
  item: KpiApprovalItem;
  onBack: () => void;
  onDecisionSuccess: () => void;
  onQueueUpdated?: () => void;
}

export const KpiApprovalReviewScreen: React.FC<KpiApprovalReviewScreenProps> = ({
  item: initialItem,
  onBack,
  onDecisionSuccess,
  onQueueUpdated,
}) => {
  const [item, setItem] = useState<KpiApprovalItem>(initialItem);
  const [remainingCount, setRemainingCount] = useState<number | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [remark, setRemark] = useState('');
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [deciding, setDeciding] = useState<'approved' | 'rejected' | null>(null);
  const [remarkFocused, setRemarkFocused] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (remarkFocused) {
        setTimeout(() => {
          scrollRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    });
    return () => sub.remove();
  }, [remarkFocused]);

  useEffect(() => {
    setItem(initialItem);
    setRemark('');
    setPreviewIndex(null);
  }, [initialItem]);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = setTimeout(() => setStatusBanner(null), 3200);
    return () => clearTimeout(timer);
  }, [statusBanner]);

  const images = item.images || [];

  const handleDecision = (decision: 'approved' | 'rejected') => {
    const trimmed = remark.trim();

    if (decision === 'rejected' && !trimmed) {
      Alert.alert(
        'Remark Required',
        'Please enter a rejection reason so the employee knows what to fix and resubmit.'
      );
      return;
    }

    const title = decision === 'approved' ? 'Approve KPI' : 'Reject KPI';
    const message =
      decision === 'approved'
        ? `Approve "${item.title}" submitted by ${item.submitter_name}?`
        : `Reject "${item.title}" and return it to ${item.submitter_name} for resubmission?`;

    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: decision === 'approved' ? 'Approve' : 'Reject',
        style: decision === 'rejected' ? 'destructive' : 'default',
        onPress: async () => {
          setDeciding(decision);
          try {
            const res = await taskService.decideApproval(
              item.step_id,
              decision,
              trimmed
            );

            onQueueUpdated?.();

            // Check if there are more pending approvals to review immediately
            try {
              const queueRes = await taskService.listApprovals();
              const nextItems = (queueRes.data || []).filter(
                (q) => q.step_id !== item.step_id
              );

              if (nextItems.length > 0) {
                setItem(nextItems[0]);
                setRemainingCount(nextItems.length);
                setRemark('');
                setPreviewIndex(null);
                setStatusBanner(
                  `${decision === 'approved' ? 'Approved' : 'Rejected'} · ${
                    nextItems.length
                  } remaining`
                );
                scrollRef.current?.scrollTo({ y: 0, animated: true });
                return;
              }
            } catch {
              // If fetching next queue fails, fall back to closing cleanly
            }

            Alert.alert(
              decision === 'approved' ? 'Approved' : 'Rejected',
              `${res.message}\n\nAll pending approvals have been reviewed.`,
              [{ text: 'OK', onPress: onDecisionSuccess }]
            );
          } catch (err) {
            Alert.alert(
              'Action Failed',
              getApiErrorMessage(err, 'Could not process approval decision.')
            );
          } finally {
            setDeciding(null);
          }
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {statusBanner ? (
          <View style={styles.statusBanner}>
            <Check size={14} color="#059669" />
            <Text color="#065F46" fontSize={12} fontWeight="700" flex={1}>
              {statusBanner}
            </Text>
          </View>
        ) : null}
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
                Review KPI
              </Text>
              <Text color="#8C857B" fontSize={12} numberOfLines={1}>
                {item.group_name} · {String(item.period_type).replace(/_/g, ' ')}
              </Text>
            </YStack>
          </XStack>

          <View style={styles.stepPill}>
            <Text color="#92400E" fontSize={11} fontWeight="700">
              {remainingCount !== null
                ? `${item.role_label} · ${remainingCount} left`
                : item.role_label}
            </Text>
          </View>
        </XStack>

        {/* Soft Submission Summary Box */}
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
            {item.title}
          </Text>

          {item.description ? (
            <Text color={lightColors.textSecondary} fontSize={13} lineHeight={19}>
              {item.description}
            </Text>
          ) : null}

          <XStack items="center" gap={12} flexWrap="wrap" pt={2}>
            <Text color="#8C857B" fontSize={12} fontWeight="700">
              By: {item.submitter_name}
            </Text>
            <XStack items="center" gap={4}>
              <Clock size={12} color="#8C857B" />
              <Text color="#8C857B" fontSize={12} fontWeight="600">
                Submitted: {item.submitted_label || 'Just now'}
              </Text>
            </XStack>
            <Text color="#8C857B" fontSize={12} fontWeight="600">
              Due: {item.due_label}
            </Text>
            {item.is_late ? (
              <View style={styles.lateBadge}>
                <Text color="#BE123C" fontSize={10} fontWeight="800">
                  LATE
                </Text>
              </View>
            ) : null}
          </XStack>

          {item.employee_remark ? (
            <View style={styles.employeeRemarkBox}>
              <Text color={lightColors.textPrimary} fontSize={13} lineHeight={19}>
                <Text color="#8C857B" fontSize={12} fontWeight="700">
                  Employee note:{' '}
                </Text>
                {item.employee_remark}
              </Text>
            </View>
          ) : null}
        </YStack>

        {/* Section 1: Submitted Evidence Photos */}
        <YStack mb={22} gap={10}>
          <View style={styles.sectionHeader}>
            <XStack items="center" gap={6}>
              <Text
                color={lightColors.textPrimary}
                fontSize={14}
                fontWeight="700"
              >
                Submitted Photos
              </Text>
              <Text color="#9A9389" fontSize={12} fontWeight="600">
                {images.length}
              </Text>
            </XStack>
            {images.length > 0 ? (
              <Text color="#9A9389" fontSize={11} fontWeight="600">
                Tap to inspect
              </Text>
            ) : null}
          </View>

          {images.length === 0 ? (
            <YStack bg="#F6F3EC" rounded={10} px={14} py={14} items="center">
              <Text color="#8C857B" fontSize={13}>
                No photos attached to this submission.
              </Text>
            </YStack>
          ) : (
            <View style={styles.galleryGrid}>
              {images.map((img, idx) => (
                <TouchableOpacity
                  key={img.id}
                  style={styles.galleryTile}
                  onPress={() => setPreviewIndex(idx)}
                  activeOpacity={0.85}
                >
                  {img.image_url ? (
                    <Image
                      source={{ uri: img.image_url }}
                      style={styles.photoPreview}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={styles.missingPhoto}>
                      <Text color="#9A9389" fontSize={11}>
                        No image
                      </Text>
                    </View>
                  )}
                  <View style={styles.galleryCaptionBar}>
                    <Text
                      color="#FFFFFF"
                      fontSize={10}
                      fontWeight="700"
                      numberOfLines={1}
                    >
                      {img.title || `Photo ${idx + 1}`}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </YStack>

        {/* Section 2: Approver Decision Remark */}
        <YStack mb={16} gap={10}>
          <View style={styles.sectionHeader}>
            <Text
              color={lightColors.textPrimary}
              fontSize={14}
              fontWeight="700"
            >
              Approver Remark
            </Text>
            <Text color="#9A9389" fontSize={11} fontWeight="600">
              Required if rejecting
            </Text>
          </View>

          <TextInput
            style={styles.textArea}
            placeholder="Add approval note or rejection reason..."
            placeholderTextColor={lightColors.placeholder}
            value={remark}
            onChangeText={setRemark}
            onFocus={() => {
              setRemarkFocused(true);
              setTimeout(() => {
                scrollRef.current?.scrollToEnd({ animated: true });
              }, 120);
            }}
            onBlur={() => setRemarkFocused(false)}
            multiline
            numberOfLines={4}
            editable={deciding === null}
          />
        </YStack>
      </ScrollView>

      {/* Frozen Bottom Approve / Reject Footer */}
      <View style={styles.stickyFooter}>
        <XStack gap={10}>
          <TouchableOpacity
            style={[
              styles.decisionBtn,
              styles.rejectBtn,
              deciding !== null && styles.btnDisabled,
            ]}
            onPress={() => handleDecision('rejected')}
            disabled={deciding !== null}
            activeOpacity={0.8}
          >
            {deciding === 'rejected' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <X size={16} color="#FFFFFF" />
                <Text color="#FFFFFF" fontSize={15} fontWeight="700">
                  Reject
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.decisionBtn,
              styles.approveBtn,
              deciding !== null && styles.btnDisabled,
            ]}
            onPress={() => handleDecision('approved')}
            disabled={deciding !== null}
            activeOpacity={0.8}
          >
            {deciding === 'approved' ? (
              <ActivityIndicator size="small" color={lightColors.textOnPrimary} />
            ) : (
              <>
                <Check size={16} color={lightColors.textOnPrimary} />
                <Text
                  color={lightColors.textOnPrimary}
                  fontSize={15}
                  fontWeight="700"
                >
                  Approve
                </Text>
              </>
            )}
          </TouchableOpacity>
        </XStack>
      </View>

      {/* Full-Screen Submitted Photo Preview Lightbox */}
      <Modal
        visible={previewIndex !== null && Boolean(images[previewIndex])}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewIndex(null)}
      >
        <View style={styles.previewOverlay}>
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
                    {item.submitter_name}
                  </Text>
                </YStack>
                <TouchableOpacity
                  style={styles.previewCloseBtn}
                  onPress={() => setPreviewIndex(null)}
                  activeOpacity={0.8}
                >
                  <X size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </XStack>

              <View style={styles.previewImageWrap}>
                {images[previewIndex].image_url ? (
                  <Image
                    source={{ uri: images[previewIndex].image_url as string }}
                    style={styles.previewFullImage}
                    resizeMode="contain"
                  />
                ) : null}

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

              <YStack style={styles.previewCaptionSheet} gap={6}>
                <Text color="#FFFFFF" fontSize={15} fontWeight="700">
                  {images[previewIndex].title || `Photo ${previewIndex + 1}`}
                </Text>
                {images[previewIndex].remark ? (
                  <Text color="#CBD5E1" fontSize={13} lineHeight={19}>
                    {images[previewIndex].remark}
                  </Text>
                ) : (
                  <Text color="#94A3B8" fontSize={12}>
                    No photo remark provided.
                  </Text>
                )}
              </YStack>
            </>
          ) : null}
        </View>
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
    paddingBottom: 32,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 14,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  lateBadge: {
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  employeeRemarkBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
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
  photoPreview: {
    width: '100%',
    height: '100%',
  },
  missingPhoto: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
  textArea: {
    backgroundColor: lightColors.inputBg,
    borderRadius: 10,
    padding: 14,
    color: lightColors.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
    minHeight: 104,
  },
  stickyFooter: {
    backgroundColor: lightColors.background,
    borderTopWidth: 1,
    borderTopColor: '#E8E3D8',
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 18,
  },
  decisionBtn: {
    flex: 1,
    height: 50,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  rejectBtn: {
    backgroundColor: '#E11D48',
  },
  approveBtn: {
    backgroundColor: lightColors.primary,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  previewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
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
    paddingBottom: 32,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
});
