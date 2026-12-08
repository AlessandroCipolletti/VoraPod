<?php

declare(strict_types=1);

function projectRoot(): string
{
    static $root = null;
    if ($root !== null) {
        return $root;
    }
    $candidates = [dirname(__DIR__), dirname(__DIR__, 2)];
    foreach ($candidates as $dir) {
        if (is_file($dir . '/.env')) {
            $root = $dir;
            return $root;
        }
    }
    $root = dirname(__DIR__);
    return $root;
}

function loadEnvFile(string $path): void
{
    if (!is_file($path)) {
        return;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES);
    if ($lines === false) {
        return;
    }
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || str_starts_with($line, '#')) {
            continue;
        }
        $eq = strpos($line, '=');
        if ($eq === false) {
            continue;
        }
        $key = trim(substr($line, 0, $eq));
        $value = trim(substr($line, $eq + 1));
        if ($value !== '' && ($value[0] === '"' || $value[0] === "'") && str_ends_with($value, $value[0])) {
            $value = substr($value, 1, -1);
        }
        if ($key === '' || getenv($key) !== false) {
            continue;
        }
        putenv($key . '=' . $value);
        $_ENV[$key] = $value;
    }
}

function env(string $key, string $default = ''): string
{
    $value = getenv($key);
    if ($value === false || $value === '') {
        return $default;
    }
    return $value;
}

function envInt(string $key, int $default): int
{
    $raw = env($key, (string) $default);
    return (int) $raw;
}

loadEnvFile(projectRoot() . '/.env');

function appBasePath(): string
{
    $base = env('APP_BASE_PATH', '/');
    if ($base === '' || $base === '/') {
        return '/';
    }
    $base = '/' . trim($base, '/') . '/';
    return $base;
}

function absoluteFromRoot(string $relativeOrAbsolute): string
{
    if ($relativeOrAbsolute === '') {
        return projectRoot();
    }
    if (str_starts_with($relativeOrAbsolute, '/')) {
        return $relativeOrAbsolute;
    }
    return projectRoot() . '/' . ltrim($relativeOrAbsolute, '/');
}

function legacyDbPath(): string
{
    return absoluteFromRoot('data/fairpod.sqlite');
}

function migrateLegacyDatabase(string $path): void
{
    if (is_file($path)) {
        return;
    }
    $legacy = legacyDbPath();
    if ($path === $legacy || !is_file($legacy)) {
        return;
    }
    $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('Could not create database directory');
    }
    if (!rename($legacy, $path)) {
        throw new RuntimeException('Could not migrate database from fairpod.sqlite');
    }
    foreach (['-wal', '-shm'] as $suffix) {
        if (is_file($legacy . $suffix)) {
            @rename($legacy . $suffix, $path . $suffix);
        }
    }
}

function dbPath(): string
{
    $path = absoluteFromRoot(env('DB_PATH', 'data/vorapod.sqlite'));
    migrateLegacyDatabase($path);
    return $path;
}

function mediaRoot(): string
{
    return absoluteFromRoot(env('MEDIA_PATH', 'data/media'));
}

set_exception_handler(static function (Throwable $error): void {
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode(['error' => $error->getMessage()], JSON_UNESCAPED_UNICODE);
    exit;
});
