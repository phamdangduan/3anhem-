<?php

namespace Tests\Feature\Baseline;

use App\Models\Service;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class ServiceCatalogTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_locations_and_categories_use_integer_ids_and_are_accessible(): void
    {
        $location = $this->createLocation('Phú Quốc');
        $category = $this->createCategory('Nghỉ dưỡng');

        $this->assertIsInt($location->id);
        $this->assertIsInt($category->id);

        $locRes = $this->getJson('/api/locations')->assertStatus(200);
        $this->assertIsInt($locRes->json('data.0.id'));

        $catRes = $this->getJson('/api/general/get/categories')->assertStatus(200);
        $this->assertIsInt($catRes->json('data.0.id'));
    }

    public function test_public_service_listing_search_and_detail_preserve_cti_contract(): void
    {
        $location = $this->createLocation('Đà Lạt');
        $category = $this->createCategory('Tour khám phá');
        ['provider' => $provider] = $this->createApprovedProvider();

        $tour = $this->createActiveTour($provider, $location, $category, maxGuests: 12, price: 650_000);
        ['service' => $hotel, 'room_type' => $roomType] = $this->createActiveHotelWithRoom(
            $provider,
            $location,
            $category,
            inventory: 4,
            roomPrice: 1_200_000
        );

        // Tìm theo keyword
        $searchRes = $this->getJson('/api/general/get/services?keyword=' . urlencode($tour->name))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertSame($tour->id, $searchRes->json('data.0.id'));
        $this->assertTrue(Str::isUuid($searchRes->json('data.0.id')));

        // Chi tiết Tour (CTI delegation accessors)
        $tourDetail = $this->getJson('/api/general/get/services/detail/' . $tour->slug)
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $tour->id)
            ->assertJsonPath('data.duration_days', 2)
            ->assertJsonPath('data.duration_nights', 1)
            ->assertJsonPath('data.max_guests', 12)
            ->assertJsonPath('data.location.id', $location->id);

        $this->assertIsInt($tourDetail->json('data.location.id'));

        // Chi tiết Hotel + RoomType
        $hotelDetail = $this->getJson('/api/general/get/services/detail/' . $hotel->slug)
            ->assertStatus(200)
            ->assertJsonPath('data.id', $hotel->id)
            ->assertJsonPath('data.star_rating', 5)
            ->assertJsonPath('data.room_types.0.id', $roomType->id)
            ->assertJsonPath('data.room_types.0.capacity_adults', 2);

        $this->assertEquals(1_200_000, $hotelDetail->json('data.room_types.0.base_price'));
    }

    public function test_provider_can_create_tour_service_with_integer_refs_and_uuid_id(): void
    {
        $location = $this->createLocation('Nha Trang');
        $category = $this->createCategory('Biển đảo');
        ['user' => $providerUser] = $this->createApprovedProvider();

        $res = $this->postJson('/api/provider/services', [
            'name' => 'Tour 3 Đảo Nha Trang VIP',
            'type' => 'tour',
            'location_id' => $location->id,
            'category_id' => $category->id,
            'base_price' => 790_000,
            'duration_days' => 1,
            'duration_nights' => 0,
            'max_guests' => 25,
            'description' => 'Trải nghiệm lặn ngắm san hô.',
        ], $this->firebaseHeaders($providerUser->firebase_uid, $providerUser->email));

        $res->assertStatus(201)->assertJsonPath('success', true);

        $serviceId = $res->json('data.id');
        $this->assertTrue(Str::isUuid($serviceId));

        $saved = Service::with('tourDetail')->find($serviceId);
        $this->assertNotNull($saved);
        $this->assertSame($location->id, $saved->location_id);
        $this->assertSame($category->id, $saved->category_id);
        $this->assertSame(25, $saved->max_guests);
    }
}
