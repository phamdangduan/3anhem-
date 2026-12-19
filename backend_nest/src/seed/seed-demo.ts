import { Int32, Long, MongoClient } from 'mongodb';
import { v4 as uuidv4 } from 'uuid';

const MONGODB_URI =
  process.env.MONGODB_URI ||
  'mongodb://127.0.0.1:27017/social_travel_booking_nest?directConnection=true';

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function connectWithRetry(uri: string, maxAttempts = 20): Promise<MongoClient> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
      await client.connect();
      await client.db().admin().command({ ping: 1 });
      return client;
    } catch (err) {
      lastError = err;
      console.log(`⏳ Waiting for MongoDB (${attempt}/${maxAttempts})...`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function seedDemoData(): Promise<void> {
  if (process.env.AUTO_SEED === 'false') {
    console.log('ℹ️  AUTO_SEED=false, skipping demo seed.');
    return;
  }

  console.log('🌱 Connecting to MongoDB to seed demo data...');
  const client = await connectWithRetry(MONGODB_URI);

  try {
    const db = client.db();
    const now = new Date();

    // 0. Dọn các bản ghi demo cũ dùng định dạng -7000-0000- (không đạt chuẩn RFC 4122 @IsUUID)
    const legacyDemoIdRegex = /^01a1914[0-9a-f]-[0-9a-f]{4}-7000-0000-[0-9a-f]{12}$/i;
    await db.collection('hotel_room_types').deleteMany({ service_id: { $regex: legacyDemoIdRegex } });
    await db.collection('service_availabilities').deleteMany({ service_id: { $regex: legacyDemoIdRegex } });
    await db.collection('bookings').deleteMany({
      $or: [
        { id: { $regex: legacyDemoIdRegex } },
        { service_id: { $regex: legacyDemoIdRegex } },
      ],
    });
    await db.collection('services').deleteMany({ id: { $regex: legacyDemoIdRegex } });
    await db.collection('provider_profiles').deleteMany({ id: { $regex: legacyDemoIdRegex } });
    await db.collection('posts').deleteMany({ id: { $regex: legacyDemoIdRegex } });
    await db.collection('coupons').deleteMany({ id: { $regex: legacyDemoIdRegex } });

    // 1. Seed Users (preserve firebase_uid & id if already synced via Firebase)
    const usersCol = db.collection('users');
    const seedUsers = [
      {
        id: '00000000-0000-0000-0000-000000000000',
        firebase_uid: 'gemini-bot-system',
        email: 'gemini-bot@socialtravel.com',
        display_name: 'Trợ lý ảo Gemini',
        avatar_url: null,
        role: 'admin',
        status: 'active',
        social_active: false,
        phone: null,
      },
      {
        id: '01a19140-0000-4000-8000-000000000001',
        firebase_uid: 'NR3BCTYaTTbgY0Gy6qU4RJ9GzR43',
        email: 'admin@gmail.com',
        display_name: 'Admin',
        avatar_url: null,
        role: 'admin',
        status: 'active',
        social_active: true,
        phone: '0900000001',
      },
      {
        id: '01a19140-0000-4000-8000-000000000002',
        firebase_uid: 'L8NcheiFgRZgHAOTAQ8RsarlNff2',
        email: 'tranhoangviet.provider@gmail.com',
        display_name: 'Hoàng Việt Provider',
        avatar_url: null,
        role: 'provider',
        status: 'active',
        social_active: true,
        phone: '0905123456',
      },
      {
        id: '01a19140-0000-4000-8000-000000000003',
        firebase_uid: 'UOUTvDC6MRZEY4we9fVOh1if49B2',
        email: 'tranhoangviet@gmail.com',
        display_name: 'Hoàng Việt Tourist',
        avatar_url: null,
        role: 'tourist',
        status: 'active',
        social_active: true,
        phone: '0901234567',
      },
    ];

    for (const u of seedUsers) {
      await usersCol.updateOne(
        { email: u.email },
        {
          $setOnInsert: {
            ...u,
            last_promo_sent_at: null,
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );

      if (u.firebase_uid && u.firebase_uid !== 'gemini-bot-system') {
        await usersCol.updateOne(
          { email: u.email, firebase_uid: null },
          { $set: { firebase_uid: u.firebase_uid, updated_at: now } },
        );
      }
    }

    const adminUser = await usersCol.findOne({ email: 'admin@gmail.com' });
    const providerUser = await usersCol.findOne({ email: 'tranhoangviet.provider@gmail.com' });
    const touristUser = await usersCol.findOne({ email: 'tranhoangviet@gmail.com' });

    if (!adminUser || !providerUser || !touristUser) {
      throw new Error('Failed to load seeded core users.');
    }

    // Ensure social_active is enabled for Provider & Tourist
    await usersCol.updateMany(
      { email: { $in: ['tranhoangviet.provider@gmail.com', 'tranhoangviet@gmail.com'] } },
      { $set: { social_active: true } },
    );
    console.log('✅ Core users & Gemini Bot ready.');

    // 2. Provider Profile & Social Profiles
    const providerProfilesCol = db.collection('provider_profiles');
    await providerProfilesCol.updateOne(
      { user_id: providerUser.id },
      {
        $setOnInsert: {
          id: '01a19141-0000-4000-8000-000000000001',
          user_id: providerUser.id,
          business_name: 'Hoàng Việt Travel & Hospitality',
          business_type: 'Công ty lữ hành & khách sạn',
          phone: '0905123456',
          address: '120 Bạch Đằng, Hải Châu, Đà Nẵng',
          description:
            'Đơn vị cung cấp tour du lịch, khách sạn và homestay uy tín hàng đầu Việt Nam.',
          status: 'approved',
          rejection_reason: null,
          approved_by: adminUser.id,
          approved_at: now,
          created_at: now,
          updated_at: now,
        },
      },
      { upsert: true },
    );

    const providerProfile = await providerProfilesCol.findOne({ user_id: providerUser.id });
    if (!providerProfile) {
      throw new Error('Failed to load seeded provider profile.');
    }
    const providerProfileId = String(providerProfile.id);

    const socialProfilesCol = db.collection('social_profiles');
    const socialSeeds = [
      {
        id: '01a19142-0000-4000-8000-000000000001',
        user_id: providerUser.id,
        username: 'hoangviet_travel',
        bio: 'Chuyên tour & khách sạn khắp 3 miền Việt Nam 🇻🇳',
        cover_photo_url: '/images/real/da-nang-1-v4.jpg',
        is_verified: true,
        followers_count: 128,
        following_count: 15,
        posts_count: 1,
      },
      {
        id: '01a19142-0000-4000-8000-000000000002',
        user_id: touristUser.id,
        username: 'hoangviet_explorer',
        bio: 'Đam mê xê dịch, review chân thực & săn deal du lịch ✨',
        cover_photo_url: '/images/real/hoi-an-3-v4.jpg',
        is_verified: true,
        followers_count: 64,
        following_count: 22,
        posts_count: 2,
      },
    ];
    for (const sp of socialSeeds) {
      await socialProfilesCol.updateOne(
        { user_id: sp.user_id },
        {
          $setOnInsert: {
            ...sp,
            website_url: null,
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ Provider & Social profiles ready.');

    // 3. 20 Vietnam Locations using real local image assets
    const locationsCol = db.collection('locations');
    const locations = [
      { id: 1, name: 'Đà Nẵng', slug: 'da-nang', image_url: '/images/real/da-nang-1-v4.jpg', is_popular: true, description: 'Thành phố đáng sống với bãi biển Mỹ Khê, Cầu Rồng và Bà Nà Hills.' },
      { id: 2, name: 'Hội An', slug: 'hoi-an', image_url: '/images/real/hoi-an-3-v4.jpg', is_popular: true, description: 'Phố cổ lung linh đèn lồng bên dòng sông Hoài thơ mộng.' },
      { id: 3, name: 'Huế', slug: 'hue', image_url: '/images/real/hue-2-v4.jpg', is_popular: true, description: 'Cố đô trầm mặc với Đại Nội, lăng tẩm và ẩm thực cung đình.' },
      { id: 4, name: 'Quy Nhơn', slug: 'quy-nhon', image_url: '/images/real/quy-nhon-1-v4.jpg', is_popular: true, description: 'Thiên đường biển đảo hoang sơ với Kỳ Co và Eo Gió.' },
      { id: 5, name: 'Đà Lạt', slug: 'da-lat', image_url: '/images/real/da-lat-1-v4.jpg', is_popular: true, description: 'Thành phố ngàn hoa với khí hậu se lạnh quanh năm.' },
      { id: 6, name: 'Nha Trang', slug: 'nha-trang', image_url: '/images/real/nha-trang-2-v4.jpg', is_popular: true, description: 'Vịnh biển xanh ngọc với hệ thống đảo và resort cao cấp.' },
      { id: 7, name: 'Phú Quốc', slug: 'phu-quoc', image_url: '/images/real/phu-quoc-2-v4.jpg', is_popular: true, description: 'Đảo ngọc phương Nam với hoàng hôn rực rỡ và bãi biển tuyệt đẹp.' },
      { id: 8, name: 'Vũng Tàu', slug: 'vung-tau', image_url: '/images/real/vung-tau-2-v4.jpg', is_popular: true, description: 'Điểm đến nghỉ dưỡng biển gần TP.HCM với hải sản tươi ngon.' },
      { id: 9, name: 'Hạ Long', slug: 'ha-long', image_url: '/images/real/ha-long-1-v4.jpg', is_popular: true, description: 'Kỳ quan thiên nhiên thế giới với hàng nghìn đảo đá vôi hùng vĩ.' },
      { id: 10, name: 'Sa Pa', slug: 'sa-pa', image_url: '/images/real/sa-pa-1-v4.jpg', is_popular: true, description: 'Thị trấn trong sương, ruộng bậc thang và đỉnh Fansipan.' },
      { id: 11, name: 'Hà Nội', slug: 'ha-noi', image_url: '/images/real/ha-noi-4-v4.jpg', is_popular: true, description: 'Thủ đô nghìn năm văn hiến với 36 phố phường và hồ Hoàn Kiếm.' },
      { id: 12, name: 'TP. Hồ Chí Minh', slug: 'tp-ho-chi-minh', image_url: '/images/real/tp-ho-chi-minh-3-v4.jpg', is_popular: true, description: 'Đô thị năng động bậc nhất với ẩm thực đường phố phong phú.' },
      { id: 13, name: 'Ninh Bình', slug: 'ninh-binh', image_url: '/images/real/ninh-binh-1-v4.jpg', is_popular: true, description: 'Tràng An, Tam Cốc và Hang Múa — Hạ Long trên cạn.' },
      { id: 14, name: 'Hà Giang', slug: 'ha-giang', image_url: '/images/real/ha-giang-4-v4.jpg', is_popular: true, description: 'Cao nguyên đá Đồng Văn và đèo Mã Pí Lèng hùng vĩ.' },
      { id: 15, name: 'Cần Thơ', slug: 'can-tho', image_url: '/images/real/can-tho-2-v4.jpg', is_popular: false, description: 'Thủ phủ miền Tây với chợ nổi Cái Răng và miệt vườn trù phú.' },
      { id: 16, name: 'Côn Đảo', slug: 'con-dao', image_url: '/images/real/con-dao-2-v4.jpg', is_popular: false, description: 'Quần đảo xanh nguyên sơ, biển trong vắt và di tích lịch sử.' },
      { id: 17, name: 'Cát Bà - Hải Phòng', slug: 'cat-ba-hai-phong', image_url: '/images/real/cat-ba-hai-phong-4-v4.jpg', is_popular: false, description: 'Vịnh Lan Hạ yên bình và vườn quốc gia Cát Bà.' },
      { id: 18, name: 'Phong Nha - Quảng Bình', slug: 'phong-nha-quang-binh', image_url: '/images/real/phong-nha-quang-binh-1-v4.jpg', is_popular: false, description: 'Vương quốc hang động kỳ vĩ bậc nhất thế giới.' },
      { id: 19, name: 'Mộc Châu', slug: 'moc-chau', image_url: '/images/real/moc-chau-2-v4.jpg', is_popular: false, description: 'Đồi chè xanh mướt và mùa hoa mận trắng Tây Bắc.' },
      { id: 20, name: 'Phan Thiết - Mũi Né', slug: 'phan-thiet-mui-ne', image_url: '/images/real/phan-thiet-mui-ne-1-v4.jpg', is_popular: false, description: 'Đồi cát bay, nắng gió quanh năm và resort sát biển.' },
    ];

    for (const loc of locations) {
      await locationsCol.updateOne(
        { slug: loc.slug },
        {
          $setOnInsert: {
            ...loc,
            parent_id: null,
            country_code: 'VN',
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ 20 Locations seeded.');

    // 4. Categories
    const categoriesCol = db.collection('categories');
    const categories = [
      { id: 1, name: 'Tour trọn gói', slug: 'tour-tron-goi', icon: 'Compass', icon_url: null, description: 'Các tour khám phá danh lam thắng cảnh khắp Việt Nam' },
      { id: 2, name: 'Khách sạn & Resort', slug: 'khach-san-resort', icon: 'Hotel', icon_url: null, description: 'Khách sạn sang trọng, resort nghỉ dưỡng view biển & núi' },
      { id: 3, name: 'Homestay & Căn hộ', slug: 'homestay-can-ho', icon: 'Home', icon_url: null, description: 'Không gian ấm cúng, gần gũi bản địa và check-in cực chill' },
      { id: 4, name: 'Hoạt động & Trải nghiệm', slug: 'hoat-dong-trai-nghiem', icon: 'Sparkles', icon_url: null, description: 'Vé vui chơi, trải nghiệm địa phương & dịch vụ test nhanh' },
    ];

    for (const cat of categories) {
      await categoriesCol.updateOne(
        { slug: cat.slug },
        {
          $setOnInsert: {
            ...cat,
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ 4 Categories seeded.');

    // 5. Sync Counters (Int32 for locations/categories, BSON Long for bigint keys)
    const countersCol = db.collection('counters');
    const int32Counters: Array<{ key: string; seq: number }> = [
      { key: 'locations', seq: locations.length },
      { key: 'categories', seq: categories.length },
    ];
    for (const c of int32Counters) {
      await countersCol.updateOne(
        { _id: c.key as any },
        {
          $max: { seq: new Int32(c.seq) },
          $setOnInsert: { kind: 'int32' },
          $set: { updatedAt: now },
        },
        { upsert: true },
      );
    }
    const bigintKeys = ['tags', 'likes', 'follows', 'user_behaviors', 'service_upsells'];
    for (const key of bigintKeys) {
      await countersCol.updateOne(
        { _id: key as any },
        {
          $setOnInsert: {
            seq: Long.ZERO,
            kind: 'bigint',
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ MongoDB Counters synced.');

    // 6. Services (8 rich demo services + 2 low-cost SePay test services)
    const servicesCol = db.collection('services');
    const services = [
      {
        id: '01a19145-9999-4000-8000-000000000009',
        category_id: 4,
        location_id: 1,
        name: '[Test SePay] Vé Trải Nghiệm Cầu Rồng Đà Nẵng (2.000đ)',
        slug: 'test-sepay-ve-trai-nghiem-cau-rong-da-nang',
        type: 'tour',
        status: 'active',
        base_price: 2000,
        price_unit: 'per_person',
        address: 'Cầu Rồng, Sơn Trà, Đà Nẵng',
        rating_avg: 5.0,
        total_bookings: 18,
        is_popular: true,
        description:
          'Dịch vụ mẫu giá 2.000đ chuyên dùng để test nhanh luồng thanh toán SePay VietQR 100% và Webhook tự động.',
        amenities: ['Xác nhận QR tự động', 'Test Webhook SePay', 'Hỗ trợ 24/7'],
        includes: ['Vé trải nghiệm mẫu', 'Mã QR xác nhận ngay'],
        excludes: ['Không phát sinh phụ phí'],
        tags: ['Test SePay', 'Đà Nẵng', '2000đ', 'QR tự động'],
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 50 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0009-4000-8000-000000000001', url: '/images/real/da-nang-2-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0009-4000-8000-000000000002', url: '/images/real/da-nang-3-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0009-4000-8000-000000000003', url: '/images/real/da-nang-1-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0009-4000-8000-000000000004', url: '/images/real/da-nang-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [
          { id: '01a19148-0009-4000-8000-000000000001', day_number: 1, title: 'Check-in Cầu Rồng & Sông Hàn', description: 'Trải nghiệm dạo bộ cầu Rồng và xem phun lửa cuối tuần.', activities: ['19:00 Tập trung bờ Đông', '20:30 Ngắm Cầu Rồng'], created_at: now },
        ],
      },
      {
        id: '01a19145-aaaa-4000-8000-000000000010',
        category_id: 3,
        location_id: 2,
        name: '[Test Cọc 30%] Homestay Mini Phố Cổ Hội An (10.000đ)',
        slug: 'test-coc-30-homestay-mini-pho-co-hoi-an',
        type: 'homestay',
        status: 'active',
        base_price: 10000,
        price_unit: 'per_night',
        address: '18 Trần Phú, Minh An, Hội An',
        rating_avg: 4.9,
        total_bookings: 14,
        is_popular: true,
        description:
          'Homestay mẫu giá 10.000đ/đêm để test trọn luồng Đặt cọc 30% (3.000đ) + Thanh toán 70% còn lại (7.000đ) và Check-in giải ngân 95%/5%.',
        amenities: ['Test cọc 30% (3.000đ)', 'Test 70% còn lại (7.000đ)', 'Wifi miễn phí'],
        includes: ['Phòng tiêu chuẩn 10.000đ', 'Check-in nhanh'],
        excludes: ['Không phát sinh phụ phí'],
        tags: ['Test SePay', 'Cọc 30%', 'Hội An', '10000đ'],
        tour_detail: null,
        hotel_detail: null,
        homestay_detail: { checkin_time: '14:00', checkout_time: '12:00' },
        vehicle_detail: null,
        media: [
          { id: '01a19149-0010-4000-8000-000000000001', url: '/images/real/hoi-an-1-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0010-4000-8000-000000000002', url: '/images/real/hoi-an-2-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0010-4000-8000-000000000003', url: '/images/real/hoi-an-3-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0010-4000-8000-000000000004', url: '/images/real/hoi-an-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-1111-4000-8000-000000000001',
        category_id: 1,
        location_id: 1,
        name: 'Tour Đà Nẵng 3N2Đ - Khám phá Bà Nà & Hội An',
        slug: 'tour-da-nang-3n2d-kham-pha-ba-na-hoi-an',
        type: 'tour',
        status: 'active',
        base_price: 2850000,
        price_unit: 'per_person',
        address: 'Bà Nà Hills, Hòa Vang, Đà Nẵng',
        rating_avg: 4.8,
        total_bookings: 342,
        is_popular: true,
        description:
          'Tour trọn gói bao gồm vé cáp treo Bà Nà, khách sạn 4 sao, xe đưa đón và hướng dẫn viên chuyên nghiệp.',
        amenities: ['Xe đưa đón', 'Vé cáp treo', 'Ăn buffet', 'Bảo hiểm du lịch'],
        includes: ['Khách sạn 4 sao', 'Vé tham quan', 'Hướng dẫn viên'],
        excludes: ['Chi phí cá nhân', 'Đồ uống gọi thêm'],
        tags: ['Bà Nà', 'Hội An', 'Cầu Vàng', 'Tour hot'],
        tour_detail: { duration_days: 3, duration_nights: 2, max_guests: 15 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0001-4000-8000-000000000001', url: '/images/real/da-nang-1-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0001-4000-8000-000000000002', url: '/images/real/da-nang-4-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0001-4000-8000-000000000003', url: '/images/real/da-nang-2-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0001-4000-8000-000000000004', url: '/images/real/hoi-an-3-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [
          { id: '01a19148-0001-4000-8000-000000000001', day_number: 1, title: 'Đón sân bay - Ngũ Hành Sơn - Phố cổ Hội An', description: 'Khám phá non nước Ngũ Hành Sơn và thả đèn hoa đăng Hội An.', activities: ['14:00 Check-in khách sạn', '17:30 Dạo phố cổ Hội An'], created_at: now },
          { id: '01a19148-0001-4000-8000-000000000002', day_number: 2, title: 'Bà Nà Hills - Cầu Vàng - Làng Pháp', description: 'Trải nghiệm cáp treo đạt kỷ lục thế giới và ăn trưa buffet.', activities: ['08:00 Lên cáp treo Bà Nà', '12:00 Buffet trưa', '15:00 Fantasy Park'], created_at: now },
        ],
      },
      {
        id: '01a19145-2222-4000-8000-000000000002',
        category_id: 2,
        location_id: 1,
        name: 'Khách sạn Mường Thanh Luxury Đà Nẵng',
        slug: 'khach-san-muong-thanh-luxury-da-nang',
        type: 'hotel',
        status: 'active',
        base_price: 850000,
        price_unit: 'per_night',
        address: '270 Võ Nguyên Giáp, Mỹ An, Ngũ Hành Sơn, Đà Nẵng',
        rating_avg: 4.6,
        total_bookings: 567,
        is_popular: true,
        description:
          'Khách sạn 5 sao tọa lạc ngay bãi biển Mỹ Khê, hệ thống phòng hiện đại với ban công view biển tuyệt đẹp.',
        amenities: ['Bể bơi vô cực', 'View biển', 'Buffet sáng', 'Wifi tốc độ cao', 'Phòng Gym'],
        includes: ['Bữa sáng', 'Nước suối miễn phí', 'Sử dụng hồ bơi'],
        excludes: ['Dịch vụ giặt ủi', 'Minibar'],
        tags: ['View biển', '5 sao', 'Mỹ Khê', 'Bể bơi vô cực'],
        tour_detail: null,
        hotel_detail: { star_rating: 5, checkin_time: '14:00', checkout_time: '12:00' },
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0002-4000-8000-000000000001', url: '/images/real/da-nang-3-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0002-4000-8000-000000000002', url: '/images/real/da-nang-1-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0002-4000-8000-000000000003', url: '/images/real/da-nang-2-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0002-4000-8000-000000000004', url: '/images/real/da-nang-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-3333-4000-8000-000000000003',
        category_id: 1,
        location_id: 2,
        name: 'Tour Hội An - Làng rau Trà Quế & Cơm gà',
        slug: 'tour-hoi-an-lang-rau-tra-que-com-ga',
        type: 'tour',
        status: 'active',
        base_price: 450000,
        price_unit: 'per_person',
        address: 'Làng rau Trà Quế, Cẩm Hà, Hội An',
        rating_avg: 4.5,
        total_bookings: 198,
        is_popular: false,
        description:
          'Khám phá làng rau hữu cơ Trà Quế, đạp xe qua đồng lúa và thưởng thức cơm gà Hội An trứ danh.',
        amenities: ['Trải nghiệm làm nông dân', 'Bữa trưa đặc sản', 'Xe đạp'],
        includes: ['Vé tham quan', 'Bữa ăn', 'Nước uống'],
        excludes: ['Tiền tip'],
        tags: ['Trà Quế', 'Phố cổ', 'Ẩm thực', '1 ngày'],
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 20 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0003-4000-8000-000000000001', url: '/images/real/hoi-an-3-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0003-4000-8000-000000000002', url: '/images/real/hoi-an-1-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0003-4000-8000-000000000003', url: '/images/real/hoi-an-2-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0003-4000-8000-000000000004', url: '/images/real/hoi-an-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-4444-4000-8000-000000000004',
        category_id: 2,
        location_id: 7,
        name: 'Resort Sunset Phú Quốc - Deluxe Ocean View',
        slug: 'resort-sunset-phu-quoc-deluxe-ocean-view',
        type: 'hotel',
        status: 'active',
        base_price: 2100000,
        price_unit: 'per_night',
        address: 'Bãi Trường, Dương Tơ, Phú Quốc',
        rating_avg: 4.9,
        total_bookings: 482,
        is_popular: true,
        description:
          'Resort 5 sao với bãi biển riêng biệt, hồ bơi vô cực ngắm hoàng hôn Phú Quốc và dịch vụ chuẩn quốc tế.',
        amenities: ['Bãi biển riêng', '4 Hồ bơi', 'Spa cao cấp', 'Buffet sáng quốc tế'],
        includes: ['Ăn sáng 2 khách', 'Đón tiễn sân bay', 'Cocktail chào mừng'],
        excludes: ['Dịch vụ Spa'],
        tags: ['Resort', 'Phú Quốc', 'Biển riêng', 'Hoàng hôn'],
        tour_detail: null,
        hotel_detail: { star_rating: 5, checkin_time: '14:00', checkout_time: '12:00' },
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0004-4000-8000-000000000001', url: '/images/real/phu-quoc-2-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0004-4000-8000-000000000002', url: '/images/real/phu-quoc-1-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0004-4000-8000-000000000003', url: '/images/real/phu-quoc-3-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0004-4000-8000-000000000004', url: '/images/real/phu-quoc-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-5555-4000-8000-000000000005',
        category_id: 1,
        location_id: 3,
        name: 'Tour Huế - Đại Nội & Lăng Minh Mạng',
        slug: 'tour-hue-dai-noi-lang-minh-mang',
        type: 'tour',
        status: 'active',
        base_price: 1200000,
        price_unit: 'per_person',
        address: 'Đại Nội Huế, Thành phố Huế',
        rating_avg: 4.7,
        total_bookings: 423,
        is_popular: false,
        description:
          'Hành trình khám phá cố đô Huế ngàn năm văn hiến, lăng tẩm triều Nguyễn và ẩm thực cung đình đặc sắc.',
        amenities: ['Xe du lịch đời mới', 'Thuyết minh viên', 'Ăn trưa cơm cung đình'],
        includes: ['Vé tham quan Đại Nội', 'Vé lăng Minh Mạng', 'Bữa ăn'],
        excludes: ['Mua sắm quà lưu niệm'],
        tags: ['Cố đô', 'Đại Nội', 'Minh Mạng', 'Văn hóa'],
        tour_detail: { duration_days: 2, duration_nights: 1, max_guests: 12 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0005-4000-8000-000000000001', url: '/images/real/hue-2-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0005-4000-8000-000000000002', url: '/images/real/hue-1-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0005-4000-8000-000000000003', url: '/images/real/hue-3-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0005-4000-8000-000000000004', url: '/images/real/hue-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-6666-4000-8000-000000000006',
        category_id: 3,
        location_id: 5,
        name: 'Homestay Thông Reo Đà Lạt - View Đồi Thông',
        slug: 'homestay-thong-reo-da-lat-view-doi-thong',
        type: 'homestay',
        status: 'active',
        base_price: 650000,
        price_unit: 'per_night',
        address: 'Phường 3, Đà Lạt, Lâm Đồng',
        rating_avg: 4.7,
        total_bookings: 215,
        is_popular: true,
        description:
          'Homestay gỗ ấm cúng nằm giữa đồi thông Đà Lạt, có sân BBQ buổi tối và góc săn mây cực chill.',
        amenities: ['View đồi thông', 'Sân BBQ', 'Bếp chung', 'Cà phê miễn phí'],
        includes: ['Phòng riêng', 'Trà & cà phê sáng'],
        excludes: ['Set nướng BBQ'],
        tags: ['Homestay', 'Đà Lạt', 'Đồi thông', 'Săn mây'],
        tour_detail: null,
        hotel_detail: null,
        homestay_detail: { checkin_time: '14:00', checkout_time: '12:00' },
        vehicle_detail: null,
        media: [
          { id: '01a19149-0006-4000-8000-000000000001', url: '/images/real/da-lat-1-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0006-4000-8000-000000000002', url: '/images/real/da-lat-2-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0006-4000-8000-000000000003', url: '/images/real/da-lat-3-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0006-4000-8000-000000000004', url: '/images/real/da-lat-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-7777-4000-8000-000000000007',
        category_id: 1,
        location_id: 4,
        name: 'Tour Quy Nhơn - Eo Gió & Kỳ Co 1N',
        slug: 'tour-quy-nhon-eo-gio-ky-co-1n',
        type: 'tour',
        status: 'active',
        base_price: 550000,
        price_unit: 'per_person',
        address: 'Nhơn Lý, Quy Nhơn, Bình Định',
        rating_avg: 4.6,
        total_bookings: 234,
        is_popular: false,
        description:
          'Khám phá vẻ đẹp hoang sơ kỳ vĩ của Eo Gió và bãi biển Kỳ Co trong xanh như ngọc bích.',
        amenities: ['Cano cao tốc', 'Lặn ngắm san hô', 'Bữa trưa hải sản 8 món'],
        includes: ['Vé tham quan', 'Cano khứ hồi', 'Áo phao & kính lặn', 'Hải sản'],
        excludes: ['Tắm tráng nước ngọt'],
        tags: ['Kỳ Co', 'Eo Gió', 'San hô', 'Cano'],
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 18 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0007-4000-8000-000000000001', url: '/images/real/quy-nhon-1-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0007-4000-8000-000000000002', url: '/images/real/quy-nhon-2-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0007-4000-8000-000000000003', url: '/images/real/quy-nhon-3-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0007-4000-8000-000000000004', url: '/images/real/quy-nhon-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
      {
        id: '01a19145-8888-4000-8000-000000000008',
        category_id: 1,
        location_id: 9,
        name: 'Du thuyền Vịnh Hạ Long 2N1Đ - 5 Sao',
        slug: 'du-thuyen-vinh-ha-long-2n1d-5-sao',
        type: 'tour',
        status: 'active',
        base_price: 3200000,
        price_unit: 'per_person',
        address: 'Cảng tàu Tuần Châu, Hạ Long, Quảng Ninh',
        rating_avg: 4.9,
        total_bookings: 389,
        is_popular: true,
        description:
          'Nghỉ đêm trên du thuyền 5 sao giữa Vịnh Hạ Long, chèo kayak hang Luồn và thưởng thức tiệc hải sản.',
        amenities: ['Cabin ban công riêng', 'Chèo Kayak', 'Buffet hải sản', 'Lớp học nấu ăn'],
        includes: ['Phòng du thuyền 5 sao', '4 bữa ăn', 'Vé tham quan vịnh'],
        excludes: ['Đồ uống quầy bar'],
        tags: ['Hạ Long', 'Du thuyền', '5 sao', 'Kayak'],
        tour_detail: { duration_days: 2, duration_nights: 1, max_guests: 24 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [
          { id: '01a19149-0008-4000-8000-000000000001', url: '/images/real/ha-long-1-v4.jpg', is_cover: true, sort_order: 1, type: 'image', created_at: now },
          { id: '01a19149-0008-4000-8000-000000000002', url: '/images/real/ha-long-3-v4.jpg', is_cover: false, sort_order: 2, type: 'image', created_at: now },
          { id: '01a19149-0008-4000-8000-000000000003', url: '/images/real/ha-long-2-v4.jpg', is_cover: false, sort_order: 3, type: 'image', created_at: now },
          { id: '01a19149-0008-4000-8000-000000000004', url: '/images/real/ha-long-4-v4.jpg', is_cover: false, sort_order: 4, type: 'image', created_at: now },
        ],
        schedules: [],
      },
    ];

    for (const svc of services) {
      await servicesCol.updateOne(
        { id: svc.id },
        {
          $setOnInsert: {
            ...svc,
            provider_id: providerProfileId,
            rejection_reason: null,
            approval_note: null,
            latitude: null,
            longitude: null,
            deleted_at: null,
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );

      await servicesCol.updateOne(
        { id: svc.id, $expr: { $lt: [{ $size: { $ifNull: ['$media', []] } }, 4] } },
        { $set: { media: svc.media, updated_at: now } },
      );
    }
    console.log('✅ 10 Services (including 2.000đ & 10.000đ SePay test services) seeded.');

    // 7. Hotel & Homestay Room Types
    const roomTypesCol = db.collection('hotel_room_types');
    let testHomestayRoomId: string | null = null;
    for (const svc of services) {
      if (svc.type !== 'hotel' && svc.type !== 'homestay') continue;
      const existingCount = await roomTypesCol.countDocuments({ service_id: svc.id });
      const coverUrl = svc.media[0]?.url || '/images/real/da-nang-1-v4.jpg';
      if (existingCount === 0) {
        const stdId = uuidv4();
        const dlxId = uuidv4();
        if (svc.id === '01a19145-aaaa-4000-8000-000000000010') {
          testHomestayRoomId = stdId;
        }
        await roomTypesCol.insertMany([
          {
            id: stdId,
            service_id: svc.id,
            name: 'Phòng Tiêu Chuẩn (Standard Room)',
            rank: 'standard',
            description: 'Phòng tiện nghi đầy đủ cho 2 người lớn, giường King, view thoáng mát.',
            base_price: svc.base_price,
            inventory: 10,
            total_bedrooms: 1,
            total_bathrooms: 1,
            capacity_adults: 2,
            amenities: ['Wifi miễn phí', 'Điều hòa', 'Tủ lạnh', 'Máy sấy tóc'],
            images: [coverUrl],
            status: 'active',
            created_at: now,
            updated_at: now,
          },
          {
            id: dlxId,
            service_id: svc.id,
            name: 'Phòng Cao Cấp (Deluxe View)',
            rank: 'deluxe',
            description: 'Phòng hạng sang có ban công rộng, view đẹp, bao gồm bữa sáng.',
            base_price: svc.base_price <= 50000 ? svc.base_price * 2 : Math.round((svc.base_price * 1.35) / 1000) * 1000,
            inventory: 6,
            total_bedrooms: 1,
            total_bathrooms: 1,
            capacity_adults: 3,
            amenities: ['View đẹp', 'Buffet sáng', 'Bồn tắm nằm', 'Wifi tốc độ cao'],
            images: [coverUrl],
            status: 'active',
            created_at: now,
            updated_at: now,
          },
        ]);
      } else if (svc.id === '01a19145-aaaa-4000-8000-000000000010') {
        const existingRoom = await roomTypesCol.findOne({ service_id: svc.id });
        testHomestayRoomId = existingRoom ? String(existingRoom.id) : null;
      }
    }
    console.log('✅ Hotel & Homestay room types ready.');

    // 8. 90-day Service Availabilities (bulk upsert, idempotent)
    const availCol = db.collection('service_availabilities');
    const ops: any[] = [];
    for (const svc of services) {
      const slots = svc.type === 'tour' ? 25 : 15;
      for (let i = 0; i < 90; i += 1) {
        const d = new Date(now);
        d.setDate(now.getDate() + i);
        const dateStr = formatDateYmd(d);
        ops.push({
          updateOne: {
            filter: { service_id: svc.id, available_date: dateStr },
            update: {
              $setOnInsert: {
                id: uuidv4(),
                service_id: svc.id,
                available_date: dateStr,
                total_slots: slots,
                booked_slots: 0,
                price_override: null,
                is_blocked: false,
                block_reason: null,
                block_type: null,
                created_at: now,
                updated_at: now,
              },
            },
            upsert: true,
          },
        });
      }
    }
    for (let i = 0; i < ops.length; i += 200) {
      await availCol.bulkWrite(ops.slice(i, i + 200), { ordered: false });
    }
    console.log('✅ 90-day availabilities ready.');

    // 9. Coupons
    const couponsCol = db.collection('coupons');
    const coupons = [
      {
        id: '01a1914c-0001-4000-8000-000000000001',
        code: 'HELLOVN',
        type: 'percent',
        discount_value: 10,
        min_order_amount: 500000,
        max_discount: 200000,
        usage_limit: 100,
        used_count: 15,
        per_user_limit: 2,
        valid_from: new Date(now.getTime() - 5 * 86400000),
        valid_until: new Date(now.getTime() + 90 * 86400000),
        is_public: true,
      },
      {
        id: '01a1914c-0002-4000-8000-000000000002',
        code: 'STB2026',
        type: 'percent',
        discount_value: 15,
        min_order_amount: 1000000,
        max_discount: 350000,
        usage_limit: 50,
        used_count: 8,
        per_user_limit: 2,
        valid_from: new Date(now.getTime() - 1 * 86400000),
        valid_until: new Date(now.getTime() + 120 * 86400000),
        is_public: true,
      },
      {
        id: '01a1914c-0003-4000-8000-000000000003',
        code: 'SUMMER50',
        type: 'fixed',
        discount_value: 50000,
        min_order_amount: 300000,
        max_discount: null,
        usage_limit: 200,
        used_count: 34,
        per_user_limit: 3,
        valid_from: new Date(now.getTime() - 2 * 86400000),
        valid_until: new Date(now.getTime() + 60 * 86400000),
        is_public: true,
      },
      {
        id: '01a1914c-0004-4000-8000-000000000004',
        code: 'TESTSEPAY',
        type: 'fixed',
        discount_value: 1000,
        min_order_amount: 2000,
        max_discount: null,
        usage_limit: 500,
        used_count: 0,
        per_user_limit: 20,
        valid_from: new Date(now.getTime() - 1 * 86400000),
        valid_until: new Date(now.getTime() + 180 * 86400000),
        is_public: true,
      },
    ];
    for (const cp of coupons) {
      await couponsCol.updateOne(
        { code: cp.code },
        {
          $setOnInsert: {
            ...cp,
            created_by: adminUser.id,
            created_at: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ 4 Coupons seeded.');

    // 10. Wallets (Tourist pre-funded 5,000,000 VND for wallet tests; Admin/Provider escrow 3,000 VND)
    const walletsCol = db.collection('wallets');
    const walletSeeds = [
      { id: '01a1914d-0001-4000-8000-000000000001', user_id: adminUser.id, balance: 0, escrow_balance: 3000 },
      { id: '01a1914d-0002-4000-8000-000000000002', user_id: providerUser.id, balance: 0, escrow_balance: 3000 },
      { id: '01a1914d-0003-4000-8000-000000000003', user_id: touristUser.id, balance: 5000000, escrow_balance: 0 },
    ];
    for (const w of walletSeeds) {
      await walletsCol.updateOne(
        { user_id: w.user_id },
        {
          $setOnInsert: {
            ...w,
            locked_balance: 0,
            currency: 'VND',
            created_at: now,
            updated_at: now,
          },
        },
        { upsert: true },
      );
    }
    console.log('✅ Wallets seeded (Tourist balance: 5,000,000đ).');

    // 11. Sample Bookings for instant SePay 100% & Remaining 70% testing
    const bookingsCol = db.collection('bookings');
    const todayStr = formatDateYmd(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const tomorrowStr = formatDateYmd(tomorrow);

    await bookingsCol.updateOne(
      { id: '01a19147-1111-4000-8000-000000000001' },
      {
        $setOnInsert: {
          id: '01a19147-1111-4000-8000-000000000001',
          booking_code: 'BK-TEST01-261211',
          user_id: touristUser.id,
          service_id: '01a19145-9999-4000-8000-000000000009',
          provider_id: providerProfileId,
          room_type_id: null,
          quantity: 1,
          check_in_date: todayStr,
          check_out_date: tomorrowStr,
          num_adults: 1,
          num_children: 0,
          unit_price: 2000,
          subtotal: 2000,
          discount_amount: 0,
          coupon_id: null,
          coupon_code: null,
          coupon_refunded: false,
          inventory_restored: false,
          total_amount: 2000,
          deposit_amount: null,
          remaining_amount: null,
          escrow_held: 0,
          status: 'pending',
          payment_status: 'pending',
          payment_method: 'sepay',
          payment_type: null,
          remaining_payment_method: null,
          paid_at: null,
          deposit_paid_at: null,
          remaining_paid_at: null,
          cancelled_at: null,
          cancel_reason: null,
          tourist_check_in_at: null,
          is_checked_in: false,
          checked_in_at: null,
          checked_out_at: null,
          contact_name: 'Hoàng Việt Tourist',
          contact_phone: '0901234567',
          contact_email: 'tranhoangviet@gmail.com',
          special_requests: 'Đơn mẫu chờ thanh toán 2.000đ qua SePay QR',
          affiliate_post_id: null,
          upgraded_from_booking_id: null,
          last_reminded_at: null,
          review_requested_at: null,
          is_abandoned_reminder_sent: false,
          is_review_request_sent: false,
          created_at: now,
          updated_at: now,
        },
      },
      { upsert: true },
    );

    const oneHourAgo = new Date(now.getTime() - 3600 * 1000);
    await bookingsCol.updateOne(
      { id: '01a19147-2222-4000-8000-000000000002' },
      {
        $setOnInsert: {
          id: '01a19147-2222-4000-8000-000000000002',
          booking_code: 'BK-TEST02-261211',
          user_id: touristUser.id,
          service_id: '01a19145-aaaa-4000-8000-000000000010',
          provider_id: providerProfileId,
          room_type_id: testHomestayRoomId,
          quantity: 1,
          check_in_date: todayStr,
          check_out_date: tomorrowStr,
          num_adults: 2,
          num_children: 0,
          unit_price: 10000,
          subtotal: 10000,
          discount_amount: 0,
          coupon_id: null,
          coupon_code: null,
          coupon_refunded: false,
          inventory_restored: false,
          total_amount: 10000,
          deposit_amount: 3000,
          remaining_amount: 7000,
          escrow_held: 3000,
          status: 'confirmed',
          payment_status: 'paid',
          payment_method: 'sepay',
          payment_type: 'deposit_30',
          remaining_payment_method: null,
          paid_at: null,
          deposit_paid_at: oneHourAgo,
          remaining_paid_at: null,
          cancelled_at: null,
          cancel_reason: null,
          tourist_check_in_at: null,
          is_checked_in: false,
          checked_in_at: null,
          checked_out_at: null,
          contact_name: 'Hoàng Việt Tourist',
          contact_phone: '0901234567',
          contact_email: 'tranhoangviet@gmail.com',
          special_requests: 'Đơn mẫu đã cọc 30% (3.000đ), sẵn sàng test thanh toán 70% còn lại (7.000đ)',
          affiliate_post_id: null,
          upgraded_from_booking_id: null,
          last_reminded_at: null,
          review_requested_at: null,
          is_abandoned_reminder_sent: false,
          is_review_request_sent: false,
          created_at: oneHourAgo,
          updated_at: oneHourAgo,
        },
      },
      { upsert: true },
    );
    console.log('✅ 2 Sample bookings seeded (BK-TEST01-261211 & BK-TEST02-261211).');

    // 12. Community Posts
    const postsCol = db.collection('posts');
    const posts = [
      {
        id: '01a19146-aaaa-4000-8000-000000000001',
        user_id: touristUser.id,
        location_id: 1,
        service_id: '01a19145-1111-4000-8000-000000000001',
        content:
          'Hoàng hôn Đà Nẵng chiều nay tuyệt vời quá mọi người ơi! Thời tiết mát mẻ, biển Mỹ Khê trong xanh, chụp góc nào cũng ưng ✨🇻🇳',
        visibility: 'public',
        likes_count: 45,
        comments_count: 12,
        media: [
          { id: '01a1914e-0001-4000-8000-000000000001', url: '/images/real/da-nang-1-v4.jpg', type: 'image', order: 0, created_at: now },
        ],
        tag_ids: [],
        deleted_at: null,
        created_at: new Date(now.getTime() - 5 * 3600 * 1000),
        updated_at: new Date(now.getTime() - 5 * 3600 * 1000),
      },
      {
        id: '01a19146-bbbb-4000-8000-000000000002',
        user_id: touristUser.id,
        location_id: 2,
        service_id: '01a19145-3333-4000-8000-000000000003',
        content:
          'Dạo phố cổ Hội An về đêm thả đèn hoa đăng trên sông Hoài. Bình yên đến lạ thường! Ai đi Hội An nhớ thử cao lầu và cơm gà nhé 🏮',
        visibility: 'public',
        likes_count: 88,
        comments_count: 24,
        media: [
          { id: '01a1914e-0002-4000-8000-000000000001', url: '/images/real/hoi-an-3-v4.jpg', type: 'image', order: 0, created_at: now },
        ],
        tag_ids: [],
        deleted_at: null,
        created_at: new Date(now.getTime() - 24 * 3600 * 1000),
        updated_at: new Date(now.getTime() - 24 * 3600 * 1000),
      },
      {
        id: '01a19146-cccc-4000-8000-000000000003',
        user_id: providerUser.id,
        location_id: 9,
        service_id: '01a19145-8888-4000-8000-000000000008',
        content:
          'Mùa du thuyền Vịnh Hạ Long đang đẹp nhất năm! Áp mã STB2026 giảm ngay 15% cho các đơn đặt trong tuần này 🛳️🌊',
        visibility: 'public',
        likes_count: 62,
        comments_count: 9,
        media: [
          { id: '01a1914e-0003-4000-8000-000000000001', url: '/images/real/ha-long-1-v4.jpg', type: 'image', order: 0, created_at: now },
        ],
        tag_ids: [],
        deleted_at: null,
        created_at: new Date(now.getTime() - 12 * 3600 * 1000),
        updated_at: new Date(now.getTime() - 12 * 3600 * 1000),
      },
    ];
    for (const post of posts) {
      await postsCol.updateOne(
        { id: post.id },
        { $setOnInsert: post },
        { upsert: true },
      );
    }
    console.log('✅ 3 Community Posts seeded.');
    console.log('🎉 Demo seed completed successfully!');
  } finally {
    await client.close();
  }
}

seedDemoData().catch((err) => {
  console.error('❌ Demo seed failed:', err);
  process.exit(1);
});
