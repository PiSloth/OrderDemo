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
        'cross_page_enabled' => filter_var(env('DI_CHUNK_CROSS_PAGE', true), FILTER_VALIDATE_BOOL),
        'respect_section_boundaries' => filter_var(env('DI_CHUNK_RESPECT_SECTIONS', true), FILTER_VALIDATE_BOOL),
        'myanmar_chars_per_token' => (float) env('DI_CHUNK_MYANMAR_CPT', 2.2),
        'english_chars_per_token' => (float) env('DI_CHUNK_ENGLISH_CPT', 3.8),
    ],

    'retrieval' => [
        'top_k' => (int) env('DI_RETRIEVAL_TOP_K', 6),
        'candidate_pool_size' => (int) env('DI_RETRIEVAL_CANDIDATE_POOL_SIZE', 12),
        'min_score_threshold' => (float) env('DI_RETRIEVAL_MIN_SCORE', 0.18),
        'max_context_tokens' => (int) env('DI_RETRIEVAL_MAX_CONTEXT_TOKENS', 3500),
        'vector_scan_batch_size' => (int) env('DI_RETRIEVAL_VECTOR_BATCH_SIZE', 200),
        'lexical_candidate_limit' => (int) env('DI_RETRIEVAL_LEXICAL_LIMIT', 40),
        'semantic_candidate_limit' => (int) env('DI_RETRIEVAL_SEMANTIC_LIMIT', 40),
        'classification_soft_boost' => (float) env('DI_RETRIEVAL_CLASSIFICATION_BOOST', 0.10),
        'weights' => [
            'semantic' => (float) env('DI_RETRIEVAL_WEIGHT_SEMANTIC', 0.55),
            'keyword' => (float) env('DI_RETRIEVAL_WEIGHT_KEYWORD', 0.25),
            'title' => (float) env('DI_RETRIEVAL_WEIGHT_TITLE', 0.20),
            'fulltext_boost' => (float) env('DI_RETRIEVAL_FULLTEXT_BOOST', 0.15),
        ],
    ],

    'rag' => [
        'llm_rerank_enabled' => filter_var(env('DI_RAG_LLM_RERANK_ENABLED', true), FILTER_VALIDATE_BOOL),
        'rerank_min_score' => (float) env('DI_RAG_RERANK_MIN_SCORE', 0.55),
        'partial_min_score' => (float) env('DI_RAG_PARTIAL_MIN_SCORE', 0.40),
        'semantic_candidate_min_score' => (float) env('DI_RAG_SEMANTIC_CANDIDATE_MIN', 0.58),
        'max_final_chunks' => (int) env('DI_RAG_MAX_FINAL_CHUNKS', 4),
        'contact_match_penalty' => (float) env('DI_RAG_CONTACT_MATCH_PENALTY', 0.35),
        'judge_max_candidates' => (int) env('DI_RAG_JUDGE_MAX_CANDIDATES', 6),
        'judge_max_output_tokens' => (int) env('DI_RAG_JUDGE_MAX_OUTPUT_TOKENS', 1200),
        'judge_snippet_chars' => (int) env('DI_RAG_JUDGE_SNIPPET_CHARS', 360),
        'judge_transient_retries' => (int) env('DI_RAG_JUDGE_TRANSIENT_RETRIES', 1),
        'judge_retry_sleep_ms' => (int) env('DI_RAG_JUDGE_RETRY_SLEEP_MS', 150),
        'diagnostics_enabled' => filter_var(env('DI_RAG_DIAGNOSTICS_ENABLED', true), FILTER_VALIDATE_BOOL),
        'diagnostics_log_query_preview' => filter_var(env('DI_RAG_DIAGNOSTICS_LOG_QUERY_PREVIEW', true), FILTER_VALIDATE_BOOL),
    ],

    'embeddings' => [
        'provider' => env('DI_EMBEDDING_PROVIDER', env('AI_DEFAULT_PROVIDER', 'gemini')),
        'gemini_model' => env('DI_GEMINI_EMBEDDING_MODEL', 'gemini-embedding-001'),
        'openai_model' => env('DI_OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small'),
        'timeout' => (int) env('DI_EMBEDDING_TIMEOUT', 30),
        'batch_size' => (int) env('DI_EMBEDDING_BATCH_SIZE', 50),
        'max_batch_tokens' => (int) env('DI_EMBEDDING_MAX_BATCH_TOKENS', 24000),
        'retry_times' => (int) env('DI_EMBEDDING_RETRY_TIMES', 3),
        'retry_sleep_ms' => (int) env('DI_EMBEDDING_RETRY_SLEEP_MS', 500),
        'target_rpm' => (int) env('DI_EMBEDDING_TARGET_RPM', 90),
        'queue' => env('DI_EMBEDDING_QUEUE', 'gemini-embedding'),
        'max_batch_attempts' => (int) env('DI_EMBEDDING_MAX_BATCH_ATTEMPTS', 8),
        'daily_quota_pause_minutes' => (int) env('DI_EMBEDDING_DAILY_PAUSE_MINUTES', 60),
        'in_flight_ttl_seconds' => (int) env('DI_EMBEDDING_IN_FLIGHT_TTL', 120),
        'resumable_batch_mode' => filter_var(env('DI_EMBEDDING_RESUMABLE_BATCH_MODE', true), FILTER_VALIDATE_BOOL),
    ],

    'indexing' => [
        'strip_repeating_headers_footers' => filter_var(env('DI_INDEXING_STRIP_HEADERS', true), FILTER_VALIDATE_BOOL),
        'header_footer_min_page_ratio' => (float) env('DI_INDEXING_HEADER_RATIO', 0.5),
        'llm_classification_enabled' => filter_var(env('DI_INDEXING_LLM_CLASSIFY_ENABLED', false), FILTER_VALIDATE_BOOL),
        'prefer_pdftotext' => filter_var(env('DI_INDEXING_PREFER_PDFTOTEXT', true), FILTER_VALIDATE_BOOL),
        'pdftotext_binary' => env('DI_PDFTOTEXT_BINARY', 'pdftotext'),
        'pdftotext_timeout' => (int) env('DI_PDFTOTEXT_TIMEOUT', 60),
        'memory_limit' => env('DI_INDEXING_MEMORY_LIMIT', '512M'),
        'stale_processing_minutes' => (int) env('DI_INDEXING_STALE_MINUTES', 10),
        'vision_fallback' => [
            'enabled' => filter_var(env('DI_PDF_VISION_FALLBACK_ENABLED', false), FILTER_VALIDATE_BOOL),
            'model' => env('DI_PDF_VISION_MODEL', ''),
            'pdftoppm_binary' => env('DI_PDFTOPPM_BINARY', 'pdftoppm'),
            'render_dpi' => (int) env('DI_PDF_VISION_DPI', 150),
            'max_pages_per_document' => (int) env('DI_PDF_VISION_MAX_PAGES', 60),
            'pdf_batch_size' => (int) env('DI_PDF_VISION_PDF_BATCH_SIZE', 5),
            'max_inline_pdf_bytes' => (int) env('DI_PDF_VISION_MAX_INLINE_BYTES', 15728640),
            'delay_ms' => (int) env('DI_PDF_VISION_DELAY_MS', 250),
            'retry_times' => (int) env('DI_PDF_VISION_RETRY_TIMES', 3),
            'timeout' => (int) env('DI_PDF_VISION_TIMEOUT', 90),
        ],
    ],

    'learning' => [
        'retrieval_enabled' => filter_var(env('DI_RAG_LEARNING_RETRIEVAL_ENABLED', false), FILTER_VALIDATE_BOOL),
        'semantic_match_enabled' => filter_var(env('DI_RAG_LEARNING_SEMANTIC_MATCH', false), FILTER_VALIDATE_BOOL),
        'retrieval_boost' => (float) env('DI_RAG_LEARNING_RETRIEVAL_BOOST', 0.15),
        'negative_prior_penalty' => (float) env('DI_RAG_LEARNING_NEGATIVE_PENALTY', 0.30),
        'lexical_match_threshold' => (float) env('DI_RAG_LEARNING_LEXICAL_THRESHOLD', 0.50),
        'semantic_match_threshold' => (float) env('DI_RAG_LEARNING_SEMANTIC_THRESHOLD', 0.78),
    ],
];
