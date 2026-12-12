import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { AppListPage } from '../../components/Business/AppListPage';
import GroupModal from './Components/GroupModal';
import TemplateModal from './Components/TemplateModal';
import AssignmentModal from './Components/AssignmentModal';
import TemplateAssignmentDetailsModal from './Components/TemplateAssignmentDetailsModal';

function StatusFilter({ label, value, onChange }) {
    const options = [
        { value: 'all', label: 'All' },
        { value: 'active', label: 'Active' },
        { value: 'disabled', label: 'Disabled' },
    ];

    return (
        <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800" role="group" aria-label={label}>
                {options.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={value === option.value}
                        onClick={() => onChange(option.value)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${value === option.value
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function getAppTodayDate() {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Rangoon',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

export default function Templates({
    groups,
    allGroups = [],
    departments = [],
    templates = [],
    templateEmployees = [],
    users = [],
    canAssignTemplates = false,
    filters = {},
}) {
    const { auth = {}, flash = {}, errors = {} } = usePage().props;
    const canManage = auth?.can?.kpiManageTemplates ?? false;
    const pageError = errors?.groupDelete || errors?.groupRuleType;

    useEffect(() => {
        if (flash?.message) toast.success(flash.message, { id: 'kpi-templates-success' });
    }, [flash?.message]);

    useEffect(() => {
        if (pageError) toast.error(String(pageError), { id: 'kpi-templates-error' });
    }, [pageError]);

    const [activeTab, setActiveTab] = useState('groups');
    const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
    const [editingGroup, setEditingGroup] = useState(null);
    const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState(null);
    const [assigningTemplate, setAssigningTemplate] = useState(null);
    const [editingAssignment, setEditingAssignment] = useState(null);
    const [assignmentDetails, setAssignmentDetails] = useState(null);
    const [employeeFilter, setEmployeeFilter] = useState(filters.templateEmployeeFilter || '');
    const [groupSearchTerm, setGroupSearchTerm] = useState(filters.groupSearchTerm || '');
    const [templateSearchTerm, setTemplateSearchTerm] = useState('');
    const [currentTemplatePage, setCurrentTemplatePage] = useState(1);
    const groupSearchDebounce = useRef(null);
    const PAGE_SIZE = 6;
    const groupStatusFilter = filters.groupStatusFilter || 'all';
    const templateStatusFilter = filters.templateStatusFilter || 'all';

    useEffect(() => () => window.clearTimeout(groupSearchDebounce.current), []);

    useEffect(() => {
        setCurrentTemplatePage(1);
    }, [templateSearchTerm, employeeFilter, templateStatusFilter]);

    const resolveUrl = (name, id = null) => {
        if (typeof window !== 'undefined' && typeof window.route === 'function') {
            return id ? window.route(name, id) : window.route(name);
        }
        if (name === 'kpi.groups.destroy') return `/kpi/groups/${id}`;
        if (name === 'kpi.templates.destroy') return `/kpi/templates/${id}`;
        return '/kpi/templates';
    };

    const navigateWithFilters = (nextFilters = {}) => {
        router.get(
            resolveUrl('kpi.templates'),
            {
                templateEmployeeFilter: employeeFilter,
                groupSearchTerm,
                groupStatusFilter,
                templateStatusFilter,
                groupsPage: 1,
                ...nextFilters,
            },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    };

    const handleSearchChange = (value) => {
        if (activeTab === 'templates') {
            setCurrentTemplatePage(1);
            setTemplateSearchTerm(value);
            return;
        }

        setGroupSearchTerm(value);
        window.clearTimeout(groupSearchDebounce.current);
        groupSearchDebounce.current = window.setTimeout(() => {
            navigateWithFilters({ groupSearchTerm: value });
        }, 300);
    };

    const handleFilterChange = (event) => {
        const value = event.target.value;
        setEmployeeFilter(value);
        navigateWithFilters({ templateEmployeeFilter: value });
    };

    const handleDeleteGroup = (group) => {
        if (confirm(`Delete KPI group "${group.name}"?`)) {
            router.delete(resolveUrl('kpi.groups.destroy', group.id), { preserveScroll: true });
        }
    };

    const handleDeleteTemplate = (template) => {
        if (confirm(`Delete task template "${template.title}"?`)) {
            router.delete(resolveUrl('kpi.templates.destroy', template.id), { preserveScroll: true });
        }
    };

    const openCreateGroup = () => {
        setEditingGroup(null);
        setIsGroupModalOpen(true);
    };

    const openCreateTemplate = () => {
        setEditingTemplate(null);
        setIsTemplateModalOpen(true);
    };

    const openAssignmentDetails = (template, assignment) => {
        setAssignmentDetails({ template, assignment });
    };

    const editAssignmentFromDetails = () => {
        if (!assignmentDetails) return;

        setEditingAssignment({
            ...assignmentDetails.assignment,
            template: assignmentDetails.template,
            calendar_control: assignmentDetails.assignment.calendar_control || null,
        });
        setAssigningTemplate(null);
        setAssignmentDetails(null);
    };

    const filteredTemplates = useMemo(() => {
        const term = templateSearchTerm.trim().toLowerCase();
        if (!term) return templates;

        return templates.filter((template) => (
            (template.title || '').toLowerCase().includes(term)
            || (template.group?.name || '').toLowerCase().includes(term)
            || (template.description || '').toLowerCase().includes(term)
        ));
    }, [templates, templateSearchTerm]);

    const totalTemplatePages = Math.max(1, Math.ceil(filteredTemplates.length / PAGE_SIZE));
    const paginatedTemplates = useMemo(() => {
        const start = (currentTemplatePage - 1) * PAGE_SIZE;
        return filteredTemplates.slice(start, start + PAGE_SIZE);
    }, [filteredTemplates, currentTemplatePage]);

    const groupColumns = useMemo(() => {
        const columns = [
            {
                accessorKey: 'name',
                header: 'Group',
                cell: ({ row }) => (
                    <div className="min-w-[180px] max-w-sm">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.original.name}</div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{row.original.code || 'No code'}</div>
                        <div className="mt-2 whitespace-normal text-xs text-slate-600 dark:text-slate-300">{row.original.description || 'No description'}</div>
                    </div>
                ),
            },
            {
                accessorFn: (group) => group.department?.name || 'All departments',
                id: 'department',
                header: 'Department',
                cell: ({ getValue }) => getValue(),
            },
            {
                accessorKey: 'task_templates_count',
                header: 'Templates',
                cell: ({ getValue }) => <span className="tabular-nums">{getValue() ?? 0}</span>,
            },
            {
                accessorKey: 'rule_type',
                header: 'Rule',
                cell: ({ row }) => {
                    const group = row.original;
                    return (
                        <div className="min-w-[130px] capitalize">
                            <div>{group.rule_type?.replace(/_/g, ' ') || 'Not set'}</div>
                            {group.rule_type === 'pass_percentage' && <div className="mt-1 text-xs text-slate-500">Target {group.target_percentage !== null ? `${Number(group.target_percentage).toFixed(2)}%` : '—'}</div>}
                            {group.rule_type === 'fail_count' && <div className="mt-1 text-xs text-slate-500">Max {group.max_fail_count ?? '—'} fail(s)</div>}
                            {group.rule_type === 'spend_cost_lte' && <div className="mt-1 text-xs text-slate-500">Max {group.max_cost_amount !== null ? Number(group.max_cost_amount).toFixed(2) : '—'}</div>}
                        </div>
                    );
                },
            },
            {
                accessorKey: 'is_active',
                header: 'Status',
                cell: ({ getValue }) => {
                    const isActive = Boolean(getValue());
                    return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${isActive ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}>{isActive ? 'Active' : 'Inactive'}</span>;
                },
            },
        ];

        if (canManage) {
            columns.push({
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex justify-end gap-2 whitespace-nowrap">
                        <button type="button" onClick={() => { setEditingGroup(row.original); setIsGroupModalOpen(true); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Edit</button>
                        <button type="button" onClick={() => handleDeleteGroup(row.original)} className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:text-rose-300 dark:hover:bg-slate-800">Delete</button>
                    </div>
                ),
            });
        }

        return columns;
    }, [canManage]);

    const templateColumns = useMemo(() => {
        const columns = [
            {
                accessorKey: 'title',
                header: 'Template',
                cell: ({ row }) => (
                    <div className="min-w-[180px] max-w-sm whitespace-normal">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.original.title}</div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{row.original.description || 'No description'}</div>
                    </div>
                ),
            },
            {
                accessorFn: (template) => template.group?.name || '—',
                id: 'group',
                header: 'Group',
                cell: ({ getValue }) => getValue(),
            },
            {
                accessorFn: (template) => (template.task_assignments || []).map((assignment) => assignment.user?.name || 'Unknown user').join(', '),
                id: 'assigned_users',
                header: 'Assigned User',
                enableSorting: false,
                cell: ({ row }) => {
                    const template = row.original;
                    if (!template.task_assignments?.length) return <span className="text-slate-400">Unassigned</span>;
                    const today = getAppTodayDate();
                    return (
                        <div className="flex max-w-sm flex-wrap gap-1.5">
                            {template.task_assignments.map((assignment) => {
                                const endDate = assignment.ends_on ? String(assignment.ends_on).slice(0, 10) : '';
                                const expiresTodayOrEarlier = Boolean(endDate && endDate <= today);
                                const isExpired = Boolean(endDate && endDate < today);
                                const title = expiresTodayOrEarlier
                                    ? `${isExpired ? 'Assignment expired' : 'Assignment expires today'}${endDate ? ` (${endDate})` : ''}. View assignment details.`
                                    : `View assignment details for ${assignment.user?.name || 'this user'}`;

                                return (
                                    <button
                                        key={assignment.id}
                                        type="button"
                                        onClick={() => openAssignmentDetails(template, assignment)}
                                        aria-haspopup="dialog"
                                        title={title}
                                        className={`inline-flex rounded-lg border px-2.5 py-1 text-left text-xs font-medium transition ${expiresTodayOrEarlier
                                            ? 'border-rose-400 bg-rose-50 text-rose-800 hover:border-rose-500 hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70'
                                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300'
                                            }`}
                                    >
                                        {assignment.user?.name || 'Unknown user'}
                                    </button>
                                );
                            })}
                        </div>
                    );
                },
            },
            {
                accessorKey: 'frequency',
                header: 'Frequency',
                cell: ({ getValue }) => getValue() === 'on_demand'
                    ? <span className="inline-flex rounded-lg border border-purple-200 bg-purple-50 px-2 py-0.5 text-xs font-bold text-purple-700 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300">⚡ On-Demand</span>
                    : <span className="capitalize">{String(getValue() || '—').replace(/_/g, ' ')}</span>,
            },
            {
                accessorKey: 'is_active',
                header: 'Status',
                cell: ({ row }) => {
                    const template = row.original;
                    const isActive = Boolean(template.is_active);
                    const className = `rounded-full border px-2.5 py-1 text-xs font-bold shadow-sm ${isActive ? 'border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'border-rose-300 bg-rose-100 text-rose-800 hover:bg-rose-200 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'}`;
                    return canManage
                        ? <button type="button" onClick={() => { setEditingTemplate(template); setIsTemplateModalOpen(true); }} title="Click to edit status" className={className}>{isActive ? '● Active' : '○ Inactive'}</button>
                        : <span className={className}>{isActive ? '● Active' : '○ Inactive'}</span>;
                },
            },
        ];

        if (canManage || canAssignTemplates) {
            columns.push({
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const template = row.original;
                    return (
                        <div className="flex justify-end gap-2 whitespace-nowrap">
                            {canAssignTemplates && (
                                <button type="button" onClick={() => setAssigningTemplate(template)} disabled={!template.is_active} title={template.is_active ? 'Assign this template to an employee' : 'Enable this template before assigning it'} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400">Assign</button>
                            )}
                            {canManage && (
                                <>
                                    <button type="button" onClick={() => { setEditingTemplate(template); setIsTemplateModalOpen(true); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Edit</button>
                                    <button type="button" onClick={() => handleDeleteTemplate(template)} className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:text-rose-300 dark:hover:bg-slate-800">Delete</button>
                                </>
                            )}
                        </div>
                    );
                },
            });
        }

        return columns;
    }, [canManage, canAssignTemplates]);

    const activeFilterChips = [];
    if (activeTab === 'groups' && groupStatusFilter !== 'all') {
        activeFilterChips.push({
            key: 'group-status',
            label: `Group status: ${groupStatusFilter === 'disabled' ? 'Disabled' : 'Active'}`,
            onRemove: () => navigateWithFilters({ groupStatusFilter: 'all' }),
        });
    }
    if (activeTab === 'groups' && groupSearchTerm.trim()) {
        activeFilterChips.push({
            key: 'group-search',
            label: `Group search: ${groupSearchTerm.trim()}`,
            onRemove: () => {
                setGroupSearchTerm('');
                navigateWithFilters({ groupSearchTerm: '' });
            },
        });
    }
    if (activeTab === 'templates') {
        if (templateStatusFilter !== 'all') {
            activeFilterChips.push({
                key: 'template-status',
                label: `Template status: ${templateStatusFilter === 'disabled' ? 'Disabled' : 'Active'}`,
                onRemove: () => navigateWithFilters({ templateStatusFilter: 'all' }),
            });
        }
        if (employeeFilter) {
            const employee = templateEmployees.find((item) => String(item.id) === String(employeeFilter));
            activeFilterChips.push({
                key: 'assigned-employee',
                label: `Assigned to: ${employee?.name || 'Selected employee'}`,
                onRemove: () => {
                    setEmployeeFilter('');
                    navigateWithFilters({ templateEmployeeFilter: '' });
                },
            });
        }
    }

    const filterContent = (
        <>
            {activeTab === 'templates' && (
                <div>
                    <label htmlFor="template-employee-filter" className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Assigned employee</label>
                    <select id="template-employee-filter" value={employeeFilter} onChange={handleFilterChange} className="w-full rounded-lg border-slate-300 bg-white text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                        <option value="">All assigned employees</option>
                        {templateEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                    </select>
                </div>
            )}
            <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">{activeTab === 'groups' ? 'Group status' : 'Template status'}</p>
                <StatusFilter
                    label={activeTab === 'groups' ? 'Group status' : 'Template status'}
                    value={activeTab === 'groups' ? groupStatusFilter : templateStatusFilter}
                    onChange={(value) => navigateWithFilters(activeTab === 'groups' ? { groupStatusFilter: value } : { templateStatusFilter: value })}
                />
            </div>
        </>
    );

    const clearActiveFilters = () => {
        if (activeTab === 'groups') {
            setGroupSearchTerm('');
            navigateWithFilters({ groupStatusFilter: 'all', groupSearchTerm: '' });
            return;
        }
        setEmployeeFilter('');
        navigateWithFilters({ templateEmployeeFilter: '', templateStatusFilter: 'all' });
    };

    const tableData = activeTab === 'groups' ? (groups?.data || []) : paginatedTemplates;
    const tableColumns = activeTab === 'groups' ? groupColumns : templateColumns;
    const pagination = activeTab === 'groups'
        ? (groups?.total > groups?.per_page ? { currentPage: groups.current_page, perPage: groups.per_page, total: groups.total } : undefined)
        : (filteredTemplates.length > PAGE_SIZE ? { currentPage: currentTemplatePage, perPage: PAGE_SIZE, total: filteredTemplates.length } : undefined);

    const handlePageChange = (page) => {
        if (activeTab === 'groups') {
            navigateWithFilters({ groupsPage: page });
            return;
        }
        setCurrentTemplatePage(Math.min(totalTemplatePages, Math.max(1, page)));
    };

    return (
        <AppListPage
            title="Task Templates & Groups"
            pageTitle="KPI Task Templates & Groups"
            subtitle="Organize KPI task templates into groups and set target performance rules."
            showRefresh={false}
            headerActions={canManage ? (
                <>
                    <button type="button" onClick={() => { setEditingGroup(null); setIsGroupModalOpen(true); }} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                        <span aria-hidden="true">+</span> Create Group
                    </button>
                    <button type="button" onClick={openCreateTemplate} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200">
                        <span aria-hidden="true">+</span> Create Template
                    </button>
                </>
            ) : null}
            filterContent={filterContent}
            activeFilterChips={activeFilterChips}
            onClearAllFilters={clearActiveFilters}
            data={tableData}
            columns={tableColumns}
            searchValue={activeTab === 'groups' ? groupSearchTerm : templateSearchTerm}
            onSearchChange={handleSearchChange}
            searchPlaceholder={activeTab === 'groups' ? 'Search groups by name, code, or department...' : 'Search templates by title, group, or description...'}
            emptyMessage={activeTab === 'groups'
                ? (groupSearchTerm.trim() ? 'No groups match your search.' : 'No KPI groups yet.')
                : 'No task templates match your search.'}
            pagination={pagination}
            onPageChange={handlePageChange}
            summary={{
                leftLabel: activeTab === 'groups' ? 'Groups shown' : 'Templates shown',
                leftValue: tableData.length,
                centerLabel: activeTab === 'groups' ? 'Total matching groups' : 'Total matching templates',
                centerValue: activeTab === 'groups' ? (groups?.total || 0) : filteredTemplates.length,
            }}
            beforeTable={(
                <div className="mb-4 flex justify-start">
                    <div className="inline-flex rounded-full border border-stone-200 bg-stone-200/70 p-1 dark:border-slate-800 dark:bg-slate-800/80" role="tablist" aria-label="KPI configuration lists">
                        <button type="button" role="tab" aria-selected={activeTab === 'groups'} onClick={() => setActiveTab('groups')} className={`rounded-full px-4 py-2 text-sm font-medium transition ${activeTab === 'groups' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'}`}>
                            KPI Groups
                        </button>
                        <button type="button" role="tab" aria-selected={activeTab === 'templates'} onClick={() => setActiveTab('templates')} className={`rounded-full px-4 py-2 text-sm font-medium transition ${activeTab === 'templates' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'}`}>
                            Task Templates
                        </button>
                    </div>
                </div>
            )}
            afterTable={(
                <>
                    <GroupModal isOpen={isGroupModalOpen} onClose={() => setIsGroupModalOpen(false)} editingGroup={editingGroup} departments={departments} />
                    <TemplateModal isOpen={isTemplateModalOpen} onClose={() => setIsTemplateModalOpen(false)} editingTemplate={editingTemplate} allGroups={allGroups} />
                    <TemplateAssignmentDetailsModal
                        template={assignmentDetails?.template}
                        assignment={assignmentDetails?.assignment}
                        canEdit={canAssignTemplates}
                        onClose={() => setAssignmentDetails(null)}
                        onEdit={editAssignmentFromDetails}
                    />
                    <AssignmentModal
                        isOpen={Boolean(assigningTemplate || editingAssignment)}
                        onClose={() => { setAssigningTemplate(null); setEditingAssignment(null); }}
                        editingAssignment={editingAssignment}
                        fixedTemplate={assigningTemplate}
                        templates={templates}
                        users={users}
                        departments={departments}
                    />
                </>
            )}
        />
    );
}
