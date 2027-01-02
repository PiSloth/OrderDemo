import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, XStack, YStack } from 'tamagui';
import { AlertCircle } from '@tamagui/lucide-icons-2/icons/AlertCircle';
import { ArrowLeft } from '@tamagui/lucide-icons-2/icons/ArrowLeft';
import { Award } from '@tamagui/lucide-icons-2/icons/Award';
import { Camera } from '@tamagui/lucide-icons-2/icons/Camera';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { CheckCircle2 } from '@tamagui/lucide-icons-2/icons/CheckCircle2';
import { ChevronLeft } from '@tamagui/lucide-icons-2/icons/ChevronLeft';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { History } from '@tamagui/lucide-icons-2/icons/History';
import { Hourglass } from '@tamagui/lucide-icons-2/icons/Hourglass';
import { RotateCcw } from '@tamagui/lucide-icons-2/icons/RotateCcw';
import { Send } from '@tamagui/lucide-icons-2/icons/Send';
import { Timer } from '@tamagui/lucide-icons-2/icons/Timer';
import { Trash2 } from '@tamagui/lucide-icons-2/icons/Trash2';
import { Upload } from '@tamagui/lucide-icons-2/icons/Upload';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { XCircle } from '@tamagui/lucide-icons-2/icons/XCircle';
import { trainingService } from '../services/trainingService';
import { autoSizeAndCompressPhoto } from '../services/imageCompressor';
import { getApiErrorMessage, resolveMediaUrl } from '../services/api';
import {
  getAnswerAttachments,
  getAnswerText,
  getQuestionValidationError,
  isQuestionAnswerValid,
  meaningfulTextLength,
} from '../utils/trainingAnswerValidation';
import {
  SelectedTestTarget,
  TakeTestPayload,
  TrainingTestEvidencePhoto,
  TrainingTestQuestion,
} from '../types';

interface TakeTestScreenProps {
  target: SelectedTestTarget;
  userId?: number | null;
  onBack: () => void;
  onSubmitted: () => void;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  MULTI_SELECT: 'Multi-Select',
  TRUE_FALSE: 'True / False',
  MULTIPLE_CHOICE: 'Multiple Choice',
  SHORT_ANSWER: 'Short Answer',
  FILL_IN_BLANKS: 'Fill in Blanks',
  LONG_ANSWER: 'Long Answer',
};

function formatTimer(secs: number | null): string {
  if (secs === null || secs === undefined) return '';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TakeTestScreen: React.FC<TakeTestScreenProps> = ({
  target,
  userId,
  onBack,
  onSubmitted,
}) => {
  const insets = useSafeAreaInsets();
  const { assignmentId, testId, initialTab } = target;

  const storageKey = `@training_test_draft_u${userId ?? 'me'}_a${assignmentId}_t${testId}`;
  const timerStorageKey = `${storageKey}_started_at`;

  const [payload, setPayload] = useState<TakeTestPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'test' | 'history'>(
    initialTab || 'test'
  );
  const [selectedAttemptIndex, setSelectedAttemptIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [hasDraft, setHasDraft] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingQId, setUploadingQId] = useState<number | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [resultBanner, setResultBanner] = useState<{
    message: string;
    tone: 'success' | 'info' | 'warning';
  } | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const answersRef = useRef<Record<string, unknown>>(answers);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const loadTest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await trainingService.fetchTakeTest(assignmentId, testId);
      setPayload(data);

      const latest = data.previous_attempts?.[0] || null;
      if (initialTab) {
        setActiveTab(initialTab);
      } else if (
        latest &&
        (latest.result === 'PASSED' || latest.result === 'PENDING_GRADING')
      ) {
        setActiveTab('history');
      } else {
        setActiveTab('test');
      }

      // Restore draft answers if present
      try {
        const saved = await AsyncStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (
            parsed &&
            typeof parsed === 'object' &&
            Object.keys(parsed).length > 0
          ) {
            setAnswers(parsed);
            setHasDraft(true);
          }
        }
      } catch {
        // Ignore AsyncStorage read errors
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load this assessment.'));
    } finally {
      setLoading(false);
    }
  }, [assignmentId, testId, initialTab, storageKey]);

  useEffect(() => {
    loadTest();
  }, [loadTest]);

  const persistAnswers = useCallback(
    (next: Record<string, unknown>) => {
      setAnswers(next);
      const hasKeys = Object.keys(next).length > 0;
      setHasDraft(hasKeys);
      setInlineNotice(null);
      if (hasKeys) {
        AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => {});
      } else {
        AsyncStorage.removeItem(storageKey).catch(() => {});
      }
    },
    [storageKey]
  );

  const test = payload?.test || null;
  const assignment = payload?.assignment || null;
  const previousAttempts = payload?.previous_attempts || [];
  const questions = test?.questions || [];
  const sections = test?.sections || [];
  const attemptLimit = Number(test?.attempt_limit) || 1;
  const attemptsUsed = previousAttempts.length;
  const isLimitReached = attemptsUsed >= attemptLimit;
  const latestAttempt = previousAttempts[0] || null;
  const activeReviewAttempt =
    previousAttempts[selectedAttemptIndex] || latestAttempt;
  const timeLimitMinutes = Number(test?.time_limit_minutes) || 0;
  const trainingSessionId =
    assignment?.session_participants?.[0]?.training_session_id || null;

  const submitAnswersNow = useCallback(
    async (isAutoSubmit = false) => {
      if (submitting) return;
      setSubmitting(true);
      setInlineNotice(null);
      try {
        const res = await trainingService.submitTest(assignmentId, testId, {
          answers: answersRef.current,
          training_session_id: trainingSessionId,
          auto_submitted: isAutoSubmit,
        });

        await Promise.all([
          AsyncStorage.removeItem(storageKey).catch(() => {}),
          AsyncStorage.removeItem(timerStorageKey).catch(() => {}),
        ]);

        setHasDraft(false);
        setAnswers({});
        setCurrentIndex(0);
        setSelectedAttemptIndex(0);

        setPayload((prev) =>
          prev
            ? {
                ...prev,
                assignment: res.assignment,
                previous_attempts: res.previous_attempts,
                self_result_expires_at: res.self_result_expires_at,
              }
            : prev
        );

        const tone: 'success' | 'info' | 'warning' = res.result?.passed
          ? 'success'
          : res.result?.pending_grading
          ? 'info'
          : 'warning';
        setResultBanner({ message: res.message, tone });
        setActiveTab('history');
        onSubmitted();
      } catch (err) {
        const msg = getApiErrorMessage(err, 'Failed to submit assessment.');
        setInlineNotice(msg);
        Alert.alert('Submission Failed', msg);
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      assignmentId,
      testId,
      trainingSessionId,
      storageKey,
      timerStorageKey,
      onSubmitted,
    ]
  );

  // Countdown timer when test.time_limit_minutes is set
  useEffect(() => {
    if (
      loading ||
      !test ||
      activeTab !== 'test' ||
      !timeLimitMinutes ||
      (isLimitReached && latestAttempt?.result !== 'PASSED')
    ) {
      setRemainingSeconds(null);
      return;
    }

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    (async () => {
      let startedAt = Date.now();
      try {
        const savedStart = Number(await AsyncStorage.getItem(timerStorageKey));
        if (savedStart && savedStart > 0) {
          startedAt = savedStart;
        } else {
          await AsyncStorage.setItem(timerStorageKey, String(startedAt));
        }
      } catch {
        // Ignore storage failures
      }

      if (cancelled) return;
      const totalMs = timeLimitMinutes * 60 * 1000;

      const tick = () => {
        const left = Math.max(
          0,
          Math.floor((startedAt + totalMs - Date.now()) / 1000)
        );
        setRemainingSeconds(left);
        if (left <= 0 && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          submitAnswersNow(true);
        }
      };

      tick();
      intervalId = setInterval(tick, 1000);
    })();

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [
    loading,
    test,
    activeTab,
    timeLimitMinutes,
    timerStorageKey,
    isLimitReached,
    latestAttempt?.result,
    submitAnswersNow,
  ]);

  const answeredCount = useMemo(
    () =>
      questions.filter((q) => isQuestionAnswerValid(q, answers[String(q.id)]))
        .length,
    [questions, answers]
  );

  const progressPct =
    questions.length > 0
      ? Math.round((answeredCount / questions.length) * 100)
      : 0;

  const currentQuestion = questions[currentIndex] || questions[0] || null;
  const currentSection = currentQuestion?.pivot?.test_section_id
    ? sections.find(
        (s) => Number(s.id) === Number(currentQuestion.pivot?.test_section_id)
      ) || null
    : null;

  const handleSelectOption = (questionId: number, optionId: number) => {
    persistAnswers({
      ...answers,
      [String(questionId)]: optionId,
    });
  };

  const handleToggleOption = (questionId: number, optionId: number) => {
    const key = String(questionId);
    const current = Array.isArray(answers[key])
      ? [...(answers[key] as number[])]
      : [];
    const idx = current.indexOf(optionId);
    if (idx > -1) {
      current.splice(idx, 1);
    } else {
      current.push(optionId);
    }
    persistAnswers({
      ...answers,
      [key]: current,
    });
  };

  const handleTextAnswerChange = (questionId: number, value: string) => {
    const key = String(questionId);
    const prev = answers[key];
    if (
      prev &&
      typeof prev === 'object' &&
      !Array.isArray(prev) &&
      Array.isArray((prev as { attachments?: unknown }).attachments)
    ) {
      persistAnswers({
        ...answers,
        [key]: { ...(prev as object), text: value },
      });
      return;
    }
    persistAnswers({
      ...answers,
      [key]: value,
    });
  };

  const handleBlankValueChange = (
    questionId: number,
    blankKey: string,
    value: string
  ) => {
    const key = String(questionId);
    const prev =
      answers[key] && typeof answers[key] === 'object' && !Array.isArray(answers[key])
        ? (answers[key] as {
            values?: Record<string, string>;
            working?: string;
            attachments?: TrainingTestEvidencePhoto[];
          })
        : { values: {}, working: '' };

    persistAnswers({
      ...answers,
      [key]: {
        ...prev,
        values: {
          ...(prev.values || {}),
          [blankKey]: value,
        },
      },
    });
  };

  const handleBlankWorkingChange = (questionId: number, value: string) => {
    const key = String(questionId);
    const prev =
      answers[key] && typeof answers[key] === 'object' && !Array.isArray(answers[key])
        ? (answers[key] as {
            values?: Record<string, string>;
            working?: string;
            attachments?: TrainingTestEvidencePhoto[];
          })
        : { values: {}, working: '' };

    persistAnswers({
      ...answers,
      [key]: {
        ...prev,
        values: prev.values || {},
        working: value,
      },
    });
  };

  const handlePickEvidencePhoto = async (
    q: TrainingTestQuestion,
    useCamera: boolean
  ) => {
    const cfg = q.answer_config || {};
    const maxPhotos = Math.max(1, Math.min(5, Number(cfg.max_photos) || 2));
    const currentAtt = getAnswerAttachments(answers[String(q.id)]);
    if (currentAtt.length >= maxPhotos) {
      setInlineNotice(`Maximum ${maxPhotos} photo(s) allowed for this question.`);
      return;
    }

    try {
      let result: ImagePicker.ImagePickerResult;
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (perm.status !== 'granted') {
          Alert.alert(
            'Camera Permission',
            'Camera permission is required to capture photo evidence.'
          );
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.9,
        });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.9,
        });
      }

      if (result.canceled || !result.assets?.[0]?.uri) {
        return;
      }

      setUploadingQId(q.id);
      setInlineNotice(null);

      const compressed = await autoSizeAndCompressPhoto(
        result.assets[0].uri,
        1600,
        0.78
      );
      const uploaded = await trainingService.uploadTestEvidence(
        assignmentId,
        testId,
        compressed,
        q.id
      );

      const key = String(q.id);
      const prev = answersRef.current[key];
      const nextAtt = [...getAnswerAttachments(prev), uploaded];

      if (q.question_type === 'FILL_IN_BLANKS') {
        const base =
          prev && typeof prev === 'object' && !Array.isArray(prev)
            ? (prev as object)
            : { values: {}, working: '', attachments: [] };
        persistAnswers({
          ...answersRef.current,
          [key]: { ...base, attachments: nextAtt },
        });
      } else {
        persistAnswers({
          ...answersRef.current,
          [key]: { text: getAnswerText(prev), attachments: nextAtt },
        });
      }
    } catch (err) {
      setInlineNotice(
        getApiErrorMessage(err, 'Failed to upload photo evidence.')
      );
    } finally {
      setUploadingQId(null);
    }
  };

  const handleRemoveEvidencePhoto = async (
    q: TrainingTestQuestion,
    index: number
  ) => {
    const key = String(q.id);
    const prev = answers[key];
    const nextAtt = [...getAnswerAttachments(prev)];
    const removed = nextAtt[index];
    if (!removed) return;
    nextAtt.splice(index, 1);

    if (q.question_type === 'FILL_IN_BLANKS') {
      const base =
        prev && typeof prev === 'object' && !Array.isArray(prev)
          ? (prev as object)
          : { values: {}, working: '', attachments: [] };
      persistAnswers({
        ...answers,
        [key]: { ...base, attachments: nextAtt },
      });
    } else {
      persistAnswers({
        ...answers,
        [key]: { text: getAnswerText(prev), attachments: nextAtt },
      });
    }

    if (removed.path) {
      trainingService
        .deleteTestEvidence(assignmentId, testId, removed.path)
        .catch(() => {});
    }
  };

  const handleClearDraft = () => {
    Alert.alert(
      'Clear Draft',
      'Are you sure you want to clear your saved draft answers?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => persistAnswers({}),
        },
      ]
    );
  };

  const goToNext = () => {
    if (!currentQuestion) return;
    if (!isQuestionAnswerValid(currentQuestion, answers[String(currentQuestion.id)])) {
      const err = getQuestionValidationError(
        currentQuestion,
        answers[String(currentQuestion.id)]
      );
      setInlineNotice(
        err || 'Please complete this question before proceeding to the next.'
      );
      return;
    }
    setInlineNotice(null);
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    }
  };

  const goToPrev = () => {
    setInlineNotice(null);
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    }
  };

  const jumpToQuestion = (idx: number) => {
    if (
      idx > currentIndex &&
      currentQuestion &&
      !isQuestionAnswerValid(currentQuestion, answers[String(currentQuestion.id)])
    ) {
      const err = getQuestionValidationError(
        currentQuestion,
        answers[String(currentQuestion.id)]
      );
      setInlineNotice(
        err || 'Please complete this question before moving forward.'
      );
      setNavigatorOpen(false);
      return;
    }
    setInlineNotice(null);
    setCurrentIndex(idx);
    setNavigatorOpen(false);
  };

  const handlePressSubmit = () => {
    // Validate strict rules across all questions
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const cfg = q.answer_config || {};
      const hasStrictRule =
        q.question_type === 'SHORT_ANSWER' || q.question_type === 'LONG_ANSWER'
          ? Boolean(cfg.is_required) ||
            Number(cfg.min_length) > 0 ||
            Boolean(cfg.allow_photo_upload && cfg.require_photo_upload)
          : q.question_type === 'FILL_IN_BLANKS'
          ? (cfg.blanks || []).some(
              (b) => Boolean(b?.is_required) || Number(b?.min_length) > 0
            ) ||
            Boolean(
              cfg.require_working &&
                (cfg.working_required || Number(cfg.working_min_length) > 0)
            ) ||
            Boolean(cfg.allow_photo_upload && cfg.require_photo_upload)
          : false;

      if (hasStrictRule) {
        const err = getQuestionValidationError(q, answers[String(q.id)]);
        if (err) {
          setCurrentIndex(i);
          setInlineNotice(`Q${i + 1}: ${err}`);
          return;
        }
      }
    }

    if (answeredCount < questions.length) {
      Alert.alert(
        'Submit Incomplete Assessment?',
        `You have answered ${answeredCount} of ${questions.length} questions. Unanswered questions will be scored 0. Submit now?`,
        [
          { text: 'Review', style: 'cancel' },
          { text: 'Submit', onPress: () => submitAnswersNow(false) },
        ]
      );
      return;
    }

    submitAnswersNow(false);
  };

  const renderMinCharCounter = (value: unknown, minLength?: number) => {
    const min = Math.max(0, Number(minLength) || 0);
    if (min <= 0) return null;
    const len = meaningfulTextLength(value);
    const met = len >= min;
    return (
      <Text
        fontSize={11}
        fontWeight="700"
        color={met ? '#059669' : '#D97706'}
      >
        {len} / {min} min chars
      </Text>
    );
  };

  const renderPhotoEvidenceUploader = (q: TrainingTestQuestion) => {
    const cfg = q.answer_config || {};
    if (!cfg.allow_photo_upload) return null;
    const maxPhotos = Math.max(1, Math.min(5, Number(cfg.max_photos) || 2));
    const attachments = getAnswerAttachments(answers[String(q.id)]);
    const isUploading = uploadingQId === q.id;
    const canAddMore = attachments.length < maxPhotos && !isUploading;

    return (
      <View style={styles.evidenceBox}>
        <XStack items="flex-start" justify="space-between" gap={8}>
          <YStack flex={1} gap={2}>
            <XStack items="center" gap={6} flexWrap="wrap">
              <Camera size={14} color="#6D28D9" />
              <Text fontSize={12} fontWeight="800" color="#1E293B">
                Photo Evidence
              </Text>
              <View
                style={[
                  styles.smallPill,
                  cfg.require_photo_upload
                    ? styles.requiredPill
                    : styles.optionalPill,
                ]}
              >
                <Text
                  fontSize={9.5}
                  fontWeight="800"
                  color={cfg.require_photo_upload ? '#BE123C' : '#57534E'}
                >
                  {cfg.require_photo_upload ? 'Required' : 'Optional'}
                </Text>
              </View>
            </XStack>
            <Text fontSize={10.5} color="#78716C">
              Large photos are automatically compressed before upload.
            </Text>
          </YStack>
          <Text fontSize={11} fontWeight="700" color="#78716C">
            {attachments.length} / {maxPhotos}
          </Text>
        </XStack>

        {attachments.length > 0 ? (
          <XStack flexWrap="wrap" gap={8} mt={10}>
            {attachments.map((photo, idx) => {
              const uri = resolveMediaUrl(photo.url || photo.path);
              return (
                <View key={photo.path || idx} style={styles.thumbWrap}>
                  {uri ? (
                    <TouchableOpacity
                      style={styles.thumbTouch}
                      activeOpacity={0.85}
                      onPress={() => setLightboxUrl(uri)}
                    >
                      <Image source={{ uri }} style={styles.thumbImg} />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={styles.thumbRemoveBtn}
                    onPress={() => handleRemoveEvidencePhoto(q, idx)}
                    activeOpacity={0.8}
                  >
                    <X size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              );
            })}
          </XStack>
        ) : null}

        {isUploading ? (
          <XStack items="center" gap={8} mt={10}>
            <ActivityIndicator size="small" color="#6D28D9" />
            <Text fontSize={12} fontWeight="700" color="#6D28D9">
              Optimizing &amp; uploading photo...
            </Text>
          </XStack>
        ) : canAddMore ? (
          <XStack gap={8} mt={10}>
            <TouchableOpacity
              style={styles.cameraBtn}
              activeOpacity={0.8}
              onPress={() => handlePickEvidencePhoto(q, true)}
            >
              <Camera size={14} color="#334155" />
              <Text fontSize={12} fontWeight="700" color="#334155">
                Take Photo
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.uploadBtn}
              activeOpacity={0.8}
              onPress={() => handlePickEvidencePhoto(q, false)}
            >
              <Upload size={14} color="#FFFFFF" />
              <Text fontSize={12} fontWeight="700" color="#FFFFFF">
                Upload
              </Text>
            </TouchableOpacity>
          </XStack>
        ) : null}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color="#6D28D9" />
        <Text fontSize={13} color="#78716C" mt={10}>
          Loading assessment...
        </Text>
      </View>
    );
  }

  if (error || !test) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <View style={styles.errorCard}>
          <AlertCircle size={28} color="#BE123C" />
          <Text fontSize={15} fontWeight="800" color="#0F172A" mt={10}>
            Cannot Open Assessment
          </Text>
          <Text
            fontSize={12.5}
            color="#57534E"
            text="center"
            mt={4}
            lineHeight={18}
          >
            {error || 'Assessment details could not be loaded.'}
          </Text>
          <XStack gap={10} mt={16}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onBack}
              activeOpacity={0.8}
            >
              <Text fontSize={13} fontWeight="700" color="#334155">
                Back
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={loadTest}
              activeOpacity={0.8}
            >
              <Text fontSize={13} fontWeight="700" color="#FFFFFF">
                Retry
              </Text>
            </TouchableOpacity>
          </XStack>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Sticky Warm-Ivory Header */}
      <View style={styles.header}>
        <XStack items="center" justify="space-between" gap={8} px={12} py={10}>
          <XStack items="center" gap={8} flex={1}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onBack}
              activeOpacity={0.75}
              accessibilityLabel="Back"
            >
              <ArrowLeft size={18} color="#334155" />
            </TouchableOpacity>
            <YStack flex={1}>
              <Text
                fontSize={14}
                fontWeight="800"
                color="#0F172A"
                numberOfLines={1}
              >
                {test.title}
              </Text>
              {assignment?.training?.code ? (
                <Text fontSize={10.5} fontWeight="700" color="#78716C">
                  {assignment.training.code}
                </Text>
              ) : null}
            </YStack>
          </XStack>

          <XStack items="center" gap={6}>
            {activeTab === 'test' &&
            timeLimitMinutes > 0 &&
            remainingSeconds !== null ? (
              <View
                style={[
                  styles.timerBadge,
                  remainingSeconds <= 60
                    ? styles.timerDanger
                    : remainingSeconds <= 300
                    ? styles.timerWarn
                    : styles.timerNormal,
                ]}
              >
                <Timer
                  size={12}
                  color={
                    remainingSeconds <= 60
                      ? '#BE123C'
                      : remainingSeconds <= 300
                      ? '#B45309'
                      : '#0369A1'
                  }
                />
                <Text
                  fontSize={11}
                  fontWeight="800"
                  color={
                    remainingSeconds <= 60
                      ? '#BE123C'
                      : remainingSeconds <= 300
                      ? '#B45309'
                      : '#0369A1'
                  }
                >
                  {formatTimer(remainingSeconds)}
                </Text>
              </View>
            ) : null}

            {hasDraft && activeTab === 'test' ? (
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={handleClearDraft}
                activeOpacity={0.75}
                accessibilityLabel="Clear draft"
              >
                <Trash2 size={15} color="#78716C" />
              </TouchableOpacity>
            ) : null}

            {previousAttempts.length > 0 ? (
              <TouchableOpacity
                style={[
                  styles.tabToggleBtn,
                  activeTab === 'history' && styles.tabToggleBtnActive,
                ]}
                onPress={() =>
                  setActiveTab((prev) => (prev === 'test' ? 'history' : 'test'))
                }
                activeOpacity={0.8}
              >
                <History
                  size={13}
                  color={activeTab === 'history' ? '#FFFFFF' : '#334155'}
                />
                <Text
                  fontSize={11}
                  fontWeight="800"
                  color={activeTab === 'history' ? '#FFFFFF' : '#334155'}
                >
                  {activeTab === 'test'
                    ? `History (${previousAttempts.length})`
                    : 'Test'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </XStack>
        </XStack>

        {/* Compact Stats Strip */}
        <XStack
          items="center"
          justify="center"
          gap={8}
          py={5}
          borderTopWidth={1}
          borderTopColor="#EAE3D2"
        >
          <Text fontSize={10.5} fontWeight="700" color="#57534E">
            Attempt {attemptsUsed}/{attemptLimit}
          </Text>
          <Text fontSize={10.5} color="#D6D3D1">
            ·
          </Text>
          <Text fontSize={10.5} fontWeight="700" color="#57534E">
            Pass {test.passing_score}%
          </Text>
          {activeTab === 'test' && questions.length > 0 ? (
            <>
              <Text fontSize={10.5} color="#D6D3D1">
                ·
              </Text>
              <Text fontSize={10.5} fontWeight="700" color="#6D28D9">
                {answeredCount}/{questions.length} answered
              </Text>
            </>
          ) : null}
        </XStack>

        {/* Progress Bar */}
        {activeTab === 'test' && questions.length > 0 ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
          </View>
        ) : null}
      </View>

      {/* Scrollable Body */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {resultBanner ? (
          <View
            style={[
              styles.resultBanner,
              resultBanner.tone === 'success'
                ? styles.resultBannerSuccess
                : resultBanner.tone === 'info'
                ? styles.resultBannerInfo
                : styles.resultBannerWarn,
            ]}
          >
            <Text
              fontSize={12}
              fontWeight="700"
              color={
                resultBanner.tone === 'success'
                  ? '#065F46'
                  : resultBanner.tone === 'info'
                  ? '#075985'
                  : '#92400E'
              }
              lineHeight={18}
            >
              {resultBanner.message}
            </Text>
          </View>
        ) : null}

        {activeTab === 'test' ? (
          isLimitReached && latestAttempt?.result !== 'PASSED' ? (
            <View style={styles.limitCard}>
              <XCircle size={40} color="#BE123C" />
              <Text
                fontSize={16}
                fontWeight="800"
                color="#881337"
                mt={10}
                text="center"
              >
                Maximum Attempt Limit Reached
              </Text>
              <Text
                fontSize={12.5}
                color="#9F1239"
                text="center"
                mt={6}
                lineHeight={19}
              >
                You have used all {attemptLimit} allowable attempts for this
                training assessment. Please contact your trainer if you need a
                remedial session.
              </Text>
              {previousAttempts.length > 0 ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 14 }]}
                  onPress={() => setActiveTab('history')}
                  activeOpacity={0.8}
                >
                  <Text fontSize={12.5} fontWeight="700" color="#FFFFFF">
                    View Answer Breakdown
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : !currentQuestion ? (
            <View style={styles.emptyCard}>
              <Text fontSize={13} color="#57534E" text="center">
                No questions have been published for this test yet.
              </Text>
            </View>
          ) : (
            <View style={styles.questionCard}>
              {/* Section Banner */}
              {currentSection ? (
                <View style={styles.sectionBanner}>
                  <Text
                    fontSize={12}
                    fontWeight="800"
                    color="#4C1D95"
                    lineHeight={20}
                  >
                    {currentSection.title}
                  </Text>
                  {currentSection.description ? (
                    <Text
                      fontSize={11}
                      color="#6D28D9"
                      lineHeight={18}
                      mt={2}
                    >
                      {currentSection.description}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Question Badges */}
              <XStack
                items="center"
                justify="space-between"
                flexWrap="wrap"
                gap={8}
                pb={10}
                borderBottomWidth={1}
                borderBottomColor="#EAE3D2"
              >
                <XStack items="center" gap={6} flexWrap="wrap">
                  <View style={styles.qIndexBadge}>
                    <Text fontSize={11} fontWeight="800" color="#5B21B6">
                      Question {currentIndex + 1} of {questions.length}
                    </Text>
                  </View>
                  {isQuestionAnswerValid(
                    currentQuestion,
                    answers[String(currentQuestion.id)]
                  ) ? (
                    <XStack items="center" gap={3}>
                      <CheckCircle2 size={13} color="#059669" />
                      <Text fontSize={11} fontWeight="800" color="#059669">
                        Answered
                      </Text>
                    </XStack>
                  ) : null}
                </XStack>

                <XStack items="center" gap={6}>
                  {currentQuestion.question_type === 'MULTI_SELECT' ? (
                    <View style={styles.multiBadge}>
                      <Text fontSize={10} fontWeight="800" color="#0369A1">
                        Multi-Select
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.marksBadge}>
                    <Text fontSize={10.5} fontWeight="800" color="#44403C">
                      {currentQuestion.marks} pt
                    </Text>
                  </View>
                </XStack>
              </XStack>

              {/* Question Prompt */}
              <YStack mt={12} mb={14} gap={4}>
                <Text
                  fontSize={15}
                  fontWeight="800"
                  color="#0F172A"
                  lineHeight={26}
                >
                  {currentQuestion.question}
                </Text>
                {currentQuestion.question_type === 'MULTI_SELECT' ? (
                  <Text fontSize={11.5} fontWeight="700" color="#6D28D9">
                    (Check all correct answers)
                  </Text>
                ) : null}
              </YStack>

              {/* Question Input Controls */}
              {currentQuestion.question_type === 'SHORT_ANSWER' ? (
                <YStack gap={8}>
                  <XStack items="center" justify="space-between" gap={8}>
                    {currentQuestion.answer_config?.is_required ? (
                      <View style={[styles.smallPill, styles.requiredPill]}>
                        <Text fontSize={10} fontWeight="800" color="#BE123C">
                          * Required
                        </Text>
                      </View>
                    ) : (
                      <View />
                    )}
                    {renderMinCharCounter(
                      getAnswerText(answers[String(currentQuestion.id)]),
                      currentQuestion.answer_config?.min_length
                    )}
                  </XStack>

                  <XStack items="center" gap={8}>
                    <TextInput
                      style={[styles.textInput, { flex: 1 }]}
                      value={getAnswerText(answers[String(currentQuestion.id)])}
                      onChangeText={(v) =>
                        handleTextAnswerChange(currentQuestion.id, v)
                      }
                      placeholder={
                        currentQuestion.answer_config?.input_type === 'number'
                          ? 'Enter numeric answer...'
                          : 'Type your answer...'
                      }
                      placeholderTextColor="#A8A29E"
                      keyboardType={
                        currentQuestion.answer_config?.input_type === 'number'
                          ? 'decimal-pad'
                          : 'default'
                      }
                      autoCorrect={false}
                      autoCapitalize="none"
                    />
                    {currentQuestion.answer_config?.unit ? (
                      <View style={styles.unitBadge}>
                        <Text fontSize={12} fontWeight="800" color="#475569">
                          {currentQuestion.answer_config.unit}
                        </Text>
                      </View>
                    ) : null}
                  </XStack>

                  {getQuestionValidationError(
                    currentQuestion,
                    answers[String(currentQuestion.id)]
                  ) &&
                  getAnswerText(answers[String(currentQuestion.id)]).trim() !==
                    '' ? (
                    <Text fontSize={11} fontWeight="600" color="#B45309">
                      {getQuestionValidationError(
                        currentQuestion,
                        answers[String(currentQuestion.id)]
                      )}
                    </Text>
                  ) : null}

                  {renderPhotoEvidenceUploader(currentQuestion)}
                </YStack>
              ) : currentQuestion.question_type === 'FILL_IN_BLANKS' ? (
                <YStack gap={10}>
                  {(currentQuestion.answer_config?.blanks || []).map(
                    (blank, bIdx) => {
                      const ansObj = answers[String(currentQuestion.id)] as
                        | { values?: Record<string, string> }
                        | undefined;
                      const val = ansObj?.values?.[blank.key] ?? '';
                      return (
                        <YStack key={blank.key || bIdx} gap={4}>
                          <XStack items="center" justify="space-between" gap={8}>
                            <XStack items="center" gap={3} flex={1}>
                              <Text
                                fontSize={12}
                                fontWeight="700"
                                color="#334155"
                                lineHeight={20}
                              >
                                {blank.label || `Blank #${bIdx + 1}`}
                              </Text>
                              {blank.is_required ? (
                                <Text
                                  fontSize={12}
                                  fontWeight="800"
                                  color="#BE123C"
                                >
                                  *
                                </Text>
                              ) : null}
                            </XStack>
                            {renderMinCharCounter(val, blank.min_length)}
                          </XStack>

                          <XStack items="center" gap={8}>
                            <TextInput
                              style={[styles.textInput, { flex: 1 }]}
                              value={val}
                              onChangeText={(v) =>
                                handleBlankValueChange(
                                  currentQuestion.id,
                                  blank.key,
                                  v
                                )
                              }
                              placeholder={`Enter ${blank.label || `blank #${bIdx + 1}`}...`}
                              placeholderTextColor="#A8A29E"
                              keyboardType={
                                blank.input_type === 'number'
                                  ? 'decimal-pad'
                                  : 'default'
                              }
                              autoCorrect={false}
                              autoCapitalize="none"
                            />
                            {blank.unit ? (
                              <View style={styles.unitBadge}>
                                <Text
                                  fontSize={12}
                                  fontWeight="800"
                                  color="#475569"
                                >
                                  {blank.unit}
                                </Text>
                              </View>
                            ) : null}
                          </XStack>
                        </YStack>
                      );
                    }
                  )}

                  {currentQuestion.answer_config?.require_working ? (
                    <YStack gap={5} mt={4}>
                      <XStack items="center" justify="space-between" gap={8}>
                        <XStack items="center" gap={6}>
                          <Text fontSize={12} fontWeight="800" color="#4338CA">
                            Step-by-Step Formula / Working
                          </Text>
                          {currentQuestion.answer_config?.working_required ? (
                            <View style={[styles.smallPill, styles.requiredPill]}>
                              <Text fontSize={9.5} fontWeight="800" color="#BE123C">
                                * Required
                              </Text>
                            </View>
                          ) : null}
                        </XStack>
                        {renderMinCharCounter(
                          (
                            answers[String(currentQuestion.id)] as
                              | { working?: string }
                              | undefined
                          )?.working ?? '',
                          currentQuestion.answer_config?.working_min_length
                        )}
                      </XStack>
                      <TextInput
                        style={styles.textarea}
                        multiline
                        textAlignVertical="top"
                        value={
                          (
                            answers[String(currentQuestion.id)] as
                              | { working?: string }
                              | undefined
                          )?.working ?? ''
                        }
                        onChangeText={(v) =>
                          handleBlankWorkingChange(currentQuestion.id, v)
                        }
                        placeholder="Show your calculation steps and formula..."
                        placeholderTextColor="#A8A29E"
                        autoCorrect={false}
                      />
                    </YStack>
                  ) : null}

                  {renderPhotoEvidenceUploader(currentQuestion)}
                </YStack>
              ) : currentQuestion.question_type === 'LONG_ANSWER' ? (
                <YStack gap={8}>
                  <XStack items="center" justify="space-between" gap={8}>
                    {currentQuestion.answer_config?.is_required ? (
                      <View style={[styles.smallPill, styles.requiredPill]}>
                        <Text fontSize={10} fontWeight="800" color="#BE123C">
                          * Required
                        </Text>
                      </View>
                    ) : (
                      <View />
                    )}
                    {renderMinCharCounter(
                      getAnswerText(answers[String(currentQuestion.id)]),
                      currentQuestion.answer_config?.min_length
                    )}
                  </XStack>

                  <TextInput
                    style={[styles.textarea, { minHeight: 130 }]}
                    multiline
                    textAlignVertical="top"
                    value={getAnswerText(answers[String(currentQuestion.id)])}
                    onChangeText={(v) =>
                      handleTextAnswerChange(currentQuestion.id, v)
                    }
                    placeholder={
                      currentQuestion.answer_config?.placeholder ||
                      'Write your detailed answer here...'
                    }
                    placeholderTextColor="#A8A29E"
                    autoCorrect={false}
                  />

                  <XStack items="center" justify="space-between" gap={8}>
                    <Text
                      fontSize={11}
                      fontWeight="600"
                      color="#B45309"
                      flex={1}
                    >
                      {getQuestionValidationError(
                        currentQuestion,
                        answers[String(currentQuestion.id)]
                      ) &&
                      getAnswerText(answers[String(currentQuestion.id)]).trim() !==
                        ''
                        ? getQuestionValidationError(
                            currentQuestion,
                            answers[String(currentQuestion.id)]
                          )
                        : ''}
                    </Text>
                    <Text fontSize={10.5} color="#A8A29E">
                      {meaningfulTextLength(
                        getAnswerText(answers[String(currentQuestion.id)])
                      )}{' '}
                      meaningful /{' '}
                      {getAnswerText(answers[String(currentQuestion.id)]).length}{' '}
                      chars
                    </Text>
                  </XStack>

                  {renderPhotoEvidenceUploader(currentQuestion)}
                </YStack>
              ) : currentQuestion.question_type === 'MULTI_SELECT' ? (
                <YStack gap={9}>
                  {(currentQuestion.options || []).map((opt, oIdx) => {
                    const letter = String.fromCharCode(65 + oIdx);
                    const selectedArr = Array.isArray(
                      answers[String(currentQuestion.id)]
                    )
                      ? (answers[String(currentQuestion.id)] as number[])
                      : [];
                    const isSelected = selectedArr.includes(opt.id);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        activeOpacity={0.75}
                        onPress={() =>
                          handleToggleOption(currentQuestion.id, opt.id)
                        }
                        style={[
                          styles.optionRow,
                          isSelected && styles.optionRowSelected,
                        ]}
                      >
                        <View
                          style={[
                            styles.checkboxBox,
                            isSelected && styles.checkboxBoxSelected,
                          ]}
                        >
                          {isSelected ? (
                            <Check size={13} color="#FFFFFF" />
                          ) : null}
                        </View>
                        <View style={styles.letterBadge}>
                          <Text fontSize={11} fontWeight="800" color="#44403C">
                            {letter}
                          </Text>
                        </View>
                        <Text
                          fontSize={14}
                          fontWeight="600"
                          color="#1E293B"
                          flex={1}
                          lineHeight={24}
                        >
                          {opt.answer}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </YStack>
              ) : (
                <YStack gap={9}>
                  {(currentQuestion.options || []).map((opt, oIdx) => {
                    const letter = String.fromCharCode(65 + oIdx);
                    const isSelected =
                      Number(answers[String(currentQuestion.id)]) === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        activeOpacity={0.75}
                        onPress={() =>
                          handleSelectOption(currentQuestion.id, opt.id)
                        }
                        style={[
                          styles.optionRow,
                          isSelected && styles.optionRowSelected,
                        ]}
                      >
                        <View
                          style={[
                            styles.radioOuter,
                            isSelected && styles.radioOuterSelected,
                          ]}
                        >
                          {isSelected ? <View style={styles.radioInner} /> : null}
                        </View>
                        <View style={styles.letterBadge}>
                          <Text fontSize={11} fontWeight="800" color="#44403C">
                            {letter}
                          </Text>
                        </View>
                        <Text
                          fontSize={14}
                          fontWeight="600"
                          color="#1E293B"
                          flex={1}
                          lineHeight={24}
                        >
                          {opt.answer}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </YStack>
              )}

              {/* Inline validation / upload error notice */}
              {inlineNotice ? (
                <View style={styles.noticeBanner}>
                  <AlertCircle size={15} color="#BE123C" />
                  <Text
                    fontSize={12}
                    fontWeight="600"
                    color="#9F1239"
                    flex={1}
                    lineHeight={18}
                  >
                    {inlineNotice}
                  </Text>
                </View>
              ) : null}
            </View>
          )
        ) : activeReviewAttempt ? (
          /* Tab 2: Attempt History & Answer Review */
          <YStack gap={12}>
            {previousAttempts.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {previousAttempts.map((att, idx) => {
                  const active = selectedAttemptIndex === idx;
                  return (
                    <TouchableOpacity
                      key={att.id || idx}
                      activeOpacity={0.8}
                      onPress={() => setSelectedAttemptIndex(idx)}
                      style={[
                        styles.attemptChip,
                        active &&
                          (att.result === 'PASSED'
                            ? styles.attemptChipPassed
                            : styles.attemptChipActive),
                      ]}
                    >
                      <Text
                        fontSize={11.5}
                        fontWeight="800"
                        color={active ? '#FFFFFF' : '#334155'}
                      >
                        Attempt #
                        {att.attempt_number || previousAttempts.length - idx} (
                        {att.percentage ?? 0}%)
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Scorecard Banner */}
            <View
              style={[
                styles.scorecardBanner,
                activeReviewAttempt.result === 'PASSED'
                  ? styles.scorecardPassed
                  : activeReviewAttempt.result === 'PENDING_GRADING'
                  ? styles.scorecardPending
                  : styles.scorecardFailed,
              ]}
            >
              <XStack items="flex-start" gap={12}>
                <View
                  style={[
                    styles.scorecardIconBox,
                    activeReviewAttempt.result === 'PASSED'
                      ? { backgroundColor: '#059669' }
                      : activeReviewAttempt.result === 'PENDING_GRADING'
                      ? { backgroundColor: '#D97706' }
                      : { backgroundColor: '#E11D48' },
                  ]}
                >
                  {activeReviewAttempt.result === 'PASSED' ? (
                    <Award size={26} color="#FFFFFF" />
                  ) : activeReviewAttempt.result === 'PENDING_GRADING' ? (
                    <Hourglass size={26} color="#FFFFFF" />
                  ) : (
                    <XCircle size={26} color="#FFFFFF" />
                  )}
                </View>

                <YStack flex={1} gap={3}>
                  <Text fontSize={17} fontWeight="800" color="#0F172A">
                    {activeReviewAttempt.result === 'PENDING_GRADING'
                      ? 'Awaiting Grader Review'
                      : `Score: ${activeReviewAttempt.score ?? 0} / ${activeReviewAttempt.max_score ?? 0} (${activeReviewAttempt.percentage ?? 0}%)`}
                  </Text>
                  <Text fontSize={12} color="#334155">
                    Result:{' '}
                    <Text
                      fontWeight="800"
                      color={
                        activeReviewAttempt.result === 'PASSED'
                          ? '#047857'
                          : activeReviewAttempt.result === 'PENDING_GRADING'
                          ? '#B45309'
                          : '#BE123C'
                      }
                    >
                      {activeReviewAttempt.result === 'PENDING_GRADING'
                        ? 'PENDING GRADING'
                        : activeReviewAttempt.result}
                    </Text>{' '}
                    · Attempt #{activeReviewAttempt.attempt_number || 1} · Target:{' '}
                    {test.passing_score}%
                  </Text>
                  {activeReviewAttempt.grader?.name ? (
                    <Text fontSize={11.5} color="#57534E">
                      Graded by: {activeReviewAttempt.grader.name}
                    </Text>
                  ) : null}
                  {activeReviewAttempt.submitted_at ? (
                    <Text fontSize={11} color="#78716C">
                      Submitted:{' '}
                      {new Date(activeReviewAttempt.submitted_at).toLocaleString()}
                    </Text>
                  ) : null}
                  {activeReviewAttempt.result === 'PASSED' &&
                  payload?.self_result_expires_at ? (
                    <Text fontSize={11} fontWeight="700" color="#B45309" mt={2}>
                      Viewable until{' '}
                      {new Date(payload.self_result_expires_at).toLocaleString()}
                    </Text>
                  ) : null}
                </YStack>
              </XStack>

              {activeReviewAttempt.result === 'FAILED' && !isLimitReached ? (
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 12, alignSelf: 'flex-start' }]}
                  onPress={() => setActiveTab('test')}
                  activeOpacity={0.8}
                >
                  <XStack items="center" gap={6}>
                    <RotateCcw size={14} color="#FFFFFF" />
                    <Text fontSize={12.5} fontWeight="700" color="#FFFFFF">
                      Retake Assessment
                    </Text>
                  </XStack>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Answer Breakdown */}
            <View style={styles.questionCard}>
              <Text fontSize={15} fontWeight="800" color="#0F172A">
                Question Review &amp; Correct Answers
              </Text>
              <Text fontSize={11.5} color="#78716C" mt={2} mb={12}>
                Review each question, your submitted response, and the verified answer.
              </Text>

              <YStack gap={12}>
                {(activeReviewAttempt.answers || []).map((ans, idx) => {
                  const q = ans.question || null;
                  const allOpts = q?.options || [];
                  const correctOpts = allOpts.filter((o) => o.is_correct);
                  const isObjective =
                    q?.question_type === 'MULTIPLE_CHOICE' ||
                    q?.question_type === 'MULTI_SELECT' ||
                    q?.question_type === 'TRUE_FALSE';
                  const isPending = ans.grading_status === 'PENDING';

                  const selectedText =
                    ans.selected_options && ans.selected_options.length > 0
                      ? ans.selected_options.map((o) => o.answer).join(', ')
                      : ans.selected_option?.answer || 'No answer selected';

                  const correctText =
                    correctOpts.length > 0
                      ? correctOpts.map((o) => o.answer).join(', ')
                      : 'No correct answer marked';

                  return (
                    <View
                      key={ans.id || idx}
                      style={[
                        styles.reviewItem,
                        isPending
                          ? styles.reviewPending
                          : ans.is_correct
                          ? styles.reviewCorrect
                          : styles.reviewWrong,
                      ]}
                    >
                      <XStack items="flex-start" justify="space-between" gap={8}>
                        <XStack items="flex-start" gap={8} flex={1}>
                          <View
                            style={[
                              styles.reviewNum,
                              {
                                backgroundColor: isPending
                                  ? '#D97706'
                                  : ans.is_correct
                                  ? '#059669'
                                  : '#E11D48',
                              },
                            ]}
                          >
                            <Text fontSize={11} fontWeight="800" color="#FFFFFF">
                              {idx + 1}
                            </Text>
                          </View>
                          <YStack flex={1} gap={2}>
                            <Text
                              fontSize={13.5}
                              fontWeight="800"
                              color="#0F172A"
                              lineHeight={22}
                            >
                              {q?.question || `Question #${idx + 1}`}
                            </Text>
                            <Text fontSize={10.5} color="#78716C">
                              {QUESTION_TYPE_LABELS[q?.question_type || ''] ||
                                q?.question_type ||
                                ''}
                            </Text>
                          </YStack>
                        </XStack>

                        <View
                          style={[
                            styles.marksPill,
                            {
                              backgroundColor: isPending
                                ? '#FEF3C7'
                                : ans.is_correct
                                ? '#D1FAE5'
                                : '#FFE4E6',
                            },
                          ]}
                        >
                          <Text
                            fontSize={10.5}
                            fontWeight="800"
                            color={
                              isPending
                                ? '#92400E'
                                : ans.is_correct
                                ? '#065F46'
                                : '#9F1239'
                            }
                          >
                            {isPending
                              ? 'Pending'
                              : `${ans.marks_obtained ?? 0}/${q?.marks ?? 1} pts`}
                          </Text>
                        </View>
                      </XStack>

                      <YStack gap={7} mt={10}>
                        {isObjective ? (
                          <>
                            <View style={styles.answerBox}>
                              <Text fontSize={10} fontWeight="800" color="#57534E">
                                YOUR ANSWER
                              </Text>
                              <Text
                                fontSize={12.5}
                                fontWeight="700"
                                color="#0F172A"
                                mt={2}
                                lineHeight={20}
                              >
                                {selectedText}
                              </Text>
                            </View>
                            <View style={styles.correctAnswerBox}>
                              <Text fontSize={10} fontWeight="800" color="#047857">
                                CORRECT ANSWER
                              </Text>
                              <Text
                                fontSize={12.5}
                                fontWeight="800"
                                color="#065F46"
                                mt={2}
                                lineHeight={20}
                              >
                                {correctText}
                              </Text>
                            </View>
                          </>
                        ) : q?.question_type === 'FILL_IN_BLANKS' ? (
                          <View style={styles.answerBox}>
                            <Text fontSize={10} fontWeight="800" color="#57534E">
                              YOUR BLANKS
                            </Text>
                            {(q.answer_config?.blanks || []).map((b, bIdx) => (
                              <XStack
                                key={b.key || bIdx}
                                justify="space-between"
                                gap={8}
                                mt={4}
                              >
                                <Text fontSize={12} color="#57534E">
                                  {b.label || `Blank #${bIdx + 1}`}:
                                </Text>
                                <Text fontSize={12} fontWeight="800" color="#0F172A">
                                  {ans.answer_json?.values?.[b.key] || '—'}
                                  {b.unit ? ` ${b.unit}` : ''}
                                </Text>
                              </XStack>
                            ))}
                            {ans.answer_json?.working || ans.answer_text ? (
                              <YStack mt={6}>
                                <Text
                                  fontSize={10}
                                  fontWeight="800"
                                  color="#57534E"
                                >
                                  WORKING / FORMULA
                                </Text>
                                <Text
                                  fontSize={12}
                                  color="#1E293B"
                                  mt={2}
                                  lineHeight={20}
                                >
                                  {String(
                                    ans.answer_json?.working || ans.answer_text
                                  )}
                                </Text>
                              </YStack>
                            ) : null}
                          </View>
                        ) : (
                          <View style={styles.answerBox}>
                            <Text fontSize={10} fontWeight="800" color="#57534E">
                              YOUR ANSWER
                            </Text>
                            <Text
                              fontSize={12.5}
                              color="#0F172A"
                              mt={2}
                              lineHeight={20}
                            >
                              {ans.answer_text || 'No answer submitted'}
                              {q?.question_type === 'SHORT_ANSWER' &&
                              q.answer_config?.unit &&
                              ans.answer_text
                                ? ` ${q.answer_config.unit}`
                                : ''}
                            </Text>
                          </View>
                        )}

                        {Array.isArray(ans.attachments) &&
                        ans.attachments.length > 0 ? (
                          <YStack gap={4}>
                            <Text fontSize={10} fontWeight="800" color="#57534E">
                              PHOTO EVIDENCE ({ans.attachments.length})
                            </Text>
                            <XStack flexWrap="wrap" gap={8}>
                              {ans.attachments.map((photo, pIdx) => {
                                const uri = resolveMediaUrl(
                                  photo.url || photo.path
                                );
                                if (!uri) return null;
                                return (
                                  <TouchableOpacity
                                    key={photo.path || pIdx}
                                    style={styles.reviewThumb}
                                    activeOpacity={0.85}
                                    onPress={() => setLightboxUrl(uri)}
                                  >
                                    <Image
                                      source={{ uri }}
                                      style={styles.thumbImg}
                                    />
                                  </TouchableOpacity>
                                );
                              })}
                            </XStack>
                          </YStack>
                        ) : null}

                        {ans.grader_feedback ? (
                          <View style={styles.feedbackBox}>
                            <Text fontSize={10} fontWeight="800" color="#4338CA">
                              GRADER FEEDBACK
                            </Text>
                            <Text
                              fontSize={12}
                              color="#312E81"
                              mt={2}
                              lineHeight={19}
                            >
                              {ans.grader_feedback}
                            </Text>
                          </View>
                        ) : null}
                      </YStack>
                    </View>
                  );
                })}
              </YStack>
            </View>
          </YStack>
        ) : null}
      </ScrollView>

      {/* Sticky Bottom Question Navigation Bar */}
      {activeTab === 'test' &&
      questions.length > 0 &&
      !(isLimitReached && latestAttempt?.result !== 'PASSED') ? (
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 10) },
          ]}
        >
          <TouchableOpacity
            style={[styles.navBtn, currentIndex === 0 && styles.navBtnDisabled]}
            disabled={currentIndex === 0}
            onPress={goToPrev}
            activeOpacity={0.8}
          >
            <ChevronLeft size={18} color="#334155" />
            <Text fontSize={13} fontWeight="700" color="#334155">
              Prev
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.qCounterPill}
            onPress={() => setNavigatorOpen(true)}
            activeOpacity={0.75}
          >
            <Text fontSize={12} fontWeight="800" color="#5B21B6">
              Q {currentIndex + 1} / {questions.length}
            </Text>
          </TouchableOpacity>

          {currentIndex < questions.length - 1 ? (
            <TouchableOpacity
              style={styles.nextBtn}
              onPress={goToNext}
              activeOpacity={0.8}
            >
              <Text fontSize={13} fontWeight="800" color="#FFFFFF">
                Next
              </Text>
              <ChevronRight size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
              onPress={handlePressSubmit}
              disabled={submitting}
              activeOpacity={0.8}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Send size={14} color="#FFFFFF" />
                  <Text fontSize={13} fontWeight="800" color="#FFFFFF">
                    Submit
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      ) : null}

      {/* Question Navigator Grid Modal */}
      <Modal
        visible={navigatorOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setNavigatorOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setNavigatorOpen(false)}
        >
          <Pressable
            style={styles.navigatorSheet}
            onPress={(e) => e.stopPropagation()}
          >
            <XStack items="center" justify="space-between" mb={12}>
              <Text fontSize={15} fontWeight="800" color="#0F172A">
                Jump to Question
              </Text>
              <TouchableOpacity
                onPress={() => setNavigatorOpen(false)}
                activeOpacity={0.75}
              >
                <X size={18} color="#57534E" />
              </TouchableOpacity>
            </XStack>
            <XStack flexWrap="wrap" gap={8}>
              {questions.map((q, idx) => {
                const answered = isQuestionAnswerValid(q, answers[String(q.id)]);
                const isCurrent = idx === currentIndex;
                return (
                  <TouchableOpacity
                    key={q.id}
                    onPress={() => jumpToQuestion(idx)}
                    activeOpacity={0.75}
                    style={[
                      styles.gridCell,
                      answered && styles.gridCellAnswered,
                      isCurrent && styles.gridCellCurrent,
                    ]}
                  >
                    <Text
                      fontSize={13}
                      fontWeight="800"
                      color={
                        isCurrent
                          ? '#FFFFFF'
                          : answered
                          ? '#065F46'
                          : '#475569'
                      }
                    >
                      {idx + 1}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </XStack>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Full-Screen Photo Lightbox Modal */}
      <Modal
        visible={Boolean(lightboxUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxUrl(null)}
      >
        <View style={styles.lightboxBackdrop}>
          <TouchableOpacity
            style={[
              styles.lightboxClose,
              { top: Math.max(insets.top + 12, 24) },
            ]}
            onPress={() => setLightboxUrl(null)}
            activeOpacity={0.8}
          >
            <X size={22} color="#FFFFFF" />
          </TouchableOpacity>
          {lightboxUrl ? (
            <Image
              source={{ uri: lightboxUrl }}
              style={styles.lightboxImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F5F1E6',
  },
  centered: {
    flex: 1,
    backgroundColor: '#F5F1E6',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  errorCard: {
    width: '100%',
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
  },
  primaryBtn: {
    backgroundColor: '#6D28D9',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  secondaryBtn: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  header: {
    backgroundColor: '#FAF7EF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6DFCE',
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FFFDF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  timerNormal: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  timerWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  timerDanger: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FDA4AF',
  },
  tabToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FFFDF7',
    paddingHorizontal: 10,
  },
  tabToggleBtnActive: {
    backgroundColor: '#6D28D9',
    borderColor: '#6D28D9',
  },
  progressTrack: {
    height: 3,
    width: '100%',
    backgroundColor: '#EAE3D2',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#7C3AED',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 28,
    gap: 12,
  },
  resultBanner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  resultBannerSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  resultBannerInfo: {
    backgroundColor: '#F0F9FF',
    borderColor: '#7DD3FC',
  },
  resultBannerWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  limitCard: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 16,
    padding: 24,
  },
  questionCard: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  sectionBanner: {
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  qIndexBadge: {
    backgroundColor: '#EDE9FE',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  multiBadge: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  marksBadge: {
    backgroundColor: '#FAF7EF',
    borderWidth: 1,
    borderColor: '#DDD5C3',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  smallPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  requiredPill: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
  optionalPill: {
    backgroundColor: '#FAF7EF',
    borderColor: '#DDD5C3',
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D6CFC0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    lineHeight: 22,
  },
  textarea: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D6CFC0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 96,
    fontSize: 14,
    color: '#0F172A',
    lineHeight: 22,
  },
  unitBadge: {
    backgroundColor: '#EFE9DA',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6DFCE',
    backgroundColor: '#FFFDF7',
  },
  optionRowSelected: {
    borderColor: '#7C3AED',
    backgroundColor: '#F5F3FF',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioOuterSelected: {
    borderColor: '#6D28D9',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#6D28D9',
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxBoxSelected: {
    borderColor: '#6D28D9',
    backgroundColor: '#6D28D9',
  },
  letterBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#EFE9DA',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  evidenceBox: {
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#D8D0BE',
    backgroundColor: '#FAF7EF',
  },
  thumbWrap: {
    width: 78,
    height: 62,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    backgroundColor: '#FFFDF7',
  },
  thumbTouch: {
    width: '100%',
    height: '100%',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(15,23,42,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#D8D0BE',
    backgroundColor: '#FFFDF7',
  },
  uploadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#6D28D9',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
    backgroundColor: '#FFF1F2',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#FAF7EF',
    borderTopWidth: 1,
    borderTopColor: '#E6DFCE',
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FFFDF7',
  },
  navBtnDisabled: {
    opacity: 0.4,
  },
  qCounterPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#EDE9FE',
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#6D28D9',
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#059669',
  },
  attemptChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FFFDF7',
  },
  attemptChipActive: {
    backgroundColor: '#6D28D9',
    borderColor: '#6D28D9',
  },
  attemptChipPassed: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  scorecardBanner: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  scorecardPassed: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  scorecardPending: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  scorecardFailed: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FDA4AF',
  },
  scorecardIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewItem: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
  },
  reviewCorrect: {
    borderColor: '#A7F3D0',
    backgroundColor: '#F0FDF4',
  },
  reviewWrong: {
    borderColor: '#FECDD3',
    backgroundColor: '#FFF1F2',
  },
  reviewPending: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  reviewNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  marksPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  answerBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6DFCE',
    borderRadius: 10,
    padding: 10,
  },
  correctAnswerBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#34D399',
    borderRadius: 10,
    padding: 10,
  },
  reviewThumb: {
    width: 68,
    height: 54,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E6DFCE',
  },
  feedbackBox: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 10,
    padding: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  navigatorSheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFDF7',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6DFCE',
    padding: 16,
  },
  gridCell: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DDD5C3',
    backgroundColor: '#FAF7EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCellAnswered: {
    backgroundColor: '#D1FAE5',
    borderColor: '#6EE7B7',
  },
  gridCellCurrent: {
    backgroundColor: '#6D28D9',
    borderColor: '#6D28D9',
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  lightboxClose: {
    position: 'absolute',
    right: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  lightboxImage: {
    width: '100%',
    height: '80%',
  },
});
