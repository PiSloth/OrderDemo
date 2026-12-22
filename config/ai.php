<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Default AI Provider
    |--------------------------------------------------------------------------
    |
    | The default provider resolved by AIProviderInterface. Additional providers
    | (e.g., anthropic, gemini) can be registered here without changing app logic.
    |
    */
    'default_provider' => env('AI_DEFAULT_PROVIDER', 'openai'),

    /*
    |--------------------------------------------------------------------------
    | Access Control (Spatie Permissions)
    |--------------------------------------------------------------------------
    |
    | Requires `ai.access` to use AI chat & endpoints, and `ai.dashboard.view`
    | to view the AI Usage & Token Optimization dashboard (super_admin always allowed).
    |
    */
    'require_permission' => filter_var(env('AI_REQUIRE_PERMISSION', true), FILTER_VALIDATE_BOOL),
    'permission_name' => env('AI_PERMISSION_NAME', 'ai.access'),
    'dashboard_permission' => env('AI_DASHBOARD_PERMISSION', 'ai.dashboard.view'),
    'settings_permission' => env('AI_SETTINGS_PERMISSION', 'ai.settings.manage'),

    /*
    |--------------------------------------------------------------------------
    | Conversation & Safety Limits
    |--------------------------------------------------------------------------
    */
    'system_prompt' => env(
        'AI_SYSTEM_PROMPT',
        'You are the STT Excellent Workspace AI Assistant. Provide clear, accurate, concise, and helpful answers for company employees. Format structured output cleanly with Markdown when appropriate.'
    ),

    'history_window' => (int) env('AI_HISTORY_WINDOW', 20),

    'max_message_length' => (int) env('AI_MAX_MESSAGE_LENGTH', 12000),

    /*
    |--------------------------------------------------------------------------
    | Token Optimization Defaults (Overridable by Admins in ai_settings)
    |--------------------------------------------------------------------------
    */
    'optimization' => [
        'max_input_tokens' => (int) env('AI_MAX_INPUT_TOKENS', 6000),
        'max_output_tokens' => (int) env('AI_MAX_OUTPUT_TOKENS', 1500),
        'recent_message_window' => (int) env('AI_RECENT_MESSAGE_WINDOW', 8),
        'summary_trigger_messages' => (int) env('AI_SUMMARY_TRIGGER_MESSAGES', 10),
        'concise_response_enabled' => filter_var(env('AI_CONCISE_RESPONSE_ENABLED', true), FILTER_VALIDATE_BOOL),
        'concise_response_instruction' => env(
            'AI_CONCISE_RESPONSE_INSTRUCTION',
            'Be concise, direct, and structured. Avoid filler or repeating the question unless needed for clarity.'
        ),
        'prompt_caching_enabled' => filter_var(env('AI_PROMPT_CACHING_ENABLED', true), FILTER_VALIDATE_BOOL),
        'auto_model_routing_enabled' => filter_var(env('AI_AUTO_MODEL_ROUTING_ENABLED', true), FILTER_VALIDATE_BOOL),
        'daily_token_limit_per_user' => (int) env('AI_DAILY_TOKEN_LIMIT_PER_USER', 0),
        'monthly_token_limit_per_user' => (int) env('AI_MONTHLY_TOKEN_LIMIT_PER_USER', 0),
        'routing' => [
            'openai' => [
                'simple' => env('AI_OPENAI_SIMPLE_MODEL', 'gpt-4.1-nano'),
                'complex' => env('AI_OPENAI_COMPLEX_MODEL', 'gpt-4.1'),
            ],
            'gemini' => [
                'simple' => env('AI_GEMINI_SIMPLE_MODEL', 'gemini-3.5-flash-lite'),
                'complex' => env('AI_GEMINI_COMPLEX_MODEL', 'gemini-3.5-flash'),
            ],
        ],
    ],

    'rate_limits' => [
        'api_per_minute' => (int) env('AI_RATE_LIMIT_API_PER_MINUTE', 60),
        'messages_per_minute' => (int) env('AI_RATE_LIMIT_MESSAGES_PER_MINUTE', 20),
    ],

    /*
    |--------------------------------------------------------------------------
    | Content Creator Dedicated Model & Generation Defaults
    |--------------------------------------------------------------------------
    */
    'content_creator' => [
        'model' => [
            'openai' => env('AI_CONTENT_CREATOR_OPENAI_MODEL', 'gpt-4.1'),
            'gemini' => env('AI_CONTENT_CREATOR_GEMINI_MODEL', env('GEMINI_DEFAULT_MODEL', 'gemini-3.5-flash-lite')),
        ],
        'max_output_tokens' => [
            'generate' => (int) env('AI_CONTENT_CREATOR_MAX_OUTPUT_TOKENS', 6500),
            'refine' => (int) env('AI_CONTENT_CREATOR_REFINE_MAX_OUTPUT_TOKENS', 3000),
        ],
        'temperature' => [
            'generate' => (float) env('AI_CONTENT_CREATOR_GENERATE_TEMPERATURE', 0.85),
            'refine' => (float) env('AI_CONTENT_CREATOR_REFINE_TEMPERATURE', 0.5),
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Brick 2: Business SQL Intelligence Configuration
    |--------------------------------------------------------------------------
    | Uses the existing single-user MySQL connection wrapped in MySQL READ ONLY
    | transactions + Laravel's configured cache store (no Redis required).
    */
    'sql_intelligence' => [
        'enabled' => filter_var(env('AI_SQL_INTELLIGENCE_ENABLED', true), FILTER_VALIDATE_BOOL),
        'connection' => env('AI_SQL_CONNECTION', null), // null => default database connection
        'enforce_readonly_transaction' => filter_var(env('AI_SQL_ENFORCE_READONLY_TX', true), FILTER_VALIDATE_BOOL),
        'cache_store' => env('AI_SQL_CACHE_STORE', null), // null => default Laravel cache store
        'default_ttl_seconds' => (int) env('AI_SQL_DEFAULT_TTL', 300),
        'max_rows' => (int) env('AI_SQL_MAX_ROWS', 200),
        'default_timeout_seconds' => (int) env('AI_SQL_TIMEOUT_SECONDS', 10),
        'max_timeout_seconds' => (int) env('AI_SQL_MAX_TIMEOUT_SECONDS', 15),
        'max_tool_rounds' => (int) env('AI_SQL_MAX_TOOL_ROUNDS', 4),
    ],

    /*
    |--------------------------------------------------------------------------
    | Brick 1: Meeting Recorder & AI Transcription Configuration
    |--------------------------------------------------------------------------
    | Kept separate from `models` so existing chat model selection and tests
    | remain unaffected.
    */
    'transcription' => [
        'enabled' => filter_var(env('GEMINI_TRANSCRIPTION_ENABLED', true), FILTER_VALIDATE_BOOL),
        'provider' => env('AI_TRANSCRIPTION_PROVIDER', 'gemini'),
        'model' => env('GEMINI_TRANSCRIPTION_MODEL', 'gemini-3.5-flash-lite'),
        'timeout' => (int) env('GEMINI_TRANSCRIPTION_TIMEOUT', 150),
        'connect_timeout' => (int) env('GEMINI_TRANSCRIPTION_CONNECT_TIMEOUT', 20),
        'max_output_tokens' => (int) env('GEMINI_TRANSCRIPTION_MAX_OUTPUT_TOKENS', 32768),
        'retry_times' => (int) env('GEMINI_TRANSCRIPTION_RETRY_TIMES', 2),
        'retry_sleep_ms' => (int) env('GEMINI_TRANSCRIPTION_RETRY_SLEEP_MS', 1000),
        'storage_disk' => env('MEETING_AUDIO_DISK', 'meetings_private'),
        'chunk_timeslice_ms' => (int) env('MEETING_CHUNK_TIMESLICE_MS', 15000),
        'segment_duration_seconds' => (int) env('MEETING_SEGMENT_DURATION_SECONDS', 600),
        'max_recording_seconds' => (int) env('MEETING_MAX_RECORDING_SECONDS', 14400),
        'max_chunk_bytes' => (int) env('MEETING_MAX_CHUNK_BYTES', 20 * 1024 * 1024),
        'stale_temp_chunk_hours' => (int) env('MEETING_STALE_TEMP_CHUNK_HOURS', 72),
        'queue' => env('MEETING_TRANSCRIPTION_QUEUE', 'default'),
        'pricing' => [
            'gemini-2.5-flash' => [
                'input_per_million' => 1.00,
                'output_per_million' => 2.50,
                'currency' => 'USD',
            ],
            'gemini-2.5-flash-lite' => [
                'input_per_million' => 0.30,
                'output_per_million' => 0.40,
                'currency' => 'USD',
            ],
            'gemini-transcribe-1' => [
                'input_per_million' => 1.25,
                'output_per_million' => 7.50,
                'currency' => 'USD',
            ],
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Provider Configurations
    |--------------------------------------------------------------------------
    */
    'providers' => [
        'openai' => [
            'api_key' => env('OPENAI_API_KEY'),
            'base_url' => rtrim((string) env('OPENAI_BASE_URL', 'https://api.openai.com/v1'), '/'),
            'default_model' => env('OPENAI_DEFAULT_MODEL', 'gpt-4.1-mini'),
            'timeout' => (int) env('OPENAI_TIMEOUT', 60),
            'connect_timeout' => (int) env('OPENAI_CONNECT_TIMEOUT', 15),
            'max_output_tokens' => (int) env('OPENAI_MAX_OUTPUT_TOKENS', 2048),
            'retry_times' => (int) env('OPENAI_RETRY_TIMES', 2),
            'retry_sleep_ms' => (int) env('OPENAI_RETRY_SLEEP_MS', 500),
        ],
        'gemini' => [
            'api_key' => env('GEMINI_API_KEY'),
            'base_url' => rtrim((string) env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta'), '/'),
            'default_model' => env('GEMINI_DEFAULT_MODEL', 'gemini-3.5-flash-lite'),
            'timeout' => (int) env('GEMINI_TIMEOUT', 60),
            'connect_timeout' => (int) env('GEMINI_CONNECT_TIMEOUT', 15),
            'max_output_tokens' => (int) env('GEMINI_MAX_OUTPUT_TOKENS', 2048),
            'retry_times' => (int) env('GEMINI_RETRY_TIMES', 2),
            'retry_sleep_ms' => (int) env('GEMINI_RETRY_SLEEP_MS', 500),
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Configurable AI Models & Pricing
    |--------------------------------------------------------------------------
    |
    | Pricing is per 1,000,000 tokens in the configured currency.
    | Set input_per_million / output_per_million to null when pricing is unknown
    | so the UI will never display misleading cost estimates.
    |
    */
    'models' => [
        'gpt-4.1-mini' => [
            'provider' => 'openai',
            'label' => 'GPT-4.1 Mini',
            'description' => 'Fast, cost-efficient model for everyday workspace tasks.',
            'input_per_million' => 0.40,
            'output_per_million' => 1.60,
            'currency' => 'USD',
        ],
        'gpt-4.1' => [
            'provider' => 'openai',
            'label' => 'GPT-4.1',
            'description' => 'High-capability model for complex analysis and writing.',
            'input_per_million' => 2.00,
            'output_per_million' => 8.00,
            'currency' => 'USD',
        ],
        'gpt-4.1-nano' => [
            'provider' => 'openai',
            'label' => 'GPT-4.1 Nano',
            'description' => 'Ultra-fast, lowest-cost model for quick lookups and drafts.',
            'input_per_million' => 0.10,
            'output_per_million' => 0.40,
            'currency' => 'USD',
        ],
        'gpt-4o-mini' => [
            'provider' => 'openai',
            'label' => 'GPT-4o Mini',
            'description' => 'Balanced lightweight model.',
            'input_per_million' => 0.15,
            'output_per_million' => 0.60,
            'currency' => 'USD',
        ],
        'gemini-3.5-flash-lite' => [
            'provider' => 'gemini',
            'label' => 'Gemini 3.5 Flash-Lite',
            'description' => 'Fast, cost-efficient Google Gemini model for everyday tasks.',
            'input_per_million' => null,
            'output_per_million' => null,
            'currency' => 'USD',
        ],
        'gemini-3.5-flash' => [
            'provider' => 'gemini',
            'label' => 'Gemini 3.5 Flash',
            'description' => 'Balanced Google Gemini model for richer reasoning and drafting.',
            'input_per_million' => null,
            'output_per_million' => null,
            'currency' => 'USD',
        ],
        'gemini-flash-latest' => [
            'provider' => 'gemini',
            'label' => 'Gemini Flash (Latest)',
            'description' => 'Always tracks the latest stable Gemini Flash model.',
            'input_per_million' => null,
            'output_per_million' => null,
            'currency' => 'USD',
        ],
        'gemini-pro-latest' => [
            'provider' => 'gemini',
            'label' => 'Gemini Pro (Latest)',
            'description' => 'High-capability Gemini Pro model for complex analysis.',
            'input_per_million' => null,
            'output_per_million' => null,
            'currency' => 'USD',
        ],
    ],
];
