import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    Award,
    BarChart3,
    Bell,
    BookOpen,
    Briefcase,
    Calendar,
    CheckSquare,
    ChevronLeft,
    ClipboardCheck,
    ClipboardList,
    ClipboardPlus,
    Database,
    Download,
    FileBarChart,
    FilePlus,
    FileText,
    Folder,
    GraduationCap,
    HelpCircle,
    KeyRound,
    Laptop,
    Layers,
    LayoutDashboard,
    LayoutGrid,
    ListTodo,
    ListTree,
    LogOut,
    Mail,
    Menu,
    MessageSquare,
    MessagesSquare,
    Mic,
    Monitor,
    Package,
    PieChart,
    PlusCircle,
    Receipt,
    RefreshCw,
    Search,
    Settings,
    Shapes,
    ShieldCheck,
    ShoppingCart,
    SlidersHorizontal,
    Smile,
    Sparkles,
    Store,
    TrendingUp,
    Upload,
    User,
    Users,
    X,
    Zap,
} from 'lucide-react';
import {
    getPermittedFrequentItems,
    getPermittedNavGroups,
    isNavItemActive,
} from '../../config/navigation';
import NotificationBell from '../Notifications/NotificationBell';
import BrowserPushPromptModal from '../Notifications/BrowserPushPromptModal';

const ICON_MAP = {
    'alert-circle': AlertCircle,
    award: Award,
    'bar-chart': BarChart3,
    bell: Bell,
    'book-open': BookOpen,
    briefcase: Briefcase,
    calendar: Calendar,
    'check-square': CheckSquare,
    'clipboard-check': ClipboardCheck,
    'clipboard-list': ClipboardList,
    'clipboard-plus': ClipboardPlus,
    database: Database,
    download: Download,
    'file-bar-chart': FileBarChart,
    'file-plus': FilePlus,
    'file-text': FileText,
    folder: Folder,
    'graduation-cap': GraduationCap,
    'help-circle': HelpCircle,
    'key-round': KeyRound,
    laptop: Laptop,
    layers: Layers,
    'layout-dashboard': LayoutDashboard,
    'layout-grid': LayoutGrid,
    'list-todo': ListTodo,
    'list-tree': ListTree,
    mail: Mail,
    'message-square': MessageSquare,
    'messages-square': MessagesSquare,
    mic: Mic,
    monitor: Monitor,
    package: Package,
    'pie-chart': PieChart,
    'plus-circle': PlusCircle,
    receipt: Receipt,
    'refresh-cw': RefreshCw,
    search: Search,
    settings: Settings,
    shapes: Shapes,
    'shield-check': ShieldCheck,
    'shopping-cart': ShoppingCart,
    sliders: SlidersHorizontal,
    smile: Smile,
    sparkles: Sparkles,
    store: Store,
    'trending-up': TrendingUp,
    upload: Upload,
    users: Users,
};

function NavIcon({ name, className = '' }) {
    if (name === 'kpi-speedometer') {
        const isOnColoredSurface = className.includes('text-white');

        return (
            <img
                src="/images/kpi-speedometer.png"
                alt=""
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 object-contain ${isOnColoredSurface ? 'brightness-0 invert' : 'opacity-70 dark:invert'} ${className}`}
            />
        );
    }

    const Icon = ICON_MAP[name] || LayoutDashboard;
    return <Icon className={`h-4 w-4 shrink-0 ${className}`} />;
}

function NavLinkItem({ item, active, onNavigate, showGroupLabel = false }) {
    const baseClasses = `flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors ${
        active
            ? 'bg-blue-50 text-blue-600 font-medium dark:bg-blue-500/15 dark:text-blue-400'
            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
    }`;

    const iconClasses = active
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-slate-400 dark:text-slate-500';

    if (item.disabled) {
        return (
            <button
                type="button"
                onClick={(e) => e.preventDefault()}
                className={`${baseClasses} w-full text-left opacity-70 cursor-default`}
            >
                <NavIcon name={item.icon} className={iconClasses} />
                <span className="truncate">{item.title}</span>
            </button>
        );
    }

    const content = (
        <>
            <NavIcon name={item.icon} className={iconClasses} />
            <span className="min-w-0 flex-1 truncate">
                <span className="block truncate">{item.title}</span>
                {showGroupLabel && item.groupTitle && (
                    <span className="block truncate text-[11px] font-normal text-slate-400 dark:text-slate-500">
                        {item.groupTitle}
                    </span>
                )}
            </span>
        </>
    );

    if (item.inertia === false) {
        return (
            <a href={item.href} className={baseClasses} onClick={onNavigate}>
                {content}
            </a>
        );
    }

    return (
        <Link href={item.href} className={baseClasses} onClick={onNavigate}>
            {content}
        </Link>
    );
}

function GroupItemsList({ group, currentUrl, onNavigate }) {
    const hasSubGroups = group.items.some((item) => Boolean(item.group));

    if (!hasSubGroups) {
        return (
            <div className="space-y-0.5">
                {group.items.map((item) => (
                    <NavLinkItem
                        key={item.id}
                        item={item}
                        active={isNavItemActive(currentUrl, item)}
                        onNavigate={onNavigate}
                    />
                ))}
            </div>
        );
    }

    const grouped = group.items.reduce((acc, item) => {
        const key = item.group || 'General';
        if (!acc[key]) acc[key] = [];
        acc[key].push(item);
        return acc;
    }, {});

    return (
        <div className="space-y-3">
            {Object.entries(grouped).map(([subGroup, items]) => (
                <div key={subGroup} className="space-y-0.5">
                    <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        {subGroup}
                    </p>
                    {items.map((item) => (
                        <NavLinkItem
                            key={item.id}
                            item={item}
                            active={isNavItemActive(currentUrl, item)}
                            onNavigate={onNavigate}
                        />
                    ))}
                </div>
            ))}
        </div>
    );
}

export default function AppAsideBar({
    showMobileFloatingTrigger = false,
    externalOpen,
    onExternalToggle,
}) {
    const page = usePage();
    const auth = page.props?.auth || {};
    const user = auth?.user || null;
    const currentUrl = page.url || (typeof window !== 'undefined' ? window.location.pathname : '/');

    const permittedGroups = useMemo(() => getPermittedNavGroups(auth), [auth]);
    const permittedFrequent = useMemo(() => getPermittedFrequentItems(auth), [auth]);

    const defaultGroupId = useMemo(() => {
        const matched = permittedGroups.find((g) =>
            g.items.some((item) => isNavItemActive(currentUrl, item))
        );
        return matched?.id || permittedGroups[0]?.id || 'sale';
    }, [permittedGroups, currentUrl]);

    const [expanded, setExpanded] = useState(false);
    const [pinned, setPinned] = useState(false);
    const [mode, setMode] = useState('group'); // 'group' | 'frequent' | 'search'
    const [activeGroupId, setActiveGroupId] = useState(defaultGroupId);
    const [searchQuery, setSearchQuery] = useState('');
    const [mobileOpen, setMobileOpen] = useState(false);
    const [profileMenuOpen, setProfileMenuOpen] = useState(false);

    const asideRef = useRef(null);
    const searchInputRef = useRef(null);
    const profileMenuRef = useRef(null);

    const isControlled = externalOpen !== undefined;

    // Sync active group when URL changes
    useEffect(() => {
        setActiveGroupId(defaultGroupId);
    }, [defaultGroupId]);

    // Sync controlled open state if passed from parent
    useEffect(() => {
        if (!isControlled) return;
        if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
            setExpanded(Boolean(externalOpen));
        } else {
            setMobileOpen(Boolean(externalOpen));
        }
    }, [externalOpen, isControlled]);

    const setDesktopExpanded = useCallback(
        (next) => {
            setExpanded(next);
            if (isControlled && onExternalToggle) {
                onExternalToggle(next);
            }
        },
        [isControlled, onExternalToggle]
    );

    const setMobileDrawerOpen = useCallback(
        (next) => {
            setMobileOpen(next);
            if (isControlled && onExternalToggle) {
                onExternalToggle(next);
            }
        },
        [isControlled, onExternalToggle]
    );

    // Listen to global open-main-aside / toggle-main-aside events (used by KpiLayout, TodoLayout, AppBar)
    useEffect(() => {
        const isDesktop = () => typeof window !== 'undefined' && window.innerWidth >= 1024;

        const handleOpenAside = () => {
            if (isDesktop()) {
                setProfileMenuOpen(false);
                setDesktopExpanded(true);
            } else {
                setMobileDrawerOpen(true);
            }
        };

        const handleToggleAside = () => {
            if (isDesktop()) {
                setProfileMenuOpen(false);
                setExpanded((prev) => {
                    const next = !prev;
                    if (isControlled && onExternalToggle) onExternalToggle(next);
                    return next;
                });
            } else {
                setMobileOpen((prev) => {
                    const next = !prev;
                    if (isControlled && onExternalToggle) onExternalToggle(next);
                    return next;
                });
            }
        };

        window.addEventListener('open-main-aside', handleOpenAside);
        window.addEventListener('toggle-main-aside', handleToggleAside);
        return () => {
            window.removeEventListener('open-main-aside', handleOpenAside);
            window.removeEventListener('toggle-main-aside', handleToggleAside);
        };
    }, [isControlled, onExternalToggle, setDesktopExpanded, setMobileDrawerOpen]);

    // Close expanded panel when clicking outside the aside or pressing Escape; support Cmd/Ctrl+K
    useEffect(() => {
        const handleOutside = (e) => {
            if (expanded && asideRef.current && !asideRef.current.contains(e.target)) {
                setPinned(false);
                setDesktopExpanded(false);
            }
            if (profileMenuOpen && profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
                setProfileMenuOpen(false);
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (profileMenuOpen) setProfileMenuOpen(false);
                if (expanded) {
                    setPinned(false);
                    setDesktopExpanded(false);
                }
                if (mobileOpen) setMobileDrawerOpen(false);
            }
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                    setProfileMenuOpen(false);
                    setMode('search');
                    setPinned(true);
                    setDesktopExpanded(true);
                    window.setTimeout(() => searchInputRef.current?.focus(), 50);
                } else {
                    setMobileDrawerOpen(true);
                }
            }
        };

        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [expanded, profileMenuOpen, mobileOpen, setDesktopExpanded, setMobileDrawerOpen]);

    const activeGroup =
        permittedGroups.find((g) => g.id === activeGroupId) || permittedGroups[0];

    const searchResults = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const allItems = permittedGroups.flatMap((g) =>
            g.items.map((item) => ({ ...item, groupTitle: g.title }))
        );
        if (!q) return allItems.slice(0, 14);
        return allItems.filter(
            (item) =>
                item.title.toLowerCase().includes(q) ||
                item.groupTitle.toLowerCase().includes(q)
        );
    }, [permittedGroups, searchQuery]);

    const openMode = (nextMode, groupId, pin = false) => {
        setProfileMenuOpen(false);
        setMode(nextMode);
        if (groupId) setActiveGroupId(groupId);
        if (pin) setPinned(true);
        setDesktopExpanded(true);

        if (nextMode === 'search') {
            window.setTimeout(() => searchInputRef.current?.focus(), 50);
        }
    };

    const handleRailClick = (nextMode, groupId) => {
        const isSamePinned =
            expanded &&
            pinned &&
            mode === nextMode &&
            (nextMode !== 'group' || activeGroupId === groupId);

        if (isSamePinned) {
            setPinned(false);
            setDesktopExpanded(false);
            return;
        }

        openMode(nextMode, groupId, true);
    };

    const handleDesktopNavigate = useCallback(() => {
        if (!pinned) {
            setDesktopExpanded(false);
        }
    }, [pinned, setDesktopExpanded]);

    const userInitials = useMemo(() => {
        const name = (user?.name || 'U').trim();
        const parts = name.split(/\s+/);
        if (parts.length >= 2) {
            return (parts[0][0] + parts[1][0]).toUpperCase();
        }
        return name.slice(0, 1).toUpperCase() || 'U';
    }, [user]);

    return (
        <>
            {/* Subtle Blur Backdrop behind expanded desktop aside panel */}
            <div
                aria-hidden="true"
                onClick={() => {
                    setPinned(false);
                    setDesktopExpanded(false);
                }}
                className={`fixed inset-0 z-[1240] hidden lg:block bg-stone-900/15 backdrop-blur-[3px] transition-opacity duration-300 ease-out ${
                    expanded
                        ? 'opacity-100 pointer-events-auto'
                        : 'opacity-0 pointer-events-none'
                }`}
            />

            {/* Desktop Floating Left Icon Rail + Hover-Expandable Sub-links Panel */}
            <aside
                ref={asideRef}
                aria-label="Primary Navigation"
                onMouseEnter={() => {
                    if (!profileMenuOpen) setDesktopExpanded(true);
                }}
                onMouseLeave={() => {
                    if (!pinned) setDesktopExpanded(false);
                }}
                className="fixed left-0 top-0 bottom-0 z-[1250] hidden lg:flex items-stretch"
            >
                {/* Seamless Ivory Left Icon Rail with soft right-side shadow */}
                <div className="relative z-10 flex w-[84px] flex-col items-center justify-between bg-[#FAF8F5] py-4 shadow-[4px_0_16px_-4px_rgba(28,25,23,0.08)] dark:bg-slate-950 dark:shadow-[4px_0_18px_-4px_rgba(0,0,0,0.45)]">
                    <div className="flex w-full flex-col items-center gap-1.5 px-2 min-h-0 flex-1">
                        {/* 1. App Logo */}
                        <Link
                            href="/order/list"
                            title="ShweTatar — Gold & Jewellery"
                            className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors overflow-hidden dark:bg-slate-800 dark:hover:bg-slate-700"
                        >
                            <img
                                src="/images/logo.png"
                                alt="ShweTatar Logo"
                                className="h-8 w-8 object-contain"
                                onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                }}
                            />
                        </Link>

                        {/* 2. Search Icon */}
                        <button
                            type="button"
                            aria-label="Search menu"
                            title="Search menu (Ctrl+K)"
                            onMouseEnter={() => openMode('search')}
                            onClick={() => handleRailClick('search')}
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                                expanded && mode === 'search'
                                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                            }`}
                        >
                            <Search className="h-5 w-5" />
                        </button>

                        {/* 3. Frequent Actions Icon Box */}
                        <button
                            type="button"
                            aria-label="Frequent actions"
                            title="Frequent actions"
                            onMouseEnter={() => openMode('frequent')}
                            onClick={() => handleRailClick('frequent')}
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                                expanded && mode === 'frequent'
                                    ? 'border-blue-300 bg-blue-50 text-blue-600 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-400'
                                    : 'border-slate-200 bg-slate-50/70 text-amber-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            <Zap className="h-5 w-5" />
                        </button>

                        <div className="my-1 h-px w-8 shrink-0 bg-slate-200 dark:bg-slate-700" />

                        {/* 4. Group Icons (Scrollable, hidden scrollbar) */}
                        <nav
                            aria-label="Menu groups"
                            className="aside-ivory-scroll flex w-full flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-0.5"
                        >
                            {permittedGroups.map((group) => {
                                const isExpandedGroup =
                                    expanded &&
                                    mode === 'group' &&
                                    activeGroup?.id === group.id;
                                const containsCurrent = group.items.some((it) =>
                                    isNavItemActive(currentUrl, it)
                                );

                                return (
                                    <button
                                        key={group.id}
                                        type="button"
                                        aria-label={group.title}
                                        title={group.title}
                                        onMouseEnter={() => openMode('group', group.id)}
                                        onClick={() => handleRailClick('group', group.id)}
                                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                                            isExpandedGroup || containsCurrent
                                                ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                                        }`}
                                    >
                                        <NavIcon
                                            name={group.icon}
                                            className="h-5 w-5"
                                        />
                                    </button>
                                );
                            })}
                        </nav>
                    </div>

                    {/* Bottom Notification Bell + Profile Avatar */}
                    {user && (
                        <div className="mt-2 flex shrink-0 flex-col items-center gap-2">
                            <NotificationBell variant="rail" />
                            <div
                                ref={profileMenuRef}
                                className="relative shrink-0"
                                onMouseEnter={() => {
                                    setPinned(false);
                                    setDesktopExpanded(false);
                                }}
                            >
                            <button
                                type="button"
                                onClick={() => {
                                    setPinned(false);
                                    setDesktopExpanded(false);
                                    setProfileMenuOpen((prev) => !prev);
                                }}
                                aria-label="Account menu"
                                aria-expanded={profileMenuOpen}
                                aria-haspopup="menu"
                                title={user?.name || 'Account'}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold transition-colors ${
                                    profileMenuOpen
                                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                                        : 'border-slate-200 bg-white text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400 dark:hover:bg-slate-700'
                                }`}
                            >
                                {userInitials}
                            </button>

                            {profileMenuOpen && (
                                <div
                                    role="menu"
                                    className="absolute bottom-0 left-full z-[1260] ml-2.5 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                                >
                                    <div className="mb-1 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                            {user.name}
                                        </p>
                                        {user.email && (
                                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                                {user.email}
                                            </p>
                                        )}
                                    </div>

                                    <a
                                        href="/profile"
                                        role="menuitem"
                                        onClick={() => setProfileMenuOpen(false)}
                                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                                    >
                                        <User className="h-4 w-4 text-slate-400" />
                                        <span>Profile</span>
                                    </a>

                                    <a
                                        href="/dologout"
                                        role="menuitem"
                                        onClick={() => setProfileMenuOpen(false)}
                                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                                    >
                                        <LogOut className="h-4 w-4" />
                                        <span>Logout</span>
                                    </a>
                                </div>
                            )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Expanded Sub-Links Full-Height Panel with Smooth Open/Close Animation */}
                <div
                    aria-hidden={!expanded}
                    className={`h-full overflow-hidden transition-[width,opacity] duration-300 ease-out ${
                        expanded
                            ? 'w-72 opacity-100 pointer-events-auto'
                            : 'w-0 opacity-0 pointer-events-none'
                    }`}
                >
                    <div
                        data-testid="aside-expanded-panel"
                        className={`flex h-full w-72 flex-col border-r border-stone-200/80 bg-[#FAF8F5]/85 p-4 shadow-xl shadow-stone-900/10 backdrop-blur-xl transition-transform duration-300 ease-out dark:border-slate-800 dark:bg-slate-900/85 ${
                            expanded ? 'translate-x-0' : '-translate-x-4'
                        }`}
                    >
                        {/* Panel Header */}
                        <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                            <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                                {mode === 'search' ? (
                                    <>
                                        <Search className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                                        <span className="truncate">Search Menu</span>
                                    </>
                                ) : mode === 'frequent' ? (
                                    <>
                                        <Zap className="h-4 w-4 shrink-0 text-amber-500" />
                                        <span className="truncate">Frequent</span>
                                    </>
                                ) : activeGroup ? (
                                    <>
                                        <NavIcon
                                            name={activeGroup.icon}
                                            className="text-blue-600 dark:text-blue-400"
                                        />
                                        <span className="truncate">{activeGroup.title}</span>
                                    </>
                                ) : null}
                            </div>
                            <button
                                type="button"
                                aria-label="Collapse menu"
                                title="Collapse menu"
                                onClick={() => {
                                    setPinned(false);
                                    setDesktopExpanded(false);
                                }}
                                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Panel Content */}
                        <div className="aside-ivory-scroll flex-1 space-y-2 overflow-x-hidden overflow-y-auto pr-0.5">
                            {mode === 'search' ? (
                                <>
                                    <div className="relative">
                                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                        <input
                                            ref={searchInputRef}
                                            type="text"
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            placeholder="Search features..."
                                            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder:text-slate-500"
                                        />
                                    </div>
                                    <div className="space-y-0.5 pt-1">
                                        {searchResults.length === 0 ? (
                                            <p className="px-2 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                                                No matching menu items.
                                            </p>
                                        ) : (
                                            searchResults.map((item) => (
                                                <NavLinkItem
                                                    key={item.id}
                                                    item={item}
                                                    active={isNavItemActive(currentUrl, item)}
                                                    onNavigate={handleDesktopNavigate}
                                                    showGroupLabel={Boolean(searchQuery.trim())}
                                                />
                                            ))
                                        )}
                                    </div>
                                </>
                            ) : mode === 'frequent' ? (
                                <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                                    {permittedFrequent.map((item) => {
                                        const card = (
                                            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 text-center transition-all hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/10">
                                                <span
                                                    className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm"
                                                    style={{ backgroundColor: item.color }}
                                                >
                                                    <NavIcon name={item.icon} className="h-4 w-4" />
                                                </span>
                                                <span className="w-full truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                                                    {item.title}
                                                </span>
                                            </div>
                                        );

                                        return item.inertia === false ? (
                                            <a
                                                key={item.id}
                                                href={item.href}
                                                onClick={handleDesktopNavigate}
                                            >
                                                {card}
                                            </a>
                                        ) : (
                                            <Link
                                                key={item.id}
                                                href={item.href}
                                                onClick={handleDesktopNavigate}
                                            >
                                                {card}
                                            </Link>
                                        );
                                    })}
                                </div>
                            ) : activeGroup ? (
                                <GroupItemsList
                                    group={activeGroup}
                                    currentUrl={currentUrl}
                                    onNavigate={handleDesktopNavigate}
                                />
                            ) : null}
                        </div>
                    </div>
                </div>
            </aside>

            {/* Mobile Floating Trigger (only when page hides TopNav and doesn't hide trigger) */}
            {showMobileFloatingTrigger && (
                <div className="fixed left-3 top-3 z-[1250] lg:hidden">
                    <button
                        type="button"
                        aria-label="Open navigation menu"
                        onClick={() => setMobileDrawerOpen(true)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-md backdrop-blur-md hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
                    >
                        <Menu className="h-5 w-5" />
                    </button>
                </div>
            )}

            {/* Mobile Slide-Over Drawer */}
            {mobileOpen && (
                <div className="fixed inset-0 z-[1300] lg:hidden" role="dialog" aria-modal="true">
                    {/* Backdrop */}
                    <div
                        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity"
                        onClick={() => setMobileDrawerOpen(false)}
                    />

                    {/* Drawer Panel */}
                    <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-slate-900">
                        {/* Header */}
                        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
                            <Link
                                href="/order/dashboard"
                                onClick={() => setMobileDrawerOpen(false)}
                                className="flex items-center gap-2.5"
                            >
                                <img
                                    src="/images/logo.png"
                                    alt="ShweTatar Logo"
                                    className="h-8 w-8 rounded-lg bg-white object-contain"
                                />
                                <div>
                                    <p className="text-sm font-bold leading-tight text-slate-900 dark:text-white">
                                        ShweTatar
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        Gold & Jewellery
                                    </p>
                                </div>
                            </Link>
                            <button
                                type="button"
                                aria-label="Close navigation menu"
                                onClick={() => setMobileDrawerOpen(false)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="aside-ivory-scroll flex-1 space-y-4 overflow-y-auto p-4">
                            {user && (
                                <NotificationBell
                                    variant="drawer"
                                    onNavigate={() => setMobileDrawerOpen(false)}
                                />
                            )}

                            {/* Search */}
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search menu..."
                                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                            </div>

                            {searchQuery.trim() ? (
                                <div className="space-y-0.5">
                                    {searchResults.length === 0 ? (
                                        <p className="px-2 py-4 text-center text-xs text-slate-400">
                                            No matching menu items.
                                        </p>
                                    ) : (
                                        searchResults.map((item) => (
                                            <NavLinkItem
                                                key={item.id}
                                                item={item}
                                                active={isNavItemActive(currentUrl, item)}
                                                onNavigate={() => setMobileDrawerOpen(false)}
                                                showGroupLabel
                                            />
                                        ))
                                    )}
                                </div>
                            ) : (
                                <>
                                    {/* Frequent Grid */}
                                    {permittedFrequent.length > 0 && (
                                        <div className="space-y-2">
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                                Frequent
                                            </p>
                                            <div className="grid grid-cols-2 gap-2">
                                                {permittedFrequent.map((item) => {
                                                    const inner = (
                                                        <span className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
                                                            <span
                                                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                                                                style={{ backgroundColor: item.color }}
                                                            >
                                                                <NavIcon
                                                                    name={item.icon}
                                                                    className="h-3.5 w-3.5"
                                                                />
                                                            </span>
                                                            <span className="truncate">{item.title}</span>
                                                        </span>
                                                    );

                                                    return item.inertia === false ? (
                                                        <a
                                                            key={item.id}
                                                            href={item.href}
                                                            onClick={() => setMobileDrawerOpen(false)}
                                                        >
                                                            {inner}
                                                        </a>
                                                    ) : (
                                                        <Link
                                                            key={item.id}
                                                            href={item.href}
                                                            onClick={() => setMobileDrawerOpen(false)}
                                                        >
                                                            {inner}
                                                        </Link>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* All Groups */}
                                    {permittedGroups.map((group) => (
                                        <div key={group.id} className="space-y-1">
                                            <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                                {group.title}
                                            </p>
                                            <GroupItemsList
                                                group={group}
                                                currentUrl={currentUrl}
                                                onNavigate={() => setMobileDrawerOpen(false)}
                                            />
                                        </div>
                                    ))}
                                </>
                            )}
                        </div>

                        {/* Footer */}
                        {user && (
                            <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
                                <div className="mb-2.5">
                                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                        {user.name}
                                    </p>
                                    {user.email && (
                                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                            {user.email}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <a
                                        href="/profile"
                                        onClick={() => setMobileDrawerOpen(false)}
                                        className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                                    >
                                        <User className="h-3.5 w-3.5 text-slate-400" />
                                        <span>Profile</span>
                                    </a>
                                    <a
                                        href="/dologout"
                                        onClick={() => setMobileDrawerOpen(false)}
                                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                                    >
                                        <LogOut className="h-3.5 w-3.5" />
                                        <span>Logout</span>
                                    </a>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {user && <BrowserPushPromptModal />}
        </>
    );
}
