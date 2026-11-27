<?php

namespace Tests\Feature\Baseline;

use App\Models\WalletTransaction;
use App\Models\WithdrawalRequest;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class WithdrawalTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_provider_can_request_withdrawal_and_cannot_exceed_available_balance(): void
    {
        ['user' => $providerUser] = $this->createApprovedProvider(walletBalance: 1_000_000);

        // Yêu cầu hợp lệ 600,000đ -> thành công
        $this->postJson('/api/provider/withdrawal-requests', [
            'amount' => 600_000,
            'bank_name' => 'MB Bank',
            'bank_account_number' => '0123456789',
            'bank_account_name' => 'NGUYEN VAN PROVIDER',
        ], $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        // Gửi thêm yêu cầu 500,000đ (tổng chờ > 1,000,000đ) -> bị từ chối 400
        $this->postJson('/api/provider/withdrawal-requests', [
            'amount' => 500_000,
            'bank_name' => 'MB Bank',
            'bank_account_number' => '0123456789',
            'bank_account_name' => 'NGUYEN VAN PROVIDER',
        ], $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email))
            ->assertStatus(400)
            ->assertJsonPath('success', false);

        $this->assertSame(
            1,
            WithdrawalRequest::where('user_id', $providerUser->id)->where('status', 'pending')->count()
        );
    }

    public function test_admin_can_approve_or_reject_withdrawal_requests(): void
    {
        $admin = $this->createAdminUser();
        ['user' => $providerUser, 'wallet' => $providerWallet] = $this->createApprovedProvider(walletBalance: 1_500_000);

        $approveReq = WithdrawalRequest::create([
            'user_id' => $providerUser->id,
            'amount' => 500_000,
            'bank_name' => 'Vietcombank',
            'bank_account_number' => '9988776655',
            'bank_account_name' => 'PROVIDER TEST',
            'status' => 'pending',
        ]);

        $rejectReq = WithdrawalRequest::create([
            'user_id' => $providerUser->id,
            'amount' => 400_000,
            'bank_name' => 'Vietcombank',
            'bank_account_number' => '9988776655',
            'bank_account_name' => 'PROVIDER TEST',
            'status' => 'pending',
        ]);

        $this->assertTrue(Str::isUuid($approveReq->id));

        // 1. Admin duyệt -> trừ 500,000đ khỏi ví Provider & tạo WalletTransaction
        $this->patchJson(
            "/api/admin/withdrawal-requests/{$approveReq->id}/approve",
            ['admin_note' => 'Đã chuyển khoản'],
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertSame('approved', $approveReq->fresh()->status);
        $this->assertEquals(1_000_000, (float) $providerWallet->fresh()->balance);
        $this->assertSame(
            1,
            WalletTransaction::where('wallet_id', $providerWallet->id)->where('type', 'withdrawal')->count()
        );

        // Duyệt lại lần 2 -> 400 không cho phép
        $this->patchJson(
            "/api/admin/withdrawal-requests/{$approveReq->id}/approve",
            [],
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(400);

        // 2. Admin từ chối -> số dư giữ nguyên 1,000,000đ
        $this->patchJson(
            "/api/admin/withdrawal-requests/{$rejectReq->id}/reject",
            ['admin_note' => 'Sai tên chủ tài khoản'],
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertSame('rejected', $rejectReq->fresh()->status);
        $this->assertSame('Sai tên chủ tài khoản', $rejectReq->fresh()->admin_note);
        $this->assertEquals(1_000_000, (float) $providerWallet->fresh()->balance);
    }
}
