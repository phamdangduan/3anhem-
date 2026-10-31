<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use App\Models\User;

class SampleDataSeeder extends Seeder
{
    public function run(): void
    {
        // 1. Locations
        $locations = [
            ['id' => 1, 'name' => 'Đà Nẵng', 'slug' => 'da-nang', 'image_url' => 'https://images.unsplash.com/photo-1583417319070-4a69db38a482?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 2, 'name' => 'Hội An', 'slug' => 'hoi-an', 'image_url' => 'https://images.unsplash.com/photo-1559592415-25d8d9b1a4f4?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 3, 'name' => 'Huế', 'slug' => 'hue', 'image_url' => 'https://images.unsplash.com/photo-1584973644853-9d7b1444e79f?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 4, 'name' => 'Quy Nhơn', 'slug' => 'quy-nhon', 'image_url' => 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 5, 'name' => 'Đà Lạt', 'slug' => 'da-lat', 'image_url' => 'https://images.unsplash.com/photo-1528164344005-aa0d52c2d5c4?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 6, 'name' => 'Nha Trang', 'slug' => 'nha-trang', 'image_url' => 'https://images.unsplash.com/photo-1528578577235-b963df67f883?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 7, 'name' => 'Phú Quốc', 'slug' => 'phu-quoc', 'image_url' => 'https://images.unsplash.com/photo-1578958783530-45e28c4e96d2?w=800', 'is_popular' => true, 'country_code' => 'VN'],
            ['id' => 8, 'name' => 'Vũng Tàu', 'slug' => 'vung-tau', 'image_url' => 'https://images.unsplash.com/photo-1559592415-25d8d9b1a4f4?w=800', 'is_popular' => false, 'country_code' => 'VN'],
        ];

        foreach ($locations as $loc) {
            DB::table('locations')->updateOrInsert(['slug' => $loc['slug']], $loc);
        }
        $this->command->info('✅ Locations seeded.');

        // 2. Categories
        $categories = [
            ['id' => 1, 'name' => 'Tour trọn gói', 'slug' => 'tour-tron-goi', 'icon' => 'Compass', 'description' => 'Các tour khám phá danh lam thắng cảnh'],
            ['id' => 2, 'name' => 'Khách sạn & Resort', 'slug' => 'khach-san-resort', 'icon' => 'Hotel', 'description' => 'Khách sạn sang trọng, resort view biển'],
            ['id' => 3, 'name' => 'Homestay & Căn hộ', 'slug' => 'homestay-can-ho', 'icon' => 'Home', 'description' => 'Không gian ấm cúng, gần gũi bản địa'],
            ['id' => 4, 'name' => 'Hoạt động & Trải nghiệm', 'slug' => 'hoat-dong-trai-nghiem', 'icon' => 'Sparkles', 'description' => 'Vé vui chơi, tour ẩm thực, thể thao biển'],
        ];

        foreach ($categories as $cat) {
            DB::table('categories')->updateOrInsert(['slug' => $cat['slug']], $cat);
        }
        $this->command->info('✅ Categories seeded.');

        // 3. Provider Profile
        $providerUser = User::where('email', 'tranhoangviet.provider@gmail.com')->first();
        if (!$providerUser) {
            $providerUser = User::create([
                'email' => 'tranhoangviet.provider@gmail.com',
                'display_name' => 'Hoàng Việt Provider',
                'role' => 'provider',
                'status' => 'active',
            ]);
        }

        $providerProfileId = DB::table('provider_profiles')->where('user_id', $providerUser->id)->value('id');
        if (!$providerProfileId) {
            $providerProfileId = (string) Str::uuid();
            DB::table('provider_profiles')->insert([
                'id' => $providerProfileId,
                'user_id' => $providerUser->id,
                'business_name' => 'Hoàng Việt Travel & Hospitality',
                'business_type' => 'Công ty lữ hành & khách sạn',
                'address' => '120 Bạch Đằng, Hải Châu, Đà Nẵng',
                'status' => 'approved',
                'phone' => '0905123456',
                'description' => 'Đơn vị cung cấp tour du lịch và dịch vụ lưu trú chuyên nghiệp hàng đầu miền Trung.',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
        $this->command->info('✅ Provider Profile seeded.');

        // 4. Services
        $services = [
            [
                'id' => '01a19145-1111-7000-0000-000000000001',
                'provider_id' => $providerProfileId,
                'category_id' => 1,
                'location_id' => 1,
                'name' => 'Tour Đà Nẵng 3N2Đ - Khám phá Bà Nà & Hội An',
                'slug' => 'tour-da-nang-3n2d-kham-pha-ba-na-hoi-an',
                'type' => 'tour',
                'status' => 'active',
                'base_price' => 2850000,
                'price_unit' => 'per_person',
                'address' => 'Bà Nà Hills, Hòa Vang, Đà Nẵng',
                'rating_avg' => 4.8,
                'total_bookings' => 342,
                'description' => 'Tour trọn gói bao gồm vé cáp treo Bà Nà, khách sạn 4 sao, xe đưa đón và hướng dẫn viên chuyên nghiệp.',
                'amenities' => json_encode(['Xe đưa đón', 'Vé cáp treo', 'Ăn buffet', 'Bảo hiểm du lịch']),
                'includes' => json_encode(['Vé máy bay khứ hồi', 'Khách sạn 4 sao', 'Vé tham quan']),
                'excludes' => json_encode(['Chi phí cá nhân', 'Đồ uống gọi thêm']),
                'tags' => '{"Bà Nà", "Hội An", "Cầu Vàng", "Tour hot"}',
                'image' => 'https://images.unsplash.com/photo-1583417319070-4a69db38a482?w=1200',
                'detail_type' => 'tour',
                'duration_days' => 3,
                'duration_nights' => 2,
                'max_guests' => 15,
            ],
            [
                'id' => '01a19145-2222-7000-0000-000000000002',
                'provider_id' => $providerProfileId,
                'category_id' => 2,
                'location_id' => 1,
                'name' => 'Khách sạn Mường Thanh Luxury Đà Nẵng',
                'slug' => 'khach-san-muong-thanh-luxury-da-nang',
                'type' => 'hotel',
                'status' => 'active',
                'base_price' => 850000,
                'price_unit' => 'per_night',
                'address' => '270 Võ Nguyên Giáp, Mỹ An, Ngũ Hành Sơn, Đà Nẵng',
                'rating_avg' => 4.6,
                'total_bookings' => 567,
                'description' => 'Khách sạn 5 sao tọa lạc ngay bãi biển Mỹ Khê, hệ thống phòng hiện đại với ban công view biển tuyệt đẹp.',
                'amenities' => json_encode(['Bể bơi vô cực', 'View biển', 'Buffet sáng', 'Wifi tốc độ cao', 'Phòng Gym']),
                'includes' => json_encode(['Bữa sáng', 'Nước suối miễn phí', 'Sử dụng hồ bơi']),
                'excludes' => json_encode(['Dịch vụ giặt ủi', 'Minibar']),
                'tags' => '{"View biển", "5 sao", "Mỹ Khê", "Bể bơi vô cực"}',
                'image' => 'https://images.unsplash.com/photo-1590490360182-c33d57733427?w=1200',
                'detail_type' => 'hotel',
                'star_rating' => 5,
                'checkin_time' => '14:00',
                'checkout_time' => '12:00',
            ],
            [
                'id' => '01a19145-3333-7000-0000-000000000003',
                'provider_id' => $providerProfileId,
                'category_id' => 1,
                'location_id' => 2,
                'name' => 'Tour Hội An - Làng rau Trà Quế & Cơm gà',
                'slug' => 'tour-hoi-an-lang-rau-tra-que-com-ga',
                'type' => 'tour',
                'status' => 'active',
                'base_price' => 450000,
                'price_unit' => 'per_person',
                'address' => 'Làng rau Trà Quế, Cẩm Hà, Hội An',
                'rating_avg' => 4.5,
                'total_bookings' => 198,
                'description' => 'Khám phá làng rau hữu cơ Trà Quế - một trong những làng rau nổi tiếng nhất Việt Nam, kết hợp thưởng thức cơm gà truyền thống.',
                'amenities' => json_encode(['Trải nghiệm làm nông dân', 'Bữa trưa đặc sản', 'Xe đạp']),
                'includes' => json_encode(['Vé tham quan', 'Bữa ăn', 'Nước uống']),
                'excludes' => json_encode(['Tiền tip']),
                'tags' => '{"Trà Quế", "Phố cổ", "Ẩm thực", "1 ngày"}',
                'image' => 'https://images.unsplash.com/photo-1559592415-25d8d9b1a4f4?w=1200',
                'detail_type' => 'tour',
                'duration_days' => 1,
                'duration_nights' => 0,
                'max_guests' => 20,
            ],
            [
                'id' => '01a19145-4444-7000-0000-000000000004',
                'provider_id' => $providerProfileId,
                'category_id' => 2,
                'location_id' => 1,
                'name' => 'Resort Furama Đà Nẵng - Deluxe Ocean View',
                'slug' => 'resort-furama-da-nang-deluxe-ocean-view',
                'type' => 'hotel',
                'status' => 'active',
                'base_price' => 2100000,
                'price_unit' => 'per_night',
                'address' => '105 Võ Nguyên Giáp, Khuê Mỹ, Ngũ Hành Sơn, Đà Nẵng',
                'rating_avg' => 4.9,
                'total_bookings' => 892,
                'description' => 'Resort 5 sao danh tiếng với bãi biển riêng biệt, hệ thống hồ bơi phong phú và dịch vụ chuẩn quốc tế.',
                'amenities' => json_encode(['Bãi biển riêng', '4 Hồ bơi', 'Spa cao cấp', 'Buffet sáng quốc tế']),
                'includes' => json_encode(['Ăn sáng 2 khách', 'Đón tiễn sân bay', 'Cocktail chào mừng']),
                'excludes' => json_encode(['Dịch vụ Spa']),
                'tags' => '{"Resort", "Sang trọng", "Biển riêng", "Furama"}',
                'image' => 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=1200',
                'detail_type' => 'hotel',
                'star_rating' => 5,
                'checkin_time' => '14:00',
                'checkout_time' => '12:00',
            ],
            [
                'id' => '01a19145-5555-7000-0000-000000000005',
                'provider_id' => $providerProfileId,
                'category_id' => 1,
                'location_id' => 3,
                'name' => 'Tour Huế - Đại Nội & Lăng Minh Mạng',
                'slug' => 'tour-hue-dai-noi-lang-minh-mang',
                'type' => 'tour',
                'status' => 'active',
                'base_price' => 1200000,
                'price_unit' => 'per_person',
                'address' => 'Đại Nội Huế, Phú Hậu, Thành phố Huế',
                'rating_avg' => 4.7,
                'total_bookings' => 423,
                'description' => 'Hành trình khám phá cố đô Huế ngàn năm văn hiến, lăng tẩm triều Nguyễn và ẩm thực cung đình đặc sắc.',
                'amenities' => json_encode(['Xe du lịch đời mới', 'Thuyết minh viên', 'Ăn trưa cơm cung đình']),
                'includes' => json_encode(['Vé tham quan Đại Nội', 'Vé lăng Minh Mạng', 'Bữa ăn']),
                'excludes' => json_encode(['Mua sắm quà lưu niệm']),
                'tags' => '{"Cố đô", "Đại Nội", "Minh Mạng", "Văn hóa"}',
                'image' => 'https://images.unsplash.com/photo-1584973644853-9d7b1444e79f?w=1200',
                'detail_type' => 'tour',
                'duration_days' => 2,
                'duration_nights' => 1,
                'max_guests' => 12,
            ],
            [
                'id' => '01a19145-6666-7000-0000-000000000006',
                'provider_id' => $providerProfileId,
                'category_id' => 3,
                'location_id' => 2,
                'name' => 'Homestay Hội An - Mái Ngói 1958',
                'slug' => 'homestay-hoi-an-mai-ngoi-1958',
                'type' => 'homestay',
                'status' => 'active',
                'base_price' => 650000,
                'price_unit' => 'per_night',
                'address' => '54 Nguyễn Thị Minh Khai, Phường Minh An, Hội An',
                'rating_avg' => 4.4,
                'total_bookings' => 178,
                'description' => 'Homestay mang phong cách vintage cổ kính, nằm cách phố cổ Hội An chỉ 5 phút đi bộ.',
                'amenities' => json_encode(['Gần phố cổ', 'Sân vườn xanh mát', 'Bếp chung', 'Xe đạp miễn phí']),
                'includes' => json_encode(['Phòng riêng', 'Trà & cà phê miễn phí', 'Xe đạp']),
                'excludes' => json_encode(['Bữa sáng']),
                'tags' => '{"Homestay", "Vintage", "Gần phố cổ", "Xe đạp free"}',
                'image' => 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=1200',
                'detail_type' => 'homestay',
                'checkin_time' => '14:00',
                'checkout_time' => '12:00',
            ],
            [
                'id' => '01a19145-7777-7000-0000-000000000007',
                'provider_id' => $providerProfileId,
                'category_id' => 1,
                'location_id' => 4,
                'name' => 'Tour Quy Nhơn - Eo Gió & Kỳ Co 1N',
                'slug' => 'tour-quy-nhon-eo-gio-ky-co-1n',
                'type' => 'tour',
                'status' => 'active',
                'base_price' => 550000,
                'price_unit' => 'per_person',
                'address' => 'Xã Nhơn Lý, Thành phố Quy Nhơn, Bình Định',
                'rating_avg' => 4.6,
                'total_bookings' => 234,
                'description' => 'Khám phá vẻ đẹp hoang sơ kỳ vĩ của Eo Gió và bãi biển Kỳ Co trong xanh như ngọc bích.',
                'amenities' => json_encode(['Cano cao tốc', 'Lặn ngắm san hô', 'Bữa trưa hải sản 8 món']),
                'includes' => json_encode(['Vé tham quan', 'Cano khứ hồi', 'Áo phao & kính lặn', 'Hải sản']),
                'excludes' => json_encode(['Tắm tráng nước ngọt']),
                'tags' => '{"Kỳ Co", "Eo Gió", "San hô", "Cano"}',
                'image' => 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1200',
                'detail_type' => 'tour',
                'duration_days' => 1,
                'duration_nights' => 0,
                'max_guests' => 18,
            ],
            [
                'id' => '01a19145-8888-7000-0000-000000000008',
                'provider_id' => $providerProfileId,
                'category_id' => 2,
                'location_id' => 5,
                'name' => 'Khách sạn Citadines Đà Lạt - View Hồ Xuân Hương',
                'slug' => 'khach-san-citadines-da-lat-view-ho-xuan-huong',
                'type' => 'hotel',
                'status' => 'active',
                'base_price' => 580000,
                'price_unit' => 'per_night',
                'address' => '02 Trần Quốc Toản, Phường 1, Đà Lạt',
                'rating_avg' => 4.3,
                'total_bookings' => 312,
                'description' => 'Khách sạn phong cách châu Âu tọa lạc ngay trung tâm Đà Lạt, cách chợ đêm 3 phút, view trọn hồ Xuân Hương.',
                'amenities' => json_encode(['View hồ Xuân Hương', 'Gần chợ đêm', 'Café tầng thượng', 'Hệ thống sưởi']),
                'includes' => json_encode(['Phòng nghỉ ấm cúng', 'Trà atiso chào mừng']),
                'excludes' => json_encode(['Bữa sáng']),
                'tags' => '{"Đà Lạt", "View hồ", "Gần chợ đêm", "Lãng mạn"}',
                'image' => 'https://images.unsplash.com/photo-1528164344005-aa0d52c2d5c4?w=1200',
                'detail_type' => 'hotel',
                'star_rating' => 4,
                'checkin_time' => '14:00',
                'checkout_time' => '12:00',
            ],
        ];

        foreach ($services as $svc) {
            $serviceData = [
                'id' => $svc['id'],
                'provider_id' => $svc['provider_id'],
                'category_id' => $svc['category_id'],
                'location_id' => $svc['location_id'],
                'name' => $svc['name'],
                'slug' => $svc['slug'],
                'type' => $svc['type'],
                'status' => $svc['status'],
                'base_price' => $svc['base_price'],
                'price_unit' => $svc['price_unit'],
                'address' => $svc['address'],
                'rating_avg' => $svc['rating_avg'],
                'total_bookings' => $svc['total_bookings'],
                'description' => $svc['description'],
                'amenities' => $svc['amenities'],
                'includes' => $svc['includes'],
                'excludes' => $svc['excludes'],
                'tags' => DB::raw("'" . $svc['tags'] . "'::text[]"),
                'created_at' => now(),
                'updated_at' => now(),
            ];

            DB::table('services')->updateOrInsert(['id' => $svc['id']], $serviceData);

            // Cover Image
            DB::table('service_media')->updateOrInsert(
                ['service_id' => $svc['id'], 'is_cover' => true],
                [
                    'id' => (string) Str::uuid(),
                    'service_id' => $svc['id'],
                    'url' => $svc['image'],
                    'is_cover' => true,
                    'sort_order' => 1,
                    'type' => 'image',
                    'created_at' => now(),
                ]
            );

            // Details
            if ($svc['detail_type'] === 'tour') {
                DB::table('tour_details')->updateOrInsert(
                    ['service_id' => $svc['id']],
                    [
                        'duration_days' => $svc['duration_days'],
                        'duration_nights' => $svc['duration_nights'],
                        'max_guests' => $svc['max_guests'],
                    ]
                );
            } elseif ($svc['detail_type'] === 'hotel') {
                DB::table('hotel_details')->updateOrInsert(
                    ['service_id' => $svc['id']],
                    [
                        'star_rating' => $svc['star_rating'],
                        'checkin_time' => $svc['checkin_time'],
                        'checkout_time' => $svc['checkout_time'],
                    ]
                );
            } elseif ($svc['detail_type'] === 'homestay') {
                DB::table('homestay_details')->updateOrInsert(
                    ['service_id' => $svc['id']],
                    [
                        'checkin_time' => $svc['checkin_time'],
                        'checkout_time' => $svc['checkout_time'],
                    ]
                );
            }
        }
        $this->command->info('✅ 8 Services & Details seeded.');

        // 5. Coupons
        $coupons = [
            [
                'id' => (string) Str::uuid(),
                'code' => 'HELLOVN',
                'type' => 'percent',
                'discount_value' => 10,
                'min_order_amount' => 500000,
                'usage_limit' => 100,
                'used_count' => 15,
                'is_public' => true,
                'valid_from' => now()->subDays(5),
                'valid_until' => now()->addDays(60),
                'created_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'code' => 'STB2026',
                'type' => 'percent',
                'discount_value' => 15,
                'min_order_amount' => 1000000,
                'usage_limit' => 50,
                'used_count' => 8,
                'is_public' => true,
                'valid_from' => now()->subDays(1),
                'valid_until' => now()->addDays(90),
                'created_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'code' => 'SUMMER50',
                'type' => 'fixed',
                'discount_value' => 50000,
                'min_order_amount' => 300000,
                'usage_limit' => 200,
                'used_count' => 34,
                'is_public' => true,
                'valid_from' => now()->subDays(2),
                'valid_until' => now()->addDays(30),
                'created_at' => now(),
            ],
        ];

        foreach ($coupons as $cp) {
            DB::table('coupons')->updateOrInsert(['code' => $cp['code']], $cp);
        }
        $this->command->info('✅ Coupons seeded.');

        // 6. Community Posts
        $touristUser = User::where('email', 'tranhoangviet@gmail.com')->first();
        if ($touristUser) {
            $postId1 = '01a19146-aaaa-7000-0000-000000000001';
            $postId2 = '01a19146-bbbb-7000-0000-000000000002';

            $posts = [
                [
                    'id' => $postId1,
                    'user_id' => $touristUser->id,
                    'location_id' => 1,
                    'content' => 'Hoàng hôn trên cầu Vàng Đà Nẵng chiều nay thật tuyệt vời các bạn ơi! Thời tiết mát mẻ, chụp hình góc nào cũng ưng ý ✨🇻🇳',
                    'visibility' => 'public',
                    'likes_count' => 45,
                    'comments_count' => 12,
                    'created_at' => now()->subHours(5),
                    'updated_at' => now()->subHours(5),
                ],
                [
                    'id' => $postId2,
                    'user_id' => $touristUser->id,
                    'location_id' => 2,
                    'content' => 'Dạo phố cổ Hội An về đêm thả đèn hoa đăng trên sông Hoài. Bình yên đến lạ thường! Ai đi Hội An nhớ thử cao lầu và chè mè đen nhé!',
                    'visibility' => 'public',
                    'likes_count' => 88,
                    'comments_count' => 24,
                    'created_at' => now()->subDays(1),
                    'updated_at' => now()->subDays(1),
                ],
            ];

            foreach ($posts as $post) {
                DB::table('posts')->updateOrInsert(['id' => $post['id']], $post);
            }

            DB::table('post_media')->updateOrInsert(
                ['post_id' => $postId1],
                [
                    'id' => (string) Str::uuid(),
                    'post_id' => $postId1,
                    'url' => 'https://images.unsplash.com/photo-1583417319070-4a69db38a482?w=800',
                    'type' => 'image',
                    'order' => 0,
                    'created_at' => now(),
                ]
            );

            DB::table('post_media')->updateOrInsert(
                ['post_id' => $postId2],
                [
                    'id' => (string) Str::uuid(),
                    'post_id' => $postId2,
                    'url' => 'https://images.unsplash.com/photo-1559592415-25d8d9b1a4f4?w=800',
                    'type' => 'image',
                    'order' => 0,
                    'created_at' => now(),
                ]
            );

            $this->command->info('✅ Community Posts & Media seeded.');
        }
    }
}
