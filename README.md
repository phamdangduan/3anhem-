# 🌏 Social Travel Booking

> Ứng dụng đặt tour du lịch và chỗ ở trực tuyến tích hợp mạng xã hội và hệ thống gợi ý Upsell & Cross-sell.

---

## 📌 Giới thiệu

**Social Travel Booking** là nền tảng kết hợp giữa:
- 🏨 Đặt tour du lịch & chỗ ở trực tuyến (Có sinh mã QR Ticket, giữ tiền trung gian Escrow)
- 💬 Mạng xã hội du lịch (NewsFeed, chia sẻ bài viết, đánh giá, Follower, Chat Realtime)
- 🤖 Gợi ý dịch vụ tự động (Upsell & Cross-sell), AI Chatbot (Gemini) & Tự động hóa tiếp thị
- 💳 Thanh toán linh hoạt qua chuyển khoản QR Code (SePay Webhook) & Ví nội bộ (TravelWallet)
- 🐳 Hỗ trợ triển khai nhanh qua Docker Compose

---

## 🛠️ Công nghệ sử dụng

| Thành phần         | Công nghệ                                              |
|--------------------|--------------------------------------------------------|
| Backend            | NestJS 11 + TypeScript (REST API & Transactional Outbox) |
| Frontend Web       | React 19 + Vite + Tailwind CSS v4                      |
| Database chính     | MongoDB 8 Replica Set (`rs0` - Multi-Document ACID)    |
| Cache & Lock       | Redis 7 (Role Cache & Distributed Lua Lock)            |
| Xác thực           | Firebase Authentication + NestJS Guards                |
| AI & Automation    | Gemini API & NestJS Automation Engine / n8n            |
| WebSocket Realtime | Soketi (Pusher-compatible) + Laravel Echo              |
| Thanh toán         | SePay (Quét QR Code tự động) & TravelWallet Escrow     |
| Container          | Docker + Docker Compose + Caddy Reverse Proxy          |

---

## 📁 Cấu trúc thư mục

- `backend_nest/`: NestJS 11 + TypeScript API — Xử lý toàn bộ nghiệp vụ, ví Escrow, Outbox Relay, AI & Automation.
- `frontend_web/`: React 19 — Giao diện dành cho Admin, Khách hàng (Tourist) & Đối tác (Provider).
- `docker-compose.yml`: Cấu hình môi trường Containerized (MongoDB 8 Replica Set, Redis 7, Soketi, NestJS Backend, React Frontend).

---

## ▶️ Cách khởi chạy

### Lựa chọn 1: Dùng Docker (Khuyên dùng)
Đảm bảo đã mở Docker Desktop:
```bash
docker compose up -d
```
- Web App: `http://localhost:5173`
- Backend API (NestJS): `http://localhost:8000/api/ping`
- WebSocket (Soketi): `ws://localhost:8080`
- MongoDB 8 (`rs0`): `mongodb://localhost:27017`
- Redis 7: `localhost:6379`

### Lựa chọn 2: Chạy phát triển (Local Dev)
1. **Khởi động MongoDB, Redis & Soketi qua Docker**:
   ```bash
   docker compose up -d mongo mongo-init redis soketi
   ```
2. **Backend (NestJS)**:
   ```bash
   cd backend_nest
   npm install
   npm run start:dev
   ```
3. **Frontend (React)**:
   ```bash
   cd frontend_web
   npm install
   npm run dev
   ```
*(Hoặc chạy trực tiếp file `start.bat` trên Windows).*

---

## 🔗 Kiểm tra & Testing
```bash
cd backend_nest
npm run build
npm run test:unit
npm run test:integration
```
- **Health Check**: `GET http://localhost:8000/api/ping`
