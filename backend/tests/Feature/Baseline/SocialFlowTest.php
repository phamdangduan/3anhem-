<?php

namespace Tests\Feature\Baseline;

use App\Models\Follow;
use App\Models\Like;
use App\Models\Post;
use App\Models\Tag;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Feature\Baseline\Concerns\CreatesBaselineFixtures;
use Tests\TestCase;

class SocialFlowTest extends TestCase
{
    use RefreshDatabase, CreatesBaselineFixtures;

    public function test_social_onboarding_post_interactions_and_follow_preserve_mixed_id_types(): void
    {
        $author = $this->createTouristUser();
        $reader = $this->createTouristUser();
        $location = $this->createLocation('Đà Nẵng');
        $category = $this->createCategory('Tour');
        ['provider' => $provider] = $this->createApprovedProvider();
        $service = $this->createActiveTour($provider, $location, $category);

        // 1. Kích hoạt hồ sơ mạng xã hội cho author & reader
        $this->postJson('/api/auth/post/sync-social-profile', [
            'username' => 'author_' . strtolower(Str::random(5)),
            'bio' => 'Yêu du lịch Việt Nam',
            'displayName' => 'Tác Giả Du Lịch',
        ], $this->firebaseHeaders($author->firebase_uid, $author->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->postJson('/api/auth/post/sync-social-profile', [
            'username' => 'reader_' . strtolower(Str::random(5)),
            'bio' => 'Độc giả thích khám phá',
            'displayName' => 'Độc Giả',
        ], $this->firebaseHeaders($reader->firebase_uid, $reader->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertTrue($author->fresh()->social_active);

        // 2. Tạo bài viết gắn tags, media, location (int) & service (uuid)
        $postRes = $this->postJson('/api/social/posts', [
            'content' => 'Chuyến đi Đà Nẵng tuyệt vời!',
            'location_id' => $location->id,
            'service_id' => $service->id,
            'visibility' => 'public',
            'media' => [
                ['url' => 'https://example.com/danang-1.jpg', 'type' => 'image'],
            ],
            'tags' => ['DaNang', 'TravelVietnam'],
        ], $this->firebaseHeaders($author->firebase_uid, $author->email));

        $postRes->assertStatus(201)->assertJsonPath('success', true);
        $postId = $postRes->json('data.id');
        $this->assertTrue(Str::isUuid($postId));

        $tag = Tag::where('name', 'danang')->firstOrFail();
        $this->assertIsInt($tag->id);

        // 3. Reader toggle Like bài viết -> Like dùng integer ID, Post.likes_count = 1 -> toggle lần 2 về 0
        $this->postJson(
            "/api/social/posts/{$postId}/like",
            [],
            $this->firebaseHeaders($reader->firebase_uid, $reader->email)
        )->assertStatus(200)->assertJsonPath('data.liked', true);

        $like = Like::where('post_id', $postId)->where('user_id', $reader->id)->firstOrFail();
        $this->assertIsInt($like->id);
        $this->assertSame(1, Post::find($postId)->likes_count);

        $this->postJson(
            "/api/social/posts/{$postId}/like",
            [],
            $this->firebaseHeaders($reader->firebase_uid, $reader->email)
        )->assertStatus(200)->assertJsonPath('data.liked', false);
        $this->assertSame(0, Post::find($postId)->likes_count);

        // 4. Reader bình luận vào bài viết
        $this->postJson("/api/social/posts/{$postId}/comments", [
            'content' => 'Cảnh đẹp quá bạn ơi!',
            'service_id' => $service->id,
        ], $this->firebaseHeaders($reader->firebase_uid, $reader->email))
            ->assertStatus(201)
            ->assertJsonPath('success', true);

        // 5. Reader Follow author -> Follow dùng integer ID
        $this->postJson(
            "/api/social/users/{$author->id}/follow",
            [],
            $this->firebaseHeaders($reader->firebase_uid, $reader->email)
        )->assertStatus(200)->assertJsonPath('data.following', true);

        $follow = Follow::where('follower_id', $reader->id)->where('following_id', $author->id)->firstOrFail();
        $this->assertIsInt($follow->id);
        $this->assertSame(1, $author->socialProfile->fresh()->followers_count);
        $this->assertSame(1, $reader->socialProfile->fresh()->following_count);

        // 6. News feed trả về bài viết
        $this->getJson('/api/social/posts', $this->firebaseHeaders($reader->firebase_uid, $reader->email))
            ->assertStatus(200)
            ->assertJsonPath('success', true);
    }
}
