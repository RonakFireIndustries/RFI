<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may configure your settings for cross-origin resource sharing
    | or "CORS". This determines what cross-origin operations may execute
    | in web browsers. You are free to adjust these settings as needed.
    |
    | To learn more: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
    |
    */

    'paths' => ['api/*', 'api/v1/*', 'sanctum/csrf-cookie', 'broadcasting/*'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    'allowed_origins' => [
        'https://rfi.ronakfire.com',
        'https://www.rfi.ronakfire.com',
        'https://rfibackend.ronakfire.com',
        'http://localhost:5173',
        'http://localhost:8000',
    ],

    // Allow common local-network dev origins (Vite --host / LAN access) so office PCs don't hit CORS.
    'allowed_origins_patterns' => [
        '#^http://localhost(:\d+)?$#',
        '#^http://127\\.0\\.0\\.1(:\d+)?$#',
        '#^http://192\\.168\\.\\d+\\.\\d+(:\d+)?$#',
        '#^http://10\\.\\d+\\.\\d+\\.\\d+(:\d+)?$#',
        '#^http://172\\.(1[6-9]|2\\d|3[0-1])\\.\\d+\\.\\d+(:\d+)?$#',
    ],

    // Reflect Access-Control-Request-Headers (Fruitcake's '*' behaviour) so custom
    // headers like X-Activity-Client-Buffered from the activity-log buffer never
    // break preflight when the frontend adds a new header.
    // Origins stay explicit because supports_credentials is true.
    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 86400,

    'supports_credentials' => true,

];
