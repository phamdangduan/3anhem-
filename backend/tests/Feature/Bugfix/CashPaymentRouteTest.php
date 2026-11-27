<?php

namespace Tests\Feature\Bugfix;

use App\Models\Booking;
use App\Models\Wallet;
use App\Models\WalletTransaction;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class CashPaymentRouteTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_provider_can_confirm_70_percent_cash_payment_using_route_id_without_body(): void
    {
        $admin = $this->createAdminUser();
        $adminWallet = Wallet::create([
            'user_id' => $admin->id,
            'balance' => 0,
            'escrow_balance' => 600_000,
            'locked_balance' => 0,
            'currency' => 'VND',
        ]);

        $tourist = $this->createTouristUser(walletBalance: 0);
        ['user' => $providerUser, 'provider' => $provider, 'wallet' => $providerWallet] = $this->createApprovedProvider();
        $providerWallet->update(['escrow_balance' => 600_000]);

        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Tour');
        $tour = $this->createActiveTour($provider, $location, $category, maxGuests: 10, price: 2_000_000);

        $booking = Booking::create([
            'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-261127',
            'user_id' => $tourist->id,
            'service_id' => $tour->id,
            'provider_id' => $provider->id,
            'check_in_date' => now()->addDays(2)->toDateString(),
            'num_adults' => 1,
            'num_children' => 0,
            'unit_price' => 2_000_000,
            'subtotal' => 2_000_000,
            'discount_amount' => 0,
            'total_amount' => 2_000_000,
            'deposit_amount' => 600_000,
            'remaining_amount' => 1_400_000,
            'payment_method' => 'sepay',
            'payment_type' => 'deposit_30',
            'payment_status' => 'paid',
            'status' => 'confirmed',
            'deposit_paid_at' => now()->subHour(),
            'contact_name' => 'Khách Cọc Cash',
            'contact_phone' => '0901111222',
        ]);

        // Gọi đúng endpoint Provider với body rỗng giống Frontend providerApi.confirmCashPayment(id)
        $res = $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            [],
            $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email)
        );

        $res->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $booking->id)
            ->assertJsonPath('data.remaining_payment_method', 'cash')
            ->assertJsonPath('data.status', 'confirmed')
            ->assertJsonPath('data.payment_status', 'paid');

        $freshBooking = $booking->fresh();
        $this->assertNotNull($freshBooking->remaining_paid_at);
        $this->assertSame('cash', $freshBooking->remaining_payment_method);
        $this->assertEquals(1_400_000, (float) $freshBooking->remaining_amount);

        // Kiểm tra escrow_balance của cả Provider & Admin đều được cộng thêm 1,400,000đ (600k + 1.4M = 2.0M)
        $this->assertEquals(2_000_000, (float) $providerWallet->fresh()->escrow_balance);
        $this->assertEquals(2_000_000, (float) $adminWallet->fresh()->escrow_balance);

        $this->assertSame(
            1,
            WalletTransaction::where('wallet_id', $providerWallet->id)
                ->where('booking_id', $booking->id)
                ->where('type', 'deposit')
                ->where('amount', 1_400_000)
                ->count()
        );
        $this->assertSame(
            1,
            WalletTransaction::where('wallet_id', $adminWallet->id)
                ->where('booking_id', $booking->id)
                ->where('type', 'deposit')
                ->where('amount', 1_400_000)
                ->count()
        );

        // Gọi lại lần 2 bị chặn 404 vì remaining_paid_at đã có giá trị, không cộng trùng escrow
        $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            [],
            $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email)
        )->assertStatus(404);

        $this->assertEquals(2_000_000, (float) $providerWallet->fresh()->escrow_balance);
    }

    public function test_confirm_cash_payment_keeps_backward_compatibility_and_enforces_ownership(): void
    {
        $tourist = $this->createTouristUser(walletBalance: 0);
        ['user' => $ownerUser, 'provider' => $ownerProvider] = $this->createApprovedProvider();
        ['user' => $otherUser] = $this->createApprovedProvider();

        $location = $this->createLocation('Hội An');
        $category = $this->createCategory('Tour');
        $tour = $this->createActiveTour($ownerProvider, $location, $category);

        $booking = Booking::create([
            'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-261127',
            'user_id' => $tourist->id,
            'service_id' => $tour->id,
            'provider_id' => $ownerProvider->id,
            'check_in_date' => now()->addDays(2)->toDateString(),
            'num_adults' => 1,
            'num_children' => 0,
            'unit_price' => 1_000_000,
            'subtotal' => 1_000_000,
            'discount_amount' => 0,
            'total_amount' => 1_000_000,
            'deposit_amount' => 300_000,
            'remaining_amount' => 700_000,
            'payment_method' => 'sepay',
            'payment_type' => 'deposit_30',
            'payment_status' => 'paid',
            'status' => 'confirmed',
            'deposit_paid_at' => now()->subHour(),
            'contact_name' => 'Khách',
            'contact_phone' => '0902222333',
        ]);

        // Tourist bị chặn 403 bởi role middleware
        $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            [],
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(403);

        // Provider khác bị chặn 403 bởi ownership check
        $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            [],
            $this->firebaseHeaders($otherUser->firebase_uid, $otherUser->email)
        )->assertStatus(403);

        // Gọi kèm body booking_id cũ vẫn hoạt động bình thường
        $this->postJson(
            "/api/provider/bookings/{$booking->id}/confirm-cash-payment",
            ['booking_id' => $booking->id],
            $this->firebaseHeaders($ownerUser->firebase_uid, $ownerUser->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.remaining_payment_method', 'cash');
    }
}
