<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// Phục vụ ảnh trực tiếp không bị lỗi 404
Route::get('/images/{path}', function ($path) {
    // 1. Kiểm tra trong public/images/
    $publicPath = public_path('images/' . $path);
    if (file_exists($publicPath) && !is_dir($publicPath)) {
        return response()->file($publicPath);
    }

    // 2. Kiểm tra trong storage/app/public/
    $storagePath = storage_path('app/public/' . $path);
    if (file_exists($storagePath) && !is_dir($storagePath)) {
        return response()->file($storagePath);
    }

    // 3. Ảnh mặc định nếu không tìm thấy
    $default = public_path('images/da-nang.jpg');
    if (file_exists($default)) {
        return response()->file($default);
    }

    return response('', 404);
})->where('path', '.*');
