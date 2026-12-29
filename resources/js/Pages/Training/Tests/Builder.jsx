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

const OBJECTIVE_TYPES = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE'];

const TYPE_BADGE_LABEL = {
  MULTIPLE_CHOICE: 'Single Choice',
  MULTI_SELECT: 'Multi-Select',
  TRUE_FALSE: 'True / False',
  SHORT_ANSWER: 'Short Answer',
  FILL_IN_BLANKS: 'Fill in Blanks',
  LONG_ANSWER: 'Long Answer',
};

function defaultAnswerConfigForType(type) {
  if (type === 'SHORT_ANSWER') {
    return {
      input_type: 'text',
      unit: '',
      auto_grade: false,
      case_sensitive: false,
      accepted_answers: [],
      is_required: true,
      min_length: 0,
      allow_photo_upload: false,
      require_photo_upload: false,
      max_photos: 2,
    };
  }
  if (type === 'FILL_IN_BLANKS') {
    return {
      blanks: [
        {
          key: 'blank_1',
          label: '(၁)',
          input_type: 'text',
          unit: '',
          expected_answer: '',
          is_required: true,
          min_length: 0,
        },
      ],
      require_working: false,
      working_required: false,
      working_min_length: 0,
      auto_grade: false,
      case_sensitive: false,
      allow_photo_upload: false,
      require_photo_upload: false,
      max_photos: 2,
    };
  }
  if (type === 'LONG_ANSWER') {
    return {
      placeholder: '',
      is_required: true,
      min_length: 0,
      allow_photo_upload: false,
      require_photo_upload: false,
      max_photos: 2,
    };
  }
  return null;
}

function isQuestionManual(q) {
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

function roundMarks(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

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
      questions: (test.questions || []).map((q, idx) => ({
        _uid: q.id ? `q-${q.id}` : `q-init-${idx}-${Date.now()}`,
        id: q.id || null,
        scope: q.scope || (q.company_document_id ? 'document' : 'catalog'),
        company_document_id: q.company_document_id || null,
        document_section_reference: q.document_section_reference || '',
        document_title: q.company_document?.title || null,
        section_key:
          q.pivot?.test_section_id &&
          sectionIdToKey[String(q.pivot.test_section_id)]
            ? sectionIdToKey[String(q.pivot.test_section_id)]
            : '',
        test_section_id: q.pivot?.test_section_id || null,
        question: q.question,
        question_type: q.question_type,
        marks: q.marks ?? 1.0,
        answer_config:
          q.answer_config || defaultAnswerConfigForType(q.question_type),
        reference_answer: q.reference_answer || '',
        requires_manual_grading: Boolean(q.requires_manual_grading),
        options: (q.options || []).map((opt) => ({
          id: opt.id || null,
          answer: opt.answer,
          is_correct: Boolean(opt.is_correct),
        })),
      })),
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
    const isObjective = OBJECTIVE_TYPES.includes(type);
    const defaultOptions = !isObjective
      ? []
      : type === 'TRUE_FALSE'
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

    const targetKey =
      targetSectionKeyOverride !== null
        ? targetSectionKeyOverride
        : effectiveTargetSectionKey;

    const uid = `q-new-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const newQ = {
      _uid: uid,
      id: null,
      scope: 'catalog',
      company_document_id: null,
      document_section_reference: '',
      document_title: null,
      section_key: targetKey || '',
      test_section_id: null,
      question: '',
      question_type: type,
      marks: type === 'LONG_ANSWER' ? 10 : type === 'FILL_IN_BLANKS' ? 5 : 1.0,
      answer_config: defaultAnswerConfigForType(type),
      reference_answer: '',
      requires_manual_grading: !isObjective,
      options: defaultOptions,
    };

    if (targetKey) {
      setActiveSectionKey(targetKey);
    }

    setData(
      'questions',
      orderQuestionsBySections(data.sections, [...data.questions, newQ])
    );

    setTimeout(() => {
      const cardEl = document.getElementById(`question-card-${uid}`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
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

  const handleQuestionTextChange = (qIndex, value) => {
    const updated = [...data.questions];
    updated[qIndex] = { ...updated[qIndex], question: value };
    setData('questions', updated);
  };

  const handleQuestionMarksChange = (qIndex, value) => {
    const updated = [...data.questions];
    updated[qIndex] = { ...updated[qIndex], marks: Number(value) };
    setData('questions', updated);
  };

  const handleQuestionTypeChange = (qIndex, newType) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex], question_type: newType };
    const isObjective = OBJECTIVE_TYPES.includes(newType);

    if (!isObjective) {
      current.options = [];
      current.answer_config = defaultAnswerConfigForType(newType);
      current.requires_manual_grading = isQuestionManual(current);
    } else if (newType === 'TRUE_FALSE') {
      current.answer_config = null;
      current.reference_answer = '';
      current.requires_manual_grading = false;
      current.options = [
        { id: null, answer: 'True', is_correct: true },
        { id: null, answer: 'False', is_correct: false },
      ];
    } else {
      current.answer_config = null;
      current.reference_answer = '';
      current.requires_manual_grading = false;
      let nextOptions = [...(current.options || [])];
      if (nextOptions.length < 2) {
        nextOptions = [
          { id: null, answer: 'Option A', is_correct: true },
          { id: null, answer: 'Option B', is_correct: false },
        ];
      }
      if (newType === 'MULTIPLE_CHOICE') {
        let foundFirst = false;
        nextOptions = nextOptions.map((opt) => {
          if (opt.is_correct && !foundFirst) {
            foundFirst = true;
            return opt;
          }
          return { ...opt, is_correct: false };
        });
        if (!foundFirst && nextOptions.length > 0) {
          nextOptions[0].is_correct = true;
        }
      }
      current.options = nextOptions;
    }

    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleQuestionSectionKeyChange = (qIndex, sectionKey) => {
    const updated = [...data.questions];
    updated[qIndex] = { ...updated[qIndex], section_key: sectionKey };
    setData('questions', updated);
  };

  const handleAnswerConfigChange = (qIndex, patch) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex] };
    const prevConfig =
      current.answer_config || defaultAnswerConfigForType(current.question_type) || {};
    const nextConfig = {
      ...prevConfig,
      ...patch,
    };
    if (nextConfig.allow_photo_upload) {
      nextConfig.auto_grade = false;
    } else {
      nextConfig.require_photo_upload = false;
    }
    if (current.question_type === 'FILL_IN_BLANKS') {
      if (Object.prototype.hasOwnProperty.call(patch, 'require_working')) {
        if (patch.require_working) {
          nextConfig.auto_grade = false;
          if (!Object.prototype.hasOwnProperty.call(patch, 'working_required')) {
            nextConfig.working_required =
              prevConfig.working_required !== undefined
                ? Boolean(prevConfig.working_required)
                : true;
          }
        } else {
          nextConfig.working_required = false;
          nextConfig.working_min_length = 0;
        }
      } else if (nextConfig.require_working) {
        nextConfig.auto_grade = false;
      }
    }
    current.answer_config = nextConfig;
    current.requires_manual_grading = isQuestionManual(current);
    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleReferenceAnswerChange = (qIndex, value) => {
    const updated = [...data.questions];
    updated[qIndex] = { ...updated[qIndex], reference_answer: value };
    setData('questions', updated);
  };

  const handleAddBlank = (qIndex) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex] };
    const cfg = current.answer_config || defaultAnswerConfigForType('FILL_IN_BLANKS');
    const blanks = [...(cfg.blanks || [])];
    const nextNum = blanks.length + 1;
    blanks.push({
      key: `blank_${Date.now().toString(36)}_${nextNum}`,
      label: `(${nextNum})`,
      input_type: 'text',
      unit: '',
      expected_answer: '',
      is_required: true,
      min_length: 0,
    });
    current.answer_config = { ...cfg, blanks };
    current.requires_manual_grading = isQuestionManual(current);
    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleUpdateBlank = (qIndex, bIdx, field, value) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex] };
    const cfg = current.answer_config || defaultAnswerConfigForType('FILL_IN_BLANKS');
    const blanks = [...(cfg.blanks || [])];
    blanks[bIdx] = { ...blanks[bIdx], [field]: value };
    current.answer_config = { ...cfg, blanks };
    current.requires_manual_grading = isQuestionManual(current);
    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleRemoveBlank = (qIndex, bIdx) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex] };
    const cfg = current.answer_config || defaultAnswerConfigForType('FILL_IN_BLANKS');
    const blanks = (cfg.blanks || []).filter((_, idx) => idx !== bIdx);
    if (blanks.length === 0) return;
    current.answer_config = { ...cfg, blanks };
    current.requires_manual_grading = isQuestionManual(current);
    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleQuestionScopeChange = (qIndex, newScope) => {
    const updated = [...data.questions];
    const current = { ...updated[qIndex], scope: newScope };

    if (newScope === 'document') {
      if (!current.company_document_id && linkedDocs.length > 0) {
        current.company_document_id = linkedDocs[0].id;
        current.document_title = linkedDocs[0].title;
      }
    } else {
      current.company_document_id = null;
      current.document_title = null;
      current.document_section_reference = '';
    }

    updated[qIndex] = current;
    setData('questions', updated);
  };

  const handleQuestionDocumentChange = (qIndex, docId) => {
    const updated = [...data.questions];
    const docIdNum = Number(docId);
    const matchedDoc = linkedDocs.find((d) => d.id === docIdNum);
    updated[qIndex] = {
      ...updated[qIndex],
      company_document_id: docIdNum,
      document_title: matchedDoc ? matchedDoc.title : null,
    };
    setData('questions', updated);
  };

  const handleQuestionSectionRefChange = (qIndex, value) => {
    const updated = [...data.questions];
    updated[qIndex] = {
      ...updated[qIndex],
      document_section_reference: value,
    };
    setData('questions', updated);
  };

  const handleOptionAnswerChange = (qIndex, oIndex, value) => {
    const updated = [...data.questions];
    const nextOptions = [...updated[qIndex].options];
    nextOptions[oIndex] = { ...nextOptions[oIndex], answer: value };
    updated[qIndex] = { ...updated[qIndex], options: nextOptions };
    setData('questions', updated);
  };

  const handleToggleCorrectOption = (qIndex, oIndex) => {
    const updated = [...data.questions];
    const q = updated[qIndex];
    const nextOptions =
      q.question_type === 'MULTI_SELECT'
        ? q.options.map((opt, idx) =>
            idx === oIndex ? { ...opt, is_correct: !opt.is_correct } : opt
          )
        : q.options.map((opt, idx) => ({
            ...opt,
            is_correct: idx === oIndex,
          }));
    updated[qIndex] = { ...q, options: nextOptions };
    setData('questions', updated);
  };

  const handleAddOption = (qIndex) => {
    const updated = [...data.questions];
    const q = updated[qIndex];
    const letter = String.fromCharCode(65 + q.options.length);
    updated[qIndex] = {
      ...q,
      options: [
        ...q.options,
        { id: null, answer: `Option ${letter}`, is_correct: false },
      ],
    };
    setData('questions', updated);
  };

  const handleRemoveOption = (qIndex, oIndex) => {
    const updated = [...data.questions];
    const q = updated[qIndex];
    if (q.options.length <= 2) return;
    const nextOptions = q.options.filter((_, idx) => idx !== oIndex);
    if (!nextOptions.some((o) => o.is_correct)) {
      nextOptions[0] = { ...nextOptions[0], is_correct: true };
    }
    updated[qIndex] = { ...q, options: nextOptions };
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
                      <div
                        key={q._uid || q.id || qIndex}
                        id={`question-card-${q._uid || q.id || qIndex}`}
                        className="scroll-mt-24 space-y-4 py-6 first:pt-3"
                      >
                        {/* Question Meta Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#F1ECE0] px-1.5 font-mono text-[11px] font-bold text-stone-700 dark:bg-slate-800 dark:text-slate-200">
                              {String(displayNum).padStart(2, '0')}
                            </span>

                            <select
                              aria-label={`Question ${qIndex + 1} type`}
                              value={q.question_type}
                              onChange={(e) =>
                                handleQuestionTypeChange(qIndex, e.target.value)
                              }
                              className="border-0 bg-transparent py-0 pl-0 pr-6 text-xs font-semibold text-violet-700 focus:border-0 focus:outline-none focus:ring-0 dark:text-violet-300"
                            >
                              <option
                                value="MULTIPLE_CHOICE"
                                className="dark:bg-slate-900"
                              >
                                Multiple Choice (Single)
                              </option>
                              <option
                                value="MULTI_SELECT"
                                className="dark:bg-slate-900"
                              >
                                Multi-Select (Multiple)
                              </option>
                              <option
                                value="TRUE_FALSE"
                                className="dark:bg-slate-900"
                              >
                                True / False
                              </option>
                              <option
                                value="SHORT_ANSWER"
                                className="dark:bg-slate-900"
                              >
                                Short Answer
                              </option>
                              <option
                                value="FILL_IN_BLANKS"
                                className="dark:bg-slate-900"
                              >
                                Fill in Blanks
                              </option>
                              <option
                                value="LONG_ANSWER"
                                className="dark:bg-slate-900"
                              >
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

                            <span className="text-stone-300 dark:text-slate-700">
                              ·
                            </span>

                            <label className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-slate-400">
                              <input
                                type="number"
                                min="0.1"
                                step="any"
                                required
                                aria-label={`Question ${qIndex + 1} marks`}
                                value={q.marks}
                                onChange={(e) =>
                                  handleQuestionMarksChange(
                                    qIndex,
                                    e.target.value
                                  )
                                }
                                className="w-12 border-0 bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-0 focus:outline-none focus:ring-0 dark:text-white"
                              />
                              <span>pts</span>
                            </label>
                          </div>

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={!canMoveUp}
                              onClick={() => handleMoveQuestion(qIndex, 'up')}
                              title="Move question up"
                              aria-label="Move question up"
                              className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown}
                              onClick={() => handleMoveQuestion(qIndex, 'down')}
                              title="Move question down"
                              aria-label="Move question down"
                              className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveQuestion(qIndex)}
                              title="Remove question"
                              aria-label={`Remove question ${qIndex + 1}`}
                              className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Scope & Document Ownership (section is inherited from parent group) */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                          <select
                            aria-label={`Question ${qIndex + 1} scope`}
                            value={q.scope || 'catalog'}
                            onChange={(e) =>
                              handleQuestionScopeChange(qIndex, e.target.value)
                            }
                            className="border-0 bg-transparent py-0 pl-0 pr-6 text-xs font-medium text-slate-700 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200"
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
                              <span className="text-stone-300 dark:text-slate-600">
                                →
                              </span>
                              <select
                                aria-label={`Question ${qIndex + 1} reference document`}
                                value={q.company_document_id || ''}
                                onChange={(e) =>
                                  handleQuestionDocumentChange(
                                    qIndex,
                                    e.target.value
                                  )
                                }
                                className={`min-w-[180px] flex-1 border-0 bg-transparent py-0 pl-0 pr-6 text-xs focus:border-0 focus:outline-none focus:ring-0 ${
                                  !q.company_document_id
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'font-medium text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                <option
                                  value=""
                                  disabled
                                  className="dark:bg-slate-900"
                                >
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
                                aria-label={`Question ${qIndex + 1} section reference`}
                                value={q.document_section_reference || ''}
                                onChange={(e) =>
                                  handleQuestionSectionRefChange(
                                    qIndex,
                                    e.target.value
                                  )
                                }
                                placeholder="Section ref (e.g. Clause 4.2)"
                                className="min-w-[160px] flex-1 border-0 bg-transparent p-0 text-xs text-slate-600 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-300 dark:placeholder:text-slate-600"
                              />
                            </>
                          )}
                        </div>

                        {q.scope === 'document' && q.document_title && (
                          <p className="text-[11px] text-sky-700/80 dark:text-sky-400/80">
                            Synced with <strong>{q.document_title}</strong>{' '}
                            question bank across all referencing courses.
                          </p>
                        )}

                        {/* Question Text (borderless) */}
                        <PaperParagraphInput
                          required
                          minRows={1}
                          value={q.question}
                          onChange={(e) =>
                            handleQuestionTextChange(qIndex, e.target.value)
                          }
                          placeholder={`Write question #${qIndex + 1} here...`}
                          className="font-medium text-slate-900 dark:text-white"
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
                              <div
                                key={oIndex}
                                className="flex items-center gap-2.5 py-2"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleCorrectOption(qIndex, oIndex)
                                  }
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
                                  }`}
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
                                  disabled={q.question_type === 'TRUE_FALSE'}
                                  value={opt.answer}
                                  onChange={(e) =>
                                    handleOptionAnswerChange(
                                      qIndex,
                                      oIndex,
                                      e.target.value
                                    )
                                  }
                                  placeholder={`Option ${String.fromCharCode(
                                    65 + oIndex
                                  )}`}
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

                                {(q.question_type === 'MULTIPLE_CHOICE' ||
                                  q.question_type === 'MULTI_SELECT') &&
                                  q.options.length > 2 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRemoveOption(qIndex, oIndex)
                                      }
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

                          {(q.question_type === 'MULTIPLE_CHOICE' ||
                            q.question_type === 'MULTI_SELECT') &&
                            q.options.length < 6 && (
                              <button
                                type="button"
                                onClick={() => handleAddOption(qIndex)}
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
                                value={q.answer_config?.input_type || 'text'}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    input_type: e.target.value,
                                  })
                                }
                                className="border-0 bg-transparent py-0 pl-0 pr-5 font-medium text-slate-800 focus:ring-0 dark:text-slate-200"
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
                                value={q.answer_config?.unit || ''}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    unit: e.target.value,
                                  })
                                }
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
                                disabled={Boolean(q.answer_config?.allow_photo_upload)}
                                checked={
                                  !q.answer_config?.allow_photo_upload &&
                                  Boolean(q.answer_config?.auto_grade)
                                }
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    auto_grade: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500 disabled:opacity-40"
                              />
                              <span>Auto-grade exact match</span>
                            </label>
                          </div>

                          {/* Required & Min Character Validation Strip */}
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(q.answer_config?.is_required)}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    is_required: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                              />
                              <span className="font-medium">Required</span>
                            </label>

                            <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                              <span>Min chars</span>
                              <input
                                type="number"
                                min={0}
                                max={5000}
                                value={q.answer_config?.min_length ?? 0}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    min_length: Math.max(
                                      0,
                                      Math.min(5000, Number(e.target.value) || 0)
                                    ),
                                  })
                                }
                                className="w-16 border-0 border-b border-[#E6DFCE] bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                              />
                              <span className="text-[11px] text-stone-400">
                                (0 = no min · rejects &quot;-&quot;)
                              </span>
                            </label>
                          </div>

                          {/* Photo Evidence Toggle Strip */}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(q.answer_config?.allow_photo_upload)}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    allow_photo_upload: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                              />
                              <span>Allow photo evidence upload (Manual Grading)</span>
                            </label>
                            {q.answer_config?.allow_photo_upload && (
                              <>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(q.answer_config?.require_photo_upload)}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        require_photo_upload: e.target.checked,
                                      })
                                    }
                                    className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                                  />
                                  <span>Photo required</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                                  <span>Max</span>
                                  <select
                                    value={q.answer_config?.max_photos || 2}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        max_photos: Number(e.target.value),
                                      })
                                    }
                                    className="border-0 bg-transparent py-0 pl-0 pr-5 font-semibold text-slate-800 focus:ring-0 dark:text-slate-200"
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

                          {q.answer_config?.auto_grade && !q.answer_config?.allow_photo_upload && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
                                Accepted Answer(s) · comma-separated
                              </div>
                              <input
                                type="text"
                                value={(q.answer_config?.accepted_answers || []).join(', ')}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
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
                              value={q.reference_answer || ''}
                              onChange={(e) =>
                                handleReferenceAnswerChange(
                                  qIndex,
                                  e.target.value
                                )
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
                            {(q.answer_config?.blanks || []).map(
                              (blank, bIdx) => (
                                <div
                                  key={blank.key || bIdx}
                                  className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-xs"
                                >
                                  <span className="font-mono text-[10px] font-semibold text-stone-400">
                                    #{bIdx + 1}
                                  </span>
                                  <input
                                    type="text"
                                    value={blank.label || ''}
                                    onChange={(e) =>
                                      handleUpdateBlank(
                                        qIndex,
                                        bIdx,
                                        'label',
                                        e.target.value
                                      )
                                    }
                                    placeholder="Label (e.g. ယနေ့ ၁၆ ပဲရည် ဈေး)"
                                    className="min-w-[160px] flex-1 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-[13px] text-slate-800 placeholder:text-stone-300 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                                  />
                                  <select
                                    value={blank.input_type || 'text'}
                                    onChange={(e) =>
                                      handleUpdateBlank(
                                        qIndex,
                                        bIdx,
                                        'input_type',
                                        e.target.value
                                      )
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
                                    value={blank.unit || ''}
                                    onChange={(e) =>
                                      handleUpdateBlank(
                                        qIndex,
                                        bIdx,
                                        'unit',
                                        e.target.value
                                      )
                                    }
                                    placeholder="Unit"
                                    className="w-16 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-xs text-slate-700 placeholder:text-stone-300 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-300"
                                  />
                                  <input
                                    type="text"
                                    value={blank.expected_answer || ''}
                                    onChange={(e) =>
                                      handleUpdateBlank(
                                        qIndex,
                                        bIdx,
                                        'expected_answer',
                                        e.target.value
                                      )
                                    }
                                    placeholder="Expected answer"
                                    className="w-32 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-xs font-medium text-emerald-700 placeholder:font-normal placeholder:text-stone-300 focus:border-emerald-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-emerald-300"
                                  />
                                  <label
                                    title="Require this blank to be filled (rejects placeholders like '-')"
                                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={Boolean(blank.is_required)}
                                      onChange={(e) =>
                                        handleUpdateBlank(
                                          qIndex,
                                          bIdx,
                                          'is_required',
                                          e.target.checked
                                        )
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
                                      value={blank.min_length ?? 0}
                                      onChange={(e) =>
                                        handleUpdateBlank(
                                          qIndex,
                                          bIdx,
                                          'min_length',
                                          Math.max(
                                            0,
                                            Math.min(2000, Number(e.target.value) || 0)
                                          )
                                        )
                                      }
                                      className="w-11 border-0 border-b border-[#EAE3D2] bg-transparent pb-0.5 text-center text-[11px] font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                                    />
                                  </label>
                                  {(q.answer_config?.blanks || []).length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRemoveBlank(qIndex, bIdx)
                                      }
                                      className="rounded p-0.5 text-stone-300 hover:text-rose-600 dark:text-slate-600"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              )
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddBlank(qIndex)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 transition-colors hover:text-violet-700 dark:text-slate-400 dark:hover:text-violet-300"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add blank
                          </button>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(
                                  q.answer_config?.require_working
                                )}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    require_working: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500"
                              />
                              <span>
                                Include Step-by-Step Formula / Working area
                                (Manual Grading)
                              </span>
                            </label>

                            <label
                              className={`inline-flex items-center gap-1.5 ${
                                q.answer_config?.require_working || q.answer_config?.allow_photo_upload
                                  ? 'cursor-not-allowed text-stone-400'
                                  : 'cursor-pointer text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={Boolean(
                                  q.answer_config?.require_working || q.answer_config?.allow_photo_upload
                                )}
                                checked={
                                  !q.answer_config?.require_working &&
                                  !q.answer_config?.allow_photo_upload &&
                                  Boolean(q.answer_config?.auto_grade)
                                }
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    auto_grade: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-violet-700 focus:ring-violet-500 disabled:opacity-40"
                              />
                              <span>Auto-grade exact blanks</span>
                            </label>
                          </div>

                          {q.answer_config?.require_working && (
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={Boolean(q.answer_config?.working_required)}
                                  onChange={(e) =>
                                    handleAnswerConfigChange(qIndex, {
                                      working_required: e.target.checked,
                                    })
                                  }
                                  className="rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                                />
                                <span className="font-medium">Working required</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                                <span>Min chars</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={5000}
                                  value={q.answer_config?.working_min_length ?? 0}
                                  onChange={(e) =>
                                    handleAnswerConfigChange(qIndex, {
                                      working_min_length: Math.max(
                                        0,
                                        Math.min(5000, Number(e.target.value) || 0)
                                      ),
                                    })
                                  }
                                  className="w-16 border-0 border-b border-[#E6DFCE] bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                                />
                                <span className="text-[11px] text-stone-400">
                                  (0 = no min · rejects &quot;-&quot;)
                                </span>
                              </label>
                            </div>
                          )}

                          {/* Photo Evidence Toggle Strip */}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(q.answer_config?.allow_photo_upload)}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    allow_photo_upload: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                              />
                              <span>Allow photo evidence upload (Manual Grading)</span>
                            </label>
                            {q.answer_config?.allow_photo_upload && (
                              <>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(q.answer_config?.require_photo_upload)}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        require_photo_upload: e.target.checked,
                                      })
                                    }
                                    className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                                  />
                                  <span>Photo required</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                                  <span>Max</span>
                                  <select
                                    value={q.answer_config?.max_photos || 2}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        max_photos: Number(e.target.value),
                                      })
                                    }
                                    className="border-0 bg-transparent py-0 pl-0 pr-5 font-semibold text-slate-800 focus:ring-0 dark:text-slate-200"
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

                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
                              Model Answer / Formula Rubric (visible only to graders)
                            </div>
                            <PaperParagraphInput
                              minRows={1}
                              value={q.reference_answer || ''}
                              onChange={(e) =>
                                handleReferenceAnswerChange(
                                  qIndex,
                                  e.target.value
                                )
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

                          {/* Required & Min Character Validation Strip */}
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(q.answer_config?.is_required)}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    is_required: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                              />
                              <span className="font-medium">Required</span>
                            </label>

                            <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                              <span>Min chars</span>
                              <input
                                type="number"
                                min={0}
                                max={5000}
                                value={q.answer_config?.min_length ?? 0}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    min_length: Math.max(
                                      0,
                                      Math.min(5000, Number(e.target.value) || 0)
                                    ),
                                  })
                                }
                                className="w-16 border-0 border-b border-[#E6DFCE] bg-transparent p-0 text-center text-xs font-semibold tabular-nums text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                              />
                              <span className="text-[11px] text-stone-400">
                                (0 = no min · rejects &quot;-&quot;)
                              </span>
                            </label>
                          </div>

                          {/* Photo Evidence Toggle Strip */}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[#FAF7EF]/80 px-3 py-2 text-xs dark:bg-slate-800/40">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(q.answer_config?.allow_photo_upload)}
                                onChange={(e) =>
                                  handleAnswerConfigChange(qIndex, {
                                    allow_photo_upload: e.target.checked,
                                  })
                                }
                                className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                              />
                              <span>Allow photo evidence upload</span>
                            </label>
                            {q.answer_config?.allow_photo_upload && (
                              <>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(q.answer_config?.require_photo_upload)}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        require_photo_upload: e.target.checked,
                                      })
                                    }
                                    className="rounded border-stone-300 text-sky-600 focus:ring-sky-500"
                                  />
                                  <span>Photo required</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                                  <span>Max</span>
                                  <select
                                    value={q.answer_config?.max_photos || 2}
                                    onChange={(e) =>
                                      handleAnswerConfigChange(qIndex, {
                                        max_photos: Number(e.target.value),
                                      })
                                    }
                                    className="border-0 bg-transparent py-0 pl-0 pr-5 font-semibold text-slate-800 focus:ring-0 dark:text-slate-200"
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
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-slate-500">
                              Model Answer / Grader Rubric (visible only to graders)
                            </div>
                            <PaperParagraphInput
                              minRows={2}
                              value={q.reference_answer || ''}
                              onChange={(e) =>
                                handleReferenceAnswerChange(
                                  qIndex,
                                  e.target.value
                                )
                              }
                              placeholder="Write key points, SOP steps, or scoring rubric for assigned graders..."
                              className="text-[13px] text-slate-600 dark:text-slate-300"
                            />
                          </div>
                        </div>
                        )}
                      </div>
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
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('MULTIPLE_CHOICE', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Single
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('MULTI_SELECT', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Multi-Select
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('TRUE_FALSE', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    T/F
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('SHORT_ANSWER', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Short
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('FILL_IN_BLANKS', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Blanks
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddQuestion('LONG_ANSWER', group.key);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Long
                                  </button>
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
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('MULTIPLE_CHOICE')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    Single
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('MULTI_SELECT')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    Multi-Select
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('TRUE_FALSE')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    True / False
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('SHORT_ANSWER')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    Short Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('FILL_IN_BLANKS')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    Fill in Blanks
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('LONG_ANSWER')}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                  >
                    <Plus className="h-3 w-3" />
                    Long Answer
                  </button>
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
                <button
                  type="button"
                  onClick={() => handleAddQuestion('MULTIPLE_CHOICE')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <CircleDot className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                  Multiple Choice
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('MULTI_SELECT')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  Multi-Select
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('TRUE_FALSE')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ToggleLeft className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  True / False
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('SHORT_ANSWER')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Type className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  Short Answer
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('FILL_IN_BLANKS')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ListChecks className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  Fill in Blanks
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('LONG_ANSWER')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <AlignLeft className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                  Long Answer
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
