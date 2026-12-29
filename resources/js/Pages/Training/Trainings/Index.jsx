import React, { useState, useMemo, useEffect } from 'react';
import { useForm, router, Link, usePage } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { AppListPage } from '../../../components/Business/AppListPage';
import { AppButton } from '../../../components/UI/AppButton';
import {
  Eye,
  FileText,
  FileSpreadsheet,
  Plus,
  Pencil,
  Trash2,
  ClipboardList,
  UserPlus,
  Loader2,
  BookOpen,
  Users,
} from 'lucide-react';
import {
  Typography,
  Button,
  TextField,
  MenuItem,
  Chip,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Stack,
  Paper,
  Alert,
  InputAdornment,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  Checkbox,
  Tabs,
  Tab,
  Avatar,
} from '@mui/material';

import {
  School as SchoolIcon,
  Quiz as QuizIcon,
  Send as SendIcon,
  GroupAdd as GroupAddIcon,
  Search as SearchIcon,
  Clear as ClearIcon,
  PictureAsPdf as PdfIcon,
  Apartment as DepartmentIcon,
  Work as PositionIcon,
  SelectAll as SelectAllIcon,
  Deselect as DeselectIcon,
  AssignmentInd as AssignIcon,
} from '@mui/icons-material';

import { exportTrainingMatrixPdf, exportTrainingCurriculumPdf } from '../../../utils/trainingPdfExport';

export default function TrainingsIndex({
  trainings = {},
  allActiveTrainings = [],
  activeUsers = [],
  categories = [],
  departments = [],
  officePositions = [],
  allDocuments = [],
  filters = {},
  permissions = {
    can_view: true,
    can_create: true,
    can_update: true,
    can_delete: true,
  }
}) {
  const { flash = {} } = usePage().props;
  const [search, setSearch] = useState(filters.search || '');
  const [manualAssignOpen, setManualAssignOpen] = useState(false);
  const [targetTraining, setTargetTraining] = useState(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // PDF Curriculum Export State (direct download)
  const [exportingCurriculumPdf, setExportingCurriculumPdf] = useState(false);
  const [exportingTrainingId, setExportingTrainingId] = useState(null);

  // Custom Assignment modal helper filters
  const [empSearch, setEmpSearch] = useState('');
  const [empDeptFilter, setEmpDeptFilter] = useState('');
  const [empPosFilter, setEmpPosFilter] = useState('');

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'training-catalog-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    setSearch(filters.search || '');
  }, [filters.search]);

  const visitWithFilters = (patch, resetPage = true) => {
    const next = {
      ...filters,
      ...patch,
      page: resetPage ? 1 : patch.page ?? trainings.current_page ?? 1,
    };
    const query = {};
    Object.entries(next).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        query[k] = v;
      }
    });
    router.get('/training/trainings', query, {
      preserveState: true,
      preserveScroll: true,
      replace: true,
    });
  };

  useEffect(() => {
    const currentFilterSearch = filters.search || '';
    if (search === currentFilterSearch) return;
    const timer = setTimeout(() => {
      visitWithFilters({ search: search.trim() });
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: assignData, setData: setAssignData, post: postAssign, processing: assignProcessing, reset: resetAssign } = useForm({
    target_type: 'scopes', // 'scopes', 'departments', 'positions', 'employees'
    assignment_type: 'FULL_TRAINING', // 'FULL_TRAINING', 'TEST_ONLY'
    department_ids: [],
    office_position_ids: [],
    user_ids: [],
    due_date: '',
    reason: '',
  });

  const handleDelete = (t) => {
    if (confirm(`Are you sure you want to delete training "${t.title}" (${t.code})?`)) {
      router.delete(`/training/trainings/${t.id}`);
    }
  };

  const handleOpenManualAssign = (t) => {
    setTargetTraining(t);
    const d = new Date();
    d.setDate(d.getDate() + 30);
    const defaultDueDate = d.toISOString().split('T')[0];

    setAssignData({
      target_type: 'scopes',
      assignment_type: 'FULL_TRAINING',
      department_ids: [],
      office_position_ids: [],
      user_ids: [],
      due_date: defaultDueDate,
      reason: '',
    });
    setEmpSearch('');
    setEmpDeptFilter('');
    setEmpPosFilter('');
    setManualAssignOpen(true);
  };

  const handleManualAssignSubmit = (e) => {
    e.preventDefault();
    if (!targetTraining) return;
    postAssign(`/training/trainings/${targetTraining.id}/assign`, {
      onSuccess: () => {
        setManualAssignOpen(false);
        setTargetTraining(null);
        resetAssign();
      },
    });
  };

  // Live calculation of matching users for assignment
  const currentMatchingUsers = useMemo(() => {
    if (!targetTraining) return [];

    if (assignData.target_type === 'scopes') {
      const scopes = targetTraining.scopes || [];
      if (scopes.length === 0) return [];
      return activeUsers.filter((u) => {
        return scopes.some((s) => {
          if (s.department_id !== u.department_id) return false;
          if (s.office_position_id && s.office_position_id !== u.office_position_id) return false;
          return true;
        });
      });
    }

    if (assignData.target_type === 'departments') {
      const dIds = assignData.department_ids || [];
      if (dIds.length === 0) return [];
      return activeUsers.filter((u) => dIds.includes(u.department_id));
    }

    if (assignData.target_type === 'positions') {
      const pIds = assignData.office_position_ids || [];
      if (pIds.length === 0) return [];
      return activeUsers.filter((u) => pIds.includes(u.office_position_id));
    }

    if (assignData.target_type === 'employees') {
      const uIds = assignData.user_ids || [];
      if (uIds.length === 0) return [];
      return activeUsers.filter((u) => uIds.includes(u.id));
    }

    return [];
  }, [targetTraining, assignData.target_type, assignData.department_ids, assignData.office_position_ids, assignData.user_ids, activeUsers]);

  // Filtered employees list for the Specific Employees selection mode
  const filteredEmployees = useMemo(() => {
    return activeUsers.filter((u) => {
      if (empDeptFilter && u.department_id !== Number(empDeptFilter)) return false;
      if (empPosFilter && u.office_position_id !== Number(empPosFilter)) return false;
      if (empSearch) {
        const q = empSearch.toLowerCase();
        const nameMatch = u.name && u.name.toLowerCase().includes(q);
        const emailMatch = u.email && u.email.toLowerCase().includes(q);
        const deptMatch = u.department?.name && u.department.name.toLowerCase().includes(q);
        const posMatch = u.officePosition?.name && u.officePosition.name.toLowerCase().includes(q);
        if (!nameMatch && !emailMatch && !deptMatch && !posMatch) return false;
      }
      return true;
    });
  }, [activeUsers, empSearch, empDeptFilter, empPosFilter]);

  // Target toggle helpers
  const toggleAssignDepartment = (deptId) => {
    const current = [...(assignData.department_ids || [])];
    const exists = current.includes(deptId);
    setAssignData('department_ids', exists ? current.filter((id) => id !== deptId) : [...current, deptId]);
  };

  const toggleAssignPosition = (posId) => {
    const current = [...(assignData.office_position_ids || [])];
    const exists = current.includes(posId);
    setAssignData('office_position_ids', exists ? current.filter((id) => id !== posId) : [...current, posId]);
  };

  const toggleAssignEmployee = (userId) => {
    const current = [...(assignData.user_ids || [])];
    const exists = current.includes(userId);
    setAssignData('user_ids', exists ? current.filter((id) => id !== userId) : [...current, userId]);
  };

  const selectAllFilteredEmployees = () => {
    const visibleIds = filteredEmployees.map((u) => u.id);
    const combined = Array.from(new Set([...(assignData.user_ids || []), ...visibleIds]));
    setAssignData('user_ids', combined);
  };

  const deselectAllFilteredEmployees = () => {
    const visibleIds = new Set(filteredEmployees.map((u) => u.id));
    const filtered = (assignData.user_ids || []).filter((id) => !visibleIds.has(id));
    setAssignData('user_ids', filtered);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportTrainingMatrixPdf({
        activeUsers,
        allTrainings: allActiveTrainings,
        departments,
        officePositions,
      });
    } catch (e) {
      console.error('PDF export failed:', e);
      alert('PDF generation error: ' + (e?.message || 'Please check browser console'));
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCurriculumPdf = async (specificTraining = null) => {
    if (specificTraining) {
      setExportingTrainingId(specificTraining.id);
    } else {
      setExportingCurriculumPdf(true);
    }

    try {
      const catalogsToExport = specificTraining
        ? [specificTraining]
        : (allActiveTrainings && allActiveTrainings.length > 0
            ? allActiveTrainings
            : (trainings.data || []));

      await exportTrainingCurriculumPdf({
        trainings: catalogsToExport,
        singleTraining: specificTraining,
        returnBlobOnly: false,
      });
    } catch (err) {
      console.error('Failed to export curriculum PDF:', err);
      alert('Failed to generate PDF: ' + (err?.message || 'Please check browser console'));
    } finally {
      if (specificTraining) {
        setExportingTrainingId(null);
      } else {
        setExportingCurriculumPdf(false);
      }
    }
  };

  const activeFilterChips = useMemo(() => {
    const chips = [];
    if (filters.category_id) {
      const cat = categories.find((c) => String(c.id) === String(filters.category_id));
      chips.push({
        key: 'category_id',
        label: `Category: ${cat?.name || filters.category_id}`,
        onRemove: () => visitWithFilters({ category_id: '' }),
      });
    }
    if (filters.status) {
      const statusLabels = { active: 'Active', draft: 'Draft', archived: 'Archived' };
      chips.push({
        key: 'status',
        label: `Status: ${statusLabels[filters.status] || filters.status}`,
        onRemove: () => visitWithFilters({ status: '' }),
      });
    }
    return chips;
  }, [filters.category_id, filters.status, categories]);

  const clearAllFilters = () => {
    setSearch('');
    router.get('/training/trainings', {}, {
      preserveState: true,
      preserveScroll: true,
      replace: true,
    });
  };

  const filterContent = (
    <>
      <div>
        <label
          htmlFor="training-category-filter"
          className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
        >
          Category
        </label>
        <select
          id="training-category-filter"
          value={filters.category_id ? String(filters.category_id) : ''}
          onChange={(e) => visitWithFilters({ category_id: e.target.value })}
          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-800 dark:text-slate-100"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="training-status-filter"
          className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
        >
          Status
        </label>
        <select
          id="training-status-filter"
          value={filters.status || ''}
          onChange={(e) => visitWithFilters({ status: e.target.value })}
          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-800 dark:text-slate-100"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
      </div>
    </>
  );

  const columns = useMemo(
    () => [
      {
        accessorKey: 'code',
        header: 'Code',
        cell: ({ getValue }) => (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-xs font-bold text-sky-700 bg-sky-50 border border-sky-200/70 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 whitespace-nowrap">
            {getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'title',
        header: 'Training Name',
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="min-w-[200px] max-w-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                {t.title}
              </div>
              {t.description ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {t.description}
                </div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'category',
        accessorFn: (row) => row.category?.name || 'General',
        header: 'Category',
        cell: ({ getValue }) => (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-700 border border-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 whitespace-nowrap">
            {getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'passing_score',
        header: 'Pass Score',
        cell: ({ getValue }) => (
          <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
            {getValue()}%
          </span>
        ),
      },
      {
        id: 'retrain',
        accessorFn: (row) => `${row.retrain_interval} ${row.retrain_unit}`,
        header: 'Retrain / Duration',
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="whitespace-nowrap">
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Every {t.retrain_interval} {t.retrain_unit}(s)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.duration_days || 1} day(s)
              </div>
            </div>
          );
        },
      },
      {
        id: 'documents',
        accessorFn: (row) => (row.company_documents || row.companyDocuments || []).length,
        header: 'Documents',
        cell: ({ row }) => {
          const docs = row.original.company_documents || row.original.companyDocuments || [];
          if (docs.length === 0) {
            return <span className="text-slate-400 text-xs">—</span>;
          }
          return (
            <div className="flex flex-wrap items-center gap-1 max-w-[220px]" onClick={(e) => e.stopPropagation()}>
              {docs.slice(0, 2).map((d) => (
                <a
                  key={d.id}
                  href={d.uuid ? `/document-intelligence/docs/${d.uuid}` : `/document/library?doc=${d.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-sky-700 bg-sky-50 border border-sky-200/80 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800 dark:hover:bg-sky-900/60 max-w-[160px]"
                  title={d.title}
                >
                  <BookOpen className="h-3 w-3 shrink-0" />
                  <span className="truncate">{d.title}</span>
                </a>
              ))}
              {docs.length > 2 && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-400">
                  +{docs.length - 2} more
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'scopes',
        accessorFn: (row) => (row.scopes || []).length,
        header: 'Target Scopes',
        cell: ({ row }) => {
          const scopes = row.original.scopes || [];
          if (scopes.length === 0) {
            return <span className="text-xs italic text-slate-400">No scope</span>;
          }
          return (
            <div className="space-y-0.5 min-w-[160px] max-w-[240px]">
              {scopes.slice(0, 2).map((scope) => (
                <div
                  key={scope.id}
                  className="flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300 truncate"
                >
                  <Users className="h-3 w-3 text-sky-500 shrink-0" />
                  <span className="font-medium truncate">{scope.department?.name || 'Any Dept'}</span>
                  <span className="text-slate-400 shrink-0">→</span>
                  <span className="truncate text-slate-600 dark:text-slate-400">
                    {scope.office_position?.name || scope.officePosition?.name || 'All Dept'}
                  </span>
                </div>
              ))}
              {scopes.length > 2 && (
                <div className="text-[10px] font-medium text-slate-400">
                  +{scopes.length - 2} more
                </div>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => {
          const st = String(getValue() || '').toLowerCase();
          const badgeClass =
            st === 'active'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
              : st === 'draft'
              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
              : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
          return (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border whitespace-nowrap ${badgeClass}`}>
              {st || '—'}
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const t = row.original;
          const isExportingThis = exportingTrainingId === t.id;
          return (
            <div
              className="flex items-center justify-end gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              <Link
                href={`/training/trainings/${t.id}/test-builder`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-violet-700 border border-violet-200 bg-violet-50/70 hover:bg-violet-100 dark:text-violet-300 dark:border-violet-800 dark:bg-violet-950/40 dark:hover:bg-violet-900/60 transition-colors"
                title="Test Builder"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>Test Builder</span>
              </Link>

              {permissions?.can_update && (
                <button
                  type="button"
                  onClick={() => handleOpenManualAssign(t)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-indigo-700 border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 dark:text-indigo-300 dark:border-indigo-800 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 transition-colors"
                  title="Assign Training"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Assign</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleExportCurriculumPdf(t)}
                disabled={isExportingThis}
                title="Download Catalog & Documents PDF"
                aria-label="Download Catalog & Documents PDF"
                className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 disabled:opacity-50 transition-colors"
              >
                {isExportingThis ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
              </button>

              {(permissions?.can_create || permissions?.can_update) ? (
                <Link
                  href={`/training/trainings/${t.id}/edit`}
                  title="Edit Training & Scopes"
                  aria-label="Edit Training & Scopes"
                  className="inline-flex items-center justify-center p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Link>
              ) : permissions?.can_view ? (
                <Link
                  href={`/training/trainings/${t.id}/edit`}
                  title="View Training Catalog"
                  aria-label="View Training Catalog"
                  className="inline-flex items-center justify-center p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" />
                </Link>
              ) : null}

              {permissions?.can_delete && (
                <button
                  type="button"
                  onClick={() => handleDelete(t)}
                  title="Delete"
                  aria-label="Delete"
                  className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [
      permissions?.can_view,
      permissions?.can_create,
      permissions?.can_update,
      permissions?.can_delete,
      exportingTrainingId,
    ]
  );

  const canOpenDetail = Boolean(
    permissions?.can_view || permissions?.can_create || permissions?.can_update
  );

  return (
    <AppListPage
      title="Training Master Catalog"
      pageTitle="Training Catalog - Training Master"
      subtitle="Manage training courses, SOP documents, target audience scopes, and compliance reports."
      headerActions={
        <>
          <AppButton
            variant="outline"
            size="sm"
            iconOnlyOnMobile
            title="Catalog & Docs PDF"
            aria-label="Catalog & Docs PDF"
            leftIcon={
              exportingCurriculumPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-rose-600" />
              )
            }
            disabled={exportingCurriculumPdf}
            onClick={() => handleExportCurriculumPdf(null)}
          >
            {exportingCurriculumPdf ? 'Exporting...' : 'Catalog & Docs PDF'}
          </AppButton>

          <AppButton
            variant="outline"
            size="sm"
            iconOnlyOnMobile
            title="Matrix PDF"
            aria-label="Matrix PDF"
            leftIcon={
              exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-indigo-600" />
              )
            }
            disabled={exportingPdf}
            onClick={handleExportPdf}
          >
            {exportingPdf ? 'Generating...' : 'Matrix PDF'}
          </AppButton>
        </>
      }
      headerEndActions={
        permissions?.can_create ? (
          <AppButton
            variant="primary"
            size="sm"
            iconOnlyOnMobile
            title="New Training"
            aria-label="New Training"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => router.visit('/training/trainings/create')}
          >
            New Training
          </AppButton>
        ) : null
      }
      filterContent={filterContent}
      activeFilterChips={activeFilterChips}
      onClearAllFilters={clearAllFilters}
      data={trainings.data || []}
      columns={columns}
      onRowClick={
        canOpenDetail
          ? (row) => router.visit(`/training/trainings/${row.id}/edit`)
          : undefined
      }
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search by training name or code..."
      emptyMessage={
        search.trim() || filters.category_id || filters.status
          ? 'No trainings match your search or filters.'
          : 'No trainings found. Create your first training catalog to get started.'
      }
      pagination={{
        currentPage: trainings.current_page || 1,
        perPage: trainings.per_page || 20,
        total: trainings.total || 0,
      }}
      onPageChange={(page, perPage) => visitWithFilters({ page, per_page: perPage }, false)}
      summary={{
        leftLabel: 'Showing',
        leftValue: (trainings.data || []).length,
        centerLabel: 'Total Trainings',
        centerValue: trainings.total ?? (trainings.data || []).length,
      }}
      afterTable={
        <>
        {/* Custom Assignment Modal */}
        <Dialog open={manualAssignOpen} onClose={() => setManualAssignOpen(false)} maxWidth="md" fullWidth>
          <DialogTitle className="font-bold flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <AssignIcon className="text-sky-600" />
              <span>Assign Training: {targetTraining?.title}</span>
            </div>
            <Stack direction="row" spacing={1} alignItems="center">
              {targetTraining && (
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<PdfIcon />}
                  onClick={() => handleExportCurriculumPdf(targetTraining)}
                  disabled={exportingTrainingId === targetTraining.id}
                  sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.75rem', borderRadius: 2 }}
                >
                  {exportingTrainingId === targetTraining.id ? 'Exporting...' : 'Catalog & Docs PDF'}
                </Button>
              )}
              {targetTraining && (
                <Chip label={targetTraining.code} size="small" color="primary" sx={{ fontWeight: 700 }} />
              )}
            </Stack>
          </DialogTitle>

          <form onSubmit={handleManualAssignSubmit}>
            <DialogContent className="space-y-5 pt-4">
              {/* Assignment Mode: Full Training vs Question Test Only */}
              <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                <Typography variant="caption" className="font-bold text-slate-500 uppercase tracking-wider block mb-2">
                  Assignment Mode & Requirements
                </Typography>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Paper
                    variant="outlined"
                    onClick={() => setAssignData('assignment_type', 'FULL_TRAINING')}
                    className={`p-3 rounded-xl cursor-pointer transition-all ${
                      assignData.assignment_type === 'FULL_TRAINING'
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100 ring-2 ring-sky-400/30'
                        : 'hover:border-slate-300 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <SchoolIcon className={assignData.assignment_type === 'FULL_TRAINING' ? 'text-sky-600' : 'text-slate-400'} fontSize="small" />
                      <div>
                        <div className="font-bold text-xs">Full Training (Session + Test)</div>
                        <div className="text-[11px] text-slate-500">
                          Provisions training session & requires both session attendance and passing the test.
                        </div>
                      </div>
                    </div>
                  </Paper>

                  <Paper
                    variant="outlined"
                    onClick={() => setAssignData('assignment_type', 'TEST_ONLY')}
                    className={`p-3 rounded-xl cursor-pointer transition-all ${
                      assignData.assignment_type === 'TEST_ONLY'
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-100 ring-2 ring-indigo-400/30'
                        : 'hover:border-slate-300 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <QuizIcon className={assignData.assignment_type === 'TEST_ONLY' ? 'text-indigo-600' : 'text-slate-400'} fontSize="small" />
                      <div>
                        <div className="font-bold text-xs text-indigo-950 dark:text-indigo-200">
                          Question Test Only (No Session)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Triggers only question evaluation / re-test. Completes directly upon passing test without training sessions.
                        </div>
                      </div>
                    </div>
                  </Paper>
                </div>
              </div>

              {/* Mode Tabs */}
              <div>
                <Typography variant="caption" className="font-bold text-slate-500 uppercase tracking-wider block mb-2">
                  Target Audience
                </Typography>
                <Tabs
                  value={assignData.target_type}
                  onChange={(_, val) => setAssignData('target_type', val)}
                  variant="scrollable"
                  scrollButtons="auto"
                  sx={{
                    borderBottom: 1,
                    borderColor: 'divider',
                    '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, minHeight: 44 }
                  }}
                >
                  <Tab
                    value="scopes"
                    icon={<SchoolIcon fontSize="small" />}
                    iconPosition="start"
                    label="Catalog Scopes (Bulk)"
                  />
                  <Tab
                    value="departments"
                    icon={<DepartmentIcon fontSize="small" />}
                    iconPosition="start"
                    label={`By Department (${assignData.department_ids?.length || 0})`}
                  />
                  <Tab
                    value="positions"
                    icon={<PositionIcon fontSize="small" />}
                    iconPosition="start"
                    label={`By Position (${assignData.office_position_ids?.length || 0})`}
                  />
                  <Tab
                    value="employees"
                    icon={<GroupAddIcon fontSize="small" />}
                    iconPosition="start"
                    label={`Specific Employees (${assignData.user_ids?.length || 0})`}
                  />
                </Tabs>
              </div>

              {/* Mode 1: Catalog Scopes */}
              {assignData.target_type === 'scopes' && (
                <div className="space-y-3">
                  <Typography variant="body2" className="text-slate-600 dark:text-slate-300">
                    Assign this training to all active employees who match the pre-configured scopes of this training catalog:
                  </Typography>

                  <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    {(targetTraining?.scopes || []).map((s) => (
                      <div key={s.id} className="flex items-center gap-2 text-sm">
                        <span className="w-2 h-2 rounded-full bg-sky-500 inline-block" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {s.department?.name || 'Any Department'}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className={`font-semibold ${s.office_position || s.officePosition ? 'text-slate-900 dark:text-slate-100' : 'text-sky-600 dark:text-sky-400'}`}>
                          {s.office_position?.name || s.officePosition?.name || 'All Positions (Entire Department)'}
                        </span>
                      </div>
                    ))}
                    {(targetTraining?.scopes || []).length === 0 && (
                      <div className="text-amber-600 text-sm font-medium">
                        No target scopes are defined for this training. Switch to Department, Position, or Specific Employee mode to assign.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Mode 2: By Department */}
              {assignData.target_type === 'departments' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Typography variant="body2" className="text-slate-600 dark:text-slate-300">
                      Select one or more departments to assign all active staff within them:
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="text"
                        startIcon={<SelectAllIcon />}
                        onClick={() => setAssignData('department_ids', departments.map((d) => d.id))}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Select All
                      </Button>
                      <Button
                        size="small"
                        variant="text"
                        color="inherit"
                        startIcon={<DeselectIcon />}
                        onClick={() => setAssignData('department_ids', [])}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Clear
                      </Button>
                    </Stack>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto p-1">
                    {departments.map((dept) => {
                      const isSelected = (assignData.department_ids || []).includes(dept.id);
                      const deptUserCount = activeUsers.filter((u) => u.department_id === dept.id).length;
                      return (
                        <Paper
                          key={dept.id}
                          variant="outlined"
                          onClick={() => toggleAssignDepartment(dept.id)}
                          className={`p-3 rounded-xl cursor-pointer transition-all flex items-center justify-between ${
                            isSelected
                              ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100 shadow-sm'
                              : 'hover:border-slate-300 bg-white dark:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Checkbox
                              size="small"
                              checked={isSelected}
                              color="primary"
                              sx={{ p: 0.5 }}
                              onChange={() => toggleAssignDepartment(dept.id)}
                            />
                            <div className="font-semibold text-xs leading-tight">{dept.name}</div>
                          </div>
                          <Chip
                            label={`${deptUserCount} staff`}
                            size="small"
                            color={isSelected ? 'primary' : 'default'}
                            variant={isSelected ? 'filled' : 'outlined'}
                            sx={{ fontSize: '0.65rem', height: 20, fontWeight: 700 }}
                          />
                        </Paper>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mode 3: By Position */}
              {assignData.target_type === 'positions' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Typography variant="body2" className="text-slate-600 dark:text-slate-300">
                      Select one or more office positions across all departments:
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="text"
                        startIcon={<SelectAllIcon />}
                        onClick={() => setAssignData('office_position_ids', officePositions.map((p) => p.id))}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Select All
                      </Button>
                      <Button
                        size="small"
                        variant="text"
                        color="inherit"
                        startIcon={<DeselectIcon />}
                        onClick={() => setAssignData('office_position_ids', [])}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Clear
                      </Button>
                    </Stack>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto p-1">
                    {officePositions.map((pos) => {
                      const isSelected = (assignData.office_position_ids || []).includes(pos.id);
                      const posUserCount = activeUsers.filter((u) => u.office_position_id === pos.id).length;
                      return (
                        <Paper
                          key={pos.id}
                          variant="outlined"
                          onClick={() => toggleAssignPosition(pos.id)}
                          className={`p-3 rounded-xl cursor-pointer transition-all flex items-center justify-between ${
                            isSelected
                              ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100 shadow-sm'
                              : 'hover:border-slate-300 bg-white dark:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Checkbox
                              size="small"
                              checked={isSelected}
                              color="primary"
                              sx={{ p: 0.5 }}
                              onChange={() => toggleAssignPosition(pos.id)}
                            />
                            <div className="font-semibold text-xs leading-tight">{pos.name}</div>
                          </div>
                          <Chip
                            label={`${posUserCount} staff`}
                            size="small"
                            color={isSelected ? 'primary' : 'default'}
                            variant={isSelected ? 'filled' : 'outlined'}
                            sx={{ fontSize: '0.65rem', height: 20, fontWeight: 700 }}
                          />
                        </Paper>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mode 4: Specific Employees (Multi-Select) */}
              {assignData.target_type === 'employees' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <TextField
                      fullWidth
                      size="small"
                      placeholder="Search employee name or email..."
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <SearchIcon fontSize="small" className="text-slate-400" />
                          </InputAdornment>
                        ),
                        endAdornment: empSearch ? (
                          <InputAdornment position="end">
                            <IconButton size="small" onClick={() => setEmpSearch('')}>
                              <ClearIcon fontSize="small" />
                            </IconButton>
                          </InputAdornment>
                        ) : null,
                      }}
                    />

                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Filter Department"
                      value={empDeptFilter}
                      onChange={(e) => setEmpDeptFilter(e.target.value)}
                    >
                      <MenuItem value="">All Departments</MenuItem>
                      {departments.map((d) => (
                        <MenuItem key={d.id} value={String(d.id)}>
                          {d.name}
                        </MenuItem>
                      ))}
                    </TextField>

                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Filter Position"
                      value={empPosFilter}
                      onChange={(e) => setEmpPosFilter(e.target.value)}
                    >
                      <MenuItem value="">All Positions</MenuItem>
                      {officePositions.map((p) => (
                        <MenuItem key={p.id} value={String(p.id)}>
                          {p.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  </div>

                  <div className="flex items-center justify-between px-1">
                    <Typography variant="caption" className="font-semibold text-slate-500">
                      Showing {filteredEmployees.length} matching staff • {(assignData.user_ids || []).length} selected
                    </Typography>

                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="text"
                        startIcon={<SelectAllIcon />}
                        onClick={selectAllFilteredEmployees}
                        disabled={filteredEmployees.length === 0}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Select Filtered ({filteredEmployees.length})
                      </Button>
                      <Button
                        size="small"
                        variant="text"
                        color="inherit"
                        startIcon={<DeselectIcon />}
                        onClick={deselectAllFilteredEmployees}
                        disabled={(assignData.user_ids || []).length === 0}
                        sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      >
                        Clear Filtered
                      </Button>
                    </Stack>
                  </div>

                  <TableContainer className="border border-slate-200 dark:border-slate-700 rounded-xl max-h-64 overflow-y-auto">
                    <Table size="small" stickyHeader>
                      <TableHead className="bg-slate-100 dark:bg-slate-800">
                        <TableRow>
                          <TableCell padding="checkbox">
                            <Checkbox
                              size="small"
                              checked={
                                filteredEmployees.length > 0 &&
                                filteredEmployees.every((u) => (assignData.user_ids || []).includes(u.id))
                              }
                              indeterminate={
                                filteredEmployees.some((u) => (assignData.user_ids || []).includes(u.id)) &&
                                !filteredEmployees.every((u) => (assignData.user_ids || []).includes(u.id))
                              }
                              onChange={(e) => {
                                if (e.target.checked) {
                                  selectAllFilteredEmployees();
                                } else {
                                  deselectAllFilteredEmployees();
                                }
                              }}
                            />
                          </TableCell>
                          <TableCell className="font-bold text-xs">Employee</TableCell>
                          <TableCell className="font-bold text-xs">Department</TableCell>
                          <TableCell className="font-bold text-xs">Position</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {filteredEmployees.map((emp) => {
                          const isSelected = (assignData.user_ids || []).includes(emp.id);
                          return (
                            <TableRow
                              key={emp.id}
                              hover
                              onClick={() => toggleAssignEmployee(emp.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-sky-50/70 dark:bg-sky-950/40' : ''
                              }`}
                            >
                              <TableCell padding="checkbox">
                                <Checkbox
                                  size="small"
                                  checked={isSelected}
                                  color="primary"
                                  onChange={() => toggleAssignEmployee(emp.id)}
                                />
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Avatar
                                    sx={{
                                      width: 26,
                                      height: 26,
                                      fontSize: '0.75rem',
                                      bgcolor: isSelected ? '#0284c7' : '#94a3b8'
                                    }}
                                  >
                                    {emp.name ? emp.name.charAt(0).toUpperCase() : 'U'}
                                  </Avatar>
                                  <div>
                                    <div className="font-semibold text-xs text-slate-800 dark:text-slate-100">
                                      {emp.name}
                                    </div>
                                    <div className="text-[11px] text-slate-400">{emp.email}</div>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-slate-700 dark:text-slate-300">
                                {emp.department?.name || '—'}
                              </TableCell>
                              <TableCell className="text-xs text-slate-700 dark:text-slate-300">
                                {emp.officePosition?.name || '—'}
                              </TableCell>
                            </TableRow>
                          );
                        })}

                        {filteredEmployees.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={4} align="center" className="text-slate-400 py-6 text-xs">
                              No employees found matching current filter criteria.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </div>
              )}

              {/* Assignment Options: Due Date & Reason */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TextField
                  fullWidth
                  type="date"
                  label="Due Date"
                  value={assignData.due_date}
                  onChange={(e) => setAssignData('due_date', e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  helperText="Default: 30 days from now"
                />

                <TextField
                  fullWidth
                  label="Assignment Reason (Optional)"
                  placeholder="e.g. Annual refresh, Manager request, Onboarding"
                  value={assignData.reason}
                  onChange={(e) => setAssignData('reason', e.target.value)}
                />
              </div>

              {/* Live Impact Counter Banner */}
              <Alert
                severity={currentMatchingUsers.length > 0 ? 'info' : 'warning'}
                className="rounded-xl"
                icon={assignData.assignment_type === 'TEST_ONLY' ? <QuizIcon /> : <AssignIcon />}
              >
                {currentMatchingUsers.length > 0 ? (
                  <span>
                    Ready to {assignData.assignment_type === 'TEST_ONLY' ? 'trigger question test for' : 'assign training to'}{' '}
                    <strong>{currentMatchingUsers.length} employee(s)</strong>.
                    {assignData.assignment_type === 'TEST_ONLY' && (
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        • Staff can directly answer questions in My Trainings. No session attendance required.
                      </span>
                    )}
                  </span>
                ) : (
                  <span>
                    No employees currently targeted. Please select at least one department, position, or employee.
                  </span>
                )}
              </Alert>
            </DialogContent>

            <DialogActions className="p-4 border-t border-slate-100 dark:border-slate-800">
              <Button onClick={() => setManualAssignOpen(false)} disabled={assignProcessing} sx={{ textTransform: 'none' }}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="contained"
                color={assignData.assignment_type === 'TEST_ONLY' ? 'secondary' : 'primary'}
                disabled={assignProcessing || currentMatchingUsers.length === 0}
                startIcon={assignData.assignment_type === 'TEST_ONLY' ? <QuizIcon /> : <SendIcon />}
                sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}
              >
                {assignData.assignment_type === 'TEST_ONLY' ? 'Trigger Question Test' : 'Assign Training'} ({currentMatchingUsers.length} Employees)
              </Button>
            </DialogActions>
          </form>
        </Dialog>
        </>
      }
    />
  );
}
