const DB_NAME = 'stt_meeting_recorder_db';
const DB_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const CHUNKS_STORE = 'chunks';

function isIndexedDbSupported() {
    return typeof window !== 'undefined' && 'indexedDB' in window && window.indexedDB !== null;
}

function openDb() {
    return new Promise((resolve, reject) => {
        if (!isIndexedDbSupported()) {
            reject(new Error('IndexedDB is not supported in this browser.'));
            return;
        }

        const request = window.indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
                db.createObjectStore(SESSIONS_STORE, { keyPath: 'recordingUuid' });
            }
            if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
                const store = db.createObjectStore(CHUNKS_STORE, { keyPath: 'id' });
                store.createIndex('recordingUuid', 'recordingUuid', { unique: false });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB.'));
    });
}

function withStore(storeName, mode, callback) {
    return openDb().then(
        (db) =>
            new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, mode);
                const store = tx.objectStore(storeName);
                let result;

                tx.oncomplete = () => {
                    db.close();
                    resolve(result);
                };
                tx.onerror = () => {
                    db.close();
                    reject(tx.error || new Error(`IndexedDB error in ${storeName}`));
                };
                tx.onabort = () => {
                    db.close();
                    reject(tx.error || new Error(`IndexedDB transaction aborted in ${storeName}`));
                };

                try {
                    const req = callback(store);
                    if (req && typeof req === 'object' && 'onsuccess' in req) {
                        req.onsuccess = () => {
                            result = req.result;
                        };
                    }
                } catch (err) {
                    reject(err);
                }
            })
    );
}

export async function saveSession(session) {
    if (!isIndexedDbSupported() || !session?.recordingUuid) return;
    try {
        await withStore(SESSIONS_STORE, 'readwrite', (store) =>
            store.put({
                ...session,
                updatedAt: Date.now(),
            })
        );
    } catch {
        // Non-fatal fallback if storage quota or private mode blocks IndexedDB
    }
}

export async function getSession(recordingUuid) {
    if (!isIndexedDbSupported() || !recordingUuid) return null;
    try {
        return (await withStore(SESSIONS_STORE, 'readonly', (store) => store.get(recordingUuid))) || null;
    } catch {
        return null;
    }
}

export async function deleteSession(recordingUuid) {
    if (!isIndexedDbSupported() || !recordingUuid) return;
    try {
        const chunks = await getPendingChunks(recordingUuid);
        for (const chunk of chunks) {
            await deleteChunk(chunk.id);
        }
        await withStore(SESSIONS_STORE, 'readwrite', (store) => store.delete(recordingUuid));
    } catch {
        // Ignore cleanup failures
    }
}

export async function putChunk(chunk) {
    if (!isIndexedDbSupported() || !chunk?.recordingUuid) return;
    const id = chunk.id || `${chunk.recordingUuid}:${chunk.sequence}`;
    try {
        await withStore(CHUNKS_STORE, 'readwrite', (store) =>
            store.put({
                ...chunk,
                id,
                updatedAt: Date.now(),
            })
        );
    } catch {
        // Ignore non-fatal storage failures
    }
}

export async function deleteChunk(id) {
    if (!isIndexedDbSupported() || !id) return;
    try {
        await withStore(CHUNKS_STORE, 'readwrite', (store) => store.delete(id));
    } catch {
        // Ignore
    }
}

export async function getPendingChunks(recordingUuid) {
    if (!isIndexedDbSupported() || !recordingUuid) return [];
    try {
        const db = await openDb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(CHUNKS_STORE, 'readonly');
            const index = tx.objectStore(CHUNKS_STORE).index('recordingUuid');
            const req = index.getAll(recordingUuid);
            req.onsuccess = () => {
                const items = Array.isArray(req.result) ? req.result : [];
                items.sort((a, b) => Number(a.sequence) - Number(b.sequence));
                resolve(items);
            };
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => db.close();
            tx.onerror = () => db.close();
        });
    } catch {
        return [];
    }
}

export async function listRecoverableSessions() {
    if (!isIndexedDbSupported()) return [];
    try {
        const sessions = (await withStore(SESSIONS_STORE, 'readonly', (store) => store.getAll())) || [];
        const enriched = await Promise.all(
            sessions.map(async (session) => {
                const pending = await getPendingChunks(session.recordingUuid);
                const pendingBytes = pending.reduce((sum, item) => sum + Number(item.size || 0), 0);
                return {
                    ...session,
                    pendingChunkCount: pending.length,
                    pendingBytes,
                };
            })
        );
        return enriched
            .filter((s) => s.pendingChunkCount > 0 || ['interrupted', 'recording', 'paused'].includes(s.status))
            .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    } catch {
        return [];
    }
}

export const meetingRecorderDbSupported = isIndexedDbSupported;
