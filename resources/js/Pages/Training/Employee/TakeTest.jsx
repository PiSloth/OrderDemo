import React, { useState, useEffect, useRef } from 'react';
import { Head, useForm, Link, usePage, router } from '@inertiajs/react';
import axios from 'axios';
import PhotoEvidenceLightbox from '../../../components/Training/PhotoEvidenceLightbox';
import { resizeImageIfNeeded } from '../../../utils/imageResize';
import {
  getQuestionValidationError,
  isQuestionAnswerValid,
  meaningfulTextLength,
} from '../../../utils/trainingAnswerValidation';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Radio,
  RadioGroup,
  Checkbox,
  FormControlLabel,
  Divider,
  Paper,
  Chip,
  Alert,
  Stack,
  CircularProgress,
  IconButton,
  Tooltip,
  LinearProgress,
  Snackbar,
  TextField,
  InputAdornment,
} from '@mui/material';

import {
  Quiz as QuizIcon,
  CheckCircle as CheckCircleIcon,
  Cancel as CancelIcon,
  ArrowBack as ArrowBackIcon,
  EmojiEvents as TrophyIcon,
  Replay as ReplayIcon,
  Send as SendIcon,
  Print as PrintIcon,
  Save as SaveIcon,
  Delete as DeleteIcon,
  History as HistoryIcon,
  Check as CheckIcon,
  Close as CloseIcon,
  NavigateNext as NavigateNextIcon,
  NavigateBefore as NavigateBeforeIcon,
  Security as SecurityIcon,
  Shield as ShieldIcon,
  Lock as LockIcon,
  Timer as TimerIcon,
  HourglassEmpty as HourglassIcon,
  PhotoCamera as PhotoCameraIcon,
  Upload as UploadIcon,
  ZoomIn as ZoomInIcon,
} from '@mui/icons-material';

export default function TakeTest({
  assignment = {},
  test = {},
  previousAttempts = [],
  canViewAttempts = false,
  selfResultExpiresAt = null,
}) {
  const { flash = {}, auth = {} } = usePage().props;
  const training = assignment.training || {};
  const questions = test.questions || [];
  const attemptLimit = Number(test.attempt_limit) || 1;
  const attemptsUsed = previousAttempts.length;
  const isLimitReached = attemptsUsed >= attemptLimit;

  const latestAttempt = previousAttempts[0] || null;
  const sections = test.sections || [];
  const timeLimitMinutes = Number(test.time_limit_minutes) || 0;
  const [activeTab, setActiveTab] = useState(
    latestAttempt &&
      (latestAttempt.result === 'PASSED' ||
        latestAttempt.result === 'PENDING_GRADING')
      ? 'history'
      : 'test'
  );
  const [selectedAttemptIndex, setSelectedAttemptIndex] = useState(0);
  const [hasLocalDraft, setHasLocalDraft] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const autoSubmittedRef = useRef(false);

  // Slide Card & Security States
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [isScreenProtected, setIsScreenProtected] = useState(false);
  const [securityAlert, setSecurityAlert] = useState(null);
  const [fieldNonce] = useState(() => Math.random().toString(36).slice(2, 8));
  const [uploadingPhotoForQ, setUploadingPhotoForQ] = useState(null);
  const [lightboxState, setLightboxState] = useState({ open: false, photos: [], index: 0 });
  const pickingFileRef = useRef(false);

  const openLightbox = (photos, index = 0) => {
    setLightboxState({ open: true, photos: photos || [], index });
  };

  const getAnswerTextVal = (ans) => {
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      return String(ans.text ?? '');
    }
    return String(ans ?? '');
  };

  const getAnswerAttachments = (ans) => {
    if (ans && typeof ans === 'object' && !Array.isArray(ans) && Array.isArray(ans.attachments)) {
      return ans.attachments;
    }
    return [];
  };

  const noSuggestInputProps = {
    autoComplete: 'new-password',
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'data-form-type': 'other',
    'data-lpignore': 'true',
  };

  const activeReviewAttempt = previousAttempts[selectedAttemptIndex] || latestAttempt;

  const storageKey = `training_test_answers_u${auth.user?.id || 'me'}_a${assignment.id}_t${test.id}`;
  const timerStorageKey = `${storageKey}_started_at`;

  const { data, setData, post, processing, errors } = useForm({
    answers: {},
    training_session_id: assignment.session_participants?.[0]?.training_session_id || null,
  });

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // 1. Initialize draft answers from localStorage if available
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          setData('answers', parsed);
          setHasLocalDraft(true);
        }
      }
    } catch (err) {
      console.warn('Could not load draft answers from localStorage', err);
    }
  }, [storageKey]);

  // 1b. Countdown Timer when test.time_limit_minutes is configured
  useEffect(() => {
    if (activeTab !== 'test' || !timeLimitMinutes || (isLimitReached && latestAttempt?.result !== 'PASSED')) {
      setRemainingSeconds(null);
      return;
    }

    let startedAt = null;
    try {
      const savedStart = Number(localStorage.getItem(timerStorageKey));
      if (savedStart && savedStart > 0) {
        startedAt = savedStart;
      } else {
        startedAt = Date.now();
        localStorage.setItem(timerStorageKey, String(startedAt));
      }
    } catch (err) {
      startedAt = Date.now();
    }

    const totalMs = timeLimitMinutes * 60 * 1000;
    const tick = () => {
      const left = Math.max(0, Math.floor((startedAt + totalMs - Date.now()) / 1000));
      setRemainingSeconds(left);
      if (left <= 0 && !autoSubmittedRef.current && !processing) {
        autoSubmittedRef.current = true;
        router.post(
          `/training/assignments/${assignment.id}/tests/${test.id}/submit`,
          { ...dataRef.current, auto_submitted: true },
          {
            onSuccess: () => {
              try {
                localStorage.removeItem(storageKey);
                localStorage.removeItem(timerStorageKey);
              } catch (e) {}
              setHasLocalDraft(false);
              setActiveTab('history');
              setSelectedAttemptIndex(0);
            },
          }
        );
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [activeTab, timeLimitMinutes, timerStorageKey, isLimitReached, latestAttempt?.result]);

  const formatTimer = (secs) => {
    if (secs === null || secs === undefined) return '';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // 2. Anti-Screenshot & Screen Capture Protection
  useEffect(() => {
    if (activeTab !== 'test') return;

    const handleWindowBlur = () => {
      if (pickingFileRef.current) return;
      setIsScreenProtected(true);
    };

    const handleVisibilityChange = () => {
      if (pickingFileRef.current) return;
      if (document.hidden) {
        setIsScreenProtected(true);
      }
    };

    const handleWindowFocus = () => {
      if (pickingFileRef.current) {
        setTimeout(() => {
          pickingFileRef.current = false;
        }, 400);
      }
    };

    const handleKeyDown = (e) => {
      // PrintScreen detection: clear clipboard immediately
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        try {
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText('');
          }
        } catch (err) {}
        setIsScreenProtected(true);
        setSecurityAlert('Screenshots and screen capture are prohibited during this assessment.');
      }

      // Block Ctrl+P / Cmd+P (Print)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        setSecurityAlert('Printing the assessment is prohibited.');
      }

      // Block Ctrl+S / Cmd+S (Save)
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
      }

      // Block Ctrl+U (View Source)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U')) {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e) => {
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        try {
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText('');
          }
        } catch (err) {}
        setIsScreenProtected(true);
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [activeTab]);

  // Helper to persist answer updates to localStorage
  const updateAnswersAndStorage = (newAnswers) => {
    setData('answers', newAnswers);
    const hasKeys = Object.keys(newAnswers).length > 0;
    setHasLocalDraft(hasKeys);
    try {
      if (hasKeys) {
        localStorage.setItem(storageKey, JSON.stringify(newAnswers));
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch (err) {
      console.warn('Could not save draft answers to localStorage', err);
    }
  };

  const handleSelectOption = (questionId, optionId) => {
    const updated = {
      ...data.answers,
      [questionId]: optionId,
    };
    updateAnswersAndStorage(updated);
  };

  const handleToggleOption = (questionId, optionId) => {
    const current = Array.isArray(data.answers[questionId])
      ? [...data.answers[questionId]]
      : [];
    const index = current.indexOf(optionId);
    if (index > -1) {
      current.splice(index, 1);
    } else {
      current.push(optionId);
    }
    const updated = {
      ...data.answers,
      [questionId]: current,
    };
    updateAnswersAndStorage(updated);
  };

  const handleTextAnswerChange = (questionId, value) => {
    const existing = data.answers[questionId];
    if (existing && typeof existing === 'object' && !Array.isArray(existing) && Array.isArray(existing.attachments)) {
      updateAnswersAndStorage({
        ...data.answers,
        [questionId]: {
          ...existing,
          text: value,
        },
      });
      return;
    }
    updateAnswersAndStorage({
      ...data.answers,
      [questionId]: value,
    });
  };

  const handleUploadEvidencePhotos = async (question, fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const maxPhotos = Math.max(1, Math.min(5, Number(question.answer_config?.max_photos) || 2));
    const currentAtt = getAnswerAttachments(data.answers[question.id]);
    const remainingSlots = maxPhotos - currentAtt.length;
    if (remainingSlots <= 0) {
      setSecurityAlert(`Maximum ${maxPhotos} photo(s) allowed for this question.`);
      return;
    }

    const toUpload = files.slice(0, remainingSlots);
    setUploadingPhotoForQ(question.id);
    const uploadedMeta = [];

    try {
      for (const rawFile of toUpload) {
        const { file } = await resizeImageIfNeeded(rawFile, {
          thresholdBytes: 2 * 1024 * 1024,
          maxBytes: 1 * 1024 * 1024,
        });
        const formData = new FormData();
        formData.append('photo', file);
        formData.append('question_id', String(question.id));
        const res = await axios.post(
          `/training/assignments/${assignment.id}/tests/${test.id}/upload-evidence`,
          formData,
          { headers: { 'Content-Type': 'multipart/form-data' } }
        );
        if (res.data?.path) {
          uploadedMeta.push(res.data);
        }
      }

      if (uploadedMeta.length > 0) {
        const prev = data.answers[question.id];
        const nextAttachments = [...getAnswerAttachments(prev), ...uploadedMeta];
        if (question.question_type === 'FILL_IN_BLANKS') {
          const base =
            prev && typeof prev === 'object' && !Array.isArray(prev)
              ? prev
              : { values: {}, working: '', attachments: [] };
          updateAnswersAndStorage({
            ...data.answers,
            [question.id]: { ...base, attachments: nextAttachments },
          });
        } else {
          updateAnswersAndStorage({
            ...data.answers,
            [question.id]: {
              text: getAnswerTextVal(prev),
              attachments: nextAttachments,
            },
          });
        }
      }
    } catch (err) {
      const msg =
        err?.response?.data?.errors?.photo?.[0] ||
        err?.response?.data?.message ||
        'Failed to upload photo. Please try a smaller image.';
      setSecurityAlert(msg);
    } finally {
      setUploadingPhotoForQ(null);
      setTimeout(() => {
        pickingFileRef.current = false;
      }, 300);
    }
  };

  const handleRemoveEvidencePhoto = async (question, index) => {
    const prev = data.answers[question.id];
    const currentAtt = [...getAnswerAttachments(prev)];
    const target = currentAtt[index];
    if (!target) return;

    currentAtt.splice(index, 1);
    if (question.question_type === 'FILL_IN_BLANKS') {
      const base =
        prev && typeof prev === 'object' && !Array.isArray(prev)
          ? prev
          : { values: {}, working: '', attachments: [] };
      updateAnswersAndStorage({
        ...data.answers,
        [question.id]: { ...base, attachments: currentAtt },
      });
    } else {
      updateAnswersAndStorage({
        ...data.answers,
        [question.id]: {
          text: getAnswerTextVal(prev),
          attachments: currentAtt,
        },
      });
    }

    if (target.path) {
      try {
        await axios.delete(
          `/training/assignments/${assignment.id}/tests/${test.id}/upload-evidence`,
          { data: { path: target.path } }
        );
      } catch (err) {
        // Ignore cleanup failure; path is already removed from draft
      }
    }
  };

  const renderPhotoEvidenceUploader = (q) => {
    const cfg = q.answer_config || {};
    if (!cfg.allow_photo_upload) return null;
    const maxPhotos = Math.max(1, Math.min(5, Number(cfg.max_photos) || 2));
    const attachments = getAnswerAttachments(data.answers[q.id]);
    const isUploading = uploadingPhotoForQ === q.id;
    const canAddMore = attachments.length < maxPhotos && !isUploading;

    return (
      <div className="mt-3 p-3 sm:p-3.5 rounded-xl border border-dashed border-[#D8D0BE] dark:border-slate-700 bg-[#FAF7EF]/80 dark:bg-slate-800/40 space-y-2.5">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <PhotoCameraIcon sx={{ fontSize: 15 }} className="text-violet-600 dark:text-violet-400" />
              <span>Photo Evidence</span>
              <Chip
                label={cfg.require_photo_upload ? 'Required' : 'Optional'}
                size="small"
                color={cfg.require_photo_upload ? 'error' : 'default'}
                variant="outlined"
                sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700 }}
              />
            </div>
            <p className="text-[10.5px] text-stone-500 dark:text-slate-400">
              Photos &gt; 2 MB are auto-resized to &le; 1 MB
            </p>
          </div>
          <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
            {attachments.length} / {maxPhotos} photo(s)
          </span>
        </div>

        {attachments.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {attachments.map((photo, idx) => (
              <div
                key={photo.path || idx}
                className="relative group aspect-[4/3] rounded-lg overflow-hidden border border-[#E6DFCE] dark:border-slate-700 bg-[#FFFDF7]"
              >
                <img
                  src={photo.url || `/storage/${String(photo.path).replace(/^\/+/, '')}`}
                  alt={photo.original_name || `Photo ${idx + 1}`}
                  onClick={() => openLightbox(attachments, idx)}
                  className="w-full h-full object-cover cursor-zoom-in"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveEvidencePhoto(q, idx)}
                  aria-label="Remove photo"
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600 touch-manipulation"
                >
                  <CloseIcon sx={{ fontSize: 13 }} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className={isUploading ? 'flex items-center' : 'grid grid-cols-2 gap-2 sm:flex sm:items-center'}>
          {isUploading ? (
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
              <CircularProgress size={14} />
              Optimizing &amp; uploading photo...
            </div>
          ) : (
            canAddMore && (
              <>
                <Button
                  component="label"
                  size="small"
                  variant="outlined"
                  startIcon={<PhotoCameraIcon sx={{ fontSize: 15 }} />}
                  onClick={() => {
                    pickingFileRef.current = true;
                  }}
                  sx={{
                    textTransform: 'none',
                    fontWeight: 700,
                    fontSize: '12px',
                    borderRadius: '10px',
                    minHeight: 40,
                    borderColor: '#D8D0BE',
                    color: '#334155',
                    bgcolor: '#FFFDF7',
                    '&:hover': { bgcolor: '#F5F1E6', borderColor: '#B8AE98' },
                  }}
                >
                  Take Photo
                  <input
                    hidden
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => {
                      handleUploadEvidencePhotos(q, e.target.files);
                      e.target.value = '';
                    }}
                  />
                </Button>

                <Button
                  component="label"
                  size="small"
                  variant="contained"
                  startIcon={<UploadIcon sx={{ fontSize: 15 }} />}
                  onClick={() => {
                    pickingFileRef.current = true;
                  }}
                  sx={{
                    textTransform: 'none',
                    fontWeight: 700,
                    fontSize: '12px',
                    borderRadius: '10px',
                    minHeight: 40,
                    bgcolor: '#6D28D9',
                    '&:hover': { bgcolor: '#5B21B6' },
                    boxShadow: 'none',
                  }}
                >
                  Upload Photo
                  <input
                    hidden
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      handleUploadEvidencePhotos(q, e.target.files);
                      e.target.value = '';
                    }}
                  />
                </Button>
              </>
            )
          )}
        </div>
      </div>
    );
  };

  const handleBlankValueChange = (questionId, blankKey, value) => {
    const prevObj =
      data.answers[questionId] && typeof data.answers[questionId] === 'object' && !Array.isArray(data.answers[questionId])
        ? data.answers[questionId]
        : { values: {}, working: '' };
    updateAnswersAndStorage({
      ...data.answers,
      [questionId]: {
        ...prevObj,
        values: {
          ...(prevObj.values || {}),
          [blankKey]: value,
        },
      },
    });
  };

  const handleBlankWorkingChange = (questionId, value) => {
    const prevObj =
      data.answers[questionId] && typeof data.answers[questionId] === 'object' && !Array.isArray(data.answers[questionId])
        ? data.answers[questionId]
        : { values: {}, working: '' };
    updateAnswersAndStorage({
      ...data.answers,
      [questionId]: {
        ...prevObj,
        values: prevObj.values || {},
        working: value,
      },
    });
  };

  const handleClearDraft = () => {
    if (confirm('Are you sure you want to clear your saved draft answers for this assessment?')) {
      updateAnswersAndStorage({});
    }
  };

  const isQuestionAnsweredCheck = (q) => {
    if (!q) return true;
    return isQuestionAnswerValid(q, data.answers[q.id]);
  };

  const renderMinCharCounter = (value, minLength) => {
    const min = Math.max(0, Number(minLength) || 0);
    if (min <= 0) return null;
    const len = meaningfulTextLength(value);
    const met = len >= min;
    return (
      <span
        className={`text-[11px] font-semibold tabular-nums ${
          met
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-amber-600 dark:text-amber-400'
        }`}
      >
        {len} / {min} min chars
      </span>
    );
  };

  const answeredCount = questions.filter((q) => isQuestionAnsweredCheck(q)).length;

  const remainingCount = Math.max(0, questions.length - answeredCount);

  const isCurrentQuestionAnswered = () => {
    return isQuestionAnsweredCheck(questions[currentQuestionIndex]);
  };

  const goToNextQuestion = () => {
    const currentQ = questions[currentQuestionIndex];
    if (!isQuestionAnswerValid(currentQ, data.answers[currentQ?.id])) {
      const errMsg = getQuestionValidationError(currentQ, data.answers[currentQ?.id]);
      setSecurityAlert(errMsg || 'Please complete this question before proceeding to the next.');
      return;
    }
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex((prev) => prev + 1);
    }
  };

  const goToPrevQuestion = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex((prev) => prev - 1);
    }
  };

  const jumpToQuestion = (idx) => {
    const currentQ = questions[currentQuestionIndex];
    if (idx > currentQuestionIndex && !isQuestionAnswerValid(currentQ, data.answers[currentQ?.id])) {
      const errMsg = getQuestionValidationError(currentQ, data.answers[currentQ?.id]);
      setSecurityAlert(errMsg || 'Please complete this question before moving forward.');
      return;
    }
    if (idx >= 0 && idx < questions.length) {
      setCurrentQuestionIndex(idx);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    // Validate required / min-length / anti-placeholder rules across all questions
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const cfg = q.answer_config || {};
      const hasStrictRule =
        ['SHORT_ANSWER', 'LONG_ANSWER'].includes(q.question_type)
          ? Boolean(cfg.is_required) || Number(cfg.min_length) > 0 || Boolean(cfg.allow_photo_upload && cfg.require_photo_upload)
          : q.question_type === 'FILL_IN_BLANKS'
          ? (cfg.blanks || []).some((b) => Boolean(b?.is_required) || Number(b?.min_length) > 0) ||
            Boolean(cfg.require_working && (cfg.working_required || Number(cfg.working_min_length) > 0)) ||
            Boolean(cfg.allow_photo_upload && cfg.require_photo_upload)
          : false;

      if (hasStrictRule) {
        const err = getQuestionValidationError(q, data.answers[q.id]);
        if (err) {
          setCurrentQuestionIndex(i);
          setSecurityAlert(`Q${i + 1}: ${err}`);
          return;
        }
      }
    }

    if (answeredCount < questions.length) {
      if (!confirm(`You have answered ${answeredCount} of ${questions.length} questions. Unanswered questions will be scored 0. Are you sure you want to submit?`)) {
        return;
      }
    }

    post(`/training/assignments/${assignment.id}/tests/${test.id}/submit`, {
      onSuccess: () => {
        try {
          localStorage.removeItem(storageKey);
          localStorage.removeItem(timerStorageKey);
        } catch (e) {}
        setHasLocalDraft(false);
        setActiveTab('history');
        setSelectedAttemptIndex(0);
      },
      onError: (errs) => {
        const firstErr = Object.values(errs || {})[0];
        if (firstErr) {
          setSecurityAlert(String(firstErr));
        }
      },
    });
  };

  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  return (
    <div className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Head title={`Take Test: ${test.title}`} />

      {/* Full-Width Sticky Warm-Ivory Top Header */}
      <header className="shrink-0 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip title="Back to My Trainings">
              <IconButton
                size="small"
                component={Link}
                href="/training/my-trainings"
                sx={{
                  border: '1px solid',
                  borderColor: '#DDD5C3',
                  bgcolor: '#FFFDF7',
                  borderRadius: '10px',
                  width: 34,
                  height: 34,
                  flexShrink: 0,
                  '&:hover': { bgcolor: '#F5F1E6' },
                }}
              >
                <ArrowBackIcon sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <QuizIcon sx={{ fontSize: 17 }} className="text-violet-700 dark:text-violet-400 shrink-0" />
                <span className="truncate text-[13.5px] sm:text-[15px] font-bold leading-snug text-slate-900 dark:text-white">
                  {test.title}
                </span>
                {training.code && (
                  <span className="hidden md:inline-flex shrink-0 rounded bg-[#EFE9DA] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                    {training.code}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Countdown Timer */}
            {activeTab === 'test' && timeLimitMinutes > 0 && remainingSeconds !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-extrabold tabular-nums ${
                  remainingSeconds <= 60
                    ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300 animate-pulse'
                    : remainingSeconds <= 300
                    ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                }`}
              >
                <TimerIcon sx={{ fontSize: 13 }} />
                {formatTimer(remainingSeconds)}
              </span>
            )}

            <span
              className={`hidden md:inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                isLimitReached
                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'border-[#DDD5C3] bg-[#FFFDF7] text-stone-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Attempt {attemptsUsed}/{attemptLimit}
            </span>

            <span className="hidden lg:inline-flex rounded-lg border border-[#DDD5C3] bg-[#FFFDF7] px-2 py-0.5 text-[11px] font-semibold text-stone-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
              Pass: {test.passing_score}%
            </span>

            {hasLocalDraft && (
              <Tooltip title="Clear saved draft answers">
                <IconButton size="small" onClick={handleClearDraft} sx={{ p: 0.6, color: 'text.secondary' }}>
                  <DeleteIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
            )}

            <Tooltip title="Copying and screen capture are restricted">
              <span className="hidden sm:flex h-7 w-7 items-center justify-center rounded-lg bg-[#EFE9DA] text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                <LockIcon sx={{ fontSize: 14 }} />
              </span>
            </Tooltip>

            {previousAttempts.length > 0 && (
              <Button
                size="small"
                variant={activeTab === 'history' ? 'contained' : 'outlined'}
                startIcon={<HistoryIcon sx={{ fontSize: 14 }} />}
                onClick={() => setActiveTab(activeTab === 'test' ? 'history' : 'test')}
                sx={{
                  textTransform: 'none',
                  height: 30,
                  fontSize: '11.5px',
                  fontWeight: 700,
                  borderRadius: '9px',
                  px: 1.25,
                  ...(activeTab === 'history'
                    ? { bgcolor: '#6D28D9', '&:hover': { bgcolor: '#5B21B6' } }
                    : { borderColor: '#DDD5C3', bgcolor: '#FFFDF7', color: '#334155' }),
                }}
              >
                {activeTab === 'test' ? `History (${previousAttempts.length})` : 'Test'}
              </Button>
            )}
          </div>
        </div>

        {/* Mobile Compact Stats Strip */}
        {questions.length > 0 && (
          <div className="flex sm:hidden items-center justify-center gap-2 border-t border-[#EAE3D2] px-3 py-1.5 text-[10.5px] font-bold text-stone-600 dark:border-slate-800 dark:text-slate-300 tabular-nums">
            <span>Attempt {attemptsUsed}/{attemptLimit}</span>
            <span className="text-stone-300 dark:text-slate-600">·</span>
            <span>Pass {test.passing_score}%</span>
          </div>
        )}

        {/* Top Edge Progress Bar */}
        {activeTab === 'test' && questions.length > 0 && (
          <div className="h-[3px] w-full bg-[#EAE3D2] dark:bg-slate-800">
            <div
              className="h-full bg-violet-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </header>

      {/* Scrollable Full-Height Center Exam Stage */}
      <main className="flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-8">
        <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col justify-start sm:justify-center space-y-3">
        {flash?.message && (
          <Alert
            severity={
              latestAttempt?.result === 'PASSED'
                ? 'success'
                : latestAttempt?.result === 'PENDING_GRADING'
                ? 'info'
                : 'warning'
            }
            className="rounded-xl shadow-sm py-1 px-3 text-xs"
          >
            {flash.message}
          </Alert>
        )}

        {/* Tab 1: Take Test Form */}
        {activeTab === 'test' && (
          <>
            {isLimitReached && latestAttempt?.result !== 'PASSED' ? (
              <Card elevation={0} className="border border-rose-300 bg-rose-50/50 dark:bg-rose-950/20 dark:border-rose-800 rounded-2xl p-6 text-center space-y-3">
                <CancelIcon color="error" sx={{ fontSize: 44 }} />
                <Typography variant="subtitle1" className="font-extrabold text-rose-900 dark:text-rose-200">
                  Maximum Attempt Limit Reached
                </Typography>
                <Typography variant="body2" className="text-rose-700 dark:text-rose-300 max-w-lg mx-auto text-xs">
                  You have used all <b>{attemptLimit}</b> allowable attempts for this training module. Please contact your trainer if you require an additional waiver.
                </Typography>
                {previousAttempts.length > 0 && (
                  <Button
                    variant="contained"
                    color="primary"
                    size="small"
                    onClick={() => setActiveTab('history')}
                    sx={{ textTransform: 'none', borderRadius: 2, mt: 1 }}
                  >
                    View Answer Breakdown & Correct Answers
                  </Button>
                )}
              </Card>
            ) : (
              <div
                className="space-y-2 secure-assessment select-none"
                onContextMenu={(e) => {
                  e.preventDefault();
                  setSecurityAlert('Right-click context menu is restricted during the assessment.');
                }}
                onCopy={(e) => {
                  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
                  e.preventDefault();
                  setSecurityAlert('Copying test questions or answers is restricted.');
                }}
                onCut={(e) => {
                  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
                  e.preventDefault();
                }}
                onDragStart={(e) => e.preventDefault()}
              >
                <style>{`
                  .secure-assessment {
                    -webkit-user-select: none !important;
                    -moz-user-select: none !important;
                    -ms-user-select: none !important;
                    user-select: none !important;
                    -webkit-touch-callout: none !important;
                  }
                  .secure-assessment input,
                  .secure-assessment textarea {
                    -webkit-user-select: text !important;
                    -moz-user-select: text !important;
                    -ms-user-select: text !important;
                    user-select: text !important;
                  }
                  .secure-assessment .MuiInputBase-input:focus,
                  .secure-assessment .MuiInputBase-input:focus-visible {
                    outline: none !important;
                    box-shadow: none !important;
                    border: 0 !important;
                  }
                  .secure-assessment .MuiInputBase-input {
                    line-height: 1.8 !important;
                  }
                  @media print {
                    body {
                      display: none !important;
                    }
                  }
                  .no-scrollbar::-webkit-scrollbar {
                    display: none;
                  }
                  .no-scrollbar {
                    -ms-overflow-style: none;
                    scrollbar-width: none;
                  }
                `}</style>

                {/* Security Privacy Overlay */}
                {isScreenProtected && (
                  <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/90 backdrop-blur-xl p-6 text-center text-white space-y-4 animate-in fade-in duration-200">
                    <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center ring-1 ring-amber-500/40">
                      <ShieldIcon sx={{ fontSize: 32 }} />
                    </div>
                    <div className="space-y-1">
                      <Typography variant="subtitle1" className="font-extrabold text-white">
                        Assessment Window Protected
                      </Typography>
                      <Typography variant="body2" className="text-slate-400 max-w-sm mx-auto text-xs">
                        Questions are concealed while window focus is lost or screen capture is active.
                      </Typography>
                    </div>
                    <Button
                      variant="contained"
                      color="primary"
                      size="small"
                      onClick={() => setIsScreenProtected(false)}
                      sx={{ textTransform: 'none', fontWeight: 800, borderRadius: 2, px: 3 }}
                    >
                      Resume Assessment
                    </Button>
                  </div>
                )}

                {/* Form: Slide View with Left/Right Floating Icon Buttons */}
                <form id="take-test-form" onSubmit={handleSubmit} autoComplete="off" className="pt-0.5">
                  {questions.length === 0 ? (
                    <Alert severity="info" className="rounded-xl text-xs py-1">
                      No questions have been published for this test yet.
                    </Alert>
                  ) : (
                    (() => {
                      const q = questions[currentQuestionIndex] || questions[0];
                      const qIndex = currentQuestionIndex;
                      const isAnswered = isQuestionAnsweredCheck(q);
                      const currentSection = q.pivot?.test_section_id
                        ? sections.find((s) => Number(s.id) === Number(q.pivot.test_section_id))
                        : null;

                      return (
                        <div className="space-y-3">
                        <div className="flex items-center gap-2 sm:gap-3.5">
                          {/* Floating Left Icon Button (Desktop / Laptop only) */}
                          <div className="hidden sm:inline-flex shrink-0">
                            <Tooltip title={currentQuestionIndex === 0 ? 'First Question' : 'Previous Question'}>
                              <span>
                                <IconButton
                                  size="small"
                                  disabled={currentQuestionIndex === 0}
                                  onClick={goToPrevQuestion}
                                  sx={{
                                    width: 42,
                                    height: 42,
                                    bgcolor: '#FFFDF7',
                                    color: '#334155',
                                    boxShadow: '0 2px 6px rgba(15,23,42,0.06)',
                                    border: '1px solid #DDD5C3',
                                    '&:hover': { bgcolor: '#FAF7EF' },
                                    '&.Mui-disabled': { opacity: 0.3 },
                                  }}
                                >
                                  <NavigateBeforeIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </div>

                          {/* Warm-Ivory Slide Question Card */}
                          <Card
                            key={q.id}
                            elevation={0}
                            className="flex-1 rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-sm dark:border-slate-800 dark:bg-slate-900 relative overflow-hidden"
                          >
                            {/* Watermark: Brain Box with Lightbulb */}
                            <div
                              className="absolute right-3 bottom-2 pointer-events-none select-none text-stone-400/10 dark:text-slate-300/10 flex items-center justify-center z-0"
                              aria-hidden="true"
                            >
                              <svg
                                width="140"
                                height="140"
                                viewBox="0 0 100 100"
                                fill="currentColor"
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-20 h-20 sm:w-32 sm:h-32"
                              >
                                <rect x="14" y="22" width="72" height="70" rx="14" fill="none" stroke="currentColor" strokeWidth="4" />
                                <path d="M14 44 H86" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 3" />
                                <path d="M50 4 C43 4 38 9 38 15 C38 19 41 22 43 24 V29 H57 V24 C59 22 62 19 62 15 C62 9 57 4 50 4 Z" fill="currentColor" />
                                <rect x="44" y="30" width="12" height="2.5" rx="1" fill="currentColor" />
                                <rect x="46" y="33.5" width="8" height="2" rx="1" fill="currentColor" />
                                <line x1="50" y1="0" x2="50" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                <line x1="33" y1="7" x2="35" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                <line x1="67" y1="7" x2="65" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                <path
                                  d="M36 52 C32 52 30 55 30 59 C30 62 32 65 34 66 C32 68 31 71 33 74 C35 77 39 78 42 77 C43 80 47 81 50 80 C53 81 57 80 58 77 C61 78 65 77 67 74 C69 71 68 68 66 66 C68 65 70 62 70 59 C70 55 68 52 64 52 C63 48 59 46 55 47 C53 45 47 45 45 47 C41 46 37 48 36 52 Z"
                                  fill="currentColor"
                                />
                                <path d="M50 50 V78" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                                <path d="M42 58 Q47 60 45 68" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
                                <path d="M58 58 Q53 60 55 68" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
                              </svg>
                            </div>

                            <CardContent className="p-4 sm:p-7 space-y-3.5 relative z-10">
                              {/* Section Header Badge (if sectioned) */}
                              {currentSection && (
                                <div className="space-y-1 px-3 py-2 rounded-xl bg-violet-50/70 dark:bg-violet-950/35 border border-violet-200/70 dark:border-violet-800/70">
                                  <div className="text-[11.5px] font-bold leading-[1.8] text-violet-900 dark:text-violet-200">
                                    {currentSection.title}
                                  </div>
                                  {currentSection.description && (
                                    <div className="text-[10.5px] leading-[1.8] text-violet-700/80 dark:text-violet-300/80">
                                      {currentSection.description}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Card Header: badges */}
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE3D2] dark:border-slate-800">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2.5 py-0.5 rounded-md bg-violet-100/80 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 font-bold text-[11px] tabular-nums">
                                    Question {qIndex + 1} of {questions.length}
                                  </span>
                                  {isAnswered && (
                                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                                      <CheckCircleIcon sx={{ fontSize: 13 }} /> Answered
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {q.question_type === 'MULTI_SELECT' && (
                                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                                      Multi-Select
                                    </span>
                                  )}
                                  <span className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2 py-0.5 text-[10.5px] font-bold text-stone-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                                    {q.marks} pt
                                  </span>
                                </div>
                              </div>

                              {/* Question Title (comfortable line-height for Myanmar diacritics) */}
                              <div className="space-y-1">
                                <Typography
                                  className="text-[14.5px] sm:text-[15.5px] font-bold text-slate-900 dark:text-slate-100"
                                  sx={{ lineHeight: 1.85 }}
                                >
                                  {q.question}
                                </Typography>
                                {q.question_type === 'MULTI_SELECT' && (
                                  <Typography className="text-[11px] text-violet-700 dark:text-violet-300 font-semibold block">
                                    (Check all correct answers)
                                  </Typography>
                                )}
                              </div>

                              {/* Answer Input Area */}
                              {q.question_type === 'SHORT_ANSWER' ? (
                                <div className="space-y-1.5 pt-1">
                                  {(q.answer_config?.is_required || Number(q.answer_config?.min_length) > 0) && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                      <div>
                                        {q.answer_config?.is_required && (
                                          <span className="inline-flex items-center rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                                            * Required
                                          </span>
                                        )}
                                      </div>
                                      {renderMinCharCounter(getAnswerTextVal(data.answers[q.id]), q.answer_config?.min_length)}
                                    </div>
                                  )}
                                  <TextField
                                    fullWidth
                                    size="small"
                                    name={`q_${q.id}_${fieldNonce}`}
                                    autoComplete="off"
                                    inputProps={noSuggestInputProps}
                                    type={q.answer_config?.input_type === 'number' ? 'text' : 'text'}
                                    inputMode={q.answer_config?.input_type === 'number' ? 'decimal' : 'text'}
                                    placeholder={
                                      q.answer_config?.input_type === 'number'
                                        ? 'Enter numeric answer...'
                                        : 'Type your answer...'
                                    }
                                    value={getAnswerTextVal(data.answers[q.id])}
                                    onChange={(e) => handleTextAnswerChange(q.id, e.target.value)}
                                    InputProps={
                                      q.answer_config?.unit
                                        ? {
                                            endAdornment: (
                                              <InputAdornment position="end">
                                                <span className="text-xs font-bold text-slate-500">
                                                  {q.answer_config.unit}
                                                </span>
                                              </InputAdornment>
                                            ),
                                          }
                                        : undefined
                                    }
                                  />
                                  {getQuestionValidationError(q, data.answers[q.id]) &&
                                    getAnswerTextVal(data.answers[q.id]).trim() !== '' && (
                                      <Typography className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                        {getQuestionValidationError(q, data.answers[q.id])}
                                      </Typography>
                                    )}
                                  {renderPhotoEvidenceUploader(q)}
                                </div>
                              ) : q.question_type === 'FILL_IN_BLANKS' ? (
                                <div className="space-y-2.5 pt-1">
                                  {(q.answer_config?.blanks || []).map((blank, bIdx) => {
                                    const blankVal = data.answers[q.id]?.values?.[blank.key] ?? '';
                                    return (
                                      <div key={blank.key || bIdx} className="space-y-0.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex items-center gap-1">
                                            {blank.label && (
                                              <Typography
                                                className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-300"
                                                sx={{ lineHeight: 1.8 }}
                                              >
                                                {blank.label}
                                              </Typography>
                                            )}
                                            {blank.is_required && (
                                              <span
                                                title="Required"
                                                className="text-xs font-extrabold text-rose-600 dark:text-rose-400"
                                              >
                                                *
                                              </span>
                                            )}
                                          </div>
                                          {renderMinCharCounter(blankVal, blank.min_length)}
                                        </div>
                                        <TextField
                                          fullWidth
                                          size="small"
                                          name={`q_${q.id}_b_${blank.key}_${fieldNonce}`}
                                          autoComplete="off"
                                          inputProps={noSuggestInputProps}
                                          inputMode={blank.input_type === 'number' ? 'decimal' : 'text'}
                                          placeholder={`Enter value for ${blank.label || `blank #${bIdx + 1}`}...`}
                                          value={blankVal}
                                          onChange={(e) =>
                                            handleBlankValueChange(q.id, blank.key, e.target.value)
                                          }
                                          InputProps={
                                            blank.unit
                                              ? {
                                                  endAdornment: (
                                                    <InputAdornment position="end">
                                                      <span className="text-xs font-bold text-slate-500">
                                                        {blank.unit}
                                                      </span>
                                                    </InputAdornment>
                                                  ),
                                                }
                                              : undefined
                                          }
                                        />
                                      </div>
                                    );
                                  })}

                                  {q.answer_config?.require_working && (
                                    <div className="pt-2 space-y-1">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5">
                                          <Typography className="text-[11.5px] font-bold text-indigo-700 dark:text-indigo-300">
                                            Step-by-Step Formula / Working
                                          </Typography>
                                          {q.answer_config?.working_required && (
                                            <span className="inline-flex items-center rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                                              * Required
                                            </span>
                                          )}
                                        </div>
                                        {renderMinCharCounter(data.answers[q.id]?.working ?? '', q.answer_config?.working_min_length)}
                                      </div>
                                      <TextField
                                        fullWidth
                                        multiline
                                        minRows={4}
                                        size="small"
                                        name={`q_${q.id}_working_${fieldNonce}`}
                                        autoComplete="off"
                                        inputProps={noSuggestInputProps}
                                        placeholder="Show your calculation steps and formula..."
                                        value={data.answers[q.id]?.working ?? ''}
                                        onChange={(e) => handleBlankWorkingChange(q.id, e.target.value)}
                                      />
                                    </div>
                                  )}
                                  {renderPhotoEvidenceUploader(q)}
                                </div>
                              ) : q.question_type === 'LONG_ANSWER' ? (
                                <div className="space-y-1 pt-1">
                                  {(q.answer_config?.is_required || Number(q.answer_config?.min_length) > 0) && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                      <div>
                                        {q.answer_config?.is_required && (
                                          <span className="inline-flex items-center rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                                            * Required
                                          </span>
                                        )}
                                      </div>
                                      {renderMinCharCounter(getAnswerTextVal(data.answers[q.id]), q.answer_config?.min_length)}
                                    </div>
                                  )}
                                  <TextField
                                    fullWidth
                                    multiline
                                    minRows={5}
                                    size="small"
                                    name={`q_${q.id}_long_${fieldNonce}`}
                                    autoComplete="off"
                                    inputProps={noSuggestInputProps}
                                    placeholder={
                                      q.answer_config?.placeholder ||
                                      'Write your detailed answer here...'
                                    }
                                    value={getAnswerTextVal(data.answers[q.id])}
                                    onChange={(e) => handleTextAnswerChange(q.id, e.target.value)}
                                  />
                                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                    <span className="font-medium text-amber-700 dark:text-amber-400">
                                      {getQuestionValidationError(q, data.answers[q.id]) &&
                                      getAnswerTextVal(data.answers[q.id]).trim() !== ''
                                        ? getQuestionValidationError(q, data.answers[q.id])
                                        : ''}
                                    </span>
                                    <Typography className="text-[10.5px] text-slate-400 text-right tabular-nums">
                                      {meaningfulTextLength(getAnswerTextVal(data.answers[q.id]))} meaningful / {getAnswerTextVal(data.answers[q.id]).length} total chars
                                    </Typography>
                                  </div>
                                  {renderPhotoEvidenceUploader(q)}
                                </div>
                              ) : q.question_type === 'MULTI_SELECT' ? (
                                <div className="space-y-2">
                                  {(q.options || []).map((opt, oIndex) => {
                                    const letter = String.fromCharCode(65 + oIndex);
                                    const isSelected = Array.isArray(data.answers[q.id]) && data.answers[q.id].includes(opt.id);
                                    return (
                                      <div
                                        key={opt.id}
                                        onClick={() => handleToggleOption(q.id, opt.id)}
                                        className={`min-h-[46px] py-2.5 px-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 select-none touch-manipulation ${
                                          isSelected
                                            ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/40 dark:border-violet-600 ring-1 ring-violet-500/25'
                                            : 'border-[#E6DFCE] dark:border-slate-800 hover:border-[#CFC5B0] dark:hover:border-slate-700 bg-[#FFFDF7] dark:bg-slate-900/50'
                                        }`}
                                      >
                                        <Checkbox
                                          checked={isSelected}
                                          onChange={() => handleToggleOption(q.id, opt.id)}
                                          size="small"
                                          sx={{ p: 0.25, mt: 0.2, color: '#94A3B8', '&.Mui-checked': { color: '#6D28D9' } }}
                                        />
                                        <span className="mt-0.5 w-6 h-6 rounded-md bg-[#EFE9DA] dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                                          {letter}
                                        </span>
                                        <span className="text-[13.5px] sm:text-[14px] font-medium text-slate-800 dark:text-slate-200 flex-1 leading-[1.85]">
                                          {opt.answer}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <RadioGroup
                                  value={data.answers[q.id] || ''}
                                  onChange={(e) => handleSelectOption(q.id, Number(e.target.value))}
                                  className="space-y-2"
                                >
                                  {(q.options || []).map((opt, oIndex) => {
                                    const letter = String.fromCharCode(65 + oIndex);
                                    const isSelected = data.answers[q.id] === opt.id;
                                    return (
                                      <div
                                        key={opt.id}
                                        onClick={() => handleSelectOption(q.id, opt.id)}
                                        className={`min-h-[46px] py-2.5 px-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 select-none touch-manipulation ${
                                          isSelected
                                            ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/40 dark:border-violet-600 ring-1 ring-violet-500/25'
                                            : 'border-[#E6DFCE] dark:border-slate-800 hover:border-[#CFC5B0] dark:hover:border-slate-700 bg-[#FFFDF7] dark:bg-slate-900/50'
                                        }`}
                                      >
                                        <Radio
                                          value={opt.id}
                                          checked={isSelected}
                                          size="small"
                                          sx={{ p: 0.25, mt: 0.2, color: '#94A3B8', '&.Mui-checked': { color: '#6D28D9' } }}
                                        />
                                        <span className="mt-0.5 w-6 h-6 rounded-md bg-[#EFE9DA] dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                                          {letter}
                                        </span>
                                        <span className="text-[13.5px] sm:text-[14px] font-medium text-slate-800 dark:text-slate-200 flex-1 leading-[1.85]">
                                          {opt.answer}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </RadioGroup>
                              )}

                              {/* Submit Button at end of slide card on the LAST question once answer is selected */}
                              {qIndex === questions.length - 1 && isAnswered && (
                                <div className="pt-3 flex justify-end border-t border-[#EAE3D2] dark:border-slate-800">
                                  <Button
                                    type="submit"
                                    variant="contained"
                                    color="success"
                                    size="small"
                                    disabled={processing}
                                    startIcon={processing ? <CircularProgress size={14} color="inherit" /> : <SendIcon sx={{ fontSize: 15 }} />}
                                    sx={{
                                      textTransform: 'none',
                                      fontWeight: 800,
                                      borderRadius: '10px',
                                      px: 3,
                                      py: 0.9,
                                      fontSize: '13px',
                                      width: { xs: '100%', sm: 'auto' },
                                      boxShadow: 1,
                                    }}
                                  >
                                    {processing ? 'Submitting Answers...' : 'Submit Assessment'}
                                  </Button>
                                </div>
                              )}
                            </CardContent>
                          </Card>

                          {/* Floating Right Icon Button (Desktop / Laptop only) */}
                          <div className="hidden sm:inline-flex shrink-0">
                            {currentQuestionIndex < questions.length - 1 ? (
                              <Tooltip title="Next Question">
                                <IconButton
                                  size="small"
                                  onClick={goToNextQuestion}
                                  sx={{
                                    width: 42,
                                    height: 42,
                                    bgcolor: '#6D28D9',
                                    color: 'white',
                                    boxShadow: '0 3px 8px rgba(109,40,217,0.28)',
                                    '&:hover': { bgcolor: '#5B21B6' },
                                  }}
                                >
                                  <NavigateNextIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            ) : (
                              isAnswered && (
                                <Tooltip title="Submit Assessment">
                                  <IconButton
                                    size="small"
                                    type="submit"
                                    color="success"
                                    disabled={processing}
                                    sx={{
                                      width: 42,
                                      height: 42,
                                      bgcolor: 'success.main',
                                      color: 'white',
                                      boxShadow: 2,
                                      '&:hover': { bgcolor: 'success.dark' },
                                    }}
                                  >
                                    {processing ? <CircularProgress size={16} color="inherit" /> : <SendIcon sx={{ fontSize: 16 }} />}
                                  </IconButton>
                                </Tooltip>
                              )
                            )}
                          </div>
                        </div>

                        {/* Subtle Progress Summary Below Card (Desktop) */}
                        <div className="hidden sm:flex items-center justify-center gap-3 px-14 pt-1">
                          <div className="h-1.5 flex-1 max-w-md overflow-hidden rounded-full bg-[#E6DFCE] dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-violet-600 transition-all duration-300"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          <span className="text-[11.5px] font-semibold text-stone-500 dark:text-slate-400 tabular-nums">
                            {answeredCount} / {questions.length} answered ({progressPct}%)
                          </span>
                        </div>
                        </div>
                      );
                    })()
                  )}
                </form>

                {/* Snackbar Security & Validation Alert (positioned above mobile footer) */}
                <Snackbar
                  open={Boolean(securityAlert)}
                  autoHideDuration={3000}
                  onClose={() => setSecurityAlert(null)}
                  message={securityAlert}
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                  sx={{ bottom: { xs: 78, sm: 24 } }}
                />
              </div>
            )}
          </>
        )}

        {/* Tab 2: Result & Correct Answers Breakdown */}
        {activeTab === 'history' && activeReviewAttempt && (
          <div className="space-y-6">
            {/* Attempt Switcher if multiple attempts exist */}
            {previousAttempts.length > 1 && (
              <Paper elevation={0} className="p-3 rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between gap-2 flex-wrap">
                <Typography variant="subtitle2" className="font-bold text-slate-700 dark:text-slate-300 pl-2">
                  Select Attempt to Inspect:
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap">
                  {previousAttempts.map((att, idx) => (
                    <Button
                      key={att.id || idx}
                      size="small"
                      variant={selectedAttemptIndex === idx ? 'contained' : 'outlined'}
                      color={att.result === 'PASSED' ? 'success' : 'inherit'}
                      onClick={() => setSelectedAttemptIndex(idx)}
                      sx={{ textTransform: 'none', borderRadius: 2, fontWeight: 700 }}
                    >
                      Attempt #{att.attempt_number || previousAttempts.length - idx} ({att.percentage}%)
                    </Button>
                  ))}
                </Stack>
              </Paper>
            )}

            {/* Scorecard Banner */}
            <Card
              elevation={0}
              className={`border rounded-2xl p-6 ${
                activeReviewAttempt.result === 'PASSED'
                  ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-800'
                  : activeReviewAttempt.result === 'PENDING_GRADING'
                  ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800'
                  : 'border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                      activeReviewAttempt.result === 'PASSED'
                        ? 'bg-emerald-600 text-white'
                        : activeReviewAttempt.result === 'PENDING_GRADING'
                        ? 'bg-amber-500 text-white'
                        : 'bg-rose-600 text-white'
                    }`}
                  >
                    {activeReviewAttempt.result === 'PASSED' ? (
                      <TrophyIcon sx={{ fontSize: 32 }} />
                    ) : activeReviewAttempt.result === 'PENDING_GRADING' ? (
                      <HourglassIcon sx={{ fontSize: 32 }} />
                    ) : (
                      <CancelIcon sx={{ fontSize: 32 }} />
                    )}
                  </div>
                  <div>
                    <Typography variant="h5" className="font-extrabold text-slate-900 dark:text-slate-100">
                      {activeReviewAttempt.result === 'PENDING_GRADING'
                        ? 'Awaiting Grader Review'
                        : `Score: ${activeReviewAttempt.score} / ${activeReviewAttempt.max_score} (${activeReviewAttempt.percentage}%)`}
                    </Typography>
                    <Typography variant="body2" className="text-slate-600 dark:text-slate-300">
                      Result:{' '}
                      <b
                        className={
                          activeReviewAttempt.result === 'PASSED'
                            ? 'text-emerald-700 font-extrabold'
                            : activeReviewAttempt.result === 'PENDING_GRADING'
                            ? 'text-amber-700 font-extrabold'
                            : 'text-rose-700 font-extrabold'
                        }
                      >
                        {activeReviewAttempt.result === 'PENDING_GRADING'
                          ? 'PENDING GRADING'
                          : activeReviewAttempt.result}
                      </b>{' '}
                      • Attempt #{activeReviewAttempt.attempt_number} • Target: <b>{test.passing_score}%</b>
                    </Typography>
                    {activeReviewAttempt.result === 'PENDING_GRADING' ? (
                      <Typography variant="caption" className="text-amber-700 dark:text-amber-300 block">
                        Auto-graded score so far: {activeReviewAttempt.score} / {activeReviewAttempt.max_score} pts. Final score will be published after your assigned grader reviews written answers.
                      </Typography>
                    ) : (
                      activeReviewAttempt.grader && (
                        <Typography variant="caption" className="text-slate-500 dark:text-slate-400 block">
                          Graded by: <b>{activeReviewAttempt.grader.name}</b>
                        </Typography>
                      )
                    )}
                    <Typography variant="caption" className="text-slate-500 dark:text-slate-400 block">
                      Submitted on {activeReviewAttempt.submitted_at ? new Date(activeReviewAttempt.submitted_at).toLocaleString() : 'N/A'}
                    </Typography>
                    {activeReviewAttempt.result === 'PASSED' && selfResultExpiresAt && (
                      <Typography variant="caption" className="text-amber-700 dark:text-amber-300 font-semibold block mt-0.5">
                        Result viewable until {new Date(selfResultExpiresAt).toLocaleString()} (2 days after grading finalized).
                      </Typography>
                    )}
                  </div>
                </div>

                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Button
                    variant="outlined"
                    color="inherit"
                    component={Link}
                    href={`/training/assignments/${assignment.id}/scorecard`}
                    startIcon={<PrintIcon />}
                    sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}
                  >
                    Official Scorecard
                  </Button>

                  {activeReviewAttempt.result === 'FAILED' && !isLimitReached && (
                    <Button
                      variant="contained"
                      color="primary"
                      startIcon={<ReplayIcon />}
                      onClick={() => setActiveTab('test')}
                      sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}
                    >
                      Retake Assessment
                    </Button>
                  )}
                </Stack>
              </div>
            </Card>

            {/* Answer Logs / Correct Answer Question Review */}
            <Card elevation={0} className="border border-[#E6DFCE] dark:border-slate-800 rounded-2xl shadow-sm bg-[#FFFDF7] dark:bg-slate-900">
              <CardContent className="p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <Typography variant="h6" className="font-bold text-slate-900 dark:text-slate-100">
                      Question Review & Correct Answers
                    </Typography>
                    <Typography variant="caption" className="text-slate-500 dark:text-slate-400 block">
                      Review each question, your submitted response, and the verified correct answer.
                    </Typography>
                  </div>

                  <Stack direction="row" spacing={1}>
                    <Chip
                      icon={<CheckIcon sx={{ fontSize: '14px !important' }} />}
                      label={`${(activeReviewAttempt.answers || []).filter((a) => a.is_correct).length} Passed`}
                      size="small"
                      color="success"
                      variant="outlined"
                      sx={{ fontWeight: 700 }}
                    />
                    <Chip
                      icon={<CloseIcon sx={{ fontSize: '14px !important' }} />}
                      label={`${(activeReviewAttempt.answers || []).filter((a) => !a.is_correct).length} Failed`}
                      size="small"
                      color="error"
                      variant="outlined"
                      sx={{ fontWeight: 700 }}
                    />
                  </Stack>
                </div>

                <div className="space-y-4 pt-2">
                  {(activeReviewAttempt.answers || []).map((ans, idx) => {
                    const q = ans.question || {};
                    const allOptions = q.options || [];
                    const correctOptions = allOptions.filter((o) => o.is_correct);
                    const isObjective = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE'].includes(q.question_type);
                    const isPending = ans.grading_status === 'PENDING';
                    const typeLabels = {
                      MULTI_SELECT: 'Multi-Select',
                      TRUE_FALSE: 'True / False',
                      MULTIPLE_CHOICE: 'Multiple Choice',
                      SHORT_ANSWER: 'Short Answer',
                      FILL_IN_BLANKS: 'Fill in Blanks',
                      LONG_ANSWER: 'Long Answer',
                    };

                    // Candidate chosen answer string for objective questions
                    const selectedAnswers =
                      ans.selected_options && ans.selected_options.length > 0
                        ? ans.selected_options.map((opt) => opt.answer).join(', ')
                        : ans.selected_option?.answer || (
                            <span className="italic text-slate-400">No answer selected</span>
                          );

                    const correctAnswersText =
                      correctOptions.length > 0
                        ? correctOptions.map((o) => o.answer).join(', ')
                        : 'No correct answer marked';

                    return (
                      <Paper
                        key={ans.id || idx}
                        elevation={0}
                        className={`p-5 rounded-2xl border transition-all ${
                          isPending
                            ? 'border-amber-200 bg-amber-50/40 dark:bg-amber-950/20 dark:border-amber-800'
                            : ans.is_correct
                            ? 'border-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/20 dark:border-emerald-800'
                            : 'border-rose-200 bg-rose-50/40 dark:bg-rose-950/20 dark:border-rose-800'
                        }`}
                      >
                        {/* Question Title & Points Header */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 mt-0.5 ${
                                isPending ? 'bg-amber-500' : ans.is_correct ? 'bg-emerald-600' : 'bg-rose-600'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div>
                              <Typography
                                variant="subtitle1"
                                className="font-bold text-slate-900 dark:text-slate-100"
                                sx={{ lineHeight: 1.85 }}
                              >
                                {q.question || `Question #${idx + 1}`}
                              </Typography>
                              <Typography variant="caption" className="text-slate-500 font-medium">
                                Type: {typeLabels[q.question_type] || q.question_type}
                              </Typography>
                            </div>
                          </div>

                          <Chip
                            icon={
                              isPending ? (
                                <HourglassIcon sx={{ fontSize: '14px !important' }} />
                              ) : ans.is_correct ? (
                                <CheckCircleIcon sx={{ fontSize: '14px !important' }} />
                              ) : (
                                <CancelIcon sx={{ fontSize: '14px !important' }} />
                              )
                            }
                            label={
                              isPending
                                ? `Awaiting Grader (${q.marks || 1} pts)`
                                : `${ans.marks_obtained ?? 0} / ${q.marks || 1} pts`
                            }
                            size="small"
                            color={isPending ? 'warning' : ans.is_correct ? 'success' : 'error'}
                            sx={{ fontWeight: 800, fontSize: '0.75rem', px: 0.5 }}
                          />
                        </div>

                        <Divider className="my-3 opacity-60" />

                        {/* Answers comparison section */}
                        <div className="space-y-2.5 text-xs">
                          {isObjective ? (
                            <>
                              <div
                                className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                                  ans.is_correct
                                    ? 'bg-emerald-100/50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                                    : 'bg-rose-100/50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-200'
                                }`}
                              >
                                <span className="font-bold uppercase tracking-wider text-[11px] shrink-0">
                                  Your Answer:
                                </span>
                                <span className="font-semibold">{selectedAnswers}</span>
                              </div>

                              <div className="p-3 rounded-xl border bg-white dark:bg-slate-800/80 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-300 flex items-start gap-2.5 shadow-sm">
                                <span className="font-bold uppercase tracking-wider text-[11px] text-emerald-700 dark:text-emerald-400 shrink-0 flex items-center gap-1">
                                  <CheckCircleIcon sx={{ fontSize: 15 }} /> Correct Answer:
                                </span>
                                <span className="font-bold">{correctAnswersText}</span>
                              </div>

                              {allOptions.length > 0 && (
                                <div className="pt-2 pl-2 space-y-1">
                                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                                    Options Breakdown:
                                  </span>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                                    {allOptions.map((opt, oIdx) => {
                                      const letter = String.fromCharCode(65 + oIdx);
                                      const isOptionCorrect = !!opt.is_correct;
                                      return (
                                        <div
                                          key={opt.id || oIdx}
                                          className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-1.5 ${
                                            isOptionCorrect
                                              ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 font-bold text-emerald-900 dark:text-emerald-200'
                                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                          }`}
                                        >
                                          <span>
                                            <b>{letter}.</b> {opt.answer}
                                          </span>
                                          {isOptionCorrect && (
                                            <Chip
                                              label="Correct"
                                              size="small"
                                              color="success"
                                              sx={{ height: 18, fontSize: '0.65rem', fontWeight: 800 }}
                                            />
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </>
                          ) : q.question_type === 'FILL_IN_BLANKS' ? (
                            <div className="space-y-2">
                              <div className="p-3 rounded-xl border bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 space-y-1.5">
                                <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500 block">
                                  Your Blanks:
                                </span>
                                {(q.answer_config?.blanks || []).map((blank, bIdx) => (
                                  <div key={blank.key || bIdx} className="flex justify-between gap-2 text-xs">
                                    <span className="text-slate-600 dark:text-slate-400">
                                      {blank.label || `Blank #${bIdx + 1}`}:
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-slate-100">
                                      {ans.answer_json?.values?.[blank.key] || '—'}
                                      {blank.unit ? ` ${blank.unit}` : ''}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              {(ans.answer_json?.working || ans.answer_text) && (
                                <div className="p-3 rounded-xl border bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700">
                                  <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500 block mb-1">
                                    Your Working / Formula:
                                  </span>
                                  <div className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                                    {ans.answer_json?.working || ans.answer_text}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="p-3 rounded-xl border bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700">
                              <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500 block mb-1">
                                Your Answer:
                              </span>
                              <div className="whitespace-pre-wrap font-medium text-slate-900 dark:text-slate-100">
                                {ans.answer_text || <span className="italic text-slate-400">No answer submitted</span>}
                                {q.question_type === 'SHORT_ANSWER' && q.answer_config?.unit && ans.answer_text
                                  ? ` ${q.answer_config.unit}`
                                  : ''}
                              </div>
                            </div>
                          )}

                          {Array.isArray(ans.attachments) && ans.attachments.length > 0 && (
                            <div className="p-3 rounded-xl border bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 space-y-1.5">
                              <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500 block">
                                Uploaded Photo Evidence ({ans.attachments.length}):
                              </span>
                              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                {ans.attachments.map((photo, pIdx) => (
                                  <button
                                    key={photo.path || pIdx}
                                    type="button"
                                    onClick={() => openLightbox(ans.attachments, pIdx)}
                                    className="group relative aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50"
                                  >
                                    <img
                                      src={photo.url || `/storage/${String(photo.path).replace(/^\/+/, '')}`}
                                      alt={photo.original_name || `Photo ${pIdx + 1}`}
                                      className="w-full h-full object-cover"
                                    />
                                    <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 flex items-center justify-center transition-colors">
                                      <ZoomInIcon sx={{ fontSize: 18 }} className="text-white opacity-0 group-hover:opacity-100" />
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {ans.grader_feedback && (
                            <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-200">
                              <span className="font-bold uppercase tracking-wider text-[11px] block mb-0.5">
                                Grader Feedback:
                              </span>
                              <div className="whitespace-pre-wrap">{ans.grader_feedback}</div>
                            </div>
                          )}
                        </div>
                      </Paper>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
        </div>
      </main>

      {/* Non-Overlapping Sticky Mobile Footer Navigation */}
      {activeTab === 'test' && questions.length > 0 && !(isLimitReached && latestAttempt?.result !== 'PASSED') && (
        <footer className="sm:hidden shrink-0 border-t border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center justify-between gap-2">
            <Button
              size="small"
              variant="outlined"
              disabled={currentQuestionIndex === 0}
              onClick={goToPrevQuestion}
              startIcon={<NavigateBeforeIcon sx={{ fontSize: 18 }} />}
              sx={{
                textTransform: 'none',
                fontWeight: 700,
                borderRadius: '10px',
                minWidth: 92,
                minHeight: 42,
                fontSize: '12px',
                borderColor: '#DDD5C3',
                bgcolor: '#FFFDF7',
                color: '#334155',
              }}
            >
              Prev
            </Button>

            <div className="min-w-0 text-center">
              <span className="block text-xs font-extrabold text-slate-900 dark:text-white tabular-nums">
                Q {currentQuestionIndex + 1} / {questions.length}
              </span>
              <span className="block text-[10.5px] font-semibold text-stone-500 dark:text-slate-400 tabular-nums">
                {answeredCount} answered
              </span>
            </div>

            {currentQuestionIndex < questions.length - 1 ? (
              <Button
                size="small"
                variant="contained"
                onClick={goToNextQuestion}
                endIcon={<NavigateNextIcon sx={{ fontSize: 18 }} />}
                sx={{
                  textTransform: 'none',
                  fontWeight: 700,
                  borderRadius: '10px',
                  minWidth: 92,
                  minHeight: 42,
                  fontSize: '12px',
                  bgcolor: '#6D28D9',
                  '&:hover': { bgcolor: '#5B21B6' },
                  boxShadow: 'none',
                }}
              >
                Next
              </Button>
            ) : (
              <Button
                type="submit"
                form="take-test-form"
                size="small"
                variant="contained"
                color="success"
                disabled={processing || !isCurrentQuestionAnswered()}
                startIcon={processing ? <CircularProgress size={13} color="inherit" /> : <SendIcon sx={{ fontSize: 14 }} />}
                sx={{
                  textTransform: 'none',
                  fontWeight: 800,
                  borderRadius: '10px',
                  minWidth: 96,
                  minHeight: 42,
                  fontSize: '12px',
                  boxShadow: 'none',
                }}
              >
                {processing ? 'Saving...' : 'Submit'}
              </Button>
            )}
          </div>
        </footer>
      )}

      <PhotoEvidenceLightbox
        open={lightboxState.open}
        photos={lightboxState.photos}
        initialIndex={lightboxState.index}
        onClose={() => setLightboxState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}

