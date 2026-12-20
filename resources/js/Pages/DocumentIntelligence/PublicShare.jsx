import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { Download, ExternalLink, FileSpreadsheet, FileText, Folder, KeyRound, Lock, LogIn, Send, Shield } from 'lucide-react';
import useDriveContentProtection from '../../Hooks/useDriveContentProtection';
import DriveWatermarkOverlay from '../../components/documentIntelligence/DriveWatermarkOverlay';

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PublicShare({
    accessDenied = false,
    requiresLogin = false,
    requiresPasscode = false,
    canRequestAccess = false,
    reason = null,
    shareToken = '',
    title = null,
    itemType = 'document',
    role = 'viewer',
    item = null,
    children = [],
}) {
    const [passcode, setPasscode] = useState('');
    const [passcodeError, setPasscodeError] = useState('');
    const [unlocking, setUnlocking] = useState(false);

    const [reqRole, setReqRole] = useState('viewer');
    const [reqMessage, setReqMessage] = useState('');
    const [reqSent, setReqSent] = useState(false);
    const [reqError, setReqError] = useState('');
    const [reqSending, setReqSending] = useState(false);

    useDriveContentProtection({
        canPrint: accessDenied || requiresPasscode ? true : item?.can_print !== false,
        canCopy: accessDenied || requiresPasscode ? true : item?.can_copy !== false,
    });

    const handleUnlock = async (e) => {
        e.preventDefault();
        setUnlocking(true);
        setPasscodeError('');
        try {
            await axios.post(`/drive/share/${shareToken}/unlock`, { passcode });
            window.location.reload();
        } catch (err) {
            setPasscodeError(err?.response?.data?.message || 'Incorrect passcode.');
        } finally {
            setUnlocking(false);
        }
    };

    const handleRequestAccess = async (e) => {
        e.preventDefault();
        setReqSending(true);
        setReqError('');
        try {
            await axios.post('/api/v1/di/access-requests', {
                share_token: shareToken,
                requested_role: reqRole,
                message: reqMessage,
            });
            setReqSent(true);
        } catch (err) {
            setReqError(err?.response?.data?.message || 'Failed to send access request.');
        } finally {
            setReqSending(false);
        }
    };

    if (requiresPasscode) {
        return (
            <div className="min-h-screen bg-[#F8FAFD] dark:bg-slate-950 flex items-center justify-center p-4">
                <Head title="Passcode Required" />
                <div className="w-full max-w-sm rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 text-center shadow-sm space-y-4">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                        <KeyRound className="h-6 w-6" />
                    </div>
                    <h1 className="text-base font-semibold text-slate-900 dark:text-white">
                        Enter link passcode
                    </h1>
                    <p className="text-xs text-slate-500">
                        {title || 'This shared item'} is protected by a passcode.
                    </p>
                    <form onSubmit={handleUnlock} className="space-y-3 text-left">
                        <input
                            type="password"
                            required
                            autoFocus
                            value={passcode}
                            onChange={(e) => setPasscode(e.target.value)}
                            placeholder="Passcode"
                            className="w-full rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        />
                        {passcodeError && <p className="text-xs text-rose-600">{passcodeError}</p>}
                        <button
                            type="submit"
                            disabled={unlocking || !passcode}
                            className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                            {unlocking ? 'Verifying...' : 'Unlock'}
                        </button>
                    </form>
                </div>
            </div>
        );
    }

    if (accessDenied) {
        const reasonMessage = {
            link_expired: 'This share link has expired. Contact the owner for a new link.',
            max_views_reached: 'This share link has reached its maximum view limit.',
            policy_blocked: 'Public sharing is disabled for this item by organization or department policy.',
            sensitivity_blocked: 'This item is classified as confidential and cannot be accessed via public link.',
            ip_restricted: 'Access is restricted to authorized office IP networks.',
            branch_restricted: 'Access is restricted to authorized company branches.',
        }[reason];

        return (
            <div className="min-h-screen bg-[#F8FAFD] dark:bg-slate-950 flex items-center justify-center p-4">
                <Head title="Access Required" />
                <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center shadow-sm space-y-4">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                        {requiresLogin ? <Shield className="h-7 w-7" /> : <Lock className="h-7 w-7" />}
                    </div>
                    <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
                        {requiresLogin ? 'Sign in required' : 'You need access'}
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                        {reasonMessage
                            ? reasonMessage
                            : requiresLogin
                              ? 'This Drive item is restricted to organization or department members. Sign in with your work account to open it.'
                              : `You don't have permission to view ${title ? `"${title}"` : 'this shared item'}. Contact the owner to request access.`}
                    </p>

                    {canRequestAccess && !reqSent && (
                        <form onSubmit={handleRequestAccess} className="text-left space-y-2.5 pt-2 border-t border-stone-100 dark:border-slate-800">
                            <div className="flex items-center gap-2">
                                <select
                                    value={reqRole}
                                    onChange={(e) => setReqRole(e.target.value)}
                                    className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                                <span className="text-[11px] text-slate-500">access level</span>
                            </div>
                            <textarea
                                rows={2}
                                value={reqMessage}
                                onChange={(e) => setReqMessage(e.target.value)}
                                placeholder="Optional message to the owner..."
                                className="w-full rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                            />
                            {reqError && <p className="text-xs text-rose-600">{reqError}</p>}
                            <button
                                type="submit"
                                disabled={reqSending}
                                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                            >
                                <Send className="h-3.5 w-3.5" /> {reqSending ? 'Sending...' : 'Request access'}
                            </button>
                        </form>
                    )}

                    {reqSent && (
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-700">
                            Access request sent! You will get access once the owner approves it.
                        </div>
                    )}

                    <div className="flex justify-center gap-2 pt-2">
                        {requiresLogin ? (
                            <a
                                href="/login"
                                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500"
                            >
                                <LogIn className="h-4 w-4" /> Sign in
                            </a>
                        ) : (
                            <Link
                                href="/document-intelligence"
                                className="inline-flex items-center gap-2 rounded-xl border border-stone-200 dark:border-slate-700 px-5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-50"
                            >
                                Back to STT Drive
                            </Link>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    const Icon = itemType === 'folder' ? Folder : itemType === 'sheet' ? FileSpreadsheet : FileText;

    return (
        <div className="min-h-screen bg-[#F8FAFD] dark:bg-slate-950 p-4 sm:p-8 relative">
            <DriveWatermarkOverlay enabled={Boolean(item?.watermark?.enabled)} text={item?.watermark?.text || ''} />
            <Head title={item?.title || 'Shared Drive Item'} />
            <div className="mx-auto max-w-4xl space-y-6">
                <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-start gap-4 min-w-0">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                                <Icon className="h-6 w-6" />
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-xl font-semibold text-slate-900 dark:text-white truncate">
                                    {item?.title}
                                </h1>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                    <span className="rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 px-2.5 py-0.5 font-semibold uppercase text-[10px]">
                                        Anyone with the link · {role}
                                    </span>
                                    {item?.extension && <span className="uppercase">{item.extension}</span>}
                                    {item?.file_size_bytes && <span>{formatBytes(item.file_size_bytes)}</span>}
                                </div>
                                {item?.description && (
                                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{item.description}</p>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            {item?.preview_url && (
                                <a
                                    href={item.preview_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-50"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" /> Preview
                                </a>
                            )}
                            {item?.download_url && item?.can_download !== false && (
                                <a
                                    href={item.download_url}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                                >
                                    <Download className="h-3.5 w-3.5" /> Download
                                </a>
                            )}
                        </div>
                    </div>

                    {item?.is_encrypted && (
                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
                            This file is end-to-end encrypted and cannot be downloaded via an unauthenticated link. Please sign in to unlock it.
                        </div>
                    )}
                </div>

                {itemType === 'folder' && (
                    <div className="rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
                        <div className="border-b border-stone-100 dark:border-slate-800 px-5 py-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Shared Folder Contents
                        </div>
                        {children.length === 0 ? (
                            <div className="p-10 text-center text-sm text-slate-400">
                                No publicly accessible items in this folder.
                            </div>
                        ) : (
                            <table className="w-full text-xs text-left">
                                <thead className="border-b border-stone-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                                    <tr>
                                        <th className="py-2.5 px-5">Name</th>
                                        <th className="py-2.5 px-3">Type</th>
                                        <th className="py-2.5 px-3">Access</th>
                                        <th className="py-2.5 px-5 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                    {children.map((child, idx) => {
                                        const ChildIcon = child.type === 'folder' ? Folder : child.type === 'sheet' ? FileSpreadsheet : FileText;
                                        return (
                                            <tr key={idx} className="hover:bg-stone-50 dark:hover:bg-slate-800/40">
                                                <td className="py-2.5 px-5">
                                                    <a href={child.url} className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100 hover:text-blue-600">
                                                        <ChildIcon className="h-4 w-4 text-blue-600 shrink-0" />
                                                        <span>{child.title}</span>
                                                    </a>
                                                </td>
                                                <td className="py-2.5 px-3 uppercase text-slate-500">{child.extension || child.type}</td>
                                                <td className="py-2.5 px-3 capitalize text-slate-500">{child.role}</td>
                                                <td className="py-2.5 px-5 text-right">
                                                    {child.download_url && (
                                                        <a href={child.download_url} className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                                                            <Download className="h-3.5 w-3.5" /> Download
                                                        </a>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
