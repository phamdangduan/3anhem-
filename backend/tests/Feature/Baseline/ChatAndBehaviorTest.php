<?php

namespace Tests\Feature\Baseline;

use App\Jobs\ProcessGeminiChat;
use App\Models\Conversation;
use App\Models\Service;
use App\Models\User;
use Database\Seeders\GeminiBotSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class ChatAndBehaviorTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_peer_to_peer_chat_and_gemini_bot_job_dispatch(): void
    {
        $this->seed(GeminiBotSeeder::class);

        $botId = '00000000-0000-0000-0000-000000000000';
        $this->assertNotNull(User::find($botId));

        $sender = $this->createTouristUser();
        $recipient = $this->createTouristUser();

        // 1. Gửi tin nhắn 1-1
        $sendRes = $this->postJson('/api/chat/messages', [
            'recipient_id' => $recipient->id,
            'content' => 'Chào bạn, chuyến đi thế nào?',
        ], $this->firebaseHeaders($sender->firebase_uid, $sender->email));

        $sendRes->assertStatus(200)->assertJsonPath('success', true);
        $convId = $sendRes->json('conversation_id');
        $this->assertTrue(Str::isUuid($convId));

        // 2. Recipient kiểm tra unread count -> 1
        $this->getJson('/api/chat/unread-count', $this->firebaseHeaders($recipient->firebase_uid, $recipient->email))
            ->assertStatus(200)
            ->assertJsonPath('data.unread_count', 1);

        // 3. Recipient mở tin nhắn -> đánh dấu đã đọc -> unread count về 0
        $this->getJson(
            "/api/chat/conversations/{$convId}/messages",
            $this->firebaseHeaders($recipient->firebase_uid, $recipient->email)
        )->assertStatus(200)->assertJsonPath('success', true);

        $this->getJson('/api/chat/unread-count', $this->firebaseHeaders($recipient->firebase_uid, $recipient->email))
            ->assertStatus(200)
            ->assertJsonPath('data.unread_count', 0);

        // 4. Gửi tin nhắn cho Gemini Bot (00000000-...) -> dispatch ProcessGeminiChat
        Bus::fake([ProcessGeminiChat::class]);

        $botRes = $this->postJson('/api/chat/messages', [
            'recipient_id' => $botId,
            'content' => 'Gợi ý cho tôi tour Đà Nẵng 2 ngày',
        ], $this->firebaseHeaders($sender->firebase_uid, $sender->email));

        $botRes->assertStatus(200)->assertJsonPath('success', true);
        $botConvId = $botRes->json('conversation_id');
        $this->assertNotNull(Conversation::find($botConvId));

        Bus::assertDispatched(ProcessGeminiChat::class, function (ProcessGeminiChat $job) use ($botConvId, $sender) {
            $ref = new \ReflectionClass($job);
            $convProp = $ref->getProperty('conversationId');
            $userProp = $ref->getProperty('userId');
            $convProp->setAccessible(true);
            $userProp->setAccessible(true);

            return $convProp->getValue($job) === $botConvId
                && $userProp->getValue($job) === $sender->id;
        });
    }

    public function test_behavior_tracking_updates_integer_id_and_generates_recommendations(): void
    {
        $tourist = $this->createTouristUser();
        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Tour');
        ['provider' => $provider] = $this->createApprovedProvider();
        $tour = $this->createActiveTour($provider, $location, $category);

        // view_service (15) + dwell_time=100 (20) = 35 >= 30 -> tự sinh recommendations
        $this->postJson('/api/track-behavior', [
            'user_id' => $tourist->id,
            'action_type' => 'view_service',
            'location_id' => $location->id,
            'service_type' => 'tour',
            'service_id' => $tour->id,
            'dwell_time' => 100,
            'tags' => ['beach', 'danang'],
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        $behavior = DB::table('user_behaviors')->where('user_id', $tourist->id)->first();
        $this->assertNotNull($behavior);
        $this->assertIsInt($behavior->id);
        $this->assertGreaterThanOrEqual(30, $behavior->score);

        // Đọc danh sách gợi ý
        $recRes = $this->getJson('/api/recommendations', $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.location_name', 'Đà Nẵng');

        $this->assertNotEmpty($recRes->json('data.suggested_services'));
    }

    public function test_service_feedback_updates_service_rating_avg(): void
    {
        $tourist = $this->createTouristUser();
        $location = $this->createLocation('Quy Nhơn');
        $category = $this->createCategory('Tour');
        ['provider' => $provider] = $this->createApprovedProvider();
        $tour = $this->createActiveTour($provider, $location, $category);

        $this->postJson("/api/services/{$tour->id}/feedbacks", [
            'rating' => 5,
            'content' => 'Dịch vụ hướng dẫn viên cực kỳ nhiệt tình!',
        ], $this->firebaseHeaders($tourist->firebase_uid, $tourist->email))
            ->assertStatus(201)
            ->assertJsonPath('success', true);

        $this->assertEquals(5.0, (float) Service::find($tour->id)->rating_avg);
    }
}
