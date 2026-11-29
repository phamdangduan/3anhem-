import { Int32, Long } from 'mongodb';
import {
  EtlAbortError,
  PgSnapshotData,
  buildPostDocuments,
  buildServiceDocuments,
  configurePgTypeParsers,
  evaluateBookingsForEtl,
  mapCategoryRow,
  mapConversationRow,
  mapLocationRow,
  mapTagRow,
  mapUserBehaviorRow,
  validateMoneyIntegerVnd,
} from '../../src/etl/etl-transform';
import { detectPgStructuralViolations } from '../../src/etl/etl-runner.service';
import { evaluateFinancialLedgerSnapshot } from '../../src/etl/etl-verify.service';
import {
  APPROVED_QUARANTINE_CODES,
  LEGACY_ANOMALOUS_RECORD,
} from '../../src/modules/booking/quarantine.constants';

function makeEmptySnapshot(): PgSnapshotData {
  return {
    users: [],
    provider_profiles: [],
    tourist_profiles: [],
    locations: [],
    categories: [],
    system_holidays: [],
    system_settings: [],
    services: [],
    tour_details: [],
    hotel_details: [],
    homestay_details: [],
    vehicle_details: [],
    service_media: [],
    service_schedules: [],
    hotel_room_types: [],
    service_availability: [],
    service_upsells: [],
    coupons: [],
    coupon_user: [],
    wallets: [],
    wallet_transactions: [],
    withdrawal_requests: [],
    bookings: [],
    reviews: [],
    reports: [],
    posts: [],
    post_media: [],
    post_tags: [],
    comments: [],
    likes: [],
    follows: [],
    tags: [],
    social_profiles: [],
    social_notifications: [],
    conversations: [],
    messages: [],
    user_behaviors: [],
    user_recommendations: [],
    automation_logs: [],
  };
}

describe('Phase 6 ETL Transform & Validation Unit Tests', () => {
  describe('validateMoneyIntegerVnd', () => {
    it('accepts clean PG numeric integer VND strings and integers', () => {
      expect(validateMoneyIntegerVnd('50000000.00', 'balance', 'wallets:1')).toBe(50_000_000);
      expect(validateMoneyIntegerVnd('0.00', 'escrow_balance', 'wallets:1')).toBe(0);
      expect(validateMoneyIntegerVnd(2000, 'total_amount', 'bookings:1')).toBe(2000);
      expect(
        validateMoneyIntegerVnd(null, 'deposit_amount', 'bookings:1', { allowNull: true }),
      ).toBeNull();
      expect(
        validateMoneyIntegerVnd('-5000.00', 'upsell_price_adjustment', 'upsell:1', {
          allowNegative: true,
        }),
      ).toBe(-5000);
    });

    it('throws ABORT_ETL on fractional VND (.50) or disallowed negative values', () => {
      expect(() => validateMoneyIntegerVnd('100.50', 'base_price', 'services:x')).toThrow(
        EtlAbortError,
      );
      expect(() => validateMoneyIntegerVnd('-1000', 'balance', 'wallets:x')).toThrow(
        EtlAbortError,
      );
      expect(() => validateMoneyIntegerVnd('NaN', 'total_amount', 'bookings:x')).toThrow(
        EtlAbortError,
      );
    });
  });

  describe('evaluateBookingsForEtl (Gate C1/C2 quarantine & fail-fast guards)', () => {
    const baseBooking = {
      user_id: 'user-1',
      service_id: 'svc-1',
      provider_id: 'prov-1',
      check_in_date: '2026-10-31',
      check_out_date: '2026-11-02',
      num_adults: 2,
      num_children: 0,
      unit_price: '2000.00',
      subtotal: '2000.00',
      discount_amount: '0.00',
      total_amount: '2000.00',
      payment_method: 'sepay',
      payment_status: 'pending',
      status: 'pending',
      contact_name: 'Tester',
      contact_phone: '0900000000',
      created_at: '2026-10-31T11:00:00Z',
      updated_at: '2026-10-31T11:00:00Z',
    };

    it('routes all 3 approved quarantine codes and keeps valid pre-initiate & split bookings', () => {
      const rows = [
        {
          ...baseBooking,
          id: '01a191a0-3b4f-7112-a929-9bc0445335e2',
          booking_code: 'BK-KSAJGZ-261031',
          payment_type: null,
          deposit_amount: null,
          remaining_amount: null,
        },
        {
          ...baseBooking,
          id: '01a191a5-f6b5-72eb-afc3-1f8b8895960e',
          booking_code: APPROVED_QUARANTINE_CODES[0],
          payment_type: 'full_100',
          deposit_amount: '769500.00',
          remaining_amount: '1795500.00',
        },
        {
          ...baseBooking,
          id: '01a191ae-d24d-732c-8f8a-897ff9932ba9',
          booking_code: APPROVED_QUARANTINE_CODES[1],
          payment_type: 'full_100',
          deposit_amount: '840000.00',
          remaining_amount: '1960000.00',
        },
        {
          ...baseBooking,
          id: '01a191b6-15db-7236-b084-523544c04ab3',
          booking_code: APPROVED_QUARANTINE_CODES[2],
          payment_type: 'full_100',
          deposit_amount: '4410000.00',
          remaining_amount: '10290000.00',
        },
      ];

      const evaluated = evaluateBookingsForEtl(rows, new Set<string>());
      expect(evaluated.validBookings).toHaveLength(1);
      expect(evaluated.validBookings[0].booking_code).toBe('BK-KSAJGZ-261031');
      expect(evaluated.validBookings[0].deposit_amount).toBeNull();
      expect(evaluated.validBookings[0].remaining_amount).toBeNull();
      expect(evaluated.validBookings[0].escrow_held).toBe(0);

      expect(evaluated.quarantinedBookings).toHaveLength(3);
      for (const q of evaluated.quarantinedBookings) {
        expect(q.anomaly_reason).toBe(LEGACY_ANOMALOUS_RECORD);
        expect(q.raw_record).toBeDefined();
      }
    });

    it('throws ABORT_ETL for unwhitelisted deposit+remaining mismatch or paid whitelisted anomaly', () => {
      expect(() =>
        evaluateBookingsForEtl(
          [
            {
              ...baseBooking,
              id: 'non-whitelisted-id',
              booking_code: 'BK-UNKNOWN-261101',
              payment_type: 'full_100',
              deposit_amount: '50000.00',
              remaining_amount: '50000.00',
            },
          ],
          new Set<string>(),
        ),
      ).toThrow(EtlAbortError);

      expect(() =>
        evaluateBookingsForEtl(
          [
            {
              ...baseBooking,
              id: '01a191a5-f6b5-72eb-afc3-1f8b8895960e',
              booking_code: APPROVED_QUARANTINE_CODES[0],
              payment_type: 'full_100',
              payment_status: 'paid',
              paid_at: '2026-10-31T12:00:00Z',
              deposit_amount: '769500.00',
              remaining_amount: '1795500.00',
            },
          ],
          new Set<string>(),
        ),
      ).toThrow(EtlAbortError);
    });
  });

  describe('BSON types, timezone parsers, embedded builders, and duplicate structural detection', () => {
    it('preserves BSON Int32 for catalog and Int64 Long for tags & user_behaviors', () => {
      const loc = mapLocationRow({
        id: 8,
        name: 'Đà Nẵng',
        slug: 'da-nang',
        parent_id: 1,
        is_popular: true,
        description: null,
        country_code: 'VN',
        created_at: '2026-10-31T00:00:00Z',
        updated_at: '2026-10-31T00:00:00Z',
      });
      expect(loc.id).toBeInstanceOf(Int32);
      expect(loc.parent_id).toBeInstanceOf(Int32);

      const cat = mapCategoryRow({
        id: '4',
        name: 'Tour',
        slug: 'tour',
        icon: null,
        created_at: '2026-10-31T00:00:00Z',
        updated_at: '2026-10-31T00:00:00Z',
      });
      expect(cat.id).toBeInstanceOf(Int32);
      expect(cat.icon).toBe('Tag');

      const tag = mapTagRow({
        id: '15',
        name: 'beach',
        display_name: 'Beach',
        type: 'activity',
        created_at: '2026-10-31T00:00:00Z',
      });
      expect(tag.id).toBeInstanceOf(Long);

      const behavior = mapUserBehaviorRow({
        id: '2',
        user_id: 'u1',
        action_type: 'view_service',
        tag_id: '15',
        location_id: 1,
        score: '151.40',
        tags: '[]',
        is_pending: false,
        created_at: '2026-10-31T00:00:00Z',
        updated_at: '2026-10-31T00:00:00Z',
      });
      expect(behavior.id).toBeInstanceOf(Long);
      expect(behavior.tag_id).toBeInstanceOf(Long);
      expect(behavior.location_id).toBeInstanceOf(Int32);
      expect(behavior.score).toBe(151.4);
    });

    it('normalizes conversations user_one <= user_two and parses UTC timestamps without shift', () => {
      const registered: Record<number, (v: string) => any> = {};
      configurePgTypeParsers({
        types: {
          setTypeParser: (oid, fn) => {
            registered[oid] = fn;
          },
        },
      });
      expect(registered[1082]('2026-10-31')).toBe('2026-10-31');
      expect((registered[1114]('2026-10-31 11:24:33') as Date).toISOString()).toBe(
        '2026-10-31T11:24:33.000Z',
      );

      const conv = mapConversationRow({
        id: 'c1',
        user_one: 'user-z',
        user_two: 'user-a',
        last_message_at: null,
        created_at: '2026-10-31T11:24:33Z',
        updated_at: '2026-10-31T11:24:33Z',
      });
      expect(conv.user_one).toBe('user-a');
      expect(conv.user_two).toBe('user-z');
    });

    it('builds embedded services and posts cleanly and detects duplicate provider_profiles.user_id', () => {
      const snap = makeEmptySnapshot();
      snap.services = [
        {
          id: 'svc-1',
          provider_id: 'u-prov',
          category_id: 1,
          location_id: 2,
          name: 'Test Tour',
          slug: 'test-tour',
          type: 'tour',
          status: 'active',
          base_price: '2000.00',
          rating_avg: '4.80',
          total_bookings: 1,
          tags: '{beach,sun}',
          amenities: '["wifi"]',
          created_at: '2026-10-31T00:00:00Z',
          updated_at: '2026-10-31T00:00:00Z',
        },
      ];
      snap.tour_details = [{ service_id: 'svc-1', duration_days: 3, duration_nights: 2, max_guests: 10 }];
      snap.service_media = [
        {
          id: 'm2',
          service_id: 'svc-1',
          url: '/b.jpg',
          is_cover: false,
          sort_order: 2,
          type: 'image',
          created_at: '2026-10-31T00:00:00Z',
        },
        {
          id: 'm1',
          service_id: 'svc-1',
          url: '/a.jpg',
          is_cover: true,
          sort_order: 1,
          type: 'image',
          created_at: '2026-10-31T00:00:00Z',
        },
      ];
      const builtSvcs = buildServiceDocuments(snap);
      expect(builtSvcs[0].tour_detail).toEqual({
        duration_days: 3,
        duration_nights: 2,
        max_guests: 10,
      });
      expect(builtSvcs[0].media.map((m: any) => m.id)).toEqual(['m1', 'm2']);
      expect(builtSvcs[0].tags).toEqual(['beach', 'sun']);

      snap.posts = [
        {
          id: 'post-1',
          user_id: 'u1',
          content: 'Hi',
          location_id: 1,
          visibility: 'public',
          likes_count: 0,
          comments_count: 0,
          created_at: '2026-10-31T00:00:00Z',
          updated_at: '2026-10-31T00:00:00Z',
        },
      ];
      snap.post_tags = [
        { post_id: 'post-1', tag_id: '5' },
        { post_id: 'post-1', tag_id: '2' },
      ];
      const builtPosts = buildPostDocuments(snap);
      expect(builtPosts[0].tag_ids.map((x: Long) => x.toString())).toEqual(['2', '5']);

      snap.provider_profiles = [
        { id: 'pp-1', user_id: 'dup-user' },
        { id: 'pp-2', user_id: 'dup-user' },
      ];
      expect(() => detectPgStructuralViolations(snap)).toThrow(EtlAbortError);
    });
  });

  describe('evaluateFinancialLedgerSnapshot (G-P7-04 migration vs runtime Pure Laravel Parity)', () => {
    const userIds = new Set(['u-1', 'u-2', 'u-3', 'u-4']);
    const fourHistoricalWallets = [
      { id: 'w-1', user_id: 'u-1', balance: 50_000_000, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
      { id: 'w-2', user_id: 'u-2', balance: 50_000_000, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
      { id: 'w-3', user_id: 'u-3', balance: 50_000_000, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
      { id: 'w-4', user_id: 'u-4', balance: 50_000_000, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
    ];

    it('enforces integer strictness and 4x50M historical baseline in migration mode', () => {
      const okReport = evaluateFinancialLedgerSnapshot({
        mongoDatabase: 'social_travel_booking_nest',
        mode: 'migration',
        wallets: fourHistoricalWallets,
        txs: [],
        withdrawals: [],
        quarantined: [{ id: 'q-1' }],
        userIdSet: userIds,
      });
      expect(okReport.ok).toBe(true);
      expect(okReport.mode).toBe('migration');
      expect(okReport.totalBalanceVnd).toBe(200_000_000);

      const badFractionalMigration = evaluateFinancialLedgerSnapshot({
        mongoDatabase: 'social_travel_booking_nest',
        mode: 'migration',
        wallets: [
          { ...fourHistoricalWallets[0], balance: 50_000_050.05 },
          ...fourHistoricalWallets.slice(1),
        ],
        txs: [],
        withdrawals: [],
        quarantined: [],
        userIdSet: userIds,
      });
      expect(badFractionalMigration.ok).toBe(false);
    });

    it('supports Laravel P4-Q3 pending withdrawals with locked_balance=0 and P4-Q4 2dp clearing in runtime mode', () => {
      const runtimeWallets = [
        { id: 'w-1', user_id: 'u-1', balance: 50_000_950.95, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
        { id: 'w-2', user_id: 'u-2', balance: 50_000_050.05, escrow_balance: 0, locked_balance: 0, currency: 'VND' },
      ];
      const runtimeTxs = [
        {
          id: 'tx-1',
          wallet_id: 'w-1',
          booking_id: 'bk-clean-1',
          type: 'deposit',
          amount: 1001,
          balance_before: 50_000_000,
          balance_after: 50_000_000,
        },
        {
          id: 'tx-2',
          wallet_id: 'w-1',
          booking_id: 'bk-clean-1',
          type: 'revenue_allocation',
          amount: 950.95,
          balance_before: 50_000_000,
          balance_after: 50_000_950.95,
        },
        {
          id: 'tx-3',
          wallet_id: 'w-2',
          booking_id: 'bk-clean-1',
          type: 'platform_fee',
          amount: 50.05,
          balance_before: 50_000_000,
          balance_after: 50_000_050.05,
        },
      ];
      const pendingWithdrawal = [
        { id: 'wd-1', user_id: 'u-1', amount: 1_000_000, status: 'pending' },
      ];

      const passRuntime = evaluateFinancialLedgerSnapshot({
        mongoDatabase: 'social_travel_booking_nest',
        mode: 'runtime',
        wallets: runtimeWallets,
        txs: runtimeTxs,
        withdrawals: pendingWithdrawal,
        quarantined: [{ id: 'q-1' }],
        userIdSet: userIds,
      });
      expect(passRuntime.ok).toBe(true);
      expect(passRuntime.totalLockedVnd).toBe(0);

      // Must fail if pending withdrawals exceed wallet.balance
      const insolventRuntime = evaluateFinancialLedgerSnapshot({
        mongoDatabase: 'social_travel_booking_nest',
        mode: 'runtime',
        wallets: runtimeWallets,
        txs: runtimeTxs,
        withdrawals: [{ id: 'wd-over', user_id: 'u-1', amount: 60_000_000, status: 'pending' }],
        quarantined: [{ id: 'q-1' }],
        userIdSet: userIds,
      });
      expect(insolventRuntime.ok).toBe(false);

      // Must fail if a quarantined booking ID leaks into wallet_transactions
      const quarantineLeak = evaluateFinancialLedgerSnapshot({
        mongoDatabase: 'social_travel_booking_nest',
        mode: 'runtime',
        wallets: runtimeWallets,
        txs: [{ ...runtimeTxs[0], booking_id: 'q-1' }],
        withdrawals: [],
        quarantined: [{ id: 'q-1' }],
        userIdSet: userIds,
      });
      expect(quarantineLeak.ok).toBe(false);
    });
  });
});
