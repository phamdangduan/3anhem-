<?php

namespace Tests\Feature\Baseline;

use App\Models\Booking;
use App\Models\Coupon;
use App\Models\ServiceAvailability;
use App\Models\SystemHoliday;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class BookingFlowTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_hotel_booking_applies_coupon_decrements_inventory_and_cancel_restores_it(): void
    {
        $tourist = $this->createTouristUser();
        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Khách sạn');
        ['provider' => $provider] = $this->createApprovedProvider();
        ['service' => $hotel, 'room_type' => $roomType] = $this->createActiveHotelWithRoom(
            $provider,
            $location,
            $category,
            inventory: 2,
            roomPrice: 1_000_000
        );

        $coupon = Coupon::create([
            'code' => 'SUMMER10',
            'type' => 'percent',
            'discount_value' => 10,
            'max_discount' => 250_000,
            'min_order_amount' => 500_000,
            'usage_limit' => 5,
            'used_count' => 0,
            'is_public' => true,
            'valid_from' => now()->subDay(),
            'valid_until' => now()->addDays(10),
        ]);

        $checkIn = now()->addDays(3)->toDateString();
        $checkOut = now()->addDays(5)->toDateString(); // 2 đêm => subtotal 2,000,000, giảm 10% = 200,000

        $res = $this->postJson('/api/bookings', [
            'service_id' => $hotel->id,
            'room_type_id' => $roomType->id,
            'check_in_date' => $checkIn,
            'check_out_date' => $checkOut,
            'num_adults' => 2,
            'num_children' => 0,
            'contact_name' => 'Trần Du Khách',
            'contact_email' => 'guest@test.local',
            'contact_phone' => '0901234567',
            'coupon_code' => 'SUMMER10',
            'payment_method' => 'sepay',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email));

        $res->assertStatus(201)
            ->assertJsonPath('success', true);

        $bookingId = $res->json('data.id');
        $this->assertTrue(Str::isUuid($bookingId));

        $booking = Booking::findOrFail($bookingId);
        $this->assertEquals(2_000_000, (float) $booking->subtotal);
        $this->assertEquals(200_000, (float) $booking->discount_amount);
        $this->assertEquals(1_800_000, (float) $booking->total_amount);
        $this->assertSame(1, $roomType->fresh()->inventory);
        $this->assertSame(1, $coupon->fresh()->used_count);

        // Hủy đơn -> hoàn trả inventory về 2
        $this->postJson(
            "/api/user/bookings/{$bookingId}/cancel",
            ['cancel_reason' => 'Đổi kế hoạch'],
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(200)->assertJsonPath('success', true);

        $this->assertSame('cancelled', $booking->fresh()->status);
        $this->assertSame(2, $roomType->fresh()->inventory);
    }

    public function test_tour_booking_respects_daily_slots_and_system_holiday_blocking(): void
    {
        $tourist = $this->createTouristUser();
        $location = $this->createLocation('Sapa');
        $category = $this->createCategory('Tour');
        ['provider' => $provider] = $this->createApprovedProvider();
        $tour = $this->createActiveTour($provider, $location, $category, maxGuests: 4, price: 500_000);

        $blockedDate = now()->addDays(4)->toDateString();
        SystemHoliday::create([
            'date' => $blockedDate,
            'name' => 'Ngày bảo trì quốc gia',
            'type' => 'emergency',
            'is_block_booking' => true,
        ]);

        // Bị chặn do SystemHoliday
        $this->postJson('/api/bookings', [
            'service_id' => $tour->id,
            'check_in_date' => $blockedDate,
            'num_adults' => 2,
            'contact_name' => 'Lê Khách',
            'contact_email' => 'guest@test.local',
            'contact_phone' => '0901112223',
            'payment_method' => 'wallet',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        // Ngày bình thường còn 4 chỗ: đặt 3 chỗ OK, đặt tiếp 2 chỗ thất bại
        $validDate = now()->addDays(6)->toDateString();

        $this->postJson('/api/bookings', [
            'service_id' => $tour->id,
            'check_in_date' => $validDate,
            'num_adults' => 2,
            'num_children' => 1,
            'contact_name' => 'Lê Khách',
            'contact_email' => 'guest@test.local',
            'contact_phone' => '0901112223',
            'payment_method' => 'wallet',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(201);

        $avail = ServiceAvailability::where('service_id', $tour->id)
            ->whereDate('available_date', $validDate)
            ->firstOrFail();
        $this->assertSame(3, $avail->booked_slots);

        // Vượt quá 4 chỗ -> controller throw Exception (trả 500 hiện tại) và booked_slots vẫn giữ nguyên 3
        $this->postJson('/api/bookings', [
            'service_id' => $tour->id,
            'check_in_date' => $validDate,
            'num_adults' => 2,
            'contact_name' => 'Lê Khách 2',
            'contact_email' => 'guest2@test.local',
            'contact_phone' => '0901112224',
            'payment_method' => 'wallet',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(500);

        $this->assertSame(3, $avail->fresh()->booked_slots);
    }
}
