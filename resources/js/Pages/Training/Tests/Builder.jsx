import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, useForm, usePage } from '@inertiajs/react';
import toast, { Toaster } from 'react-hot-toast';
import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  CircleDot,
  ClipboardList,
  ExternalLink,
  Eye,
  Globe,
  GraduationCap,
  HelpCircle,
  Layers,
  ListChecks,
  Loader2,
  Plus,
  Save,
  Search,
  ToggleLeft,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import AppAsideBar from '../../../components/navigation/AppAsideBar';
import TestBuilderManualModal from './TestBuilderManualModal';
import TestPreviewModal from './TestPreviewModal';
import AddQuestionToolbar from '../../../components/Training/QuestionBuilder/AddQuestionToolbar';
import QuestionEditorCard from '../../../components/Training/QuestionBuilder/QuestionEditorCard';
import {
  OBJECTIVE_TYPES,
  TYPE_BADGE_LABEL,
  createEmptyQuestion,
  defaultAnswerConfigForType,
  isQuestionManual,
  normalizeQuestion,
  roundMarks,
} from '../../../components/Training/QuestionBuilder/questionSchema';

/**
 * Borderless auto-expanding paragraph textarea styled like an A4 writing sheet.
 */
function PaperParagraphInput({
  value,
  onChange,
  placeholder,
  minRows = 2,
  required = false,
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
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[15px] leading-7 text-slate-700 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200 dark:placeholder:text-slate-600 ${className}`}
    />
  );
}

/**
 * Borderless auto-expanding A4 sheet heading input for test title.
 */
function PaperTitleInput({ value, onChange, placeholder, required = false }) {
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
      rows={1}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
        }
      }}
      placeholder={placeholder}
      className="mt-1.5 block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-3xl font-bold tracking-tight text-slate-900 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-white dark:placeholder:text-slate-600"
    />
  );
}

function SheetSection({ id, title, hint, helper, rightSlot, children }) {
  return (
    <section id={id} className="group scroll-mt-24 py-5">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold tracking-tight text-slate-900 transition-colors group-focus-within:text-violet-700 dark:text-slate-100 dark:group-focus-within:text-violet-300">
          {title}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {hint && (
            <span className="shrink-0 text-[11px] font-normal text-stone-400 dark:text-slate-500">
              {hint}
            </span>
          )}
          {rightSlot}
        </div>
      </div>
      {helper && (
        <p className="mb-2 text-xs text-stone-500 dark:text-slate-400">{helper}</p>
      )}
      {children}
    </section>
  );
}

const STATUS_BADGE_CLASSES = {
  active:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  draft:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  inactive:
    'bg-stone-100 text-stone-600 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

function orderQuestionsBySections(sections = [], questions = []) {
  if (!sections || sections.length === 0) return [...questions];
  const validKeys = new Set(sections.map((s) => s.client_key));
  const unsectioned = [];
  const bySection = new Map();
  sections.forEach((s) => bySection.set(s.client_key, []));

  questions.forEach((q) => {
    if (q.section_key && validKeys.has(q.section_key)) {
      bySection.get(q.section_key).push(q);
    } else {
      unsectioned.push(q);
    }
  });

  const ordered = [...unsectioned];
  sections.forEach((s) => {
    ordered.push(...(bySection.get(s.client_key) || []));
  });
  return ordered;
}

function buildQuestionGroups(sections = [], questions = []) {
  const validKeys = new Set(sections.map((s) => s.client_key));
  const unsectionedItems = [];
  const sectionBuckets = new Map();
  sections.forEach((s) => sectionBuckets.set(s.client_key, []));

  questions.forEach((q, qIndex) => {
    if (q.section_key && validKeys.has(q.section_key)) {
      sectionBuckets.get(q.section_key).push({ q, qIndex });
    } else {
      unsectionedItems.push({ q, qIndex });
    }
  });

  const groups = [];
  if (unsectionedItems.length > 0) {
    const totalMarks = roundMarks(
      unsectionedItems.reduce((sum, it) => sum + (Number(it.q.marks) || 0), 0)
    );
    groups.push({
      key: '__unsectioned__',
      isUnsectioned: true,
      section: null,
      sIdx: -1,
      title: 'General (Unsectioned)',
      items: unsectionedItems,
      totalMarks,
    });
  }

  sections.forEach((sec, sIdx) => {
    const items = sectionBuckets.get(sec.client_key) || [];
    const totalMarks = roundMarks(
      items.reduce((sum, it) => sum + (Number(it.q.marks) || 0), 0)
    );
    groups.push({
      key: sec.client_key,
      isUnsectioned: false,
      section: sec,
      sIdx,
      title: sec.title || `Section ${sIdx + 1}`,
      items,
      totalMarks,
    });
  });

  let runningNum = 1;
  groups.forEach((group, gIdx) => {
    group.items.forEach((item, itemPos) => {
      item.displayNum = runningNum++;
      item.canMoveUp = gIdx > 0 || itemPos > 0;
      item.canMoveDown =
        gIdx < groups.length - 1 || itemPos < group.items.length - 1;
    });
  });

  return groups;
}

export default function TestBuilder({
  training = {},
  test = {},
  globalQuestions = [],
}) {
  const { flash = {} } = usePage().props;
  const linkedDocs =
    training.company_documents || training.companyDocuments || [];
  const catalogGraders = training.graders || [];

  const initialSections = (test.sections || []).map((s, idx) => ({
    id: s.id || null,
    client_key: s.id ? `sec-${s.id}` : `sec-init-${idx}`,
    title: s.title || '',
    description: s.description || '',
    sort_order: s.sort_order ?? idx + 1,
  }));

  const sectionIdToKey = {};
  initialSections.forEach((s) => {
    if (s.id) sectionIdToKey[String(s.id)] = s.client_key;
  });

  const {
    data,
    setData,
    put,
    transform,
    processing,
    errors,
    isDirty,
    setDefaults,
  } = useForm({
      title: test.title || `${training.title} Assessment`,
      description: test.description || `Evaluation test for ${training.title}`,
      passing_score: test.passing_score ?? training.passing_score ?? 80,
      attempt_limit: test.attempt_limit ?? 1,
      time_limit_minutes: test.time_limit_minutes ?? '',
      status: test.status || 'active',
      sections: initialSections,
      questions: (test.questions || []).map((q, idx) =>
        normalizeQuestion(q, idx, sectionIdToKey)
      ),
    });

  const [activeSection, setActiveSection] = useState('section-test-info');
  const [activeSectionKey, setActiveSectionKey] = useState(
    initialSections.length > 0
      ? initialSections[initialSections.length - 1].client_key
      : ''
  );
  const [globalModalOpen, setGlobalModalOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [docDrawerOpen, setDocDrawerOpen] = useState(false);
  const [docDrawerSearch, setDocDrawerSearch] = useState('');
  const [pickerDocId, setPickerDocId] = useState(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerTypeFilter, setPickerTypeFilter] = useState('ALL');
  const [pickerTargetSectionKey, setPickerTargetSectionKey] = useState('');

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'test-builder-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    if (!globalModalOpen && !docDrawerOpen && !pickerDocId) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (pickerDocId) {
          setPickerDocId(null);
        } else if (docDrawerOpen) {
          setDocDrawerOpen(false);
        } else if (globalModalOpen) {
          setGlobalModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [globalModalOpen, docDrawerOpen, pickerDocId]);

  const pickerDoc = useMemo(
    () => linkedDocs.find((d) => d.id === pickerDocId) || null,
    [linkedDocs, pickerDocId]
  );

  const filteredDrawerDocs = useMemo(() => {
    const q = docDrawerSearch.trim().toLowerCase();
    if (!q) return linkedDocs;
    return linkedDocs.filter((d) => (d.title || '').toLowerCase().includes(q));
  }, [linkedDocs, docDrawerSearch]);

  const filteredPickerQuestions = useMemo(() => {
    if (!pickerDoc) return [];
    const list = pickerDoc.questions || [];
    const q = pickerSearch.trim().toLowerCase();
    return list.filter((dq) => {
      if (pickerTypeFilter !== 'ALL' && dq.question_type !== pickerTypeFilter) {
        return false;
      }
      if (!q) return true;
      const textMatch = (dq.question || '').toLowerCase().includes(q);
      const refMatch = (dq.document_section_reference || '')
        .toLowerCase()
        .includes(q);
      return textMatch || refMatch;
    });
  }, [pickerDoc, pickerSearch, pickerTypeFilter]);

  const openDocumentPicker = (doc, targetSectionOverride = null) => {
    setPickerSearch('');
    setPickerTypeFilter('ALL');
    setPickerTargetSectionKey(
      targetSectionOverride !== null
        ? targetSectionOverride
        : effectiveTargetSectionKey
    );
    setPickerDocId(doc.id);
  };

  const isQuestionInTest = (questionId) => {
    return Boolean(
      questionId && data.questions.some((q) => q.id === questionId)
    );
  };

  const handleAttachExternalQuestion = (
    extQ,
    scope = 'document',
    docTitle = null,
    targetSectionKey = ''
  ) => {
    if (isQuestionInTest(extQ.id)) return;

    const resolvedKey =
      targetSectionKey !== undefined && targetSectionKey !== null
        ? targetSectionKey
        : effectiveTargetSectionKey;

    const nextQuestions = [
      ...data.questions,
      {
        _uid: `q-ext-${extQ.id}-${Date.now()}`,
        id: extQ.id,
        scope,
        company_document_id:
          extQ.company_document_id ||
          (scope === 'document' ? extQ.company_document_id : null),
        document_section_reference: extQ.document_section_reference || '',
        document_title: docTitle || extQ.company_document?.title || null,
        section_key: resolvedKey || '',
        test_section_id: null,
        question: extQ.question,
        question_type: extQ.question_type,
        marks: Number(extQ.marks) || 1.0,
        answer_config:
          extQ.answer_config || defaultAnswerConfigForType(extQ.question_type),
        reference_answer: extQ.reference_answer || '',
        requires_manual_grading: Boolean(extQ.requires_manual_grading),
        options: (extQ.options || []).map((opt) => ({
          id: opt.id || null,
          answer: opt.answer,
          is_correct: Boolean(opt.is_correct),
        })),
      },
    ];
    setData('questions', orderQuestionsBySections(data.sections, nextQuestions));
  };

  const handleDetachQuestion = (questionId) => {
    setData(
      'questions',
      data.questions.filter((q) => q.id !== questionId)
    );
  };

  const handleAttachMultipleFromDoc = (doc, questionsList, targetSectionKey = '') => {
    const newToAdd = [];

    questionsList.forEach((dq) => {
      if (!isQuestionInTest(dq.id)) {
        newToAdd.push({
          _uid: `q-doc-${dq.id}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          id: dq.id,
          scope: 'document',
          company_document_id: doc.id,
          document_section_reference: dq.document_section_reference || '',
          document_title: doc.title,
          section_key: targetSectionKey || '',
          test_section_id: null,
          question: dq.question,
          question_type: dq.question_type,
          marks: Number(dq.marks) || 1.0,
          answer_config:
            dq.answer_config || defaultAnswerConfigForType(dq.question_type),
          reference_answer: dq.reference_answer || '',
          requires_manual_grading: Boolean(dq.requires_manual_grading),
          options: (dq.options || []).map((opt) => ({
            id: opt.id || null,
            answer: opt.answer,
            is_correct: Boolean(opt.is_correct),
          })),
        });
      }
    });

    if (newToAdd.length > 0) {
      setData(
        'questions',
        orderQuestionsBySections(data.sections, [...data.questions, ...newToAdd])
      );
    }
  };

  const handleAttachAllFromDoc = (doc) => {
    handleAttachMultipleFromDoc(doc, doc.questions || [], effectiveTargetSectionKey);
  };

  // Section management helpers
  const handleAddSection = () => {
    const nextNum = data.sections.length + 1;
    const key = `sec-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setData('sections', [
      ...data.sections,
      {
        id: null,
        client_key: key,
        title: `Section ${nextNum}`,
        description: '',
        sort_order: nextNum,
      },
    ]);
    setActiveSectionKey(key);
    setActiveSection(`section-group-${key}`);

    setTimeout(() => {
      const groupEl = document.getElementById(`section-group-${key}`);
      if (groupEl) {
        groupEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const titleInput = document.getElementById(`section-title-${key}`);
      if (titleInput) {
        titleInput.focus();
        titleInput.select();
      }
    }, 80);
  };

  const handleUpdateSection = (sIdx, field, value) => {
    const updated = [...data.sections];
    updated[sIdx] = { ...updated[sIdx], [field]: value };
    setData('sections', updated);
  };

  const handleMoveSection = (sIdx, direction) => {
    const targetIdx = direction === 'up' ? sIdx - 1 : sIdx + 1;
    if (targetIdx < 0 || targetIdx >= data.sections.length) return;
    const updatedSections = [...data.sections];
    const tmp = updatedSections[sIdx];
    updatedSections[sIdx] = updatedSections[targetIdx];
    updatedSections[targetIdx] = tmp;
    setData((prev) => ({
      ...prev,
      sections: updatedSections,
      questions: orderQuestionsBySections(updatedSections, prev.questions),
    }));
  };

  const handleRemoveSection = (sIdx) => {
    const removedKey = data.sections[sIdx]?.client_key;
    const nextSections = data.sections.filter((_, idx) => idx !== sIdx);
    const nextQuestions = data.questions.map((q) =>
      q.section_key === removedKey
        ? { ...q, section_key: '', test_section_id: null }
        : q
    );
    setData((prev) => ({
      ...prev,
      sections: nextSections,
      questions: nextQuestions,
    }));
    if (activeSectionKey === removedKey) {
      setActiveSectionKey(
        nextSections.length > 0
          ? nextSections[nextSections.length - 1].client_key
          : ''
      );
    }
  };

  const handleAddQuestion = (
    type = 'MULTIPLE_CHOICE',
    targetSectionKeyOverride = null
  ) => {
    const targetKey =
      targetSectionKeyOverride !== null
        ? targetSectionKeyOverride
        : effectiveTargetSectionKey;

    const newQ = createEmptyQuestion(type, {
      scope: 'catalog',
      section_key: targetKey || '',
    });

    if (targetKey) {
      setActiveSectionKey(targetKey);
    }

    setData(
      'questions',
      orderQuestionsBySections(data.sections, [...data.questions, newQ])
    );

    setTimeout(() => {
      const cardEl = document.getElementById(`question-card-${newQ._uid}`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
  };

  const handleReplaceQuestion = (qIndex, nextQ) => {
    const updated = [...data.questions];
    updated[qIndex] = nextQ;
    setData('questions', updated);
  };

  const handleMoveQuestion = (qIndex, direction) => {
    const groups = buildQuestionGroups(data.sections, data.questions);
    let gIdx = -1;
    let itemPos = -1;

    for (let i = 0; i < groups.length; i++) {
      const found = groups[i].items.findIndex((it) => it.qIndex === qIndex);
      if (found !== -1) {
        gIdx = i;
        itemPos = found;
        break;
      }
    }
    if (gIdx === -1) return;

    const currentGroup = groups[gIdx];
    const clonedGroups = groups.map((g) => ({
      ...g,
      items: g.items.map((it) => ({ ...it, q: { ...it.q } })),
    }));

    if (direction === 'up') {
      if (itemPos > 0) {
        const arr = clonedGroups[gIdx].items;
        const tmp = arr[itemPos];
        arr[itemPos] = arr[itemPos - 1];
        arr[itemPos - 1] = tmp;
      } else if (gIdx > 0) {
        const [moved] = clonedGroups[gIdx].items.splice(itemPos, 1);
        const prevGroup = clonedGroups[gIdx - 1];
        moved.q.section_key = prevGroup.isUnsectioned ? '' : prevGroup.key;
        prevGroup.items.push(moved);
      } else {
        return;
      }
    } else {
      if (itemPos < currentGroup.items.length - 1) {
        const arr = clonedGroups[gIdx].items;
        const tmp = arr[itemPos];
        arr[itemPos] = arr[itemPos + 1];
        arr[itemPos + 1] = tmp;
      } else if (gIdx < groups.length - 1) {
        const [moved] = clonedGroups[gIdx].items.splice(itemPos, 1);
        const nextGroup = clonedGroups[gIdx + 1];
        moved.q.section_key = nextGroup.isUnsectioned ? '' : nextGroup.key;
        nextGroup.items.unshift(moved);
      } else {
        return;
      }
    }

    const nextQuestions = clonedGroups.flatMap((g) => g.items.map((it) => it.q));
    setData('questions', nextQuestions);
  };

  const handleRemoveQuestion = (qIndex) => {
    const updated = [...data.questions];
    updated.splice(qIndex, 1);
    setData('questions', updated);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    transform((formData) => ({
      ...formData,
      questions: orderQuestionsBySections(
        formData.sections,
        formData.questions
      ),
    }));
    put(`/training/tests/${test.id}/save-builder`, {
      preserveScroll: true,
      onSuccess: () => {
        setDefaults();
        toast.success('Test assessment saved successfully.', {
          id: 'test-builder-save',
        });
      },
      onError: (errs) => {
        const firstMsg = Object.values(errs || {})[0];
        toast.error(String(firstMsg || 'Failed to save test.'), {
          id: 'test-builder-error',
        });
      },
    });
  };

  const scrollToSection = (sectionId) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const totalDocQuestionsAvailable = useMemo(
    () => linkedDocs.reduce((sum, d) => sum + (d.questions?.length || 0), 0),
    [linkedDocs]
  );

  const totalMarks = useMemo(
    () =>
      roundMarks(
        data.questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0)
      ),
    [data.questions]
  );

  const questionGroups = useMemo(
    () => buildQuestionGroups(data.sections, data.questions),
    [data.sections, data.questions]
  );

  const effectiveTargetSectionKey = useMemo(() => {
    if (data.sections.length === 0) return '';
    if (
      activeSectionKey &&
      data.sections.some((s) => s.client_key === activeSectionKey)
    ) {
      return activeSectionKey;
    }
    return data.sections[data.sections.length - 1].client_key;
  }, [data.sections, activeSectionKey]);

  const effectiveTargetSectionLabel = useMemo(() => {
    if (!effectiveTargetSectionKey) return '';
    const sIdx = data.sections.findIndex(
      (s) => s.client_key === effectiveTargetSectionKey
    );
    if (sIdx === -1) return '';
    const sec = data.sections[sIdx];
    return `S${sIdx + 1} · ${sec.title || `Section ${sIdx + 1}`}`;
  }, [data.sections, effectiveTargetSectionKey]);

  const manualCount = useMemo(
    () => data.questions.filter((q) => isQuestionManual(q)).length,
    [data.questions]
  );

  const scopeCounts = useMemo(() => {
    return data.questions.reduce(
      (acc, q) => {
        if (q.scope === 'document') acc.document += 1;
        else if (q.scope === 'global') acc.global += 1;
        else acc.catalog += 1;
        return acc;
      },
      { catalog: 0, document: 0, global: 0 }
    );
  }, [data.questions]);

  const filteredGlobalQuestions = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return globalQuestions;
    return globalQuestions.filter((gq) =>
      (gq.question || '').toLowerCase().includes(q)
    );
  }, [globalQuestions, globalSearch]);

  const tocSteps = useMemo(() => {
    return [
      {
        id: 'section-test-info',
        step: '01',
        label: 'Assessment Info',
        meta: data.time_limit_minutes
          ? `${data.passing_score}% · ${data.time_limit_minutes}m`
          : `${data.passing_score}% · ${data.attempt_limit} tries`,
      },
      {
        id: 'section-test-description',
        step: '02',
        label: 'Instructions',
        meta: data.description?.trim() ? 'Added' : 'Optional',
      },
      {
        id: 'section-questions',
        step: '03',
        label: 'Questions',
        meta: `${data.questions.length} · ${totalMarks} pts`,
      },
    ];
  }, [
    data.passing_score,
    data.attempt_limit,
    data.time_limit_minutes,
    data.description,
    data.questions.length,
    totalMarks,
  ]);

  const statusKey = String(data.status || 'active').toLowerCase();

  return (
    <div className="flex min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:pl-[84px]">
      <Head title={`Test Builder — ${training.title || 'Assessment'}`} />
      <Toaster position="top-right" />
      <AppAsideBar showMobileFloatingTrigger={false} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Toolbar */}
        <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-4 lg:px-5">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                <ClipboardList className="h-4 w-4" />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Test & Assessment Builder
                </span>
                {training.code && (
                  <>
                    <span className="text-stone-400">/</span>
                    <span className="font-mono text-[11px] font-medium text-stone-600 dark:text-slate-300">
                      {training.code}
                    </span>
                  </>
                )}
                {isDirty && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Unsaved changes
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.questions.length === 0}
                onClick={() => setPreviewOpen(true)}
                title={
                  data.questions.length === 0
                    ? 'Add at least 1 question to preview'
                    : 'Preview how this test appears to employees'
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Eye className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Preview
              </button>
              <button
                type="button"
                onClick={() => setDocDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Document Bank</span>
                <span className="rounded-full bg-[#EFE9DA] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-stone-700 dark:bg-slate-700 dark:text-slate-200">
                  {totalDocQuestionsAvailable}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <HelpCircle className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
                လမ်းညွှန် (Manual)
              </button>
              {training.id && (
                <Link
                  href={`/training/trainings/${training.id}/edit`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  Catalog Sheet
                </Link>
              )}
              <Link
                href="/training/trainings"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Link>
            </div>
          </div>
        </header>

        {/* Main 3-Column Workspace */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-3 py-6 sm:px-4 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-5 xl:gap-6"
        >
          {/* Left Table of Contents */}
          <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:w-44 xl:w-48">
            <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
              Contents
            </div>
            <nav aria-label="Assessment sections" className="relative">
              <div
                aria-hidden="true"
                className="absolute bottom-5 left-[19px] top-5 w-px bg-[#DFD8C6] dark:bg-slate-800"
              />
              <ol className="space-y-1.5">
                {tocSteps.map((item) => {
                  const isActive =
                    activeSection === item.id ||
                    (item.id === 'section-questions' &&
                      activeSection.startsWith('section-group-'));
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => scrollToSection(item.id)}
                        className={`group relative flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors ${
                          isActive
                            ? 'bg-[#ECE6D6]/80 text-slate-900 dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 hover:bg-[#EDE7D9]/50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200'
                        }`}
                      >
                        <span
                          className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors ${
                            isActive
                              ? 'bg-violet-700 text-white shadow-sm'
                              : 'border border-[#D8D0BE] bg-[#FAF7EF] text-stone-500 group-hover:border-violet-400 group-hover:text-violet-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                          }`}
                        >
                          {item.step}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium leading-snug">
                            {item.label}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-stone-500 dark:text-slate-500">
                            {item.meta}
                          </span>
                        </span>
                      </button>

                      {/* Scrollable per-section sub-content table with total marks */}
                      {item.id === 'section-questions' &&
                        data.sections.length > 0 &&
                        questionGroups.length > 0 && (
                          <div className="ml-5 mt-1.5 max-h-[calc(100vh-22rem)] space-y-1 overflow-y-auto border-l border-[#DFD8C6] pl-2.5 pr-1 dark:border-slate-800">
                            {questionGroups.map((group) => {
                              const isSubActive =
                                activeSection === `section-group-${group.key}` ||
                                (!group.isUnsectioned &&
                                  activeSectionKey === group.key);
                              const shortBadge = group.isUnsectioned
                                ? 'Gen'
                                : `S${group.sIdx + 1}`;
                              return (
                                <button
                                  key={group.key}
                                  type="button"
                                  title={`${group.title} (${group.items.length} Qs · ${group.totalMarks} pts)`}
                                  onClick={() => {
                                    if (!group.isUnsectioned) {
                                      setActiveSectionKey(group.key);
                                    }
                                    scrollToSection(`section-group-${group.key}`);
                                  }}
                                  className={`flex w-full items-start gap-1.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                                    isSubActive
                                      ? 'bg-indigo-50/90 text-indigo-900 ring-1 ring-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-200 dark:ring-indigo-800'
                                      : 'text-slate-600 hover:bg-[#EDE7D9]/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200'
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] font-bold ${
                                      group.isUnsectioned
                                        ? 'bg-stone-200/70 text-stone-600 dark:bg-slate-800 dark:text-slate-400'
                                        : isSubActive
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-[#EFE9DA] text-indigo-700 dark:bg-slate-800 dark:text-indigo-300'
                                    }`}
                                  >
                                    {shortBadge}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[11.5px] font-medium leading-tight">
                                      {group.title}
                                    </span>
                                    <span className="mt-0.5 block truncate text-[10px] font-semibold tabular-nums text-stone-500 dark:text-slate-400">
                                      {group.items.length} Qs · {group.totalMarks} pts
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                    </li>
                  );
                })}
              </ol>
            </nav>
          </aside>

          {/* Center A4 Ivory Writing Sheet */}
          <article className="h-auto w-full min-w-0 max-w-[900px] flex-1 rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-10 xl:px-14 xl:py-12">
            {/* Sheet Heading = Test Title */}
            <header className="mb-6 border-b border-[#EAE3D2] pb-6 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                  Training Master · Assessment Sheet
                </p>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    STATUS_BADGE_CLASSES[statusKey] ||
                    STATUS_BADGE_CLASSES.inactive
                  }`}
                >
                  {data.status}
                </span>
              </div>

              <PaperTitleInput
                value={data.title}
                onChange={(val) => setData('title', val)}
                placeholder="Untitled Assessment..."
                required
              />
              {errors.title && (
                <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {errors.title}
                </p>
              )}
            </header>

            {/* Section 01: Assessment Info List */}
            <section id="section-test-info" className="scroll-mt-24 pb-4">
              <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                {/* Linked Training Catalog */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Training Catalog
                  </span>
                  <div className="min-w-0 flex-1 text-[15px]">
                    {training.id ? (
                      <Link
                        href={`/training/trainings/${training.id}/edit`}
                        className="inline-flex flex-wrap items-center gap-2 text-slate-800 transition-colors hover:text-violet-700 dark:text-slate-200 dark:hover:text-violet-300"
                      >
                        <span className="font-mono text-sm font-semibold text-sky-700 dark:text-sky-300">
                          {training.code}
                        </span>
                        <span className="font-medium">{training.title}</span>
                      </Link>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                  </div>
                </div>

                {/* Passing Score */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor="test-passing-score"
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Passing Score
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="inline-flex items-center gap-1">
                      <input
                        id="test-passing-score"
                        type="number"
                        min={0}
                        max={100}
                        required
                        value={data.passing_score}
                        onChange={(e) =>
                          setData('passing_score', Number(e.target.value))
                        }
                        className="w-16 border-0 bg-transparent p-0 text-[15px] font-semibold tabular-nums text-emerald-700 focus:border-0 focus:outline-none focus:ring-0 dark:text-emerald-400"
                      />
                      <span className="text-[15px] font-medium text-stone-500 dark:text-slate-400">
                        %
                      </span>
                    </div>
                    {errors.passing_score && (
                      <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errors.passing_score}
                      </p>
                    )}
                  </div>
                </div>

                {/* Attempt Limit */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor="test-attempt-limit"
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Attempt Limit
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        id="test-attempt-limit"
                        type="number"
                        min={1}
                        required
                        value={data.attempt_limit}
                        onChange={(e) =>
                          setData('attempt_limit', Number(e.target.value))
                        }
                        className="w-14 border-0 bg-transparent p-0 text-[15px] font-medium tabular-nums text-slate-900 focus:border-0 focus:outline-none focus:ring-0 dark:text-white"
                      />
                      <span className="text-[15px] text-stone-500 dark:text-slate-400">
                        attempt(s)
                      </span>
                    </div>
                    {errors.attempt_limit && (
                      <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errors.attempt_limit}
                      </p>
                    )}
                  </div>
                </div>

                {/* Time Limit */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor="test-time-limit"
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Time Limit
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        id="test-time-limit"
                        type="number"
                        min={1}
                        max={600}
                        placeholder="No limit"
                        value={data.time_limit_minutes}
                        onChange={(e) =>
                          setData('time_limit_minutes', e.target.value)
                        }
                        className="w-20 border-0 bg-transparent p-0 text-[15px] font-medium tabular-nums text-slate-900 placeholder:font-normal placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-white dark:placeholder:text-slate-600"
                      />
                      <span className="text-[15px] text-stone-500 dark:text-slate-400">
                        minutes
                      </span>
                    </div>
                    {errors.time_limit_minutes && (
                      <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errors.time_limit_minutes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Assigned Graders (defined on Catalog Sheet) */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Assigned Graders
                  </span>
                  <div className="min-w-0 flex-1 text-[14px]">
                    {catalogGraders.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-800 dark:text-slate-200">
                        {catalogGraders.map((g, idx) => (
                          <React.Fragment key={g.id}>
                            {idx > 0 && (
                              <span className="text-stone-400">/</span>
                            )}
                            <span className="font-medium">{g.name}</span>
                          </React.Fragment>
                        ))}
                        {training.id && (
                          <Link
                            href={`/training/trainings/${training.id}/edit#section-graders`}
                            className="ml-2 text-xs font-medium text-violet-700 hover:underline dark:text-violet-300"
                          >
                            Edit on Catalog
                          </Link>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={
                            manualCount > 0
                              ? 'font-medium text-amber-700 dark:text-amber-400'
                              : 'italic text-stone-400 dark:text-slate-500'
                          }
                        >
                          {manualCount > 0
                            ? 'No graders assigned yet — required to grade written questions.'
                            : 'No graders assigned on this catalog.'}
                        </span>
                        {training.id && (
                          <Link
                            href={`/training/trainings/${training.id}/edit#section-graders`}
                            className="font-medium text-violet-700 hover:underline dark:text-violet-300"
                          >
                            Assign on Catalog
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Status */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor="test-status"
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Status
                  </label>
                  <div className="min-w-0 flex-1">
                    <select
                      id="test-status"
                      value={data.status}
                      onChange={(e) => setData('status', e.target.value)}
                      className="border-0 bg-transparent py-0 pl-0 pr-7 text-[15px] text-slate-800 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200"
                    >
                      <option value="active" className="dark:bg-slate-900">
                        Active
                      </option>
                      <option value="draft" className="dark:bg-slate-900">
                        Draft
                      </option>
                      <option value="inactive" className="dark:bg-slate-900">
                        Inactive
                      </option>
                    </select>
                  </div>
                </div>
              </div>
            </section>

            <div className="divide-y divide-stone-100 border-t border-stone-100 dark:divide-slate-800/80 dark:border-slate-800/80">
              {/* Section 02: Instructions / Description */}
              <SheetSection
                id="section-test-description"
                title="Instructions / Description"
              >
                <PaperParagraphInput
                  minRows={2}
                  value={data.description}
                  onChange={(e) => setData('description', e.target.value)}
                  placeholder="Write test instructions, grading notes, or guidance for trainees..."
                />
                {errors.description && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {errors.description}
                  </p>
                )}
              </SheetSection>

              {/* Section 03: Test Questions (inline section groups) */}
              <SheetSection
                id="section-questions"
                title={`Questions (${data.questions.length})`}
                helper={`Total marks: ${totalMarks} pts · ${scopeCounts.catalog} catalog, ${scopeCounts.document} document, ${scopeCounts.global} global`}
              >
                {errors.questions && (
                  <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                    {errors.questions}
                  </p>
                )}

                {(() => {
                  const renderQuestionCard = (
                    q,
                    qIndex,
                    displayNum = qIndex + 1,
                    canMoveUp = qIndex > 0,
                    canMoveDown = qIndex < data.questions.length - 1
                  ) => (
                    <QuestionEditorCard
                      key={q._uid || q.id || qIndex}
                      question={q}
                      index={qIndex}
                      displayNum={displayNum}
                      canMoveUp={canMoveUp}
                      canMoveDown={canMoveDown}
                      variant="sheet"
                      showScopeBar={true}
                      linkedDocs={linkedDocs}
                      onChange={(nextQ) => handleReplaceQuestion(qIndex, nextQ)}
                      onMove={(dir) => handleMoveQuestion(qIndex, dir)}
                      onRemove={() => handleRemoveQuestion(qIndex)}
                    />
                  );

                  if (data.sections.length > 0) {
                    return (
                      <div className="space-y-8 pt-2">
                        {questionGroups.map((group) => {
                          const isSelectedGroup =
                            !group.isUnsectioned &&
                            activeSectionKey === group.key;
                          return (
                            <div
                              key={group.key}
                              id={`section-group-${group.key}`}
                              onClick={() => {
                                if (!group.isUnsectioned) {
                                  setActiveSectionKey(group.key);
                                  setActiveSection(`section-group-${group.key}`);
                                }
                              }}
                              className={`scroll-mt-24 space-y-2 rounded-xl transition-shadow ${
                                isSelectedGroup
                                  ? 'ring-1 ring-indigo-300/70 ring-offset-4 ring-offset-[#FFFDF7] dark:ring-indigo-700/70 dark:ring-offset-slate-900'
                                  : ''
                              }`}
                            >
                              {group.isUnsectioned ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#DFD8C6] bg-[#FAF7EF]/50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800/30">
                                  <div>
                                    <div className="text-xs font-bold text-stone-600 dark:text-slate-300">
                                      General (Unsectioned)
                                    </div>
                                    <div className="text-[11px] text-stone-400 dark:text-slate-500">
                                      Questions outside named sections (use ↓ to move into Section 01)
                                    </div>
                                  </div>
                                  <span className="rounded-full bg-[#EFE9DA] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-stone-700 dark:bg-slate-700 dark:text-slate-200">
                                    {group.items.length} Qs · {group.totalMarks} pts
                                  </span>
                                </div>
                              ) : (
                                <div className="rounded-xl border-l-4 border-indigo-500 bg-[#FAF7EF] px-4 py-3.5 dark:bg-slate-800/60">
                                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
                                        <Layers className="h-3 w-3" />
                                        Section {String(group.sIdx + 1).padStart(2, '0')}
                                      </span>
                                      <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-stone-700 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                                        {group.items.length} Qs · {group.totalMarks} pts
                                      </span>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled={group.sIdx === 0}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleMoveSection(group.sIdx, 'up');
                                        }}
                                        title="Move section up"
                                        className="rounded-lg p-1 text-stone-400 hover:bg-stone-200/60 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={group.sIdx === data.sections.length - 1}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleMoveSection(group.sIdx, 'down');
                                        }}
                                        title="Move section down"
                                        className="rounded-lg p-1 text-stone-400 hover:bg-stone-200/60 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleRemoveSection(group.sIdx);
                                        }}
                                        title="Remove section"
                                        className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="space-y-1">
                                    <input
                                      id={`section-title-${group.key}`}
                                      type="text"
                                      required
                                      value={group.section.title}
                                      onChange={(e) =>
                                        handleUpdateSection(
                                          group.sIdx,
                                          'title',
                                          e.target.value
                                        )
                                      }
                                      placeholder={`Section ${group.sIdx + 1} title (e.g. အပိုင်း (၁) - ရွှေအရည်အသွေး)`}
                                      className="block w-full border-0 bg-transparent p-0 text-base font-bold text-slate-900 placeholder:font-normal placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-white dark:placeholder:text-slate-600"
                                    />
                                    <input
                                      type="text"
                                      value={group.section.description || ''}
                                      onChange={(e) =>
                                        handleUpdateSection(
                                          group.sIdx,
                                          'description',
                                          e.target.value
                                        )
                                      }
                                      placeholder="Optional section instruction..."
                                      className="block w-full border-0 bg-transparent p-0 text-xs text-stone-500 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-400 dark:placeholder:text-slate-600"
                                    />
                                  </div>
                                </div>
                              )}

                              {group.items.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-[#E6DFCE] py-6 text-center text-xs italic text-stone-400 dark:border-slate-800 dark:text-slate-500">
                                  No questions in this section yet — add one below or from the right panel.
                                </div>
                              ) : (
                                <div className="divide-y divide-[#EAE3D2] pl-2 dark:divide-slate-800">
                                  {group.items.map((item) =>
                                    renderQuestionCard(
                                      item.q,
                                      item.qIndex,
                                      item.displayNum,
                                      item.canMoveUp,
                                      item.canMoveDown
                                    )
                                  )}
                                </div>
                              )}

                              {!group.isUnsectioned && (
                                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EAE3D2]/80 pt-3 dark:border-slate-800/80">
                                  <AddQuestionToolbar
                                    layout="pills"
                                    onAdd={(type) => handleAddQuestion(type, group.key)}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveSectionKey(group.key);
                                      setDocDrawerOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1 text-[11px] font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300"
                                  >
                                    <BookOpen className="h-3 w-3" />
                                    Doc Bank
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  if (data.questions.length === 0) {
                    return (
                      <div className="py-10 text-center text-sm italic text-stone-400 dark:text-slate-500">
                        No questions added yet. Add a section header or question
                        using the buttons below or from the right sidebar.
                      </div>
                    );
                  }

                  return (
                    <div className="divide-y divide-[#EAE3D2] dark:divide-slate-800">
                      {data.questions.map((q, qIndex) =>
                        renderQuestionCard(
                          q,
                          qIndex,
                          qIndex + 1,
                          qIndex > 0,
                          qIndex < data.questions.length - 1
                        )
                      )}
                    </div>
                  );
                })()}

                {/* Add Question / Section Bar (flat mode only — sectioned mode has per-section bars) */}
                {data.sections.length === 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[#EAE3D2] pt-5 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:border-indigo-400 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                  >
                    <Layers className="h-3 w-3" />
                    + Section
                  </button>
                  <button
                  type="button"
                  onClick={() => setDocDrawerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  Document Bank ({totalDocQuestionsAvailable})
                </button>
                {globalQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setGlobalModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                    >
                      <Globe className="h-3 w-3" />
                      Global ({globalQuestions.length})
                    </button>
                  )}
                  <AddQuestionToolbar
                    layout="pills"
                    onAdd={(type) => handleAddQuestion(type)}
                  />
                </div>
                )}
              </SheetSection>
            </div>
          </article>

          {/* Right Sidebar: Actions, Add Question & Summary */}
          <aside className="w-full shrink-0 space-y-5 lg:sticky lg:top-16 lg:w-48 xl:w-52">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Actions
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="submit"
                  disabled={processing || data.questions.length === 0}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-violet-700 px-2.5 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {processing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save
                </button>
                <Link
                  href="/training/trainings"
                  className="inline-flex items-center justify-center rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </Link>
              </div>
              {data.questions.length === 0 ? (
                <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Add at least 1 question
                </p>
              ) : isDirty ? (
                <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Unsaved edits
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Add Section / Question
              </div>
              {effectiveTargetSectionLabel && (
                <p
                  title={effectiveTargetSectionLabel}
                  className="truncate text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300"
                >
                  Target: {effectiveTargetSectionLabel}
                </p>
              )}
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={handleAddSection}
                  className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-left text-xs font-semibold text-indigo-800 transition-colors hover:border-indigo-400 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-950"
                >
                  <Layers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  Section Header
                </button>
                <AddQuestionToolbar
                  layout="sidebar"
                  onAdd={(type) => handleAddQuestion(type)}
                />
                <button
                  type="button"
                  onClick={() => setDocDrawerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  Document Bank ({totalDocQuestionsAvailable})
                </button>
                {globalQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setGlobalModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Globe className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    Global Bank ({globalQuestions.length})
                  </button>
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Summary
              </div>
              <div className="space-y-1.5 border-l border-[#E0D9C8] pl-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Status</span>
                  <strong className="capitalize text-slate-900 dark:text-white">
                    {data.status}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Pass Score</span>
                  <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {data.passing_score}%
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Attempts</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.attempt_limit}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Time Limit</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.time_limit_minutes
                      ? `${data.time_limit_minutes} min`
                      : 'None'}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Questions</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.questions.length}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Manual Qs</span>
                  <strong
                    className={`tabular-nums ${
                      manualCount > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {manualCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Total Marks</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {totalMarks} pts
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Catalog</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {scopeCounts.catalog}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Document</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {scopeCounts.document}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Global</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {scopeCounts.global}
                  </strong>
                </div>
              </div>
            </div>
          </aside>
        </form>
      </div>

      {/* Referenced Documents Question Bank — Right Drawer */}
      {docDrawerOpen && (
        <div
          className="fixed inset-0 z-[1350] flex justify-end bg-black/35 backdrop-blur-[1.5px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDocDrawerOpen(false);
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Referenced Documents Question Bank"
            className="flex h-full w-full max-w-md flex-col border-l border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-[#EAE3D2] bg-[#FAF7EF] px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-sky-100 p-1.5 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Referenced Documents Bank
                  </h2>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    {linkedDocs.length} document(s) · {totalDocQuestionsAvailable}{' '}
                    question(s) available
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close document bank drawer"
                onClick={() => setDocDrawerOpen(false)}
                className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {linkedDocs.length > 3 && (
              <div className="border-b border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={docDrawerSearch}
                    onChange={(e) => setDocDrawerSearch(e.target.value)}
                    placeholder="Filter documents..."
                    className="w-full rounded-xl border border-[#DDD5C3] bg-white py-1.5 pl-9 pr-8 text-xs text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {docDrawerSearch && (
                    <button
                      type="button"
                      onClick={() => setDocDrawerSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 py-4">
              {linkedDocs.length === 0 ? (
                <div className="space-y-2 rounded-xl border border-dashed border-[#DFD8C6] bg-[#FAF7EF]/60 px-4 py-10 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <BookOpen className="mx-auto h-7 w-7 text-stone-300 dark:text-slate-600" />
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    No reference documents linked yet.
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    Link SOP documents on the Training Catalog sheet to pull their
                    questions here.
                  </p>
                  {training.id && (
                    <Link
                      href={`/training/trainings/${training.id}/edit#section-documents`}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-white px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 dark:border-slate-700 dark:bg-slate-800 dark:text-violet-300"
                    >
                      Open Catalog Sheet
                    </Link>
                  )}
                </div>
              ) : filteredDrawerDocs.length === 0 ? (
                <div className="py-10 text-center text-xs italic text-stone-400">
                  No documents match "{docDrawerSearch}".
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredDrawerDocs.map((doc) => {
                    const docQuestions = doc.questions || [];
                    const includedCount = docQuestions.filter((dq) =>
                      isQuestionInTest(dq.id)
                    ).length;

                    return (
                      <div
                        key={doc.id}
                        className="space-y-3 rounded-xl border border-[#E6DFCE] bg-[#FAF7EF]/70 p-4 dark:border-slate-700 dark:bg-slate-800/50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold leading-snug text-slate-900 dark:text-white">
                              {doc.title}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="rounded-full bg-[#EFE9DA] px-2 py-0.5 font-semibold text-stone-700 dark:bg-slate-700 dark:text-slate-200">
                                {includedCount}/{docQuestions.length} included
                              </span>
                              <a
                                href={
                                  doc.uuid
                                    ? `/document-intelligence/docs/${doc.uuid}`
                                    : `/document/library?doc=${doc.id}`
                                }
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-400"
                              >
                                Studio
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        </div>

                        {docQuestions.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openDocumentPicker(doc)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-violet-800"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Include Question ({docQuestions.length})
                            </button>
                            {includedCount < docQuestions.length && (
                              <button
                                type="button"
                                onClick={() => handleAttachAllFromDoc(doc)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-violet-400 hover:text-violet-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                              >
                                Include All
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs italic text-stone-400 dark:text-slate-500">
                            No questions built for this document yet.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[#EAE3D2] bg-[#FAF7EF] px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setDocDrawerOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Close
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Per-Document Question Picker Pop-up Modal */}
      {pickerDoc && (() => {
        const docQuestions = pickerDoc.questions || [];
        const includedCount = docQuestions.filter((dq) =>
          isQuestionInTest(dq.id)
        ).length;
        const typeFilterOptions = [
          { key: 'ALL', label: 'All' },
          { key: 'MULTIPLE_CHOICE', label: 'Single' },
          { key: 'MULTI_SELECT', label: 'Multi' },
          { key: 'TRUE_FALSE', label: 'T/F' },
          { key: 'SHORT_ANSWER', label: 'Short' },
          { key: 'FILL_IN_BLANKS', label: 'Blanks' },
          { key: 'LONG_ANSWER', label: 'Long' },
        ];
        const unincludedVisible = filteredPickerQuestions.filter(
          (dq) => !isQuestionInTest(dq.id)
        );

        return (
          <div
            className="fixed inset-0 z-[1450] flex items-center justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:p-5"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPickerDocId(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Pick questions from ${pickerDoc.title}`}
              className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-[#EAE3D2] bg-[#FAF7EF] px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 items-start gap-2.5">
                  <div className="mt-0.5 shrink-0 rounded-lg bg-sky-100 p-1.5 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                    <BookOpen className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {pickerDoc.title}
                    </h2>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-slate-400">
                      <span>Pick questions to include in this test</span>
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                        {includedCount}/{docQuestions.length} included
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close question picker"
                  onClick={() => setPickerDocId(null)}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Search, Type Filter & Target Section Toolbar */}
              <div className="space-y-2.5 border-b border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                    <input
                      type="text"
                      autoFocus
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Search question text or section reference..."
                      className="w-full rounded-xl border border-[#DDD5C3] bg-white py-2 pl-9 pr-8 text-xs text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    {pickerSearch && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setPickerSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {data.sections.length > 0 && (
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-stone-500 dark:text-slate-400">
                      <span>Attach to</span>
                      <select
                        value={pickerTargetSectionKey}
                        onChange={(e) =>
                          setPickerTargetSectionKey(e.target.value)
                        }
                        className="max-w-[200px] rounded-xl border border-[#DDD5C3] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <option value="">No section</option>
                        {data.sections.map((sec) => (
                          <option key={sec.client_key} value={sec.client_key}>
                            {sec.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {typeFilterOptions.map((opt) => {
                    const active = pickerTypeFilter === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setPickerTypeFilter(opt.key)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-violet-700 bg-violet-700 text-white'
                            : 'border-[#DDD5C3] bg-[#FAF7EF] text-slate-600 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Questions List */}
              <div className="flex-1 overflow-y-auto px-4 py-2">
                {filteredPickerQuestions.length === 0 ? (
                  <div className="py-12 text-center text-xs italic text-stone-400 dark:text-slate-500">
                    No questions match your search or filter.
                  </div>
                ) : (
                  <ul className="divide-y divide-stone-100 dark:divide-slate-800/80">
                    {filteredPickerQuestions.map((dq) => {
                      const inTest = isQuestionInTest(dq.id);
                      const blanksCount =
                        dq.question_type === 'FILL_IN_BLANKS'
                          ? (dq.answer_config?.blanks || []).length
                          : 0;
                      const optionsCount = (dq.options || []).length;

                      return (
                        <li
                          key={dq.id}
                          className={`flex items-start justify-between gap-3 rounded-xl px-3 py-3 transition-colors ${
                            inTest ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="rounded bg-[#EFE9DA] px-1.5 py-0.5 font-semibold text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                                {TYPE_BADGE_LABEL[dq.question_type] ||
                                  dq.question_type}
                              </span>
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 font-bold tabular-nums text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                                {dq.marks} pts
                              </span>
                              {dq.requires_manual_grading && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800">
                                  Manual
                                </span>
                              )}
                              {dq.document_section_reference && (
                                <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                                  {dq.document_section_reference}
                                </span>
                              )}
                            </div>

                            <p className="text-[13px] font-medium leading-6 text-slate-800 dark:text-slate-100">
                              {dq.question}
                            </p>

                            {optionsCount > 0 && (
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                                {dq.options.slice(0, 4).map((opt, idx) => (
                                  <span
                                    key={opt.id || idx}
                                    className={
                                      opt.is_correct
                                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                        : ''
                                    }
                                  >
                                    {opt.answer}
                                    {opt.is_correct ? ' ✓' : ''}
                                  </span>
                                ))}
                              </div>
                            )}
                            {blanksCount > 0 && (
                              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                                {blanksCount} blank(s)
                                {dq.answer_config?.require_working
                                  ? ' · Includes Formula / Working area'
                                  : ''}
                              </div>
                            )}
                          </div>

                          <div className="shrink-0 pt-0.5">
                            {inTest ? (
                              <button
                                type="button"
                                onClick={() => handleDetachQuestion(dq.id)}
                                title="Remove from test"
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <Check className="h-3 w-3" />
                                Included
                                <X className="h-3 w-3 opacity-70" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAttachExternalQuestion(
                                    dq,
                                    'document',
                                    pickerDoc.title,
                                    pickerTargetSectionKey
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-1 text-[11px] font-medium text-white transition-colors hover:bg-violet-800"
                              >
                                <Plus className="h-3 w-3" />
                                Add
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE3D2] bg-[#FAF7EF] px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  {unincludedVisible.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAttachMultipleFromDoc(
                          pickerDoc,
                          unincludedVisible,
                          pickerTargetSectionKey
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-violet-700 transition-colors hover:border-violet-400 hover:bg-violet-50 dark:border-slate-700 dark:bg-slate-800 dark:text-violet-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Include All Visible ({unincludedVisible.length})
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPickerDocId(null)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-800"
                >
                  <Check className="h-3.5 w-3.5" />
                  Done ({includedCount} Included)
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Global Questions Pool Modal */}
      {globalModalOpen && (
        <div
          className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setGlobalModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import from global questions pool"
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-[#EAE3D2] px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Global Questions Pool
                </h2>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  {scopeCounts.global} added
                </span>
              </div>
              <button
                type="button"
                aria-label="Close global bank"
                onClick={() => setGlobalModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  autoFocus
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search global questions..."
                  className="w-full rounded-xl border border-[#DDD5C3] bg-white py-2 pl-9 pr-9 text-sm text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                {globalSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setGlobalSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-2">
              {filteredGlobalQuestions.length === 0 ? (
                <div className="py-10 text-center text-xs italic text-stone-400 dark:text-slate-500">
                  No global questions found.
                </div>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-slate-800/80">
                  {filteredGlobalQuestions.map((gq) => {
                    const inTest = isQuestionInTest(gq.id);
                    return (
                      <li
                        key={gq.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                              {TYPE_BADGE_LABEL[gq.question_type] ||
                                gq.question_type}
                            </span>
                            <span className="text-stone-400 tabular-nums">
                              {gq.marks} pts
                            </span>
                          </div>
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                            {gq.question}
                          </p>
                        </div>

                        {inTest ? (
                          <button
                            type="button"
                            onClick={() => handleDetachQuestion(gq.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            <Check className="h-3 w-3" />
                            Added
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleAttachExternalQuestion(
                                gq,
                                'global',
                                null,
                                effectiveTargetSectionKey
                              )
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-800"
                          >
                            <Plus className="h-3 w-3" />
                            Add
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setGlobalModalOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-800"
              >
                <Check className="h-3.5 w-3.5" />
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Burmese Step-by-Step Question Builder Manual */}
      <TestBuilderManualModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
      />

      {/* Interactive Employee View Preview */}
      <TestPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        training={training}
        data={data}
      />
    </div>
  );
}
