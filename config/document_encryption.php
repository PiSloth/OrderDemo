<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Application-Level Document Encryption at Rest (Method 1 — AES-256-GCM)
    |--------------------------------------------------------------------------
    |
    | Protects Live Word Documents and Live Knowledge Sheets against database-only
    | exposure and SQL backup leaks. This is server-side encryption at rest, NOT
    | zero-knowledge client-side encryption (reserved for future Method 2).
    |
    */
    'enabled' => (bool) env('DOCUMENT_ENCRYPTION_ENABLED', true),

    // Default encryption state for newly created Live Word Docs & Live Knowledge Sheets
    'default_encrypt_new' => (bool) env('DOCUMENT_ENCRYPTION_DEFAULT_NEW', true),

    // Active key version used for all new writes / re-encryption
    'active_key_version' => (string) env('DOCUMENT_ENCRYPTION_KEY_VERSION', 'k1'),

    // Comma-separated versioned keys: "k1:base64:...,k2:base64:..." (MUST be separate from APP_KEY)
    'keys' => (string) env('DOCUMENT_ENCRYPTION_KEYS', ''),

    // AI derived-content policy for encrypted Method 1 documents
    // Default false: never silently store decrypted plaintext chunks in unprotected tables.
    'ai' => [
        'allow_persisted_chunks_for_encrypted' => (bool) env('DOCUMENT_ENCRYPTION_ALLOW_AI_CHUNKS', false),
        'allow_ephemeral_summarization_for_encrypted' => (bool) env('DOCUMENT_ENCRYPTION_ALLOW_AI_SUMMARY', true),
    ],
];
