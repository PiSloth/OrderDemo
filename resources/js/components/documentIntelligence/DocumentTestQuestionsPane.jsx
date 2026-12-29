import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertCircle,
    CheckCircle2,
    Eye,
    HelpCircle,
    Loader2,
    Minimize2,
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

export default function DocumentTestQuestionsPane({
    documentUuid,
    documentTitle = '',
    initialQuestions = [],
    canCreate = false,
    canUpdate = false,
    canDelete = false,
    onClose,
    onQuestionsUpdated,
}) {
    const [questions, setQuestions] = useState(() =>
        (Array.isArray(initialQuestions) ? initialQuestions : []).map((q, idx) =>
            normalizeQuestion(q, idx)
        )
    );
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [manualOpen, setManualOpen] = useState(false);
    const [previewOpen, setPreviewOpen] = useState(false);

    const canEditAny = Boolean(canCreate || canUpdate);

    useEffect(() => {
        setQuestions(
            (Array.isArray(initialQuestions) ? initialQuestions : []).map((q, idx) =>
                normalizeQuestion(q, idx)
            )
        );
        setDirty(false);
        setErrorMessage('');
    }, [documentUuid, initialQuestions]);

    const totalMarks = useMemo(
        () => roundMarks(questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0)),
        [questions]
    );

    const mutate = (updater) => {
        setQuestions((prev) => updater(prev));
        setDirty(true);
        setErrorMessage('');
    };

    const handleAddQuestion = (type = 'MULTIPLE_CHOICE') => {
        mutate((prev) => [
            ...prev,
            createEmptyQuestion(type, { scope: 'document' }),
        ]);
    };

    const handleReplaceQuestion = (index, nextQ) => {
        mutate((prev) => prev.map((q, idx) => (idx === index ? nextQ : q)));
    };

    const handleMoveQuestion = (index, direction) => {
        const target = direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= questions.length) return;
        mutate((prev) => {
            const next = [...prev];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    };

    const handleRemoveQuestion = (index) => {
        mutate((prev) => prev.filter((_, idx) => idx !== index));
    };

    const handleSaveAll = async () => {
        setErrorMessage('');

        const validationError = validateQuestionsClient(questions);
        if (validationError) {
            setErrorMessage(validationError);
            return;
        }

        setSaving(true);
        try {
            const res = await axios.put(
                `/api/v1/di/documents/${documentUuid}/questions/sync`,
                {
                    questions: questions.map((q) => serializeQuestionPayload(q)),
                }
            );

            const synced = res.data?.questions || [];
            setQuestions(synced.map((q, idx) => normalizeQuestion(q, idx)));
            setDirty(false);
            toast.success('Test questions saved.');
            onQuestionsUpdated?.(synced);
        } catch (err) {
            const msg =
                err?.response?.data?.message ||
                err?.response?.data?.errors?.questions?.[0] ||
                'Failed to save test questions.';
            setErrorMessage(msg);
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    return (
        <aside className="flex h-full w-full shrink-0 flex-col border-l border-[#E6DFCE] bg-[#F5F1E6] text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 md:w-[500px] xl:w-[580px] min-h-0">
            {/* Warm-Ivory Sticky Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFCE] bg-[#FAF7EF] px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                        <HelpCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h2 className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                Document Test Builder
                            </h2>
                            <span className="rounded-full bg-violet-700 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums">
                                {questions.length}
                            </span>
                        </div>
                        <p className="truncate text-[11px] text-stone-500 dark:text-slate-400">
                            {totalMarks} pts · {documentTitle || 'Document'}
                        </p>
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    <button
                        type="button"
                        disabled={questions.length === 0}
                        onClick={() => setPreviewOpen(true)}
                        title="Preview Questions"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                        <Eye className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                        <span className="hidden sm:inline">Preview</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setManualOpen(true)}
                        title="Question Building Guide (Burmese)"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                        <HelpCircle className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
                        <span className="hidden sm:inline">လမ်းညွှန်</span>
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        title="Exit Full Screen & Close Questions"
                        aria-label="Exit Full Screen & Close Questions"
                    >
                        <Minimize2 className="h-3.5 w-3.5 text-stone-500" />
                        <span>Close</span>
                    </button>
                </div>
            </div>

            {/* Validation / Error Banner */}
            {errorMessage && (
                <div className="shrink-0 mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMessage}</span>
                </div>
            )}

            {/* Scrollable Warm-Ivory Questions Sheet */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {questions.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D8D0BE] bg-[#FFFDF7] p-8 text-center dark:border-slate-700 dark:bg-slate-900/50">
                        <HelpCircle className="mb-2 h-8 w-8 text-violet-500" />
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            No test questions yet
                        </div>
                        <p className="mt-1 max-w-xs text-[11.5px] leading-relaxed text-stone-500 dark:text-slate-400">
                            Read the document on the left, then pick any of the 6 question types below to build assessment questions side by side.
                        </p>
                    </div>
                ) : (
                    questions.map((q, qIdx) => (
                        <QuestionEditorCard
                            key={q._uid || q.id || qIdx}
                            question={q}
                            index={qIdx}
                            displayNum={qIdx + 1}
                            canMoveUp={qIdx > 0}
                            canMoveDown={qIdx < questions.length - 1}
                            readOnly={!canEditAny}
                            canDelete={canDelete}
                            variant="compact"
                            showScopeBar={false}
                            showSectionReference={true}
                            onChange={(nextQ) => handleReplaceQuestion(qIdx, nextQ)}
                            onMove={(dir) => handleMoveQuestion(qIdx, dir)}
                            onRemove={() => handleRemoveQuestion(qIdx)}
                        />
                    ))
                )}

                {/* Add Question Bar at Bottom (separated by hairline, matching Test Builder) */}
                {canCreate && (
                    <div className="border-t border-[#E6DFCE] pt-4 pb-2 dark:border-slate-800">
                        <div className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                            Add Question
                        </div>
                        <AddQuestionToolbar layout="pills" onAdd={handleAddQuestion} />
                    </div>
                )}
            </div>

            {/* Sticky Save Footer */}
            {canEditAny && (
                <div className="shrink-0 flex items-center justify-between gap-2 border-t border-[#E6DFCE] bg-[#FAF7EF] px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <span className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-slate-400">
                        {dirty ? (
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                                Unsaved changes
                            </span>
                        ) : (
                            <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                <span>Synced</span>
                            </>
                        )}
                    </span>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveAll}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3.5 py-1.5 font-semibold text-white shadow-sm transition-colors hover:bg-violet-800 disabled:opacity-50"
                    >
                        {saving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Save className="h-3.5 w-3.5" />
                        )}
                        <span>{saving ? 'Saving...' : 'Save Questions'}</span>
                    </button>
                </div>
            )}

            <TestBuilderManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
            <TestPreviewModal
                open={previewOpen}
                onClose={() => setPreviewOpen(false)}
                training={{ title: documentTitle || 'Document Assessment', code: 'DOC' }}
                data={{
                    title: `${documentTitle || 'Document'} — Question Preview`,
                    passing_score: 70,
                    time_limit_minutes: null,
                    sections: [],
                    questions,
                }}
            />
        </aside>
    );
}
