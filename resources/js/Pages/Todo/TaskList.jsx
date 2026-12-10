import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Head, useForm, router, usePage } from '@inertiajs/react';
import TodoLayout from '../../Layouts/TodoLayout';
import CreateTaskModal from './Components/CreateTaskModal';
import TaskDetailModal from './Components/TaskDetailModal';
import CalendarMonthSelector from './Components/CalendarMonthSelector';

export default function TaskList({
    todoLists = [],
    archivedTasks = [],
    dueTimes = [],
    formattedDueTimes = [],
    statuses = [],
    branches = [],
    departments = [],
    categories = [],
    itAdminDepartments = [],
    users = [],
    calendarTasks = {},
    monthsWithTasks = [],
    userBranchId = null,
    userDepartmentId = null,
    filters = {},
}) {
    const { flash = {}, auth = {} } = usePage().props;
    const user = auth?.user;

    // View state
    const [viewMode, setViewMode] = useState(filters.viewMode || 'calendar'); // 'calendar' or 'list'
    const [viewStyle, setViewStyle] = useState(filters.viewStyle || 'card'); // 'card' or 'table'
    const [activeTab, setActiveTab] = useState('active'); // 'active' or 'archived'
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
    const filterDropdownRef = useRef(null);
    const [nowMs, setNowMs] = useState(() => Date.now());

    // Live 1-second ticker for Today's Due Tasks countdown (HH:MM:SS)
    useEffect(() => {
        const timer = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    // Close filter dropdown on outside click
    useEffect(() => {
        if (!isFilterModalOpen) return;
        const handleClickOutside = (e) => {
            if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target)) {
                setIsFilterModalOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isFilterModalOpen]);

    // Auto open Create Task modal if URL contains ?createTask=1
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get('createTask') === '1' || params.get('openModal') === '1') {
            setIsCreateModalOpen(true);
            const url = new URL(window.location.href);
            url.searchParams.delete('createTask');
            url.searchParams.delete('openModal');
            window.history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''));
        }
    }, []);

    // Filters state
    const [filterBranchId, setFilterBranchId] = useState(filters.filterBranchId || '');
    const [filterDepartmentId, setFilterDepartmentId] = useState(filters.filterDepartmentId || '');
    const [selectedStatusIds, setSelectedStatusIds] = useState(filters.selectedStatusIds || []);
    const [sortBy, setSortBy] = useState(filters.sortBy || 'due_date');
    const [selectedMonth, setSelectedMonth] = useState(filters.selectedMonth || new Date().toISOString().slice(0, 7));
    const [searchTerm, setSearchTerm] = useState('');

    // Modals state
    const [dayModalData, setDayModalData] = useState(null); // { date, categoryId, categoryName, tasks }
    const [commentsTask, setCommentsTask] = useState(null); // task object for comments drawer
    const [selectedTaskDetail, setSelectedTaskDetail] = useState(null); // task object for detailed view modal
    const openTaskDetail = (task) => {
        if (task?.reference_detail_url && !task?.closed_at) {
            router.visit(task.reference_detail_url);
            return;
        }
        setSelectedTaskDetail(task);
    };
    const [commentText, setCommentText] = useState('');
    const [copiedTaskId, setCopiedTaskId] = useState(null);
    const hasAutoOpenedTaskRef = useRef(false);

    // Form state for creating task
    const { data: formData, setData: setFormData, post: postTask, processing: taskProcessing, reset: resetTaskForm, errors: formErrors } = useForm({
        selectedDueTimeId: '',
        task: '',
        assignedUserId: '',
        requestedByBranchId: userBranchId ? String(userBranchId) : '',
        dueDate: '',
    });

    // ESC key listener to exit modals (Task Detail view takes top priority)
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (selectedTaskDetail) {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedTaskDetail(null);
                } else if (commentsTask) {
                    e.preventDefault();
                    e.stopPropagation();
                    setCommentsTask(null);
                } else if (dayModalData) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDayModalData(null);
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [selectedTaskDetail, commentsTask, dayModalData]);

    // Sync open detail modal and comments drawer with fresh props data
    useEffect(() => {
        const allTasks = [...todoLists, ...archivedTasks];

        if (selectedTaskDetail) {
            const fresh = allTasks.find((t) => t.id === selectedTaskDetail.id);
            if (fresh) {
                setSelectedTaskDetail(fresh);
            }
        }

        if (commentsTask) {
            const fresh = allTasks.find((t) => t.id === commentsTask.id);
            if (fresh) {
                setCommentsTask(fresh);
            }
        }

        if (typeof window !== 'undefined' && !hasAutoOpenedTaskRef.current && !selectedTaskDetail && !commentsTask) {
            const urlParams = new URLSearchParams(window.location.search);
            const taskIdParam = urlParams.get('task_id');
            if (taskIdParam) {
                const found = allTasks.find((t) => String(t.id) === String(taskIdParam));
                if (found) {
                    hasAutoOpenedTaskRef.current = true;
                    setSelectedTaskDetail(found);
                }
            }
        }
    }, [todoLists, archivedTasks]);

    // Realtime background sync interval for live updates across calendar, list, and detail view
    useEffect(() => {
        const interval = setInterval(() => {
            router.reload({
                only: ['todoLists', 'archivedTasks'],
                preserveScroll: true,
                preserveState: true,
            });
        }, 4000);

        return () => clearInterval(interval);
    }, []);

    // Helper: Refresh page query with current filter state
    const applyFilters = (overrides = {}) => {
        const query = {
            filterBranchId: overrides.filterBranchId !== undefined ? overrides.filterBranchId : filterBranchId,
            filterDepartmentId: overrides.filterDepartmentId !== undefined ? overrides.filterDepartmentId : filterDepartmentId,
            selectedStatusIds: (overrides.selectedStatusIds !== undefined ? overrides.selectedStatusIds : selectedStatusIds).join(','),
            sortBy: overrides.sortBy !== undefined ? overrides.sortBy : sortBy,
            selectedMonth: overrides.selectedMonth !== undefined ? overrides.selectedMonth : selectedMonth,
            viewMode: overrides.viewMode !== undefined ? overrides.viewMode : viewMode,
            viewStyle: overrides.viewStyle !== undefined ? overrides.viewStyle : viewStyle,
        };

        router.get('/todo/list', query, { preserveState: true, preserveScroll: true, replace: true });
    };

    const handleBranchFilterChange = (e) => {
        const val = e.target.value;
        setFilterBranchId(val);
        applyFilters({ filterBranchId: val });
    };

    const handleDepartmentFilterChange = (e) => {
        const val = e.target.value;
        setFilterDepartmentId(val);
        applyFilters({ filterDepartmentId: val });
    };

    const handleSortChange = (e) => {
        const val = e.target.value;
        setSortBy(val);
        applyFilters({ sortBy: val });
    };

    const handleMonthChange = (valOrEvent) => {
        const val = typeof valOrEvent === 'string' ? valOrEvent : valOrEvent?.target?.value;
        if (!val) return;
        setSelectedMonth(val);
        applyFilters({ selectedMonth: val });
    };

    const handlePrevMonth = () => {
        const [y, m] = selectedMonth.split('-').map(Number);
        const prev = new Date(y, m - 2, 1);
        const val = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
        setSelectedMonth(val);
        applyFilters({ selectedMonth: val });
    };

    const handleNextMonth = () => {
        const [y, m] = selectedMonth.split('-').map(Number);
        const next = new Date(y, m, 1);
        const val = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
        setSelectedMonth(val);
        applyFilters({ selectedMonth: val });
    };

    const handleTodayMonth = () => {
        const today = new Date();
        const val = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
        setSelectedMonth(val);
        applyFilters({ selectedMonth: val });
    };

    const handleStatusToggle = (statusId) => {
        const numId = Number(statusId);
        let next;
        if (selectedStatusIds.includes(numId)) {
            next = selectedStatusIds.filter((id) => id !== numId);
        } else {
            next = [...selectedStatusIds, numId];
        }
        setSelectedStatusIds(next);
        applyFilters({ selectedStatusIds: next });
    };

    const handleClearFilters = () => {
        setFilterBranchId('');
        setFilterDepartmentId('');
        setSelectedStatusIds([]);
        setSortBy('due_date');
        setSearchTerm('');
        router.get('/todo/list', {}, { preserveState: true, preserveScroll: true, replace: true });
    };

    // Calculate due date based on selected due time
    const handleDueTimeChange = (e) => {
        const dueTimeId = e.target.value;

        const found = dueTimes.find((dt) => String(dt.id) === String(dueTimeId));
        if (found && found.duration !== null && found.duration !== undefined && found.duration !== '') {
            const calculated = new Date(Date.now() + Number(found.duration) * 60 * 60 * 1000);
            const isoLocal = new Date(calculated.getTime() - calculated.getTimezoneOffset() * 60000)
                .toISOString()
                .slice(0, 16);
            setFormData((prev) => ({ ...prev, selectedDueTimeId: dueTimeId, dueDate: isoLocal }));
        } else {
            setFormData((prev) => ({ ...prev, selectedDueTimeId: dueTimeId, dueDate: '' }));
        }
    };

    // Submit new task
    const handleCreateTaskSubmit = (e) => {
        e.preventDefault();
        postTask('/todo/tasks', {
            preserveScroll: true,
            onSuccess: () => {
                resetTaskForm();
            },
        });
    };

    // Actions on task
    const handleCloseTask = (taskId) => {
        router.patch(`/todo/tasks/${taskId}/close`, {}, {
            preserveScroll: true,
            onSuccess: () => {
                if (selectedTaskDetail && selectedTaskDetail.id === taskId) {
                    setSelectedTaskDetail(null);
                }
            },
        });
    };

    // React Confirmation Modal State
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        confirmText: 'Confirm',
        confirmVariant: 'amber',
        onConfirm: null,
    });

    const handleArchiveTask = (taskId) => {
        setConfirmModal({
            isOpen: true,
            title: 'Archive Task',
            message: `Are you sure you want to archive task #${taskId}? It will be moved to the Restore List (Archived Tasks) where it can be restored anytime.`,
            confirmText: 'Yes, Archive Task',
            confirmVariant: 'amber',
            onConfirm: () => {
                router.delete(`/todo/tasks/${taskId}`, {
                    preserveScroll: true,
                    onSuccess: () => {
                        if (selectedTaskDetail && selectedTaskDetail.id === taskId) {
                            setSelectedTaskDetail(null);
                        }
                    },
                });
            },
        });
    };

    const handleRestoreTask = (taskId) => {
        router.patch(`/todo/tasks/${taskId}/restore`, {}, {
            preserveScroll: true,
            onSuccess: () => {
                if (selectedTaskDetail && selectedTaskDetail.id === taskId) {
                    setSelectedTaskDetail(null);
                }
            },
        });
    };

    const handleCopyLink = (taskId) => {
        const url = `${window.location.origin}/todo/list?task_id=${taskId}`;
        navigator.clipboard.writeText(url);
        setCopiedTaskId(taskId);
        setTimeout(() => setCopiedTaskId(null), 2500);
    };

    // Handle Comment Submit
    const handleAddComment = (taskId, text) => {
        if (!text.trim()) return;

        router.post(
            `/todo/tasks/${taskId}/comments`,
            { comment: text },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setCommentText('');
                },
            }
        );
    };

    // Handle Enter Key press in Comment Textarea
    const handleCommentKeyDown = (e, taskId, text) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAddComment(taskId, text);
        }
    };

    // Filter tasks based on client search
    const filteredActiveTasks = useMemo(() => {
        if (!searchTerm.trim()) return todoLists;
        const term = searchTerm.toLowerCase();
        return todoLists.filter((t) => {
            const desc = t.task || '';
            const category = t.due_time?.category?.name || '';
            const assignee = t.assigned_user?.name || '';
            return desc.toLowerCase().includes(term) || category.toLowerCase().includes(term) || assignee.toLowerCase().includes(term);
        });
    }, [todoLists, searchTerm]);

    const filteredArchivedTasks = useMemo(() => {
        if (!searchTerm.trim()) return archivedTasks;
        const term = searchTerm.toLowerCase();
        return archivedTasks.filter((t) => {
            const desc = t.task || '';
            const category = t.due_time?.category?.name || '';
            const assignee = t.assigned_user?.name || '';
            return desc.toLowerCase().includes(term) || category.toLowerCase().includes(term) || assignee.toLowerCase().includes(term);
        });
    }, [archivedTasks, searchTerm]);

    // Calendar matrix generator
    const calendarDays = useMemo(() => {
        try {
            const [year, month] = selectedMonth.split('-').map(Number);
            const firstDay = new Date(year, month - 1, 1);
            const lastDay = new Date(year, month, 0);

            const daysInMonth = lastDay.getDate();
            const startingDayOfWeek = firstDay.getDay(); // 0 = Sun

            const days = [];
            // Padding days before start of month
            for (let i = 0; i < startingDayOfWeek; i++) {
                days.push(null);
            }
            // Month days
            for (let day = 1; day <= daysInMonth; day++) {
                const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                days.push({
                    dayNumber: day,
                    dateStr,
                    categories: calendarTasks[dateStr] || {},
                });
            }
            return days;
        } catch (e) {
            return [];
        }
    }, [selectedMonth, calendarTasks]);

    // Helper status styling
    const getStatusBadge = (status) => {
        const name = status?.status || 'Open';
        const lower = name.toLowerCase();

        if (lower.includes('success') || lower.includes('complete') || lower.includes('done')) {
            return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300';
        }
        if (lower.includes('fail') || lower.includes('reject')) {
            return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-300';
        }
        if (lower.includes('process') || lower.includes('progress')) {
            return 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border-blue-300';
        }
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300';
    };

    const isOverdue = (dueDateStr) => {
        if (!dueDateStr) return false;
        return new Date(dueDateStr) < new Date();
    };

    const isSuperUser = Boolean(user?.is_super_user || user?.role === 'admin' || user?.role === 'super_user');

    const getTaskActionMeta = (t) => {
        const statusName = (t.status?.status || '').toLowerCase();
        const isClosed = Boolean(
            t.closed_at || ['complete', 'success', 'done', 'finish', 'close', 'fail'].some((kw) => statusName.includes(kw))
        );
        const pendingStatusComment = (t.comments || []).find(
            (c) => c.comment_type === 'action_step' && c.action_status === 'pending' && c.action_data?.type === 'status_change'
        );
        const isResolver = Boolean(
            isSuperUser ||
                (user &&
                    (Number(t.assigned_user_id) === Number(user.id) ||
                        (t.assigned_user?.department_id && Number(user.department_id) === Number(t.assigned_user.department_id))))
        );
        const isRequester = Boolean(
            isSuperUser ||
                (user &&
                    (Number(t.created_by_user_id) === Number(user.id) ||
                        (t.created_by_user?.department_id && Number(user.department_id) === Number(t.created_by_user.department_id)) ||
                        (!t.created_by_user_id &&
                            t.requested_by_department_id &&
                            Number(user.department_id) === Number(t.requested_by_department_id))))
        );
        const canApprovePending = Boolean(
            pendingStatusComment && (isSuperUser || (isRequester && Number(pendingStatusComment.user_id) !== Number(user?.id)))
        );

        return {
            isClosed,
            hasPendingStatus: Boolean(pendingStatusComment),
            canApprovePending,
            isResolver,
            isRequester,
        };
    };

    const formatCountdownHMS = (dueDateStr) => {
        if (!dueDateStr) return { text: '--:--:--', isPast: false };
        const diffSec = Math.floor((new Date(dueDateStr).getTime() - nowMs) / 1000);
        const isPast = diffSec < 0;
        const abs = Math.abs(diffSec);
        const hrs = String(Math.floor(abs / 3600)).padStart(2, '0');
        const mins = String(Math.floor((abs % 3600) / 60)).padStart(2, '0');
        const secs = String(abs % 60).padStart(2, '0');
        return { text: `${isPast ? '-' : ''}${hrs}:${mins}:${secs}`, isPast };
    };

    const todayDueTasks = useMemo(() => {
        const todayObj = new Date(nowMs);
        const todayY = todayObj.getFullYear();
        const todayM = todayObj.getMonth();
        const todayD = todayObj.getDate();

        return (filteredActiveTasks || [])
            .filter((t) => {
                if (!t.due_date) return false;
                const statusName = (t.status?.status || '').toLowerCase();
                const isClosed = Boolean(
                    t.closed_at || ['complete', 'success', 'done', 'finish', 'close', 'fail'].some((kw) => statusName.includes(kw))
                );
                if (isClosed) return false;

                const d = new Date(t.due_date);
                return d.getFullYear() === todayY && d.getMonth() === todayM && d.getDate() === todayD;
            })
            .sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
    }, [filteredActiveTasks, Math.floor(nowMs / 60000)]);

    const activeFilterChips = useMemo(() => {
        const chips = [];
        if (filterBranchId) {
            const b = branches.find((item) => String(item.id) === String(filterBranchId));
            chips.push({
                key: 'branch',
                label: `Branch: ${b?.name || filterBranchId}`,
                onRemove: () => {
                    setFilterBranchId('');
                    applyFilters({ filterBranchId: '' });
                },
            });
        }
        if (filterDepartmentId) {
            const d = departments.find((item) => String(item.id) === String(filterDepartmentId));
            chips.push({
                key: 'dept',
                label: `Dept: ${d?.name || filterDepartmentId}`,
                onRemove: () => {
                    setFilterDepartmentId('');
                    applyFilters({ filterDepartmentId: '' });
                },
            });
        }
        if (sortBy && sortBy !== 'due_date') {
            const sortLabels = { created_at: 'Created Date', priority: 'Priority' };
            chips.push({
                key: 'sort',
                label: `Sort: ${sortLabels[sortBy] || sortBy}`,
                onRemove: () => {
                    setSortBy('due_date');
                    applyFilters({ sortBy: 'due_date' });
                },
            });
        }
        selectedStatusIds.forEach((id) => {
            const st = statuses.find((s) => Number(s.id) === Number(id));
            chips.push({
                key: `status-${id}`,
                label: `Status: ${st?.status || id}`,
                onRemove: () => handleStatusToggle(id),
            });
        });
        if (searchTerm.trim()) {
            chips.push({
                key: 'search',
                label: `Search: "${searchTerm.trim()}"`,
                onRemove: () => setSearchTerm(''),
            });
        }
        return chips;
    }, [filterBranchId, filterDepartmentId, sortBy, selectedStatusIds, searchTerm, branches, departments, statuses]);

    const filterModalCount =
        (filterBranchId ? 1 : 0) +
        (filterDepartmentId ? 1 : 0) +
        (sortBy && sortBy !== 'due_date' ? 1 : 0) +
        selectedStatusIds.length;

    return (
        <TodoLayout title="Todo Task List">
            <Head title="Todo Task List" />

            <div className="space-y-4">
                {/* ── Compact Top Bar: View Switcher + Search + Filter Dropdown Modal + New Task ── */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        {/* Left: View Mode Switcher */}
                        <div className="inline-flex self-start rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                            <button
                                type="button"
                                onClick={() => { setViewMode('calendar'); applyFilters({ viewMode: 'calendar' }); }}
                                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                                    viewMode === 'calendar'
                                        ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                }`}
                            >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                                Calendar View
                            </button>
                            <button
                                type="button"
                                onClick={() => { setViewMode('list'); applyFilters({ viewMode: 'list' }); }}
                                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                                    viewMode === 'list'
                                        ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                                }`}
                            >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                                </svg>
                                Task List View
                            </button>
                        </div>

                        {/* Right: Search Box + 2-Col Filter Dropdown Modal + New Task */}
                        <div className="flex flex-wrap items-center gap-2.5 lg:flex-nowrap">
                            {/* Search Input */}
                            <div className="relative flex-1 min-w-[200px] sm:w-72 lg:flex-none">
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    placeholder="Search tasks by title, category..."
                                    className="w-full h-9 rounded-xl border border-slate-300 bg-white pl-9 pr-8 text-xs text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <svg className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                {searchTerm && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchTerm('')}
                                        className="absolute right-2.5 top-2 text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>

                            {/* Filter Dropdown Modal Trigger */}
                            <div className="relative" ref={filterDropdownRef}>
                                <button
                                    type="button"
                                    onClick={() => setIsFilterModalOpen((prev) => !prev)}
                                    className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-bold shadow-xs transition cursor-pointer ${
                                        isFilterModalOpen || filterModalCount > 0
                                            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                                    </svg>
                                    <span>Filters</span>
                                    {filterModalCount > 0 && (
                                        <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                            {filterModalCount}
                                        </span>
                                    )}
                                </button>

                                {/* 2-Column Filter Dropdown Modal */}
                                {isFilterModalOpen && (
                                    <div className="absolute right-0 top-11 z-50 w-[520px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4">
                                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Filter Tasks</h3>
                                            <button
                                                type="button"
                                                onClick={() => setIsFilterModalOpen(false)}
                                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
                                            >
                                                ✕
                                            </button>
                                        </div>

                                        {/* 2-Column Filter Grid */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Branch</label>
                                                <select
                                                    value={filterBranchId}
                                                    onChange={handleBranchFilterChange}
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                                >
                                                    <option value="">All Branches</option>
                                                    {branches.map((b) => (
                                                        <option key={b.id} value={b.id}>{b.name}</option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div>
                                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Department</label>
                                                <select
                                                    value={filterDepartmentId}
                                                    onChange={handleDepartmentFilterChange}
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                                >
                                                    <option value="">All Departments</option>
                                                    {departments.map((d) => (
                                                        <option key={d.id} value={d.id}>{d.name}</option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div>
                                                <label htmlFor="tasklist-filter-month" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Month</label>
                                                <CalendarMonthSelector
                                                    id="tasklist-filter-month"
                                                    value={selectedMonth}
                                                    onChange={handleMonthChange}
                                                    availableMonths={monthsWithTasks}
                                                    allowAll={false}
                                                    fullWidth={true}
                                                />
                                            </div>

                                            <div>
                                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Sort By</label>
                                                <select
                                                    value={sortBy}
                                                    onChange={handleSortChange}
                                                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                                >
                                                    <option value="due_date">Due Date</option>
                                                    <option value="created_at">Created Date</option>
                                                    <option value="priority">Priority</option>
                                                </select>
                                            </div>
                                        </div>

                                        {/* Status Chips */}
                                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                                            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Status</span>
                                            <div className="flex flex-wrap gap-2">
                                                {statuses.map((st) => {
                                                    const isSelected = selectedStatusIds.includes(st.id);
                                                    return (
                                                        <button
                                                            key={st.id}
                                                            type="button"
                                                            onClick={() => handleStatusToggle(st.id)}
                                                            className={`rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                                                                isSelected
                                                                    ? 'bg-indigo-600 text-white shadow-xs'
                                                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                                            }`}
                                                        >
                                                            {st.status}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Footer Actions */}
                                        <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleClearFilters();
                                                    setIsFilterModalOpen(false);
                                                }}
                                                className="text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400 cursor-pointer"
                                            >
                                                Clear All Filters
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setIsFilterModalOpen(false)}
                                                className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                                            >
                                                Done
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* New Task Modal Button */}
                            <button
                                type="button"
                                onClick={() => setIsCreateModalOpen(true)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 active:scale-95 cursor-pointer"
                            >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                                </svg>
                                New Task
                            </button>
                        </div>
                    </div>
                </div>

                {/* ── Active Filters Sub-Header ── */}
                {activeFilterChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                            Active Filters:
                        </span>
                        {activeFilterChips.map((chip) => (
                            <span
                                key={chip.key}
                                className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs ring-1 ring-indigo-200/80 dark:bg-slate-800 dark:text-slate-200 dark:ring-indigo-800"
                            >
                                <span>{chip.label}</span>
                                <button
                                    type="button"
                                    onClick={chip.onRemove}
                                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Remove filter"
                                >
                                    ✕
                                </button>
                            </span>
                        ))}
                        <button
                            type="button"
                            onClick={handleClearFilters}
                            className="ml-auto rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-rose-600 shadow-xs ring-1 ring-rose-200 transition hover:bg-rose-50 dark:bg-slate-800 dark:text-rose-400 dark:ring-rose-900 cursor-pointer"
                        >
                            Clear All
                        </button>
                    </div>
                )}

                {/* ── Today's Due Tasks (Live HH:MM:SS Countdown) ── */}
                <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 via-white to-indigo-50/40 p-4 shadow-xs dark:border-amber-900/50 dark:from-amber-950/20 dark:via-slate-900 dark:to-indigo-950/20">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                            <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                            </span>
                            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                                Today&apos;s Due Tasks
                            </h2>
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                {todayDueTasks.length}
                            </span>
                        </div>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Live countdown (HH:MM:SS)
                        </span>
                    </div>

                    {todayDueTasks.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                            No open tasks due today.
                        </p>
                    ) : (
                        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                            {todayDueTasks.map((t) => {
                                const countdown = formatCountdownHMS(t.due_date);
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => openTaskDetail(t)}
                                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition hover:shadow-sm cursor-pointer ${
                                            countdown.isPast
                                                ? 'border-rose-200 bg-rose-50/70 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/30'
                                                : 'border-slate-200 bg-white hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900/90'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                                {t.task}
                                            </p>
                                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                                {t.due_time?.category?.name || 'Task'}
                                                {t.assigned_user?.name ? ` • ${t.assigned_user.name}` : ''}
                                            </p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <span
                                                className={`inline-block rounded-lg px-2.5 py-1 font-mono text-xs font-extrabold tabular-nums ${
                                                    countdown.isPast
                                                        ? 'bg-rose-600 text-white'
                                                        : 'bg-indigo-600 text-white'
                                                }`}
                                            >
                                                {countdown.text}
                                            </span>
                                            <p className={`mt-0.5 text-[10px] font-semibold ${countdown.isPast ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                                                {countdown.isPast ? 'Overdue' : 'Remaining'}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* CALENDAR VIEW */}
                {viewMode === 'calendar' && (
                    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-3">
                                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                                    {new Date(selectedMonth + '-01').toLocaleDateString('default', { month: 'long', year: 'numeric' })} Calendar Matrix
                                </h2>
                                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                                    {Object.values(calendarTasks || {}).reduce(
                                        (acc, catMap) =>
                                            acc +
                                            Object.values(catMap || {}).reduce(
                                                (s, catGroup) => s + Number(catGroup?.count ?? catGroup?.tasks?.length ?? 0),
                                                0
                                            ),
                                        0
                                    )}{' '}
                                    month tasks
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
                                    <button
                                        type="button"
                                        onClick={handlePrevMonth}
                                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700 transition"
                                        title="Previous Month"
                                    >
                                        ← Prev
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleTodayMonth}
                                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-indigo-600 hover:bg-white dark:text-indigo-400 dark:hover:bg-slate-700 transition"
                                    >
                                        This Month
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleNextMonth}
                                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700 transition"
                                        title="Next Month"
                                    >
                                        Next →
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setViewMode('list')}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition"
                                >
                                    📋 View as Checklist / Task List ({todoLists.length})
                                </button>
                            </div>
                        </div>

                        {/* Calendar Grid Header */}
                        <div className="grid grid-cols-7 gap-2 text-center text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                            <div>Sun</div>
                            <div>Mon</div>
                            <div>Tue</div>
                            <div>Wed</div>
                            <div>Thu</div>
                            <div>Fri</div>
                            <div>Sat</div>
                        </div>

                        {/* Calendar Grid Days */}
                        <div className="grid grid-cols-7 gap-2">
                            {calendarDays.map((cell, idx) => {
                                if (!cell) {
                                    return <div key={idx} className="min-h-[100px] rounded-2xl bg-slate-50/50 dark:bg-slate-950/30" />;
                                }

                                const isToday = cell.dateStr === new Date().toISOString().slice(0, 10);

                                return (
                                    <div
                                        key={cell.dateStr}
                                        className={`min-h-[100px] rounded-2xl border p-2 flex flex-col justify-between transition ${
                                            isToday
                                                ? 'border-indigo-500 bg-indigo-50/30 dark:bg-indigo-950/20'
                                                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className={`text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center ${
                                                isToday ? 'bg-indigo-600 text-white' : 'text-slate-700 dark:text-slate-300'
                                            }`}>
                                                {cell.dayNumber}
                                            </span>
                                        </div>

                                        {/* Category Chips */}
                                        <div className="mt-2 space-y-1.5 overflow-y-auto max-h-[80px]">
                                            {Object.values(cell.categories).map((catGroup) => (
                                                <button
                                                    key={catGroup.categoryId}
                                                    type="button"
                                                    onClick={() => setDayModalData({
                                                        date: cell.dateStr,
                                                        categoryId: catGroup.categoryId,
                                                        categoryName: catGroup.name,
                                                        tasks: catGroup.tasks,
                                                    })}
                                                    className="w-full text-left rounded-xl bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 flex items-center justify-between transition"
                                                >
                                                    <span className="truncate">{catGroup.name}</span>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {(() => {
                                                            const pendingCount = (catGroup.tasks || []).filter((t) => {
                                                                const isClosed = !!t.closed_at;
                                                                const statusName = (t.status?.status || '').toLowerCase();
                                                                const isSuccess = statusName.includes('success') || statusName.includes('complete') || statusName.includes('done');
                                                                const isFail = statusName.includes('fail') || statusName.includes('reject');
                                                                return !isClosed && !isSuccess && !isFail;
                                                            }).length;

                                                            return pendingCount > 0 ? (
                                                                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-600 bg-amber-500/10 px-1 py-0.5 rounded" title={`${pendingCount} Pending`}>
                                                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                                    {pendingCount}
                                                                </span>
                                                            ) : null;
                                                        })()}
                                                        <span className="rounded-full bg-indigo-200 px-1.5 text-[10px] font-extrabold text-indigo-900 dark:bg-indigo-800 dark:text-indigo-100">
                                                            {catGroup.count}
                                                        </span>
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* LIST / CARD / TABLE VIEW */}
                {viewMode === 'list' && (
                    <div className="space-y-4">
                        {/* Tabs: Active vs Archived */}
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                            <div className="flex gap-4">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('active')}
                                    className={`pb-2 text-sm font-bold border-b-2 transition ${
                                        activeTab === 'active'
                                            ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                                            : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                >
                                    Active Tasks ({filteredActiveTasks.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('archived')}
                                    className={`pb-2 text-sm font-bold border-b-2 transition ${
                                        activeTab === 'archived'
                                            ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                                            : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                >
                                    Archived Tasks ({filteredArchivedTasks.length})
                                </button>
                            </div>

                            {/* View Style Toggle: Card vs Table */}
                            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                                <button
                                    type="button"
                                    onClick={() => setViewStyle('card')}
                                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${viewStyle === 'card' ? 'bg-white shadow dark:bg-slate-900' : ''}`}
                                >
                                    Card
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewStyle('table')}
                                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${viewStyle === 'table' ? 'bg-white shadow dark:bg-slate-900' : ''}`}
                                >
                                    Table
                                </button>
                            </div>
                        </div>

                        {/* Task Content List */}
                        {((activeTab === 'active' ? filteredActiveTasks : filteredArchivedTasks).length === 0) ? (
                            <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
                                <p className="text-sm text-slate-500">No tasks found matching your filters.</p>
                            </div>
                        ) : viewStyle === 'card' ? (
                            /* Card View Grid */
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                {(activeTab === 'active' ? filteredActiveTasks : filteredArchivedTasks).map((t) => (
                                    <div
                                        key={t.id}
                                        className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 transition hover:shadow-md cursor-pointer group"
                                        onClick={() => openTaskDetail(t)}
                                    >
                                        <div className="space-y-3">
                                            {/* Header Tags */}
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                                    {t.due_time?.category?.name || 'Task'}
                                                </span>

                                                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${getStatusBadge(t.status)}`}>
                                                    {t.status?.status || 'Open'}
                                                </span>
                                            </div>

                                            {/* Task Body */}
                                            <div>
                                                <h3 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                                                    {t.task}
                                                </h3>
                                                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                                    Priority: <span className="font-semibold text-slate-700 dark:text-slate-300">{t.due_time?.priority?.level || 'Normal'}</span>
                                                </p>
                                            </div>

                                            {/* Info Rows */}
                                            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                <p className="flex items-center justify-between">
                                                    <span>Due Date:</span>
                                                    <span className={`font-semibold ${isOverdue(t.due_date) && !t.status?.status?.toLowerCase().includes('complete') ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-200'}`}>
                                                        {t.due_date ? t.due_date.replace('T', ' ') : 'N/A'}
                                                        {isOverdue(t.due_date) && !t.status?.status?.toLowerCase().includes('complete') && ' (Overdue)'}
                                                    </span>
                                                </p>
                                                <p className="flex items-center justify-between">
                                                    <span>Branch:</span>
                                                    <span className="font-medium text-slate-800 dark:text-slate-200">{t.requested_by_branch?.name || '-'}</span>
                                                </p>
                                                <p className="flex items-center justify-between">
                                                    <span>Assignee (တာဝန်ခံ):</span>
                                                    <span className="font-medium text-slate-800 dark:text-slate-200">{t.assigned_user?.name || 'Unassigned'}</span>
                                                </p>
                                            </div>
                                        </div>

                                        {/* Footer Action Buttons */}
                                        <div
                                            className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => openTaskDetail(t)}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                                                >
                                                    View Details →
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyLink(t.id)}
                                                    className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                                >
                                                    {copiedTaskId === t.id ? 'Copied!' : 'Copy Link'}
                                                </button>
                                            </div>

                                            {activeTab === 'active' ? (
                                                <div className="flex gap-2">
                                                    {(() => {
                                                        const meta = getTaskActionMeta(t);
                                                        if (meta.isClosed) {
                                                            return (
                                                                <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                                                    ✅ Closed
                                                                </span>
                                                            );
                                                        }
                                                        if (meta.hasPendingStatus) {
                                                            if (meta.canApprovePending) {
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleCloseTask(t.id)}
                                                                        className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                                                                    >
                                                                        ✅ Approve & Close
                                                                    </button>
                                                                );
                                                            }
                                                            return (
                                                                <span className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                                                                    ⏳ Pending Approval
                                                                </span>
                                                            );
                                                        }
                                                        if (meta.isResolver) {
                                                            return null;
                                                        }
                                                        return (
                                                            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                                                ⏳ Awaiting Resolver
                                                            </span>
                                                        );
                                                    })()}
                                                    {t.todo_status_id && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleArchiveTask(t.id)}
                                                            className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                                        >
                                                            Archive
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRestoreTask(t.id)}
                                                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                                                >
                                                    Restore
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            /* Table View */
                            <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                                <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                                    <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:bg-slate-800/50">
                                        <tr>
                                            <th className="px-4 py-3 w-10 text-center">Check</th>
                                            <th className="px-4 py-3">Task Description</th>
                                            <th className="px-4 py-3">Category</th>
                                            <th className="px-4 py-3">Status</th>
                                            <th className="px-4 py-3">Due Date</th>
                                            <th className="px-4 py-3">Branch</th>
                                            <th className="px-4 py-3">Assignee</th>
                                            <th className="px-4 py-3 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {(activeTab === 'active' ? filteredActiveTasks : filteredArchivedTasks).map((t) => (
                                            <tr
                                                key={t.id}
                                                className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 cursor-pointer"
                                                onClick={() => openTaskDetail(t)}
                                            >
                                                <td className="px-4 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                                    {(() => {
                                                        const meta = getTaskActionMeta(t);
                                                        return (
                                                            <input
                                                                type="checkbox"
                                                                checked={meta.isClosed}
                                                                onChange={() => handleCloseTask(t.id)}
                                                                disabled={meta.isClosed || (meta.hasPendingStatus && !meta.canApprovePending) || (!meta.hasPendingStatus && !meta.isResolver)}
                                                                title={
                                                                    meta.isClosed
                                                                        ? 'Task closed'
                                                                        : meta.hasPendingStatus
                                                                        ? meta.canApprovePending
                                                                            ? 'Approve closure request & close task'
                                                                            : 'Closure request pending requester approval'
                                                                        : meta.isResolver
                                                                        ? 'Request task closure'
                                                                        : 'Awaiting resolver closure request'
                                                                }
                                                                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                            />
                                                        );
                                                    })()}
                                                </td>
                                                <td className={`px-4 py-3 font-semibold text-slate-900 dark:text-white max-w-xs truncate ${t.closed_at ? 'line-through text-slate-400 dark:text-slate-500' : ''}`}>
                                                    {t.task}
                                                </td>
                                                <td className="px-4 py-3">{t.due_time?.category?.name || '-'}</td>
                                                <td className="px-4 py-3">
                                                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStatusBadge(t.status)}`}>
                                                        {t.status?.status || 'Open'}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">{t.due_date ? t.due_date.replace('T', ' ') : '-'}</td>
                                                <td className="px-4 py-3">{t.requested_by_branch?.name || '-'}</td>
                                                <td className="px-4 py-3">{t.assigned_user?.name || 'Unassigned'}</td>
                                                <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex items-center justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => openTaskDetail(t)}
                                                            className="text-indigo-600 hover:underline dark:text-indigo-400 font-semibold"
                                                        >
                                                            View Details
                                                        </button>
                                                        {activeTab === 'active' ? (
                                                            <>
                                                                {(() => {
                                                                    const meta = getTaskActionMeta(t);
                                                                    if (meta.isClosed) {
                                                                        return (
                                                                            <span className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                                                                ✅ Closed
                                                                            </span>
                                                                        );
                                                                    }
                                                                    if (meta.hasPendingStatus) {
                                                                        if (meta.canApprovePending) {
                                                                            return (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleCloseTask(t.id)}
                                                                                    className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                                                                                >
                                                                                    ✅ Approve
                                                                                </button>
                                                                            );
                                                                        }
                                                                        return (
                                                                            <span className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                                                                                ⏳ Pending
                                                                            </span>
                                                                        );
                                                                    }
                                                                    return null;
                                                                })()}
                                                                {t.todo_status_id && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleArchiveTask(t.id)}
                                                                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                                                                    >
                                                                        Archive
                                                                    </button>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRestoreTask(t.id)}
                                                                className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
                                                            >
                                                                Restore
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* TASK DETAIL VIEW (Right Drawer for closed tasks, with Fullscreen toggle & Open Related Detail button) */}
                <TaskDetailModal
                    task={selectedTaskDetail}
                    isOpen={!!selectedTaskDetail}
                    onClose={() => setSelectedTaskDetail(null)}
                    defaultPresentation={selectedTaskDetail?.closed_at ? 'drawer' : 'fullscreen'}
                    users={users}
                    branches={branches}
                    departments={departments}
                    statuses={statuses}
                    currentUser={user}
                    todoLists={todoLists}
                />

                {/* DAY DETAIL MODAL */}
                {dayModalData && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
                        <div className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
                                <div>
                                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                        {dayModalData.categoryName} ({dayModalData.date})
                                    </h3>
                                    <p className="text-xs text-slate-500">{dayModalData.tasks.length} task(s) on this date</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setDayModalData(null)}
                                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
                                {dayModalData.tasks.map((t) => (
                                    <div key={t.id} className="rounded-2xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50 flex flex-col gap-2">
                                        <div className="flex items-start justify-between">
                                            <h4 className="font-bold text-sm text-slate-900 dark:text-white">{t.task}</h4>
                                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${getStatusBadge(t.status)}`}>
                                                {t.status?.status || 'Open'}
                                            </span>
                                        </div>
                                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4">
                                            <span>Assignee: <strong>{t.assigned_user?.name || 'Unassigned'}</strong></span>
                                            <span>Branch: <strong>{t.requested_by_branch?.name || '-'}</strong></span>
                                        </div>
                                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                                            <button
                                                type="button"
                                                onClick={() => { setDayModalData(null); openTaskDetail(t); }}
                                                className="text-xs text-indigo-600 hover:underline dark:text-indigo-400 font-semibold"
                                            >
                                                View Details →
                                            </button>
                                            {(() => {
                                                const meta = getTaskActionMeta(t);
                                                if (meta.isClosed) {
                                                    return (
                                                        <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                                            ✅ Closed
                                                        </span>
                                                    );
                                                }
                                                if (meta.hasPendingStatus) {
                                                    if (meta.canApprovePending) {
                                                        return (
                                                            <button
                                                                type="button"
                                                                onClick={() => { handleCloseTask(t.id); setDayModalData(null); }}
                                                                className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                                                            >
                                                                ✅ Approve & Close
                                                            </button>
                                                        );
                                                    }
                                                    return (
                                                        <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                                                            ⏳ Pending Approval
                                                        </span>
                                                    );
                                                }
                                                return null;
                                            })()}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* COMMENTS SLIDE-OVER / MODAL */}
                {commentsTask && (
                    <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/50 backdrop-blur-sm">
                        <div className="h-full w-full max-w-lg border-l border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between">
                            <div>
                                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
                                    <div>
                                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">Task Comments</h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">{commentsTask.task}</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setCommentsTask(null)}
                                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                        ✕
                                    </button>
                                </div>

                                {/* Comments Thread List */}
                                <div className="space-y-3 overflow-y-auto max-h-[60vh] pr-1">
                                    {(commentsTask.comments && commentsTask.comments.length > 0) ? (
                                        commentsTask.comments.map((c) => (
                                            <div key={c.id} className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
                                                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                                                    <span>{c.user?.name || 'User'}</span>
                                                    <span className="text-[10px] text-slate-400 font-normal">{c.created_at ? new Date(c.created_at).toLocaleString() : ''}</span>
                                                </div>
                                                <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{c.comment}</p>
                                            </div>
                                        ))
                                    ) : (
                                        <p className="text-center text-xs text-slate-400 py-8">No comments yet. Start a discussion below.</p>
                                    )}
                                </div>
                            </div>

                            {/* Comment Input */}
                            <form onSubmit={(e) => { e.preventDefault(); handleAddComment(commentsTask.id, commentText); }} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                <textarea
                                    value={commentText}
                                    onChange={(e) => setCommentText(e.target.value)}
                                    onKeyDown={(e) => handleCommentKeyDown(e, commentsTask.id, commentText)}
                                    placeholder="Write a comment... (Press Enter to post)"
                                    rows="3"
                                    className="w-full rounded-2xl border border-slate-300 bg-white p-3 text-xs text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500"
                                    required
                                />
                                <div className="flex items-center justify-between">
                                    <span className="text-[11px] text-slate-400">Press Enter to post</span>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setCommentsTask(null)}
                                            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                                        >
                                            Close
                                        </button>
                                        <button
                                            type="submit"
                                            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                                        >
                                            Post Comment
                                        </button>
                                    </div>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
                {/* GLOBAL CREATE TASK MODAL */}
                <CreateTaskModal
                    isOpen={isCreateModalOpen}
                    onClose={() => setIsCreateModalOpen(false)}
                    formattedDueTimes={formattedDueTimes}
                    dueTimes={dueTimes}
                    branches={branches}
                    departments={departments}
                    categories={categories}
                    itAdminDepartments={itAdminDepartments}
                    users={users}
                    userBranchId={userBranchId}
                    todoLists={todoLists}
                />

                {/* REACT CONFIRMATION MODAL */}
                {confirmModal.isOpen && (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
                        onClick={(e) => {
                            if (e.target === e.currentTarget) {
                                setConfirmModal({ ...confirmModal, isOpen: false });
                            }
                        }}
                    >
                        <div
                            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-5"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 font-extrabold text-lg">
                                    📦
                                </div>
                                <div>
                                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                                        {confirmModal.title}
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Task Management Action
                                    </p>
                                </div>
                            </div>

                            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                                {confirmModal.message}
                            </p>

                            <div className="flex items-center justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (confirmModal.onConfirm) confirmModal.onConfirm();
                                        setConfirmModal({ ...confirmModal, isOpen: false });
                                    }}
                                    className="rounded-xl bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 active:scale-95 transition"
                                >
                                    {confirmModal.confirmText}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </TodoLayout>
    );
}
