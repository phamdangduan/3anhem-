<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use App\Models\Service;
use App\Models\ServiceAvailability;
use App\Models\HotelRoomType;
use Carbon\Carbon;
use Illuminate\Support\Str;

class AvailabilitySeeder extends Seeder
{
    public function run(): void
    {
        $services = Service::all();
        $startDate = Carbon::today();
        $daysCount = 90;

        foreach ($services as $service) {
            $isTour = ($service->type === 'tour');
            $slotsPerDay = $isTour ? 25 : 15;

            // 1. Tạo lịch khả dụng cho 90 ngày tới
            $records = [];
            for ($i = 0; $i < $daysCount; $i++) {
                $dateStr = $startDate->copy()->addDays($i)->toDateString();
                $records[] = [
                    'id'             => (string) Str::uuid(),
                    'service_id'     => $service->id,
                    'available_date' => $dateStr,
                    'total_slots'    => $slotsPerDay,
                    'booked_slots'   => 0,
                    'is_blocked'     => false,
                    'block_reason'   => null,
                ];
            }

            // Xóa cũ và insert theo chunk
            ServiceAvailability::where('service_id', $service->id)->delete();
            foreach (array_chunk($records, 50) as $chunk) {
                ServiceAvailability::insert($chunk);
            }

            // 2. Nếu là Khách sạn / Homestay / Resort, tạo Room Types nếu chưa có
            if (in_array($service->type, ['hotel', 'homestay', 'resort'])) {
                if ($service->roomTypes()->count() === 0) {
                    HotelRoomType::create([
                        'id'              => (string) Str::uuid(),
                        'service_id'      => $service->id,
                        'name'            => 'Phòng Tiêu Chuẩn (Standard Room)',
                        'rank'            => 'standard',
                        'description'     => 'Phòng tiện nghi đầy đủ cho 2 người lớn, giường King, view thoáng mát.',
                        'base_price'      => $service->base_price,
                        'inventory'       => 10,
                        'total_bedrooms'  => 1,
                        'total_bathrooms' => 1,
                        'capacity_adults' => 2,
                        'amenities'       => ['Wifi miễn phí', 'Điều hòa', 'Tủ lạnh', 'Máy sấy tóc'],
                        'images'          => ['https://images.unsplash.com/photo-1618773928121-c32242e63f39?w=800'],
                        'status'          => 'active',
                    ]);

                    HotelRoomType::create([
                        'id'              => (string) Str::uuid(),
                        'service_id'      => $service->id,
                        'name'            => 'Phòng Cao Cấp (Deluxe Ocean / Mountain View)',
                        'rank'            => 'deluxe',
                        'description'     => 'Phòng hạng sang có ban công rộng, view đẹp, bao gồm bữa sáng buffet.',
                        'base_price'      => round($service->base_price * 1.35, -3),
                        'inventory'       => 6,
                        'total_bedrooms'  => 1,
                        'total_bathrooms' => 1,
                        'capacity_adults' => 3,
                        'amenities'       => ['View đẹp', 'Buffet sáng', 'Bồn tắm nằm', 'Wifi tốc độ cao', 'Minibar'],
                        'images'          => ['https://images.unsplash.com/photo-1590490360182-c33d57733427?w=800'],
                        'status'          => 'active',
                    ]);
                }
            }
        }

        $this->command->info('Seeded 90-day service availability and hotel room types for all services.');
    }
}
