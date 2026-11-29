# SocialTravelBooking — NestJS Backend (Phase 0 Foundation)

Nền tảng NestJS + TypeScript cho dự án SocialTravelBooking theo `MASTER_MIGRATION_PLAN_V3_3.md` (**chỉ mới triển khai Phase 0**).

## Phạm vi Phase 0 đã triển khai
- `AppConfigModule` (`src/config/`): kiểm tra biến môi trường fail-fast ở Production (`FIREBASE_CREDENTIALS_PATH`, cấm `ALLOW_INSECURE_DEV_JWT=true`, cấm `ALLOW_SANDBOX_WALLET_SEED=true`, kiểm tra `INTERNAL_API_SECRET` khi `INTERNAL_AUTH_MODE=enforce`).
- `DatabaseModule` (`src/database/`): kết nối MongoDB 8 Replica Set `rs0` + `MongoTransactionRunner`.
- `RedisModule` (`src/redis/`): client `ioredis` cho Role Cache (`user_role_${uid}`) và Distributed Lock Lua.
- `CounterModule` (`src/modules/counter/`): sequence cho **2 bảng `Int32`** (`categories`, `locations`) và **5 bảng `BSON Int64/Long`** (`tags`, `likes`, `follows`, `user_behaviors`, `service_upsells`), pre-seed an toàn multi-instance (`E11000`-safe), retry `E11000`, `syncMaxSeq` dùng `$max`, và `serializeBigIntId` chống sai số vượt `Number.MAX_SAFE_INTEGER`.
- `OutboxModule` (`src/modules/outbox/`): collection `outbox_events` (atomic cùng `session.withTransaction`), Relay Worker với `idempotency_key`, exponential backoff, stale-lock recovery và `failed_dlq`.
- `AuthModule` (`src/modules/auth/`) & Health: `Users` schema, `FirebaseAdminService` (strict SDK ở Prod), `FirebaseAuthGuard`, `RolesGuard`, `InternalTokenGuard` (`audit`/`enforce`), `InternalOrFirebaseGuard`, cùng 4 endpoint Phase 0:
  - `GET /api/ping`
  - `POST /api/auth/post/sync` *(không tự cấp ví 50,000,000 VNĐ)*
  - `GET /api/user/get/profile`
  - `POST /api/broadcasting/auth`

## Hướng dẫn chạy local (song song với Laravel `:8000` mà không xung đột)
1. Đảm bảo Docker containers đang chạy: `stb_mongo` (`rs0`, cổng `27017`) và `stb_redis` (cổng `6379`).
2. Sao chép `.env.example` sang `.env` (mặc định `PORT=8001`, Mongo DB `social_travel_booking_nest`).
3. Cài dependency & chạy kiểm tra:
   ```bash
   cd e:\SocialTravelBooking\backend_nest
   npm install
   npm run build
   npm run lint
   npm run test:unit
   npm run test:integration
   npm run start:dev
   ```
