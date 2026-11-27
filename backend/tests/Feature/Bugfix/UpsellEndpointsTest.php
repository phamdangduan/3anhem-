<?php

namespace Tests\Feature\Bugfix;

use App\Models\HotelRoomType;
use App\Models\ServiceUpsell;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class UpsellEndpointsTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_provider_upsells_endpoint_enforces_roles_and_isolates_provider_ownership(): void
    {
        $admin = $this->createAdminUser();
        $tourist = $this->createTouristUser();
        ['user' => $providerAUser, 'provider' => $providerA] = $this->createApprovedProvider();
        ['user' => $providerBUser, 'provider' => $providerB] = $this->createApprovedProvider();

        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Khách sạn');

        ['service' => $hotelA, 'room_type' => $triggerA] = $this->createActiveHotelWithRoom($providerA, $location, $category);
        $targetA = HotelRoomType::create([
            'service_id' => $hotelA->id,
            'name' => 'Suite VIP A',
            'rank' => 'vip',
            'description' => 'Phòng Suite A',
            'base_price' => 2_500_000,
            'inventory' => 2,
            'total_bedrooms' => 2,
            'total_bathrooms' => 2,
            'capacity_adults' => 4,
            'status' => 'active',
        ]);
        $perkA = $this->createActiveTour($providerA, $location, $category);

        ['service' => $hotelB, 'room_type' => $triggerB] = $this->createActiveHotelWithRoom($providerB, $location, $category);
        $targetB = HotelRoomType::create([
            'service_id' => $hotelB->id,
            'name' => 'Suite VIP B',
            'rank' => 'vip',
            'description' => 'Phòng Suite B',
            'base_price' => 3_000_000,
            'inventory' => 2,
            'total_bedrooms' => 2,
            'total_bathrooms' => 2,
            'capacity_adults' => 4,
            'status' => 'active',
        ]);

        $upsellA = ServiceUpsell::create([
            'provider_id' => $providerAUser->id,
            'trigger_service_id' => $hotelA->id,
            'trigger_room_type_id' => $triggerA->id,
            'trigger_quantity' => 2,
            'target_service_id' => $hotelA->id,
            'target_room_type_id' => $targetA->id,
            'perk_service_id' => $perkA->id,
            'perk_discount_percent' => 100,
            'is_active' => true,
            'description' => 'Chiến dịch của Provider A',
        ]);

        $upsellB = ServiceUpsell::create([
            'provider_id' => $providerBUser->id,
            'trigger_service_id' => $hotelB->id,
            'trigger_room_type_id' => $triggerB->id,
            'trigger_quantity' => 2,
            'target_service_id' => $hotelB->id,
            'target_room_type_id' => $targetB->id,
            'perk_discount_percent' => 50,
            'is_active' => true,
            'description' => 'Chiến dịch riêng của Provider B',
        ]);

        $this->assertIsInt($upsellA->id);

        // 1. Chưa đăng nhập -> 401
        $this->getJson('/api/provider/upsells')->assertStatus(401);

        // 2. Tourist -> 403
        $this->getJson(
            '/api/provider/upsells',
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(403);

        // 3. Admin -> 403 (route nằm trong middleware role:provider)
        $this->getJson(
            '/api/provider/upsells',
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(403);

        // 4. Provider A -> 200 và CHỈ thấy đúng chiến dịch của Provider A, không lộ chiến dịch Provider B
        $resA = $this->getJson(
            '/api/provider/upsells',
            $this->firebaseHeaders($providerAUser->firebase_uid, $providerAUser->email)
        );

        $resA->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $upsellA->id)
            ->assertJsonPath('data.0.trigger_service.id', $hotelA->id)
            ->assertJsonPath('data.0.trigger_room_type.id', $triggerA->id)
            ->assertJsonPath('data.0.target_room_type.id', $targetA->id)
            ->assertJsonPath('data.0.perk_service.id', $perkA->id);

        // 5. Provider B -> 200 và CHỈ thấy đúng chiến dịch của Provider B
        $resB = $this->getJson(
            '/api/provider/upsells',
            $this->firebaseHeaders($providerBUser->firebase_uid, $providerBUser->email)
        );

        $resB->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $upsellB->id);
    }

    public function test_internal_and_n8n_upsells_endpoints_return_only_active_campaigns(): void
    {
        ['user' => $providerUser, 'provider' => $provider] = $this->createApprovedProvider();
        $location = $this->createLocation('Nha Trang');
        $category = $this->createCategory('Khách sạn');
        ['service' => $hotel, 'room_type' => $trigger] = $this->createActiveHotelWithRoom($provider, $location, $category);
        $target = HotelRoomType::create([
            'service_id' => $hotel->id,
            'name' => 'Presidential Suite',
            'rank' => 'vip',
            'description' => 'Phòng tổng thống',
            'base_price' => 5_000_000,
            'inventory' => 1,
            'total_bedrooms' => 3,
            'total_bathrooms' => 2,
            'capacity_adults' => 6,
            'status' => 'active',
        ]);

        $activeUpsell = ServiceUpsell::create([
            'provider_id' => $providerUser->id,
            'trigger_service_id' => $hotel->id,
            'trigger_room_type_id' => $trigger->id,
            'trigger_quantity' => 2,
            'target_service_id' => $hotel->id,
            'target_room_type_id' => $target->id,
            'perk_discount_percent' => 100,
            'is_active' => true,
            'description' => 'Active rule',
        ]);

        ServiceUpsell::create([
            'provider_id' => $providerUser->id,
            'trigger_service_id' => $hotel->id,
            'trigger_room_type_id' => $trigger->id,
            'trigger_quantity' => 3,
            'target_service_id' => $hotel->id,
            'target_room_type_id' => $target->id,
            'perk_discount_percent' => 50,
            'is_active' => false,
            'description' => 'Inactive rule',
        ]);

        $this->getJson('/api/internal/upsells/list')
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $activeUpsell->id);

        $this->getJson('/api/n8n/upsells/internal-list')
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $activeUpsell->id);
    }
}
