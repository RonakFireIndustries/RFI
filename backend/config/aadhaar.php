<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Aadhaar Verification Provider
    |--------------------------------------------------------------------------
    | Supported:
    |   - "offline"   : UIDAI Offline e-KYC (share-code ZIP or signed XML).
    |                   Free and official — verifies UIDAI's digital signature
    |                   against pinned UIDAI public certificates, locally.
    |   - "checksum"  : Local 12-digit format + Verhoeff checksum only.
    |   - "http"      : Generic paid KYC provider HTTP API.
    |   - "surepass"  : Surepass Aadhaar verification API (paid token required).
    */
    'provider' => env('AADHAAR_VERIFICATION_PROVIDER', 'offline'),

    'offline' => [
        // Bundled UIDAI certificates in resources/certificates/ are always loaded.
        // Comma-separated paths to additional UIDAI .cer (PEM or DER) files.
        'certificates' => array_values(array_filter(array_map('trim', explode(',', (string) env('AADHAAR_OFFLINE_CERTIFICATES', ''))))),

        // Never disable signature verification on production.
        'verify_signature' => env('AADHAAR_OFFLINE_VERIFY_SIGNATURE', true),

        // Max age of the Offline e-KYC download in days (0 disables the age check).
        'max_age_days' => (int) env('AADHAAR_OFFLINE_MAX_AGE_DAYS', 30),

        'max_zip_bytes' => 5 * 1024 * 1024,
        'max_xml_bytes' => 5 * 1024 * 1024,
    ],

    'http' => [
        'url' => env('AADHAAR_VERIFICATION_URL'),
        'method' => env('AADHAAR_VERIFICATION_METHOD', 'POST'),
        'token' => env('AADHAAR_VERIFICATION_TOKEN'),
        'token_header' => env('AADHAAR_VERIFICATION_TOKEN_HEADER', 'Authorization'),
        'token_prefix' => env('AADHAAR_VERIFICATION_TOKEN_PREFIX', 'Bearer'),
        'number_field' => env('AADHAAR_VERIFICATION_NUMBER_FIELD', 'id_number'),
        'timeout' => (int) env('AADHAAR_VERIFICATION_TIMEOUT', 20),

        'success_path' => env('AADHAAR_VERIFICATION_SUCCESS_PATH', 'success'),
        'valid_path' => env('AADHAAR_VERIFICATION_VALID_PATH'),
        'name_path' => env('AADHAAR_VERIFICATION_NAME_PATH', 'data.full_name'),
        'reference_id_path' => env('AADHAAR_VERIFICATION_REFERENCE_ID_PATH', 'data.reference_id'),
        'message_path' => env('AADHAAR_VERIFICATION_MESSAGE_PATH', 'message'),
    ],

    // Preset for Surepass (set AADHAAR_VERIFICATION_PROVIDER=surepass).
    'surepass' => [
        'url' => env('SUREPASS_AADHAAR_URL', 'https://kyc-api.surepass.io/api/v1/aadhaar-verification'),
        'token' => env('SUREPASS_TOKEN'),
        'timeout' => (int) env('AADHAAR_VERIFICATION_TIMEOUT', 20),
    ],
];
