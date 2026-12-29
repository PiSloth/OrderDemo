import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import toast, { Toaster } from 'react-hot-toast';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  FileText,
  GraduationCap,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import AppAsideBar from '../../../components/navigation/AppAsideBar';
import { exportTrainingCurriculumPdf } from '../../../utils/trainingPdfExport';

/**
 * Borderless auto-expanding paragraph textarea styled like an A4 writing sheet.
 */
function PaperParagraphInput({
  value,
  onChange,
  placeholder,
  minRows = 3,
  required = false,
  maxLength,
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
      maxLength={maxLength}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className="block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[15px] leading-7 text-slate-700 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200 dark:placeholder:text-slate-600"
    />
  );
}

/**
 * Borderless auto-expanding A4 sheet heading input for catalog name.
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
        <div className="flex items-center gap-3">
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

const TRAINING_CODE_REGEX = /^TRN-[A-Z]{2,10}-(?!000)\d{3}$/;

const STATUS_BADGE_CLASSES = {
  active:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  draft:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  archived:
    'bg-stone-100 text-stone-600 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

export default function TrainingCatalogForm({
  training = null,
  categories = [],
  departments = [],
  officePositions = [],
  allDocuments = [],
  activeUsers = [],
  permissions = {
    can_view: true,
    can_create: true,
    can_update: true,
    can_delete: true,
  },
}) {
  const isEditing = Boolean(training?.id);
  const canEdit = Boolean(permissions?.can_create || permissions?.can_update);
  const { flash = {} } = usePage().props;
  const formRef = useRef(null);
  const codeInputRef = useRef(null);
  const caretRefs = useRef({});
  const graderCaretRefs = useRef({});
  const categoryWrapRef = useRef(null);
  const [codeTouched, setCodeTouched] = useState(false);
  const [activeSection, setActiveSection] = useState('section-info');
  const [focusedDocId, setFocusedDocId] = useState(null);
  const [focusedGraderId, setFocusedGraderId] = useState(null);
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const [docSearchQuery, setDocSearchQuery] = useState('');
  const [graderPickerOpen, setGraderPickerOpen] = useState(false);
  const [graderSearchQuery, setGraderSearchQuery] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryInput, setCategoryInput] = useState(() => {
    if (training?.category?.name) return training.category.name;
    if (training?.training_category_id) {
      return (
        categories.find(
          (c) => String(c.id) === String(training.training_category_id)
        )?.name || ''
      );
    }
    return '';
  });

  const initialDocs = training?.company_documents || training?.companyDocuments || [];
  const initialGraders = training?.graders || [];

  const {
    data,
    setData,
    post,
    put,
    processing,
    errors,
    isDirty,
    setDefaults,
  } = useForm({
    code: training?.code || '',
    title: training?.title || '',
    description: training?.description || '',
    training_category_id: training?.training_category_id
      ? String(training.training_category_id)
      : '',
    new_category_name: '',
    retrain_interval: training?.retrain_interval ?? 12,
    retrain_unit: training?.retrain_unit || 'month',
    duration_days: training?.duration_days ?? 1,
    passing_score: training?.passing_score ?? 80,
    status: training?.status || 'active',
    scopes: (training?.scopes || []).map((s) => ({
      department_id: s.department_id,
      office_position_id: s.office_position_id || '',
    })),
    document_ids: initialDocs.map((d) => d.id),
    grader_ids: initialGraders.map((u) => u.id),
  });

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'training-form-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    if (!docPickerOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setDocPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [docPickerOpen]);

  useEffect(() => {
    if (!categoryOpen) return;
    const handleOutside = (e) => {
      if (categoryWrapRef.current && !categoryWrapRef.current.contains(e.target)) {
        setCategoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [categoryOpen]);

  const handleCategoryInputChange = (rawValue) => {
    setCategoryInput(rawValue);
    const val = rawValue.trim();
    const exact = categories.find(
      (c) => c.name.toLowerCase() === val.toLowerCase()
    );
    if (exact) {
      setData((prev) => ({
        ...prev,
        training_category_id: String(exact.id),
        new_category_name: '',
      }));
    } else if (val !== '') {
      setData((prev) => ({
        ...prev,
        training_category_id: '',
        new_category_name: val,
      }));
    } else {
      setData((prev) => ({
        ...prev,
        training_category_id: '',
        new_category_name: '',
      }));
    }
    setCategoryOpen(true);
  };

  const handleSelectCategory = (category) => {
    setCategoryInput(category.name);
    setData((prev) => ({
      ...prev,
      training_category_id: String(category.id),
      new_category_name: '',
    }));
    setCategoryOpen(false);
  };

  const handleClearCategory = () => {
    setCategoryInput('');
    setData((prev) => ({
      ...prev,
      training_category_id: '',
      new_category_name: '',
    }));
    setCategoryOpen(false);
  };

  const filteredCategories = useMemo(() => {
    const q = categoryInput.trim().toLowerCase();
    if (!q) return categories;
    const selectedObj = categories.find(
      (c) => String(c.id) === String(data.training_category_id)
    );
    if (selectedObj && selectedObj.name.toLowerCase() === q) {
      return categories;
    }
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, categoryInput, data.training_category_id]);

  const hasExactCategoryMatch = useMemo(() => {
    const q = categoryInput.trim().toLowerCase();
    if (!q) return true;
    return categories.some((c) => c.name.toLowerCase() === q);
  }, [categories, categoryInput]);

  const selectedDocuments = useMemo(() => {
    return (data.document_ids || [])
      .map((id) => allDocuments.find((d) => d.id === id))
      .filter(Boolean);
  }, [data.document_ids, allDocuments]);

  const filteredDocs = useMemo(() => {
    const q = docSearchQuery.trim().toLowerCase();
    if (!q) return allDocuments;
    return allDocuments.filter((d) => {
      const titleMatch = (d.title || '').toLowerCase().includes(q);
      const deptMatch = (d.department?.name || '').toLowerCase().includes(q);
      const typeMatch = (d.type?.name || '').toLowerCase().includes(q);
      return titleMatch || deptMatch || typeMatch;
    });
  }, [allDocuments, docSearchQuery]);

  const focusDocCaret = (docId) => {
    const el = caretRefs.current[docId];
    if (el) {
      el.focus();
      setFocusedDocId(docId);
    }
  };

  const handleDocCaretKeyDown = (e, docId, idx) => {
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      const neighborId =
        selectedDocuments[idx - 1]?.id ?? selectedDocuments[idx + 1]?.id ?? null;
      const updated = (data.document_ids || []).filter((id) => id !== docId);
      setData('document_ids', updated);
      setFocusedDocId(neighborId);
      if (neighborId) {
        requestAnimationFrame(() => {
          caretRefs.current[neighborId]?.focus();
        });
      }
      return;
    }

    if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      focusDocCaret(selectedDocuments[idx - 1].id);
      return;
    }

    if (e.key === 'ArrowRight' && idx < selectedDocuments.length - 1) {
      e.preventDefault();
      focusDocCaret(selectedDocuments[idx + 1].id);
    }
  };

  useEffect(() => {
    if (!graderPickerOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setGraderPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [graderPickerOpen]);

  const selectedGraders = useMemo(() => {
    return (data.grader_ids || [])
      .map(
        (id) =>
          activeUsers.find((u) => u.id === id) ||
          initialGraders.find((u) => u.id === id)
      )
      .filter(Boolean);
  }, [data.grader_ids, activeUsers, initialGraders]);

  const filteredGraders = useMemo(() => {
    const q = graderSearchQuery.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter((u) => {
      const nameMatch = (u.name || '').toLowerCase().includes(q);
      const emailMatch = (u.email || '').toLowerCase().includes(q);
      const deptMatch = (u.department?.name || '').toLowerCase().includes(q);
      const posMatch = (
        u.office_position?.name ||
        u.officePosition?.name ||
        ''
      )
        .toLowerCase()
        .includes(q);
      return nameMatch || emailMatch || deptMatch || posMatch;
    });
  }, [activeUsers, graderSearchQuery]);

  const focusGraderCaret = (userId) => {
    const el = graderCaretRefs.current[userId];
    if (el) {
      el.focus();
      setFocusedGraderId(userId);
    }
  };

  const handleGraderCaretKeyDown = (e, userId, idx) => {
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      const neighborId =
        selectedGraders[idx - 1]?.id ?? selectedGraders[idx + 1]?.id ?? null;
      const updated = (data.grader_ids || []).filter((id) => id !== userId);
      setData('grader_ids', updated);
      setFocusedGraderId(neighborId);
      if (neighborId) {
        requestAnimationFrame(() => {
          graderCaretRefs.current[neighborId]?.focus();
        });
      }
      return;
    }

    if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      focusGraderCaret(selectedGraders[idx - 1].id);
      return;
    }

    if (e.key === 'ArrowRight' && idx < selectedGraders.length - 1) {
      e.preventDefault();
      focusGraderCaret(selectedGraders[idx + 1].id);
    }
  };

  const toggleGraderSelection = (userId) => {
    const current = [...(data.grader_ids || [])];
    if (current.includes(userId)) {
      setData(
        'grader_ids',
        current.filter((id) => id !== userId)
      );
    } else {
      setData('grader_ids', [...current, userId]);
    }
  };

  const toggleDocSelection = (docId) => {
    const current = [...(data.document_ids || [])];
    if (current.includes(docId)) {
      setData(
        'document_ids',
        current.filter((id) => id !== docId)
      );
    } else {
      setData('document_ids', [...current, docId]);
    }
  };

  const handleAddScope = () => {
    setData('scopes', [
      ...data.scopes,
      {
        department_id: departments[0]?.id || '',
        office_position_id: '',
      },
    ]);
  };

  const handleRemoveScope = (index) => {
    setData(
      'scopes',
      data.scopes.filter((_, i) => i !== index)
    );
  };

  const handleScopeChange = (index, field, value) => {
    const updated = [...data.scopes];
    updated[index] = {
      ...updated[index],
      [field]: value,
    };
    setData('scopes', updated);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canEdit) {
      return;
    }
    if (!isCodeValid) {
      setCodeTouched(true);
      codeInputRef.current?.focus();
      toast.error(
        'Training code must match format TRN-DEPT-001 (e.g. TRN-IT-001).',
        { id: 'training-code-format-error' }
      );
      return;
    }

    const options = {
      preserveScroll: true,
      onSuccess: () => {
        setDefaults();
      },
      onError: (errs) => {
        const firstMsg = Object.values(errs || {})[0];
        if (firstMsg) {
          toast.error(String(firstMsg), { id: 'training-form-error' });
        }
      },
    };

    if (isEditing) {
      put(`/training/trainings/${training.id}`, options);
    } else {
      post('/training/trainings', options);
    }
  };

  const handleDelete = () => {
    if (!isEditing) return;
    if (
      window.confirm(
        `Are you sure you want to delete training "${training.title}" (${training.code})?`
      )
    ) {
      router.delete(`/training/trainings/${training.id}`);
    }
  };

  const handleExportPdf = async () => {
    if (!training) return;
    setExportingPdf(true);
    try {
      const liveTraining = {
        ...training,
        code: data.code,
        title: data.title,
        description: data.description,
        status: data.status,
        passing_score: data.passing_score,
        retrain_interval: data.retrain_interval,
        retrain_unit: data.retrain_unit,
        duration_days: data.duration_days,
        category: { name: selectedCategoryName },
        company_documents: selectedDocuments,
        scopes: (data.scopes || []).map((s, idx) => ({
          id: idx,
          department_id: s.department_id,
          office_position_id: s.office_position_id || null,
          department: departments.find(
            (d) => String(d.id) === String(s.department_id)
          ) || null,
          office_position: s.office_position_id
            ? officePositions.find(
                (p) => String(p.id) === String(s.office_position_id)
              ) || null
            : null,
        })),
      };

      await exportTrainingCurriculumPdf({
        trainings: [liveTraining],
        singleTraining: liveTraining,
        returnBlobOnly: false,
      });
    } catch (err) {
      console.error('Failed to export curriculum PDF:', err);
      toast.error(err?.message || 'Failed to generate PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const scrollToSection = (sectionId) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const normalizedCode = (data.code || '').trim();
  const isCodeValid = TRAINING_CODE_REGEX.test(normalizedCode);
  const showCodeFormatError =
    !isCodeValid && (codeTouched || normalizedCode.length > 0);

  const selectedCategoryName = useMemo(() => {
    if (data.new_category_name?.trim()) return data.new_category_name.trim();
    if (!data.training_category_id) return 'General';
    return (
      categories.find((c) => String(c.id) === String(data.training_category_id))
        ?.name || 'General'
    );
  }, [data.training_category_id, data.new_category_name, categories]);

  const tocSteps = [
    {
      id: 'section-info',
      step: '01',
      label: 'Catalog Info',
      meta: data.code || 'Code required',
    },
    {
      id: 'section-description',
      step: '02',
      label: 'Description',
      meta: data.description?.trim() ? 'Added' : 'Optional',
    },
    {
      id: 'section-documents',
      step: '03',
      label: 'Documents',
      meta: `${selectedDocuments.length} linked`,
    },
    {
      id: 'section-graders',
      step: '04',
      label: 'Graders',
      meta: `${selectedGraders.length} assigned`,
    },
    {
      id: 'section-scopes',
      step: '05',
      label: 'Target Scopes',
      meta: `${data.scopes.length} ${data.scopes.length === 1 ? 'rule' : 'rules'}`,
    },
  ];

  const statusKey = String(data.status || 'active').toLowerCase();

  return (
    <div className="flex min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:pl-[84px]">
      <Head
        title={
          isEditing
            ? `${training.title || training.code} — Training Catalog`
            : 'New Training Catalog — Training Master'
        }
      />
      <Toaster position="top-right" />
      <AppAsideBar showMobileFloatingTrigger={false} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Toolbar */}
        <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-4 lg:px-5">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                <GraduationCap className="h-4 w-4" />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Training Master Catalog
                </span>
                <span className="text-stone-400">/</span>
                <span className="font-mono text-[11px] font-medium text-stone-600 dark:text-slate-300">
                  {isEditing ? training.code : 'New Catalog'}
                </span>
                {!canEdit ? (
                  <span className="rounded-full bg-stone-200/80 px-2 py-0.5 text-[11px] font-medium text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                    View only
                  </span>
                ) : isDirty ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Unsaved changes
                  </span>
                ) : null}
              </div>
            </div>

            <Link
              href="/training/trainings"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Link>
          </div>
        </header>

        {/* Main 3-Column Workspace */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-3 py-6 sm:px-4 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-5 xl:gap-6"
        >
          {/* Left Table of Contents */}
          <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:w-44 xl:w-48">
            <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
              Contents
            </div>
            <nav aria-label="Catalog sections" className="relative">
              <div
                aria-hidden="true"
                className="absolute bottom-5 left-[19px] top-5 w-px bg-[#DFD8C6] dark:bg-slate-800"
              />
              <ol className="space-y-1.5">
                {tocSteps.map((item) => {
                  const isActive = activeSection === item.id;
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
                    </li>
                  );
                })}
              </ol>
            </nav>
          </aside>

          {/* Center A4 Ivory Writing Sheet */}
          <article className="h-auto w-full min-w-0 max-w-[900px] flex-1 rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-10 xl:px-14 xl:py-12">
            {/* Heading = Catalog Name */}
            <header className="mb-6 border-b border-[#EAE3D2] pb-6 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                  Training Master · Catalog Sheet
                </p>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    STATUS_BADGE_CLASSES[statusKey] || STATUS_BADGE_CLASSES.archived
                  }`}
                >
                  {data.status}
                </span>
              </div>

              {canEdit ? (
                <>
                  <PaperTitleInput
                    value={data.title}
                    onChange={(val) => setData('title', val)}
                    placeholder="Untitled Training Catalog..."
                    required
                  />
                  {errors.title && (
                    <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {errors.title}
                    </p>
                  )}
                </>
              ) : (
                <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {data.title || 'Untitled Training Catalog'}
                </h1>
              )}
            </header>

            {/* Section 01: Info List directly under heading */}
            <section id="section-info" className="scroll-mt-24 pb-4">
              <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                {/* Training Code */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-code' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Training Code
                  </label>
                  <div className="min-w-0 flex-1">
                    {canEdit ? (
                      <>
                        <input
                          ref={codeInputRef}
                          id="catalog-code"
                          type="text"
                          required
                          value={data.code}
                          onChange={(e) =>
                            setData(
                              'code',
                              e.target.value.toUpperCase().replace(/\s+/g, '')
                            )
                          }
                          onBlur={() => setCodeTouched(true)}
                          placeholder="e.g. TRN-IT-001"
                          className={`w-full border-0 bg-transparent p-0 font-mono text-[15px] font-semibold placeholder:font-sans placeholder:font-normal placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:placeholder:text-slate-600 ${
                            showCodeFormatError || errors.code
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-sky-700 dark:text-sky-300'
                          }`}
                        />
                        {errors.code ? (
                          <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                            {errors.code}
                          </p>
                        ) : showCodeFormatError ? (
                          <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                            Code must match format TRN-DEPT-001 (e.g. TRN-IT-001:
                            TRN + department + unique 3-digit sequence 001–999).
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-stone-400 dark:text-slate-500">
                            Format: TRN-DEPT-001 (e.g. TRN-IT-001)
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="font-mono text-[15px] font-semibold text-sky-700 dark:text-sky-300">
                        {data.code || '—'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Category (unified borderless combobox: type new or pick existing) */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-category' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Category
                  </label>
                  {canEdit ? (
                  <div ref={categoryWrapRef} className="relative min-w-0 flex-1">
                    <div className="relative flex items-center">
                      <input
                        id="catalog-category"
                        type="text"
                        role="combobox"
                        aria-expanded={categoryOpen}
                        aria-autocomplete="list"
                        autoComplete="off"
                        value={categoryInput}
                        onFocus={() => setCategoryOpen(true)}
                        onChange={(e) => handleCategoryInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setCategoryOpen(false);
                          } else if (e.key === 'Enter' && categoryOpen) {
                            e.preventDefault();
                            setCategoryOpen(false);
                          }
                        }}
                        placeholder="Select or type a category..."
                        className="w-full border-0 bg-transparent p-0 pr-12 text-[15px] text-slate-800 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200 dark:placeholder:text-slate-600"
                      />
                      <div className="absolute right-0 flex items-center gap-1">
                        {categoryInput && (
                          <button
                            type="button"
                            onClick={handleClearCategory}
                            title="Clear category"
                            aria-label="Clear category"
                            className="rounded p-0.5 text-stone-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setCategoryOpen((prev) => !prev)}
                          title="Toggle category list"
                          aria-label="Toggle category list"
                          className="rounded p-0.5 text-stone-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              categoryOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {categoryOpen && (
                      <div
                        role="listbox"
                        className="absolute left-0 top-full z-30 mt-1.5 max-h-60 w-full max-w-sm overflow-y-auto rounded-xl border border-[#E6DFCE] bg-[#FFFDF7] p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                      >
                        {filteredCategories.map((c) => {
                          const isSelected =
                            String(data.training_category_id) === String(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => handleSelectCategory(c)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                                isSelected
                                  ? 'bg-violet-50 font-medium text-violet-900 dark:bg-violet-950/50 dark:text-violet-200'
                                  : 'text-slate-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <span className="truncate">{c.name}</span>
                              {isSelected && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                              )}
                            </button>
                          );
                        })}

                        {filteredCategories.length === 0 &&
                          !categoryInput.trim() && (
                            <div className="px-2.5 py-2 text-xs text-stone-400 dark:text-slate-500">
                              No categories yet. Type a name to create one.
                            </div>
                          )}

                        {categoryInput.trim() !== '' && !hasExactCategoryMatch && (
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = categoryInput.trim();
                              setCategoryInput(trimmed);
                              setData((prev) => ({
                                ...prev,
                                training_category_id: '',
                                new_category_name: trimmed,
                              }));
                              setCategoryOpen(false);
                            }}
                            className="mt-0.5 flex w-full items-center gap-1.5 rounded-lg border-t border-stone-100 px-2.5 py-2 text-left text-sm font-medium text-violet-700 transition-colors hover:bg-violet-50 dark:border-slate-800 dark:text-violet-300 dark:hover:bg-violet-950/40"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              Create "{categoryInput.trim()}"
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {(errors.training_category_id || errors.new_category_name) && (
                      <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errors.training_category_id || errors.new_category_name}
                      </p>
                    )}
                  </div>
                  ) : (
                    <div className="min-w-0 flex-1 text-[15px] text-slate-800 dark:text-slate-200">
                      {selectedCategoryName}
                    </div>
                  )}
                </div>

                {/* Status */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-status' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Status
                  </label>
                  <div className="min-w-0 flex-1">
                    {canEdit ? (
                      <select
                        id="catalog-status"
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
                        <option value="archived" className="dark:bg-slate-900">
                          Archived
                        </option>
                      </select>
                    ) : (
                      <span className="text-[15px] capitalize text-slate-800 dark:text-slate-200">
                        {data.status}
                      </span>
                    )}
                  </div>
                </div>

                {/* Passing Score */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-passing-score' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Passing Score
                  </label>
                  <div className="min-w-0 flex-1">
                    {canEdit ? (
                      <>
                        <div className="inline-flex items-center gap-1">
                          <input
                            id="catalog-passing-score"
                            type="number"
                            min={0}
                            max={100}
                            required
                            value={data.passing_score}
                            onChange={(e) => setData('passing_score', e.target.value)}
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
                      </>
                    ) : (
                      <span className="text-[15px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {data.passing_score}%
                      </span>
                    )}
                  </div>
                </div>

                {/* Retrain Interval */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-retrain-interval' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Retrain Interval
                  </label>
                  <div className="min-w-0 flex-1">
                    {canEdit ? (
                      <>
                        <div className="inline-flex items-center gap-2 text-[15px] text-slate-700 dark:text-slate-200">
                          <span className="text-stone-500 dark:text-slate-400">
                            Every
                          </span>
                          <input
                            id="catalog-retrain-interval"
                            type="number"
                            min={0}
                            required
                            value={data.retrain_interval}
                            onChange={(e) =>
                              setData('retrain_interval', e.target.value)
                            }
                            className="w-14 border-0 bg-transparent p-0 text-center text-[15px] font-medium tabular-nums text-slate-900 focus:border-0 focus:outline-none focus:ring-0 dark:text-white"
                          />
                          <select
                            aria-label="Retrain unit"
                            value={data.retrain_unit}
                            onChange={(e) => setData('retrain_unit', e.target.value)}
                            className="border-0 bg-transparent py-0 pl-0 pr-7 text-[15px] text-slate-800 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200"
                          >
                            <option value="day" className="dark:bg-slate-900">
                              Day(s)
                            </option>
                            <option value="month" className="dark:bg-slate-900">
                              Month(s)
                            </option>
                            <option value="year" className="dark:bg-slate-900">
                              Year(s)
                            </option>
                          </select>
                        </div>
                        {errors.retrain_interval && (
                          <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                            {errors.retrain_interval}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-[15px] text-slate-700 dark:text-slate-200">
                        Every {data.retrain_interval} {data.retrain_unit}(s)
                      </span>
                    )}
                  </div>
                </div>

                {/* Session Duration */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <label
                    htmlFor={canEdit ? 'catalog-duration' : undefined}
                    className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400"
                  >
                    Session Duration
                  </label>
                  <div className="min-w-0 flex-1">
                    {canEdit ? (
                      <>
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            id="catalog-duration"
                            type="number"
                            min={1}
                            max={30}
                            required
                            value={data.duration_days}
                            onChange={(e) =>
                              setData(
                                'duration_days',
                                parseInt(e.target.value || '1', 10)
                              )
                            }
                            className="w-14 border-0 bg-transparent p-0 text-[15px] font-medium tabular-nums text-slate-900 focus:border-0 focus:outline-none focus:ring-0 dark:text-white"
                          />
                          <span className="text-[15px] text-stone-500 dark:text-slate-400">
                            day(s)
                          </span>
                        </div>
                        {errors.duration_days && (
                          <p className="mt-0.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                            {errors.duration_days}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-[15px] text-slate-700 dark:text-slate-200">
                        {data.duration_days} day(s)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <div className="divide-y divide-stone-100 border-t border-stone-100 dark:divide-slate-800/80 dark:border-slate-800/80">
              {/* Section 02: Description */}
              <SheetSection id="section-description" title="Description">
                {canEdit ? (
                  <>
                    <PaperParagraphInput
                      minRows={3}
                      value={data.description}
                      onChange={(e) => setData('description', e.target.value)}
                      placeholder="Write a concise summary of the training course objectives, key takeaways, and expected competency..."
                    />
                    {errors.description && (
                      <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {errors.description}
                      </p>
                    )}
                  </>
                ) : data.description?.trim() ? (
                  <p className="whitespace-pre-wrap text-[15px] leading-7 text-slate-700 dark:text-slate-200">
                    {data.description}
                  </p>
                ) : (
                  <p className="text-sm italic text-stone-400 dark:text-slate-500">
                    No description provided.
                  </p>
                )}
              </SheetSection>

              {/* Section 03: Connected Documents (paragraph separated by "/") */}
              <SheetSection
                id="section-documents"
                title="Connected Documents"
                hint={
                  canEdit
                    ? 'Click end of a name & press Backspace / Delete to remove'
                    : undefined
                }
              >
                {canEdit ? (
                  <div
                    className="min-h-[2.25rem] cursor-text text-[15px] leading-8 text-slate-700 dark:text-slate-200"
                    onClick={() => {
                      const last = selectedDocuments[selectedDocuments.length - 1];
                      if (last) {
                        focusDocCaret(last.id);
                      } else {
                        setDocPickerOpen(true);
                      }
                    }}
                  >
                    {selectedDocuments.length === 0 ? (
                      <span className="italic text-stone-300 dark:text-slate-600">
                        No documents linked yet
                      </span>
                    ) : (
                      selectedDocuments.map((doc, idx) => {
                        const isFocused = focusedDocId === doc.id;
                        return (
                          <React.Fragment key={doc.id}>
                            {idx > 0 && (
                              <span
                                aria-hidden="true"
                                className="mx-2 select-none text-stone-400 dark:text-slate-500"
                              >
                                /
                              </span>
                            )}
                            <span className="inline">
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusDocCaret(doc.id);
                                }}
                                title="Click to place cursor at end. Press Backspace or Delete to remove."
                                className={`cursor-text rounded px-0.5 transition-colors ${
                                  isFocused
                                    ? 'bg-violet-100/80 text-violet-900 dark:bg-violet-950/70 dark:text-violet-200'
                                    : 'hover:text-violet-800 dark:hover:text-violet-300'
                                }`}
                              >
                                {doc.title}
                              </span>
                              <input
                                ref={(el) => {
                                  caretRefs.current[doc.id] = el;
                                }}
                                type="text"
                                value=""
                                aria-label={`Cursor at end of ${doc.title}. Press Backspace or Delete to remove.`}
                                onFocus={() => setFocusedDocId(doc.id)}
                                onBlur={() =>
                                  setFocusedDocId((curr) =>
                                    curr === doc.id ? null : curr
                                  )
                                }
                                onChange={() => {}}
                                onKeyDown={(e) =>
                                  handleDocCaretKeyDown(e, doc.id, idx)
                                }
                                className="inline-block w-1.5 min-w-[6px] border-0 bg-transparent p-0 text-[15px] leading-7 caret-violet-600 focus:border-0 focus:outline-none focus:ring-0 dark:caret-violet-400"
                              />
                            </span>
                          </React.Fragment>
                        );
                      })
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDocPickerOpen(true);
                      }}
                      title="Add connected document"
                      aria-label="Add connected document"
                      className="ml-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#DDD5C3] bg-[#FAF7EF] align-middle text-stone-600 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-violet-500 dark:hover:text-violet-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : selectedDocuments.length === 0 ? (
                  <p className="text-sm italic text-stone-400 dark:text-slate-500">
                    No documents linked yet.
                  </p>
                ) : (
                  <div className="min-h-[2.25rem] text-[15px] leading-8 text-slate-700 dark:text-slate-200">
                    {selectedDocuments.map((doc, idx) => (
                      <React.Fragment key={doc.id}>
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="mx-2 select-none text-stone-400 dark:text-slate-500"
                          >
                            /
                          </span>
                        )}
                        <a
                          href={
                            doc.uuid
                              ? `/document-intelligence/docs/${doc.uuid}`
                              : `/document/library?doc=${doc.id}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="rounded px-0.5 text-slate-800 underline-offset-4 hover:text-violet-700 hover:underline dark:text-slate-200 dark:hover:text-violet-300"
                        >
                          {doc.title}
                        </a>
                      </React.Fragment>
                    ))}
                  </div>
                )}
                {errors.document_ids && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {errors.document_ids}
                  </p>
                )}
              </SheetSection>

              {/* Section 04: Graders / Assessors (paragraph separated by "/") */}
              <SheetSection
                id="section-graders"
                title="Graders / Assessors"
                helper="Assigned graders can review and grade manually scored exam questions for this catalog."
                hint={
                  canEdit
                    ? 'Click end of a name & press Backspace / Delete to remove'
                    : undefined
                }
              >
                {canEdit ? (
                  <div
                    className="min-h-[2.25rem] cursor-text text-[15px] leading-8 text-slate-700 dark:text-slate-200"
                    onClick={() => {
                      const last = selectedGraders[selectedGraders.length - 1];
                      if (last) {
                        focusGraderCaret(last.id);
                      } else {
                        setGraderPickerOpen(true);
                      }
                    }}
                  >
                    {selectedGraders.length === 0 ? (
                      <span className="italic text-stone-300 dark:text-slate-600">
                        No graders assigned yet
                      </span>
                    ) : (
                      selectedGraders.map((u, idx) => {
                        const isFocused = focusedGraderId === u.id;
                        return (
                          <React.Fragment key={u.id}>
                            {idx > 0 && (
                              <span
                                aria-hidden="true"
                                className="mx-2 select-none text-stone-400 dark:text-slate-500"
                              >
                                /
                              </span>
                            )}
                            <span className="inline">
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusGraderCaret(u.id);
                                }}
                                title="Click to place cursor at end. Press Backspace or Delete to remove."
                                className={`cursor-text rounded px-0.5 transition-colors ${
                                  isFocused
                                    ? 'bg-violet-100/80 text-violet-900 dark:bg-violet-950/70 dark:text-violet-200'
                                    : 'hover:text-violet-800 dark:hover:text-violet-300'
                                }`}
                              >
                                {u.name}
                              </span>
                              <input
                                ref={(el) => {
                                  graderCaretRefs.current[u.id] = el;
                                }}
                                type="text"
                                value=""
                                aria-label={`Cursor at end of ${u.name}. Press Backspace or Delete to remove.`}
                                onFocus={() => setFocusedGraderId(u.id)}
                                onBlur={() =>
                                  setFocusedGraderId((curr) =>
                                    curr === u.id ? null : curr
                                  )
                                }
                                onChange={() => {}}
                                onKeyDown={(e) =>
                                  handleGraderCaretKeyDown(e, u.id, idx)
                                }
                                className="inline-block w-1.5 min-w-[6px] border-0 bg-transparent p-0 text-[15px] leading-7 caret-violet-600 focus:border-0 focus:outline-none focus:ring-0 dark:caret-violet-400"
                              />
                            </span>
                          </React.Fragment>
                        );
                      })
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGraderPickerOpen(true);
                      }}
                      title="Assign grader"
                      aria-label="Assign grader"
                      className="ml-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#DDD5C3] bg-[#FAF7EF] align-middle text-stone-600 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-violet-500 dark:hover:text-violet-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : selectedGraders.length === 0 ? (
                  <p className="text-sm italic text-stone-400 dark:text-slate-500">
                    No graders assigned yet.
                  </p>
                ) : (
                  <div className="min-h-[2.25rem] text-[15px] leading-8 text-slate-700 dark:text-slate-200">
                    {selectedGraders.map((u, idx) => (
                      <React.Fragment key={u.id}>
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="mx-2 select-none text-stone-400 dark:text-slate-500"
                          >
                            /
                          </span>
                        )}
                        <span className="text-slate-800 dark:text-slate-200">
                          {u.name}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
                {errors.grader_ids && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {errors.grader_ids}
                  </p>
                )}
              </SheetSection>

              {/* Section 05: Target Audience Scopes */}
              <SheetSection
                id="section-scopes"
                title="Target Audience Scopes"
                helper="Define which departments and office positions this training applies to."
                rightSlot={
                  canEdit ? (
                    <button
                      type="button"
                      onClick={handleAddScope}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add scope
                    </button>
                  ) : null
                }
              >
                {data.scopes.length === 0 ? (
                  <p className="py-2 text-sm italic text-stone-400 dark:text-slate-500">
                    {canEdit
                      ? 'No target scopes defined yet. Click "+ Add scope" to assign departments or office positions.'
                      : 'No target scopes defined yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                    {data.scopes.map((scope, idx) => {
                      const deptName =
                        departments.find(
                          (d) => String(d.id) === String(scope.department_id)
                        )?.name || 'Any Department';
                      const posName = scope.office_position_id
                        ? officePositions.find(
                            (p) =>
                              String(p.id) === String(scope.office_position_id)
                          )?.name || 'Unknown Position'
                        : 'All Positions (Entire Department)';

                      return canEdit ? (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 sm:flex-nowrap"
                        >
                          <select
                            aria-label={`Scope ${idx + 1} department`}
                            required
                            value={scope.department_id}
                            onChange={(e) =>
                              handleScopeChange(
                                idx,
                                'department_id',
                                e.target.value
                              )
                            }
                            className="min-w-[160px] flex-1 border-0 bg-transparent py-0 pl-0 pr-7 text-[15px] text-slate-800 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200"
                          >
                            {departments.map((d) => (
                              <option
                                key={d.id}
                                value={d.id}
                                className="dark:bg-slate-900"
                              >
                                {d.name}
                              </option>
                            ))}
                          </select>

                          <span className="shrink-0 text-stone-400 dark:text-slate-500">
                            →
                          </span>

                          <select
                            aria-label={`Scope ${idx + 1} office position`}
                            value={scope.office_position_id || ''}
                            onChange={(e) =>
                              handleScopeChange(
                                idx,
                                'office_position_id',
                                e.target.value
                              )
                            }
                            className="min-w-[180px] flex-1 border-0 bg-transparent py-0 pl-0 pr-7 text-[15px] text-slate-800 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200"
                          >
                            <option value="" className="dark:bg-slate-900">
                              All Positions (Entire Department)
                            </option>
                            {officePositions.map((p) => (
                              <option
                                key={p.id}
                                value={p.id}
                                className="dark:bg-slate-900"
                              >
                                {p.name}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => handleRemoveScope(idx)}
                            title="Remove scope"
                            aria-label={`Remove scope ${idx + 1}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[15px]"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {deptName}
                          </span>
                          <span className="text-stone-400 dark:text-slate-500">
                            →
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            {posName}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SheetSection>
            </div>
          </article>

          {/* Right Sidebar: Actions & Summary */}
          <aside className="w-full shrink-0 space-y-5 lg:sticky lg:top-16 lg:w-48 xl:w-52">
            {canEdit && (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                  Actions
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="submit"
                    disabled={processing || !isCodeValid}
                    title={
                      !isCodeValid
                        ? 'Enter a valid training code (e.g. TRN-IT-001) to save'
                        : undefined
                    }
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-violet-700 px-2.5 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {processing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {isEditing ? 'Save' : 'Create'}
                  </button>
                  <Link
                    href="/training/trainings"
                    className="inline-flex items-center justify-center rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </Link>
                </div>
                {!isCodeValid ? (
                  <p className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    Valid code required (TRN-DEPT-001)
                  </p>
                ) : isDirty ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Unsaved edits
                  </p>
                ) : null}
              </div>
            )}

            {isEditing && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                  Shortcuts
                </div>
                <div className="flex flex-col gap-1.5">
                  <Link
                    href={`/training/trainings/${training.id}/test-builder`}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#ECE6D6]/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ClipboardList className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                    Test Builder
                  </Link>

                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-[#ECE6D6]/60 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {exportingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-600" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    )}
                    Catalog & Docs PDF
                  </button>

                  {permissions?.can_delete && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900/70 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Catalog
                    </button>
                  )}
                </div>
              </div>
            )}

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Summary
              </div>
              <div className="space-y-1.5 border-l border-[#E0D9C8] pl-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Category</span>
                  <strong className="truncate text-slate-900 dark:text-white">
                    {selectedCategoryName}
                  </strong>
                </div>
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
                  <span>Retrain</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.retrain_interval} {data.retrain_unit}(s)
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Documents</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {selectedDocuments.length}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Graders</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {selectedGraders.length}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Scopes</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.scopes.length}
                  </strong>
                </div>
                {isEditing && (
                  <div className="flex items-center justify-between gap-2">
                    <span>Assigned</span>
                    <strong className="tabular-nums text-slate-900 dark:text-white">
                      {training.assignments_count ?? 0}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </form>
      </div>

      {/* Grader Picker Modal */}
      {canEdit && graderPickerOpen && (
        <div
          className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setGraderPickerOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Assign graders"
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-[#EAE3D2] px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Assign Catalog Graders
                </h2>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  {selectedGraders.length} selected
                </span>
              </div>
              <button
                type="button"
                aria-label="Close grader picker"
                onClick={() => setGraderPickerOpen(false)}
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
                  value={graderSearchQuery}
                  onChange={(e) => setGraderSearchQuery(e.target.value)}
                  placeholder="Search name, email, department, or position..."
                  className="w-full rounded-xl border border-[#DDD5C3] bg-white py-2 pl-9 pr-9 text-sm text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                {graderSearchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setGraderSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2">
              {filteredGraders.length === 0 ? (
                <div className="py-10 text-center text-xs text-stone-400 dark:text-slate-500">
                  No users match "{graderSearchQuery}".
                </div>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-slate-800/80">
                  {filteredGraders.map((u) => {
                    const isSelected = (data.grader_ids || []).includes(u.id);
                    const meta = [
                      u.office_position?.name || u.officePosition?.name,
                      u.department?.name,
                      u.email,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => toggleGraderSelection(u.id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-violet-50/90 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100'
                              : 'hover:bg-stone-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                isSelected
                                  ? 'border-violet-600 bg-violet-600 text-white'
                                  : 'border-stone-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                              }`}
                            >
                              {isSelected && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {u.name}
                              </div>
                              {meta && (
                                <div className="truncate text-[11px] text-stone-500 dark:text-slate-400">
                                  {meta}
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setGraderPickerOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-800"
              >
                <Check className="h-3.5 w-3.5" />
                Done ({selectedGraders.length} Selected)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Document Picker Modal */}
      {canEdit && docPickerOpen && (
        <div
          className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDocPickerOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pick connected documents"
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-[#EAE3D2] px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Pick Company Documents
                </h2>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  {selectedDocuments.length} selected
                </span>
              </div>
              <button
                type="button"
                aria-label="Close document picker"
                onClick={() => setDocPickerOpen(false)}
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
                  value={docSearchQuery}
                  onChange={(e) => setDocSearchQuery(e.target.value)}
                  placeholder="Search document title, department, or type..."
                  className="w-full rounded-xl border border-[#DDD5C3] bg-white py-2 pl-9 pr-9 text-sm text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                {docSearchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setDocSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2">
              {filteredDocs.length === 0 ? (
                <div className="py-10 text-center text-xs text-stone-400 dark:text-slate-500">
                  No company documents match "{docSearchQuery}".
                </div>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-slate-800/80">
                  {filteredDocs.map((doc) => {
                    const isSelected = (data.document_ids || []).includes(doc.id);
                    return (
                      <li key={doc.id}>
                        <button
                          type="button"
                          onClick={() => toggleDocSelection(doc.id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-violet-50/90 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100'
                              : 'hover:bg-stone-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                isSelected
                                  ? 'border-violet-600 bg-violet-600 text-white'
                                  : 'border-stone-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                              }`}
                            >
                              {isSelected && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {doc.title}
                              </div>
                              {(doc.department?.name || doc.type?.name) && (
                                <div className="text-[11px] text-stone-500 dark:text-slate-400">
                                  {[doc.department?.name, doc.type?.name]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[#EAE3D2] px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDocPickerOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-800"
              >
                <Check className="h-3.5 w-3.5" />
                Done ({selectedDocuments.length} Selected)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
