import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    AlertTriangle,
    Building2,
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    Globe,
    Link2,
    Loader2,
    Lock,
    Plus,
    RotateCcw,
    Shield,
    SlidersHorizontal,
    Trash2,
    UserMinus,
    Users,
} from 'lucide-react';
import SearchableGranteeSelect from './SearchableGranteeSelect';

const ROLE_OPTIONS = [
    { value: 'viewer', label: 'Viewer', desc: 'Read-only access' },
    { value: 'commenter', label: 'Commenter', desc: 'View and comment' },
    { value: 'editor', label: 'Editor', desc: 'View, modify, and organize' },
];

const SECURITY_CONTROL_GROUPS = [
    {
        title: 'File & Output Protection',
        items: [
            { key: 'allow_download', label: 'Allow Download', desc: 'Raw file download & public link download' },
            { key: 'allow_export', label: 'Allow Export', desc: 'OnlyOffice Save As, CSV, XLSX & DOCX export' },
            { key: 'allow_print', label: 'Allow Print', desc: 'OnlyOffice print, PDF print & browser Ctrl+P' },
            { key: 'allow_copy', label: 'Allow Copy / Clipboard', desc: 'OnlyOffice copy & viewer text selection' },
            { key: 'allow_duplicate', label: 'Allow Make a Copy', desc: 'Open as Live / clone into personal Drive' },
        ],
    },
    {
        title: 'OnlyOffice Collaboration',
        items: [
            { key: 'allow_review', label: 'Allow Suggesting / Review', desc: 'Let Viewers/Commenters propose tracked changes', nullable: true },
            { key: 'allow_fill_forms', label: 'Allow Fill Forms', desc: 'Let Viewers fill template form fields', nullable: true },
            { key: 'allow_modify_filter', label: 'Allow Sheet Filters', desc: 'Sort & filter spreadsheets without editing cells' },
            { key: 'allow_chat', label: 'Allow Co-Editor Chat', desc: 'Show OnlyOffice side chat panel' },
        ],
    },
    {
        title: 'AI Governance',
        items: [
            { key: 'allow_ai_summarize', label: 'Allow AI Summarize & Q&A', desc: 'If off, excluded from AI Summarize & Ask Documents' },
        ],
    },
    {
        title: 'Restriction Scope',
        items: [
            { key: 'apply_restrictions_to_editors', label: 'Also apply restrictions to Editors', desc: 'Enforce No Export/Print/Copy even on Editors (Owners exempt)' },
        ],
    },
];

const GRANT_ACTION_OVERRIDES = [
    { key: 'can_download', label: 'Download' },
    { key: 'can_export', label: 'Export' },
    { key: 'can_print', label: 'Print' },
    { key: 'can_copy', label: 'Copy' },
    { key: 'can_duplicate', label: 'Duplicate' },
    { key: 'can_review', label: 'Review' },
    { key: 'can_fill_forms', label: 'Fill Forms' },
    { key: 'can_modify_filter', label: 'Filters' },
    { key: 'can_chat', label: 'Chat' },
    { key: 'can_summarize', label: 'AI' },
];

const DEFAULT_SECURITY_CONTROLS = {
    allow_download: true,
    allow_export: true,
    allow_print: true,
    allow_copy: true,
    allow_duplicate: true,
    allow_review: null,
    allow_fill_forms: null,
    allow_modify_filter: true,
    allow_chat: true,
    allow_ai_summarize: true,
    apply_restrictions_to_editors: false,
};

const GENERAL_ACCESS_OPTIONS = [
    { value: 'restricted', label: 'Restricted', desc: 'Only people with access can open', Icon: Lock },
    { value: 'department', label: 'Department', desc: 'Members of selected department', Icon: Building2 },
    { value: 'organization', label: 'Your Organization', desc: 'Anyone signed in at your company', Icon: Shield },
    { value: 'anyone_with_link', label: 'Anyone with the link', desc: 'Anyone on the internet with the link', Icon: Globe },
];

function getEndpoint(itemType, itemIdentifier) {
    if (itemType === 'folder') return `/api/v1/di/folders/${itemIdentifier}/permissions`;
    if (itemType === 'sheet') return `/api/v1/di/sheets/${itemIdentifier}/permissions`;
    if (itemType === 'word') return `/api/v1/di/word-docs/${itemIdentifier}/permissions`;
    return `/api/v1/di/documents/${itemIdentifier}/permissions`;
}

function getGeneralAccessMeta(ga) {
    return GENERAL_ACCESS_OPTIONS.find((opt) => opt.value === ga) || GENERAL_ACCESS_OPTIONS[0];
}

function roleLabel(role) {
    return ROLE_OPTIONS.find((r) => r.value === role)?.label || 'Viewer';
}

export default function DriveSharePanel({
    itemType,
    itemIdentifier,
    permissionState = null,
    canShare = false,
    users = [],
    departments = [],
    roles = [],
    branches = [],
    onSaved,
}) {
    const [generalAccess, setGeneralAccess] = useState(permissionState?.general_access || 'restricted');
    const [generalAccessRole, setGeneralAccessRole] = useState(permissionState?.general_access_role || 'viewer');
    const [departmentId, setDepartmentId] = useState(permissionState?.department_id ? String(permissionState.department_id) : '');
    const [limitedAccess, setLimitedAccess] = useState(Boolean(permissionState?.limited_access));
    const [securityControls, setSecurityControls] = useState(() => ({
        ...DEFAULT_SECURITY_CONTROLS,
        ...(permissionState?.security_controls || {}),
    }));
    const [showControlsSection, setShowControlsSection] = useState(false);
    const [showGovernanceSection, setShowGovernanceSection] = useState(false);
    const [editorsCanShare, setEditorsCanShare] = useState(false);
    const [sensitivityLabel, setSensitivityLabel] = useState('');
    const [watermarkEnabled, setWatermarkEnabled] = useState('auto');
    const [requireReauth, setRequireReauth] = useState(false);
    const [allowedBranchIds, setAllowedBranchIds] = useState([]);
    const [allowedIpCidrsText, setAllowedIpCidrsText] = useState('');
    const [linkExpiresAt, setLinkExpiresAt] = useState('');
    const [linkPasscode, setLinkPasscode] = useState('');
    const [clearLinkPasscode, setClearLinkPasscode] = useState(false);
    const [linkMaxViews, setLinkMaxViews] = useState('');
    const [linkMaxDownloads, setLinkMaxDownloads] = useState('');
    const [rotatingLink, setRotatingLink] = useState(false);
    const [expandedGrantControls, setExpandedGrantControls] = useState(() => new Set());
    const [grants, setGrants] = useState([]);
    const [removals, setRemovals] = useState([]);
    const [saving, setSaving] = useState(false);
    const [copied, setCopied] = useState(false);

    // Add People & Groups bar state
    const [addType, setAddType] = useState('user');
    const [addGranteeId, setAddGranteeId] = useState(users[0]?.id || '');
    const [addRole, setAddRole] = useState('viewer');

    useEffect(() => {
        if (!permissionState) return;
        setGeneralAccess(permissionState.general_access || 'restricted');
        setGeneralAccessRole(permissionState.general_access_role || 'viewer');
        setDepartmentId(permissionState.department_id ? String(permissionState.department_id) : '');
        setLimitedAccess(Boolean(permissionState.limited_access));
        setSecurityControls({
            ...DEFAULT_SECURITY_CONTROLS,
            ...(permissionState.effective_security_controls || {}),
            ...(permissionState.security_controls || {}),
        });
        const gov = permissionState.governance || {};
        setEditorsCanShare(Boolean(gov.editors_can_share));
        setSensitivityLabel(gov.sensitivity_label || '');
        setWatermarkEnabled(gov.watermark_enabled === true ? 'on' : gov.watermark_enabled === false ? 'off' : 'auto');
        setRequireReauth(Boolean(gov.require_reauth));
        setAllowedBranchIds(Array.isArray(gov.allowed_branch_ids) ? gov.allowed_branch_ids.map(Number) : []);
        setAllowedIpCidrsText(Array.isArray(gov.allowed_ip_cidrs) ? gov.allowed_ip_cidrs.join('\n') : '');
        setLinkExpiresAt(gov.share_link_expires_at ? String(gov.share_link_expires_at).slice(0, 16) : '');
        setLinkMaxViews(gov.share_link_max_views ?? '');
        setLinkMaxDownloads(gov.share_link_max_downloads ?? '');
        setLinkPasscode('');
        setClearLinkPasscode(false);
        setGrants(
            (permissionState.direct_grants || []).map((g) => ({
                grantee_type: g.grantee_type,
                grantee_id: Number(g.grantee_id),
                grantee_name: g.grantee_name,
                grantee_email: g.grantee_email,
                role: g.role || 'viewer',
                action_permissions: g.action_permissions || {},
                expires_at: g.expires_at ? String(g.expires_at).slice(0, 16) : '',
                is_expired: Boolean(g.is_expired),
                can_download: Boolean(g.can_download),
                can_summarize: g.can_summarize !== undefined ? Boolean(g.can_summarize) : true,
                granted_by_name: g.granted_by_name,
                updated_at: g.updated_at || g.created_at,
            }))
        );
        setRemovals(
            (permissionState.access_removals || [])
                .filter((r) => r.explicit !== false)
                .map((r) => ({
                    grantee_type: r.grantee_type,
                    grantee_id: Number(r.grantee_id || 0),
                    grantee_name: r.grantee_name,
                    grantee_email: r.grantee_email,
                    still_has_access_via: r.still_has_access_via || [],
                }))
        );
    }, [permissionState]);

    useEffect(() => {
        if (addType === 'user') setAddGranteeId(users[0]?.id || '');
        else if (addType === 'department') setAddGranteeId(departments[0]?.id || '');
        else setAddGranteeId(roles[0]?.id || '');
    }, [addType, users, departments, roles]);

    const resolvePrincipal = (type, id) => {
        const n = Number(id);
        if (type === 'user') {
            const u = users.find((x) => Number(x.id) === n);
            return { name: u?.name || `User #${n}`, email: u?.email || null };
        }
        if (type === 'department') {
            const d = departments.find((x) => Number(x.id) === n);
            return { name: d?.name || `Department #${n}`, email: null };
        }
        if (type === 'role') {
            const r = roles.find((x) => Number(x.id) === n);
            return { name: r?.name || `Role #${n}`, email: null };
        }
        return { name: 'General access (inherited)', email: null };
    };

    const addGrant = () => {
        const idNum = Number(addGranteeId);
        if (!idNum) return;
        const info = resolvePrincipal(addType, idNum);
        const existingIdx = grants.findIndex((g) => g.grantee_type === addType && Number(g.grantee_id) === idNum);
        if (existingIdx >= 0) {
            setGrants((prev) =>
                prev.map((g, i) => (i === existingIdx ? { ...g, role: addRole } : g))
            );
            toast.success(`Updated ${info.name} to ${roleLabel(addRole)}.`);
            return;
        }
        setGrants((prev) => [
            ...prev,
            {
                grantee_type: addType,
                grantee_id: idNum,
                grantee_name: info.name,
                grantee_email: info.email,
                role: addRole,
                can_download: addRole === 'editor',
                can_summarize: true,
            },
        ]);
    };

    const removedKeySet = useMemo(() => {
        const s = new Set();
        for (const r of removals) {
            s.add(r.grantee_type === 'general_access' ? 'general_access' : `${r.grantee_type}:${r.grantee_id}`);
        }
        return s;
    }, [removals]);

    const directKeySet = useMemo(() => {
        const s = new Set();
        for (const g of grants) {
            s.add(`${g.grantee_type}:${g.grantee_id}`);
        }
        return s;
    }, [grants]);

    const visibleInheritedGrants = useMemo(() => {
        if (!permissionState?.has_parent || limitedAccess) return [];
        return (permissionState.inherited_grants || []).filter((inh) => {
            const k = `${inh.grantee_type}:${inh.grantee_id}`;
            return !removedKeySet.has(k) && !directKeySet.has(k);
        });
    }, [permissionState, limitedAccess, removedKeySet, directKeySet]);

    const limitedBlockedGrants = useMemo(() => {
        if (!permissionState?.has_parent || !limitedAccess) return [];
        return (permissionState.inherited_grants || []).filter((inh) => {
            const k = `${inh.grantee_type}:${inh.grantee_id}`;
            return !removedKeySet.has(k) && !directKeySet.has(k);
        });
    }, [permissionState, limitedAccess, removedKeySet, directKeySet]);

    const removeInheritedPrincipal = (inh) => {
        const key = `${inh.grantee_type}:${inh.grantee_id}`;
        if (removedKeySet.has(key)) return;
        setRemovals((prev) => [
            ...prev,
            {
                grantee_type: inh.grantee_type,
                grantee_id: Number(inh.grantee_id),
                grantee_name: inh.grantee_name,
                grantee_email: inh.grantee_email,
                still_has_access_via: [],
            },
        ]);
    };

    const overrideInheritedPrincipal = (inh, newRole) => {
        setGrants((prev) => [
            ...prev.filter((g) => !(g.grantee_type === inh.grantee_type && Number(g.grantee_id) === Number(inh.grantee_id))),
            {
                grantee_type: inh.grantee_type,
                grantee_id: Number(inh.grantee_id),
                grantee_name: inh.grantee_name,
                grantee_email: inh.grantee_email,
                role: newRole,
                can_download: newRole === 'editor',
                can_summarize: true,
            },
        ]);
    };

    const restoreRemoved = (r) => {
        setRemovals((prev) =>
            prev.filter(
                (item) => !(item.grantee_type === r.grantee_type && Number(item.grantee_id || 0) === Number(r.grantee_id || 0))
            )
        );
    };

    const handleCopyLink = async () => {
        const url = permissionState?.share_url;
        if (!url) {
            toast.error('Share link not available yet.');
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            toast.success('Link copied to clipboard.');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast.error('Could not copy link.');
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!itemIdentifier || !canShare) return;
        setSaving(true);
        try {
            const payload = {
                general_access: generalAccess,
                general_access_role: generalAccessRole,
                department_id: generalAccess === 'department' ? (departmentId ? Number(departmentId) : null) : (permissionState?.department_id || null),
                limited_access: Boolean(limitedAccess),
                security_controls: securityControls,
                editors_can_share: Boolean(editorsCanShare),
                sensitivity_label: sensitivityLabel || null,
                watermark_enabled: watermarkEnabled === 'auto' ? null : watermarkEnabled === 'on',
                require_reauth: Boolean(requireReauth),
                allowed_branch_ids: allowedBranchIds.length > 0 ? allowedBranchIds : null,
                allowed_ip_cidrs: allowedIpCidrsText.trim() ? allowedIpCidrsText.trim() : null,
                share_link_expires_at: linkExpiresAt || null,
                share_link_max_views: linkMaxViews !== '' ? Number(linkMaxViews) : null,
                share_link_max_downloads: linkMaxDownloads !== '' ? Number(linkMaxDownloads) : null,
                ...(linkPasscode ? { share_link_passcode: linkPasscode } : {}),
                ...(clearLinkPasscode ? { clear_share_link_passcode: true } : {}),
                grants: grants.map((g) => ({
                    grantee_type: g.grantee_type,
                    grantee_id: Number(g.grantee_id),
                    role: g.role || 'viewer',
                    action_permissions: g.action_permissions || {},
                    expires_at: g.expires_at || null,
                    can_download: Boolean(g.can_download),
                    ...(itemType === 'document' ? { can_summarize: Boolean(g.can_summarize) } : {}),
                })),
                access_removals: removals.map((r) => ({
                    grantee_type: r.grantee_type,
                    grantee_id: r.grantee_type === 'general_access' ? 0 : Number(r.grantee_id || 0),
                })),
            };
            const res = await axios.put(getEndpoint(itemType, itemIdentifier), payload);
            toast.success('Sharing settings saved.');
            onSaved?.(res.data?.data);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save sharing settings.');
        } finally {
            setSaving(false);
        }
    };

    const gaMeta = getGeneralAccessMeta(generalAccess);
    const GaIcon = gaMeta.Icon;

    if (!canShare && !permissionState) {
        return (
            <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-stone-200 dark:border-slate-800 p-3 text-slate-500">
                    Only the owner or an administrator can modify sharing settings for this item.
                </div>
            </div>
        );
    }

    return (
        <form onSubmit={handleSave} className="space-y-4 text-xs">
            {/* Layer 1: People & Groups */}
            <div className="space-y-2.5">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                    People with access
                </div>

                {canShare && (
                    <div className="rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/60 dark:bg-slate-950/60 p-2.5 space-y-2">
                        <div className="flex items-center gap-1.5">
                            <select
                                value={addType}
                                onChange={(e) => setAddType(e.target.value)}
                                className="rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                            >
                                <option value="user">Person</option>
                                <option value="department">Department</option>
                                <option value="role">Role Group</option>
                            </select>
                            <SearchableGranteeSelect
                                options={addType === 'user' ? users : addType === 'role' ? roles : departments}
                                value={addGranteeId}
                                onChange={(id) => setAddGranteeId(id)}
                                placeholder={addType === 'user' ? 'Name or email...' : 'Select group...'}
                                searchPlaceholder={addType === 'user' ? 'Search by name or email...' : 'Search group...'}
                            />
                        </div>
                        <div className="flex items-center gap-1.5">
                            <select
                                value={addRole}
                                onChange={(e) => setAddRole(e.target.value)}
                                className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                            >
                                {ROLE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label} — {opt.desc}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={addGrant}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                            >
                                <Plus className="h-3 w-3" /> Add
                            </button>
                        </div>
                    </div>
                )}

                <div className="space-y-1.5">
                    {/* Owner Row */}
                    {permissionState?.owner && (
                        <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 bg-stone-50/80 dark:bg-slate-800/50">
                            <div className="min-w-0">
                                <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                                    {permissionState.owner.name}
                                </div>
                                {permissionState.owner.email && (
                                    <div className="truncate text-[10px] text-slate-400">{permissionState.owner.email}</div>
                                )}
                            </div>
                            <span className="shrink-0 text-[10px] font-semibold uppercase text-slate-500">Owner</span>
                        </div>
                    )}

                    {/* Direct Grants */}
                    {grants.map((g, idx) => (
                        <div key={`${g.grantee_type}-${g.grantee_id}-${idx}`} className="rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex items-center gap-2">
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300">
                                        {g.grantee_type === 'department' ? (
                                            <Building2 className="h-3.5 w-3.5" />
                                        ) : g.grantee_type === 'role' ? (
                                            <Users className="h-3.5 w-3.5" />
                                        ) : (
                                            <span className="text-[10px] font-bold">
                                                {(g.grantee_name || '?').slice(0, 1).toUpperCase()}
                                            </span>
                                        )}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="truncate font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                            <span className="truncate">{g.grantee_name || resolvePrincipal(g.grantee_type, g.grantee_id).name}</span>
                                            {g.is_expired && (
                                                <span className="shrink-0 rounded bg-rose-100 text-rose-700 px-1 py-0.5 text-[8px] font-bold uppercase">
                                                    Expired
                                                </span>
                                            )}
                                        </div>
                                        <div className="truncate text-[10px] text-slate-400">
                                            {g.grantee_email || (g.grantee_type === 'department' ? 'Department group' : 'Role group')}
                                        </div>
                                    </div>
                                </div>
                                {canShare ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                        <select
                                            value={g.role}
                                            onChange={(e) => {
                                                const nextRole = e.target.value;
                                                setGrants((prev) =>
                                                    prev.map((item, i) =>
                                                        i === idx
                                                            ? {
                                                                  ...item,
                                                                  role: nextRole,
                                                                  can_download: nextRole === 'editor' ? true : item.can_download,
                                                              }
                                                            : item
                                                    )
                                                );
                                            }}
                                            className="rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[11px] font-medium"
                                        >
                                            {ROLE_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => setGrants((prev) => prev.filter((_, i) => i !== idx))}
                                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                            title="Remove access"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                ) : (
                                    <span className="text-[11px] text-slate-500">{roleLabel(g.role)}</span>
                                )}
                            </div>

                            {canShare && (
                                <div className="pl-8 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                                        <label className="inline-flex items-center gap-1">
                                            <span>Expires:</span>
                                            <input
                                                type="datetime-local"
                                                value={g.expires_at || ''}
                                                onChange={(e) =>
                                                    setGrants((prev) =>
                                                        prev.map((item, i) =>
                                                            i === idx ? { ...item, expires_at: e.target.value, is_expired: false } : item
                                                        )
                                                    )
                                                }
                                                className="rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[10px]"
                                            />
                                        </label>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                                        {g.role !== 'editor' && (
                                            <label className="inline-flex items-center gap-1 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(g.can_download)}
                                                    onChange={(e) =>
                                                        setGrants((prev) =>
                                                            prev.map((item, i) =>
                                                                i === idx
                                                                    ? {
                                                                          ...item,
                                                                          can_download: e.target.checked,
                                                                          action_permissions: {
                                                                              ...(item.action_permissions || {}),
                                                                              can_download: e.target.checked,
                                                                          },
                                                                      }
                                                                    : item
                                                            )
                                                        )
                                                    }
                                                />
                                                Allow download
                                            </label>
                                        )}
                                        {itemType === 'document' && g.role !== 'editor' && (
                                            <label className="inline-flex items-center gap-1 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(g.can_summarize)}
                                                    onChange={(e) =>
                                                        setGrants((prev) =>
                                                            prev.map((item, i) =>
                                                                i === idx
                                                                    ? {
                                                                          ...item,
                                                                          can_summarize: e.target.checked,
                                                                          action_permissions: {
                                                                              ...(item.action_permissions || {}),
                                                                              can_summarize: e.target.checked,
                                                                          },
                                                                      }
                                                                    : item
                                                            )
                                                        )
                                                    }
                                                />
                                                Allow AI
                                            </label>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedGrantControls((prev) => {
                                                    const next = new Set(prev);
                                                    const k = `${g.grantee_type}:${g.grantee_id}`;
                                                    if (next.has(k)) next.delete(k);
                                                    else next.add(k);
                                                    return next;
                                                })
                                            }
                                            className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                                        >
                                            <SlidersHorizontal className="h-2.5 w-2.5" />
                                            <span>
                                                Controls{Object.keys(g.action_permissions || {}).length > 0 ? ` (${Object.keys(g.action_permissions).length})` : ''}
                                            </span>
                                        </button>
                                    </div>

                                    {expandedGrantControls.has(`${g.grantee_type}:${g.grantee_id}`) && (
                                        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-stone-50 dark:bg-slate-950/70 border border-stone-200/70 dark:border-slate-800 p-2 text-[10px]">
                                            {GRANT_ACTION_OVERRIDES.map((ov) => {
                                                const cur = g.action_permissions?.[ov.key];
                                                const selectVal = cur === true ? 'allow' : cur === false ? 'deny' : 'default';
                                                return (
                                                    <label key={ov.key} className="flex items-center justify-between gap-1">
                                                        <span className="text-slate-600 dark:text-slate-300 truncate">{ov.label}</span>
                                                        <select
                                                            value={selectVal}
                                                            onChange={(e) => {
                                                                const v = e.target.value;
                                                                setGrants((prev) =>
                                                                    prev.map((item, i) => {
                                                                        if (i !== idx) return item;
                                                                        const nextAp = { ...(item.action_permissions || {}) };
                                                                        if (v === 'default') delete nextAp[ov.key];
                                                                        else nextAp[ov.key] = v === 'allow';
                                                                        return {
                                                                            ...item,
                                                                            ...(ov.key === 'can_download' && v !== 'default' ? { can_download: v === 'allow' } : {}),
                                                                            ...(ov.key === 'can_summarize' && v !== 'default' ? { can_summarize: v === 'allow' } : {}),
                                                                            action_permissions: nextAp,
                                                                        };
                                                                    })
                                                                );
                                                            }}
                                                            className={`rounded border px-1 py-0.5 text-[9px] font-medium ${
                                                                selectVal === 'allow'
                                                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                                                    : selectVal === 'deny'
                                                                      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                                                      : 'border-stone-200 bg-white text-slate-500 dark:bg-slate-900 dark:border-slate-700'
                                                            }`}
                                                        >
                                                            <option value="default">Auto</option>
                                                            <option value="allow">Allow</option>
                                                            <option value="deny">Block</option>
                                                        </select>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}

                    {/* Inherited Grants from Parent Folder(s) */}
                    {visibleInheritedGrants.map((inh) => (
                        <div key={`inh-${inh.grantee_type}-${inh.grantee_id}`} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-stone-200 dark:border-slate-700 bg-stone-50/40 dark:bg-slate-950/30 px-2.5 py-2">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">{inh.grantee_name}</span>
                                    <span className="shrink-0 rounded bg-stone-200/80 dark:bg-slate-800 px-1.5 py-0.5 text-[9px] font-medium text-slate-600 dark:text-slate-300">
                                        Inherited · {inh.source_folder_name}
                                    </span>
                                </div>
                                {inh.grantee_email && (
                                    <div className="truncate text-[10px] text-slate-400">{inh.grantee_email}</div>
                                )}
                            </div>
                            {canShare ? (
                                <div className="flex items-center gap-1 shrink-0">
                                    <select
                                        value={inh.role}
                                        onChange={(e) => overrideInheritedPrincipal(inh, e.target.value)}
                                        className="rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px]"
                                        title="Override inherited role"
                                    >
                                        {ROLE_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => removeInheritedPrincipal(inh)}
                                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                        title="Remove inherited access"
                                    >
                                        <UserMinus className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            ) : (
                                <span className="text-[10px] text-slate-500">{roleLabel(inh.role)}</span>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            {/* Layer 3: Inheritance & Limited Access */}
            {permissionState?.has_parent && (
                <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/60 dark:bg-slate-950/50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">Limit access</div>
                            <div className="text-[10px] text-slate-500">
                                Restrict inherited access from "{permissionState.parent_folder_name}". Explicit entries above or General Access still apply.
                            </div>
                        </div>
                        {canShare ? (
                            <button
                                type="button"
                                role="switch"
                                aria-checked={limitedAccess}
                                onClick={() => setLimitedAccess((v) => !v)}
                                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors ${
                                    limitedAccess ? 'bg-amber-600' : 'bg-stone-300 dark:bg-slate-700'
                                }`}
                            >
                                <span
                                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                        limitedAccess ? 'translate-x-4' : 'translate-x-0.5'
                                    }`}
                                />
                            </button>
                        ) : (
                            <span className="rounded-full bg-stone-200 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold">
                                {limitedAccess ? 'ON' : 'OFF'}
                            </span>
                        )}
                    </div>

                    {(removals.length > 0 || limitedBlockedGrants.length > 0) && (
                        <div className="space-y-1.5 pt-2 border-t border-stone-200/70 dark:border-slate-800">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Access removed
                            </div>
                            {removals.map((r) => (
                                <div key={`rem-${r.grantee_type}-${r.grantee_id}`} className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2 space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="truncate font-medium text-slate-600 dark:text-slate-300 line-through">
                                                {r.grantee_name}
                                            </span>
                                            {r.grantee_email && (
                                                <div className="truncate text-[10px] text-slate-400">{r.grantee_email}</div>
                                            )}
                                        </div>
                                        {canShare && (
                                            <button
                                                type="button"
                                                onClick={() => restoreRemoved(r)}
                                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/20"
                                            >
                                                <RotateCcw className="h-3 w-3" /> Restore
                                            </button>
                                        )}
                                    </div>
                                    {Array.isArray(r.still_has_access_via) && r.still_has_access_via.length > 0 && (
                                        <div className="flex items-start gap-1.5 rounded bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-[10px] text-amber-800 dark:text-amber-300">
                                            <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                            <span>Still has access via: {r.still_has_access_via.join(', ')}</span>
                                        </div>
                                    )}
                                </div>
                            ))}
                            {limitedBlockedGrants.map((inh) => (
                                <div key={`lim-${inh.grantee_type}-${inh.grantee_id}`} className="rounded-lg bg-white/70 dark:bg-slate-900/60 border border-dashed border-amber-300/70 dark:border-amber-700/50 p-2 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="truncate text-slate-600 dark:text-slate-300">{inh.grantee_name}</div>
                                        <div className="text-[10px] text-amber-700 dark:text-amber-400">Blocked by Limit access</div>
                                    </div>
                                    {canShare && (
                                        <button
                                            type="button"
                                            onClick={() => overrideInheritedPrincipal(inh, inh.role)}
                                            className="shrink-0 rounded px-2 py-0.5 text-[10px] font-medium text-blue-600 hover:bg-blue-50"
                                        >
                                            Re-add
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Layer 2: General Access (Links) */}
            <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                    General access
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-slate-800 p-3 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                            generalAccess === 'anyone_with_link'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : generalAccess === 'organization'
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                                  : generalAccess === 'department'
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                                    : 'bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                            <GaIcon className="h-4 w-4" />
                        </span>
                        <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                                <select
                                    value={generalAccess}
                                    disabled={!canShare}
                                    onChange={(e) => setGeneralAccess(e.target.value)}
                                    className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                                >
                                    {GENERAL_ACCESS_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </select>
                                {generalAccess !== 'restricted' && (
                                    <select
                                        value={generalAccessRole}
                                        disabled={!canShare}
                                        onChange={(e) => setGeneralAccessRole(e.target.value)}
                                        className="rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                                    >
                                        {ROLE_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                )}
                            </div>
                            <p className="text-[10px] text-slate-500">{gaMeta.desc}</p>

                            {generalAccess === 'department' && (
                                <select
                                    value={departmentId}
                                    disabled={!canShare}
                                    onChange={(e) => setDepartmentId(e.target.value)}
                                    className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] disabled:opacity-60"
                                >
                                    <option value="">Select department...</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={String(d.id)}>{d.name}</option>
                                    ))}
                                </select>
                            )}

                            {!limitedAccess && permissionState?.inherited_general_access && !permissionState.inherited_general_access.is_removed && (
                                <div className="text-[10px] text-slate-500 flex items-center gap-1">
                                    <Link2 className="h-3 w-3 text-blue-500 shrink-0" />
                                    <span>
                                        Parent "{permissionState.inherited_general_access.source_folder_name}" shares with{' '}
                                        <strong>{getGeneralAccessMeta(permissionState.inherited_general_access.general_access).label}</strong> (
                                        {roleLabel(permissionState.inherited_general_access.general_access_role)}).
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {permissionState?.share_url && (
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={handleCopyLink}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800"
                            >
                                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                <span>{copied ? 'Link copied' : 'Copy link'}</span>
                            </button>
                            {canShare && (
                                <button
                                    type="button"
                                    disabled={rotatingLink}
                                    onClick={async () => {
                                        if (!window.confirm('Rotate share link? Anyone using the old link will lose access immediately.')) return;
                                        setRotatingLink(true);
                                        try {
                                            await axios.post(`/api/v1/di/governance/${itemType}/${itemIdentifier}/rotate-link`);
                                            toast.success('Share link rotated.');
                                            const reloadUrl = getEndpoint(itemType, itemIdentifier);
                                            const fresh = await axios.get(reloadUrl.replace('/permissions', ''));
                                            if (fresh.data?.data) onSaved?.(fresh.data.data);
                                        } catch (err) {
                                            toast.error(err?.response?.data?.message || 'Failed to rotate link.');
                                        } finally {
                                            setRotatingLink(false);
                                        }
                                    }}
                                    title="Revoke old link and generate a new token"
                                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                                >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    )}

                    {/* Hardened Link Settings (when Anyone with the link) */}
                    {generalAccess === 'anyone_with_link' && canShare && (
                        <div className="border-t border-stone-100 dark:border-slate-800 pt-2.5 space-y-2 text-[11px]">
                            <div className="font-semibold text-[10px] uppercase tracking-wider text-slate-500">
                                Hardened Link Settings
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <label className="space-y-0.5 col-span-2">
                                    <span className="text-[10px] text-slate-500">Link expires at</span>
                                    <input
                                        type="datetime-local"
                                        value={linkExpiresAt}
                                        onChange={(e) => setLinkExpiresAt(e.target.value)}
                                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                    />
                                </label>
                                <label className="space-y-0.5">
                                    <span className="text-[10px] text-slate-500">Max views ({permissionState?.governance?.share_link_views_count || 0} used)</span>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="Unlimited"
                                        value={linkMaxViews}
                                        onChange={(e) => setLinkMaxViews(e.target.value)}
                                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                    />
                                </label>
                                <label className="space-y-0.5">
                                    <span className="text-[10px] text-slate-500">Max downloads ({permissionState?.governance?.share_link_downloads_count || 0} used)</span>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="Unlimited"
                                        value={linkMaxDownloads}
                                        onChange={(e) => setLinkMaxDownloads(e.target.value)}
                                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                    />
                                </label>
                                <div className="col-span-2 space-y-1">
                                    <span className="text-[10px] text-slate-500">
                                        Link passcode {permissionState?.governance?.has_share_link_passcode ? '(Set — leave blank to keep)' : '(Optional)'}
                                    </span>
                                    <input
                                        type="password"
                                        placeholder="Set or change passcode"
                                        value={linkPasscode}
                                        onChange={(e) => {
                                            setLinkPasscode(e.target.value);
                                            if (e.target.value) setClearLinkPasscode(false);
                                        }}
                                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                    />
                                    {permissionState?.governance?.has_share_link_passcode && (
                                        <label className="inline-flex items-center gap-1.5 text-[10px] text-rose-600 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={clearLinkPasscode}
                                                onChange={(e) => setClearLinkPasscode(e.target.checked)}
                                            />
                                            Remove existing passcode
                                        </label>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Enterprise Plus+ Action Controls (Print, Export, Copy, Duplicate, OnlyOffice, AI) */}
            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/40 overflow-hidden">
                <button
                    type="button"
                    onClick={() => setShowControlsSection((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-stone-100/70 dark:hover:bg-slate-900/60"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                            Action Controls (Print, Export, Copy, AI)
                        </span>
                    </div>
                    {showControlsSection ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    )}
                </button>

                {showControlsSection && (
                    <div className="border-t border-stone-200/80 dark:border-slate-800 p-3 space-y-3">
                        {SECURITY_CONTROL_GROUPS.map((group) => (
                            <div key={group.title} className="space-y-1.5">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    {group.title}
                                </div>
                                <div className="space-y-1.5">
                                    {group.items.map((ctrl) => {
                                        const inheritedVal = permissionState?.inherited_security_controls?.[ctrl.key];
                                        const curVal = securityControls[ctrl.key];
                                        return (
                                            <div key={ctrl.key} className="flex items-start justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/60 dark:border-slate-800 px-2.5 py-2">
                                                <div className="min-w-0">
                                                    <div className="text-[11px] font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                                        <span>{ctrl.label}</span>
                                                        {!limitedAccess && inheritedVal === false && (
                                                            <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1 py-0.5 text-[8px] font-semibold uppercase">
                                                                Parent: Off
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 leading-snug">{ctrl.desc}</div>
                                                </div>
                                                {ctrl.nullable ? (
                                                    <select
                                                        disabled={!canShare}
                                                        value={curVal === true ? 'on' : curVal === false ? 'off' : 'auto'}
                                                        onChange={(e) => {
                                                            const v = e.target.value;
                                                            setSecurityControls((prev) => ({
                                                                ...prev,
                                                                [ctrl.key]: v === 'auto' ? null : v === 'on',
                                                            }));
                                                        }}
                                                        className="rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[10px] font-medium shrink-0 disabled:opacity-60"
                                                    >
                                                        <option value="auto">By role</option>
                                                        <option value="on">On</option>
                                                        <option value="off">Off</option>
                                                    </select>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        disabled={!canShare}
                                                        aria-checked={Boolean(curVal)}
                                                        onClick={() =>
                                                            setSecurityControls((prev) => ({
                                                                ...prev,
                                                                [ctrl.key]: !Boolean(prev[ctrl.key]),
                                                            }))
                                                        }
                                                        className={`relative inline-flex h-4 w-8 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50 mt-0.5 ${
                                                            curVal
                                                                ? ctrl.key === 'apply_restrictions_to_editors'
                                                                    ? 'bg-amber-600'
                                                                    : 'bg-blue-600'
                                                                : 'bg-stone-300 dark:bg-slate-700'
                                                        }`}
                                                    >
                                                        <span
                                                            className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                                                curVal ? 'translate-x-4' : 'translate-x-0.5'
                                                            }`}
                                                        />
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                        {securityControls.allow_ai_summarize === false && (
                            <div className="flex items-start gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 px-2.5 py-2 text-[10px] text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>AI Summarize and Ask Documents (Q&amp;A) are blocked for this item.</span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Enterprise Plus+ Classification, Watermark, Re-auth & Access Boundaries */}
            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/40 overflow-hidden">
                <button
                    type="button"
                    onClick={() => setShowGovernanceSection((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-stone-100/70 dark:hover:bg-slate-900/60"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <Shield className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                            Classification, Watermark &amp; Restrictions
                        </span>
                    </div>
                    {showGovernanceSection ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    )}
                </button>

                {showGovernanceSection && (
                    <div className="border-t border-stone-200/80 dark:border-slate-800 p-3 space-y-2.5 text-[11px]">
                        {permissionState?.governance?.policy_ceilings && Object.values(permissionState.governance.policy_ceilings).some((v) => v === true || (typeof v === 'number' && v > 0)) && (
                            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-700/50 px-2.5 py-2 text-[10px] text-amber-800 dark:text-amber-300">
                                Admin policy ceilings are active for this department and may override weaker settings below.
                            </div>
                        )}
                        <label className="block space-y-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Sensitivity Label</span>
                            <select
                                disabled={!canShare}
                                value={sensitivityLabel}
                                onChange={(e) => setSensitivityLabel(e.target.value)}
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-[11px] disabled:opacity-60"
                            >
                                <option value="">None (Default)</option>
                                <option value="public">Public</option>
                                <option value="internal">Internal</option>
                                <option value="confidential">Confidential (No public link + Watermark)</option>
                                <option value="strictly_confidential">Strictly Confidential (Full lock + Re-auth + No AI)</option>
                            </select>
                        </label>
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/60 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2">
                            <span>Dynamic Watermark</span>
                            <select
                                disabled={!canShare}
                                value={watermarkEnabled}
                                onChange={(e) => setWatermarkEnabled(e.target.value)}
                                className="rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[10px]"
                            >
                                <option value="auto">Auto</option>
                                <option value="on">Always On</option>
                                <option value="off">Off</option>
                            </select>
                        </div>
                        <label className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/60 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 cursor-pointer">
                            <span>Require password re-auth to open</span>
                            <input type="checkbox" disabled={!canShare} checked={requireReauth} onChange={(e) => setRequireReauth(e.target.checked)} />
                        </label>
                        <label className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/60 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 cursor-pointer">
                            <span>Editors can share &amp; manage access</span>
                            <input type="checkbox" disabled={!canShare} checked={editorsCanShare} onChange={(e) => setEditorsCanShare(e.target.checked)} />
                        </label>
                        {branches.length > 0 && (
                            <div className="space-y-1">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Restrict to Branches (empty = all)</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {branches.map((b) => {
                                        const active = allowedBranchIds.includes(Number(b.id));
                                        return (
                                            <button
                                                key={b.id}
                                                type="button"
                                                disabled={!canShare}
                                                onClick={() =>
                                                    setAllowedBranchIds((prev) =>
                                                        active ? prev.filter((id) => id !== Number(b.id)) : [...prev, Number(b.id)]
                                                    )
                                                }
                                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                                                    active
                                                        ? 'bg-blue-600 text-white border-blue-600'
                                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-stone-200 dark:border-slate-700'
                                                }`}
                                            >
                                                {b.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                        <label className="block space-y-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Allowed IP / CIDR (one per line)</span>
                            <textarea
                                rows={2}
                                disabled={!canShare}
                                value={allowedIpCidrsText}
                                onChange={(e) => setAllowedIpCidrsText(e.target.value)}
                                placeholder="e.g. 203.81.80.0/24"
                                className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono text-[10px] disabled:opacity-60"
                            />
                        </label>
                    </div>
                )}
            </div>

            {canShare && (
                <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{saving ? 'Saving...' : 'Save sharing settings'}</span>
                </button>
            )}
        </form>
    );
}
