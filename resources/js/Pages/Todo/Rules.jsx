import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AppListPage } from '../../Components/Business/AppListPage';
import { AppButton } from '../../Components/UI/AppButton';
import {
    Check,
    CheckCircle2,
    ChevronDown,
    Edit3,
    GitBranch,
    Plus,
    ShieldCheck,
    Sliders,
    Sparkles,
    Trash2,
    Users,
    X,
} from 'lucide-react';

const SCOPE_TYPES = [
    { value: 'department', label: 'Department' },
    { value: 'office_position', label: 'Office Position' },
    { value: 'role', label: 'Role' },
    { value: 'specific', label: 'Specific Users' },
];

function createEmptyForm(modelsMetadata) {
    const firstModel = modelsMetadata[0] || {};
    return {
        id: null,
        name: '',
        model_type: firstModel.model_type || 'App\\Models\\Order',
        trigger_type: 'created',
        trigger_pointer: { status_id: 1, from_status_id: '', to_status_id: '' },
        department_id: '',
        todo_category_id: '',
        todo_due_time_id: '',
        task_title_template: '',
        assignee_scope_type: 'office_position',
        assignee_scope_ids: [],
        approver_scope_type: '',
        approver_scope_ids: [],
        completion_logic: 'and',
        auto_transition: true,
        target_status_id: '',
        enable_editable_fields: false,
        editable_fields: [],
        allow_skip_approval: true,
        is_active: true,
    };
}

function ScopePicker({ scopeType, options, selectedIds, onToggle, accent = 'indigo' }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState('');
    const containerRef = useRef(null);
    const inputRef = useRef(null);

    const selectedSet = useMemo(
        () => new Set((selectedIds || []).map((id) => String(id))),
        [selectedIds]
    );

    const selectedOptions = useMemo(() => {
        const optionMap = new Map(options.map((o) => [String(o.id), o]));
        return (selectedIds || [])
            .map((id) => optionMap.get(String(id)))
            .filter(Boolean);
    }, [options, selectedIds]);

    const filtered = useMemo(() => {
        const s = q.trim().toLowerCase();
        if (!s) return options;
        return options.filter((o) => o.label.toLowerCase().includes(s));
    }, [options, q]);

    useEffect(() => {
        setQ('');
        setOpen(false);
    }, [scopeType]);

    useEffect(() => {
        if (!open) return;
        const handleOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKey, true);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKey, true);
        };
    }, [open]);

    const chipClasses =
        accent === 'emerald'
            ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800'
            : 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-200 dark:border-indigo-800';

    const chipRemoveHoverClasses =
        accent === 'emerald'
            ? 'hover:bg-emerald-200/80 dark:hover:bg-emerald-900'
            : 'hover:bg-indigo-200/80 dark:hover:bg-indigo-900';

    const activeRowClasses =
        accent === 'emerald'
            ? 'bg-emerald-50/90 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
            : 'bg-indigo-50/90 text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100';

    const checkColor =
        accent === 'emerald'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-indigo-600 dark:text-indigo-400';

    const focusRingClasses =
        accent === 'emerald'
            ? 'focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20'
            : 'focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20';

    const scopeLabel = scopeType.replace('_', ' ');

    return (
        <div ref={containerRef} className="relative">
            {/* Multi-select Tag Input Field */}
            <div
                onClick={() => {
                    setOpen(true);
                    inputRef.current?.focus();
                }}
                className={`min-h-[38px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 cursor-text transition ${focusRingClasses}`}
            >
                {selectedOptions.map((opt) => (
                    <span
                        key={opt.id}
                        className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md border text-[11px] font-semibold ${chipClasses}`}
                    >
                        <span className="truncate max-w-[180px]">{opt.label}</span>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onToggle(opt.id);
                            }}
                            aria-label={`Remove ${opt.label}`}
                            title={`Remove ${opt.label}`}
                            className={`p-0.5 rounded transition ${chipRemoveHoverClasses}`}
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                ))}

                <input
                    ref={inputRef}
                    type="text"
                    value={q}
                    onFocus={() => setOpen(true)}
                    onChange={(e) => {
                        setQ(e.target.value);
                        if (!open) setOpen(true);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Backspace' && q === '' && selectedOptions.length > 0) {
                            onToggle(selectedOptions[selectedOptions.length - 1].id);
                        }
                    }}
                    placeholder={
                        selectedOptions.length === 0
                            ? `Select & search ${scopeLabel}...`
                            : `Add ${scopeLabel}...`
                    }
                    className="flex-1 min-w-[120px] border-0 bg-transparent p-0.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-0"
                />

                <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpen((prev) => !prev);
                    }}
                    aria-label="Toggle options"
                    className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                >
                    <ChevronDown
                        className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
                    />
                </button>
            </div>

            {/* Dropdown Option List */}
            {open && (
                <div className="mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="max-h-44 overflow-y-auto p-1 space-y-0.5">
                        {filtered.map((opt) => {
                            const active = selectedSet.has(String(opt.id));
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => onToggle(opt.id)}
                                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition ${
                                        active
                                            ? `${activeRowClasses} font-semibold`
                                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <span className="truncate">{opt.label}</span>
                                    {active && <Check className={`w-3.5 h-3.5 shrink-0 ${checkColor}`} />}
                                </button>
                            );
                        })}
                        {filtered.length === 0 && (
                            <div className="py-3 text-center text-xs text-slate-400">
                                No matching options.
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function RuleScopeTooltipCell({ rule, getScopeOptions }) {
    const [hovered, setHovered] = useState(false);
    const [pinned, setPinned] = useState(false);
    const [coords, setCoords] = useState(null);
    const triggerRef = useRef(null);
    const popupRef = useRef(null);
    const closeTimerRef = useRef(null);

    const open = hovered || pinned;

    const resolveScopeLabels = useCallback(
        (scopeType, scopeIds) => {
            if (!scopeType || !Array.isArray(scopeIds) || scopeIds.length === 0) return [];
            const opts = getScopeOptions(scopeType) || [];
            const map = new Map(opts.map((o) => [String(o.id), o.label]));
            return scopeIds.map((id) => map.get(String(id)) || `#${id}`);
        },
        [getScopeOptions]
    );

    const assigneeScopeLabels = useMemo(
        () => resolveScopeLabels(rule.assignee_scope_type, rule.assignee_scope_ids),
        [resolveScopeLabels, rule.assignee_scope_type, rule.assignee_scope_ids]
    );

    const approverScopeLabels = useMemo(
        () => resolveScopeLabels(rule.approver_scope_type, rule.approver_scope_ids),
        [resolveScopeLabels, rule.approver_scope_type, rule.approver_scope_ids]
    );

    const updatePosition = useCallback(() => {
        if (!triggerRef.current) return;
        const zoom = parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
        const rect = triggerRef.current.getBoundingClientRect();
        const rectLeft = rect.left / zoom;
        const rectTop = rect.top / zoom;
        const rectBottom = rect.bottom / zoom;
        const vw = window.innerWidth / zoom;
        const vh = window.innerHeight / zoom;

        const width = 290;
        const openUp = vh - rectBottom < 220 && rectTop > 220;
        const left = Math.min(rectLeft, Math.max(8, vw - width - 8));

        setCoords({
            position: 'fixed',
            left,
            width,
            top: openUp ? undefined : rectBottom + 6,
            bottom: openUp ? vh - rectTop + 6 : undefined,
            zIndex: 1350,
        });
    }, []);

    useEffect(() => {
        if (!open) return;
        updatePosition();

        const handleOutside = (e) => {
            if (triggerRef.current?.contains(e.target) || popupRef.current?.contains(e.target)) {
                return;
            }
            setHovered(false);
            setPinned(false);
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') {
                setHovered(false);
                setPinned(false);
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKey);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKey);
        };
    }, [open, updatePosition]);

    const scheduleClose = () => {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = setTimeout(() => setHovered(false), 120);
    };

    const cancelClose = () => {
        clearTimeout(closeTimerRef.current);
    };

    const assigneeNames = rule.matched_assignee_names || [];
    const approverNames = rule.matched_approver_names || [];

    return (
        <div
            ref={triggerRef}
            onMouseEnter={() => {
                cancelClose();
                setHovered(true);
            }}
            onMouseLeave={scheduleClose}
            onClick={(e) => {
                e.stopPropagation();
                setPinned((prev) => !prev);
            }}
            className="text-xs cursor-pointer rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-indigo-50/70 dark:hover:bg-slate-800/70 transition select-none"
            title="Hover or click to inspect Assignees & Approvers"
        >
            <div>
                Assign:{' '}
                <strong className="capitalize">{rule.assignee_scope_type?.replace('_', ' ')}</strong>{' '}
                <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                    ({rule.matched_assignee_count ?? assigneeNames.length})
                </span>
            </div>
            <div className="text-[11px] text-slate-500">
                Approve: {rule.approver_scope_type?.replace('_', ' ') || 'Default'}{' '}
                {rule.approver_scope_type ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ({rule.matched_approver_count ?? approverNames.length})
                    </span>
                ) : (
                    ''
                )}
            </div>

            {open && coords && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          ref={popupRef}
                          style={coords}
                          onMouseEnter={cancelClose}
                          onMouseLeave={scheduleClose}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-3 text-xs space-y-2.5"
                      >
                          {/* Assignees Breakdown */}
                          <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                                  <span className="flex items-center gap-1">
                                      <Users className="w-3.5 h-3.5" />
                                      Assignees ({rule.assignee_scope_type?.replace('_', ' ')})
                                  </span>
                                  <span>{assigneeNames.length} user(s)</span>
                              </div>
                              {assigneeScopeLabels.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                      {assigneeScopeLabels.map((lbl, idx) => (
                                          <span
                                              key={idx}
                                              className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold"
                                          >
                                              {lbl}
                                          </span>
                                      ))}
                                  </div>
                              )}
                              <div className="text-[11px] text-slate-700 dark:text-slate-200">
                                  {assigneeNames.length > 0 ? (
                                      <div className="flex flex-wrap gap-1 pt-0.5">
                                          {assigneeNames.map((name, i) => (
                                              <span
                                                  key={i}
                                                  className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium"
                                              >
                                                  {name}
                                              </span>
                                          ))}
                                      </div>
                                  ) : (
                                      <span className="text-slate-400 italic">No active matched users</span>
                                  )}
                              </div>
                          </div>

                          {/* Approvers Breakdown */}
                          <div className="pt-2 border-t border-stone-100 dark:border-slate-800 space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                  <span className="flex items-center gap-1">
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                      Approvers ({rule.approver_scope_type?.replace('_', ' ') || 'Default'})
                                  </span>
                                  {rule.approver_scope_type && <span>{approverNames.length} user(s)</span>}
                              </div>
                              {approverScopeLabels.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                      {approverScopeLabels.map((lbl, idx) => (
                                          <span
                                              key={idx}
                                              className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold"
                                          >
                                              {lbl}
                                          </span>
                                      ))}
                                  </div>
                              )}
                              <div className="text-[11px] text-slate-700 dark:text-slate-200">
                                  {!rule.approver_scope_type ? (
                                      <span className="text-slate-500">
                                          Default (Task Requester / Department)
                                      </span>
                                  ) : approverNames.length > 0 ? (
                                      <div className="flex flex-wrap gap-1 pt-0.5">
                                          {approverNames.map((name, i) => (
                                              <span
                                                  key={i}
                                                  className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium"
                                              >
                                                  {name}
                                              </span>
                                          ))}
                                      </div>
                                  ) : (
                                      <span className="text-slate-400 italic">No active matched approvers</span>
                                  )}
                              </div>
                          </div>
                      </div>,
                      document.body
                  )
                : null}
        </div>
    );
}

export default function Rules({
    rules = [],
    modelsMetadata = [],
    departments = [],
    officePositions = [],
    roles = [],
    users = [],
    categories = [],
    dueTimes = [],
}) {
    // List view filters
    const [search, setSearch] = useState('');
    const [filterDeptId, setFilterDeptId] = useState('');
    const [filterTrigger, setFilterTrigger] = useState('');
    const [filterActive, setFilterActive] = useState('all');

    // Slide-over drawer state
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [form, setForm] = useState(() => createEmptyForm(modelsMetadata));
    const [saving, setSaving] = useState(false);

    // Live scope preview counts
    const [assigneePreview, setAssigneePreview] = useState(null);
    const [approverPreview, setApproverPreview] = useState(null);

    const activeModelMeta = useMemo(
        () => modelsMetadata.find((m) => m.model_type === form.model_type) || modelsMetadata[0] || {},
        [modelsMetadata, form.model_type]
    );

    // Dynamically filter Due Times based on selected Category
    const filteredDueTimes = useMemo(() => {
        if (!form.todo_category_id) return dueTimes;
        const matched = dueTimes.filter((dt) => String(dt.todo_category_id) === String(form.todo_category_id));
        return matched.length > 0 ? matched : dueTimes;
    }, [dueTimes, form.todo_category_id]);

    // Fetch live matched assignee count when scope changes
    useEffect(() => {
        if (!drawerOpen || !form.assignee_scope_type || !form.assignee_scope_ids?.length) {
            setAssigneePreview(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const res = await axios.post('/todo/rules/preview-scope', {
                    scope_type: form.assignee_scope_type,
                    scope_ids: form.assignee_scope_ids,
                });
                setAssigneePreview(res.data);
            } catch {
                setAssigneePreview(null);
            }
        }, 200);
        return () => clearTimeout(timer);
    }, [drawerOpen, form.assignee_scope_type, form.assignee_scope_ids]);

    // Fetch live matched approver count when scope changes
    useEffect(() => {
        if (!drawerOpen || !form.approver_scope_type || !form.approver_scope_ids?.length) {
            setApproverPreview(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const res = await axios.post('/todo/rules/preview-scope', {
                    scope_type: form.approver_scope_type,
                    scope_ids: form.approver_scope_ids,
                });
                setApproverPreview(res.data);
            } catch {
                setApproverPreview(null);
            }
        }, 200);
        return () => clearTimeout(timer);
    }, [drawerOpen, form.approver_scope_type, form.approver_scope_ids]);

    const getScopeOptions = useCallback(
        (scopeType) => {
            switch (scopeType) {
                case 'department':
                    return departments.map((d) => ({ id: d.id, label: d.name }));
                case 'office_position':
                    return officePositions.map((p) => ({ id: p.id, label: p.name }));
                case 'role':
                    return roles.map((r) => ({ id: r.id, label: r.name }));
                case 'specific':
                    return users.map((u) => ({ id: u.id, label: u.name }));
                default:
                    return [];
            }
        },
        [departments, officePositions, roles, users]
    );

    const toggleMultiId = (field, id) => {
        setForm((prev) => {
            const list = prev[field] || [];
            const exists = list.map(String).includes(String(id));
            return {
                ...prev,
                [field]: exists ? list.filter((x) => String(x) !== String(id)) : [...list, id],
            };
        });
    };

    const toggleEditableField = (key) => {
        setForm((prev) => {
            const list = prev.editable_fields || [];
            const exists = list.includes(key);
            return {
                ...prev,
                editable_fields: exists ? list.filter((k) => k !== key) : [...list, key],
            };
        });
    };

    const openCreateDrawer = () => {
        setForm(createEmptyForm(modelsMetadata));
        setDrawerOpen(true);
    };

    const openEditDrawer = (rule) => {
        const editable = rule.editable_fields || [];
        setForm({
            id: rule.id,
            name: rule.name || '',
            model_type: rule.model_type || 'App\\Models\\Order',
            trigger_type: rule.trigger_type || 'created',
            trigger_pointer: rule.trigger_pointer || { status_id: '', from_status_id: '', to_status_id: '' },
            department_id: rule.department_id || '',
            todo_category_id: rule.todo_category_id || '',
            todo_due_time_id: rule.todo_due_time_id || '',
            task_title_template: rule.task_title_template || '',
            assignee_scope_type: rule.assignee_scope_type || 'office_position',
            assignee_scope_ids: rule.assignee_scope_ids || [],
            approver_scope_type: rule.approver_scope_type || '',
            approver_scope_ids: rule.approver_scope_ids || [],
            completion_logic: rule.completion_logic || 'and',
            auto_transition: Boolean(rule.target_status_id),
            target_status_id: rule.target_status_id || '',
            enable_editable_fields: editable.length > 0,
            editable_fields: editable,
            allow_skip_approval: Boolean(rule.allow_skip_approval),
            is_active: Boolean(rule.is_active),
        });
        setDrawerOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.assignee_scope_ids?.length) {
            toast.error('Please select at least one assignee target.');
            return;
        }
        setSaving(true);
        try {
            let triggerPointer = null;
            if (form.trigger_type === 'created') {
                triggerPointer = { status_id: 1 };
            } else if (form.trigger_type === 'state_change') {
                triggerPointer = {
                    from_status_id: form.trigger_pointer?.from_status_id
                        ? Number(form.trigger_pointer.from_status_id)
                        : null,
                    to_status_id: form.trigger_pointer?.to_status_id
                        ? Number(form.trigger_pointer.to_status_id)
                        : null,
                };
            } else if (form.trigger_type === 'qty_variance') {
                triggerPointer = {
                    compare_field: form.trigger_pointer?.compare_field || 'approved_qty',
                    operator: form.trigger_pointer?.operator || 'neq',
                };
            }

            const payload = {
                name: form.name,
                model_type: form.model_type,
                trigger_type: form.trigger_type,
                trigger_pointer: triggerPointer,
                department_id: form.department_id || null,
                todo_category_id: form.todo_category_id || null,
                todo_due_time_id: form.todo_due_time_id || null,
                task_title_template: form.task_title_template || null,
                assignee_scope_type: form.assignee_scope_type,
                assignee_scope_ids: form.assignee_scope_ids,
                approver_scope_type: form.approver_scope_type || null,
                approver_scope_ids: form.approver_scope_type ? form.approver_scope_ids : [],
                completion_logic: form.completion_logic,
                target_status_id: form.auto_transition && form.target_status_id ? Number(form.target_status_id) : null,
                editable_fields: form.enable_editable_fields ? form.editable_fields : [],
                allow_skip_approval: Boolean(form.allow_skip_approval),
                is_active: Boolean(form.is_active),
            };

            if (form.id) {
                await axios.put(`/todo/rules/${form.id}`, payload);
                toast.success('Todo rule updated.');
            } else {
                await axios.post('/todo/rules', payload);
                toast.success('Todo rule created.');
            }
            setDrawerOpen(false);
            router.reload();
        } catch (err) {
            const msg =
                err.response?.data?.message ||
                Object.values(err.response?.data?.errors || {}).flat()[0] ||
                'Failed to save rule.';
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (ruleId) => {
        if (!window.confirm('Delete this Todo creation rule?')) return;
        try {
            await axios.delete(`/todo/rules/${ruleId}`);
            toast.success('Rule deleted.');
            router.reload();
        } catch {
            toast.error('Failed to delete rule.');
        }
    };

    // Determine whether multi-assignee AND/OR selector is relevant
    const showCompletionLogic =
        form.assignee_scope_type !== 'specific' ||
        (form.assignee_scope_ids?.length || 0) > 1 ||
        (assigneePreview?.count || 0) > 1;

    // Live human-readable summary sentence for the rule builder
    const liveSummary = useMemo(() => {
        const modelLabel = activeModelMeta.label || 'Order';
        const deptName = form.department_id
            ? departments.find((d) => String(d.id) === String(form.department_id))?.name
            : 'All Departments';
        const statuses = activeModelMeta.statuses || [];
        const triggerDesc =
            form.trigger_type === 'created'
                ? `a new ${modelLabel} is created (Draft)`
                : form.trigger_type === 'state_change'
                ? `${modelLabel} changes to "${
                      statuses.find((s) => String(s.id) === String(form.trigger_pointer?.to_status_id))?.name ||
                      'any status'
                  }"`
                : form.trigger_type === 'qty_variance'
                ? `Order Qty ${
                      form.trigger_pointer?.operator === 'lt'
                          ? '<'
                          : form.trigger_pointer?.operator === 'gt'
                          ? '>'
                          : '≠'
                  } ${form.trigger_pointer?.compare_field === 'confirmed_qty' ? 'Confirmed Qty' : 'Approved Qty'}`
                : `manually triggered on ${modelLabel}`;

        const countText = assigneePreview ? `${assigneePreview.count} user(s)` : form.assignee_scope_type;
        const targetName =
            form.auto_transition && form.target_status_id
                ? statuses.find((s) => String(s.id) === String(form.target_status_id))?.name
                : null;

        let text = `When ${triggerDesc} (${deptName}) → assign to ${countText}`;
        if (form.enable_editable_fields && form.editable_fields.length > 0) {
            text += ` · editable: ${form.editable_fields.join(', ')}`;
        }
        text += form.allow_skip_approval ? ' · skip approval allowed' : ' · approval required';
        if (targetName) {
            text += ` → move to "${targetName}" (${showCompletionLogic ? form.completion_logic.toUpperCase() : 'Single'})`;
        }
        return text;
    }, [form, activeModelMeta, departments, assigneePreview, showCompletionLogic]);

    // Filter rules for the list view
    const filteredRules = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rules.filter((r) => {
            if (filterDeptId && String(r.department_id || '') !== String(filterDeptId)) return false;
            if (filterTrigger && r.trigger_type !== filterTrigger) return false;
            if (filterActive === 'active' && !r.is_active) return false;
            if (filterActive === 'inactive' && r.is_active) return false;
            if (q) {
                const hay = `${r.name} ${r.department?.name || ''} ${r.trigger_type} ${(r.editable_fields || []).join(' ')}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [rules, search, filterDeptId, filterTrigger, filterActive]);

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (filterDeptId) {
            const d = departments.find((x) => String(x.id) === String(filterDeptId));
            chips.push({
                key: 'dept',
                label: `Dept: ${d?.name || filterDeptId}`,
                onRemove: () => setFilterDeptId(''),
            });
        }
        if (filterTrigger) {
            chips.push({
                key: 'trigger',
                label: `Trigger: ${filterTrigger}`,
                onRemove: () => setFilterTrigger(''),
            });
        }
        if (filterActive !== 'all') {
            chips.push({
                key: 'active',
                label: `State: ${filterActive}`,
                onRemove: () => setFilterActive('all'),
            });
        }
        return chips;
    }, [filterDeptId, filterTrigger, filterActive, departments]);

    const columns = useMemo(
        () => [
            {
                accessorKey: 'name',
                header: 'Rule Name',
                cell: ({ row }) => (
                    <div>
                        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{row.original.name}</span>
                            <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                                    row.original.is_active
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-slate-200 text-slate-600'
                                }`}
                            >
                                {row.original.is_active ? 'Active' : 'Paused'}
                            </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                            {row.original.model_type?.split('\\').pop()} · {row.original.department?.name || 'All Departments'}
                        </div>
                    </div>
                ),
            },
            {
                accessorKey: 'trigger_type',
                header: 'Trigger → Target',
                cell: ({ row }) => (
                    <div className="text-xs">
                        <span className="font-medium capitalize">
                            {String(row.original.trigger_type || '').replace('_', ' ')}
                        </span>
                        {row.original.target_status?.name && (
                            <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                → {row.original.target_status.name}
                            </div>
                        )}
                    </div>
                ),
            },
            {
                id: 'scopes',
                header: 'Assignees / Approvers',
                cell: ({ row }) => (
                    <RuleScopeTooltipCell rule={row.original} getScopeOptions={getScopeOptions} />
                ),
            },
            {
                id: 'policy',
                header: 'Logic & Approval',
                cell: ({ row }) => (
                    <div className="flex flex-wrap items-center gap-1">
                        <span className="uppercase font-bold px-2 py-0.5 rounded-full text-[10px] bg-indigo-100 text-indigo-800">
                            {row.original.completion_logic}
                        </span>
                        <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                row.original.allow_skip_approval
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                            }`}
                        >
                            {row.original.allow_skip_approval ? 'Skip Allowed' : 'Approval Required'}
                        </span>
                    </div>
                ),
            },
            {
                id: 'editable',
                header: 'Editable Fields',
                cell: ({ row }) => (
                    <span className="text-xs text-slate-600 dark:text-slate-400 max-w-[200px] truncate block">
                        {(row.original.editable_fields || []).join(', ') || '—'}
                    </span>
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => openEditDrawer(row.original)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                        >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                        </button>
                        <button
                            type="button"
                            onClick={() => handleDelete(row.original.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:underline"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                        </button>
                    </div>
                ),
            },
        ],
        []
    );

    return (
        <AppListPage
            title="Todo Creation Rules"
            subtitle="Department ordering policies, scoped assignees & approvers, AND/OR transitions, and inline editable fields."
            headerEndActions={
                <AppButton
                    variant="primary"
                    size="sm"
                    iconOnlyOnMobile
                    title="New Rule"
                    aria-label="New Rule"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={openCreateDrawer}
                >
                    New Rule
                </AppButton>
            }
            filterContent={
                <>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Department
                        </label>
                        <select
                            value={filterDeptId}
                            onChange={(e) => setFilterDeptId(e.target.value)}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Departments</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Trigger Type
                        </label>
                        <select
                            value={filterTrigger}
                            onChange={(e) => setFilterTrigger(e.target.value)}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="">All Triggers</option>
                            <option value="created">On Created</option>
                            <option value="state_change">On Status Change</option>
                            <option value="qty_variance">Order Qty Variance</option>
                            <option value="manual">Manual Trigger</option>
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Rule State
                        </label>
                        <select
                            value={filterActive}
                            onChange={(e) => setFilterActive(e.target.value)}
                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs"
                        >
                            <option value="all">All</option>
                            <option value="active">Active Only</option>
                            <option value="inactive">Paused Only</option>
                        </select>
                    </div>
                </>
            }
            activeFilterChips={activeFilterChips}
            onClearAllFilters={() => {
                setFilterDeptId('');
                setFilterTrigger('');
                setFilterActive('all');
            }}
            data={filteredRules}
            columns={columns}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search rules, department, fields..."
            onRowClick={(rule) => openEditDrawer(rule)}
            emptyMessage="No Todo creation rules yet. Click 'New Rule' to create one."
            summary={{
                leftLabel: 'Total Rules',
                leftValue: filteredRules.length,
                centerLabel: 'Active Rules',
                centerValue: filteredRules.filter((r) => r.is_active).length,
            }}
        >
            {/* Slide-Over Progressive Rule Builder Drawer */}
            {drawerOpen && (
                <div className="fixed inset-0 z-[1400] flex justify-end bg-black/50 backdrop-blur-[2px]">
                    <div className="w-full max-w-2xl bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-800">
                        {/* Drawer Header */}
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <GitBranch className="w-4 h-4 text-indigo-600" />
                                    {form.id ? `Edit Rule #${form.id}` : 'New Todo Creation Rule'}
                                </h2>
                                <p className="text-xs text-slate-500">
                                    Only relevant options appear based on your selections.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDrawerOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Drawer Body */}
                        <form id="todo-rule-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
                            {/* SECTION 1: Trigger & Scope */}
                            <section className="space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                    <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-[11px]">
                                        1
                                    </span>
                                    When Should This Rule Trigger?
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-medium mb-1">Rule Name *</label>
                                        <input
                                            type="text"
                                            required
                                            value={form.name}
                                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                                            placeholder="e.g. Draft Order Quantity Confirmation"
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-medium mb-1">Module / Model</label>
                                        <select
                                            value={form.model_type}
                                            onChange={(e) => setForm({ ...form, model_type: e.target.value })}
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                        >
                                            {modelsMetadata.map((m) => (
                                                <option key={m.model_type} value={m.model_type}>
                                                    {m.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-medium mb-1">Department Policy</label>
                                        <select
                                            value={form.department_id}
                                            onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                        >
                                            <option value="">All Departments</option>
                                            {departments.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Trigger Type Segmented Cards */}
                                <div>
                                    <label className="block text-xs font-medium mb-1.5">Trigger Event</label>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        {(activeModelMeta.triggers || []).map((t) => {
                                            const selected = form.trigger_type === t.value;
                                            return (
                                                <button
                                                    key={t.value}
                                                    type="button"
                                                    onClick={() => setForm({ ...form, trigger_type: t.value })}
                                                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-center transition ${
                                                        selected
                                                            ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                    }`}
                                                >
                                                    {t.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Contextual Trigger Pointer: ONLY shown for state_change */}
                                {form.trigger_type === 'state_change' && (
                                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
                                        <div>
                                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                                From Status (Optional)
                                            </label>
                                            <select
                                                value={form.trigger_pointer?.from_status_id || ''}
                                                onChange={(e) =>
                                                    setForm({
                                                        ...form,
                                                        trigger_pointer: {
                                                            ...form.trigger_pointer,
                                                            from_status_id: e.target.value,
                                                        },
                                                    })
                                                }
                                                className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                                            >
                                                <option value="">Any Status</option>
                                                {(activeModelMeta.statuses || []).map((s) => (
                                                    <option key={s.id} value={s.id}>
                                                        {s.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                                When Status Becomes *
                                            </label>
                                            <select
                                                required
                                                value={form.trigger_pointer?.to_status_id || ''}
                                                onChange={(e) =>
                                                    setForm({
                                                        ...form,
                                                        trigger_pointer: {
                                                            ...form.trigger_pointer,
                                                            to_status_id: e.target.value,
                                                        },
                                                    })
                                                }
                                                className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                                            >
                                                <option value="">Select Trigger Status...</option>
                                                {(activeModelMeta.statuses || []).map((s) => (
                                                    <option key={s.id} value={s.id}>
                                                        {s.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {/* Contextual Trigger Pointer: ONLY shown for qty_variance */}
                                {form.trigger_type === 'qty_variance' && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/70 p-3">
                                        <div>
                                            <label className="block text-[11px] font-semibold text-amber-900 dark:text-amber-200 mb-1">
                                                Compare Order Qty Against
                                            </label>
                                            <select
                                                value={form.trigger_pointer?.compare_field || 'approved_qty'}
                                                onChange={(e) =>
                                                    setForm({
                                                        ...form,
                                                        trigger_pointer: {
                                                            ...form.trigger_pointer,
                                                            compare_field: e.target.value,
                                                        },
                                                    })
                                                }
                                                className="w-full h-8 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 text-xs"
                                            >
                                                <option value="approved_qty">Approved Qty</option>
                                                <option value="confirmed_qty">Confirmed Qty</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-amber-900 dark:text-amber-200 mb-1">
                                                Condition Variable
                                            </label>
                                            <select
                                                value={form.trigger_pointer?.operator || 'neq'}
                                                onChange={(e) =>
                                                    setForm({
                                                        ...form,
                                                        trigger_pointer: {
                                                            ...form.trigger_pointer,
                                                            operator: e.target.value,
                                                        },
                                                    })
                                                }
                                                className="w-full h-8 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2 text-xs"
                                            >
                                                <option value="neq">Order Qty ≠ Compare Qty (Less or Greater)</option>
                                                <option value="lt">Order Qty &lt; Compare Qty (Less Than)</option>
                                                <option value="gt">Order Qty &gt; Compare Qty (Greater Than)</option>
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </section>

                            {/* SECTION 2: Assignee & SLA */}
                            <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                        <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-[11px]">
                                            2
                                        </span>
                                        Who Handles This Todo &amp; SLA?
                                    </div>
                                    {assigneePreview && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                                            <Users className="w-3 h-3" />
                                            {assigneePreview.count} matched
                                        </span>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-medium mb-1">Todo Category</label>
                                        <select
                                            value={form.todo_category_id}
                                            onChange={(e) =>
                                                setForm({ ...form, todo_category_id: e.target.value, todo_due_time_id: '' })
                                            }
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                        >
                                            <option value="">Default Category</option>
                                            {categories.map((c) => (
                                                <option key={c.id} value={c.id}>
                                                    {c.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium mb-1">Due Time SLA</label>
                                        <select
                                            value={form.todo_due_time_id}
                                            onChange={(e) => setForm({ ...form, todo_due_time_id: e.target.value })}
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                        >
                                            <option value="">Default SLA</option>
                                            {filteredDueTimes.map((dt) => (
                                                <option key={dt.id} value={dt.id}>
                                                    {dt.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-xs font-medium">Task Title Template (Optional)</label>
                                        <div className="flex items-center gap-1 text-[10px]">
                                            {['{order_number}', '{rule}'].map((tok) => (
                                                <button
                                                    key={tok}
                                                    type="button"
                                                    onClick={() =>
                                                        setForm({
                                                            ...form,
                                                            task_title_template: `${form.task_title_template}${form.task_title_template ? ' ' : ''}${tok}`,
                                                        })
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-indigo-600 hover:bg-indigo-50"
                                                >
                                                    +{tok}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <input
                                        type="text"
                                        value={form.task_title_template}
                                        onChange={(e) => setForm({ ...form, task_title_template: e.target.value })}
                                        placeholder="e.g. Confirm Qty for {order_number}"
                                        className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                                    />
                                </div>

                                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                                    <div className="grid grid-cols-4 gap-1.5">
                                        {SCOPE_TYPES.map((st) => (
                                            <button
                                                key={st.value}
                                                type="button"
                                                onClick={() =>
                                                    setForm({ ...form, assignee_scope_type: st.value, assignee_scope_ids: [] })
                                                }
                                                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition ${
                                                    form.assignee_scope_type === st.value
                                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                }`}
                                            >
                                                {st.label}
                                            </button>
                                        ))}
                                    </div>

                                    <ScopePicker
                                        scopeType={form.assignee_scope_type}
                                        options={getScopeOptions(form.assignee_scope_type)}
                                        selectedIds={form.assignee_scope_ids}
                                        onToggle={(id) => toggleMultiId('assignee_scope_ids', id)}
                                    />
                                </div>

                                {/* Contextual AND/OR Logic: ONLY shown when multiple assignees are possible */}
                                {showCompletionLogic && (
                                    <div className="grid grid-cols-2 gap-2">
                                        {[
                                            {
                                                value: 'and',
                                                title: 'AND Logic',
                                                desc: 'All generated Todos must close before transitioning',
                                            },
                                            {
                                                value: 'or',
                                                title: 'OR Logic',
                                                desc: 'Any one Todo closing immediately completes the step',
                                            },
                                        ].map((opt) => (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => setForm({ ...form, completion_logic: opt.value })}
                                                className={`p-3 rounded-xl border text-left transition ${
                                                    form.completion_logic === opt.value
                                                        ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40'
                                                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                }`}
                                            >
                                                <div className="text-xs font-bold text-slate-900 dark:text-white">
                                                    {opt.title}
                                                </div>
                                                <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </section>

                            {/* SECTION 3: Editable Fields & Approval Policy */}
                            <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                    <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-[11px]">
                                        3
                                    </span>
                                    Editable Fields &amp; Approval Policy
                                </div>

                                {/* Progressive Toggle: Editable Fields */}
                                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                                            <Sliders className="w-4 h-4 text-indigo-500" />
                                            Allow resolver to edit fields on the Order Detail page
                                        </span>
                                        <input
                                            type="checkbox"
                                            checked={form.enable_editable_fields}
                                            onChange={(e) =>
                                                setForm({ ...form, enable_editable_fields: e.target.checked })
                                            }
                                            className="rounded border-slate-300 text-indigo-600"
                                        />
                                    </label>

                                    {form.enable_editable_fields && (
                                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                                            {(activeModelMeta.editable_fields || []).map((f) => {
                                                const checked = (form.editable_fields || []).includes(f.key);
                                                return (
                                                    <button
                                                        key={f.key}
                                                        type="button"
                                                        onClick={() => toggleEditableField(f.key)}
                                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                                                            checked
                                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                                        }`}
                                                    >
                                                        {f.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* Approval Mode Segmented Cards */}
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setForm({ ...form, allow_skip_approval: true })}
                                        className={`p-3 rounded-xl border text-left transition ${
                                            form.allow_skip_approval
                                                ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                                                : 'border-slate-200 dark:border-slate-700'
                                        }`}
                                    >
                                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                                            Allow Skip Approval
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                            Default checked; resolver can uncheck to inform &amp; request approver
                                        </div>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setForm({ ...form, allow_skip_approval: false })}
                                        className={`p-3 rounded-xl border text-left transition ${
                                            !form.allow_skip_approval
                                                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                                                : 'border-slate-200 dark:border-slate-700'
                                        }`}
                                    >
                                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                                            Approval Required
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                            Edits &amp; closure always go to the designated approver first
                                        </div>
                                    </button>
                                </div>

                                {/* Approver Scope */}
                                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                            <ShieldCheck className="w-4 h-4" />
                                            Designated Approver Scope
                                        </span>
                                        {approverPreview && (
                                            <span className="text-[11px] font-semibold text-emerald-600">
                                                {approverPreview.count} matched
                                            </span>
                                        )}
                                    </div>
                                    <select
                                        value={form.approver_scope_type}
                                        onChange={(e) =>
                                            setForm({ ...form, approver_scope_type: e.target.value, approver_scope_ids: [] })
                                        }
                                        className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                    >
                                        <option value="">Default (Task Requester / Department)</option>
                                        {SCOPE_TYPES.map((st) => (
                                            <option key={st.value} value={st.value}>
                                                By {st.label}
                                            </option>
                                        ))}
                                    </select>

                                    {form.approver_scope_type && (
                                        <ScopePicker
                                            scopeType={form.approver_scope_type}
                                            options={getScopeOptions(form.approver_scope_type)}
                                            selectedIds={form.approver_scope_ids}
                                            onToggle={(id) => toggleMultiId('approver_scope_ids', id)}
                                            accent="emerald"
                                        />
                                    )}
                                </div>
                            </section>

                            {/* SECTION 4: Outcome */}
                            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                    <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-[11px]">
                                        4
                                    </span>
                                    After Completion
                                </div>

                                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                            Automatically advance {activeModelMeta.label || 'Order'} status when done
                                        </span>
                                        <input
                                            type="checkbox"
                                            checked={form.auto_transition}
                                            onChange={(e) => setForm({ ...form, auto_transition: e.target.checked })}
                                            className="rounded border-slate-300 text-indigo-600"
                                        />
                                    </label>

                                    {form.auto_transition && (
                                        <select
                                            value={form.target_status_id}
                                            onChange={(e) => setForm({ ...form, target_status_id: e.target.value })}
                                            className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs"
                                        >
                                            <option value="">Select Target Status...</option>
                                            {(activeModelMeta.statuses || []).map((s) => (
                                                <option key={s.id} value={s.id}>
                                                    {s.name}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>

                                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={form.is_active}
                                        onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                                        className="rounded border-slate-300 text-emerald-600"
                                    />
                                    <span>Rule is Active</span>
                                </label>

                                {/* Live Plain-English Summary */}
                                <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-3 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
                                    <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                                    <span>{liveSummary}</span>
                                </div>
                            </section>
                        </form>

                        {/* Drawer Footer */}
                        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex items-center justify-end gap-2 shrink-0">
                            <AppButton variant="outline" size="md" onClick={() => setDrawerOpen(false)}>
                                Cancel
                            </AppButton>
                            <AppButton
                                type="submit"
                                form="todo-rule-form"
                                variant="primary"
                                size="md"
                                disabled={saving}
                                leftIcon={<CheckCircle2 className="w-4 h-4" />}
                            >
                                {saving ? 'Saving...' : form.id ? 'Update Rule' : 'Save Rule'}
                            </AppButton>
                        </div>
                    </div>
                </div>
            )}
        </AppListPage>
    );
}
