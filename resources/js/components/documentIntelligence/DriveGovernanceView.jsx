import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    CheckCircle2,
    Download,
    Inbox,
    Loader2,
    Shield,
    ShieldAlert,
    Sliders,
    Trash2,
    UserCheck,
    Users,
    XCircle,
} from 'lucide-react';

const EMPTY_POLICY = {
    block_anyone_with_link: false,
    max_public_link_days: '',
    require_passcode_for_public_link: false,
    disable_viewer_download: false,
    disable_viewer_export: false,
    disable_viewer_print: false,
    disable_viewer_copy: false,
    enforce_watermark: false,
    block_ai_indexing: false,
};

function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function DriveGovernanceView({
    isManager = false,
    departments = [],
    users = [],
}) {
    const [tab, setTab] = useState('requests'); // 'requests' | 'audit' | 'policies' | 'offboarding'

    // Access Requests
    const [incoming, setIncoming] = useState([]);
    const [outgoing, setOutgoing] = useState([]);
    const [loadingReq, setLoadingReq] = useState(false);
    const [approveState, setApproveState] = useState({}); // { [id]: { role, expires_at } }

    // Audit Log
    const [auditRows, setAuditRows] = useState([]);
    const [auditMeta, setAuditMeta] = useState({ current_page: 1, last_page: 1, total: 0 });
    const [auditFilters, setAuditFilters] = useState({ event: '', status: '', search: '' });
    const [loadingAudit, setLoadingAudit] = useState(false);

    // Policies
    const [orgPolicy, setOrgPolicy] = useState(EMPTY_POLICY);
    const [deptPolicies, setDeptPolicies] = useState([]);
    const [newDeptId, setNewDeptId] = useState('');
    const [newDeptPolicy, setNewDeptPolicy] = useState(EMPTY_POLICY);
    const [savingPolicy, setSavingPolicy] = useState(false);

    // Offboarding
    const [flagged, setFlagged] = useState([]);
    const [loadingOff, setLoadingOff] = useState(false);
    const [transferTargets, setTransferTargets] = useState({}); // { [fromUserId]: toUserId }

    const loadRequests = useCallback(async () => {
        setLoadingReq(true);
        try {
            const res = await axios.get('/api/v1/di/access-requests');
            setIncoming(res.data?.data?.incoming || []);
            setOutgoing(res.data?.data?.outgoing || []);
        } catch {
            toast.error('Failed to load access requests.');
        } finally {
            setLoadingReq(false);
        }
    }, []);

    const loadAudit = useCallback(async (page = 1) => {
        if (!isManager) return;
        setLoadingAudit(true);
        try {
            const res = await axios.get('/api/v1/di/admin/audit', {
                params: { ...auditFilters, page, per_page: 30 },
            });
            setAuditRows(res.data?.data || []);
            setAuditMeta(res.data?.meta || { current_page: 1, last_page: 1, total: 0 });
        } catch {
            toast.error('Failed to load audit log.');
        } finally {
            setLoadingAudit(false);
        }
    }, [isManager, auditFilters]);

    const loadPolicies = useCallback(async () => {
        if (!isManager) return;
        try {
            const res = await axios.get('/api/v1/di/admin/policies');
            const org = res.data?.data?.organization || EMPTY_POLICY;
            setOrgPolicy({ ...EMPTY_POLICY, ...org, max_public_link_days: org.max_public_link_days ?? '' });
            setDeptPolicies(res.data?.data?.departments || []);
        } catch {
            toast.error('Failed to load policy ceilings.');
        }
    }, [isManager]);

    const loadOffboarding = useCallback(async () => {
        if (!isManager) return;
        setLoadingOff(true);
        try {
            const res = await axios.get('/api/v1/di/admin/offboarding/flagged');
            setFlagged(res.data?.data || []);
        } catch {
            toast.error('Failed to load offboarding report.');
        } finally {
            setLoadingOff(false);
        }
    }, [isManager]);

    useEffect(() => {
        if (tab === 'requests') loadRequests();
        if (tab === 'audit') loadAudit(1);
        if (tab === 'policies') loadPolicies();
        if (tab === 'offboarding') loadOffboarding();
    }, [tab, loadRequests, loadAudit, loadPolicies, loadOffboarding]);

    const handleApprove = async (req) => {
        const cfg = approveState[req.id] || {};
        try {
            await axios.post(`/api/v1/di/access-requests/${req.id}/approve`, {
                role: cfg.role || req.requested_role || 'viewer',
                expires_at: cfg.expires_at || null,
            });
            toast.success(`Approved access for ${req.requester?.name || 'user'}.`);
            loadRequests();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to approve request.');
        }
    };

    const handleDeny = async (req) => {
        try {
            await axios.post(`/api/v1/di/access-requests/${req.id}/deny`, {});
            toast.success('Access request denied.');
            loadRequests();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to deny request.');
        }
    };

    const savePolicy = async (scopeType, departmentId, payload) => {
        setSavingPolicy(true);
        try {
            await axios.put('/api/v1/di/admin/policies', {
                scope_type: scopeType,
                department_id: departmentId || null,
                ...payload,
                max_public_link_days: payload.max_public_link_days ? Number(payload.max_public_link_days) : null,
            });
            toast.success(`${scopeType === 'organization' ? 'Organization' : 'Department'} policy saved.`);
            loadPolicies();
            if (scopeType === 'department') {
                setNewDeptId('');
                setNewDeptPolicy(EMPTY_POLICY);
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save policy.');
        } finally {
            setSavingPolicy(false);
        }
    };

    const deleteDeptPolicy = async (id) => {
        try {
            await axios.delete(`/api/v1/di/admin/policies/${id}`);
            toast.success('Department override removed.');
            loadPolicies();
        } catch {
            toast.error('Failed to remove policy.');
        }
    };

    const handleTransfer = async (fromUser) => {
        const toUserId = transferTargets[fromUser.user_id];
        if (!toUserId) {
            toast.error('Select a target owner first.');
            return;
        }
        try {
            const res = await axios.post('/api/v1/di/admin/offboarding/transfer', {
                from_user_id: fromUser.user_id,
                to_user_id: Number(toUserId),
            });
            const t = res.data?.data || {};
            toast.success(`Transferred ${t.folders || 0} folders, ${t.documents || 0} files, ${t.sheets || 0} sheets, ${t.word_docs || 0} docs.`);
            loadOffboarding();
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Transfer failed.');
        }
    };

    const policyFlags = [
        ['block_anyone_with_link', 'Block "Anyone with the link"'],
        ['require_passcode_for_public_link', 'Require passcode on public links'],
        ['disable_viewer_download', 'Disable download for Viewers'],
        ['disable_viewer_export', 'Disable export for Viewers'],
        ['disable_viewer_print', 'Disable print for Viewers'],
        ['disable_viewer_copy', 'Disable copy for Viewers'],
        ['enforce_watermark', 'Enforce dynamic watermark'],
        ['block_ai_indexing', 'Block AI summarize & Q&A'],
    ];

    const exportUrl = `/api/v1/di/admin/audit/export?${new URLSearchParams(Object.entries(auditFilters).filter(([, v]) => v)).toString()}`;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-blue-600" />
                    <div>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Security &amp; Governance
                        </h2>
                        <p className="text-[11px] text-slate-500">
                            Access requests, audit trail, organization/department policy ceilings, and offboarding ownership transfers.
                        </p>
                    </div>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-1.5 border-b border-stone-200 dark:border-slate-800 pb-2 text-xs">
                {[
                    { id: 'requests', label: 'Access Requests', Icon: Inbox, show: true },
                    { id: 'audit', label: 'Audit Trail', Icon: ShieldAlert, show: isManager },
                    { id: 'policies', label: 'Policy Ceilings', Icon: Sliders, show: isManager },
                    { id: 'offboarding', label: 'Offboarding Transfer', Icon: Users, show: isManager },
                ]
                    .filter((t) => t.show)
                    .map(({ id, label, Icon }) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setTab(id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                                tab === id
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <Icon className="h-3.5 w-3.5" /> {label}
                        </button>
                    ))}
            </div>

            {/* TAB 1: ACCESS REQUESTS */}
            {tab === 'requests' && (
                <div className="space-y-5 text-xs">
                    {loadingReq ? (
                        <div className="py-10 text-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin inline mr-2" /> Loading requests...</div>
                    ) : (
                        <>
                            <section className="space-y-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                    Incoming Requests ({incoming.length})
                                </h3>
                                {incoming.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-stone-200 dark:border-slate-800 p-6 text-center text-slate-400">
                                        No incoming access requests.
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {incoming.map((req) => (
                                            <div key={req.id} className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3">
                                                <div className="min-w-0 space-y-0.5">
                                                    <div className="font-semibold text-slate-900 dark:text-white">
                                                        {req.item_title} <span className="text-[10px] font-normal uppercase text-slate-400">({req.item_type})</span>
                                                    </div>
                                                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                                        <strong>{req.requester?.name}</strong> ({req.requester?.email}) requested <span className="capitalize font-medium">{req.requested_role}</span>
                                                    </div>
                                                    {req.message && <p className="text-[11px] italic text-slate-500">&ldquo;{req.message}&rdquo;</p>}
                                                </div>
                                                {req.status === 'pending' ? (
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <select
                                                            value={approveState[req.id]?.role || req.requested_role || 'viewer'}
                                                            onChange={(e) => setApproveState((prev) => ({ ...prev, [req.id]: { ...prev[req.id], role: e.target.value } }))}
                                                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                                        >
                                                            <option value="viewer">Viewer</option>
                                                            <option value="commenter">Commenter</option>
                                                            <option value="editor">Editor</option>
                                                        </select>
                                                        <input
                                                            type="datetime-local"
                                                            title="Optional expiry"
                                                            value={approveState[req.id]?.expires_at || ''}
                                                            onChange={(e) => setApproveState((prev) => ({ ...prev, [req.id]: { ...prev[req.id], expires_at: e.target.value } }))}
                                                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleApprove(req)}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500"
                                                        >
                                                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeny(req)}
                                                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                                                        >
                                                            <XCircle className="h-3.5 w-3.5" /> Deny
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${req.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                                                        {req.status}
                                                    </span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>

                            <section className="space-y-2">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                    My Outgoing Requests ({outgoing.length})
                                </h3>
                                {outgoing.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-stone-200 dark:border-slate-800 p-5 text-center text-slate-400">
                                        You haven&apos;t requested access to any items.
                                    </div>
                                ) : (
                                    <div className="space-y-1.5">
                                        {outgoing.map((req) => (
                                            <div key={req.id} className="rounded-xl border border-stone-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2">
                                                <div>
                                                    <div className="font-medium text-slate-800 dark:text-slate-100">{req.item_title}</div>
                                                    <div className="text-[11px] text-slate-500">Requested {req.requested_role} · {fmtTime(req.created_at)}</div>
                                                </div>
                                                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${req.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : req.status === 'denied' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                                                    {req.status}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </div>
            )}

            {/* TAB 2: AUDIT TRAIL */}
            {tab === 'audit' && isManager && (
                <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            type="text"
                            placeholder="Search title, actor, IP..."
                            value={auditFilters.search}
                            onChange={(e) => setAuditFilters((f) => ({ ...f, search: e.target.value }))}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs w-56"
                        />
                        <select
                            value={auditFilters.status}
                            onChange={(e) => setAuditFilters((f) => ({ ...f, status: e.target.value }))}
                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                            <option value="">All Statuses</option>
                            <option value="allowed">Allowed</option>
                            <option value="denied">Denied</option>
                            <option value="blocked">Blocked</option>
                        </select>
                        <button
                            type="button"
                            onClick={() => loadAudit(1)}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                        >
                            Filter
                        </button>
                        <a
                            href={exportUrl}
                            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
                        >
                            <Download className="h-3.5 w-3.5" /> Export CSV
                        </a>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <table className="w-full text-left text-xs">
                            <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] text-slate-500 bg-stone-50/70 dark:bg-slate-950/60">
                                <tr>
                                    <th className="py-2 px-3">Time</th>
                                    <th className="py-2 px-3">Event</th>
                                    <th className="py-2 px-3">Item</th>
                                    <th className="py-2 px-3">Actor</th>
                                    <th className="py-2 px-3">IP</th>
                                    <th className="py-2 px-3">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                {loadingAudit ? (
                                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">Loading audit events...</td></tr>
                                ) : auditRows.length === 0 ? (
                                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">No audit events match your filter.</td></tr>
                                ) : (
                                    auditRows.map((row) => (
                                        <tr key={row.id}>
                                            <td className="py-2 px-3 whitespace-nowrap text-slate-500">{fmtTime(row.created_at)}</td>
                                            <td className="py-2 px-3 font-medium capitalize">{row.event.replace(/_/g, ' ')}</td>
                                            <td className="py-2 px-3 max-w-[200px] truncate">{row.item_title || row.item_type}</td>
                                            <td className="py-2 px-3">{row.actor_name}</td>
                                            <td className="py-2 px-3 font-mono text-[11px] text-slate-500">{row.ip_address || '—'}</td>
                                            <td className="py-2 px-3">
                                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${row.status === 'allowed' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                                                    {row.status}
                                                </span>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {auditMeta.last_page > 1 && (
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Page {auditMeta.current_page} of {auditMeta.last_page} ({auditMeta.total} events)</span>
                            <div className="flex gap-1.5">
                                <button type="button" disabled={auditMeta.current_page <= 1} onClick={() => loadAudit(auditMeta.current_page - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Prev</button>
                                <button type="button" disabled={auditMeta.current_page >= auditMeta.last_page} onClick={() => loadAudit(auditMeta.current_page + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Next</button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 3: POLICY CEILINGS */}
            {tab === 'policies' && isManager && (
                <div className="space-y-4 text-xs">
                    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="font-semibold text-slate-900 dark:text-white">Organization-Wide Policy Ceiling</h3>
                            <button
                                type="button"
                                disabled={savingPolicy}
                                onClick={() => savePolicy('organization', null, orgPolicy)}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                                Save Organization Policy
                            </button>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-2">
                            {policyFlags.map(([key, label]) => (
                                <label key={key} className="flex items-center gap-2 rounded-lg border border-stone-100 dark:border-slate-800 px-2.5 py-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(orgPolicy[key])}
                                        onChange={(e) => setOrgPolicy((p) => ({ ...p, [key]: e.target.checked }))}
                                    />
                                    <span>{label}</span>
                                </label>
                            ))}
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                            <span className="text-slate-600">Max public link lifetime (days):</span>
                            <input
                                type="number"
                                min="1"
                                max="3650"
                                placeholder="Unlimited"
                                value={orgPolicy.max_public_link_days}
                                onChange={(e) => setOrgPolicy((p) => ({ ...p, max_public_link_days: e.target.value }))}
                                className="w-28 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                            />
                        </div>
                    </div>

                    {/* Department Policy Overrides */}
                    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <h3 className="font-semibold text-slate-900 dark:text-white">Department Policy Overrides</h3>
                        {deptPolicies.map((rule) => (
                            <div key={rule.id} className="rounded-lg border border-stone-100 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <div className="font-semibold">{rule.department_name || `Dept #${rule.department_id}`}</div>
                                    <div className="text-[11px] text-slate-500">
                                        {policyFlags.filter(([k]) => rule[k]).map(([, l]) => l).join(' · ') || 'No strict flags'}
                                        {rule.max_public_link_days ? ` · Max ${rule.max_public_link_days}d link` : ''}
                                    </div>
                                </div>
                                <button type="button" onClick={() => deleteDeptPolicy(rule.id)} className="text-rose-500 hover:text-rose-700 p-1">
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                        ))}
                        <div className="border-t border-stone-100 dark:border-slate-800 pt-3 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <select
                                    value={newDeptId}
                                    onChange={(e) => setNewDeptId(e.target.value)}
                                    className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                                >
                                    <option value="">Select Department...</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>{d.name}</option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    min="1"
                                    placeholder="Max days"
                                    value={newDeptPolicy.max_public_link_days}
                                    onChange={(e) => setNewDeptPolicy((p) => ({ ...p, max_public_link_days: e.target.value }))}
                                    className="w-24 rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                                />
                                <button
                                    type="button"
                                    disabled={!newDeptId || savingPolicy}
                                    onClick={() => savePolicy('department', Number(newDeptId), newDeptPolicy)}
                                    className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                                >
                                    Add / Update Dept Policy
                                </button>
                            </div>
                            <div className="grid sm:grid-cols-2 gap-1.5">
                                {policyFlags.map(([key, label]) => (
                                    <label key={key} className="flex items-center gap-2 text-[11px] cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(newDeptPolicy[key])}
                                            onChange={(e) => setNewDeptPolicy((p) => ({ ...p, [key]: e.target.checked }))}
                                        />
                                        <span>{label}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 4: OFFBOARDING OWNERSHIP TRANSFER */}
            {tab === 'offboarding' && isManager && (
                <div className="space-y-3 text-xs">
                    {loadingOff ? (
                        <div className="py-10 text-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin inline mr-2" /> Checking owned items...</div>
                    ) : flagged.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-stone-200 dark:border-slate-800 p-8 text-center text-slate-400">
                            No suspended or department-mismatched file owners detected.
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {flagged.map((u) => (
                                <div key={u.user_id} className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-semibold text-slate-900 dark:text-white">{u.name}</span>
                                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${u.is_suspended ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                                                {u.is_suspended ? 'Suspended' : 'Dept Changed'}
                                            </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500">
                                            {u.email} · {u.department_name} · {u.counts.folders} folders, {u.counts.documents} files, {u.counts.sheets} sheets, {u.counts.word_docs} docs
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <select
                                            value={transferTargets[u.user_id] || ''}
                                            onChange={(e) => setTransferTargets((prev) => ({ ...prev, [u.user_id]: e.target.value }))}
                                            className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                                        >
                                            <option value="">Transfer to...</option>
                                            {users.filter((cand) => Number(cand.id) !== Number(u.user_id)).map((cand) => (
                                                <option key={cand.id} value={cand.id}>{cand.name}</option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => handleTransfer(u)}
                                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                                        >
                                            <UserCheck className="h-3.5 w-3.5" /> Transfer All
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
