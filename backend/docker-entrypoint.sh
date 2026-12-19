#!/bin/sh
set -e

cd /var/www

# Đảm bảo thư mục storage & bootstrap/cache tồn tại và có quyền ghi
mkdir -p storage/framework/cache/data \
         storage/framework/sessions \
         storage/framework/views \
         storage/logs \
         bootstrap/cache
chmod -R 775 storage bootstrap/cache

# Đợi PostgreSQL sẵn sàng nhận kết nối
echo "⏳ Đang chờ PostgreSQL (${DB_HOST:-postgres}:${DB_PORT:-5432}) sẵn sàng..."
MAX_TRIES=30
COUNT=0
until php -r '
    $host = getenv("DB_HOST") ?: "postgres";
    $port = getenv("DB_PORT") ?: "5432";
    $db   = getenv("DB_DATABASE") ?: "social_travel_booking";
    $user = getenv("DB_USERNAME") ?: "postgres";
    $pass = getenv("DB_PASSWORD") ?: "";
    try {
        new PDO("pgsql:host={$host};port={$port};dbname={$db}", $user, $pass);
        exit(0);
    } catch (Throwable $e) {
        exit(1);
    }
' 2>/dev/null; do
    COUNT=$((COUNT + 1))
    if [ "$COUNT" -ge "$MAX_TRIES" ]; then
        echo "❌ Không thể kết nối PostgreSQL sau ${MAX_TRIES} lần thử."
        exit 1
    fi
    sleep 2
done
echo "✅ PostgreSQL đã sẵn sàng!"

# Nếu lệnh được truyền vào là lệnh tùy chỉnh (ví dụ reverb hoặc queue:work) thì chạy thẳng
if [ "$#" -gt 0 ]; then
    exec "$@"
fi

# Xóa cache cũ từ host (chỉ thực hiện ở container backend chính)
rm -f bootstrap/cache/*.php

# Chỉ sinh APP_KEY nếu chưa có trong môi trường / .env
if [ -z "$APP_KEY" ] && ! grep -qE '^APP_KEY=base64:.+' .env 2>/dev/null; then
    echo "🔑 Đang sinh APP_KEY..."
    php artisan key:generate --no-interaction --force
fi

# Tạo symlink storage (bỏ qua nếu đã tồn tại)
php artisan storage:link 2>/dev/null || true

# Chạy migration
echo "📦 Đang chạy database migrations..."
php artisan migrate --force

# Tự động chèn dữ liệu mẫu (an toàn khi restart nhờ idempotent seeders)
if [ "${AUTO_SEED:-true}" = "true" ]; then
    echo "🌱 Đang nạp dữ liệu mẫu (Users, Services, Coupons, Wallets, Bookings test SePay)..."
    php artisan db:seed --force
fi

# Xóa cache route & config để mỗi container (backend/reverb/queue) luôn đọc đúng .env & biến môi trường riêng
php artisan route:clear
php artisan config:clear

echo "🚀 Khởi chạy Laravel Backend tại http://0.0.0.0:8000"
exec php artisan serve --host=0.0.0.0 --port=8000
