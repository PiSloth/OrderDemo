import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  GraduationCap,
  HelpCircle,
  Loader2,
  Save,
  X,
} from 'lucide-react';
import TestBuilderManualModal from '../../Pages/Training/Tests/TestBuilderManualModal';
import TestPreviewModal from '../../Pages/Training/Tests/TestPreviewModal';
import AddQuestionToolbar from '../Training/QuestionBuilder/AddQuestionToolbar';
import QuestionEditorCard from '../Training/QuestionBuilder/QuestionEditorCard';
import {
  createEmptyQuestion,
  normalizeQuestion,
  roundMarks,
  serializeQuestionPayload,
  validateQuestionsClient,
} from '../Training/QuestionBuilder/questionSchema';

export default function DocumentQuestionStudio({
  open,
  onClose,
  document: doc,
  canCreate = true,
  canUpdate = true,
  canDelete = true,
  syncUrl = null,
  onQuestionsUpdated,
}) {
  const [questions, setQuestions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const canEditAny = Boolean(canCreate || canUpdate);

  useEffect(() => {
    if (open && doc) {
      setQuestions(
        (doc.questions || []).map((q, idx) => normalizeQuestion(q, idx))
      );
      setDirty(false);
      setErrorMessage('');
      setSuccessMessage('');
    }
  }, [open, doc]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !manualOpen && !previewOpen) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, manualOpen, previewOpen, onClose]);

  const totalMarks = useMemo(
    () =>
      roundMarks(
        questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0)
      ),
    [questions]
  );

  if (!open || !doc) return null;

  const trainingCount = doc.trainings?.length || 0;

  const mutate = (updater) => {
    setQuestions((prev) => updater(prev));
    setDirty(true);
    setErrorMessage('');
    setSuccessMessage('');
  };

  const handleAddQuestion = (type = 'MULTIPLE_CHOICE') => {
    mutate((prev) => [
      ...prev,
      createEmptyQuestion(type, { scope: 'document' }),
    ]);
  };

  const handleReplaceQuestion = (qIndex, nextQ) => {
    mutate((prev) => prev.map((q, idx) => (idx === qIndex ? nextQ : q)));
  };

  const handleMoveQuestion = (qIndex, direction) => {
    const targetIndex = direction === 'up' ? qIndex - 1 : qIndex + 1;
    if (targetIndex < 0 || targetIndex >= questions.length) return;
    mutate((prev) => {
      const next = [...prev];
      [next[qIndex], next[targetIndex]] = [next[targetIndex], next[qIndex]];
      return next;
    });
  };

  const handleRemoveQuestion = (qIndex) => {
    mutate((prev) => prev.filter((_, idx) => idx !== qIndex));
  };

  const handleSaveAll = async () => {
    setErrorMessage('');
    setSuccessMessage('');

    const validationError = validateQuestionsClient(questions);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        questions: questions.map((q) => serializeQuestionPayload(q)),
      };
      const targetUrl = syncUrl || `/document/library/${doc.id}/questions/sync`;
      const response = await axios.put(targetUrl, payload);
      const synced = response.data?.questions || [];
      setQuestions(synced.map((q, idx) => normalizeQuestion(q, idx)));
      setDirty(false);
      setSuccessMessage(
        'Document assessment questions saved and synced across all referencing catalogs.'
      );
      onQuestionsUpdated?.(synced);
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.errors?.questions?.[0] ||
        'Failed to save questions.';
      setErrorMessage(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Full-Screen Sticky Warm-Ivory Top Bar */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFCE] bg-[#FAF7EF] px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
            <HelpCircle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                Document Assessment Studio
              </h2>
              <span className="hidden text-stone-400 sm:inline">/</span>
              <span className="truncate text-xs font-semibold text-violet-700 dark:text-violet-300">
                {doc.title}
              </span>
              {dirty && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Unsaved
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-slate-400">
              <span>
                {questions.length} question(s) · {totalMarks} total pts
              </span>
              {trainingCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300">
                  <GraduationCap className="h-3 w-3" />
                  Synced to {trainingCount} catalog(s)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={questions.length === 0}
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Eye className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <HelpCircle className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
            လမ်းညွှန် (Manual)
          </button>
          {canEditAny && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-violet-800 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {saving ? 'Syncing...' : 'Save & Sync Questions'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Studio"
            className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
            Close
          </button>
        </div>
      </header>

      {/* Banners */}
      {errorMessage && (
        <div className="shrink-0 mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 sm:mx-6">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button type="button" onClick={() => setErrorMessage('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {successMessage && (
        <div className="shrink-0 mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 sm:mx-6">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMessage}</span>
          </div>
          <button type="button" onClick={() => setSuccessMessage('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Split 50/50 Side-by-Side Body */}
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden lg:flex-row">
        {/* Left Pane: Document Reader */}
        <div className="flex h-1/2 w-full flex-col overflow-y-auto border-b border-[#E6DFCE] bg-[#FFFDF7] p-6 dark:border-slate-800 dark:bg-slate-900 lg:h-full lg:w-1/2 lg:border-b-0 lg:border-r sm:p-8">
          <div className="mb-4 flex items-center justify-between border-b border-[#EAE3D2] pb-2.5 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-slate-300">
              <BookOpen className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              Document Reference Text
            </span>
            <span className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-0.5 text-[11px] font-medium text-stone-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {doc.type?.name || 'Document'}
            </span>
          </div>

          <div
            className="prose prose-slate dark:prose-invert max-w-none leading-[1.85] text-slate-800 dark:text-slate-200"
            dangerouslySetInnerHTML={{
              __html:
                doc.body ||
                '<p class="text-stone-400 italic">Empty document text.</p>',
            }}
          />
        </div>

        {/* Right Pane: Shared Warm-Ivory Question Sheet */}
        <div className="h-1/2 w-full overflow-y-auto bg-[#F5F1E6] p-4 dark:bg-slate-950 sm:p-6 lg:h-full lg:w-1/2">
          <div className="mx-auto w-full max-w-[760px] rounded-sm bg-[#FFFDF7] px-5 py-6 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-8 sm:py-7">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EAE3D2] pb-3 dark:border-slate-800">
              <h3 className="text-[15px] font-semibold text-violet-700 dark:text-violet-300">
                Questions ({questions.length})
              </h3>
              <span className="text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                Total marks: <strong className="text-slate-800 dark:text-white">{totalMarks} pts</strong>
              </span>
            </div>

            {questions.length === 0 ? (
              <div className="my-6 rounded-xl border border-dashed border-[#D8D0BE] bg-[#FAF7EF]/50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-800/30">
                <HelpCircle className="mx-auto mb-2 h-8 w-8 text-violet-500" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  No Questions Created for this Document
                </p>
                <p className="mx-auto mt-1 max-w-sm text-xs text-stone-500 dark:text-slate-400">
                  Read the document on the left, then select any question type below to build questions testing knowledge of this SOP.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EAE3D2] dark:divide-slate-800">
                {questions.map((q, qIndex) => (
                  <QuestionEditorCard
                    key={q._uid || q.id || qIndex}
                    question={q}
                    index={qIndex}
                    displayNum={qIndex + 1}
                    canMoveUp={qIndex > 0}
                    canMoveDown={qIndex < questions.length - 1}
                    readOnly={!canEditAny}
                    canDelete={canDelete}
                    variant="sheet"
                    showScopeBar={false}
                    showSectionReference={true}
                    onChange={(nextQ) => handleReplaceQuestion(qIndex, nextQ)}
                    onMove={(dir) => handleMoveQuestion(qIndex, dir)}
                    onRemove={() => handleRemoveQuestion(qIndex)}
                  />
                ))}
              </div>
            )}

            {/* Add Question Bar at Bottom (separated by hairline, matching Test Builder) */}
            {canCreate && (
              <div className="mt-2 border-t border-[#EAE3D2] pt-4 dark:border-slate-800">
                <div className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  Add Question
                </div>
                <AddQuestionToolbar layout="pills" onAdd={handleAddQuestion} />
              </div>
            )}
          </div>
        </div>
      </div>

      <TestBuilderManualModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
      />
      <TestPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        training={{ title: doc.title || 'Document Assessment', code: 'DOC' }}
        data={{
          title: `${doc.title || 'Document'} — Question Preview`,
          passing_score: 70,
          time_limit_minutes: null,
          sections: [],
          questions,
        }}
      />
    </div>
  );
}
