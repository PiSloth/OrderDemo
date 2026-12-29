import React, { useLayoutEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Trash2, X } from 'lucide-react';
import {
  OBJECTIVE_TYPES,
  applyQuestionTypeChange,
  isQuestionManual,
} from './questionSchema';

function PaperParagraphInput({
  value,
  onChange,
  placeholder,
  minRows = 1,
  required = false,
  disabled = false,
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
      required={required}
      disabled={disabled}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[15px] leading-7 text-slate-700 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 disabled:opacity-80 dark:text-slate-200 dark:placeholder:text-slate-600 ${className}`}
    />
  );
}

function ValidationStrip({
  isRequired,
  minLength,
  label = 'Required',
  readOnly = false,
  onToggleRequired,
  onMinChange,
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          disabled={readOnly}
          checked={Boolean(isRequired)}
          onChange={(e) => onToggleRequired(e.target.checked)}
          className="rounded border-stone-300 text-rose-600 focus:ring-rose-500 disabled:opacity-50"
        />
        <span className="font-medium">{label}</span>
      </label>

      <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
        <span>Min chars</span>
        <input
          type="number"
          min={0}
          max={5000}
          disabled={readOnly}
          value={minLength ?? 0}
          onChange={(e) =>
            onMinChange(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))
          }
          className="w-16 border-0 border-b border-[#E6DFCE] bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200"
        />
        <span className="text-[11px] text-stone-400">
          (0 = no min · rejects &quot;-&quot;)
        </span>
      </label>
    </div>
  );
}

function PhotoEvidenceStrip({
  config = {},
  hint = '',
  readOnly = false,
  onPatchConfig,
}) {
  const allow = Boolean(config.allow_photo_upload);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          disabled={readOnly}
          checked={allow}
          onChange={(e) => {
            const checked = e.target.checked;
            onPatchConfig(
              checked
                ? { allow_photo_upload: true, auto_grade: false }
                : { allow_photo_upload: false, require_photo_upload: false }
            );
          }}
          className="rounded border-stone-300 text-sky-600 focus:ring-sky-500 disabled:opacity-50"
        />
        <span>
          Allow photo evidence upload{hint ? ` (${hint})` : ''}
        </span>
      </label>
      {allow && (
        <>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(config.require_photo_upload)}
              onChange={(e) =>
                onPatchConfig({ require_photo_upload: e.target.checked })
              }
              className="rounded border-stone-300 text-sky-600 focus:ring-sky-500 disabled:opacity-50"
            />
            <span>Photo required</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
            <span>Max</span>
            <select
              disabled={readOnly}
              value={config.max_photos || 2}
              onChange={(e) =>
                onPatchConfig({ max_photos: Number(e.target.value) })
              }
              className="border-0 bg-transparent py-0 pl-0 pr-5 font-semibold text-slate-800 focus:ring-0 disabled:opacity-60 dark:text-slate-200"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n} className="dark:bg-slate-900">
                  {n}
                </option>
              ))}
            </select>
            <span>photo(s)</span>
          </label>
        </>
      )}
    </div>
  );
}

/**
 * Unified warm-ivory Question Editor Card shared across:
 * - Training/Tests/Builder.jsx (variant="sheet", showScopeBar=true)
 * - DocumentTestQuestionsPane.jsx (variant="compact", showScopeBar=false, showSectionReference=true)
 * - DocumentQuestionStudio.jsx (variant="sheet", showScopeBar=false, showSectionReference=true)
 */
export default function QuestionEditorCard({
  question: q,
  index: qIndex,
  displayNum = qIndex + 1,
  canMoveUp = false,
  canMoveDown = false,
  readOnly = false,
  canDelete = true,
  variant = 'sheet', // 'sheet' | 'compact'
  showScopeBar = false,
  showSectionReference = false,
  linkedDocs = [],
  onChange,
  onMove,
  onRemove,
}) {
  const isCompact = variant === 'compact';

  const emit = (nextQ) => {
    if (readOnly || !onChange) return;
    onChange(nextQ);
  };

  const patchQuestion = (patch) => {
    emit({ ...q, ...patch });
  };

  const patchConfig = (patch) => {
    const nextCfg = { ...(q.answer_config || {}), ...patch };
    if (patch.require_working) {
      nextCfg.auto_grade = false;
    }
    const nextQ = { ...q, answer_config: nextCfg };
    nextQ.requires_manual_grading = isQuestionManual(nextQ);
    emit(nextQ);
  };

  const handleToggleOption = (oIndex) => {
    if (readOnly) return;
    const opts = (q.options || []).map((opt, idx) => {
      if (q.question_type === 'MULTI_SELECT') {
        return idx === oIndex ? { ...opt, is_correct: !opt.is_correct } : opt;
      }
      return { ...opt, is_correct: idx === oIndex };
    });
    patchQuestion({ options: opts });
  };

  const handleOptionAnswer = (oIndex, value) => {
    const opts = (q.options || []).map((opt, idx) =>
      idx === oIndex ? { ...opt, answer: value } : opt
    );
    patchQuestion({ options: opts });
  };

  const handleAddOption = () => {
    const opts = [...(q.options || [])];
    if (opts.length >= 6) return;
    const letter = String.fromCharCode(65 + opts.length);
    opts.push({ id: null, answer: `Option ${letter}`, is_correct: false });
    patchQuestion({ options: opts });
  };

  const handleRemoveOption = (oIndex) => {
    const opts = [...(q.options || [])];
    if (opts.length <= 2) return;
    opts.splice(oIndex, 1);
    if (!opts.some((o) => o.is_correct) && opts.length > 0) {
      opts[0] = { ...opts[0], is_correct: true };
    }
    patchQuestion({ options: opts });
  };

  const handleUpdateBlank = (bIdx, field, value) => {
    const blanks = [...(q.answer_config?.blanks || [])];
    blanks[bIdx] = { ...(blanks[bIdx] || {}), [field]: value };
    patchConfig({ blanks });
  };

  const handleAddBlank = () => {
    const blanks = [...(q.answer_config?.blanks || [])];
    const nextNum = blanks.length + 1;
    blanks.push({
      key: `blank_${nextNum}`,
      label: `(${nextNum})`,
      input_type: 'text',
      unit: '',
      expected_answer: '',
      is_required: true,
      min_length: 0,
    });
    patchConfig({ blanks });
  };

  const handleRemoveBlank = (bIdx) => {
    const blanks = [...(q.answer_config?.blanks || [])];
    if (blanks.length <= 1) return;
    blanks.splice(bIdx, 1);
    patchConfig({ blanks });
  };

  return (
    <div
      id={`question-card-${q._uid || q.id || qIndex}`}
      className={`scroll-mt-24 space-y-4 ${
        isCompact
          ? 'rounded-xl border border-[#E6DFCE] bg-[#FFFDF7] p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900'
          : 'py-6 first:pt-3'
      }`}
    >
      {/* Question Meta Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#F1ECE0] px-1.5 font-mono text-[11px] font-bold text-stone-700 dark:bg-slate-800 dark:text-slate-200">
            {String(displayNum).padStart(2, '0')}
          </span>

          <select
            aria-label={`Question ${qIndex + 1} type`}
            disabled={readOnly}
            value={q.question_type}
            onChange={(e) => emit(applyQuestionTypeChange(q, e.target.value))}
            className="border-0 bg-transparent py-0 pl-0 pr-6 text-xs font-semibold text-violet-700 focus:border-0 focus:outline-none focus:ring-0 disabled:opacity-70 dark:text-violet-300"
          >
            <option value="MULTIPLE_CHOICE" className="dark:bg-slate-900">
              Multiple Choice (Single)
            </option>
            <option value="MULTI_SELECT" className="dark:bg-slate-900">
              Multi-Select (Multiple)
            </option>
            <option value="TRUE_FALSE" className="dark:bg-slate-900">
              True / False
            </option>
            <option value="SHORT_ANSWER" className="dark:bg-slate-900">
              Short Answer
            </option>
            <option value="FILL_IN_BLANKS" className="dark:bg-slate-900">
              Fill in Blanks
            </option>
            <option value="LONG_ANSWER" className="dark:bg-slate-900">
              Long Answer / Essay
            </option>
          </select>

          {isQuestionManual(q) && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800">
              Manual Grade
            </span>
          )}
          {q.answer_config?.allow_photo_upload && (
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800">
              Photo (max {q.answer_config?.max_photos || 2})
            </span>
          )}

          <span className="text-stone-300 dark:text-slate-700">·</span>

          <label className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-slate-400">
            <input
              type="number"
              min="0.1"
              step="any"
              required
              disabled={readOnly}
              aria-label={`Question ${qIndex + 1} marks`}
              value={q.marks}
              onChange={(e) => patchQuestion({ marks: e.target.value })}
              className="w-12 border-0 bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-0 focus:outline-none focus:ring-0 disabled:opacity-70 dark:text-white"
            />
            <span>pts</span>
          </label>
        </div>

        <div className="flex items-center gap-0.5">
          {!readOnly && (
            <>
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => onMove?.('up')}
                title="Move question up"
                aria-label="Move question up"
                className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => onMove?.('down')}
                title="Move question down"
                aria-label="Move question down"
                className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {canDelete && !readOnly && (
            <button
              type="button"
              onClick={() => onRemove?.()}
              title="Remove question"
              aria-label={`Remove question ${qIndex + 1}`}
              className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Test Builder Scope Bar */}
      {showScopeBar && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
            <select
              aria-label={`Question ${qIndex + 1} scope`}
              disabled={readOnly}
              value={q.scope || 'catalog'}
              onChange={(e) => {
                const nextScope = e.target.value;
                const firstDoc = linkedDocs[0] || null;
                patchQuestion({
                  scope: nextScope,
                  company_document_id:
                    nextScope === 'document'
                      ? q.company_document_id || firstDoc?.id || null
                      : null,
                  document_title:
                    nextScope === 'document'
                      ? q.document_title || firstDoc?.title || null
                      : null,
                });
              }}
              className="border-0 bg-transparent py-0 pl-0 pr-6 text-xs font-medium text-slate-700 focus:border-0 focus:outline-none focus:ring-0 disabled:opacity-70 dark:text-slate-200"
            >
              <option value="catalog" className="dark:bg-slate-900">
                Catalog Specific
              </option>
              <option value="document" className="dark:bg-slate-900">
                Belong to Document
              </option>
              <option value="global" className="dark:bg-slate-900">
                Global Question
              </option>
            </select>

            {q.scope === 'document' && (
              <>
                <span className="text-stone-300 dark:text-slate-600">→</span>
                <select
                  aria-label={`Question ${qIndex + 1} reference document`}
                  disabled={readOnly}
                  value={q.company_document_id || ''}
                  onChange={(e) => {
                    const docId = Number(e.target.value) || null;
                    const doc = linkedDocs.find((d) => d.id === docId) || null;
                    patchQuestion({
                      company_document_id: docId,
                      document_title: doc?.title || null,
                    });
                  }}
                  className={`min-w-[180px] flex-1 border-0 bg-transparent py-0 pl-0 pr-6 text-xs focus:border-0 focus:outline-none focus:ring-0 ${
                    !q.company_document_id
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'font-medium text-sky-700 dark:text-sky-300'
                  }`}
                >
                  <option value="" disabled className="dark:bg-slate-900">
                    {linkedDocs.length === 0
                      ? 'No linked documents'
                      : 'Select document...'}
                  </option>
                  {linkedDocs.map((doc) => (
                    <option
                      key={doc.id}
                      value={doc.id}
                      className="dark:bg-slate-900"
                    >
                      {doc.title}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  disabled={readOnly}
                  aria-label={`Question ${qIndex + 1} section reference`}
                  value={q.document_section_reference || ''}
                  onChange={(e) =>
                    patchQuestion({ document_section_reference: e.target.value })
                  }
                  placeholder="Section ref (e.g. Clause 4.2)"
                  className="min-w-[160px] flex-1 border-0 bg-transparent p-0 text-xs text-slate-600 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-300 dark:placeholder:text-slate-600"
                />
              </>
            )}
          </div>

          {q.scope === 'document' && q.document_title && (
            <p className="text-[11px] text-sky-700/80 dark:text-sky-400/80">
              Synced with <strong>{q.document_title}</strong> question bank
              across all referencing courses.
            </p>
          )}
        </>
      )}

      {/* Document Drawer / Studio Section Reference */}
      {!showScopeBar && showSectionReference && (
        <div className="flex items-center gap-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-1.5 text-xs dark:bg-slate-800/40">
          <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-wider text-stone-400 dark:text-slate-500">
            Ref
          </span>
          <input
            type="text"
            disabled={readOnly}
            aria-label={`Question ${qIndex + 1} section reference`}
            value={q.document_section_reference || ''}
            onChange={(e) =>
              patchQuestion({ document_section_reference: e.target.value })
            }
            placeholder="Section / Page reference (optional, e.g. Page 2 · Clause 4.1)"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-slate-600 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-300 dark:placeholder:text-slate-600"
          />
        </div>
      )}

      {/* Question Text (borderless auto-expanding) */}
      <PaperParagraphInput
        required
        disabled={readOnly}
        minRows={1}
        value={q.question}
        onChange={(e) => patchQuestion({ question: e.target.value })}
        placeholder={`Write question #${qIndex + 1} here...`}
        className={`font-medium text-slate-900 dark:text-white ${
          isCompact ? 'text-[14px]' : ''
        }`}
      />

      {/* Type-Specific Answer Editor */}
      {OBJECTIVE_TYPES.includes(q.question_type) ? (
        <div className="space-y-1.5 pl-1">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
            {q.question_type === 'MULTI_SELECT'
              ? 'Options · Check all correct answers'
              : 'Options · Select the correct answer'}
          </div>

          <div className="divide-y divide-stone-100/80 dark:divide-slate-800/60">
            {(q.options || []).map((opt, oIndex) => (
              <div key={oIndex} className="flex items-center gap-2.5 py-2">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => handleToggleOption(oIndex)}
                  aria-label={
                    opt.is_correct
                      ? 'Correct answer (click to unmark)'
                      : 'Mark as correct answer'
                  }
                  className={`flex h-4 w-4 shrink-0 items-center justify-center border transition-colors ${
                    q.question_type === 'MULTI_SELECT'
                      ? 'rounded'
                      : 'rounded-full'
                  } ${
                    opt.is_correct
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-stone-300 bg-transparent hover:border-emerald-500 dark:border-slate-600'
                  } disabled:opacity-70`}
                >
                  {opt.is_correct &&
                    (q.question_type === 'MULTI_SELECT' ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    ))}
                </button>

                <input
                  type="text"
                  required
                  disabled={readOnly || q.question_type === 'TRUE_FALSE'}
                  value={opt.answer}
                  onChange={(e) => handleOptionAnswer(oIndex, e.target.value)}
                  placeholder={`Option ${String.fromCharCode(65 + oIndex)}`}
                  className={`min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 disabled:cursor-default dark:placeholder:text-slate-600 ${
                    opt.is_correct
                      ? 'font-medium text-emerald-800 dark:text-emerald-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                />

                {opt.is_correct && (
                  <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Correct
                  </span>
                )}

                {!readOnly &&
                  (q.question_type === 'MULTIPLE_CHOICE' ||
                    q.question_type === 'MULTI_SELECT') &&
                  q.options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(oIndex)}
                      title="Remove option"
                      aria-label={`Remove option ${oIndex + 1}`}
                      className="rounded p-0.5 text-stone-300 transition-colors hover:text-rose-600 dark:text-slate-600 dark:hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
              </div>
            ))}
          </div>

          {!readOnly &&
            (q.question_type === 'MULTIPLE_CHOICE' ||
              q.question_type === 'MULTI_SELECT') &&
            q.options.length < 6 && (
              <button
                type="button"
                onClick={handleAddOption}
                className="mt-1 inline-flex items-center gap-1 pl-6 text-xs font-medium text-stone-500 transition-colors hover:text-violet-700 dark:text-slate-400 dark:hover:text-violet-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Add option
              </button>
            )}
        </div>
      ) : q.question_type === 'SHORT_ANSWER' ? (
        <div className="space-y-3 border-l-2 border-[#EAE3D2] pl-4 dark:border-slate-700">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <label className="inline-flex items-center gap-2 text-stone-500 dark:text-slate-400">
              <span>Input</span>
              <select
                disabled={readOnly}
                value={q.answer_config?.input_type || 'text'}
                onChange={(e) => patchConfig({ input_type: e.target.value })}
                className="border-0 bg-transparent py-0 pl-0 pr-5 font-medium text-slate-800 focus:ring-0 disabled:opacity-60 dark:text-slate-200"
              >
                <option value="text" className="dark:bg-slate-900">
                  Text
                </option>
                <option value="number" className="dark:bg-slate-900">
                  Number
                </option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
              <span>Unit</span>
              <input
                type="text"
                disabled={readOnly}
                value={q.answer_config?.unit || ''}
                onChange={(e) => patchConfig({ unit: e.target.value })}
                placeholder="e.g. ကျပ်, g, %"
                className="w-24 border-0 border-b border-[#E6DFCE] bg-transparent p-0 text-xs font-medium text-slate-800 placeholder:font-normal placeholder:text-stone-300 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
              />
            </label>

            <label
              className={`inline-flex items-center gap-1.5 ${
                q.answer_config?.allow_photo_upload
                  ? 'cursor-not-allowed text-stone-400'
                  : 'cursor-pointer text-slate-700 dark:text-slate-300'
              }`}
            >
              <input
                type="checkbox"
                disabled={readOnly || Boolean(q.answer_config?.allow_photo_upload)}
                checked={
                  !q.answer_config?.allow_photo_upload &&
                  Boolean(q.answer_config?.auto_grade)
                }
                onChange={(e) => patchConfig({ auto_grade: e.target.checked })}
                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500 disabled:opacity-40"
              />
              <span>Auto-grade exact match</span>
            </label>
          </div>

          <ValidationStrip
            readOnly={readOnly}
            isRequired={q.answer_config?.is_required}
            minLength={q.answer_config?.min_length}
            onToggleRequired={(val) => patchConfig({ is_required: val })}
            onMinChange={(val) => patchConfig({ min_length: val })}
          />

          <PhotoEvidenceStrip
            config={q.answer_config}
            hint="Manual Grading"
            readOnly={readOnly}
            onPatchConfig={patchConfig}
          />

          {q.answer_config?.auto_grade && !q.answer_config?.allow_photo_upload && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
                Accepted Answer(s) · comma-separated
              </div>
              <input
                type="text"
                disabled={readOnly}
                value={(q.answer_config?.accepted_answers || []).join(', ')}
                onChange={(e) =>
                  patchConfig({
                    accepted_answers: e.target.value
                      .split(',')
                      .map((v) => v.trim()),
                  })
                }
                placeholder="e.g. 4500000, 4,500,000"
                className="block w-full border-0 border-b border-[#EAE3D2] bg-transparent pb-1 text-[14px] text-emerald-800 placeholder:text-stone-300 focus:border-emerald-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-emerald-300"
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
              Model Answer / Grader Rubric (visible only to graders)
            </div>
            <PaperParagraphInput
              minRows={1}
              disabled={readOnly}
              value={q.reference_answer || ''}
              onChange={(e) =>
                patchQuestion({ reference_answer: e.target.value })
              }
              placeholder="Optional reference answer or scoring guidance..."
              className="text-[13px] text-slate-600 dark:text-slate-300"
            />
          </div>
        </div>
      ) : q.question_type === 'FILL_IN_BLANKS' ? (
        <div className="space-y-3 border-l-2 border-[#EAE3D2] pl-4 dark:border-slate-700">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
            Blanks ({(q.answer_config?.blanks || []).length})
          </div>

          <div className="divide-y divide-stone-100/80 dark:divide-slate-800/60">
            {(q.answer_config?.blanks || []).map((blank, bIdx) => (
              <div
                key={blank.key || bIdx}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-xs"
              >
                <span className="font-mono text-[10px] font-semibold text-stone-400">
                  #{bIdx + 1}
                </span>
                <input
                  type="text"
                  disabled={readOnly}
                  value={blank.label || ''}
                  onChange={(e) =>
                    handleUpdateBlank(bIdx, 'label', e.target.value)
                  }
                  placeholder="Label (e.g. ယနေ့ ၁၆ ပဲရည် ဈေး)"
                  className="min-w-[140px] flex-1 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-[13px] text-slate-800 placeholder:text-stone-300 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                />
                <select
                  disabled={readOnly}
                  value={blank.input_type || 'text'}
                  onChange={(e) =>
                    handleUpdateBlank(bIdx, 'input_type', e.target.value)
                  }
                  className="border-0 bg-transparent py-0 pl-0 pr-5 text-xs text-slate-700 focus:ring-0 dark:text-slate-300"
                >
                  <option value="text" className="dark:bg-slate-900">
                    Text
                  </option>
                  <option value="number" className="dark:bg-slate-900">
                    Number
                  </option>
                </select>
                <input
                  type="text"
                  disabled={readOnly}
                  value={blank.unit || ''}
                  onChange={(e) =>
                    handleUpdateBlank(bIdx, 'unit', e.target.value)
                  }
                  placeholder="Unit"
                  className="w-16 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-xs text-slate-700 placeholder:text-stone-300 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-300"
                />
                <input
                  type="text"
                  disabled={readOnly}
                  value={blank.expected_answer || ''}
                  onChange={(e) =>
                    handleUpdateBlank(bIdx, 'expected_answer', e.target.value)
                  }
                  placeholder="Expected answer"
                  className="w-28 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-xs font-medium text-emerald-700 placeholder:font-normal placeholder:text-stone-300 focus:border-emerald-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-emerald-300"
                />
                <label
                  title="Require this blank to be filled (rejects placeholders like '-')"
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={Boolean(blank.is_required)}
                    onChange={(e) =>
                      handleUpdateBlank(bIdx, 'is_required', e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>Req</span>
                </label>
                <label
                  title="Minimum meaningful character count (0 = no min)"
                  className="inline-flex items-center gap-1 text-[11px] text-stone-500 dark:text-slate-400"
                >
                  <span>Min</span>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    disabled={readOnly}
                    value={blank.min_length ?? 0}
                    onChange={(e) =>
                      handleUpdateBlank(
                        bIdx,
                        'min_length',
                        Math.max(0, Math.min(2000, Number(e.target.value) || 0))
                      )
                    }
                    className="w-11 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-center text-[11px] font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                  />
                </label>
                {!readOnly && (q.answer_config?.blanks || []).length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveBlank(bIdx)}
                    className="rounded p-0.5 text-stone-300 hover:text-rose-600 dark:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={handleAddBlank}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 transition-colors hover:text-violet-700 dark:text-slate-400 dark:hover:text-violet-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Add blank
            </button>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={Boolean(q.answer_config?.require_working)}
                onChange={(e) =>
                  patchConfig({ require_working: e.target.checked })
                }
                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500"
              />
              <span>
                Include Step-by-Step Formula / Working area (Manual Grading)
              </span>
            </label>

            <label
              className={`inline-flex items-center gap-1.5 ${
                q.answer_config?.require_working ||
                q.answer_config?.allow_photo_upload
                  ? 'cursor-not-allowed text-stone-400'
                  : 'cursor-pointer text-slate-700 dark:text-slate-300'
              }`}
            >
              <input
                type="checkbox"
                disabled={
                  readOnly ||
                  Boolean(
                    q.answer_config?.require_working ||
                      q.answer_config?.allow_photo_upload
                  )
                }
                checked={
                  !q.answer_config?.require_working &&
                  !q.answer_config?.allow_photo_upload &&
                  Boolean(q.answer_config?.auto_grade)
                }
                onChange={(e) => patchConfig({ auto_grade: e.target.checked })}
                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500 disabled:opacity-40"
              />
              <span>Auto-grade exact blanks</span>
            </label>
          </div>

          {q.answer_config?.require_working && (
            <ValidationStrip
              label="Working required"
              readOnly={readOnly}
              isRequired={q.answer_config?.working_required}
              minLength={q.answer_config?.working_min_length}
              onToggleRequired={(val) => patchConfig({ working_required: val })}
              onMinChange={(val) => patchConfig({ working_min_length: val })}
            />
          )}

          <PhotoEvidenceStrip
            config={q.answer_config}
            hint="Manual Grading"
            readOnly={readOnly}
            onPatchConfig={patchConfig}
          />

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
              Model Answer / Formula Rubric (visible only to graders)
            </div>
            <PaperParagraphInput
              minRows={1}
              disabled={readOnly}
              value={q.reference_answer || ''}
              onChange={(e) =>
                patchQuestion({ reference_answer: e.target.value })
              }
              placeholder="Formula steps, partial-credit notes, or expected results..."
              className="text-[13px] text-slate-600 dark:text-slate-300"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 border-l-2 border-[#EAE3D2] pl-4 dark:border-slate-700">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-700 dark:text-amber-400">
            Long Answer · Manual Grading Required
          </div>

          <ValidationStrip
            readOnly={readOnly}
            isRequired={q.answer_config?.is_required}
            minLength={q.answer_config?.min_length}
            onToggleRequired={(val) => patchConfig({ is_required: val })}
            onMinChange={(val) => patchConfig({ min_length: val })}
          />

          <PhotoEvidenceStrip
            config={q.answer_config}
            readOnly={readOnly}
            onPatchConfig={patchConfig}
          />

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
              Model Answer / Grader Rubric (visible only to graders)
            </div>
            <PaperParagraphInput
              minRows={2}
              disabled={readOnly}
              value={q.reference_answer || ''}
              onChange={(e) =>
                patchQuestion({ reference_answer: e.target.value })
              }
              placeholder="Write key points, SOP steps, or scoring rubric for assigned graders..."
              className="text-[13px] text-slate-600 dark:text-slate-300"
            />
          </div>
        </div>
      )}
    </div>
  );
}
