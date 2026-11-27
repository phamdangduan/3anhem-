<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Kreait\Laravel\Firebase\Facades\Firebase;

abstract class TestCase extends BaseTestCase
{
    /**
     * Bảo vệ tuyệt đối: không bao giờ cho phép Test Suite chạm vào PostgreSQL thật
     * (`social_travel_booking`). Chạy ngay trước khi Laravel Traits / RefreshDatabase thực thi.
     */
    protected function setUpTraits()
    {
        $this->assertIsolatedTestDatabase();

        return parent::setUpTraits();
    }

    protected function setUp(): void
    {
        parent::setUp();

        $this->assertIsolatedTestDatabase();
    }

    protected function assertIsolatedTestDatabase(): void
    {
        $defaultConnection = config('database.default');
        $database = config("database.connections.{$defaultConnection}.database");

        if ($defaultConnection === 'pgsql' && $database !== 'social_travel_booking_test') {
            throw new \RuntimeException(
                "SAFETY ABORT: PHPUnit on pgsql MUST target 'social_travel_booking_test', got '{$database}'."
            );
        }

        if ($defaultConnection === 'mongodb' && $database !== 'stb_mongo_test') {
            throw new \RuntimeException(
                "SAFETY ABORT: PHPUnit on mongodb MUST target 'stb_mongo_test', got '{$database}'."
            );
        }
    }

    /**
     * Tạo Authorization header giả lập Firebase ID Token cho FirebaseAuthMiddleware
     * và chặn gọi mạng ra Google Firebase trong môi trường test.
     */
    protected function firebaseHeaders(
        string $uid,
        string $email,
        ?string $name = 'Test User',
        ?string $picture = null
    ): array {
        Firebase::shouldReceive('auth')
            ->zeroOrMoreTimes()
            ->andThrow(new \RuntimeException('Offline test mode: fallback to JWT payload'));

        $header = rtrim(strtr(base64_encode(json_encode(['alg' => 'none', 'typ' => 'JWT'])), '+/', '-_'), '=');
        $payload = rtrim(strtr(base64_encode(json_encode(array_filter([
            'sub' => $uid,
            'email' => $email,
            'name' => $name,
            'picture' => $picture,
            'iat' => time(),
            'exp' => time() + 3600,
        ], fn ($v) => $v !== null))), '+/', '-_'), '=');

        $token = "{$header}.{$payload}.test_signature";

        return [
            'Authorization' => "Bearer {$token}",
            'Accept' => 'application/json',
        ];
    }
}
