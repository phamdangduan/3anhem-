<?php

namespace Tests\Feature\Baseline;

use App\Models\Booking;
use App\Models\Wallet;
use App\Models\WalletTransaction;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class PaymentEscrowTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_wallet_full_payment_and_checkin_clearing_splits_95_provider_and_5_admin(): void
    {
        $admin = $this->createAdminUser();
        $adminWallet = Wallet::create([
            'user_id' => $admin->id,
            'balance' => 0,
            'escrow_balance' => 0,
            'locked_balance' => 0,
            'currency' => 'VND',
        ]);

        $tourist = $this->createTouristUser(walletBalance: 3_000_000);
        ['user' => $providerUser, 'provider' => $provider, 'wallet' => $providerWallet] = $this->createApprovedProvider();

        $location = $this->createLocation('Huế');
        $category = $this->createCategory('Tour');
        $tour = $this->createActiveTour($provider, $location, $category, maxGuests: 10, price: 1_000_000);

        $booking = Booking::create([
            'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-261127',
            'user_id' => $tourist->id,
            'service_id' => $tour->id,
            'provider_id' => $provider->id,
            'check_in_date' => now()->addDays(2)->toDateString(),
            'num_adults' => 2,
            'num_children' => 0,
            'unit_price' => 1_000_000,
            'subtotal' => 2_000_000,
            'discount_amount' => 0,
            'total_amount' => 2_000_000,
            'payment_method' => 'wallet',
            'payment_status' => 'pending',
            'status' => 'pending',
            'contact_name' => 'Khách Ví',
            'contact_phone' => '0900000001',
        ]);

        // 1. Tourist thanh toán full 100% bằng ví (2,000,000đ)
        $this->postJson('/api/payment/initiate', [
            'booking_id' => $booking->id,
            'payment_method' => 'wallet',
            'payment_type' => 'full_100',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.payment_status', 'paid')
            ->assertJsonPath('data.status', 'confirmed');

        $this->assertEquals(1_000_000, (float) $tourist->wallet->fresh()->balance);
        $this->assertEquals(2_000_000, (float) $providerWallet->fresh()->escrow_balance);
        $this->assertEquals(2_000_000, (float) $adminWallet->fresh()->escrow_balance);

        // 2. Provider xác nhận Check-in ('ongoing') -> giải ngân 95% (1,900,000đ) cho Provider, 5% (100,000đ) cho Admin
        $this->patchJson(
            "/api/provider/bookings/{$booking->id}/status",
            ['status' => 'ongoing'],
            $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.status', 'ongoing');

        $this->assertTrue($booking->fresh()->is_checked_in);
        $this->assertEquals(0, (float) $providerWallet->fresh()->escrow_balance);
        $this->assertEquals(1_900_000, (float) $providerWallet->fresh()->balance);
        $this->assertEquals(0, (float) $adminWallet->fresh()->escrow_balance);
        $this->assertEquals(100_000, (float) $adminWallet->fresh()->balance);
    }

    public function test_sepay_deposit_webhook_is_idempotent_and_cash_clearing_deducts_5_percent_platform_fee(): void
    {
        $admin = $this->createAdminUser();
        $adminWallet = Wallet::create([
            'user_id' => $admin->id,
            'balance' => 0,
            'escrow_balance' => 0,
            'locked_balance' => 0,
            'currency' => 'VND',
        ]);

        $tourist = $this->createTouristUser(walletBalance: 0);
        ['user' => $providerUser, 'provider' => $provider, 'wallet' => $providerWallet] = $this->createApprovedProvider();

        $location = $this->createLocation('Hội An');
        $category = $this->createCategory('Tour');
        $tour = $this->createActiveTour($provider, $location, $category, maxGuests: 10, price: 1_000_000);

        $booking = Booking::create([
            'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-261127',
            'user_id' => $tourist->id,
            'service_id' => $tour->id,
            'provider_id' => $provider->id,
            'check_in_date' => now()->addDays(3)->toDateString(),
            'num_adults' => 1,
            'num_children' => 0,
            'unit_price' => 1_000_000,
            'subtotal' => 1_000_000,
            'discount_amount' => 0,
            'total_amount' => 1_000_000,
            'payment_method' => 'sepay',
            'payment_status' => 'pending',
            'status' => 'pending',
            'contact_name' => 'Khách Cọc',
            'contact_phone' => '0900000002',
        ]);

        // 1. Khởi tạo cọc 30% qua SePay -> deposit=300,000, remaining=700,000
        $this->postJson('/api/payment/initiate', [
            'booking_id' => $booking->id,
            'payment_method' => 'sepay',
            'payment_type' => 'deposit_30',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        // 2. Bắn SePay Webhook TOCCOC 2 lần liên tiếp -> chỉ cộng escrow 300,000đ đúng 1 lần
        $webhookPayload = [
            'transferContent' => "TOCCOC {$booking->booking_code}",
            'transferAmount' => 300_000,
        ];
        $this->postJson('/api/payment/sepay/webhook', $webhookPayload)->assertStatus(200);
        $this->postJson('/api/payment/sepay/webhook', $webhookPayload)->assertStatus(200);

        $this->assertEquals(300_000, (float) $providerWallet->fresh()->escrow_balance);
        $this->assertSame(
            1,
            WalletTransaction::where('wallet_id', $providerWallet->id)
                ->where('booking_id', $booking->id)
                ->where('type', 'deposit')
                ->count()
        );

        // 3. Provider thu 70% tiền mặt tại quầy (truyền booking_id theo baseline hiện tại trước Phase 0B)
        $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            ['booking_id' => $booking->id],
            $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertSame('cash', $booking->fresh()->remaining_payment_method);

        // 4. Provider Check-in ('ongoing') -> Admin giữ 5% (50,000đ) từ tiền cọc, Provider nhận (300k - 50k) = 250,000đ
        $this->patchJson(
            "/api/provider/bookings/{$booking->id}/status",
            ['status' => 'ongoing'],
            $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email)
        )->assertStatus(200);

        $this->assertEquals(250_000, (float) $providerWallet->fresh()->balance);
        $this->assertEquals(50_000, (float) $adminWallet->fresh()->balance);
    }
}
