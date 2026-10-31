# 🌏 Social Travel Booking

> Ứng dụng đặt tour du lịch và chỗ ở trực tuyến tích hợp mạng xã hội và hệ thống gợi ý Upsell & Cross-sell.

---

## 📌 Giới thiệu

**Social Travel Booking** là nền tảng kết hợp giữa:
- 🏨 Đặt tour du lịch & chỗ ở trực tuyến (Có sinh mã QR Ticket)
- 💬 Mạng xã hội du lịch (NewsFeed, chia sẻ bài viết, đánh giá, Follower)
- 🤖 Gợi ý dịch vụ tự động (Upsell & Cross-sell) & Tự động hóa tiếp thị (Laravel Automation Engine)
- 💳 Thanh toán qua ví điện tử nội bộ & MoMo Sandbox
- 🐳 Hỗ trợ triển khai nhanh qua Docker
- 💳 Thanh toán linh hoạt qua chuyển khoản QR Code (SePay Webhook) & Ví MoMo

---

## 🛠️ Công nghệ sử dụng

| Thành phần         | Công nghệ                                              |
|--------------------|--------------------------------------------------------|
| Backend            | Laravel 12 (REST API)                                  |
| Frontend Web       | React 19 + Vite + Tailwind CSS v4                      |
| Database chính     | PostgreSQL 16                                          |
| Xác thực           | Firebase Authentication + Laravel Middleware           |
| AI & Automation    | Gemini API & Laravel Automation Engine                 |
| WebSocket Realtime | Laravel Reverb                                         |
| Thanh toán         | SePay (Quét QR Code tự động) & MoMo Sandbox API        |
| Upload Ảnh         | Cloudinary                                             |
| Container          | Docker + Docker Compose                                |

---

## 📁 Cấu trúc thư mục

- `backend/`: Laravel 12 API - Xử lý nghiệp vụ chính, thanh toán, AI.
- `frontend_web/`: React 19 - Giao diện dành cho Admin, Khách hàng & Provider (Web).
- `docker-compose.yml`: Cấu hình môi trường Containerized (Postgres, Backend, Frontend, Reverb, Queue).

---

## ⚙️ Yêu cầu cài đặt (Dành cho máy mới hoàn toàn)

### 1. Dành cho Ubuntu / Debian (LTS 22.04+)

```bash
# Cập nhật hệ thống
sudo apt update && sudo apt upgrade -y

# 1. Cài đặt PHP 8.2+ và các extension cần thiết
sudo apt install -y php8.2-fpm php8.2-curl php8.2-xml php8.2-pgsql php8.2-mbstring php8.2-zip php8.2-bcmath unzip

# 2. Cài đặt Composer
curl -sS https://getcomposer.org/installer | php
sudo mv composer.phar /usr/local/bin/composer

# 3. Cài đặt Node.js (LTS)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 4. Cài đặt PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo systemctl enable postgresql
```

### 2. Dành cho Windows

- **Docker Desktop (Khuyên dùng)**: Tải tại [docker.com](https://www.docker.com/products/docker-desktop/).
- **Node.js**: Tải tại [nodejs.org](https://nodejs.org/).
- **Laravel Herd**: Tải tại [herd.laravel.com](https://herd.laravel.com).
- **Git**: Tải tại [git-scm.com](https://git-scm.com/).

---

## 🚀 Hướng dẫn cài đặt chi tiết

### Bước 1: Cấu hình Cơ sở dữ liệu (PostgreSQL)
Mở terminal của PostgreSQL (hoặc qua Docker) và thực hiện:
```sql
CREATE DATABASE social_travel_booking;
CREATE USER travel_user WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE social_travel_booking TO travel_user;
```

### Bước 2: Cấu hình Backend (Laravel)
```bash
cd backend
mkdir -p bootstrap/cache
composer install --ignore-platform-req=ext-grpc
cp .env.example .env
php artisan key:generate
```
**Chỉnh sửa file `.env`:**
- `DB_DATABASE=social_travel_booking`
- `DB_USERNAME=travel_user`
- `DB_PASSWORD=your_password`

**Khởi tạo dữ liệu:**
```bash
php artisan migrate --seed
php artisan storage:link
```

### Bước 3: Cấu hình Frontend (React)
```bash
cd ../frontend_web
npm install
cp .env.example .env.local
```

---

## 🔑 Chuẩn bị Credentials

1.  **Firebase**:
    - Truy cập [Firebase Console](https://console.firebase.google.com/).
    - Bật **Authentication** (Email/Password và Google Sign-In).
    - Tải file `firebase-service-account.json` và bỏ vào thư mục `backend/`.
    - Lấy thông tin Web Config cho `frontend_web/.env`.
2.  **Gemini AI**: Lấy API Key tại [Google AI Studio](https://aistudio.google.com/app/apikey).
3.  **MoMo**: Đăng ký tài khoản Test tại [Momo Developers](https://developers.momo.vn/).

---

## ▶️ Cách khởi chạy

### Lựa chọn 1: Dùng Docker (Khuyên dùng - Nhanh nhất)
Đảm bảo đã mở Docker Desktop:
```bash
docker compose up -d
```
- Web App: `http://localhost:5173`
- Backend API: `http://localhost:8000`
- Reverb WebSocket: `ws://localhost:8080`

### Lựa chọn 2: Chạy thủ công
1. **Backend**:
   ```bash
   cd backend && php artisan serve --port=8000
   ```
2. **WebSocket Reverb**:
   ```bash
   cd backend && php artisan reverb:start
   ```
3. **Frontend**:
   ```bash
   cd frontend_web && npm run dev
   ```

---

## 🔗 API & Tài liệu
- **Health Check**: `GET /api/ping`
- **Internal Automation**: `POST /api/admin/automation/run`
