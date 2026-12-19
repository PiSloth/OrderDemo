<?php

return [
    'storage_disk' => env('DI_STORAGE_DISK', 'documents_private'),

    'max_upload_kb' => (int) env('DI_MAX_UPLOAD_KB', 20480), // 20 MB

    'allowed_extensions' => [
        'pdf',
        'docx',
        'txt',
        // Ready for Phase 1.5 / Phase 3 Office preview extensions:
        'xlsx',
        'pptx',
        'drawio',
    ],

    // Formats supported for AI text extraction
    'ai_extractable_extensions' => [
        'pdf',
        'docx',
        'txt',
        'xlsx',
    ],

    'chunking' => [
        'target_tokens' => (int) env('DI_CHUNK_TARGET_TOKENS', 450),
        'overlap_tokens' => (int) env('DI_CHUNK_OVERLAP_TOKENS', 60),
        'min_chunk_chars' => 40,
    ],

    'retrieval' => [
        'top_k' => (int) env('DI_RETRIEVAL_TOP_K', 6),
        'min_score_threshold' => (float) env('DI_RETRIEVAL_MIN_SCORE', 0.18),
        'max_context_tokens' => (int) env('DI_RETRIEVAL_MAX_CONTEXT_TOKENS', 3500),
    ],

    'embeddings' => [
        'provider' => env('DI_EMBEDDING_PROVIDER', env('AI_DEFAULT_PROVIDER', 'gemini')),
        'gemini_model' => env('DI_GEMINI_EMBEDDING_MODEL', 'gemini-embedding-001'),
        'openai_model' => env('DI_OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small'),
        'timeout' => (int) env('DI_EMBEDDING_TIMEOUT', 30),
    ],
];
