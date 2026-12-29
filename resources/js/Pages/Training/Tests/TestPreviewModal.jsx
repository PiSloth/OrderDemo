import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Hourglass,
  Layers,
  LayoutList,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';

import {
  getQuestionValidationError,
  isQuestionAnswerValid,
  meaningfulTextLength,
} from '../../../utils/trainingAnswerValidation';

const OBJECTIVE_TYPES = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE'];

const TYPE_LABELS = {
  MULTIPLE_CHOICE: 'Single Choice',
  MULTI_SELECT: 'Multi-Select',
  TRUE_FALSE: 'True / False',
  SHORT_ANSWER: 'Short Answer',
  FILL_IN_BLANKS: 'Fill in Blanks',
  LONG_ANSWER: 'Long Answer',
};

function isManualQuestion(q) {
  if (OBJECTIVE_TYPES.includes(q.question_type)) return false;
  if (q.question_type === 'LONG_ANSWER') return true;
  const cfg = q.answer_config || {};
  if (cfg.allow_photo_upload) return true;
  if (q.question_type === 'SHORT_ANSWER') {
    const accepted = (cfg.accepted_answers || []).filter(
      (v) => String(v || '').trim() !== ''
    );
    return !(cfg.auto_grade && accepted.length > 0);
  }
  if (q.question_type === 'FILL_IN_BLANKS') {
    if (cfg.require_working) return true;
    const blanks = cfg.blanks || [];
    const allHaveExpected =
      blanks.length > 0 &&
      blanks.every((b) => String(b.expected_answer || '').trim() !== '');
    return !(cfg.auto_grade && allHaveExpected);
  }
  return false;
}

function getAttachments(ans) {
  if (ans && typeof ans === 'object' && !Array.isArray(ans) && Array.isArray(ans.attachments)) {
    return ans.attachments;
  }
  return [];
}

function getTextValue(ans) {
  if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
    return String(ans.text ?? '');
  }
  return String(ans ?? '');
}

function isAnswered(q, ans) {
  return isQuestionAnswerValid(q, ans);
}

function MinCharCounter({ value, minLength }) {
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
}

function PreviewPhotoUploader({ cfg, attachments = [], onAddFiles, onRemove }) {
  if (!cfg?.allow_photo_upload) return null;
  const maxPhotos = Math.max(1, Math.min(5, Number(cfg.max_photos) || 2));
  const canAddMore = attachments.length < maxPhotos;

  return (
    <div className="mt-3 rounded-xl border border-dashed border-sky-300 bg-sky-50/40 p-3 dark:border-sky-800 dark:bg-sky-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-sky-900 dark:text-sky-200">
          <Camera className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>Photo Evidence</span>
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
              cfg.require_photo_upload
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                : 'bg-white text-slate-500 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {cfg.require_photo_upload ? 'Required' : 'Optional'}
          </span>
        </div>
        <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
          {attachments.length} / {maxPhotos} photo(s)
        </span>
      </div>

      {attachments.length > 0 && (
        <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {attachments.map((photo, idx) => (
            <div
              key={photo.url || idx}
              className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700"
            >
              <img
                src={photo.url}
                alt={photo.original_name || `Photo ${idx + 1}`}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => onRemove(idx)}
                className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-rose-600"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {canAddMore && (
        <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:bg-slate-800 dark:text-sky-300">
          <Camera className="h-3.5 w-3.5" />
          <span>Choose Preview Photo (local only)</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []).slice(
                0,
                maxPhotos - attachments.length
              );
              if (files.length) onAddFiles(files);
              e.target.value = '';
            }}
          />
        </label>
      )}
    </div>
  );
}

function QuestionPreviewCard({
  q,
  index,
  total,
  section,
  answer,
  showAnswerKeys,
  onSelectSingle,
  onToggleMulti,
  onTextChange,
  onBlankChange,
  onWorkingChange,
  onAddPhotos,
  onRemovePhoto,
}) {
  const answered = isAnswered(q, answer);
  const manual = isManualQuestion(q);
  const options = q.options || [];
  const cfg = q.answer_config || {};

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      {/* Section banner (mirrors TakeTest.jsx) */}
      {section && (
        <div className="mb-3 space-y-1 rounded-lg border border-indigo-200/70 bg-indigo-50/80 px-3 py-2 dark:border-indigo-800/70 dark:bg-indigo-950/40">
          <div className="text-xs font-bold leading-[1.8] text-indigo-800 dark:text-indigo-200">
            {section.title}
          </div>
          {section.description && (
            <div className="text-[11px] leading-[1.8] text-indigo-600/80 dark:text-indigo-300/80">
              {section.description}
            </div>
          )}
        </div>
      )}

      {/* Card header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-extrabold text-sky-700 dark:bg-sky-950 dark:text-sky-300">
            Question {index + 1} of {total}
          </span>
          {answered && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Answered
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {TYPE_LABELS[q.question_type] || q.question_type}
          </span>
          {manual && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              Manual Grade
            </span>
          )}
          <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-slate-700 dark:border-slate-700 dark:text-slate-200">
            {q.marks || 1} pt
          </span>
        </div>
      </div>

      {/* Question text */}
      <div className="mb-3 space-y-1">
        <p className="whitespace-pre-wrap text-[14px] font-bold leading-[1.85] text-slate-900 dark:text-slate-100">
          {q.question?.trim() || (
            <span className="italic font-normal text-slate-400">
              (Empty question text)
            </span>
          )}
        </p>
        {q.question_type === 'MULTI_SELECT' && (
          <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
            (Check all correct answers)
          </p>
        )}
      </div>

      {/* Interactive answer inputs */}
      {q.question_type === 'SHORT_ANSWER' ? (
        <div className="space-y-2">
          {(cfg.is_required || Number(cfg.min_length) > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                {cfg.is_required && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                    * Required
                  </span>
                )}
              </div>
              <MinCharCounter value={getTextValue(answer)} minLength={cfg.min_length} />
            </div>
          )}
          <div className="flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-800">
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              inputMode={cfg.input_type === 'number' ? 'decimal' : 'text'}
              value={getTextValue(answer)}
              onChange={(e) => onTextChange(e.target.value)}
              placeholder={
                cfg.input_type === 'number'
                  ? 'Enter numeric answer...'
                  : 'Type your answer...'
              }
              className="w-full border-0 bg-transparent px-3 py-2 text-sm leading-[1.8] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 dark:text-slate-100"
            />
            {cfg.unit && (
              <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                {cfg.unit}
              </span>
            )}
          </div>
          {getQuestionValidationError(q, answer) && getTextValue(answer).trim() !== '' && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
              {getQuestionValidationError(q, answer)}
            </p>
          )}
          <PreviewPhotoUploader
            cfg={cfg}
            attachments={getAttachments(answer)}
            onAddFiles={onAddPhotos}
            onRemove={onRemovePhoto}
          />
        </div>
      ) : q.question_type === 'FILL_IN_BLANKS' ? (
        <div className="space-y-3">
          {(cfg.blanks || []).map((blank, bIdx) => {
            const val = answer?.values?.[blank.key] ?? '';
            return (
              <div key={blank.key || bIdx} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {blank.label && (
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {blank.label}
                      </label>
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
                  <div className="flex items-center gap-2">
                    <MinCharCounter value={val} minLength={blank.min_length} />
                    {showAnswerKeys && blank.expected_answer && (
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Expected: {blank.expected_answer}
                        {blank.unit ? ` ${blank.unit}` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-800">
                  <input
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    inputMode={blank.input_type === 'number' ? 'decimal' : 'text'}
                    value={val}
                    onChange={(e) => onBlankChange(blank.key, e.target.value)}
                    placeholder={`Enter value for ${
                      blank.label || `blank #${bIdx + 1}`
                    }...`}
                    className="w-full border-0 bg-transparent px-3 py-2 text-sm leading-[1.8] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 dark:text-slate-100"
                  />
                  {blank.unit && (
                    <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                      {blank.unit}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {cfg.require_working && (
            <div className="space-y-1 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  <span>Step-by-Step Formula / Working</span>
                  {cfg.working_required && (
                    <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                      * Required
                    </span>
                  )}
                </label>
                <MinCharCounter value={answer?.working ?? ''} minLength={cfg.working_min_length} />
              </div>
              <textarea
                rows={4}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={answer?.working ?? ''}
                onChange={(e) => onWorkingChange(e.target.value)}
                placeholder="Show your calculation steps and formula..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm leading-[1.8] text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          )}
          <PreviewPhotoUploader
            cfg={cfg}
            attachments={getAttachments(answer)}
            onAddFiles={onAddPhotos}
            onRemove={onRemovePhoto}
          />
        </div>
      ) : q.question_type === 'LONG_ANSWER' ? (
        <div className="space-y-1">
          {(cfg.is_required || Number(cfg.min_length) > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div>
                {cfg.is_required && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800">
                    * Required
                  </span>
                )}
              </div>
              <MinCharCounter value={getTextValue(answer)} minLength={cfg.min_length} />
            </div>
          )}
          <textarea
            rows={5}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={getTextValue(answer)}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder={cfg.placeholder || 'Write your detailed answer here...'}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm leading-[1.8] text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="text-amber-700 dark:text-amber-400">
              {getQuestionValidationError(q, answer) && getTextValue(answer).trim() !== ''
                ? getQuestionValidationError(q, answer)
                : ''}
            </span>
            <span className="tabular-nums">
              {meaningfulTextLength(getTextValue(answer))} meaningful / {getTextValue(answer).length} total chars
            </span>
          </div>
          <PreviewPhotoUploader
            cfg={cfg}
            attachments={getAttachments(answer)}
            onAddFiles={onAddPhotos}
            onRemove={onRemovePhoto}
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          {options.map((opt, oIdx) => {
            const letter = String.fromCharCode(65 + oIdx);
            const isMulti = q.question_type === 'MULTI_SELECT';
            const selected = isMulti
              ? Array.isArray(answer) && answer.includes(oIdx)
              : answer === oIdx;
            const highlightKey = showAnswerKeys && Boolean(opt.is_correct);

            return (
              <button
                key={oIdx}
                type="button"
                onClick={() =>
                  isMulti ? onToggleMulti(oIdx) : onSelectSingle(oIdx)
                }
                className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${
                  selected
                    ? 'border-sky-500 bg-sky-50/80 ring-1 ring-sky-500/30 dark:border-sky-600 dark:bg-sky-950/40'
                    : highlightKey
                    ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                    isMulti ? 'rounded' : 'rounded-full'
                  } ${
                    selected
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {selected &&
                    (isMulti ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    ))}
                </span>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[11px] font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {letter}
                </span>
                <span className="flex-1 text-[13.5px] font-medium leading-[1.8] text-slate-800 dark:text-slate-200">
                  {opt.answer}
                </span>
                {highlightKey && (
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                    Correct Key
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Optional answer key / rubric box (hidden by default to mirror employee view) */}
      {showAnswerKeys &&
        !OBJECTIVE_TYPES.includes(q.question_type) &&
        ((q.question_type === 'SHORT_ANSWER' &&
          (cfg.accepted_answers || []).filter((v) => String(v || '').trim() !== '')
            .length > 0) ||
          (q.reference_answer || '').trim() !== '') && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
            <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Author Key / Rubric (Hidden from Employee)
            </div>
            {q.question_type === 'SHORT_ANSWER' &&
              (cfg.accepted_answers || []).filter(
                (v) => String(v || '').trim() !== ''
              ).length > 0 && (
                <div>
                  <strong>Accepted:</strong>{' '}
                  {cfg.accepted_answers
                    .filter((v) => String(v || '').trim() !== '')
                    .join(', ')}
                  {cfg.unit ? ` ${cfg.unit}` : ''}
                </div>
              )}
            {q.reference_answer && (
              <div className="whitespace-pre-wrap">{q.reference_answer}</div>
            )}
          </div>
        )}
    </div>
  );
}

export default function TestPreviewModal({ open, onClose, training = {}, data = {} }) {
  const [viewMode, setViewMode] = useState('slide'); // 'slide' | 'all'
  const [showAnswerKeys, setShowAnswerKeys] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [submittedPreview, setSubmittedPreview] = useState(false);

  const sections = data.sections || [];
  const rawQuestions = data.questions || [];

  // Mirror section ordering employees see in TakeTest.jsx
  const orderedQuestions = useMemo(() => {
    if (sections.length === 0) return rawQuestions;
    const grouped = [];
    sections.forEach((sec) => {
      rawQuestions.forEach((q) => {
        if (q.section_key === sec.client_key) grouped.push(q);
      });
    });
    rawQuestions.forEach((q) => {
      if (!q.section_key || !sections.some((s) => s.client_key === q.section_key)) {
        grouped.push(q);
      }
    });
    return grouped;
  }, [sections, rawQuestions]);

  const sectionByKey = useMemo(() => {
    const map = {};
    sections.forEach((s) => {
      map[s.client_key] = s;
    });
    return map;
  }, [sections]);

  useEffect(() => {
    if (!open) return;
    setCurrentIndex(0);
    setSubmittedPreview(false);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const answeredCount = useMemo(
    () =>
      orderedQuestions.filter((q, idx) =>
        isAnswered(q, answers[q._uid || idx])
      ).length,
    [orderedQuestions, answers]
  );

  const remainingCount = Math.max(0, orderedQuestions.length - answeredCount);
  const manualCount = useMemo(
    () => orderedQuestions.filter((q) => isManualQuestion(q)).length,
    [orderedQuestions]
  );
  const totalMarks = useMemo(
    () => orderedQuestions.reduce((s, q) => s + (Number(q.marks) || 0), 0),
    [orderedQuestions]
  );

  if (!open) return null;

  const handleReset = () => {
    Object.values(answers).forEach((val) => {
      getAttachments(val).forEach((p) => {
        if (p?.url && p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
      });
    });
    setAnswers({});
    setCurrentIndex(0);
    setSubmittedPreview(false);
  };

  const getKey = (q, idx) => q._uid || idx;

  const updateAnswer = (key, val) => {
    setAnswers((prev) => ({ ...prev, [key]: val }));
  };

  const updateTextPreservingPhotos = (key, text) => {
    setAnswers((prev) => {
      const curr = prev[key];
      if (curr && typeof curr === 'object' && !Array.isArray(curr) && Array.isArray(curr.attachments)) {
        return { ...prev, [key]: { ...curr, text } };
      }
      return { ...prev, [key]: text };
    });
  };

  const addPreviewPhotos = (key, q, files) => {
    const newItems = files.map((file) => ({
      url: URL.createObjectURL(file),
      original_name: file.name,
      size: file.size,
    }));
    setAnswers((prev) => {
      const curr = prev[key];
      if (q.question_type === 'FILL_IN_BLANKS') {
        const base =
          curr && typeof curr === 'object' && !Array.isArray(curr)
            ? curr
            : { values: {}, working: '', attachments: [] };
        return {
          ...prev,
          [key]: { ...base, attachments: [...(base.attachments || []), ...newItems] },
        };
      }
      const baseText = getTextValue(curr);
      const baseAtt = getAttachments(curr);
      return {
        ...prev,
        [key]: { text: baseText, attachments: [...baseAtt, ...newItems] },
      };
    });
  };

  const removePreviewPhoto = (key, idx) => {
    setAnswers((prev) => {
      const curr = prev[key];
      const list = [...getAttachments(curr)];
      const removed = list[idx];
      if (removed?.url && removed.url.startsWith('blob:')) {
        URL.revokeObjectURL(removed.url);
      }
      list.splice(idx, 1);
      if (curr && typeof curr === 'object' && !Array.isArray(curr)) {
        return { ...prev, [key]: { ...curr, attachments: list } };
      }
      return prev;
    });
  };

  const toggleMulti = (key, oIdx) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[key]) ? [...prev[key]] : [];
      const found = current.indexOf(oIdx);
      if (found > -1) current.splice(found, 1);
      else current.push(oIdx);
      return { ...prev, [key]: current };
    });
  };

  const updateBlank = (key, blankKey, value) => {
    setAnswers((prev) => {
      const current =
        prev[key] && typeof prev[key] === 'object' && !Array.isArray(prev[key])
          ? prev[key]
          : { values: {}, working: '' };
      return {
        ...prev,
        [key]: {
          ...current,
          values: { ...(current.values || {}), [blankKey]: value },
        },
      };
    });
  };

  const updateWorking = (key, value) => {
    setAnswers((prev) => {
      const current =
        prev[key] && typeof prev[key] === 'object' && !Array.isArray(prev[key])
          ? prev[key]
          : { values: {}, working: '' };
      return {
        ...prev,
        [key]: {
          ...current,
          values: current.values || {},
          working: value,
        },
      };
    });
  };

  const safeIdx = Math.min(currentIndex, Math.max(0, orderedQuestions.length - 1));
  const activeQ = orderedQuestions[safeIdx];
  const activeKey = activeQ ? getKey(activeQ, safeIdx) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Employee View Test Preview"
      className="fixed inset-0 z-[1400] flex flex-col overflow-hidden bg-slate-100 dark:bg-slate-950"
    >
      {/* Preview Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFCE] bg-[#FAF7EF] px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Employee View Preview
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                Interactive preview — responses are not saved
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* View mode toggle */}
            <div className="inline-flex rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setViewMode('slide');
                  setSubmittedPreview(false);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'slide'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <Layers className="h-3 w-3" />
                Slide View
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('all');
                  setSubmittedPreview(false);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'all'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <LayoutList className="h-3 w-3" />
                All Questions
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAnswerKeys((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                showAnswerKeys
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-[#DDD5C3] bg-[#FFFDF8] text-slate-700 hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {showAnswerKeys ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {showAnswerKeys ? 'Hide Keys' : 'Show Keys'}
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Clear preview answers"
              className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>

            <button
              type="button"
              aria-label="Close preview"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Simulated TakeTest Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="min-w-0 truncate text-xs sm:text-sm">
            <span className="font-extrabold text-slate-900 dark:text-white">
              {data.title || 'Untitled Assessment'}
            </span>
            {training.code && (
              <span className="ml-2 font-mono text-[11px] text-slate-400">
                ({training.code})
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {Number(data.time_limit_minutes) > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 font-extrabold tabular-nums text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                <Clock className="h-3 w-3" />
                {String(Number(data.time_limit_minutes)).padStart(2, '0')}:00
              </span>
            )}
            <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              Answered: {answeredCount}
            </span>
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              Remain: {remainingCount}
            </span>
            <span className="hidden rounded-lg border border-slate-200 px-2 py-0.5 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300 sm:inline-flex">
              Pass: {data.passing_score ?? 80}%
            </span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {orderedQuestions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-900">
              No questions added yet. Add a question in the builder to preview it.
            </div>
          ) : submittedPreview ? (
            <div className="mx-auto max-w-xl space-y-4 rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm dark:border-amber-800 dark:bg-slate-900">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                {manualCount > 0 ? (
                  <Hourglass className="h-6 w-6" />
                ) : (
                  <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                )}
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Preview Submission Summary
              </h3>
              <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                You answered <strong>{answeredCount}</strong> of{' '}
                <strong>{orderedQuestions.length}</strong> question(s) (Total:{' '}
                <strong>{totalMarks} pts</strong>).
                {manualCount > 0 ? (
                  <>
                    {' '}
                    Because this test includes{' '}
                    <strong>{manualCount} manual-graded question(s)</strong>,
                    employees will see <strong>PENDING GRADING</strong> until an
                    assigned grader completes review.
                  </>
                ) : (
                  <>
                    {' '}
                    All questions are auto-graded, so employees will see their
                    final <strong>PASSED / FAILED</strong> score immediately.
                  </>
                )}
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset & Try Again
                </button>
                <button
                  type="button"
                  onClick={() => setSubmittedPreview(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Back to Questions
                </button>
              </div>
            </div>
          ) : viewMode === 'slide' ? (
            <div className="mx-auto max-w-3xl space-y-4">
              {activeQ && (
                <QuestionPreviewCard
                  q={activeQ}
                  index={safeIdx}
                  total={orderedQuestions.length}
                  section={sectionByKey[activeQ.section_key] || null}
                  answer={answers[activeKey]}
                  showAnswerKeys={showAnswerKeys}
                  onSelectSingle={(oIdx) => updateAnswer(activeKey, oIdx)}
                  onToggleMulti={(oIdx) => toggleMulti(activeKey, oIdx)}
                  onTextChange={(v) => updateTextPreservingPhotos(activeKey, v)}
                  onBlankChange={(bk, v) => updateBlank(activeKey, bk, v)}
                  onWorkingChange={(v) => updateWorking(activeKey, v)}
                  onAddPhotos={(files) => addPreviewPhotos(activeKey, activeQ, files)}
                  onRemovePhoto={(idx) => removePreviewPhoto(activeKey, idx)}
                />
              )}

              {/* Navigation Bar */}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={safeIdx === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Prev
                </button>

                <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
                  <div
                    role="progressbar"
                    aria-valuenow={answeredCount}
                    aria-valuemin={0}
                    aria-valuemax={orderedQuestions.length}
                    aria-label="Question progress"
                    className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                  >
                    <div
                      className="h-full rounded-full bg-violet-700 transition-all duration-300 dark:bg-violet-500"
                      style={{
                        width: `${
                          orderedQuestions.length > 0
                            ? Math.round(
                                (answeredCount / orderedQuestions.length) * 100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                    {answeredCount}/{orderedQuestions.length}
                  </span>
                </div>

                {safeIdx < orderedQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((i) =>
                        Math.min(orderedQuestions.length - 1, i + 1)
                      )
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-sky-700"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSubmittedPreview(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Test Submit Preview
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-4">
              {orderedQuestions.map((q, idx) => {
                const key = getKey(q, idx);
                return (
                  <QuestionPreviewCard
                    key={key}
                    q={q}
                    index={idx}
                    total={orderedQuestions.length}
                    section={sectionByKey[q.section_key] || null}
                    answer={answers[key]}
                    showAnswerKeys={showAnswerKeys}
                    onSelectSingle={(oIdx) => updateAnswer(key, oIdx)}
                    onToggleMulti={(oIdx) => toggleMulti(key, oIdx)}
                    onTextChange={(v) => updateTextPreservingPhotos(key, v)}
                    onBlankChange={(bk, v) => updateBlank(key, bk, v)}
                    onWorkingChange={(v) => updateWorking(key, v)}
                    onAddPhotos={(files) => addPreviewPhotos(key, q, files)}
                    onRemovePhoto={(idx) => removePreviewPhoto(key, idx)}
                  />
                );
              })}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setSubmittedPreview(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <Send className="h-3.5 w-3.5" />
                  Test Submit Preview
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
  );
}
