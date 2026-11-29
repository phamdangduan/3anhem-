import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Long } from 'mongodb';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 5 Wave 5.3 Social Module Integration Tests (27 Endpoints + Outbox + BSON Long)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase5_wave3_test?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let outboxService: OutboxService;

  let authorId: string;
  let readerId: string;
  let thirdUserId: string;
  let adminId: string;

  let authorToken: string;
  let readerToken: string;
  let thirdToken: string;

  let locationId: number;
  let serviceId: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase5-w3-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';
    process.env.GEMINI_ENABLED = 'false';
    process.env.MAIL_ENABLED = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validateEnv(process.env)))
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidUnknownValues: false,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    connection = moduleFixture.get<Connection>(getConnectionToken());
    redisService = moduleFixture.get(RedisService);
    outboxService = moduleFixture.get(OutboxService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('social_profiles').deleteMany({}),
      connection.collection('tags').deleteMany({}),
      connection.collection('posts').deleteMany({}),
      connection.collection('likes').deleteMany({}),
      connection.collection('comments').deleteMany({}),
      connection.collection('follows').deleteMany({}),
      connection.collection('social_notifications').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);
    await connection.collection('counters').updateMany(
      { _id: { $in: ['tags', 'likes', 'follows'] } as any },
      { $set: { seq: Long.ZERO, kind: 'bigint', updatedAt: new Date() } },
    );

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const now = new Date();

    const makeUser = async (
      role: 'tourist' | 'provider' | 'admin',
      name: string,
      prefix: string,
      avatarUrl: string | null = null,
    ) => {
      const id = uuidv4();
      const uid = `fb-${prefix}-${suffix}`;
      const email = `${prefix}-${suffix}@stb.local`;
      createdUids.push(uid);
      await connection.collection('users').insertOne({
        id,
        firebase_uid: uid,
        email,
        display_name: name,
        avatar_url: avatarUrl,
        role,
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      });
      return { id, token: makeDevJwt(uid, email, name) };
    };

    const a = await makeUser('tourist', 'Tac Gia A', 'author', '/images/users/a.jpg');
    const r = await makeUser('tourist', 'Doc Gia B', 'reader', 'https://cdn.example.com/b.png');
    const t = await makeUser('tourist', 'Thanh Vien C', 'third');
    const adm = await makeUser('admin', 'System Admin', 'sysadm');

    authorId = a.id;
    authorToken = a.token;
    readerId = r.id;
    readerToken = r.token;
    thirdUserId = t.id;
    thirdToken = t.token;
    adminId = adm.id;

    const providerProfileId = uuidv4();
    await connection.collection('provider_profiles').insertOne({
      id: providerProfileId,
      user_id: adminId,
      business_name: 'Social Tour Co',
      status: 'approved',
      created_at: now,
      updated_at: now,
    });
    await connection.collection('categories').insertOne({
      id: 1,
      name: 'Tour',
      slug: 'tour',
      icon: null,
      created_at: now,
      updated_at: now,
    });
    locationId = 1;
    await connection.collection('locations').insertOne({
      id: locationId,
      name: 'Đà Nẵng',
      slug: 'da-nang',
      parent_id: null,
      image_url: '/images/dn.jpg',
      created_at: now,
      updated_at: now,
    });

    serviceId = uuidv4();
    await connection.collection('services').insertOne({
      id: serviceId,
      provider_id: providerProfileId,
      category_id: 1,
      location_id: locationId,
      name: 'Tour Bà Nà Hills',
      slug: `tour-ba-na-${suffix}`,
      type: 'tour',
      status: 'active',
      description: 'Tour trong ngày',
      base_price: 950000,
      price_unit: 'per_person',
      rating_avg: 5,
      total_bookings: 0,
      is_popular: false,
      media: [
        {
          id: uuidv4(),
          url: '/images/services/bana.jpg',
          is_cover: true,
          sort_order: 0,
          type: 'image',
          created_at: now,
        },
      ],
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
  });

  afterAll(async () => {
    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
  });

  it('implements onboarding, SocialProfileHydrator on Auth /user/get/profile, profile status/me, updateProfile & 422 checks', async () => {
    // 1. Pre-onboarding checks
    const preStatus = await request(app.getHttpServer())
      .get('/api/user/get/social-status')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(preStatus.body.data).toMatchObject({
      social_active: false,
      id: authorId,
      username: null,
    });

    const preMyProfile = await request(app.getHttpServer())
      .get('/api/user/get/social-profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(preMyProfile.body).toEqual({
      success: true,
      social_active: false,
      message: 'Người dùng chưa kích hoạt mạng xã hội',
    });

    await request(app.getHttpServer())
      .get('/api/social/profile/me')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    const preAuthProfile = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(preAuthProfile.body.data.social_profile).toBeNull();

    // 2. Onboarding 422 validation errors match Laravel SocialRequest
    const invalid422 = await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ username: 'bad handle', bio: 'x'.repeat(161) })
      .expect(422);
    expect(invalid422.body.errors.username).toContain(
      'Tên người dùng không được chứa khoảng trắng.',
    );
    expect(invalid422.body.errors.bio).toContain('Giới thiệu không được vượt quá 160 ký tự.');

    // 3. Successful onboarding returns HTTP 200 (not 201!) and hydrates GET /api/user/get/profile
    const syncRes1 = await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        username: 'author_vn',
        bio: 'Yêu du lịch Việt Nam',
        displayName: 'Tác Giả Du Lịch',
        avatarUrl: 'https://cdn.example.com/author-new.jpg',
      })
      .expect(200);
    expect(syncRes1.body.data.social_active).toBe(true);
    expect(syncRes1.body.data.social_profile.username).toBe('author_vn');

    const postAuthProfile = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(postAuthProfile.body.data.social_active).toBe(true);
    expect(postAuthProfile.body.data.social_profile).toMatchObject({
      user_id: authorId,
      username: 'author_vn',
      bio: 'Yêu du lịch Việt Nam',
      followers_count: 0,
      following_count: 0,
      posts_count: 0,
    });

    // Duplicate username on reader onboarding -> 422
    const dupRes = await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ username: 'author_vn' })
      .expect(422);
    expect(dupRes.body.errors.username).toContain('Tên người dùng này đã tồn tại.');

    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ username: 'reader_vn', bio: 'Độc giả' })
      .expect(200);

    // 4. PUT /api/user/update-profile conflict 422 -> valid update 200
    await request(app.getHttpServer())
      .put('/api/user/update-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ username: 'author_vn' })
      .expect(422);

    const updRes = await request(app.getHttpServer())
      .put('/api/user/update-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({
        display_name: 'Độc Giả Pro',
        username: 'reader_pro',
        phone: '0911222333',
      })
      .expect(200);
    expect(updRes.body.data.display_name).toBe('Độc Giả Pro');
    expect(updRes.body.data.phone).toBe('0911222333');
    expect(updRes.body.data.social_profile.username).toBe('reader_pro');

    // 5. GET /api/user/get/social-profile & /api/social/profile/me & /api/user/get/social-status
    const myProf = await request(app.getHttpServer())
      .get('/api/social/profile/me')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(myProf.body.data.social_profile.username).toBe('reader_pro');
  });

  it('implements Post CRUD, embedded media/BSON Long tags, BigInt SafeInt, Feed/Search pagination, searchAll quirk, and legacy /api/social/post', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ username: 'author_feed' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ username: 'reader_feed' })
      .expect(200);

    // P5-Q5 quirk: invalid media url returns 500 on POST /api/social/posts
    await request(app.getHttpServer())
      .post('/api/social/posts')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ content: 'Bad URL', media: [{ url: 'not-a-valid-url' }] })
      .expect(500);

    // Author creates public post with media (width/height intentionally NOT persisted per P5-Q5) and tags
    const createRes = await request(app.getHttpServer())
      .post('/api/social/posts')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        content: 'Chuyến đi Đà Nẵng cực chill!',
        location_id: locationId,
        service_id: serviceId,
        visibility: 'public',
        media: [{ url: 'https://cdn.example.com/dn-1.jpg', type: 'image', width: 1920, height: 1080 }],
        tags: ['DaNang', 'TravelVietnam'],
      })
      .expect(201);

    const postId = createRes.body.data.id;
    expect(createRes.body.data.media[0]).toMatchObject({
      url: 'https://cdn.example.com/dn-1.jpg',
      type: 'image',
      order: 0,
    });
    expect(createRes.body.data.media[0].width).toBeUndefined();
    expect(createRes.body.data.tags.map((t: any) => t.name)).toEqual(['danang', 'travelvietnam']);
    expect(createRes.body.data.location.name).toBe('Đà Nẵng');
    expect(createRes.body.data.service.media[0].url).toBe('http://localhost:8001/images/services/bana.jpg');

    // Verify BSON Long stored in tags collection & posts.tag_ids
    const rawTag = await connection.collection('tags').findOne({ name: 'danang' }, { promoteLongs: false } as any);
    expect(rawTag?.id).toBeInstanceOf(Long);
    const rawPost = await connection.collection('posts').findOne({ id: postId }, { promoteLongs: false } as any);
    expect(rawPost?.tag_ids[0]).toBeInstanceOf(Long);

    // Author creates a private post
    const privateRes = await request(app.getHttpServer())
      .post('/api/social/posts')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ content: 'Ghi chú riêng tư', visibility: 'private' })
      .expect(201);
    const privatePostId = privateRes.body.data.id;

    // posts_count incremented to 2
    const authorProfDoc = await connection.collection('social_profiles').findOne({ user_id: authorId });
    expect(authorProfDoc?.posts_count).toBe(2);

    // Public GET /api/general/get/posts/latest excludes private post
    const latestRes = await request(app.getHttpServer())
      .get('/api/general/get/posts/latest?limit=5')
      .expect(200);
    expect(latestRes.body.data.map((p: any) => p.id)).toEqual([postId]);

    // Reader (not following author yet): mode=all discovery returns public post; mode=following returns empty
    const feedFollowingEmpty = await request(app.getHttpServer())
      .get('/api/social/posts?mode=following')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(feedFollowingEmpty.body.data.total).toBe(0);

    const feedAllDiscovery = await request(app.getHttpServer())
      .get('/api/social/posts?mode=all')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(feedAllDiscovery.body.data.total).toBe(1);
    expect(feedAllDiscovery.body.data.data[0].id).toBe(postId);
    expect(feedAllDiscovery.body.data.data[0].is_liked).toBe(0);

    // Search posts by tag (case-insensitive), keyword, location_id
    const byTag = await request(app.getHttpServer())
      .get('/api/social/posts?tag=DANANG&q=&location_id=')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(byTag.body.data.total).toBe(1);

    const byLoc = await request(app.getHttpServer())
      .get(`/api/social/posts?location_id=${locationId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(byLoc.body.data.total).toBe(1);

    const byKeyword = await request(app.getHttpServer())
      .get('/api/social/posts?q=chill')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(byKeyword.body.data.total).toBe(1);

    // Tag suggestions + SafeInt > MAX_SAFE_INTEGER
    const tagSugg = await request(app.getHttpServer())
      .get('/api/social/tags/suggestions?q=dan')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(tagSugg.body.data).toHaveLength(1);
    expect(typeof tagSugg.body.data[0].id).toBe('number');

    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      await connection.collection('counters').updateOne(
        { _id: 'tags' as any },
        { $set: { seq: Long.fromString('9007199254740992') } },
      );
      const hugePostRes = await request(app.getHttpServer())
        .post('/api/social/posts')
        .set('Authorization', `Bearer ${authorToken}`)
        .send({ content: 'BigInt Tag Check', tags: ['HugePrecisionTag'] })
        .expect(201);
      const hugeTag = hugePostRes.body.data.tags[0];
      expect(hugeTag.id).toBe('9007199254740993');
      expect(typeof hugeTag.id).toBe('string');
      await request(app.getHttpServer())
        .delete(`/api/social/posts/${hugePostRes.body.data.id}`)
        .set('Authorization', `Bearer ${authorToken}`)
        .expect(200);
    } finally {
      warnSpy.mockRestore();
    }

    // Post detail & User posts
    const detailRes = await request(app.getHttpServer())
      .get(`/api/social/posts/${postId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(detailRes.body.data.id).toBe(postId);

    const userPostsRes = await request(app.getHttpServer())
      .get(`/api/social/users/${authorId}/posts`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(userPostsRes.body.data.total).toBe(2);

    // P5-Q5 /api/social/search/all: empty q -> 200 empty arrays; non-empty q -> 500
    const searchAllEmpty = await request(app.getHttpServer())
      .get('/api/social/search/all')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(searchAllEmpty.body.data).toEqual({ posts: [], users: [], merged: [] });

    await request(app.getHttpServer())
      .get('/api/social/search/all?q=danang')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(500);

    // Non-owner cannot delete privatePost -> 500; Owner soft-deletes privatePost -> 200
    await request(app.getHttpServer())
      .delete(`/api/social/posts/${privatePostId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(500);

    await request(app.getHttpServer())
      .delete(`/api/social/posts/${privatePostId}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/social/posts/${privatePostId}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(404);

    // Legacy n8n POST /api/social/post via InternalOrFirebaseGuard (audit mode allows without Bearer)
    const legacyRes = await request(app.getHttpServer())
      .post('/api/social/post')
      .set('X-Internal-Token', 'phase5-w3-internal-secret')
      .send({ content: 'Bài tự động từ n8n' })
      .expect(200);
    expect(legacyRes.body.success).toBe(true);
    expect(legacyRes.body.data.user_id).toBe(adminId);
  });

  it('implements Like/Comment/Follow (BSON Long, 3 Soketi Outbox events), User Search/Suggestions, Notifications, and Transaction Rollback', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ username: 'author_soc', bio: 'Author' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ username: 'reader_soc', bio: 'Reader' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/post/sync-social-profile')
      .set('Authorization', `Bearer ${thirdToken}`)
      .send({ username: 'third_soc', bio: 'Third' })
      .expect(200);

    const postRes = await request(app.getHttpServer())
      .post('/api/social/posts')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ content: 'Post để test Like, Comment, Follow' })
      .expect(201);
    const postId = postRes.body.data.id;

    // 1. Toggle Like -> BSON Long id, notification, Outbox PostLiked (CamelCase)
    const likeOn = await request(app.getHttpServer())
      .post(`/api/social/posts/${postId}/like`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(likeOn.body.data).toEqual({ liked: true, likes_count: 1 });

    const likeDoc = await connection
      .collection('likes')
      .findOne({ post_id: postId, user_id: readerId }, { promoteLongs: false } as any);
    expect(likeDoc?.id).toBeInstanceOf(Long);

    // Check is_liked = 1 on post detail
    const postLikedDetail = await request(app.getHttpServer())
      .get(`/api/social/posts/${postId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(postLikedDetail.body.data.is_liked).toBe(1);

    // Toggle Like OFF -> succeeds cleanly without outbox idempotency collision
    const likeOff = await request(app.getHttpServer())
      .post(`/api/social/posts/${postId}/like`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(likeOff.body.data).toEqual({ liked: false, likes_count: 0 });

    // Re-like so notification remains
    await request(app.getHttpServer())
      .post(`/api/social/posts/${postId}/like`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);

    const likeOutbox = await connection
      .collection('outbox_events')
      .find({ aggregate_id: postId, event_name: 'post.liked' })
      .sort({ created_at: 1 })
      .toArray();
    expect(likeOutbox).toHaveLength(3);
    expect(likeOutbox[0].channel).toBe('social-interactions');
    expect(likeOutbox[0].payload).toEqual({
      postId,
      likesCount: 1,
      likedBy: readerId,
      liked: true,
    });
    expect(likeOutbox[1].payload.liked).toBe(false);

    // 2. Comment -> P5-Q5 empty 500 -> valid 201, Outbox CommentCreated, list & replies
    await request(app.getHttpServer())
      .post(`/api/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ content: '   ' })
      .expect(500);

    const commentRes = await request(app.getHttpServer())
      .post(`/api/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ content: 'Tour hay quá!', service_id: serviceId })
      .expect(201);
    const commentId = commentRes.body.data.id;
    expect(commentRes.body.data.author.id).toBe(readerId);
    expect(commentRes.body.data.service.id).toBe(serviceId);

    const commentOutbox = await connection
      .collection('outbox_events')
      .findOne({ aggregate_id: commentId, event_name: 'comment.created' });
    expect(commentOutbox?.channel).toBe(`post.${postId}`);
    expect(commentOutbox?.payload.comment.id).toBe(commentId);

    const commentsList = await request(app.getHttpServer())
      .get(`/api/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(commentsList.body.data).toHaveLength(1);

    const repliesRes = await request(app.getHttpServer())
      .get(`/api/social/users/${readerId}/replies`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(repliesRes.body.data.total).toBe(1);
    expect(repliesRes.body.data.data[0].post.id).toBe(postId);

    // 3. Follow/Unfollow -> self-follow rejected (400), BSON Long id, counters, Outbox UserFollowed
    await request(app.getHttpServer())
      .post(`/api/social/users/${readerId}/follow`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(400);

    const followOn = await request(app.getHttpServer())
      .post(`/api/social/users/${authorId}/follow`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(followOn.body.data).toEqual({
      following: true,
      followers_count: 1,
      following_count: 1,
    });

    const followDoc = await connection
      .collection('follows')
      .findOne({ follower_id: readerId, following_id: authorId }, { promoteLongs: false } as any);
    expect(followDoc?.id).toBeInstanceOf(Long);

    // Verify followers, following, other profile, user search, suggestions
    const followersRes = await request(app.getHttpServer())
      .get(`/api/social/users/${authorId}/followers`)
      .set('Authorization', `Bearer ${thirdToken}`)
      .expect(200);
    expect(followersRes.body.data.total).toBe(1);
    expect(followersRes.body.data.data[0].id).toBe(readerId);

    const followingRes = await request(app.getHttpServer())
      .get(`/api/social/users/${readerId}/following`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(followingRes.body.data.total).toBe(1);
    expect(followingRes.body.data.data[0].is_following).toBe(true);

    const otherProf = await request(app.getHttpServer())
      .get(`/api/social/users/${authorId}/profile`)
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(otherProf.body.data.is_following).toBe(true);
    expect(otherProf.body.data.social_profile.followers_count).toBe(1);

    const userSearchEmpty = await request(app.getHttpServer())
      .get('/api/social/users/search')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(userSearchEmpty.body.data).toEqual({ data: [] });

    const userSearch = await request(app.getHttpServer())
      .get('/api/social/users/search?q=author_soc')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    expect(userSearch.body.data.data).toHaveLength(1);
    expect(userSearch.body.data.data[0].is_following).toBe(true);

    const suggestions = await request(app.getHttpServer())
      .get('/api/social/suggestions/users')
      .set('Authorization', `Bearer ${readerToken}`)
      .expect(200);
    // Reader already follows Author, and self is excluded -> only Third remains
    expect(suggestions.body.data.map((u: any) => u.id)).toEqual([thirdUserId]);

    const followOutbox = await connection
      .collection('outbox_events')
      .findOne({ event_name: 'user.followed' });
    expect(followOutbox?.channel).toBe('social-updates');
    expect(followOutbox?.payload).toEqual({
      followerId: readerId,
      followingId: authorId,
      status: true,
      followerCount: 1,
      followingCount: 1,
    });

    // 4. Notifications list, type filters ('reply' -> 'comment'), mark read, read-all
    const notifAll = await request(app.getHttpServer())
      .get('/api/social/notifications?type=all')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    // like (2 times since re-liked) + comment (1) + follow (1) = 4 notifications
    expect(notifAll.body.data.total).toBe(4);

    const notifReply = await request(app.getHttpServer())
      .get('/api/social/notifications?type=reply')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(notifReply.body.data.total).toBe(1);
    expect(notifReply.body.data.data[0].type).toBe('comment');

    const firstNotifId = notifReply.body.data.data[0].id;
    await request(app.getHttpServer())
      .post(`/api/social/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${readerToken}`) // Not owner -> 404
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/social/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    const readDoc = await connection.collection('social_notifications').findOne({ id: firstNotifId });
    expect(readDoc?.is_read).toBe(true);

    await request(app.getHttpServer())
      .post('/api/social/notifications/read-all')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(
      await connection.collection('social_notifications').countDocuments({ user_id: authorId, is_read: false }),
    ).toBe(0);

    // 5. Transaction Rollback Atomicity on Outbox failure + verify no `activities` collection
    const likesBeforeRb = await connection.collection('likes').countDocuments({ post_id: postId });
    const commentsBeforeRb = await connection.collection('comments').countDocuments({ post_id: postId });
    const followsBeforeRb = await connection.collection('follows').countDocuments({ follower_id: thirdUserId });
    const outboxBeforeRb = await connection.collection('outbox_events').countDocuments({});

    const enqueueSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValue(new Error('Simulated outbox failure inside Social tx'));
    try {
      await request(app.getHttpServer())
        .post(`/api/social/posts/${postId}/like`)
        .set('Authorization', `Bearer ${thirdToken}`)
        .expect(500);

      await request(app.getHttpServer())
        .post(`/api/social/posts/${postId}/comments`)
        .set('Authorization', `Bearer ${thirdToken}`)
        .send({ content: 'Must roll back cleanly' })
        .expect(500);

      await request(app.getHttpServer())
        .post(`/api/social/users/${authorId}/follow`)
        .set('Authorization', `Bearer ${thirdToken}`)
        .expect(500);
    } finally {
      enqueueSpy.mockRestore();
    }

    expect(await connection.collection('likes').countDocuments({ post_id: postId })).toBe(likesBeforeRb);
    expect(await connection.collection('comments').countDocuments({ post_id: postId })).toBe(commentsBeforeRb);
    expect(await connection.collection('follows').countDocuments({ follower_id: thirdUserId })).toBe(followsBeforeRb);
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(outboxBeforeRb);

    // Verify Decision L.1: zero `activities` collection created in MongoDB
    const cols = await connection.db!.listCollections({ name: 'activities' }).toArray();
    expect(cols).toHaveLength(0);
  });
});
