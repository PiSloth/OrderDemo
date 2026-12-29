/**
 * Centralized navigation configuration for OrderDemo's floating aside bar.
 * Refactored following Mini_POS's config/navigation.ts pattern.
 */

export const FREQUENT_NAV_ITEMS = [
    {
        id: 'ai-assistant',
        title: 'AI Assistant',
        href: '/ai',
        icon: 'sparkles',
        color: '#2563eb',
        can: 'aiAccess',
        inertia: true,
    },
    {
        id: 'meeting-recorder',
        title: 'Meeting Recorder',
        href: '/ai/meetings',
        icon: 'mic',
        color: '#dc2626',
        can: 'aiAccess',
        inertia: true,
    },
    {
        id: 'stt-drive',
        title: 'STT Drive',
        href: '/document-intelligence',
        icon: 'hard-drive',
        color: '#0284c7',
        inertia: true,
    },
    {
        id: 'new-todo',
        title: 'New Todo',
        href: '/todo/list?createTask=1',
        icon: 'plus-circle',
        color: '#0d9488',
        inertia: false,
    },
    {
        id: 'voucher-search',
        title: 'Voucher ပျောက်',
        href: '/jewelry/sales/invoices',
        icon: 'receipt',
        color: '#f97316',
        inertia: true,
    },
    {
        id: 'sale-kpi',
        title: 'Sale KPI',
        href: '/sale-kpi',
        icon: 'bar-chart',
        color: '#2563eb',
        inertia: true,
    },
    {
        id: 'add-order',
        title: 'Add Order',
        href: '/order/add-order',
        icon: 'clipboard-plus',
        color: '#6366f1',
        inertia: true,
    },
    {
        id: 'todo-list',
        title: 'Task List',
        href: '/todo/list',
        icon: 'list-todo',
        color: '#0ea5e9',
        inertia: true,
    },
    {
        id: 'it-issues',
        title: 'IT Issues',
        href: '/operations/it/issues',
        icon: 'database',
        color: '#ec4899',
        inertia: true,
    },
];

export const NAV_GROUPS = [
    {
        id: 'ai-workspace',
        title: 'AI Workspace',
        icon: 'sparkles',
        color: '#2563eb',
        items: [
            {
                id: 'ai-assistant-nav',
                title: 'AI Assistant',
                href: '/ai',
                icon: 'sparkles',
                exact: true,
                can: 'aiAccess',
                inertia: true,
            },
            {
                id: 'meeting-recorder-nav',
                title: 'Meeting Recorder',
                href: '/ai/meetings',
                icon: 'mic',
                can: 'aiAccess',
                inertia: true,
            },
        ],
    },
    {
        id: 'excellent-dashboard',
        title: 'Excellent Dashboard',
        icon: 'layout-dashboard',
        color: '#0f766e',
        items: [
            {
                id: 'excellent-it',
                title: 'Information & Technology',
                href: '/excellent/dashboard/information-technology',
                icon: 'monitor',
                inertia: true,
            },
        ],
    },
    {
        id: 'sale',
        title: 'Sale',
        icon: 'trending-up',
        color: '#2563eb',
        items: [
            {
                id: 'sale-kpi-main',
                title: 'Sale KPI',
                href: '/sale-kpi',
                icon: 'bar-chart',
                group: 'Performance',
                inertia: true,
            },
            {
                id: 'perf-daily-scores',
                title: 'Daily Scores',
                href: '/performance/branch-score',
                icon: 'award',
                group: 'Performance',
                inertia: true,
            },
            {
                id: 'psi-mainboard',
                title: 'Mainboard',
                href: '/psi/mainboard',
                icon: 'layout-grid',
                group: 'PSI',
                inertia: true,
            },
            {
                id: 'psi-oos',
                title: 'OoS',
                href: '/psi/oos',
                icon: 'alert-circle',
                group: 'PSI',
                inertia: true,
            },
            {
                id: 'psi-daily-sale',
                title: 'Daily Sale',
                href: '/psi/product/daily-sale',
                icon: 'trending-up',
                group: 'PSI',
                inertia: true,
            },
            {
                id: 'psi-report',
                title: 'PSI Report',
                href: '/psi/report',
                icon: 'file-bar-chart',
                group: 'PSI',
                inertia: true,
            },
        ],
    },
    {
        id: 'order',
        title: 'Order',
        icon: 'shopping-cart',
        color: '#6366f1',
        items: [
            {
                id: 'order-add',
                title: 'Add Order',
                href: '/order/add-order',
                icon: 'clipboard-plus',
                inertia: true,
            },
            {
                id: 'order-list-v2',
                title: 'Order List',
                href: '/order/list',
                icon: 'clipboard-list',
                inertia: true,
            },
            {
                id: 'order-products',
                title: 'Product List',
                href: '/order/products',
                icon: 'package',
                inertia: true,
            },
            {
                id: 'order-confirms',
                title: 'Confirm',
                href: '/order/confirms',
                icon: 'clipboard-check',
                inertia: true,
            },
            {
                id: 'order-approvals',
                title: 'Approvals',
                href: '/order/approvals',
                icon: 'check-square',
                inertia: true,
            },
            {
                id: 'order-purchases',
                title: 'Purchases',
                href: '/order/purchases',
                icon: 'receipt',
                inertia: true,
            },
            {
                id: 'order-arrivals',
                title: 'Arrivals',
                href: '/order/arrivals',
                icon: 'package',
                inertia: true,
            },
            {
                id: 'order-analysis',
                title: 'Order Analysis',
                href: '/order/analysis',
                icon: 'bar-chart',
                inertia: true,
            },
            {
                id: 'order-movements',
                title: 'Product Movements',
                href: '/order/movements',
                icon: 'package',
                inertia: true,
            },
            {
                id: 'order-export',
                title: 'Export',
                href: '/order/export',
                icon: 'download',
                inertia: true,
            },
            {
                id: 'order-chats',
                title: 'i-Meeting',
                href: '/order/chats',
                icon: 'message-square',
                inertia: true,
            },
            {
                id: 'order-comments',
                title: 'Comments',
                href: '/order/comment/history',
                icon: 'messages-square',
                inertia: true,
            },
            {
                id: 'order-supplier',
                title: 'Supplier Config',
                href: '/order/addsupplier',
                icon: 'sliders',
                inertia: true,
            },
        ],
    },
    {
        id: 'kpi',
        title: 'KPI Tasks',
        icon: 'kpi-speedometer',
        color: '#10b981',
        items: [
            {
                id: 'kpi-dashboard',
                title: 'Dashboard',
                href: '/kpi/dashboard',
                icon: 'layout-dashboard',
                isActive: (url) => {
                    const cleanPath = url.split(/[?#]/)[0] || '/';
                    return cleanPath === '/kpi' || cleanPath === '/kpi/dashboard' || cleanPath.startsWith('/kpi/dashboard/');
                },
                inertia: true,
            },
            {
                id: 'kpi-tasks',
                title: 'My Tasks',
                href: '/kpi/tasks',
                icon: 'check-square',
                inertia: true,
            },
            {
                id: 'kpi-audit',
                title: 'Audit',
                href: '/kpi/audit',
                icon: 'shield-check',
                inertia: true,
            },
            {
                id: 'kpi-certificate',
                title: 'Certificate',
                href: '/kpi/certificate',
                icon: 'award',
                inertia: true,
            },
            {
                id: 'kpi-approvals',
                title: 'Approvals',
                href: '/kpi/approvals',
                icon: 'clipboard-check',
                inertia: false,
            },
            {
                id: 'kpi-associate-tasks',
                title: 'Associate Tasks',
                href: '/kpi/associate-tasks',
                icon: 'users',
                inertia: false,
            },
            {
                id: 'kpi-templates',
                title: 'Templates',
                href: '/kpi/templates',
                icon: 'layers',
                can: 'kpiManageTemplates',
                inertia: true,
            },
            {
                id: 'kpi-assignments',
                title: 'Assignments',
                href: '/kpi/assignments',
                icon: 'clipboard-list',
                can: 'kpiManageAssignments',
                inertia: true,
            },
            {
                id: 'kpi-manual',
                title: 'KPI Manual',
                href: '/kpi/manual',
                icon: 'book-open',
                can: 'kpiManageAssignments',
                inertia: false,
            },
            {
                id: 'kpi-import-export',
                title: 'Import / Export',
                href: '/kpi/import-export',
                icon: 'upload',
                can: 'kpiManageImports',
                inertia: false,
            },
        ],
    },
    {
        id: 'todo',
        title: 'Todo',
        icon: 'list-todo',
        color: '#8b5cf6',
        items: [
            {
                id: 'todo-dashboard',
                title: 'Dashboard',
                href: '/todo/dashboard',
                icon: 'layout-dashboard',
                inertia: true,
            },
            {
                id: 'todo-list',
                title: 'Task List',
                href: '/todo/list',
                icon: 'list-todo',
                isActive: (url) => {
                    const cleanPath = url.split(/[?#]/)[0] || '/';
                    return cleanPath === '/todo' || cleanPath === '/todo/list' || cleanPath.startsWith('/todo/list/');
                },
                inertia: true,
            },
            {
                id: 'todo-daily-notes',
                title: 'Daily Notes',
                href: '/operations/daily-notes',
                icon: 'file-text',
                inertia: false,
            },
            {
                id: 'todo-daily-note-titles',
                title: 'Daily Note Titles',
                href: '/operations/titles',
                icon: 'list-tree',
                can: 'manageOperationTitles',
                inertia: false,
            },
            {
                id: 'todo-rules',
                title: 'Todo Rules',
                href: '/todo/rules',
                icon: 'git-branch',
                inertia: true,
            },
            {
                id: 'todo-config',
                title: 'Configuration',
                href: '/todo/config',
                icon: 'sliders',
                inertia: true,
            },
            {
                id: 'todo-notifications',
                title: 'Notifications',
                href: '/todo/notifications',
                icon: 'bell',
                inertia: true,
            },
        ],
    },
    {
        id: 'operation',
        title: 'ERP Issue',
        icon: 'database',
        color: '#ef4444',
        items: [
            {
                id: 'it-issues-list',
                title: 'Issue Tracking List',
                href: '/operations/it/issues',
                icon: 'clipboard-list',
                exact: true,
                inertia: true,
            },
            {
                id: 'it-issues-dashboard',
                title: 'SLA Analytics Board',
                href: '/operations/it/issues/dashboard',
                icon: 'bar-chart',
                inertia: true,
            },
            {
                id: 'it-issues-root-causes',
                title: 'Root Cause Analysis',
                href: '/operations/it/issues/root-causes',
                icon: 'search',
                inertia: true,
            },
            {
                id: 'it-issues-create',
                title: 'New Ticket Studio',
                href: '/operations/it/issues/create',
                icon: 'plus-circle',
                inertia: true,
            },
            {
                id: 'it-issues-configure',
                title: 'Issue Configuration',
                href: '/operations/it/issues/configure',
                icon: 'sliders',
                inertia: true,
            },
            {
                id: 'it-issues-reports',
                title: 'SLA & Credit Reports',
                href: '/operations/it/issues/reports',
                icon: 'file-bar-chart',
                inertia: true,
            },
            {
                id: 'it-satisfaction',
                title: 'IT Satisfaction Surveys',
                href: '/operations/it/satisfaction',
                icon: 'smile',
                can: 'itSatisfactionView',
                inertia: true,
            },
        ],
    },
    {
        id: 'whitebook',
        title: 'Whitebook',
        icon: 'monitor',
        color: '#14b8a6',
        items: [
            {
                id: 'whiteboard-board',
                title: 'Board',
                href: '/whiteboard/board',
                icon: 'monitor',
                group: 'Whiteboard',
                inertia: true,
            },
            {
                id: 'whiteboard-config',
                title: 'Configuration',
                href: '/whiteboard/config',
                icon: 'sliders',
                group: 'Whiteboard',
                inertia: true,
            },
            {
                id: 'reports-analytic-board',
                title: 'Analytic Report',
                href: '/reports/analytic-board',
                icon: 'pie-chart',
                group: 'Rich Text Reports',
                inertia: true,
            },
            {
                id: 'reports-create',
                title: 'New Report Studio',
                href: '/reports/create',
                icon: 'file-plus',
                group: 'Rich Text Reports',
                inertia: true,
            },
            {
                id: 'reports-taxonomies',
                title: 'Taxonomy Admin',
                href: '/taxonomies',
                icon: 'list-tree',
                group: 'Rich Text Reports',
                inertia: true,
            },
        ],
    },
    {
        id: 'documents',
        title: 'Document Library',
        icon: 'folder',
        color: '#0284c7',
        items: [
            {
                id: 'doc-intelligence',
                title: 'STT Drive',
                href: '/document-intelligence',
                icon: 'hard-drive',
                inertia: true,
            },
            {
                id: 'doc-email-list',
                title: 'Email List',
                href: '/document/email-list',
                icon: 'mail',
                inertia: true,
            },
        ],
    },
    {
        id: 'training',
        title: 'Reinforcement Learning',
        icon: 'graduation-cap',
        color: '#7c3aed',
        items: [
            {
                id: 'training-dashboard',
                title: 'Compliance Dashboard',
                href: '/training/dashboard',
                icon: 'layout-dashboard',
                inertia: true,
            },
            {
                id: 'training-skill-matrix',
                title: 'Skill Matrix',
                href: '/training/skill-matrix',
                icon: 'layout-grid',
                check: (auth) => Boolean(auth?.user?.is_super_user || auth?.can?.skillMatrixView),
                inertia: true,
            },
            {
                id: 'training-catalog',
                title: 'Training Catalog',
                href: '/training/trainings',
                icon: 'book-open',
                inertia: true,
            },
            {
                id: 'training-positions',
                title: 'Office Positions',
                href: '/training/office-positions',
                icon: 'briefcase',
                inertia: true,
            },
            {
                id: 'training-sessions',
                title: 'Sessions & Attendance',
                href: '/training/sessions',
                icon: 'users',
                inertia: true,
            },
            {
                id: 'training-grading',
                title: 'Grading Queue',
                href: '/training/grading',
                icon: 'clipboard-check',
                check: (auth) => Boolean(auth?.can?.trainingGrader),
                inertia: true,
            },
            {
                id: 'training-my',
                title: 'My Trainings & Tests',
                href: '/training/my-trainings',
                icon: 'graduation-cap',
                inertia: true,
            },
        ],
    },
    {
        id: 'digitalAssets',
        title: 'Digital Assets',
        icon: 'shield-check',
        color: '#059669',
        items: [
            {
                id: 'da-accounts',
                title: 'Software Accounts',
                href: '/digital-assets/accounts',
                icon: 'key-round',
                inertia: true,
            },
            {
                id: 'da-platforms',
                title: 'Platforms Catalog',
                href: '/digital-assets/platforms',
                icon: 'layers',
                inertia: true,
            },
            {
                id: 'da-properties',
                title: 'Security Properties',
                href: '/digital-assets/property-definitions',
                icon: 'shield-check',
                inertia: true,
            },
            {
                id: 'da-reviews',
                title: 'Compliance Reviews',
                href: '/digital-assets/reviews',
                icon: 'clipboard-check',
                inertia: true,
            },
            {
                id: 'da-devices',
                title: 'Device Inventory',
                href: '/digital-assets/devices',
                icon: 'laptop',
                can: 'hardwareDeviceView',
                inertia: true,
            },
            {
                id: 'da-audit-logs',
                title: 'Security Audit Logs',
                href: '/digital-assets/audit-logs',
                icon: 'file-text',
                can: 'securityAuditTrailView',
                inertia: true,
            },
        ],
    },
    {
        id: 'officeAsset',
        title: 'Office Asset',
        icon: 'laptop',
        color: '#475569',
        items: [
            {
                id: 'office-asset-list',
                title: 'Asset List',
                href: '/office-asset',
                icon: 'laptop',
                isActive: (url) =>
                    (url === '/office-asset' || url.startsWith('/office-asset/') || url.startsWith('/office-asset?')) &&
                    !url.includes('groupBy=category'),
                inertia: true,
            },
            {
                id: 'office-asset-category',
                title: 'Category Summary',
                href: '/office-asset?groupBy=category',
                icon: 'shapes',
                isActive: (url) => url.includes('groupBy=category'),
                inertia: true,
            },
        ],
    },
    {
        id: 'jewelry',
        title: 'Jewelry',
        icon: 'store',
        color: '#d97706',
        items: [
            {
                id: 'jewelry-dashboard',
                title: 'Dashboard',
                href: '/jewelry/dashboard',
                icon: 'layout-dashboard',
                inertia: true,
            },
            {
                id: 'jewelry-groups',
                title: 'Groups',
                href: '/jewelry/groups',
                icon: 'shapes',
                inertia: true,
            },
            {
                id: 'jewelry-sales',
                title: 'Sales Analytics',
                href: '/jewelry/sales',
                icon: 'bar-chart',
                exact: true,
                inertia: true,
            },
            {
                id: 'jewelry-customers',
                title: 'Customer Analysis',
                href: '/jewelry/sales/customers',
                icon: 'users',
                can: 'customerView',
                inertia: true,
            },
            {
                id: 'jewelry-products',
                title: 'Product Analysis',
                href: '/jewelry/sales/products',
                icon: 'package',
                inertia: true,
            },
            {
                id: 'jewelry-invoices',
                title: 'Invoice Research',
                href: '/jewelry/sales/invoices',
                icon: 'receipt',
                inertia: true,
            },
            {
                id: 'jewelry-import',
                title: 'Import Sales Data',
                href: '/jewelry/sales/import',
                icon: 'upload',
                inertia: true,
            },
        ],
    },
    {
        id: 'calendar',
        title: 'Calendar',
        icon: 'calendar',
        color: '#e11d48',
        items: [
            {
                id: 'calendar-index',
                title: 'Calendar',
                href: '/calendar/index',
                icon: 'calendar',
                inertia: true,
            },
            {
                id: 'calendar-auto-sync',
                title: 'Calendar Auto Sync',
                href: '/calendar/auto-sync',
                icon: 'refresh-cw',
                inertia: true,
            },
        ],
    },
    {
        id: 'system',
        title: 'Help & Settings',
        icon: 'settings',
        color: '#64748b',
        items: [
            {
                id: 'system-docs',
                title: 'Docs',
                href: '#',
                icon: 'book-open',
                disabled: true,
            },
            {
                id: 'system-help',
                title: 'Help',
                href: '/help',
                icon: 'help-circle',
                inertia: true,
            },
            {
                id: 'ai-usage-dashboard',
                title: 'AI Usage Dashboard',
                href: '/ai/usage-dashboard',
                icon: 'bar-chart',
                can: 'aiDashboardView',
                inertia: true,
            },
            {
                id: 'system-super-config',
                title: 'Admin Panel',
                href: '/admin',
                icon: 'settings',
                can: 'adminAccess',
                inertia: false,
            },
        ],
    },
];

export function canViewNavItem(auth, item) {
    if (typeof item.check === 'function') {
        return item.check(auth);
    }
    if (item.can) {
        return Boolean(auth?.can?.[item.can]);
    }
    return true;
}

export function getPermittedNavGroups(auth) {
    return NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => canViewNavItem(auth, item)),
    })).filter((group) => group.items.length > 0);
}

export function getPermittedFrequentItems(auth) {
    return FREQUENT_NAV_ITEMS.filter((item) => canViewNavItem(auth, item));
}

export function isNavItemActive(currentUrl, item) {
    if (!currentUrl || !item?.href || item.href === '#') return false;
    if (typeof item.isActive === 'function') {
        return item.isActive(currentUrl);
    }
    const cleanPath = currentUrl.split(/[?#]/)[0] || '/';
    if (item.exact) {
        return cleanPath === item.href;
    }
    return (
        cleanPath === item.href ||
        cleanPath.startsWith(`${item.href}/`) ||
        currentUrl === item.href ||
        currentUrl.startsWith(`${item.href}?`)
    );
}
