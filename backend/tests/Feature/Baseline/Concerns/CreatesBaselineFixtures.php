<?php

namespace Tests\Feature\Baseline\Concerns;

use App\Models\Category;
use App\Models\HotelDetail;
use App\Models\HotelRoomType;
use App\Models\Location;
use App\Models\ProviderProfile;
use App\Models\Service;
use App\Models\ServiceMedia;
use App\Models\TourDetail;
use App\Models\User;
use App\Models\Wallet;
use Illuminate\Support\Str;

trait CreatesBaselineFixtures
{
    protected function createAdminUser(array $overrides = []): User
    {
        return User::create(array_merge([
            'firebase_uid' => 'fb-admin-' . Str::random(10),
            'email' => 'admin-' . Str::random(8) . '@test.local',
            'display_name' => 'Admin Baseline',
            'role' => 'admin',
            'status' => 'active',
        ], $overrides));
    }

    protected function createTouristUser(float $walletBalance = 5_000_000, array $overrides = []): User
    {
        $user = User::create(array_merge([
            'firebase_uid' => 'fb-tourist-' . Str::random(10),
            'email' => 'tourist-' . Str::random(8) . '@test.local',
            'display_name' => 'Tourist Baseline',
            'role' => 'tourist',
            'status' => 'active',
        ], $overrides));

        Wallet::create([
            'user_id' => $user->id,
            'balance' => $walletBalance,
            'escrow_balance' => 0,
            'locked_balance' => 0,
            'currency' => 'VND',
        ]);

        return $user;
    }

    /**
     * @return array{user: User, provider: ProviderProfile, wallet: Wallet}
     */
    protected function createApprovedProvider(float $walletBalance = 0): array
    {
        $user = User::create([
            'firebase_uid' => 'fb-provider-' . Str::random(10),
            'email' => 'provider-' . Str::random(8) . '@test.local',
            'display_name' => 'Provider Baseline',
            'role' => 'provider',
            'status' => 'active',
        ]);

        $provider = ProviderProfile::create([
            'user_id' => $user->id,
            'business_name' => 'Baseline Travel Co ' . Str::random(4),
            'business_type' => 'hotel',
            'address' => 'Đà Nẵng, Việt Nam',
            'status' => 'approved',
        ]);

        $wallet = Wallet::create([
            'user_id' => $user->id,
            'balance' => $walletBalance,
            'escrow_balance' => 0,
            'locked_balance' => 0,
            'currency' => 'VND',
        ]);

        return compact('user', 'provider', 'wallet');
    }

    protected function createLocation(string $name = 'Đà Nẵng'): Location
    {
        return Location::create([
            'name' => $name,
            'slug' => Str::slug($name) . '-' . strtolower(Str::random(6)),
            'is_popular' => true,
        ]);
    }

    protected function createCategory(string $name = 'Khách sạn'): Category
    {
        return Category::create([
            'name' => $name,
            'slug' => Str::slug($name) . '-' . strtolower(Str::random(6)),
        ]);
    }

    /**
     * @return array{service: Service, room_type: HotelRoomType}
     */
    protected function createActiveHotelWithRoom(
        ProviderProfile $provider,
        Location $location,
        Category $category,
        int $inventory = 3,
        float $roomPrice = 1_000_000
    ): array {
        $service = Service::create([
            'provider_id' => $provider->id,
            'category_id' => $category->id,
            'location_id' => $location->id,
            'name' => 'Khách sạn Baseline ' . Str::random(5),
            'slug' => 'khach-san-baseline-' . strtolower(Str::random(6)),
            'type' => 'hotel',
            'status' => 'active',
            'base_price' => $roomPrice,
            'price_unit' => 'per_night',
            'description' => 'Khách sạn kiểm thử nền tảng.',
            'address' => '123 Võ Nguyên Giáp, Đà Nẵng',
            'amenities' => ['Wifi', 'Hồ bơi'],
            'includes' => ['Ăn sáng'],
            'excludes' => ['Thuế VAT'],
        ]);

        HotelDetail::create([
            'service_id' => $service->id,
            'star_rating' => 5,
            'checkin_time' => '14:00',
            'checkout_time' => '12:00',
        ]);

        ServiceMedia::create([
            'service_id' => $service->id,
            'url' => 'https://example.com/hotel-cover.jpg',
            'is_cover' => true,
            'sort_order' => 0,
            'type' => 'image',
        ]);

        $roomType = HotelRoomType::create([
            'service_id' => $service->id,
            'name' => 'Deluxe Ocean View',
            'rank' => 'standard',
            'description' => 'Phòng hướng biển tiêu chuẩn',
            'base_price' => $roomPrice,
            'inventory' => $inventory,
            'total_bedrooms' => 1,
            'total_bathrooms' => 1,
            'capacity_adults' => 2,
            'status' => 'active',
        ]);

        return ['service' => $service, 'room_type' => $roomType];
    }

    protected function createActiveTour(
        ProviderProfile $provider,
        Location $location,
        Category $category,
        int $maxGuests = 5,
        float $price = 500_000
    ): Service {
        $service = Service::create([
            'provider_id' => $provider->id,
            'category_id' => $category->id,
            'location_id' => $location->id,
            'name' => 'Tour Baseline ' . Str::random(5),
            'slug' => 'tour-baseline-' . strtolower(Str::random(6)),
            'type' => 'tour',
            'status' => 'active',
            'base_price' => $price,
            'price_unit' => 'per_person',
            'description' => 'Tour kiểm thử nền tảng.',
            'address' => 'Bến Du Thuyền Sông Hàn',
            'amenities' => ['Hướng dẫn viên'],
            'includes' => ['Vé tham quan'],
            'excludes' => ['Chi phí cá nhân'],
        ]);

        TourDetail::create([
            'service_id' => $service->id,
            'duration_days' => 2,
            'duration_nights' => 1,
            'max_guests' => $maxGuests,
        ]);

        ServiceMedia::create([
            'service_id' => $service->id,
            'url' => 'https://example.com/tour-cover.jpg',
            'is_cover' => true,
            'sort_order' => 0,
            'type' => 'image',
        ]);

        return $service;
    }
}
