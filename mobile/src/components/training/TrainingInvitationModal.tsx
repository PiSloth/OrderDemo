import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, XStack, YStack } from 'tamagui';
import { AlertTriangle } from '@tamagui/lucide-icons-2/icons/AlertTriangle';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { ExternalLink } from '@tamagui/lucide-icons-2/icons/ExternalLink';
import { History } from '@tamagui/lucide-icons-2/icons/History';
import { MapPin } from '@tamagui/lucide-icons-2/icons/MapPin';
import { User } from '@tamagui/lucide-icons-2/icons/User';
import { Video } from '@tamagui/lucide-icons-2/icons/Video';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { trainingService } from '../../services/trainingService';
import { getApiErrorMessage, resolveWebUrl } from '../../services/api';
import { lightColors } from '../../theme';
import { TrainingInvitationDetail } from '../../types';

interface TrainingInvitationModalProps {
  visible: boolean;
  token: string | null;
  onClose: () => void;
}

const STATUS_BADGE_STYLES: Record<
  string,
  { bg: string; border: string; text: string }
> = {
  PENDING: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
  OPEN: { bg: '#F0F9FF', border: '#BAE6FD', text: '#0369A1' },
  IN_PROGRESS: { bg: '#EEF2FF', border: '#C7D2FE', text: '#4338CA' },
  COMPLETED: { bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46' },
  CANCELLED: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' },
};

function formatDateWithWeekday(dateStr?: string | null): string {
  if (!dateStr) return 'TBD';
  const parts = String(dateStr).substring(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(dateStr);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTime12h(timeStr?: string | null): string {
  if (!timeStr) return 'TBD';
  const match = String(timeStr).match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(timeStr);
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${suffix}`;
}

export const TrainingInvitationModal: React.FC<TrainingInvitationModalProps> = ({
  visible,
  token,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [invitation, setInvitation] = useState<TrainingInvitationDetail | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInvitation = useCallback(async (inviteToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const detail = await trainingService.fetchInvitation(inviteToken);
      setInvitation(detail);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load training invitation.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible && token) {
      loadInvitation(token);
    } else if (!visible) {
      setInvitation(null);
      setError(null);
    }
  }, [visible, token, loadInvitation]);

  const scheduleRows = useMemo(() => {
    if (!invitation) return [];
    if (
      Array.isArray(invitation.schedule_slots) &&
      invitation.schedule_slots.length > 0
    ) {
      return invitation.schedule_slots;
    }
    if (invitation.start_date || invitation.scheduled_at) {
      const dateStr = invitation.start_date
        ? invitation.start_date
        : invitation.scheduled_at?.substring(0, 10) || '';
      const timeStr = invitation.scheduled_at
        ? invitation.scheduled_at.substring(11, 16)
        : '';
      return [
        {
          id: 'default_slot',
          date: dateStr,
          time: timeStr,
          trainer_name: invitation.trainer?.name || null,
          status: invitation.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
          notes: 'Day 1',
        },
      ];
    }
    return [];
  }, [invitation]);

  const scheduleSummary = useMemo(() => {
    if (!invitation?.start_date) return 'To Be Announced';
    const start = invitation.start_date;
    const end = invitation.end_date;
    const days = invitation.duration_days || scheduleRows.length || 1;
    const range =
      end && end !== start
        ? `${formatDateWithWeekday(start)} — ${formatDateWithWeekday(end)}`
        : formatDateWithWeekday(start);
    return `${range} · ${days} day${days > 1 ? 's' : ''}`;
  }, [invitation, scheduleRows.length]);

  const handleOpenMeeting = async (link?: string | null) => {
    const url = resolveWebUrl(link);
    if (!url) {
      Alert.alert('Unavailable', 'No valid meeting link is available.');
      return;
    }
    try {
      const ok = await Linking.canOpenURL(url);
      if (!ok) {
        Alert.alert('Cannot Open Link', 'Unable to open this meeting link.');
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert('Error', 'Failed to open meeting link.');
    }
  };

  const isOnline = invitation?.channel === 'online';
  const isGround = invitation?.channel === 'ground';
  const isCancelled = invitation?.status === 'CANCELLED';
  const training = invitation?.training || null;
  const documents = Array.isArray(training?.documents) ? training.documents : [];
  const hasOverview = Boolean(training?.description) || documents.length > 0;
  const statusStyle =
    STATUS_BADGE_STYLES[invitation?.status || 'PENDING'] ||
    STATUS_BADGE_STYLES.PENDING;
  const placeLabel =
    isGround && (invitation?.place?.full_label || invitation?.place?.name)
      ? invitation?.place?.full_label || invitation?.place?.name || ''
      : '';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(insets.top, 10),
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        {/* Modal Top Toolbar */}
        <XStack
          items="center"
          justify="space-between"
          px={16}
          py={12}
          borderBottomWidth={1}
          borderBottomColor="#E6DFCE"
          bg="#FAF7EF"
        >
          <XStack items="center" gap={8} flex={1} pr={10}>
            <View style={styles.toolbarIcon}>
              <Calendar size={16} color="#6D28D9" />
            </View>
            <YStack flex={1}>
              <Text fontSize={14} fontWeight="800" color="#0F172A">
                Training Invitation
              </Text>
              {invitation?.session_code ? (
                <Text fontSize={11} fontWeight="600" color="#78716C">
                  {invitation.session_code}
                </Text>
              ) : null}
            </YStack>
          </XStack>

          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            activeOpacity={0.75}
            accessibilityLabel="Close invitation"
          >
            <X size={18} color={lightColors.textSecondary} />
          </TouchableOpacity>
        </XStack>

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color="#6D28D9" />
            <Text fontSize={13} color="#78716C" mt={10}>
              Loading invitation...
            </Text>
          </View>
        ) : error ? (
          <View style={styles.centered}>
            <View style={styles.errorBox}>
              <AlertTriangle size={26} color="#BE123C" />
              <Text fontSize={14.5} fontWeight="800" color="#0F172A" mt={8}>
                Could not load invitation
              </Text>
              <Text
                fontSize={12}
                color="#57534E"
                text="center"
                mt={4}
                lineHeight={18}
              >
                {error}
              </Text>
              {token ? (
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={() => loadInvitation(token)}
                  activeOpacity={0.8}
                >
                  <Text fontSize={12.5} fontWeight="700" color="#FFFFFF">
                    Retry
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : invitation ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Warm-Ivory Invitation Sheet */}
            <View style={styles.sheet}>
              {/* Header */}
              <View style={styles.sheetHeader}>
                <Text style={styles.eyebrow}>OFFICIAL TRAINING INVITATION</Text>

                <XStack items="center" flexWrap="wrap" gap={6} mt={8}>
                  {invitation.session_code ? (
                    <View style={styles.sessionCodeBadge}>
                      <Text fontSize={10.5} fontWeight="700" color="#44403C">
                        {invitation.session_code}
                      </Text>
                    </View>
                  ) : null}

                  {invitation.parent_session ? (
                    <View style={styles.remedialBadge}>
                      <History size={11} color="#6D28D9" />
                      <Text fontSize={10} fontWeight="800" color="#6D28D9">
                        Remedial · {invitation.parent_session.session_code}
                      </Text>
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: statusStyle.bg,
                        borderColor: statusStyle.border,
                      },
                    ]}
                  >
                    <Text
                      fontSize={10}
                      fontWeight="800"
                      color={statusStyle.text as `#${string}`}
                    >
                      {invitation.status || 'PENDING'}
                    </Text>
                  </View>

                  {invitation.is_approved ? (
                    <View style={styles.approvedBadge}>
                      <Text fontSize={10} fontWeight="800" color="#065F46">
                        APPROVED
                      </Text>
                    </View>
                  ) : null}
                </XStack>

                <Text
                  fontSize={21}
                  fontWeight="800"
                  color="#0F172A"
                  mt={10}
                  lineHeight={28}
                >
                  {invitation.title || training?.title || 'Training Session'}
                </Text>

                {isCancelled ? (
                  <View style={styles.cancelledBanner}>
                    <AlertTriangle size={16} color="#BE123C" />
                    <Text
                      fontSize={12}
                      color="#9F1239"
                      flex={1}
                      lineHeight={18}
                    >
                      This training session has been{' '}
                      <Text fontWeight="800">cancelled</Text>. Please check with
                      HR or your trainer for the rescheduled date.
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* 01 Session Details */}
              <View style={styles.section}>
                <XStack items="center" gap={8} mb={10}>
                  <View style={styles.stepNum}>
                    <Text fontSize={10} fontWeight="800" color="#FFFFFF">
                      01
                    </Text>
                  </View>
                  <Text fontSize={15} fontWeight="800" color="#0F172A">
                    Session Details
                  </Text>
                </XStack>

                <View style={styles.detailRows}>
                  {training ? (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Training Program</Text>
                      <XStack items="center" flexWrap="wrap" gap={6} mt={4}>
                        <View style={styles.codeBadge}>
                          <Text fontSize={10.5} fontWeight="800" color="#0369A1">
                            {training.code}
                          </Text>
                        </View>
                        <Text
                          fontSize={13.5}
                          fontWeight="700"
                          color="#1E293B"
                          shrink={1}
                        >
                          {training.title}
                        </Text>
                        {training.category_name ? (
                          <View style={styles.categoryPill}>
                            <Text fontSize={10.5} fontWeight="600" color="#57534E">
                              {training.category_name}
                            </Text>
                          </View>
                        ) : null}
                      </XStack>
                    </View>
                  ) : null}

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Date &amp; Duration</Text>
                    <XStack items="center" gap={6} mt={4}>
                      <Calendar size={14} color="#78716C" />
                      <Text
                        fontSize={13}
                        fontWeight="600"
                        color="#1E293B"
                        flex={1}
                      >
                        {scheduleSummary}
                      </Text>
                    </XStack>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Lead Trainer</Text>
                    <XStack items="center" gap={6} mt={4}>
                      <User size={14} color="#78716C" />
                      <Text fontSize={13} fontWeight="600" color="#1E293B">
                        {invitation.trainer?.name || 'To Be Assigned'}
                      </Text>
                    </XStack>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Channel &amp; Location</Text>
                    <View style={{ marginTop: 6 }}>
                      {isOnline ? (
                        <YStack gap={8}>
                          <XStack items="center" gap={8} flexWrap="wrap">
                            <View style={styles.onlineTag}>
                              <Video size={13} color="#075985" />
                              <Text
                                fontSize={11}
                                fontWeight="800"
                                color="#075985"
                              >
                                ONLINE
                              </Text>
                            </View>
                            {invitation.meeting_link ? (
                              <TouchableOpacity
                                style={styles.joinBtn}
                                activeOpacity={0.8}
                                onPress={() =>
                                  handleOpenMeeting(invitation.meeting_link)
                                }
                              >
                                <Text
                                  fontSize={12}
                                  fontWeight="700"
                                  color="#FFFFFF"
                                >
                                  Join Meeting
                                </Text>
                                <ExternalLink size={12} color="#FFFFFF" />
                              </TouchableOpacity>
                            ) : (
                              <Text fontSize={12.5} color="#78716C">
                                Meeting link to be announced
                              </Text>
                            )}
                          </XStack>
                          {invitation.meeting_link ? (
                            <Text
                              fontSize={11}
                              color="#78716C"
                              numberOfLines={2}
                            >
                              {invitation.meeting_link}
                            </Text>
                          ) : null}
                        </YStack>
                      ) : isGround ? (
                        <YStack gap={6}>
                          <View style={styles.groundTag}>
                            <MapPin size={13} color="#065F46" />
                            <Text
                              fontSize={11}
                              fontWeight="800"
                              color="#065F46"
                            >
                              ON-GROUND
                            </Text>
                          </View>
                          <Text fontSize={13} fontWeight="700" color="#1E293B">
                            {placeLabel ||
                              invitation.venue ||
                              'Physical venue to be announced'}
                          </Text>
                          {placeLabel && invitation.venue ? (
                            <Text fontSize={12} color="#78716C">
                              {invitation.venue}
                            </Text>
                          ) : null}
                        </YStack>
                      ) : (
                        <Text fontSize={13} color="#78716C">
                          To Be Announced
                        </Text>
                      )}
                    </View>
                  </View>

                  {training?.passing_score !== null &&
                  training?.passing_score !== undefined ? (
                    <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                      <Text style={styles.detailLabel}>
                        Assessment Pass Score
                      </Text>
                      <Text
                        fontSize={13.5}
                        fontWeight="800"
                        color="#1E293B"
                        mt={4}
                      >
                        {training.passing_score}%
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              {/* 02 Program Overview & References */}
              {hasOverview ? (
                <View style={styles.section}>
                  <XStack items="center" gap={8} mb={10}>
                    <View style={styles.stepNum}>
                      <Text fontSize={10} fontWeight="800" color="#FFFFFF">
                        02
                      </Text>
                    </View>
                    <Text fontSize={15} fontWeight="800" color="#0F172A">
                      Program Overview &amp; References
                    </Text>
                  </XStack>

                  {training?.description ? (
                    <Text fontSize={13} color="#334155" lineHeight={22}>
                      {training.description}
                    </Text>
                  ) : null}

                  {documents.length > 0 ? (
                    <YStack mt={training?.description ? 12 : 0} gap={4}>
                      <Text style={styles.detailLabel}>
                        REFERENCE STUDY DOCUMENTS
                      </Text>
                      <Text fontSize={13} color="#1E293B" lineHeight={22}>
                        {documents.map((d) => d.title).join('  /  ')}
                      </Text>
                    </YStack>
                  ) : null}
                </View>
              ) : null}

              {/* 03 Schedule & Timetable */}
              <View style={[styles.section, { borderBottomWidth: 0 }]}>
                <XStack items="center" gap={8} mb={10}>
                  <View style={styles.stepNum}>
                    <Text fontSize={10} fontWeight="800" color="#FFFFFF">
                      {hasOverview ? '03' : '02'}
                    </Text>
                  </View>
                  <Text fontSize={15} fontWeight="800" color="#0F172A">
                    Schedule &amp; Timetable
                  </Text>
                </XStack>

                {scheduleRows.length > 0 ? (
                  <View style={styles.timetableCard}>
                    {scheduleRows.map((slot, idx) => {
                      const isDone = slot.status === 'COMPLETED';
                      return (
                        <View
                          key={slot.id || idx}
                          style={[
                            styles.timetableRow,
                            idx < scheduleRows.length - 1 &&
                              styles.timetableRowBorder,
                          ]}
                        >
                          <XStack
                            items="flex-start"
                            justify="space-between"
                            gap={10}
                          >
                            <XStack items="flex-start" gap={10} flex={1}>
                              <View style={styles.dayBadge}>
                                <Text
                                  fontSize={10.5}
                                  fontWeight="800"
                                  color="#5B21B6"
                                >
                                  Day {idx + 1}
                                </Text>
                              </View>
                              <YStack flex={1} gap={2}>
                                <Text
                                  fontSize={13}
                                  fontWeight="800"
                                  color="#0F172A"
                                >
                                  {formatDateWithWeekday(slot.date)}
                                </Text>
                                <XStack items="center" gap={4}>
                                  <Clock size={12} color="#78716C" />
                                  <Text fontSize={11.5} color="#57534E">
                                    {formatTime12h(slot.time)}
                                  </Text>
                                </XStack>
                                <Text fontSize={11.5} color="#78716C">
                                  Trainer:{' '}
                                  <Text fontWeight="700" color="#334155">
                                    {slot.trainer_name ||
                                      invitation.trainer?.name ||
                                      'To Be Assigned'}
                                  </Text>
                                </Text>
                                {slot.notes &&
                                slot.notes !== `Day ${idx + 1}` ? (
                                  <Text
                                    fontSize={11.5}
                                    color="#57534E"
                                    lineHeight={17}
                                  >
                                    {slot.notes}
                                  </Text>
                                ) : null}
                              </YStack>
                            </XStack>

                            <View
                              style={[
                                styles.slotStatusBadge,
                                isDone
                                  ? styles.slotStatusDone
                                  : styles.slotStatusPending,
                              ]}
                            >
                              <Text
                                fontSize={9.5}
                                fontWeight="800"
                                color={isDone ? '#065F46' : '#92400E'}
                              >
                                {slot.status || 'PENDING'}
                              </Text>
                            </View>
                          </XStack>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.emptySchedule}>
                    <Text fontSize={12} color="#78716C" text="center">
                      Schedule dates and times will be announced soon.
                    </Text>
                  </View>
                )}
              </View>

              {/* Footer */}
              <View style={styles.sheetFooter}>
                <Text fontSize={11.5} color="#78716C" lineHeight={18}>
                  Please arrive at the venue or join the online meeting link{' '}
                  <Text fontWeight="800" color="#334155">
                    10 minutes early
                  </Text>
                  . If you have any questions regarding this training session,
                  please contact the HR team or your assigned trainer.
                </Text>
              </View>
            </View>
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F1E6',
  },
  toolbarIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#EDE9FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EFE9DA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  errorBox: {
    width: '100%',
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
  },
  retryBtn: {
    marginTop: 14,
    backgroundColor: '#6D28D9',
    borderRadius: 9,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 16,
    paddingBottom: 32,
  },
  sheet: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 20,
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  sheetHeader: {
    borderBottomWidth: 1,
    borderBottomColor: '#EAE3D2',
    paddingBottom: 16,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1,
    color: '#7C3AED',
  },
  sessionCodeBadge: {
    backgroundColor: '#F2EDE0',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  remedialBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  approvedBadge: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 12,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 10,
    padding: 12,
  },
  section: {
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#EFECE3',
  },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#6D28D9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailRows: {
    gap: 2,
  },
  detailRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE6',
  },
  detailLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#78716C',
    letterSpacing: 0.3,
  },
  codeBadge: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  categoryPill: {
    backgroundColor: '#F2EDE0',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  onlineTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#7DD3FC',
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  groundTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  joinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0284C7',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  timetableCard: {
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 12,
    backgroundColor: '#FAF7EF',
    overflow: 'hidden',
  },
  timetableRow: {
    padding: 12,
  },
  timetableRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#E6DFCE',
  },
  dayBadge: {
    backgroundColor: '#EDE9FE',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 52,
    alignItems: 'center',
  },
  slotStatusBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  slotStatusDone: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  slotStatusPending: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  emptySchedule: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#DDD5C3',
    backgroundColor: '#FAF7EF',
    borderRadius: 12,
    padding: 16,
  },
  sheetFooter: {
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#EAE3D2',
  },
});
