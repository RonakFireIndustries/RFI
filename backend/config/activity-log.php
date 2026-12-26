<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Automatic Activity Logging
    |--------------------------------------------------------------------------
    |
    | Every Eloquent write in App\Models is captured through wildcard model
    | events, with field-level old -> new diffs, the acting user, and request
    | metadata. Tune the lists below rather than editing application code.
    |
    */

    'enabled' => env('ACTIVITY_LOG_ENABLED', true),

    // Logs older than this many days are removed by activity-logs:prune.
    'retention_days' => env('ACTIVITY_LOG_RETENTION_DAYS', 365),

    // Only models in this namespace are logged (excludes package/vendor models).
    'models_namespace' => 'App\\Models\\',

    /*
     | High-frequency, derived, or purely internal tables that would drown out
     | meaningful business changes. Add any model class to silence it.
     */
    'exclude_models' => [
        \App\Models\ActivityLog::class,
        \App\Models\AuditSetting::class,
        \App\Models\Notification::class,
        \App\Models\ChatChannel::class,
        \App\Models\ChatMessage::class,
        \App\Models\ChatMessageRead::class,
        \App\Models\SystemException::class,
        \App\Models\DailyReportHistory::class,
        \App\Models\EmployeeShiftHistory::class,
        \App\Models\EmployeeSiteHistory::class,
        \App\Models\LeaveHistory::class,
    ],

    /*
     | Attribute names whose values must never be stored in old/new diffs.
     | Matching is case-insensitive and also matches substrings (e.g.
     | "remember_token", "fcm_token", "reset_password_token").
     */
    'redact_keys' => [
        'password',
        'token',
        'secret',
        'otp',
        'api_key',
        'private_key',
        'authorization',
        'credit_card',
    ],

    // Attributes that carry no business meaning in a diff.
    'ignore_attributes' => ['updated_at'],

    // Long text columns (notes, descriptions, JSON payloads) are truncated
    // per value so a single edit cannot bloat the activity log table.
    'max_value_length' => 2000,
];
