import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    CheckCircle2,
    HelpCircle,
    Loader2,
    Plus,
    Save,
    Trash2,
    X,
} from 'lucide-react';

function normalizeQuestions(list) {
    return (Array.isArray(list) ? list : []).map((q, idx) => ({
        _uid: q.id ? `q-${q.id}` : `q-init-${idx}-${Date.now()}`,
        id: q.id || null,
        question: q.question || '',
        question_type: q.question_type || 'MULTIPLE_CHOICE',
        marks: q.marks ?? 1.0,
        document_section_reference: q.document_section_reference || '',
        options: (q.options || []).map((opt) => ({
            id: opt.id || null,
            answer: opt.answer || '',
            is_correct: Boolean(opt.is_correct),
        })),
    }));
}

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
    const [questions, setQuestions] = useState(() => normalizeQuestions(initialQuestions));
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');

    const canEditAny = Boolean(canCreate || canUpdate);

    useEffect(() => {
        setQuestions(normalizeQuestions(initialQuestions));
        setDirty(false);
        setErrorMessage('');
    }, [documentUuid, initialQuestions]);

    const totalMarks = useMemo(
        () => questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0),
        [questions]
    );

    const mutate = (updater) => {
        setQuestions((prev) => updater(prev));
        setDirty(true);
        setErrorMessage('');
    };

    const handleAddQuestion = (type = 'MULTIPLE_CHOICE') => {
        const defaultOptions =
            type === 'TRUE_FALSE'
                ? [
                      { id: null, answer: 'True', is_correct: true },
                      { id: null, answer: 'False', is_correct: false },
                  ]
                : type === 'MULTI_SELECT'
                  ? [
                        { id: null, answer: 'Option A', is_correct: true },
                        { id: null, answer: 'Option B', is_correct: true },
                        { id: null, answer: 'Option C', is_correct: false },
                        { id: null, answer: 'Option D', is_correct: false },
                    ]
                  : [
                        { id: null, answer: 'Option A', is_correct: true },
                        { id: null, answer: 'Option B', is_correct: false },
                        { id: null, answer: 'Option C', is_correct: false },
                        { id: null, answer: 'Option D', is_correct: false },
                    ];

        mutate((prev) => [
            ...prev,
            {
                _uid: `q-new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                id: null,
                question: '',
                question_type: type,
                marks: 1.0,
                document_section_reference: '',
                options: defaultOptions,
            },
        ]);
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

    const handleFieldChange = (index, field, value) => {
        mutate((prev) =>
            prev.map((q, idx) => (idx === index ? { ...q, [field]: value } : q))
        );
    };

    const handleTypeChange = (index, newType) => {
        mutate((prev) =>
            prev.map((q, idx) => {
                if (idx !== index) return q;
                if (newType === 'TRUE_FALSE') {
                    return {
                        ...q,
                        question_type: newType,
                        options: [
                            { id: null, answer: 'True', is_correct: true },
                            { id: null, answer: 'False', is_correct: false },
                        ],
                    };
                }
                let nextOptions =
                    q.options.length >= 2
                        ? q.options.map((o) => ({ ...o }))
                        : [
                              { id: null, answer: 'Option A', is_correct: true },
                              { id: null, answer: 'Option B', is_correct: false },
                          ];
                if (newType === 'MULTIPLE_CHOICE') {
                    let found = false;
                    nextOptions = nextOptions.map((opt) => {
                        if (opt.is_correct && !found) {
                            found = true;
                            return opt;
                        }
                        return { ...opt, is_correct: false };
                    });
                    if (!found && nextOptions.length > 0) {
                        nextOptions[0].is_correct = true;
                    }
                }
                return { ...q, question_type: newType, options: nextOptions };
            })
        );
    };

    const handleOptionAnswerChange = (qIndex, oIndex, value) => {
        mutate((prev) =>
            prev.map((q, idx) => {
                if (idx !== qIndex) return q;
                return {
                    ...q,
                    options: q.options.map((opt, oi) =>
                        oi === oIndex ? { ...opt, answer: value } : opt
                    ),
                };
            })
        );
    };

    const handleToggleCorrect = (qIndex, oIndex) => {
        mutate((prev) =>
            prev.map((q, idx) => {
                if (idx !== qIndex) return q;
                if (q.question_type === 'MULTI_SELECT') {
                    return {
                        ...q,
                        options: q.options.map((opt, oi) =>
                            oi === oIndex ? { ...opt, is_correct: !opt.is_correct } : opt
                        ),
                    };
                }
                return {
                    ...q,
                    options: q.options.map((opt, oi) => ({
                        ...opt,
                        is_correct: oi === oIndex,
                    })),
                };
            })
        );
    };

    const handleAddOption = (qIndex) => {
        mutate((prev) =>
            prev.map((q, idx) => {
                if (idx !== qIndex) return q;
                const letter = String.fromCharCode(65 + q.options.length);
                return {
                    ...q,
                    options: [
                        ...q.options,
                        { id: null, answer: `Option ${letter}`, is_correct: false },
                    ],
                };
            })
        );
    };

    const handleRemoveOption = (qIndex, oIndex) => {
        mutate((prev) =>
            prev.map((q, idx) => {
                if (idx !== qIndex || q.options.length <= 2) return q;
                const remaining = q.options.filter((_, oi) => oi !== oIndex);
                if (!remaining.some((o) => o.is_correct) && remaining.length > 0) {
                    remaining[0] = { ...remaining[0], is_correct: true };
                }
                return { ...q, options: remaining };
            })
        );
    };

    const handleSaveAll = async () => {
        setErrorMessage('');

        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            if (!q.question.trim()) {
                setErrorMessage(`Question #${i + 1} cannot have an empty prompt.`);
                return;
            }
            if (!q.options.some((opt) => opt.is_correct)) {
                setErrorMessage(`Question #${i + 1} must have at least one correct answer.`);
                return;
            }
            if (q.options.some((opt) => !opt.answer.trim())) {
                setErrorMessage(`Question #${i + 1} has an empty option answer.`);
                return;
            }
        }

        setSaving(true);
        try {
            const res = await axios.put(`/api/v1/di/documents/${documentUuid}/questions/sync`, {
                questions: questions.map((q) => ({
                    id: q.id,
                    question: q.question.trim(),
                    question_type: q.question_type,
                    marks: Number(q.marks) || 1,
                    document_section_reference: q.document_section_reference || null,
                    options: q.options.map((opt) => ({
                        id: opt.id,
                        answer: opt.answer.trim(),
                        is_correct: Boolean(opt.is_correct),
                    })),
                })),
            });

            const synced = res.data?.questions || [];
            setQuestions(normalizeQuestions(synced));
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
        <aside className="w-full md:w-[430px] xl:w-[490px] shrink-0 border-l border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900 flex flex-col min-h-0">
            {/* Pane Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300">
                        <HelpCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h2 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                Test Questions
                            </h2>
                            <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                                {questions.length}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {totalMarks.toFixed(1)} total marks · {documentTitle || 'Document'}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
                    title="Hide Test Questions"
                    aria-label="Hide Test Questions"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Quick Add Bar */}
            {canCreate && (
                <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-stone-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 text-[11px]">
                    <button
                        type="button"
                        onClick={() => handleAddQuestion('MULTIPLE_CHOICE')}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 dark:border-indigo-700/60 bg-indigo-50/70 dark:bg-indigo-500/15 px-2.5 py-1 font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25"
                    >
                        <Plus className="h-3 w-3" /> Multiple Choice
                    </button>
                    <button
                        type="button"
                        onClick={() => handleAddQuestion('MULTI_SELECT')}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700"
                    >
                        <Plus className="h-3 w-3" /> Multi-Select
                    </button>
                    <button
                        type="button"
                        onClick={() => handleAddQuestion('TRUE_FALSE')}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700"
                    >
                        <Plus className="h-3 w-3" /> True / False
                    </button>
                </div>
            )}

            {/* Validation / Error Banner */}
            {errorMessage && (
                <div className="shrink-0 mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                </div>
            )}

            {/* Scrollable Questions List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {questions.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 dark:border-slate-700 bg-white/70 dark:bg-slate-950/40 p-8 text-center">
                        <HelpCircle className="h-8 w-8 text-indigo-400 mb-2" />
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            No test questions yet
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 max-w-xs">
                            Read the document on the left and click one of the buttons above to build questions side by side.
                        </p>
                    </div>
                ) : (
                    questions.map((q, qIdx) => (
                        <div
                            key={q._uid}
                            className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 p-3.5 shadow-xs space-y-2.5 text-xs"
                        >
                            {/* Card Header */}
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                    Q{qIdx + 1}
                                </span>
                                <div className="flex items-center gap-1">
                                    {canEditAny && (
                                        <>
                                            <button
                                                type="button"
                                                disabled={qIdx === 0}
                                                onClick={() => handleMoveQuestion(qIdx, 'up')}
                                                className="rounded p-1 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700 disabled:opacity-30"
                                                title="Move up"
                                            >
                                                <ArrowUp className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                disabled={qIdx === questions.length - 1}
                                                onClick={() => handleMoveQuestion(qIdx, 'down')}
                                                className="rounded p-1 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700 disabled:opacity-30"
                                                title="Move down"
                                            >
                                                <ArrowDown className="h-3.5 w-3.5" />
                                            </button>
                                        </>
                                    )}
                                    {canDelete && (
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveQuestion(qIdx)}
                                            className="rounded p-1 text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600"
                                            title="Delete question"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Question Prompt */}
                            <textarea
                                rows={2}
                                value={q.question}
                                disabled={!canEditAny}
                                onChange={(e) => handleFieldChange(qIdx, 'question', e.target.value)}
                                placeholder="Enter your question prompt..."
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-70"
                            />

                            {/* Type, Marks & Section Reference */}
                            <div className="grid grid-cols-12 gap-2">
                                <select
                                    value={q.question_type}
                                    disabled={!canEditAny}
                                    onChange={(e) => handleTypeChange(qIdx, e.target.value)}
                                    className="col-span-5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 disabled:opacity-70"
                                >
                                    <option value="MULTIPLE_CHOICE">Multiple Choice</option>
                                    <option value="MULTI_SELECT">Multi-Select</option>
                                    <option value="TRUE_FALSE">True / False</option>
                                </select>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="0.1"
                                    value={q.marks}
                                    disabled={!canEditAny}
                                    onChange={(e) => handleFieldChange(qIdx, 'marks', e.target.value)}
                                    placeholder="Marks"
                                    title="Marks"
                                    className="col-span-3 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 disabled:opacity-70"
                                />
                                <input
                                    type="text"
                                    value={q.document_section_reference}
                                    disabled={!canEditAny}
                                    onChange={(e) =>
                                        handleFieldChange(qIdx, 'document_section_reference', e.target.value)
                                    }
                                    placeholder="Ref (e.g. Page 2)"
                                    className="col-span-4 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 disabled:opacity-70"
                                />
                            </div>

                            {/* Answer Options */}
                            <div className="space-y-1.5 pt-1">
                                {q.options.map((opt, oIdx) => (
                                    <div
                                        key={`${q._uid}-opt-${oIdx}`}
                                        className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                                            opt.is_correct
                                                ? 'border-emerald-300 dark:border-emerald-700/70 bg-emerald-50/70 dark:bg-emerald-950/30'
                                                : 'border-stone-200/80 dark:border-slate-800 bg-stone-50/60 dark:bg-slate-900/60'
                                        }`}
                                    >
                                        <input
                                            type={q.question_type === 'MULTI_SELECT' ? 'checkbox' : 'radio'}
                                            name={`correct-${q._uid}`}
                                            checked={Boolean(opt.is_correct)}
                                            disabled={!canEditAny}
                                            onChange={() => handleToggleCorrect(qIdx, oIdx)}
                                            className="h-3.5 w-3.5 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                            title="Mark as correct answer"
                                        />
                                        <input
                                            type="text"
                                            value={opt.answer}
                                            disabled={!canEditAny || q.question_type === 'TRUE_FALSE'}
                                            onChange={(e) =>
                                                handleOptionAnswerChange(qIdx, oIdx, e.target.value)
                                            }
                                            placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                                            className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 dark:text-slate-100 focus:outline-none disabled:opacity-80"
                                        />
                                        {canEditAny &&
                                            q.question_type !== 'TRUE_FALSE' &&
                                            q.options.length > 2 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveOption(qIdx, oIdx)}
                                                    className="text-slate-400 hover:text-rose-600 p-0.5"
                                                    title="Remove option"
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            )}
                                    </div>
                                ))}

                                {canEditAny && q.question_type !== 'TRUE_FALSE' && (
                                    <button
                                        type="button"
                                        onClick={() => handleAddOption(qIdx)}
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline pt-0.5"
                                    >
                                        <Plus className="h-3 w-3" /> Add option
                                    </button>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* Sticky Save Footer */}
            {canEditAny && (
                <div className="shrink-0 flex items-center justify-between gap-2 border-t border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        {dirty ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Unsaved changes
                            </span>
                        ) : (
                            <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                <span>Synced</span>
                            </>
                        )}
                    </span>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveAll}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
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
        </aside>
    );
}
