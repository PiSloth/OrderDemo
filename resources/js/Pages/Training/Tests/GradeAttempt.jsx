import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, useForm, usePage } from '@inertiajs/react';
import toast, { Toaster } from 'react-hot-toast';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  Save,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import AppAsideBar from '../../../components/navigation/AppAsideBar';
import PhotoEvidenceLightbox from '../../../components/Training/PhotoEvidenceLightbox';

const OBJECTIVE_TYPES = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE'];

const TYPE_LABELS = {
  MULTIPLE_CHOICE: 'Multiple Choice',
  MULTI_SELECT: 'Multi-Select',
  TRUE_FALSE: 'True / False',
  SHORT_ANSWER: 'Short Answer',
  FILL_IN_BLANKS: 'Fill in Blanks',
  LONG_ANSWER: 'Long Answer',
};

const RESULT_BADGE_CLASSES = {
  PASSED:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  FAILED:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  PENDING_GRADING:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  IN_PROGRESS:
    'bg-stone-100 text-stone-600 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

function PaperParagraphInput({
  value,
  onChange,
  placeholder,
  minRows = 2,
  className = '',
}) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[14px] leading-6 text-slate-700 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200 dark:placeholder:text-slate-600 ${className}`}
    />
  );
}

function isGradeMarked(gradeState) {
  if (!gradeState) return false;
  const raw = gradeState.marks_obtained;
  if (raw === '' || raw === null || raw === undefined) return false;
  return !Number.isNaN(Number(raw));
}

export default function GradeAttempt({
  attempt = {},
  test = {},
  training = {},
  sections = [],
}) {
  const { flash = {} } = usePage().props;
  const answers = attempt.answers || [];
  const candidate = attempt.user || {};
  const passingScore = Number(test.passing_score ?? training.passing_score ?? 80);

  const [activeNavId, setActiveNavId] = useState('section-attempt-info');
  const [expandedOverrides, setExpandedOverrides] = useState({});
  const [lightboxState, setLightboxState] = useState({ open: false, photos: [], index: 0 });

  const { data, setData, post, processing, isDirty, setDefaults } = useForm({
    grades: answers.map((ans) => ({
      answer_id: ans.id,
      marks_obtained:
        ans.grading_status === 'PENDING' ? '' : Number(ans.marks_obtained ?? 0),
      feedback: ans.grader_feedback || '',
    })),
    grader_notes: attempt.grader_notes || '',
  });

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'grade-attempt-flash' });
    }
  }, [flash?.message]);

  const gradeByAnswerId = useMemo(() => {
    const map = {};
    (data.grades || []).forEach((g, idx) => {
      map[g.answer_id] = { ...g, _idx: idx };
    });
    return map;
  }, [data.grades]);

  const handleGradeChange = (answerId, field, value, maxMarks) => {
    const updated = [...data.grades];
    const idx = updated.findIndex((g) => g.answer_id === answerId);
    if (idx === -1) return;

    if (field === 'marks_obtained') {
      const parsed = value === '' ? '' : Number(value);
      if (parsed !== '' && (Number.isNaN(parsed) || parsed < 0)) return;
      const clamped =
        parsed !== '' && maxMarks !== undefined
          ? Math.min(maxMarks, parsed)
          : parsed;
      updated[idx] = { ...updated[idx], marks_obtained: clamped };
    } else {
      updated[idx] = { ...updated[idx], [field]: value };
    }

    setData('grades', updated);
  };

  const globalIndexByAnswerId = useMemo(() => {
    const map = {};
    answers.forEach((ans, idx) => {
      map[ans.id] = idx + 1;
    });
    return map;
  }, [answers]);

  const { checkedCount, uncheckedAnswers, allMarked } = useMemo(() => {
    let checked = 0;
    const unchecked = [];

    answers.forEach((ans, idx) => {
      const g = gradeByAnswerId[ans.id];
      if (isGradeMarked(g)) {
        checked += 1;
      } else {
        unchecked.push({ ans, qNum: idx + 1 });
      }
    });

    return {
      checkedCount: checked,
      uncheckedAnswers: unchecked,
      allMarked: unchecked.length === 0,
    };
  }, [answers, gradeByAnswerId]);

  const liveStats = useMemo(() => {
    let totalScore = 0;
    let maxScore = 0;
    let manualCount = 0;

    answers.forEach((ans) => {
      const maxM = Number(ans.max_marks ?? ans.question?.marks ?? 1);
      maxScore += maxM;
      const g = gradeByAnswerId[ans.id];
      const awarded =
        g && g.marks_obtained !== '' && g.marks_obtained !== null && g.marks_obtained !== undefined
          ? Number(g.marks_obtained)
          : ans.grading_status === 'PENDING'
          ? 0
          : Number(ans.marks_obtained ?? 0);
      if (!Number.isNaN(awarded)) {
        totalScore += awarded;
      }
      if (
        !OBJECTIVE_TYPES.includes(ans.question?.question_type) &&
        ans.question?.requires_manual_grading
      ) {
        manualCount += 1;
      }
    });

    totalScore = Math.round(totalScore * 100) / 100;
    maxScore = Math.round(maxScore * 100) / 100;
    const percentage =
      maxScore > 0 ? Math.round((totalScore / maxScore) * 10000) / 100 : 0;
    const willPass = percentage >= passingScore;

    return {
      totalScore,
      maxScore,
      percentage,
      willPass,
      checkedCount,
      uncheckedCount: uncheckedAnswers.length,
      manualCount,
    };
  }, [answers, gradeByAnswerId, passingScore, checkedCount, uncheckedAnswers.length]);

  // Group answers by exam section (preserving order)
  const groupedSections = useMemo(() => {
    if (!sections || sections.length === 0) {
      return [{ id: 'all', title: null, description: null, items: answers }];
    }

    const groups = sections
      .map((sec) => ({
        id: sec.id,
        title: sec.title,
        description: sec.description,
        items: answers.filter(
          (ans) => Number(ans.test_section_id) === Number(sec.id)
        ),
      }))
      .filter((g) => g.items.length > 0);

    const unsectioned = answers.filter((ans) => !ans.test_section_id);
    if (unsectioned.length > 0) {
      groups.push({
        id: 'unsectioned',
        title: 'Additional Questions',
        description: null,
        items: unsectioned,
      });
    }

    return groups;
  }, [sections, answers]);

  const scrollTo = (id) => {
    setActiveNavId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const jumpToQuestionMarks = (answerId) => {
    scrollTo(`grade-q-${answerId}`);
    setTimeout(() => {
      const input = document.getElementById(`marks-input-${answerId}`);
      if (input) {
        input.focus();
      }
    }, 300);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (uncheckedAnswers.length > 0) {
      const first = uncheckedAnswers[0];
      jumpToQuestionMarks(first.ans.id);
      toast.error(
        `Please mark all questions before saving (Q#${first.qNum} is unmarked — ${uncheckedAnswers.length} remaining).`,
        { id: 'grade-attempt-unmarked' }
      );
      return;
    }

    const sanitizedGrades = (data.grades || []).map((g) => ({
      answer_id: g.answer_id,
      marks_obtained: Number(g.marks_obtained),
      feedback: g.feedback || '',
    }));

    setData('grades', sanitizedGrades);

    post(`/training/attempts/${attempt.id}/grade`, {
      preserveScroll: true,
      onSuccess: () => {
        setDefaults();
      },
      onError: (errs) => {
        const firstMsg = Object.values(errs || {})[0];
        toast.error(String(firstMsg || 'Failed to save grades.'), {
          id: 'grade-attempt-error',
        });
      },
    });
  };

  return (
    <div className="flex min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:pl-[84px]">
      <Head title={`Grade Attempt — ${candidate.name || 'Candidate'}`} />
      <Toaster position="top-right" />
      <AppAsideBar showMobileFloatingTrigger={false} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Toolbar */}
        <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-4 lg:px-5">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                <ClipboardCheck className="h-4 w-4" />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Grading Sheet
                </span>
                <span className="text-stone-400">/</span>
                <span className="font-mono text-[11px] font-medium text-stone-600 dark:text-slate-300">
                  {training.code}
                </span>
                <span className="text-stone-400">/</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {candidate.name} (Attempt #{attempt.attempt_number})
                </span>
                {isDirty && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Unsaved marks
                  </span>
                )}
              </div>
            </div>

            <Link
              href="/training/grading"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Queue
            </Link>
          </div>
        </header>

        {/* Main 3-Column Workspace */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-3 py-6 sm:px-4 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-5 xl:gap-6"
        >
          {/* Left Sticky Question Navigator */}
          <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:w-44 xl:w-48">
            <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
              Navigator
            </div>
            <nav aria-label="Grading sections" className="space-y-1">
              <button
                type="button"
                onClick={() => scrollTo('section-attempt-info')}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                  activeNavId === 'section-attempt-info'
                    ? 'bg-[#ECE6D6]/80 text-slate-900 dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:bg-[#EDE7D9]/50 dark:text-slate-400'
                }`}
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">
                  01
                </span>
                <span className="truncate">Candidate Info</span>
              </button>

              <div className="mx-2 mt-2 rounded-xl border border-[#E6DFCE] bg-[#FFFDF7] p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-600 dark:text-slate-300">
                    Marked
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      allMarked
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {checkedCount} / {answers.length}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      allMarked ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                    style={{
                      width: `${
                        answers.length > 0
                          ? Math.round((checkedCount / answers.length) * 100)
                          : 100
                      }%`,
                    }}
                  />
                </div>
                <p
                  className={`mt-1.5 text-[10px] font-medium ${
                    allMarked
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {allMarked
                    ? 'All questions marked'
                    : `${uncheckedAnswers.length} left to mark`}
                </p>
              </div>

              <div className="mt-2 grid grid-cols-5 gap-1.5 px-2 pt-1 lg:grid-cols-4">
                {answers.map((ans, idx) => {
                  const isPending = ans.grading_status === 'PENDING';
                  const gState = gradeByAnswerId[ans.id];
                  const isMarked = isGradeMarked(gState);
                  const maxM = Number(ans.max_marks ?? ans.question?.marks ?? 1);

                  let dotClass =
                    'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/60 dark:text-amber-300';
                  let badgeClass = 'bg-emerald-600 text-white';
                  let title = `Question #${idx + 1} — Unmarked (needs grade)`;

                  if (isMarked) {
                    if (isPending) {
                      dotClass =
                        'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300';
                      title = `Question #${idx + 1} — Marked (${gState.marks_obtained}/${maxM} pts)`;
                    } else if (ans.is_correct) {
                      dotClass =
                        'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
                      title = `Question #${idx + 1} — Marked (${gState.marks_obtained}/${maxM} pts)`;
                    } else {
                      dotClass =
                        'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
                      badgeClass = 'bg-rose-600 text-white';
                      title = `Question #${idx + 1} — Marked (${gState.marks_obtained}/${maxM} pts)`;
                    }
                  }

                  return (
                    <button
                      key={ans.id}
                      type="button"
                      onClick={() => scrollTo(`grade-q-${ans.id}`)}
                      title={title}
                      className={`relative flex h-8 w-full items-center justify-center rounded-md border text-[11px] font-bold tabular-nums transition-transform hover:scale-105 ${dotClass}`}
                    >
                      <span>{idx + 1}</span>
                      {isMarked && (
                        <span
                          className={`absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full shadow-sm ring-1 ring-[#F5F1E6] dark:ring-slate-950 ${badgeClass}`}
                          aria-label="Marked"
                        >
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 px-2 pt-1.5 text-[10px] text-stone-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-emerald-600 text-white">
                    <Check className="h-2 w-2" strokeWidth={3} />
                  </span>
                  Marked
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-amber-500 bg-amber-100" />
                  Unmarked
                </span>
              </div>

              <button
                type="button"
                onClick={() => scrollTo('section-grader-notes')}
                className={`mt-2 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                  activeNavId === 'section-grader-notes'
                    ? 'bg-[#ECE6D6]/80 text-slate-900 dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:bg-[#EDE7D9]/50 dark:text-slate-400'
                }`}
              >
                <span className="truncate">Overall Notes</span>
              </button>
            </nav>
          </aside>

          {/* Center A4 Ivory Grading Sheet */}
          <article className="h-auto w-full min-w-0 max-w-[900px] flex-1 rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-10 xl:px-14 xl:py-12">
            {/* Header */}
            <header
              id="section-attempt-info"
              className="mb-6 scroll-mt-24 border-b border-[#EAE3D2] pb-6 dark:border-slate-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                  Training Master · Examination Grading Sheet
                </p>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    RESULT_BADGE_CLASSES[attempt.result] ||
                    RESULT_BADGE_CLASSES.IN_PROGRESS
                  }`}
                >
                  {attempt.result === 'PENDING_GRADING'
                    ? 'Pending Grading'
                    : attempt.result}
                </span>
              </div>

              <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {test.title || training.title}
              </h1>

              {/* Candidate & Attempt Meta Grid (borderless info list) */}
              <div className="mt-5 divide-y divide-stone-100 border-t border-stone-100 text-sm dark:divide-slate-800/80 dark:border-slate-800/80">
                <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-36 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Candidate
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {candidate.name}
                    {(candidate.office_position?.name ||
                      candidate.department?.name) && (
                      <span className="ml-2 font-normal text-stone-500 dark:text-slate-400">
                        {[
                          candidate.office_position?.name,
                          candidate.department?.name,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-36 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Training Catalog
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    <span className="mr-2 font-mono text-xs font-semibold text-sky-700 dark:text-sky-300">
                      {training.code}
                    </span>
                    {training.title}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-36 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Attempt & Submitted
                  </span>
                  <span className="text-slate-700 dark:text-slate-300">
                    Attempt #{attempt.attempt_number} ·{' '}
                    {attempt.submitted_at
                      ? new Date(attempt.submitted_at).toLocaleString()
                      : 'N/A'}
                  </span>
                </div>
                {attempt.grader && (
                  <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-4">
                    <span className="w-36 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Last Graded By
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {attempt.grader.name}
                      {attempt.graded_at &&
                        ` · ${new Date(attempt.graded_at).toLocaleString()}`}
                    </span>
                  </div>
                )}
              </div>
            </header>

            {/* Questions Grouped by Section */}
            <div className="space-y-8">
              {groupedSections.map((group) => (
                <section key={group.id} className="space-y-2">
                  {group.title && (
                    <div className="border-b border-[#DFD8C6] pb-2 dark:border-slate-700">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        {group.title}
                      </h2>
                      {group.description && (
                        <p className="text-xs text-stone-500 dark:text-slate-400">
                          {group.description}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="divide-y divide-[#EAE3D2] dark:divide-slate-800">
                    {group.items.map((ans) => {
                      const q = ans.question || {};
                      const qNum = globalIndexByAnswerId[ans.id] || 0;
                      const maxMarks = Number(ans.max_marks ?? q.marks ?? 1);
                      const isObjective = OBJECTIVE_TYPES.includes(
                        q.question_type
                      );
                      const isPending = ans.grading_status === 'PENDING';
                      const gradeState = gradeByAnswerId[ans.id] || {
                        marks_obtained: isPending ? '' : Number(ans.marks_obtained ?? 0),
                        feedback: '',
                      };
                      const isMarked = isGradeMarked(gradeState);
                      const isOverrideOpen =
                        !isObjective ||
                        isPending ||
                        ans.grading_status === 'MANUALLY_GRADED' ||
                        Boolean(expandedOverrides[ans.id]);

                      const selectedIds = Array.isArray(ans.selected_option_ids)
                        ? ans.selected_option_ids.map(Number)
                        : ans.selected_option_id
                        ? [Number(ans.selected_option_id)]
                        : [];

                      return (
                        <div
                          key={ans.id}
                          id={`grade-q-${ans.id}`}
                          className="scroll-mt-24 space-y-3 py-6"
                        >
                          {/* Question Header */}
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold ${
                                  isPending
                                    ? isMarked
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                    : ans.is_correct
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                                }`}
                              >
                                {String(qNum).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                                {TYPE_LABELS[q.question_type] || q.question_type}
                              </span>
                              {isPending ? (
                                isMarked ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800">
                                    <Check className="h-3 w-3" />
                                    Marked · {gradeState.marks_obtained} pts
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800">
                                    <Clock className="h-3 w-3" />
                                    Needs Grade
                                  </span>
                                )
                              ) : ans.grading_status === 'MANUALLY_GRADED' ? (
                                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                                  Manually Graded
                                </span>
                              ) : (
                                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                                  Auto-Graded
                                </span>
                              )}
                            </div>

                            <span className="font-mono text-xs font-semibold tabular-nums text-stone-500 dark:text-slate-400">
                              Max: {maxMarks} pts
                            </span>
                          </div>

                          {/* Question Prompt */}
                          <p className="whitespace-pre-wrap text-[15px] font-semibold leading-[1.85] text-slate-900 dark:text-white">
                            {q.question}
                          </p>

                          {/* Candidate Response */}
                          <div className="rounded-lg bg-[#FAF7EF]/90 px-4 py-3 text-sm dark:bg-slate-800/50">
                            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
                              Candidate Response
                            </div>

                            {isObjective ? (
                              <ul className="space-y-1">
                                {(q.options || []).map((opt, oIdx) => {
                                  const chosen = selectedIds.includes(
                                    Number(opt.id)
                                  );
                                  const right = Boolean(opt.is_correct);
                                  return (
                                    <li
                                      key={opt.id}
                                      className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-xs ${
                                        chosen && right
                                          ? 'bg-emerald-50 font-semibold text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                                          : chosen && !right
                                          ? 'bg-rose-50 font-semibold text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                                          : right
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-slate-600 dark:text-slate-400'
                                      }`}
                                    >
                                      <span>
                                        <strong className="mr-1.5">
                                          {String.fromCharCode(65 + oIdx)}.
                                        </strong>
                                        {opt.answer}
                                      </span>
                                      <span className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold uppercase">
                                        {chosen && (
                                          <span className="rounded bg-white/80 px-1.5 py-0.5 text-slate-700 ring-1 ring-stone-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                                            Selected
                                          </span>
                                        )}
                                        {right && (
                                          <span className="text-emerald-600 dark:text-emerald-400">
                                            Correct
                                          </span>
                                        )}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : q.question_type === 'FILL_IN_BLANKS' ? (
                              <div className="space-y-3">
                                <div className="divide-y divide-[#EAE3D2]/80 dark:divide-slate-700">
                                  {(q.answer_config?.blanks || []).map(
                                    (blank, bIdx) => (
                                      <div
                                        key={blank.key || bIdx}
                                        className="flex flex-wrap items-baseline justify-between gap-2 py-1.5 text-xs"
                                      >
                                        <span className="text-stone-600 dark:text-slate-400">
                                          {blank.label || `Blank #${bIdx + 1}`}
                                        </span>
                                        <div className="flex items-baseline gap-3">
                                          <span className="font-semibold text-slate-900 dark:text-white">
                                            {ans.answer_json?.values?.[
                                              blank.key
                                            ] || (
                                              <em className="font-normal text-stone-400">
                                                (empty)
                                              </em>
                                            )}
                                            {blank.unit ? ` ${blank.unit}` : ''}
                                          </span>
                                          {blank.expected_answer && (
                                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                              Expected: {blank.expected_answer}
                                              {blank.unit
                                                ? ` ${blank.unit}`
                                                : ''}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>

                                {(q.answer_config?.require_working ||
                                  ans.answer_json?.working ||
                                  ans.answer_text) && (
                                  <div className="border-t border-[#E6DFCE] pt-2.5 dark:border-slate-700">
                                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                                      Step-by-Step Formula / Working
                                    </div>
                                    <p className="whitespace-pre-wrap text-[13px] leading-[1.85] text-slate-800 dark:text-slate-200">
                                      {ans.answer_json?.working ||
                                        ans.answer_text || (
                                          <em className="text-stone-400">
                                            No working submitted.
                                          </em>
                                        )}
                                    </p>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="whitespace-pre-wrap text-[14px] leading-[1.85] text-slate-900 dark:text-slate-100">
                                {ans.answer_text || (
                                  <em className="text-stone-400">
                                    No answer submitted.
                                  </em>
                                )}
                                {q.question_type === 'SHORT_ANSWER' &&
                                q.answer_config?.unit &&
                                ans.answer_text
                                  ? ` ${q.answer_config.unit}`
                                  : ''}
                              </p>
                            )}

                            {/* Uploaded Photo Evidence Strip */}
                            {Array.isArray(ans.attachments) &&
                              ans.attachments.length > 0 && (
                                <div className="mt-3 border-t border-[#E6DFCE] pt-3 dark:border-slate-700">
                                  <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-sky-700 dark:text-sky-400">
                                    Uploaded Photo Evidence ({ans.attachments.length}) — Click to zoom & rotate
                                  </div>
                                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                    {ans.attachments.map((photo, pIdx) => (
                                      <button
                                        key={photo.path || pIdx}
                                        type="button"
                                        onClick={() =>
                                          setLightboxState({
                                            open: true,
                                            photos: ans.attachments,
                                            index: pIdx,
                                          })
                                        }
                                        className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-[#DDD5C3] bg-white shadow-sm transition-transform hover:scale-[1.02] dark:border-slate-700 dark:bg-slate-900"
                                      >
                                        <img
                                          src={
                                            photo.url ||
                                            `/storage/${String(photo.path).replace(/^\/+/, '')}`
                                          }
                                          alt={
                                            photo.original_name ||
                                            `Evidence ${pIdx + 1}`
                                          }
                                          className="h-full w-full object-cover"
                                        />
                                        <span className="absolute inset-0 flex items-center justify-center bg-slate-950/0 transition-colors group-hover:bg-slate-950/35">
                                          <ZoomIn className="h-5 w-5 text-white opacity-0 transition-opacity group-hover:opacity-100" />
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                          </div>

                          {/* Model Answer / Grader Rubric */}
                          {(q.reference_answer ||
                            (q.question_type === 'SHORT_ANSWER' &&
                              (q.answer_config?.accepted_answers || []).length >
                                0)) && (
                            <div className="border-l-2 border-emerald-400 bg-emerald-50/40 px-3.5 py-2 text-xs dark:border-emerald-700 dark:bg-emerald-950/20">
                              <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                                Model Answer / Rubric
                              </div>
                              {q.question_type === 'SHORT_ANSWER' &&
                                (q.answer_config?.accepted_answers || [])
                                  .length > 0 && (
                                  <div className="font-medium text-emerald-900 dark:text-emerald-200">
                                    Accepted:{' '}
                                    {q.answer_config.accepted_answers.join(
                                      ', '
                                    )}
                                    {q.answer_config.unit
                                      ? ` ${q.answer_config.unit}`
                                      : ''}
                                  </div>
                                )}
                              {q.reference_answer && (
                                <p className="whitespace-pre-wrap leading-5 text-emerald-900/90 dark:text-emerald-200/90">
                                  {q.reference_answer}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Marks & Feedback (borderless A4 inputs) */}
                          {isOverrideOpen ? (
                            <div
                              className={`space-y-2.5 border-l-2 pl-4 pt-1 ${
                                isPending
                                  ? isMarked
                                    ? 'border-emerald-400 dark:border-emerald-600'
                                    : 'border-amber-400 dark:border-amber-600'
                                  : 'border-violet-300 dark:border-violet-700'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 dark:text-slate-300">
                                  <span>Awarded Marks</span>
                                  <input
                                    id={`marks-input-${ans.id}`}
                                    type="number"
                                    min={0}
                                    max={maxMarks}
                                    step="0.5"
                                    placeholder="—"
                                    value={gradeState.marks_obtained}
                                    onChange={(e) =>
                                      handleGradeChange(
                                        ans.id,
                                        'marks_obtained',
                                        e.target.value,
                                        maxMarks
                                      )
                                    }
                                    className="w-16 border-0 border-b border-violet-400 bg-transparent p-0 text-center text-sm font-bold tabular-nums text-violet-800 placeholder:text-amber-500 focus:border-violet-600 focus:outline-none focus:ring-0 dark:text-violet-300"
                                  />
                                  <span className="tabular-nums text-stone-400">
                                    / {maxMarks} pts
                                  </span>
                                </label>

                                <div className="flex items-center gap-1.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleGradeChange(
                                        ans.id,
                                        'marks_obtained',
                                        0,
                                        maxMarks
                                      )
                                    }
                                    className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2 py-0.5 font-medium text-slate-600 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    0
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleGradeChange(
                                        ans.id,
                                        'marks_obtained',
                                        Math.round((maxMarks / 2) * 2) / 2,
                                        maxMarks
                                      )
                                    }
                                    className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2 py-0.5 font-medium text-slate-600 hover:border-amber-300 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Half
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleGradeChange(
                                        ans.id,
                                        'marks_obtained',
                                        maxMarks,
                                        maxMarks
                                      )
                                    }
                                    className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2 py-0.5 font-medium text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Full ({maxMarks})
                                  </button>
                                </div>
                              </div>

                              <PaperParagraphInput
                                minRows={1}
                                value={gradeState.feedback}
                                onChange={(e) =>
                                  handleGradeChange(
                                    ans.id,
                                    'feedback',
                                    e.target.value,
                                    maxMarks
                                  )
                                }
                                placeholder="Add optional feedback or correction note for the candidate..."
                              />
                            </div>
                          ) : (
                            <div className="flex items-center justify-between pt-1 text-xs text-stone-500 dark:text-slate-400">
                              <span>
                                Auto-scored:{' '}
                                <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                                  {gradeState.marks_obtained} / {maxMarks} pts
                                </strong>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOverrides((prev) => ({
                                    ...prev,
                                    [ans.id]: true,
                                  }))
                                }
                                className="font-medium text-violet-700 hover:underline dark:text-violet-300"
                              >
                                Override score
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

            {/* Overall Grader Notes */}
            <section
              id="section-grader-notes"
              className="mt-6 scroll-mt-24 border-t border-[#EAE3D2] pt-6 dark:border-slate-800"
            >
              <h3 className="mb-1.5 text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
                Overall Grader Notes
              </h3>
              <PaperParagraphInput
                minRows={3}
                value={data.grader_notes}
                onChange={(e) => setData('grader_notes', e.target.value)}
                placeholder="Write overall assessment remarks, coaching points, or recommendations..."
              />
            </section>
          </article>

          {/* Right Sticky Sidebar: Actions & Live Score Summary */}
          <aside className="w-full shrink-0 space-y-5 lg:sticky lg:top-16 lg:w-52 xl:w-56">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Actions
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={processing || !allMarked}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {processing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Finalize & Save Grade
                </button>
                {!allMarked && uncheckedAnswers.length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-snug text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    <p className="font-medium">
                      Cannot save: {uncheckedAnswers.length} question(s) left unmarked.
                    </p>
                    <button
                      type="button"
                      onClick={() => jumpToQuestionMarks(uncheckedAnswers[0].ans.id)}
                      className="mt-1 font-semibold underline hover:text-amber-900 dark:hover:text-amber-200"
                    >
                      Jump to Q#{uncheckedAnswers[0].qNum}
                    </button>
                  </div>
                )}
                <Link
                  href="/training/grading"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Back to Queue
                </Link>
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Live Score Preview
              </div>
              <div className="space-y-2 border-l border-[#E0D9C8] pl-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Score</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {liveStats.totalScore} / {liveStats.maxScore}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Percentage</span>
                  <strong
                    className={`tabular-nums ${
                      liveStats.willPass
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {liveStats.percentage}%
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Pass Target</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {passingScore}%
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Marked</span>
                  <strong
                    className={`tabular-nums ${
                      allMarked
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {liveStats.checkedCount} / {answers.length}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Unmarked Qs</span>
                  <strong
                    className={`tabular-nums ${
                      liveStats.uncheckedCount > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {liveStats.uncheckedCount}
                  </strong>
                </div>
                <div className="pt-1">
                  <div
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider ${
                      liveStats.willPass
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                    }`}
                  >
                    {liveStats.willPass ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Will Pass
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" />
                        Will Fail
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </form>
      </div>

      <PhotoEvidenceLightbox
        open={lightboxState.open}
        photos={lightboxState.photos}
        initialIndex={lightboxState.index}
        onClose={() => setLightboxState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
