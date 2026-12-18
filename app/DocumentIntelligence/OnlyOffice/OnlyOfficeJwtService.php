<?php

namespace App\DocumentIntelligence\OnlyOffice;

use Illuminate\Http\Request;

class OnlyOfficeJwtService
{
    public function secret(): string
    {
        return trim((string) config('onlyoffice.jwt_secret', ''));
    }

    public function isConfigured(): bool
    {
        return $this->secret() !== '';
    }

    public function headerName(): string
    {
        return (string) config('onlyoffice.jwt_header', 'Authorization');
    }

    /**
     * Sign a payload using HS256 JWT (RFC 7519) compatible with OnlyOffice Document Server.
     *
     * @param  array<string, mixed>  $payload
     */
    public function encode(array $payload): string
    {
        $secret = $this->secret();
        if ($secret === '') {
            return '';
        }

        $header = ['alg' => 'HS256', 'typ' => 'JWT'];
        $headerB64 = $this->base64UrlEncode((string) json_encode($header, JSON_UNESCAPED_SLASHES));
        $payloadB64 = $this->base64UrlEncode((string) json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

        $signature = hash_hmac('sha256', "{$headerB64}.{$payloadB64}", $secret, true);
        $sigB64 = $this->base64UrlEncode($signature);

        return "{$headerB64}.{$payloadB64}.{$sigB64}";
    }

    /**
     * Verify and decode an HS256 JWT. Returns null if invalid or expired.
     *
     * @return array<string, mixed>|null
     */
    public function decode(string $token): ?array
    {
        $secret = $this->secret();
        if ($secret === '') {
            return null;
        }

        $parts = explode('.', trim($token));
        if (count($parts) !== 3) {
            return null;
        }

        [$headerB64, $payloadB64, $sigB64] = $parts;

        $headerJson = $this->base64UrlDecode($headerB64);
        $payloadJson = $this->base64UrlDecode($payloadB64);
        $signature = $this->base64UrlDecode($sigB64);

        if ($headerJson === null || $payloadJson === null || $signature === null) {
            return null;
        }

        $header = json_decode($headerJson, true);
        if (! is_array($header) || strtoupper((string) ($header['alg'] ?? '')) !== 'HS256') {
            return null;
        }

        $expected = hash_hmac('sha256', "{$headerB64}.{$payloadB64}", $secret, true);
        if (! hash_equals($expected, $signature)) {
            return null;
        }

        $payload = json_decode($payloadJson, true);
        if (! is_array($payload)) {
            return null;
        }

        if (isset($payload['exp']) && is_numeric($payload['exp']) && (int) $payload['exp'] < time() - 30) {
            return null;
        }

        return $payload;
    }

    /**
     * Extract and verify an OnlyOffice JWT from the request header (Bearer) or JSON body `token`.
     *
     * @return array<string, mixed>|null
     */
    public function verifyFromRequest(Request $request): ?array
    {
        $headerName = $this->headerName();
        $authHeader = (string) $request->header($headerName, '');
        if ($authHeader === '' && strtolower($headerName) !== 'authorization') {
            $authHeader = (string) $request->header('Authorization', '');
        }

        if ($authHeader !== '') {
            $token = preg_replace('/^Bearer\s+/i', '', trim($authHeader)) ?? '';
            if ($token !== '') {
                $decoded = $this->decode($token);
                if ($decoded !== null) {
                    return isset($decoded['payload']) && is_array($decoded['payload'])
                        ? $decoded['payload']
                        : $decoded;
                }
            }
        }

        $bodyToken = $request->input('token');
        if (is_string($bodyToken) && trim($bodyToken) !== '') {
            $decoded = $this->decode($bodyToken);
            if ($decoded !== null) {
                return isset($decoded['payload']) && is_array($decoded['payload'])
                    ? $decoded['payload']
                    : $decoded;
            }
        }

        return null;
    }

    protected function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    protected function base64UrlDecode(string $data): ?string
    {
        $remainder = strlen($data) % 4;
        if ($remainder > 0) {
            $data .= str_repeat('=', 4 - $remainder);
        }

        $decoded = base64_decode(strtr($data, '-_', '+/'), true);

        return $decoded === false ? null : $decoded;
    }
}
