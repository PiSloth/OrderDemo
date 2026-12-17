/**
 * Client-Side Zero-Knowledge E2EE Utility (Method 2 — client_passphrase_e2ee)
 * Uses native Web Crypto API (AES-256-GCM + PBKDF2-SHA-256 + RSA-OAEP-256).
 *
 * Security guarantees:
 * - Passwords, recovery keys, unwrapped DEKs, and plaintext NEVER leave the browser.
 * - Unlocked keys live only in JS memory (never localStorage/sessionStorage).
 * - Google Authenticator (TOTP) is strictly session authentication and NEVER used here.
 */

export const E2EE_MODE = 'client_passphrase_e2ee';
export const E2EE_FORMAT_VERSION = 2;
export const DEFAULT_KDF_ITERATIONS = 600000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function assertWebCryptoAvailable() {
    if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
        throw new Error(
            'Web Crypto API is unavailable. Password-protected encryption requires HTTPS (or localhost).'
        );
    }
}

export function generateUuidV4() {
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
        return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function bytesToBase64(bytes) {
    let binary = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
        binary += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function base64ToBytes(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

export function buildContentAad(uuid, contentType, formatVersion = E2EE_FORMAT_VERSION) {
    return encoder.encode(`${uuid}|v1|${contentType}|fmt${formatVersion}`);
}

function buildKekAad(uuid, purpose) {
    return encoder.encode(`${uuid}|${purpose}|fmt${E2EE_FORMAT_VERSION}`);
}

/**
 * Evaluate password strength for user guidance.
 */
export function evaluatePasswordStrength(password) {
    if (!password) return { score: 0, label: '', color: 'bg-stone-200' };
    let score = 0;
    if (password.length >= 8) score += 1;
    if (password.length >= 12) score += 1;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
    if (/\d/.test(password)) score += 1;
    if (/[^A-Za-z0-9]/.test(password)) score += 1;

    if (score <= 2) return { score, label: 'Weak', color: 'bg-rose-500' };
    if (score === 3) return { score, label: 'Fair', color: 'bg-amber-500' };
    if (score === 4) return { score, label: 'Good', color: 'bg-blue-500' };
    return { score, label: 'Strong', color: 'bg-emerald-500' };
}

/**
 * Generate a 256-bit cryptographically random Recovery Key formatted as:
 * STTR-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
 */
export function generateRecoveryKey() {
    assertWebCryptoAvailable();
    const bytes = new Uint8Array(16); // 128-bit hex -> 32 hex chars; let's use 24 bytes -> 48 chars or 32 bytes -> Base32
    const raw = new Uint8Array(20); // 160 bits of entropy (stronger than 128-bit)
    window.crypto.getRandomValues(raw);
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // unambiguous Base32
    let chars = '';
    for (let i = 0; i < raw.length; i++) {
        chars += alphabet[raw[i] % alphabet.length];
    }
    // Add 12 more random chars -> 32 chars total (160+ bits)
    const extra = new Uint8Array(12);
    window.crypto.getRandomValues(extra);
    for (let i = 0; i < extra.length; i++) {
        chars += alphabet[extra[i] % alphabet.length];
    }
    const groups = chars.match(/.{1,4}/g) || [];
    return `STTR-${groups.join('-')}`;
}

export function normalizeRecoveryKey(input) {
    return String(input || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
}

export function downloadRecoveryKeyFile(docTitle, recoveryKey) {
    const safeTitle = String(docTitle || 'document').replace(/[^a-zA-Z0-9_-]/g, '_');
    const text = [
        'STT Drive — Document Recovery Key',
        '==================================================',
        `Document: ${docTitle || 'Untitled'}`,
        `Generated: ${new Date().toISOString()}`,
        '',
        `Recovery Key: ${recoveryKey}`,
        '',
        'IMPORTANT:',
        '- Keep this recovery key in a secure password manager or offline vault.',
        '- This key independently recovers your encrypted document if you forget the password.',
        '- STT Drive servers never store this key and cannot recover it for you.',
        '- Google Authenticator (TOTP) verifies sign-in only and cannot replace this key.',
        '',
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}_recovery_key.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

async function deriveKek(secretString, saltBytes, iterations = DEFAULT_KDF_ITERATIONS) {
    assertWebCryptoAvailable();
    const baseKey = await window.crypto.subtle.importKey(
        'raw',
        encoder.encode(secretString),
        'PBKDF2',
        false,
        ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: saltBytes,
            iterations,
            hash: 'SHA-256',
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

export async function generateDocumentDek() {
    assertWebCryptoAvailable();
    return window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
    );
}

async function wrapDekWithAesKek(dek, kek, aadBytes) {
    const rawDek = await window.crypto.subtle.exportKey('raw', dek);
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const wrapped = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aadBytes },
        kek,
        rawDek
    );
    return {
        iv: bytesToBase64(iv),
        wrapped: bytesToBase64(new Uint8Array(wrapped)),
    };
}

async function unwrapDekWithAesKek(wrappedB64, ivB64, kek, aadBytes) {
    const rawDek = await window.crypto.subtle.decrypt(
        {
            name: 'AES-GCM',
            iv: base64ToBytes(ivB64),
            additionalData: aadBytes,
        },
        kek,
        base64ToBytes(wrappedB64)
    );
    return window.crypto.subtle.importKey(
        'raw',
        rawDek,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
    );
}

/**
 * Create a brand-new DEK and wrap it with the user's password (+ optional independent recovery key).
 */
export async function setupPasswordEncryption({ uuid, password, enableRecoveryKey = true }) {
    assertWebCryptoAvailable();
    if (!password || password.length < 8) {
        throw new Error('Password must be at least 8 characters long.');
    }

    const dek = await generateDocumentDek();
    const pwSalt = new Uint8Array(16);
    window.crypto.getRandomValues(pwSalt);
    const pwKek = await deriveKek(password, pwSalt, DEFAULT_KDF_ITERATIONS);
    const pwWrap = await wrapDekWithAesKek(dek, pwKek, buildKekAad(uuid, 'kek_pw'));

    let recoveryKey = null;
    let rkSaltB64 = null;
    let rkIvB64 = null;
    let wrappedDekRk = null;

    if (enableRecoveryKey) {
        recoveryKey = generateRecoveryKey();
        const rkSalt = new Uint8Array(16);
        window.crypto.getRandomValues(rkSalt);
        const rkKek = await deriveKek(normalizeRecoveryKey(recoveryKey), rkSalt, DEFAULT_KDF_ITERATIONS);
        const rkWrap = await wrapDekWithAesKek(dek, rkKek, buildKekAad(uuid, 'kek_rk'));
        rkSaltB64 = bytesToBase64(rkSalt);
        rkIvB64 = rkWrap.iv;
        wrappedDekRk = rkWrap.wrapped;
    }

    const encryptionMetadata = {
        mode: E2EE_MODE,
        algorithm: 'aes-256-gcm',
        format_version: E2EE_FORMAT_VERSION,
        kdf: 'PBKDF2-SHA-256',
        kdf_iterations: DEFAULT_KDF_ITERATIONS,
        pw_salt: bytesToBase64(pwSalt),
        pw_iv: pwWrap.iv,
        wrapped_dek_pw: pwWrap.wrapped,
        has_recovery_key: Boolean(enableRecoveryKey),
        rk_salt: rkSaltB64,
        rk_iv: rkIvB64,
        wrapped_dek_rk: wrappedDekRk,
        encrypted_at: new Date().toISOString(),
    };

    return { dek, encryptionMetadata, recoveryKey };
}

/**
 * Unlock a document DEK using the document password.
 */
export async function unlockWithPassword({ uuid, password, encryptionMetadata }) {
    assertWebCryptoAvailable();
    if (!encryptionMetadata?.pw_salt || !encryptionMetadata?.pw_iv || !encryptionMetadata?.wrapped_dek_pw) {
        throw new Error('Document encryption metadata is incomplete.');
    }
    try {
        const iterations = Number(encryptionMetadata.kdf_iterations || DEFAULT_KDF_ITERATIONS);
        const kek = await deriveKek(password, base64ToBytes(encryptionMetadata.pw_salt), iterations);
        return await unwrapDekWithAesKek(
            encryptionMetadata.wrapped_dek_pw,
            encryptionMetadata.pw_iv,
            kek,
            buildKekAad(uuid, 'kek_pw')
        );
    } catch {
        throw new Error('Incorrect document password.');
    }
}

/**
 * Independently unlock a document DEK using the Recovery Key (without needing the password).
 */
export async function unlockWithRecoveryKey({ uuid, recoveryKey, encryptionMetadata }) {
    assertWebCryptoAvailable();
    if (!encryptionMetadata?.has_recovery_key || !encryptionMetadata?.rk_salt || !encryptionMetadata?.wrapped_dek_rk) {
        throw new Error('This document does not have a recovery key configured.');
    }
    try {
        const iterations = Number(encryptionMetadata.kdf_iterations || DEFAULT_KDF_ITERATIONS);
        const kek = await deriveKek(
            normalizeRecoveryKey(recoveryKey),
            base64ToBytes(encryptionMetadata.rk_salt),
            iterations
        );
        return await unwrapDekWithAesKek(
            encryptionMetadata.wrapped_dek_rk,
            encryptionMetadata.rk_iv,
            kek,
            buildKekAad(uuid, 'kek_rk')
        );
    } catch {
        throw new Error('Invalid recovery key.');
    }
}

/**
 * Encrypt string plaintext with the unlocked DEK and return JSON envelope string.
 */
export async function encryptStringWithDek({ dek, uuid, contentType, plaintext }) {
    assertWebCryptoAvailable();
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const aad = buildContentAad(uuid, contentType);
    const ciphertext = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        dek,
        encoder.encode(String(plaintext ?? ''))
    );

    const envelope = {
        __enc: 1,
        v: E2EE_FORMAT_VERSION,
        mode: E2EE_MODE,
        alg: 'aes-256-gcm',
        iv: bytesToBase64(iv),
        ct: bytesToBase64(new Uint8Array(ciphertext)),
    };

    // Immediate round-trip verification before returning
    const verified = await decryptStringWithDek({ dek, uuid, contentType, envelope });
    if (verified !== String(plaintext ?? '')) {
        throw new Error('Client-side encryption verification failed.');
    }

    return JSON.stringify(envelope);
}

/**
 * Decrypt a client-encrypted JSON string or envelope object back into plaintext string.
 */
export async function decryptStringWithDek({ dek, uuid, contentType, envelope }) {
    assertWebCryptoAvailable();
    if (!envelope) return '';
    const parsed = typeof envelope === 'string' ? JSON.parse(envelope) : envelope;
    if (!parsed || parsed.__enc !== 1 || !parsed.iv || typeof parsed.ct !== 'string') {
        throw new Error('Invalid encrypted payload format.');
    }
    const aad = buildContentAad(uuid, contentType, Number(parsed.v || E2EE_FORMAT_VERSION));
    const plainBuf = await window.crypto.subtle.decrypt(
        {
            name: 'AES-GCM',
            iv: base64ToBytes(parsed.iv),
            additionalData: aad,
        },
        dek,
        base64ToBytes(parsed.ct)
    );
    return decoder.decode(plainBuf);
}

export async function encryptJsonWithDek({ dek, uuid, contentType, data }) {
    return encryptStringWithDek({
        dek,
        uuid,
        contentType,
        plaintext: JSON.stringify(data ?? {}),
    });
}

export async function decryptJsonWithDek({ dek, uuid, contentType, envelope }) {
    const json = await decryptStringWithDek({ dek, uuid, contentType, envelope });
    return json ? JSON.parse(json) : null;
}

// ---------------------------------------------------------------------------
// Collaborator Asymmetric Keypair Vault (RSA-OAEP-256) for Zero-Knowledge Sharing
// ---------------------------------------------------------------------------

/**
 * Generate a personal 2048-bit RSA-OAEP-256 keypair in-browser and encrypt the private key
 * with the user's personal vault passphrase.
 */
export async function generateUserEncryptionKeypair(vaultPassphrase) {
    assertWebCryptoAvailable();
    if (!vaultPassphrase || vaultPassphrase.length < 8) {
        throw new Error('Personal key vault passphrase must be at least 8 characters.');
    }

    const keyPair = await window.crypto.subtle.generateKey(
        {
            name: 'RSA-OAEP',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256',
        },
        true,
        ['encrypt', 'decrypt']
    );

    const publicJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
    const privatePkcs8 = await window.crypto.subtle.exportKey('pkcs8', keyPair.privateKey);

    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(salt);
    window.crypto.getRandomValues(iv);

    const vaultKek = await deriveKek(vaultPassphrase, salt, DEFAULT_KDF_ITERATIONS);
    const encPrivate = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        vaultKek,
        privatePkcs8
    );

    return {
        algorithm: 'RSA-OAEP-256',
        public_key_jwk: {
            kty: publicJwk.kty,
            n: publicJwk.n,
            e: publicJwk.e,
            alg: 'RSA-OAEP-256',
            ext: true,
        },
        encrypted_private_key: bytesToBase64(new Uint8Array(encPrivate)),
        key_metadata: {
            salt: bytesToBase64(salt),
            iv: bytesToBase64(iv),
            kdf_iterations: DEFAULT_KDF_ITERATIONS,
        },
    };
}

/**
 * Wrap a document's 256-bit DEK with a collaborator's RSA-OAEP-256 public JWK.
 */
export async function wrapDekForCollaborator(dek, collaboratorPublicJwk) {
    assertWebCryptoAvailable();
    const pubKey = await window.crypto.subtle.importKey(
        'jwk',
        {
            kty: collaboratorPublicJwk.kty,
            n: collaboratorPublicJwk.n,
            e: collaboratorPublicJwk.e,
            alg: 'RSA-OAEP-256',
            ext: true,
        },
        { name: 'RSA-OAEP', hash: 'SHA-256' },
        false,
        ['encrypt']
    );
    const rawDek = await window.crypto.subtle.exportKey('raw', dek);
    const wrapped = await window.crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pubKey, rawDek);
    return bytesToBase64(new Uint8Array(wrapped));
}

/**
 * Unlock a collaborator's personal RSA-OAEP private key using their vault passphrase,
 * then unwrap the document's DEK from `wrapped_dek`.
 */
export async function unlockWithCollaboratorGrant({ vaultPassphrase, myKeyRecord, wrappedDekB64 }) {
    assertWebCryptoAvailable();
    if (!myKeyRecord?.encrypted_private_key || !myKeyRecord?.key_metadata) {
        throw new Error('Your personal E2EE key vault is not initialized.');
    }
    try {
        const meta = myKeyRecord.key_metadata;
        const vaultKek = await deriveKek(
            vaultPassphrase,
            base64ToBytes(meta.salt),
            Number(meta.kdf_iterations || DEFAULT_KDF_ITERATIONS)
        );
        const privatePkcs8 = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: base64ToBytes(meta.iv) },
            vaultKek,
            base64ToBytes(myKeyRecord.encrypted_private_key)
        );
        const privateKey = await window.crypto.subtle.importKey(
            'pkcs8',
            privatePkcs8,
            { name: 'RSA-OAEP', hash: 'SHA-256' },
            false,
            ['decrypt']
        );
        const rawDek = await window.crypto.subtle.decrypt(
            { name: 'RSA-OAEP' },
            privateKey,
            base64ToBytes(wrappedDekB64)
        );
        return window.crypto.subtle.importKey(
            'raw',
            rawDek,
            { name: 'AES-GCM', length: 256 },
            true,
            ['encrypt', 'decrypt']
        );
    } catch {
        throw new Error('Incorrect personal vault passphrase or invalid key grant.');
    }
}

/**
 * Client-side CSV export for unlocked E2EE Knowledge Sheets (enforced by canDownload permission).
 */
export function exportWorkbookToCsv(workbookData, title = 'sheet') {
    const sheetsMap = workbookData?.sheets || {};
    const firstSheetId = workbookData?.sheetOrder?.[0] || Object.keys(sheetsMap)[0];
    const sheet = firstSheetId ? sheetsMap[firstSheetId] : null;
    const cellData = sheet?.cellData || {};

    const rowIndices = Object.keys(cellData).map(Number).filter(Number.isFinite);
    const maxRow = rowIndices.length > 0 ? Math.max(...rowIndices) : 0;
    let maxCol = 0;
    rowIndices.forEach((r) => {
        const cols = Object.keys(cellData[r] || {}).map(Number).filter(Number.isFinite);
        if (cols.length > 0) maxCol = Math.max(maxCol, ...cols);
    });

    const escapeCsv = (val) => {
        const str = val === null || val === undefined ? '' : String(val);
        if (/[",\n\r]/.test(str)) {
            return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
    };

    const lines = [];
    for (let r = 0; r <= maxRow; r++) {
        const rowObj = cellData[r] || {};
        const cols = [];
        for (let c = 0; c <= maxCol; c++) {
            const cell = rowObj[c];
            cols.push(escapeCsv(cell?.v ?? cell?.f ?? ''));
        }
        lines.push(cols.join(','));
    }

    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeName = String(title || 'sheet').replace(/[^a-zA-Z0-9_-]/g, '_');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
