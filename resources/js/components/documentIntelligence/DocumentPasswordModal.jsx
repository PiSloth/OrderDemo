import React, { useMemo, useState } from 'react';
import {
    AlertTriangle,
    Check,
    Copy,
    Download,
    Eye,
    EyeOff,
    KeyRound,
    Loader2,
    Lock,
    Shield,
    ShieldOff,
    X,
} from 'lucide-react';
import {
    downloadRecoveryKeyFile,
    evaluatePasswordStrength,
    setupPasswordEncryption,
    unlockWithPassword,
    unlockWithRecoveryKey,
} from '../../utils/documentCrypto';

/**
 * Reusable Password Setup / Enable / Upgrade / Disable modal matching the exact
 * password + confirm + recovery key steps.
 *
 * Props:
 * - mode: 'setup' | 'disable' | 'downgrade_legacy'
 * - docTitle: string
 * - docUuid: string
 * - isLegacyUpgrade?: boolean (shows explicit confirmation when upgrading Method 1 -> Method 2)
 * - encryptionMetadata?: object (required for mode === 'disable' on E2EE docs)
 * - submitLabel?: string
 * - onCancel: () => void
 * - onSetupComplete: ({ dek, encryptionMetadata, confirmed }) => Promise<void> | void
 * - onDisableComplete: ({ dek, confirmed }) => Promise<void> | void
 */
export default function DocumentPasswordModal({
    mode = 'setup',
    docTitle = 'Document',
    docUuid,
    isLegacyUpgrade = false,
    encryptionMetadata = null,
    submitLabel,
    onCancel,
    onSetupComplete,
    onDisableComplete,
}) {
    // Setup state
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [recoveryChoice, setRecoveryChoice] = useState('generate'); // 'generate' | 'none'
    const [legacyConfirmed, setLegacyConfirmed] = useState(!isLegacyUpgrade);

    // Recovery key backup step (Step 2 when recoveryChoice === 'generate')
    const [generatedSetup, setGeneratedSetup] = useState(null); // { dek, encryptionMetadata, recoveryKey }
    const [copiedKey, setCopiedKey] = useState(false);
    const [savedKeyConfirmed, setSavedKeyConfirmed] = useState(false);

    // Disable state
    const [disableUseRecovery, setDisableUseRecovery] = useState(false);
    const [disableSecret, setDisableSecret] = useState('');

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

    const handleSetupSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (isLegacyUpgrade && !legacyConfirmed) {
            setError('Please confirm the upgrade from legacy server encryption.');
            return;
        }
        if (password.length < 8) {
            setError('Password must be at least 8 characters long.');
            return;
        }
        if (password !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        setBusy(true);
        try {
            const result = await setupPasswordEncryption({
                uuid: docUuid,
                password,
                enableRecoveryKey: recoveryChoice === 'generate',
            });

            if (result.recoveryKey) {
                // Pause on Step 2 so user MUST copy/download and confirm saving the recovery key
                setGeneratedSetup(result);
                setBusy(false);
                return;
            }

            await onSetupComplete?.({
                dek: result.dek,
                encryptionMetadata: result.encryptionMetadata,
                confirmed: true,
            });
        } catch (err) {
            setError(err?.message || 'Failed to initialize password encryption.');
        } finally {
            setBusy(false);
        }
    };

    const handleFinishWithRecoveryKey = async () => {
        if (!generatedSetup || !savedKeyConfirmed) return;
        setBusy(true);
        setError('');
        try {
            await onSetupComplete?.({
                dek: generatedSetup.dek,
                encryptionMetadata: generatedSetup.encryptionMetadata,
                confirmed: true,
            });
        } catch (err) {
            setError(err?.message || 'Failed to save encrypted document.');
            setBusy(false);
        }
    };

    const handleDisableSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            if (mode === 'downgrade_legacy') {
                await onDisableComplete?.({ dek: null, confirmed: true });
                return;
            }

            if (!disableSecret.trim()) {
                setError(disableUseRecovery ? 'Enter your recovery key.' : 'Enter the document password.');
                setBusy(false);
                return;
            }

            const dek = disableUseRecovery
                ? await unlockWithRecoveryKey({
                      uuid: docUuid,
                      recoveryKey: disableSecret,
                      encryptionMetadata,
                  })
                : await unlockWithPassword({
                      uuid: docUuid,
                      password: disableSecret,
                      encryptionMetadata,
                  });

            await onDisableComplete?.({ dek, confirmed: true });
        } catch (err) {
            setError(err?.message || 'Verification failed. Encryption was not changed.');
            setBusy(false);
        }
    };

    const handleCopyRecovery = async () => {
        if (!generatedSetup?.recoveryKey) return;
        try {
            await navigator.clipboard.writeText(generatedSetup.recoveryKey);
            setCopiedKey(true);
            setTimeout(() => setCopiedKey(false), 2000);
        } catch {
            // fallback ignored
        }
    };

    return (
        <div className="fixed inset-0 z-[280] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4">
            <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                        {mode === 'setup' ? (
                            <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                            <ShieldOff className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        )}
                        <h3 className="text-sm font-semibold">
                            {mode === 'setup'
                                ? generatedSetup
                                    ? 'Save Your Recovery Key'
                                    : isLegacyUpgrade
                                      ? 'Upgrade to Password-Protected E2EE'
                                      : 'Password-Protected Encryption'
                                : mode === 'downgrade_legacy'
                                  ? 'Downgrade to Standard Storage'
                                  : 'Disable Password Encryption'}
                        </h3>
                    </div>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onCancel}
                        className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-5">
                    {error && (
                        <div className="mb-3 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                            {error}
                        </div>
                    )}

                    {/* STEP 2: One-time Recovery Key Backup */}
                    {mode === 'setup' && generatedSetup ? (
                        <div className="space-y-4 text-xs">
                            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-amber-800 dark:text-amber-200 leading-relaxed">
                                <strong className="block mb-0.5">Shown once — save this recovery key now.</strong>
                                This recovery key independently unlocks <strong>{docTitle}</strong> if you forget your password. The server never stores it, and Google Authenticator (TOTP) cannot replace it.
                            </div>

                            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900 p-3 font-mono text-[12px] tracking-wider text-center select-all break-all font-semibold text-slate-900 dark:text-emerald-300">
                                {generatedSetup.recoveryKey}
                            </div>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={handleCopyRecovery}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-2 font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    {copiedKey ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                                    <span>{copiedKey ? 'Copied' : 'Copy Key'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => downloadRecoveryKeyFile(docTitle, generatedSetup.recoveryKey)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-2 font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                                >
                                    <Download className="h-3.5 w-3.5" />
                                    <span>Download .txt</span>
                                </button>
                            </div>

                            <label className="flex items-start gap-2 cursor-pointer pt-1">
                                <input
                                    type="checkbox"
                                    checked={savedKeyConfirmed}
                                    onChange={(e) => setSavedKeyConfirmed(e.target.checked)}
                                    className="mt-0.5 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                />
                                <span className="text-slate-600 dark:text-slate-300 leading-snug">
                                    I have safely stored my recovery key in a secure location.
                                </span>
                            </label>

                            <div className="flex justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                        setGeneratedSetup(null);
                                        setSavedKeyConfirmed(false);
                                    }}
                                    className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-2 font-medium"
                                >
                                    Back
                                </button>
                                <button
                                    type="button"
                                    disabled={!savedKeyConfirmed || busy}
                                    onClick={handleFinishWithRecoveryKey}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                                >
                                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{submitLabel || 'Finish & Encrypt'}</span>
                                </button>
                            </div>
                        </div>
                    ) : mode === 'setup' ? (
                        /* STEP 1: Create Password + Confirm + Recovery Key Radio (Matches Screenshot) */
                        <form onSubmit={handleSetupSubmit} className="space-y-4 text-xs">
                            {isLegacyUpgrade && (
                                <label className="flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={legacyConfirmed}
                                        onChange={(e) => setLegacyConfirmed(e.target.checked)}
                                        className="mt-0.5 rounded border-amber-400 text-amber-600"
                                    />
                                    <span className="text-amber-900 dark:text-amber-200 leading-snug">
                                        <strong>Confirm explicit upgrade:</strong> Convert this legacy server-encrypted document to true zero-knowledge password encryption. Server-side AI and server exports will be disabled.
                                    </span>
                                </label>
                            )}

                            <div>
                                <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                                    Create document password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        required
                                        minLength={8}
                                        autoComplete="new-password"
                                        placeholder="Enter a strong password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 pr-9 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((v) => !v)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                        tabIndex={-1}
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-2">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        Use a unique password that is difficult to guess.
                                    </span>
                                    {password && (
                                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                            {strength.label}
                                        </span>
                                    )}
                                </div>
                                {password && (
                                    <div className="mt-1 h-1 w-full rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                                        <div
                                            className={`h-full transition-all ${strength.color}`}
                                            style={{ width: `${Math.min(100, (strength.score / 5) * 100)}%` }}
                                        />
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                                    Confirm password
                                </label>
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    autoComplete="new-password"
                                    placeholder="Re-enter password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                                />
                            </div>

                            <div className="space-y-2 pt-1">
                                <span className="block font-semibold text-slate-800 dark:text-slate-100">
                                    Password recovery
                                </span>
                                <label className="flex items-center gap-2.5 cursor-pointer py-1">
                                    <input
                                        type="radio"
                                        name="recovery_choice"
                                        value="generate"
                                        checked={recoveryChoice === 'generate'}
                                        onChange={() => setRecoveryChoice('generate')}
                                        className="text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-slate-700 dark:text-slate-200">Generate a recovery key</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer py-1">
                                    <input
                                        type="radio"
                                        name="recovery_choice"
                                        value="none"
                                        checked={recoveryChoice === 'none'}
                                        onChange={() => setRecoveryChoice('none')}
                                        className="text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-slate-700 dark:text-slate-200">
                                        No recovery — permanent loss if forgotten
                                    </span>
                                </label>
                                {recoveryChoice === 'none' && (
                                    <p className="rounded-lg border border-rose-200/80 dark:border-rose-800/50 bg-rose-50/70 dark:bg-rose-950/30 px-2.5 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-1.5">
                                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span>If you lose this password, neither administrators nor Google Authenticator can recover the document.</span>
                                    </p>
                                )}
                            </div>

                            <button
                                type="submit"
                                disabled={busy || (isLegacyUpgrade && !legacyConfirmed)}
                                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50"
                            >
                                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                                <span>{submitLabel || 'Create encrypted document'}</span>
                            </button>
                        </form>
                    ) : mode === 'downgrade_legacy' ? (
                        /* Explicit Legacy Method 1 Downgrade Confirmation */
                        <form onSubmit={handleDisableSubmit} className="space-y-4 text-xs">
                            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-amber-900 dark:text-amber-200 leading-relaxed">
                                <strong>Confirm downgrade to Standard storage:</strong> This will decrypt <strong>{docTitle}</strong> from legacy server-side AES-256-GCM encryption and store it as standard unencrypted content in MySQL.
                            </div>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={onCancel}
                                    className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-2 font-medium"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={busy}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                                >
                                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>Confirm Downgrade</span>
                                </button>
                            </div>
                        </form>
                    ) : (
                        /* Disable Password E2EE — Requires Password or Recovery Key Verification */
                        <form onSubmit={handleDisableSubmit} className="space-y-4 text-xs">
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                Enter the {disableUseRecovery ? 'recovery key' : 'document password'} for <strong>{docTitle}</strong> to decrypt and disable password-protected encryption. All collaborator E2EE key grants will also be removed.
                            </p>

                            <div>
                                <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                                    {disableUseRecovery ? 'Recovery key' : 'Document password'}
                                </label>
                                <input
                                    type={disableUseRecovery ? 'text' : 'password'}
                                    required
                                    autoFocus
                                    placeholder={disableUseRecovery ? 'STTR-XXXX-XXXX-...' : 'Enter current document password'}
                                    value={disableSecret}
                                    onChange={(e) => setDisableSecret(e.target.value)}
                                    className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                                />
                            </div>

                            {encryptionMetadata?.has_recovery_key && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setDisableUseRecovery((v) => !v);
                                        setDisableSecret('');
                                        setError('');
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                    <KeyRound className="h-3 w-3" />
                                    <span>
                                        {disableUseRecovery ? 'Use document password instead' : 'Forgot password? Use recovery key'}
                                    </span>
                                </button>
                            )}

                            <div className="flex justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={onCancel}
                                    className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-2 font-medium"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={busy}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                                >
                                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>Verify & Disable Encryption</span>
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
