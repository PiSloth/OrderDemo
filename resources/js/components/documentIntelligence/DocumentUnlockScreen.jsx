import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { KeyRound, Loader2, Lock, Shield, Users } from 'lucide-react';
import {
    unlockWithCollaboratorGrant,
    unlockWithPassword,
    unlockWithRecoveryKey,
} from '../../utils/documentCrypto';

/**
 * Full-pane Lock Screen for Method 2 (client_passphrase_e2ee) Word Documents & Knowledge Sheets.
 * Supports unlocking via:
 * 1. Document Password
 * 2. Independent Recovery Key (if configured)
 * 3. Shared Collaborator Key Grant (via user's personal E2EE RSA-OAEP vault passphrase)
 */
export default function DocumentUnlockScreen({
    targetType = 'word', // 'word' | 'sheet'
    docUuid,
    docTitle = 'Encrypted Document',
    encryptionMetadata = null,
    onUnlocked,
}) {
    const [method, setMethod] = useState('password'); // 'password' | 'recovery' | 'collaborator'
    const [secret, setSecret] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    // Collaborator grant state
    const [myGrant, setMyGrant] = useState(null);
    const [myKeyRecord, setMyKeyRecord] = useState(null);

    useEffect(() => {
        if (!docUuid) return;
        Promise.all([
            axios.get(`/api/v1/di/e2ee/grants/${targetType}/${docUuid}`).catch(() => null),
            axios.get('/api/v1/di/e2ee/my-key').catch(() => null),
        ]).then(([grantRes, keyRes]) => {
            const g = grantRes?.data?.data?.my_grant || null;
            const k = keyRes?.data?.data || null;
            setMyGrant(g);
            setMyKeyRecord(k);
            if (g && k) {
                setMethod('collaborator');
            }
        });
    }, [targetType, docUuid]);

    const handleUnlock = async (e) => {
        e.preventDefault();
        setError('');
        if (!secret.trim()) {
            setError('Please enter your key or password.');
            return;
        }
        setBusy(true);
        try {
            let dek;
            if (method === 'collaborator' && myGrant && myKeyRecord) {
                dek = await unlockWithCollaboratorGrant({
                    vaultPassphrase: secret,
                    myKeyRecord,
                    wrappedDekB64: myGrant.wrapped_dek,
                });
            } else if (method === 'recovery') {
                dek = await unlockWithRecoveryKey({
                    uuid: docUuid,
                    recoveryKey: secret,
                    encryptionMetadata,
                });
            } else {
                dek = await unlockWithPassword({
                    uuid: docUuid,
                    password: secret,
                    encryptionMetadata,
                });
            }

            setSecret('');
            await onUnlocked?.(dek);
        } catch (err) {
            setError(err?.message || 'Unable to unlock document. Check your password or key.');
        } finally {
            setBusy(false);
        }
    };

    const hasRecovery = Boolean(encryptionMetadata?.has_recovery_key);
    const hasCollaboratorGrant = Boolean(myGrant && myKeyRecord);

    return (
        <div className="flex flex-1 items-center justify-center p-6 bg-[#F9FBFD] dark:bg-slate-950">
            <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
                <div className="flex flex-col items-center text-center space-y-2">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        <Lock className="h-6 w-6" />
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">{docTitle}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        This document is protected with client-side zero-knowledge encryption (AES-256-GCM).
                    </p>
                </div>

                {/* Method tabs */}
                <div className="flex rounded-xl bg-stone-100 dark:bg-slate-950 p-1 text-[11px] font-medium">
                    <button
                        type="button"
                        onClick={() => {
                            setMethod('password');
                            setSecret('');
                            setError('');
                        }}
                        className={`flex-1 rounded-lg py-1.5 transition-colors ${
                            method === 'password'
                                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 hover:text-slate-700'
                        }`}
                    >
                        Password
                    </button>
                    {hasRecovery && (
                        <button
                            type="button"
                            onClick={() => {
                                setMethod('recovery');
                                setSecret('');
                                setError('');
                            }}
                            className={`flex-1 rounded-lg py-1.5 transition-colors ${
                                method === 'recovery'
                                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            Recovery Key
                        </button>
                    )}
                    {hasCollaboratorGrant && (
                        <button
                            type="button"
                            onClick={() => {
                                setMethod('collaborator');
                                setSecret('');
                                setError('');
                            }}
                            className={`flex-1 rounded-lg py-1.5 transition-colors inline-flex items-center justify-center gap-1 ${
                                method === 'collaborator'
                                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            <Users className="h-3 w-3" /> Shared Key
                        </button>
                    )}
                </div>

                {error && (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {error}
                    </div>
                )}

                <form onSubmit={handleUnlock} className="space-y-3">
                    <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                            {method === 'collaborator'
                                ? 'Your personal E2EE key vault passphrase'
                                : method === 'recovery'
                                  ? 'Document recovery key'
                                  : 'Document password'}
                        </label>
                        <input
                            type={method === 'recovery' ? 'text' : 'password'}
                            required
                            autoFocus
                            value={secret}
                            onChange={(e) => setSecret(e.target.value)}
                            placeholder={
                                method === 'collaborator'
                                    ? 'Enter your personal vault passphrase'
                                    : method === 'recovery'
                                      ? 'STTR-XXXX-XXXX-...'
                                      : 'Enter document password'
                            }
                            className={`w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 ${
                                method === 'recovery' ? 'font-mono uppercase' : ''
                            }`}
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                        <span>{busy ? 'Decrypting in browser...' : 'Unlock Document'}</span>
                    </button>
                </form>

                <div className="flex items-start gap-2 rounded-lg bg-stone-50 dark:bg-slate-950/60 border border-stone-200/70 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <Shield className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600" />
                    <span>
                        Decryption happens locally in your browser. Google Authenticator (TOTP) verifies sign-in only and cannot unlock encrypted documents.
                    </span>
                </div>
            </div>
        </div>
    );
}
