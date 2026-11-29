import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 1 CatalogModule & SystemConfigModule Integration', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase1_test_catalog_config?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let adminToken: string;
  let touristToken: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase1-test-internal';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('system_holidays').deleteMany({}),
      connection.collection('system_settings').deleteMany({}),
    ]);
    await connection.collection('services').drop().catch(() => undefined);

    const adminUid = `fb-admin-${Date.now()}`;
    const touristUid = `fb-tourist-${Date.now()}`;
    await connection.collection('users').insertMany([
      {
        id: uuidv4(),
        firebase_uid: adminUid,
        email: 'admin@stb.local',
        display_name: 'Admin Tester',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: uuidv4(),
        firebase_uid: touristUid,
        email: 'tourist@stb.local',
        display_name: 'Tourist Tester',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    adminToken = makeDevJwt(adminUid, 'admin@stb.local', 'Admin Tester');
    touristToken = makeDevJwt(touristUid, 'tourist@stb.local', 'Tourist Tester');
  });

  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
  });

  it('Categories CRUD uses Int32 Counter, FE empty slug/description compatibility, ReDoS-safe search, and service-delete guard', async () => {
    // Non-admin blocked cleanly
    await request(app.getHttpServer())
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ name: 'Forbidden Cat' })
      .expect(403);

    // FE CategoryModal sends empty slug & description strings
    const c1 = await request(app.getHttpServer())
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Tour trọn gói', slug: '', icon: 'Compass', description: '' })
      .expect(201);

    expect(c1.body.success).toBe(true);
    expect(typeof c1.body.data.id).toBe('number');
    expect(c1.body.data.slug).toBe('tour-tron-goi');

    // Duplicate name generates suffixed unique slug & sequential Int32 ID
    const c2 = await request(app.getHttpServer())
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Tour trọn gói' })
      .expect(201);
    expect(c2.body.data.id).toBe(c1.body.data.id + 1);
    expect(c2.body.data.slug).toBe('tour-tron-goi-1');

    // Verify BSON Int32 storage directly in MongoDB
    const rawIntDoc = await connection.collection('categories').findOne({
      id: { $eq: c1.body.data.id, $type: 'int' },
    });
    expect(rawIntDoc).not.toBeNull();

    // Public list, ReDoS-safe search, ?all=1, detail by slug
    const searchRes = await request(app.getHttpServer())
      .get('/api/general/get/categories')
      .query({ search: 'trọn (gói).*', page: '1', per_page: '8' })
      .expect(200);
    expect(searchRes.body.data).toHaveLength(0);

    const allRes = await request(app.getHttpServer())
      .get('/api/general/get/categories?all=1')
      .expect(200);
    expect(allRes.body.meta).toBeUndefined();
    expect(allRes.body.data).toHaveLength(2);

    const detail = await request(app.getHttpServer())
      .get('/api/general/get/categories/tour-tron-goi')
      .expect(200);
    expect(detail.body.data.id).toBe(c1.body.data.id);

    // Update category
    const updated = await request(app.getHttpServer())
      .put(`/api/admin/categories/${c2.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Khách sạn & Resort', icon: 'Hotel' })
      .expect(200);
    expect(updated.body.data.slug).toBe('khach-san-resort');

    // Guard delete when a linked service exists
    await connection.collection('services').insertOne({
      id: uuidv4(),
      category_id: c1.body.data.id,
      name: 'Sample Linked Service',
    });
    await request(app.getHttpServer())
      .delete(`/api/admin/categories/${c1.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // Delete unlinked category succeeds
    await request(app.getHttpServer())
      .delete(`/api/admin/categories/${c2.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('Locations CRUD preserves parent_id="" FE payload, Int32 keys, alias routes, cycle guard, and delete guard', async () => {
    const rootRes = await request(app.getHttpServer())
      .post('/api/admin/locations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Đà Nẵng',
        parent_id: '',
        is_popular: true,
        country_code: 'VN',
        description: '',
        image_url: '/images/da-nang.jpg',
      })
      .expect(201);

    expect(rootRes.body.data.parent_id).toBeNull();
    expect(rootRes.body.data.is_popular).toBe(true);

    const rawLoc = await connection.collection('locations').findOne({
      id: { $eq: rootRes.body.data.id, $type: 'int' },
    });
    expect(rawLoc).not.toBeNull();

    // Nonexistent parent rejected with 400
    await request(app.getHttpServer())
      .post('/api/admin/locations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Invalid Child', parent_id: 999999 })
      .expect(400);

    // Child location with valid parent_id
    const childRes = await request(app.getHttpServer())
      .post('/api/admin/locations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Sơn Trà', parent_id: rootRes.body.data.id })
      .expect(201);
    expect(childRes.body.data.parent.name).toBe('Đà Nẵng');

    // Prevent self-parent cycle
    await request(app.getHttpServer())
      .put(`/api/admin/locations/${rootRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Đà Nẵng', parent_id: rootRes.body.data.id })
      .expect(400);

    // Public alias routes & root_only filter
    const rootsOnly = await request(app.getHttpServer())
      .get('/api/general/get/locations?root_only=true&is_popular=1')
      .expect(200);
    expect(rootsOnly.body.data).toHaveLength(1);

    const detail = await request(app.getHttpServer())
      .get(`/api/locations/${rootRes.body.data.id}`)
      .expect(200);
    expect(detail.body.data.children).toHaveLength(1);
    expect(detail.body.data.children[0].name).toBe('Sơn Trà');

    // TrendingDestinations limit query parity
    const limited = await request(app.getHttpServer())
      .get('/api/locations?limit=1')
      .expect(200);
    expect(limited.body.data).toHaveLength(1);
    expect(limited.body.meta.per_page).toBe(1);

    // Guard delete location when linked to services collection
    await connection.collection('services').insertOne({
      id: uuidv4(),
      location_id: rootRes.body.data.id,
      name: 'Service in Da Nang',
    });
    await request(app.getHttpServer())
      .delete(`/api/admin/locations/${rootRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // Once unlinked from services, deleting parent sets child.parent_id to null (PG ON DELETE SET NULL parity)
    await connection.collection('services').deleteMany({});
    await request(app.getHttpServer())
      .delete(`/api/admin/locations/${rootRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const childAfterParentDelete = await request(app.getHttpServer())
      .get(`/api/locations/${childRes.body.data.id}`)
      .expect(200);
    expect(childAfterParentDelete.body.data.parent_id).toBeNull();
    expect(childAfterParentDelete.body.data.parent).toBeNull();
  });

  it('SystemConfig Holidays (CRUD + strict YYYY-MM-DD) & Settings transactional batch work identically to FE contract', async () => {
    // Create holiday
    const h1 = await request(app.getHttpServer())
      .post('/api/admin/holidays')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: '2027-01-01',
        name: 'Tết Dương Lịch 2027',
        type: 'national_holiday',
        is_block_booking: false,
      })
      .expect(201);
    expect(h1.body.data.date).toBe('2027-01-01');
    expect(h1.body.data.type_label).toBe('Ngày lễ quốc gia');

    // Reject duplicate date & invalid calendar date
    await request(app.getHttpServer())
      .post('/api/admin/holidays')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: '2027-01-01',
        name: 'Duplicate',
        type: 'other',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/admin/holidays')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: '2027-02-30',
        name: 'Impossible Date',
        type: 'other',
      })
      .expect(400);

    // Public endpoint accessible without token and matches YYYY-MM-DD exact string
    const pub = await request(app.getHttpServer())
      .get('/api/holidays?start_date=2027-01-01&end_date=2027-01-31')
      .expect(200);
    expect(pub.body.data).toHaveLength(1);
    expect(pub.body.data[0].date).toBe('2027-01-01');

    // Update & Delete holiday
    const updatedHoliday = await request(app.getHttpServer())
      .put(`/api/admin/holidays/${h1.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_block_booking: true })
      .expect(200);
    expect(updatedHoliday.body.data.is_block_booking).toBe(true);

    await request(app.getHttpServer())
      .delete(`/api/admin/holidays/${h1.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Admin Settings batch matching FE SettingManagement.jsx map format
    await request(app.getHttpServer())
      .post('/api/admin/settings/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        settings: {
          commission_rate: '5',
          affiliate_rate: '2',
          ai_moderation_threshold: 0.85,
        },
      })
      .expect(200);

    const settingsList = await request(app.getHttpServer())
      .get('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(settingsList.body.data).toHaveLength(3);
    const commission = settingsList.body.data.find((s: any) => s.key === 'commission_rate');
    expect(commission.value).toBe('5');
  });
});
