<?php

namespace App\Services;

use App\Rules\ValidAadhaar;
use Illuminate\Support\Facades\Http;

class AadhaarVerificationService
{
    /**
     * Verify an Aadhaar number using the configured provider.
     *
     * @return array{
     *     verified: bool,
     *     provider: string,
     *     message: string,
     *     name: ?string,
     *     reference_id: string|null,
     *     data: array<string, mixed>
     * }
     */
    public function verify(string $number): array
    {
        $number = preg_replace('/\s+/', '', $number);

        if (!ValidAadhaar::isValid($number)) {
            return $this->result(false, 'checksum', 'Invalid Aadhaar number format or checksum.');
        }

        $provider = strtolower((string) config('aadhaar.provider', 'checksum'));

        if ($provider === 'checksum' || $provider === '') {
            return $this->result(true, 'checksum', 'Aadhaar number passed format and checksum validation (local check only).');
        }

        if ($provider === 'surepass') {
            return $this->verifySurepass($number);
        }

        if ($provider === 'http') {
            return $this->verifyHttp($number);
        }

        return $this->result(false, $provider, "Unknown Aadhaar verification provider '{$provider}'.");
    }

    private function verifyHttp(string $number): array
    {
        $cfg = config('aadhaar.http', []);

        if (empty($cfg['url'])) {
            return $this->result(false, 'http', 'Aadhaar verification URL is not configured.');
        }

        $tokenHeader = $cfg['token_header'] ?: 'Authorization';
        $token = $cfg['token'] ?? '';
        $prefix = $cfg['token_prefix'] ?? '';

        try {
            $pending = Http::timeout((int) ($cfg['timeout'] ?? 20))
                ->acceptJson();

            if ($token !== '') {
                $headerValue = trim($prefix . ' ' . $token);
                $pending = $pending->withHeaders([$tokenHeader => $headerValue]);
            }

            $numberField = $cfg['number_field'] ?: 'id_number';
            $response = strtoupper($cfg['method'] ?? 'POST') === 'GET'
                ? $pending->get($cfg['url'], [$numberField => $number])
                : $pending->post($cfg['url'], [$numberField => $number]);

            $body = $response->json();
            if (!is_array($body)) {
                $body = ['raw' => $response->body()];
            }

            $successPath = $cfg['success_path'] ?: 'success';
            $successFlag = data_get($body, $successPath);
            $isSuccess = $response->successful() && ($successFlag === null || filter_var($successFlag, FILTER_VALIDATE_BOOLEAN));

            $validPath = $cfg['valid_path'] ?? '';
            $isValid = $validPath !== ''
                ? filter_var(data_get($body, $validPath), FILTER_VALIDATE_BOOLEAN)
                : $isSuccess;

            $verified = $isSuccess && $isValid;

            $message = $verified
                ? 'Aadhaar verified successfully with provider.'
                : (data_get($body, $cfg['message_path'] ?: 'message') ?: $response->reasonPhrase() ?: 'Aadhaar verification failed.');

            $name = data_get($body, $cfg['name_path'] ?: 'data.full_name');
            $referenceId = data_get($body, $cfg['reference_id_path'] ?: 'data.reference_id');

            return $this->result($verified, 'http', (string) $message, is_string($name) ? $name : null, $referenceId !== null ? (string) $referenceId : null, [
                'status' => $response->status(),
                'response' => $body,
            ]);
        } catch (\Throwable $e) {
            return $this->result(false, 'http', 'Aadhaar provider request failed: ' . $e->getMessage());
        }
    }

    private function verifySurepass(string $number): array
    {
        $cfg = config('aadhaar.surepass', []);
        $token = $cfg['token'] ?? '';

        if (!$token) {
            return $this->result(false, 'surepass', 'SUREPASS_TOKEN is not configured.');
        }

        try {
            $response = Http::timeout((int) ($cfg['timeout'] ?? 20))
                ->withHeaders(['Authorization' => 'Bearer ' . $token])
                ->acceptJson()
                ->post($cfg['url'], [
                    'id_number' => $number,
                    'all_details' => true,
                ]);

            $body = $response->json();
            if (!is_array($body)) {
                $body = [];
            }

            $success = $response->successful() && filter_var($body['success'] ?? false, FILTER_VALIDATE_BOOLEAN);
            $clientStatus = data_get($body, 'data.client_id') ?? null;
            $aadhaarStatus = data_get($body, 'data.aadhaar_status') ?? null;

            // Surepass returns success=true and data (full_name, aadhaar_status, etc.) on verified Aadhaar.
            $verified = $success;
            $name = data_get($body, 'data.full_name');
            $message = $verified
                ? 'Aadhaar verified successfully with Surepass.'
                : (string) ($body['message'] ?? 'Aadhaar verification failed.');

            $referenceId = data_get($body, 'data.reference_id') ?? data_get($body, 'reference_id');

            return $this->result($verified, 'surepass', $message, is_string($name) ? $name : null, $referenceId !== null ? (string) $referenceId : null, [
                'status' => $response->status(),
                'client_id' => $clientStatus,
                'aadhaar_status' => $aadhaarStatus,
            ]);
        } catch (\Throwable $e) {
            return $this->result(false, 'surepass', 'Surepass request failed: ' . $e->getMessage());
        }
    }

    private function result(bool $verified, string $provider, string $message, ?string $name = null, ?string $referenceId = null, array $data = []): array
    {
        return [
            'verified' => $verified,
            'provider' => $provider,
            'message' => $message,
            'name' => $name,
            'reference_id' => $referenceId,
            'data' => $data,
        ];
    }
}
