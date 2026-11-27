<?php

namespace Tests\Feature\Bugfix;

use App\Models\HotelRoomType;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class ServiceDetailResourceTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_service_detail_returns_real_room_type_schema_fields_without_dropped_columns(): void
    {
        $location = $this->createLocation('Phú Quốc');
        $category = $this->createCategory('Khách sạn');
        ['provider' => $provider] = $this->createApprovedProvider();

        ['service' => $hotel, 'room_type' => $room] = $this->createActiveHotelWithRoom(
            $provider,
            $location,
            $category,
            inventory: 7,
            roomPrice: 1_850_000
        );

        $room->update([
            'rank' => 'vip',
            'total_bedrooms' => 3,
            'total_bathrooms' => 2,
            'capacity_adults' => 6,
            'inventory' => 7,
        ]);

        // Tạo thêm phòng thứ 2 để kiểm tra danh sách nhiều hạng phòng
        HotelRoomType::create([
            'service_id' => $hotel->id,
            'name' => 'Standard Garden',
            'rank' => 'standard',
            'description' => 'Phòng tiêu chuẩn',
            'base_price' => 950_000,
            'inventory' => 12,
            'total_bedrooms' => 1,
            'total_bathrooms' => 1,
            'capacity_adults' => 2,
            'status' => 'active',
        ]);

        $res = $this->getJson('/api/general/get/services/detail/' . $hotel->slug);

        $res->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $hotel->id);

        $roomTypes = collect($res->json('data.room_types'));
        $this->assertCount(2, $roomTypes);

        $vipRoom = $roomTypes->firstWhere('id', $room->id);
        $this->assertNotNull($vipRoom);
        $this->assertSame('vip', $vipRoom['rank']);
        $this->assertSame(7, $vipRoom['inventory']);
        $this->assertSame(3, $vipRoom['total_bedrooms']);
        $this->assertSame(2, $vipRoom['total_bathrooms']);
        $this->assertSame(6, $vipRoom['capacity_adults']);

        // Không còn trả về các field đã bị drop trong DB gây giá trị 0 sai lệch
        $this->assertArrayNotHasKey('total_rooms', $vipRoom);
        $this->assertArrayNotHasKey('capacity_children', $vipRoom);
    }
}
