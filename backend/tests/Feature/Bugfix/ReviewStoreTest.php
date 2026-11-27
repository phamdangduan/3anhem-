<?php

namespace Tests\Feature\Bugfix;

use App\Models\Booking;
use App\Models\Review;
use App\Models\Service;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class ReviewStoreTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_storing_multiple_reviews_updates_rating_avg_and_handles_postgres_text_array_images(): void
    {
        $location = $this->createLocation('Đà Lạt');
        $category = $this->createCategory('Tour');
        ['provider' => $provider] = $this->createApprovedProvider();
        $tour = $this->createActiveTour($provider, $location, $category);

        $t1 = $this->createTouristUser();
        $t2 = $this->createTouristUser();
        $t3 = $this->createTouristUser();
        $t4 = $this->createTouristUser();
        $legacyUser = $this->createTouristUser();
        $stranger = $this->createTouristUser();

        $createPaidBooking = function ($user) use ($tour, $provider) {
            return Booking::create([
                'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-261127',
                'user_id' => $user->id,
                'service_id' => $tour->id,
                'provider_id' => $provider->id,
                'check_in_date' => now()->addDays(1)->toDateString(),
                'num_adults' => 1,
                'num_children' => 0,
                'unit_price' => 500_000,
                'subtotal' => 500_000,
                'discount_amount' => 0,
                'total_amount' => 500_000,
                'payment_method' => 'wallet',
                'payment_status' => 'paid',
                'status' => 'completed',
                'contact_name' => $user->display_name,
                'contact_phone' => '0900000111',
            ]);
        };

        // Tạo 1 review cũ sẵn có trong DB dùng text[] của PostgreSQL để kiểm chứng không bị ghi đè/hỏng khi đọc lại
        $legacyId = (string) Str::uuid();
        DB::table('reviews')->insert([
            'id' => $legacyId,
            'booking_id' => null,
            'service_id' => $tour->id,
            'user_id' => $legacyUser->id,
            'rating' => 5,
            'content' => 'Đánh giá cũ trước bản sửa lỗi.',
            'images' => '{"https://legacy.example.com/old.jpg"}',
            'is_verified' => false,
            'created_at' => now()->subDays(5),
            'updated_at' => now()->subDays(5),
        ]);

        $b1 = $createPaidBooking($t1);
        $b2 = $createPaidBooking($t2);
        $b3 = $createPaidBooking($t3);
        $b4 = $createPaidBooking($t4);

        // Người lạ không phải chủ booking bị chặn 403
        $this->postJson('/api/reviews', [
            'booking_id' => $b1->id,
            'rating' => 1,
            'content' => 'Đánh giá giả mạo không phải người đặt.',
        ], $this->firebaseHeaders($stranger->firebase_uid, $stranger->email))
            ->assertStatus(403);

        // Review 1: không truyền images -> lưu PG text[] '{}', đọc lại [], rating_avg = (5 legacy + 5) / 2 = 5.00
        $res1 = $this->postJson('/api/reviews', [
            'booking_id' => $b1->id,
            'rating' => 5,
            'content' => 'Trải nghiệm tuyệt vời, hướng dẫn viên chu đáo!',
        ], $this->firebaseHeaders($t1->firebase_uid, $t1->email));
        $this->assertSame(201, $res1->status(), $res1->getContent());

        $raw1 = DB::table('reviews')->where('id', $res1->json('data.id'))->value('images');
        $this->assertSame('{}', $raw1);
        $this->assertSame([], Review::findOrFail($res1->json('data.id'))->images);
        $this->assertEquals(5.00, (float) Service::findOrFail($tour->id)->rating_avg);

        // Review 2: truyền explicit images: [] -> lưu '{}', đọc lại [], avg = (5+5+4)/3 = 4.67
        $res2 = $this->postJson('/api/reviews', [
            'booking_id' => $b2->id,
            'rating' => 4,
            'content' => 'Lịch trình hợp lý, phong cảnh rất đẹp.',
            'images' => [],
        ], $this->firebaseHeaders($t2->firebase_uid, $t2->email));
        $this->assertSame(201, $res2->status(), $res2->getContent());

        $raw2 = DB::table('reviews')->where('id', $res2->json('data.id'))->value('images');
        $this->assertSame('{}', $raw2);
        $this->assertSame([], Review::findOrFail($res2->json('data.id'))->images);
        $this->assertEquals(4.67, (float) Service::findOrFail($tour->id)->rating_avg);

        // Review 3: truyền 1 URL -> PG text[] bắt đầu bằng '{' (không phải JSON '['), avg = (5+5+4+3)/4 = 4.25
        $singleUrl = 'https://cdn.example.com/review-single.jpg';
        $res3 = $this->postJson('/api/reviews', [
            'booking_id' => $b3->id,
            'rating' => 3,
            'content' => 'Dịch vụ ổn, đồ ăn tạm được.',
            'images' => [$singleUrl],
        ], $this->firebaseHeaders($t3->firebase_uid, $t3->email));
        $this->assertSame(201, $res3->status(), $res3->getContent());

        $raw3 = DB::table('reviews')->where('id', $res3->json('data.id'))->value('images');
        $this->assertStringStartsWith('{', $raw3);
        $this->assertStringNotContainsString('[', $raw3);
        $this->assertSame([$singleUrl], Review::findOrFail($res3->json('data.id'))->images);
        $this->assertEquals(4.25, (float) Service::findOrFail($tour->id)->rating_avg);

        // Review 4: truyền nhiều URL (kể cả URL chứa dấu phẩy query param), avg = (5+5+4+3+4)/5 = 4.20
        $multiUrls = [
            'https://cdn.example.com/multi-1.jpg',
            'https://cdn.example.com/multi-2.png?w=400,h=300',
        ];
        $res4 = $this->postJson('/api/reviews', [
            'booking_id' => $b4->id,
            'rating' => 4,
            'content' => 'Nhiều cảnh đẹp đáng trải nghiệm cùng gia đình.',
            'images' => $multiUrls,
        ], $this->firebaseHeaders($t4->firebase_uid, $t4->email));
        $this->assertSame(201, $res4->status(), $res4->getContent());

        $raw4 = DB::table('reviews')->where('id', $res4->json('data.id'))->value('images');
        $this->assertStringStartsWith('{', $raw4);
        $this->assertSame($multiUrls, Review::findOrFail($res4->json('data.id'))->images);
        $this->assertEquals(4.20, (float) Service::findOrFail($tour->id)->rating_avg);

        // Đảm bảo dữ liệu review cũ vẫn nguyên vẹn và đọc lại đúng mảng URL
        $this->assertSame(
            ['https://legacy.example.com/old.jpg'],
            Review::findOrFail($legacyId)->images
        );

        // API detail trả về danh sách review với images là mảng PHP chuẩn
        $detail = $this->getJson('/api/general/get/services/detail/' . $tour->slug)
            ->assertStatus(200);
        $reviewsFromApi = collect($detail->json('data.reviews'));
        $this->assertCount(5, $reviewsFromApi);
        $this->assertSame($multiUrls, $reviewsFromApi->firstWhere('id', $res4->json('data.id'))['images']);
    }
}
