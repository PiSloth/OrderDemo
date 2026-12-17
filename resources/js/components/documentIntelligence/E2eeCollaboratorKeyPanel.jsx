import React, { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { KeyRound, Loader2, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import {
    generateUserEncryptionKeypair,
    wrapDekForCollaborator,
} from '../../utils/documentCrypto';

/**
 * Collaborator E2EE Document-Key Sharing Panel (RSA-OAEP-256).
 * - Lets any employee initialize their personal E2EE Keypair Vault.
 * - Lets unlocked owners/managers wrap & share the document DEK with authorized collaborators.
 */
export default function E2eeCollaboratorKeyPanel({
    targetType = 'word', // 'word' | 'sheet'
    docUuid,
    canManage = false,
    unlockedDek = null,
}) {
    const [myKey, setMyKey] = useState(null);
    const [publicKeys, setPublicKeys] = useState([]);
    const [grants, setGrants] = useState([]);
    const [loading, setLoading] = useState(true);

    // Personal vault setup
    const [showVaultSetup, setShowVaultSetup] = useState(false);
    const [vaultPass, setVaultPass] = useState('');
    const [vaultPassConfirm, setVaultPassConfirm] = useState('');
    const [creatingVault, setCreatingVault] = useState(false);

    // Share DEK with collaborator
    const [selectedUserId, setSelectedUserId] = useState('');
    const [sharingKey, setSharingKey] = useState(false);

    const loadAll = async () => {
        if (!docUuid) return;
        setLoading(true);
        try {
            const [myKeyRes, pubKeysRes, grantsRes] = await Promise.all([
                axios.get('/api/v1/di/e2ee/my-key').catch(() => ({ data: { data: null } })),
                canManage ? axios.get('/api/v1/di/e2ee/public-keys').catch(() => ({ data: { data: [] } })) : Promise.resolve({ data: { data: [] } }),
                axios.get(`/api/v1/di/e2ee/grants/${targetType}/${docUuid}`).catch(() => ({ data: { data: { grants: [] } } })),
            ]);
            setMyKey(myKeyRes.data?.data || null);
            setPublicKeys(pubKeysRes.data?.data || []);
            setGrants(grantsRes.data?.data?.grants || []);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, [docUuid, targetType, canManage]);

    const handleInitVault = async (e) => {
        e.preventDefault();
        if (vaultPass.length < 8) {
            toast.error('Vault passphrase must be at least 8 characters.');
            return;
        }
        if (vaultPass !== vaultPassConfirm) {
            toast.error('Passphrases do not match.');
            return;
        }
        setCreatingVault(true);
        try {
            const payload = await generateUserEncryptionKeypair(vaultPass);
            const res = await axios.post('/api/v1/di/e2ee/my-key', payload);
            setMyKey(res.data?.data || payload);
            setVaultPass('');
            setVaultPassConfirm('');
            setShowVaultSetup(false);
            toast.success('Personal E2EE keypair initialized.');
            loadAll();
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Failed to initialize E2EE keypair.');
        } finally {
            setCreatingVault(false);
        }
    };

    const handleShareDek = async (e) => {
        e.preventDefault();
        if (!unlockedDek || !selectedUserId) return;
        const recipient = publicKeys.find((k) => Number(k.user_id) === Number(selectedUserId));
        if (!recipient) return;

        setSharingKey(true);
        try {
            const wrappedDek = await wrapDekForCollaborator(unlockedDek, recipient.public_key_jwk);
            const res = await axios.post(`/api/v1/di/e2ee/grants/${targetType}/${docUuid}`, {
                user_id: Number(recipient.user_id),
                wrapped_dek: wrappedDek,
                wrap_algorithm: 'RSA-OAEP-256',
            });
            const created = res.data?.data;
            if (created) {
                setGrants((prev) => [created, ...prev.filter((g) => Number(g.user_id) !== Number(created.user_id))]);
            }
            setSelectedUserId('');
            toast.success(`Encrypted document key shared with ${recipient.name}.`);
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Failed to share document key.');
        } finally {
            setSharingKey(false);
        }
    };

    const handleRevoke = async (userId) => {
        try {
            await axios.delete(`/api/v1/di/e2ee/grants/${targetType}/${docUuid}/${userId}`);
            setGrants((prev) => prev.filter((g) => Number(g.user_id) !== Number(userId)));
            toast.success('Collaborator E2EE key revoked.');
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to revoke key grant.');
        }
    };

    if (loading) {
        return (
            <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 p-3 text-[11px] text-slate-400 flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading E2EE key sharing...
            </div>
        );
    }

    const grantedUserIds = new Set(grants.map((g) => Number(g.user_id)));
    const availableRecipients = publicKeys.filter((k) => !grantedUserIds.has(Number(k.user_id)));

    return (
        <div className="rounded-xl border border-stone-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                    E2EE Key Sharing
                </span>
                {myKey ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="h-3 w-3" /> Vault Ready
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={() => setShowVaultSetup((v) => !v)}
                        className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                        Init My Keypair
                    </button>
                )}
            </div>

            {showVaultSetup && !myKey && (
                <form onSubmit={handleInitVault} className="space-y-2 rounded-lg border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-slate-900 p-2.5 text-[11px]">
                    <p className="text-slate-600 dark:text-slate-300 leading-snug">
                        Create your personal RSA-OAEP key vault so owners can securely share E2EE document keys with you.
                    </p>
                    <input
                        type="password"
                        required
                        minLength={8}
                        placeholder="Personal vault passphrase (8+ chars)"
                        value={vaultPass}
                        onChange={(e) => setVaultPass(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                        type="password"
                        required
                        placeholder="Confirm vault passphrase"
                        value={vaultPassConfirm}
                        onChange={(e) => setVaultPassConfirm(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex justify-end gap-1.5">
                        <button type="button" onClick={() => setShowVaultSetup(false)} className="rounded border px-2 py-1">
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={creatingVault}
                            className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                            {creatingVault ? 'Generating...' : 'Create Keypair'}
                        </button>
                    </div>
                </form>
            )}

            {canManage && (
                <>
                    {!unlockedDek ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Unlock this document in the editor to grant encrypted document keys to collaborators.
                        </p>
                    ) : (
                        <form onSubmit={handleShareDek} className="flex gap-1.5">
                            <select
                                value={selectedUserId}
                                onChange={(e) => setSelectedUserId(e.target.value)}
                                className="flex-1 min-w-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px]"
                            >
                                <option value="">Select collaborator with E2EE vault...</option>
                                {availableRecipients.map((k) => (
                                    <option key={k.user_id} value={k.user_id}>
                                        {k.name} ({k.email})
                                    </option>
                                ))}
                            </select>
                            <button
                                type="submit"
                                disabled={!selectedUserId || sharingKey}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                                title="Wrap & share document key"
                            >
                                {sharingKey ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserPlus className="h-3 w-3" />}
                                <span>Grant</span>
                            </button>
                        </form>
                    )}

                    {grants.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                            {grants.map((g) => (
                                <div
                                    key={g.user_id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                                >
                                    <div className="min-w-0">
                                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{g.user_name}</div>
                                        <div className="text-[10px] text-slate-400 truncate">RSA-OAEP-256 wrapped key</div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleRevoke(g.user_id)}
                                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                                        title="Revoke E2EE key grant"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
