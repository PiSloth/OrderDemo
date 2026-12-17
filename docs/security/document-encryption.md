# Encrypted Live Documents & Live Knowledge Sheets — Security Architecture

This document defines the threat model, cryptographic design, key backup & recovery procedure, key rotation runbook, AI derived-content policy, and plaintext exposure checklist for **STT Drive** Live Word Documents and Live Knowledge Sheets.

---

## 1. Threat Model (Mandatory Disclosure)

### Default Mode: Method 1 — Server-Side Application-Level Encryption at Rest (`server_aes_256_gcm`)
- **What it protects against:**
  - Unauthorized database dumps, leaked SQL backups, compromised read-only DB credentials, or shared hosting DB storage exposure.
  - Ciphertext tampering or cross-record ciphertext swapping (prevented via AES-256-GCM authentication tags + AAD binding).
- **What it does NOT protect against:**
  - **Method 1 is NOT zero-knowledge encryption.** A fully compromised application server (with read access to `.env` / secret manager AND live PHP execution) can decrypt Method 1 documents.
  - Mitigation: restrict OS/SSH/deploy access to production servers, isolate secret management from DB backups, enforce HTTPS/TLS in transit, and apply strict Laravel authorization before every decrypt call.

### Future Extension: Method 2 — User-Controlled Passphrase Encryption (`client_passphrase_e2ee`)
- The schema (`encryption_mode`, `encryption_metadata`) and `DocumentEncryptionService::allowsServerSideAiProcessing()` already include the `client_passphrase_e2ee` extension point.
- When Method 2 is added in the future, server-side AI indexing and summarization are automatically blocked (`allowsServerSideAiProcessing()` returns `false`).

---

## 2. Cryptographic Specification

- **Cipher:** AES-256-GCM (`openssl_encrypt` / `openssl_decrypt` with `aes-256-gcm`).
- **Key Material:** 256-bit (32-byte) dedicated keys configured in `DOCUMENT_ENCRYPTION_KEYS`, strictly **separate from Laravel `APP_KEY`** (`EncryptionKeyManager` rejects any key identical to `APP_KEY`).
- **Nonce / IV:** Fresh 12-byte cryptographically secure random nonce (`random_bytes(12)`) per encryption operation — never reused.
- **Authentication Tag:** 16-byte GCM tag verified on every decrypt.
- **Additional Authenticated Data (AAD):**
  ```text
  {document_uuid}|v{version_id}|{content_type}|fmt{format_version}
  ```
  - Prevents swapping ciphertext between documents, versions, or content types (`word_html`, `sheet_workbook`, `sheet_row_cells`).
- **Envelope Format (`fmt1`):**
  ```json
  {"__enc":1,"v":1,"mode":"server_aes_256_gcm","alg":"aes-256-gcm","kv":"k1","iv":"...","tag":"...","ct":"..."}
  ```
- **Atomic Persistence:** Every write runs inside `DB::transaction()` and performs a **post-encryption round-trip GCM verification** before committing. If encryption fails, the transaction rolls back and preserves the previous valid ciphertext.
- **Safe Error Handling:** Decryption or tampering failures return a generic HTTP `422` message without cryptographic internals and log **only** `document_uuid` and `error_code`.

---

## 3. Key Configuration, Backup & Recovery

### Environment Variables
```env
DOCUMENT_ENCRYPTION_ENABLED=true
DOCUMENT_ENCRYPTION_DEFAULT_NEW=true
DOCUMENT_ENCRYPTION_KEY_VERSION=k1
DOCUMENT_ENCRYPTION_KEYS=k1:base64:<32-byte-random-base64>
```

### Generating a New 256-Bit Key
```bash
php -r "echo 'base64:' . base64_encode(random_bytes(32)) . PHP_EOL;"
```

### Key Backup & Recovery Rules
1. **Never store `DOCUMENT_ENCRYPTION_KEYS` inside database backup archives** or commit them to Git.
2. Back up keys independently in an approved secret manager (e.g., AWS Secrets Manager, HashiCorp Vault, 1Password Business) or an encrypted offline vault with dual-custody access.
3. **Never delete an old key version (`k1`, `k2`, ...)** while any active or soft-deleted (`deleted_at IS NOT NULL`) record still references it.
4. **Recovery Verification Procedure (test quarterly in staging):**
   1. Restore a MySQL snapshot to an isolated staging environment.
   2. Inject `DOCUMENT_ENCRYPTION_KEYS` from the offline vault / secret manager (NOT from the DB backup).
   3. Run `php artisan di:rotate-encryption-keys --dry-run` and open a sample encrypted Word document and Knowledge Sheet as an authorized test user.
   4. Confirm transparent decryption succeeds and raw DB columns remain ciphertext.

---

## 4. Key Rotation Runbook

1. Generate a new 32-byte key for version `k2`.
2. Append `k2` to `DOCUMENT_ENCRYPTION_KEYS` while **keeping `k1`**:
   ```env
   DOCUMENT_ENCRYPTION_KEY_VERSION=k2
   DOCUMENT_ENCRYPTION_KEYS=k1:base64:<old-key>,k2:base64:<new-key>
   ```
3. Clear/refresh config cache (`php artisan config:clear` / `php artisan config:cache`). All new writes immediately use `k2`; existing `k1` records continue decrypting seamlessly.
4. Inspect pending records:
   ```bash
   php artisan di:rotate-encryption-keys --dry-run
   ```
5. Execute controlled re-encryption:
   ```bash
   php artisan di:rotate-encryption-keys
   ```
6. Verify zero records remain on `k1`:
   ```sql
   SELECT encryption_key_version, COUNT(*) FROM company_word_documents WHERE is_encrypted = 1 GROUP BY encryption_key_version;
   SELECT encryption_key_version, COUNT(*) FROM company_knowledge_sheets WHERE is_encrypted = 1 GROUP BY encryption_key_version;
   ```
7. Only after **both queries return zero `k1` rows** (including soft-deleted rows) and backups using `k1` are outside your retention window, retire `k1` from `DOCUMENT_ENCRYPTION_KEYS`.

---

## 5. AI Integration & Derived-Content Security Policy

- **Default for encrypted documents:** `ai_enabled` defaults to `false` when `is_encrypted = true`.
- **Policy:** Never silently extract plaintext chunks or generate vector embeddings into unencrypted `company_document_chunks` tables from encrypted Live Documents without an explicit opt-in and security review.
- **Future Method 2 (`client_passphrase_e2ee`):** Server-side AI processing is hard-disabled via `DocumentEncryptionService::allowsServerSideAiProcessing()`.

---

## 6. Plaintext Exposure Audit Checklist

| Surface | Control Implemented |
|---|---|
| **MySQL `content_html` / `workbook_data` / `rows.cells`** | Stored exclusively as AES-256-GCM JSON envelopes when `is_encrypted = true`. |
| **MySQL `content_text` search column** | Explicitly set to `NULL` when `is_encrypted = true`; SQL `LIKE` body search restricted to `is_encrypted = false`. Title, description, folder, and department remain searchable. |
| **Activity Logs (`company_knowledge_sheet_activities`)** | `old_value` and `new_value` set to `NULL`; generic summary (`"Updated encrypted cell data"`) logged with actor, timestamp, and sheet ID. |
| **Application Logs (`laravel.log`)** | Only `document_uuid` and `error_code` logged on encryption/decryption failure. Never logs plaintext, ciphertext, or keys. |
| **Temporary Export Files (`.docx`)** | Created in system temp dir with `chmod 0600` and guaranteed `unlink()` inside `try / finally`. |
| **Frontend / API Responses** | Encryption keys are never serialized to React or API payloads. Only safe metadata (`is_encrypted`, `encryption_mode`) is exposed. |
| **Cache & Queue Payloads** | Encrypted document plaintext is never cached or placed in queued job payloads. |
