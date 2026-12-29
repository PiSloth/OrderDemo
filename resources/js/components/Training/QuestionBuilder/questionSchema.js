export const OBJECTIVE_TYPES = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE'];

export const QUESTION_TYPES = [
  'MULTIPLE_CHOICE',
  'MULTI_SELECT',
  'TRUE_FALSE',
  'SHORT_ANSWER',
  'FILL_IN_BLANKS',
  'LONG_ANSWER',
];

export const TYPE_BADGE_LABEL = {
  MULTIPLE_CHOICE: 'Single Choice',
  MULTI_SELECT: 'Multi-Select',
  TRUE_FALSE: 'True / False',
  SHORT_ANSWER: 'Short Answer',
  FILL_IN_BLANKS: 'Fill in Blanks',
  LONG_ANSWER: 'Long Answer',
};

export function roundMarks(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function defaultAnswerConfigForType(type) {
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

export function defaultOptionsForType(type) {
  if (type === 'TRUE_FALSE') {
    return [
      { id: null, answer: 'True', is_correct: true },
      { id: null, answer: 'False', is_correct: false },
    ];
  }
  if (type === 'MULTI_SELECT') {
    return [
      { id: null, answer: 'Option A', is_correct: true },
      { id: null, answer: 'Option B', is_correct: true },
      { id: null, answer: 'Option C', is_correct: false },
      { id: null, answer: 'Option D', is_correct: false },
    ];
  }
  if (type === 'MULTIPLE_CHOICE') {
    return [
      { id: null, answer: 'Option A', is_correct: true },
      { id: null, answer: 'Option B', is_correct: false },
      { id: null, answer: 'Option C', is_correct: false },
      { id: null, answer: 'Option D', is_correct: false },
    ];
  }
  return [];
}

export function isQuestionManual(q) {
  if (!q) return false;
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

export function createEmptyQuestion(type = 'MULTIPLE_CHOICE', overrides = {}) {
  const uid = `q-new-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    _uid: uid,
    id: null,
    scope: 'catalog',
    company_document_id: null,
    document_section_reference: '',
    document_title: null,
    section_key: '',
    test_section_id: null,
    question: '',
    question_type: type,
    marks: type === 'LONG_ANSWER' ? 10 : type === 'FILL_IN_BLANKS' ? 5 : 1,
    answer_config: defaultAnswerConfigForType(type),
    reference_answer: '',
    requires_manual_grading: !OBJECTIVE_TYPES.includes(type),
    options: defaultOptionsForType(type),
    ...overrides,
  };
}

export function normalizeQuestion(raw, idx = 0, sectionIdToKey = {}) {
  const qType = raw?.question_type || 'MULTIPLE_CHOICE';
  const sectionKey =
    raw?.section_key ||
    (raw?.pivot?.test_section_id &&
    sectionIdToKey[String(raw.pivot.test_section_id)]
      ? sectionIdToKey[String(raw.pivot.test_section_id)]
      : '');

  return {
    _uid: raw?.id ? `q-${raw.id}` : `q-init-${idx}-${Date.now()}`,
    id: raw?.id || null,
    scope: raw?.scope || (raw?.company_document_id ? 'document' : 'catalog'),
    company_document_id: raw?.company_document_id || null,
    document_section_reference: raw?.document_section_reference || '',
    document_title: raw?.company_document?.title || raw?.document_title || null,
    section_key: sectionKey,
    test_section_id: raw?.pivot?.test_section_id || raw?.test_section_id || null,
    question: raw?.question || '',
    question_type: qType,
    marks: raw?.marks ?? 1.0,
    answer_config: raw?.answer_config || defaultAnswerConfigForType(qType),
    reference_answer: raw?.reference_answer || '',
    requires_manual_grading: Boolean(raw?.requires_manual_grading),
    options: (raw?.options || []).map((opt) => ({
      id: opt.id || null,
      answer: opt.answer || '',
      is_correct: Boolean(opt.is_correct),
    })),
  };
}

export function applyQuestionTypeChange(q, newType) {
  const next = { ...q, question_type: newType };

  if (newType === 'TRUE_FALSE') {
    next.options = defaultOptionsForType('TRUE_FALSE');
    next.answer_config = null;
    next.requires_manual_grading = false;
    return next;
  }

  if (OBJECTIVE_TYPES.includes(newType)) {
    let nextOptions =
      Array.isArray(q.options) && q.options.length >= 2
        ? q.options.map((opt) => ({ ...opt }))
        : defaultOptionsForType(newType);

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

    next.options = nextOptions;
    next.answer_config = null;
    next.requires_manual_grading = false;
    return next;
  }

  // Non-objective types
  next.options = [];
  next.answer_config = defaultAnswerConfigForType(newType);
  next.requires_manual_grading = isQuestionManual(next);
  return next;
}

export function validateQuestionsClient(questions = []) {
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const num = i + 1;

    if (!String(q.question || '').trim()) {
      return `Question #${num} cannot have an empty prompt.`;
    }

    if (Number(q.marks) <= 0 || Number.isNaN(Number(q.marks))) {
      return `Question #${num} must have marks greater than 0.`;
    }

    if (OBJECTIVE_TYPES.includes(q.question_type)) {
      const opts = q.options || [];
      if (opts.length < 2) {
        return `Question #${num} must have at least 2 options.`;
      }
      if (!opts.some((opt) => Boolean(opt.is_correct))) {
        return `Question #${num} must have at least one marked correct answer.`;
      }
      if (opts.some((opt) => !String(opt.answer || '').trim())) {
        return `Question #${num} has an empty option answer.`;
      }
    } else if (q.question_type === 'FILL_IN_BLANKS') {
      const blanks = q.answer_config?.blanks || [];
      if (blanks.length < 1) {
        return `Question #${num} (Fill in Blanks) must define at least 1 blank field.`;
      }
      if (blanks.some((b) => !String(b?.key || '').trim())) {
        return `Question #${num} has a blank field missing a key.`;
      }
    }
  }

  return null;
}

export function serializeQuestionPayload(q, { includeScope = false } = {}) {
  const isObj = OBJECTIVE_TYPES.includes(q.question_type);
  const payload = {
    id: q.id || null,
    question: String(q.question || '').trim(),
    question_type: q.question_type,
    marks: Number(q.marks) || 1,
    document_section_reference: q.document_section_reference || null,
    answer_config: isObj ? null : q.answer_config || defaultAnswerConfigForType(q.question_type),
    reference_answer: isObj ? null : q.reference_answer || null,
    requires_manual_grading: isQuestionManual(q),
    options: isObj
      ? (q.options || []).map((opt) => ({
          id: opt.id || null,
          answer: String(opt.answer || '').trim(),
          is_correct: Boolean(opt.is_correct),
        }))
      : [],
  };

  if (includeScope) {
    payload.scope = q.scope || 'catalog';
    payload.company_document_id = q.company_document_id || null;
    payload.section_key = q.section_key || null;
    payload.test_section_id = q.test_section_id || null;
  }

  return payload;
}
