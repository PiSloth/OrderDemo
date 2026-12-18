<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Enable OnlyOffice Document Server Integration
    |--------------------------------------------------------------------------
    |
    | When enabled, non-E2EE Live Docs and Live Sheets in STT Drive open inside
    | the self-hosted OnlyOffice Document Server. Client-passphrase E2EE items
    | continue using the browser-only TipTap / Univer editors.
    |
    */
    'enabled' => (bool) env('ONLYOFFICE_ENABLED', true),

    /*
    |--------------------------------------------------------------------------
    | OnlyOffice Document Server Base URL
    |--------------------------------------------------------------------------
    |
    | Public HTTPS URL of your OnlyOffice Document Server container.
    | Example: https://docs.shwetatar.com
    |
    */
    'url' => rtrim((string) env('ONLYOFFICE_URL', 'https://docs.shwetatar.com'), '/'),

    /*
    |--------------------------------------------------------------------------
    | JWT Authentication (HS256)
    |--------------------------------------------------------------------------
    |
    | Must match JWT_SECRET configured in your OnlyOffice Docker container.
    |
    */
    'jwt_secret' => (string) env('ONLYOFFICE_JWT_SECRET', ''),

    'jwt_header' => (string) env('ONLYOFFICE_JWT_HEADER', 'Authorization'),

    /*
    |--------------------------------------------------------------------------
    | Callback & File Download Base URL
    |--------------------------------------------------------------------------
    |
    | Base URL that the OnlyOffice VPS server uses to fetch files from and send
    | save callbacks to this Laravel application. Defaults to APP_URL.
    | Set this explicitly if your public domain differs from APP_URL.
    |
    */
    'callback_base_url' => rtrim((string) (env('ONLYOFFICE_CALLBACK_BASE_URL') ?: env('APP_URL', 'http://localhost')), '/'),

    /*
    |--------------------------------------------------------------------------
    | Storage & HTTP Settings
    |--------------------------------------------------------------------------
    */
    'storage_disk' => (string) env('ONLYOFFICE_STORAGE_DISK', env('DI_STORAGE_DISK', 'documents_private')),

    'verify_ssl' => (bool) env('ONLYOFFICE_VERIFY_SSL', true),

    'signed_url_ttl_minutes' => (int) env('ONLYOFFICE_SIGNED_URL_TTL_MINUTES', 120),

    'download_timeout_seconds' => (int) env('ONLYOFFICE_DOWNLOAD_TIMEOUT', 60),
];
