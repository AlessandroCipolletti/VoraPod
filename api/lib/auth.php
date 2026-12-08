<?php

declare(strict_types=1);

function cookiePath(): string
{
    $base = appBasePath();
    if ($base === '/') {
        return '/';
    }
    return rtrim($base, '/');
}

function requestIsSecure(): bool
{
    $https = $_SERVER['HTTPS'] ?? '';
    if ($https !== '' && $https !== 'off') {
        return true;
    }
    return strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function b64urlEncode(string $raw): string
{
    return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
}

function b64urlDecode(string $raw): string
{
    $pad = strlen($raw) % 4;
    if ($pad > 0) {
        $raw .= str_repeat('=', 4 - $pad);
    }
    $decoded = base64_decode(strtr($raw, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}

function signSession(int $exp): string
{
    $secret = env('APP_SECRET');
    if ($secret === '') {
        throw new RuntimeException('APP_SECRET is missing');
    }
    $payload = b64urlEncode((string) json_encode(['exp' => $exp], JSON_THROW_ON_ERROR));
    $sig = b64urlEncode(hash_hmac('sha256', $payload, $secret, true));
    return $payload . '.' . $sig;
}

function sessionValid(?string $token): bool
{
    if ($token === null || $token === '' || !str_contains($token, '.')) {
        return false;
    }
    $secret = env('APP_SECRET');
    if ($secret === '') {
        return false;
    }
    [$payload, $sig] = explode('.', $token, 2);
    $expected = b64urlEncode(hash_hmac('sha256', $payload, $secret, true));
    if (!hash_equals($expected, $sig)) {
        return false;
    }
    $json = json_decode(b64urlDecode($payload), true);
    if (!is_array($json) || !isset($json['exp'])) {
        return false;
    }
    return (int) $json['exp'] > time();
}

function sessionCookieName(): string
{
    return 'VoraPodSession';
}

function legacySessionCookieName(): string
{
    return 'FairPodSession';
}

function currentToken(): ?string
{
    foreach ([sessionCookieName(), legacySessionCookieName()] as $name) {
        $cookie = $_COOKIE[$name] ?? '';
        if (is_string($cookie) && $cookie !== '') {
            return $cookie;
        }
    }
    return null;
}

function requireAuth(): void
{
    if (!sessionValid(currentToken())) {
        fail('Unauthorized', 401);
    }
}

function emitSessionCookie(string $name, string $token, int $maxAge): void
{
    $parts = [
        $name . '=' . rawurlencode($token),
        'Path=' . cookiePath(),
        'Max-Age=' . $maxAge,
        'HttpOnly',
        'SameSite=Lax',
    ];
    if (requestIsSecure()) {
        $parts[] = 'Secure';
    }
    header('Set-Cookie: ' . implode('; ', $parts), false);
}

function setSessionCookie(string $token, int $maxAge): void
{
    emitSessionCookie(sessionCookieName(), $token, $maxAge);
    // Drop the pre-rename cookie so devices converge on VoraPodSession.
    if (isset($_COOKIE[legacySessionCookieName()])) {
        emitSessionCookie(legacySessionCookieName(), '', 0);
    }
}

function clearSessionCookie(): void
{
    emitSessionCookie(sessionCookieName(), '', 0);
    emitSessionCookie(legacySessionCookieName(), '', 0);
}

function loginWithPassword(string $password): void
{
    $expected = env('APP_PASSWORD');
    if ($expected === '') {
        fail('APP_PASSWORD is not configured', 500);
    }
    $ok = hash_equals(hash('sha256', $expected), hash('sha256', $password));
    if (!$ok) {
        fail('Wrong password', 401);
    }
    $ttl = max(1, envInt('SESSION_TTL_DAYS', 14)) * 86400;
    $token = signSession(time() + $ttl);
    setSessionCookie($token, $ttl);
    jsonResponse(['ok' => true]);
}
