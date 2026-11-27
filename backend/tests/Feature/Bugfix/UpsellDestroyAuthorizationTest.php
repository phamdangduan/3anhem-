<?php

namespace Tests\Feature\Bugfix;

use App\Http\Controllers\General\UpsellController;
use App\Models\HotelRoomType;
use App\Models\ServiceUpsell;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class UpsellDestroyAuthorizationTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_provider_cannot_delete_other_providers_upsell_but_can_delete_own(): void
    {
        $admin = $this->createAdminUser();
        $tourist = $this->createTouristUser();
        ['user' => $providerAUser, 'provider' => $providerA] = $this->createApprovedProvider();
        ['user' => $providerBUser] = $this->createApprovedProvider();

        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Khách sạn');
        ['service' => $hotelA, 'room_type' => $triggerA] = $this->createActiveHotelWithRoom($providerA, $location, $category);
        $targetA = HotelRoomType::create([
            'service_id' => $hotelA->id,
            'name' => 'Suite VIP A',
            'rank' => 'vip',
            'description' => 'Phòng nâng cấp',
            'base_price' => 2_500_000,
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
            'perk_discount_percent' => 100,
            'is_active' => true,
            'description' => 'Upsell của Provider A',
        ]);

        // 1. Chưa đăng nhập -> 401
        $this->deleteJson("/api/provider/upsells/{$upsellA->id}")
            ->assertStatus(401);

        // 2. Tourist -> 403
        $this->deleteJson(
            "/api/provider/upsells/{$upsellA->id}",
            [],
            $this->firebaseHeaders($tourist->firebase_uid, $tourist->email)
        )->assertStatus(403);

        // 3. Admin qua route /api/provider/upsells/{id} giữ đúng middleware role:provider hiện tại -> 403
        $this->deleteJson(
            "/api/provider/upsells/{$upsellA->id}",
            [],
            $this->firebaseHeaders($admin->firebase_uid, $admin->email)
        )->assertStatus(403);

        // 4. Provider B không được phép xóa Upsell của Provider A -> 403 và bản ghi còn nguyên
        $this->deleteJson(
            "/api/provider/upsells/{$upsellA->id}",
            [],
            $this->firebaseHeaders($providerBUser->firebase_uid, $providerBUser->email)
        )->assertStatus(403)
            ->assertJsonPath('success', false);

        $this->assertNotNull(ServiceUpsell::find($upsellA->id));

        // 5. Không tồn tại -> 404
        $this->deleteJson(
            '/api/provider/upsells/999999',
            [],
            $this->firebaseHeaders($providerAUser->firebase_uid, $providerAUser->email)
        )->assertStatus(404);

        // 6. Chính chủ Provider A -> 200 và bản ghi bị xóa khỏi DB
        $this->deleteJson(
            "/api/provider/upsells/{$upsellA->id}",
            [],
            $this->firebaseHeaders($providerAUser->firebase_uid, $providerAUser->email)
        )->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertNull(ServiceUpsell::find($upsellA->id));
    }

    public function test_admin_retains_destroy_authority_at_controller_level(): void
    {
        $admin = $this->createAdminUser();
        ['user' => $providerUser, 'provider' => $provider] = $this->createApprovedProvider();

        $location = $this->createLocation('Huế');
        $category = $this->createCategory('Khách sạn');
        ['service' => $hotel, 'room_type' => $trigger] = $this->createActiveHotelWithRoom($provider, $location, $category);
        $target = HotelRoomType::create([
            'service_id' => $hotel->id,
            'name' => 'Suite Hue',
            'rank' => 'vip',
            'description' => 'Phòng nâng cấp',
            'base_price' => 2_200_000,
            'inventory' => 2,
            'total_bedrooms' => 2,
            'total_bathrooms' => 1,
            'capacity_adults' => 4,
            'status' => 'active',
        ]);

        $upsell = ServiceUpsell::create([
            'provider_id' => $providerUser->id,
            'trigger_service_id' => $hotel->id,
            'trigger_room_type_id' => $trigger->id,
            'trigger_quantity' => 2,
            'target_service_id' => $hotel->id,
            'target_room_type_id' => $target->id,
            'perk_discount_percent' => 100,
            'is_active' => true,
            'description' => 'Admin governance test',
        ]);

        $req = Request::create("/api/provider/upsells/{$upsell->id}", 'DELETE');
        $req->setUserResolver(fn () => $admin);

        $response = app(UpsellController::class)->destroy($req, $upsell->id);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertNull(ServiceUpsell::find($upsell->id));
    }
}
