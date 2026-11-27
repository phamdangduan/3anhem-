<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Review extends Model
{
    use HasFactory, HasUuids;

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            // 'images' được xử lý qua Accessor và Mutator bên dưới (PostgreSQL text[])
            'is_verified' => 'boolean',
            'provider_reply_at' => 'datetime',
        ];
    }

    /**
     * Chuyển đổi cột text[] của PostgreSQL sang mảng PHP khi đọc.
     */
    public function getImagesAttribute($value): array
    {
        if (is_array($value)) {
            return array_values($value);
        }

        if ($value === null || $value === '' || $value === '{}') {
            return [];
        }

        if (str_starts_with($value, '[')) {
            $decoded = json_decode($value, true);

            return is_array($decoded) ? array_values($decoded) : [];
        }

        $inner = trim($value, '{}');
        if ($inner === '') {
            return [];
        }

        return array_values(array_filter(
            str_getcsv($inner, ',', '"', '\\'),
            fn ($item) => $item !== null && $item !== ''
        ));
    }

    /**
     * Chuyển đổi mảng PHP sang literal text[] của PostgreSQL khi lưu (không lưu JSON '[]').
     */
    public function setImagesAttribute($value): void
    {
        if (is_array($value)) {
            $items = array_values(array_filter(
                array_map(fn ($item) => trim((string) $item), $value),
                fn ($item) => $item !== ''
            ));

            if (empty($items)) {
                $this->attributes['images'] = '{}';

                return;
            }

            $formatted = array_map(
                fn ($url) => '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $url) . '"',
                $items
            );
            $this->attributes['images'] = '{' . implode(',', $formatted) . '}';

            return;
        }

        if (is_string($value) && str_starts_with(trim($value), '{')) {
            $this->attributes['images'] = trim($value);

            return;
        }

        $this->attributes['images'] = '{}';
    }

    // --- QUAN HỆ ---

    public function booking()
    {
        return $this->belongsTo(Booking::class);
    }

    public function service()
    {
        return $this->belongsTo(Service::class);
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
