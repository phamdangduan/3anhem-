<?php

namespace Tests\Feature\Baseline;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class AuthSyncTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_unauthenticated_requests_are_rejected(): void
    {
        $this->postJson('/api/auth/post/sync')->assertStatus(401);
        $this->getJson('/api/user/get/profile')->assertStatus(401);
    }

    public function test_firebase_sync_creates_and_reuses_user_preserving_uuid(): void
    {
        $uid = 'fb-sync-' . Str::random(10);
        $email = 'sync-user-' . Str::random(6) . '@test.local';

        // Lần 1: tạo user mới với UUID
        $first = $this->postJson('/api/auth/post/sync', [
            'displayName' => 'Nguyễn Văn Test',
            'role' => 'tourist',
        ], $this->firebaseHeaders($uid, $email, 'Nguyễn Văn Test'));

        $first->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.email', $email)
            ->assertJsonPath('data.role', 'tourist')
            ->assertJsonPath('data.is_new_user', true);

        $userId = $first->json('data.id');
        $this->assertTrue(Str::isUuid($userId));

        // Lần 2: đăng nhập lại không tạo bản ghi mới, giữ nguyên UUID cũ
        $second = $this->postJson('/api/auth/post/sync', [
            'displayName' => 'Nguyễn Văn Updated',
        ], $this->firebaseHeaders($uid, $email, 'Nguyễn Văn Updated'));

        $second->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $userId)
            ->assertJsonPath('data.is_new_user', false);

        $this->assertSame(1, User::where('firebase_uid', $uid)->count());

        // Lấy profile qua token
        $this->getJson('/api/user/get/profile', $this->firebaseHeaders($uid, $email))
            ->assertStatus(200)
            ->assertJsonPath('data.id', $userId)
            ->assertJsonPath('data.social_active', false);
    }

    public function test_role_middleware_enforces_tourist_provider_and_admin_permissions(): void
    {
        $tourist = $this->createTouristUser();
        $admin = $this->createAdminUser();

        // Tourist bị chặn khỏi route admin và provider
        $this->getJson(
            '/api/admin/users',
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(403);

        $this->getJson(
            '/api/provider/services',
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(403);

        // Admin được phép truy cập /api/admin/users
        $this->getJson(
            '/api/admin/users',
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true);
    }
}
