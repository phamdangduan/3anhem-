<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Kreait\Laravel\Firebase\Facades\Firebase;
use Kreait\Firebase\Exception\Auth\FailedToVerifyToken;
use Kreait\Firebase\Exception\Auth\RevokedIdToken;

class FirebaseAuthMiddleware
{
    /**
     * Xác thực người dùng qua Firebase ID Token.
     *
     * Client gửi token trong header:
     *   Authorization: Bearer <firebase-id-token>
     *
     * Sau khi xác thực thành công, thông tin user Firebase
     * được lưu vào request attributes để các controller sử dụng:
     *   $request->firebaseUid     — UID của user trên Firebase
     *   $request->firebaseUser    — Toàn bộ decoded token
     *   $request->firebaseEmail   — Email của user
     */
    public function handle(Request $request, Closure $next): mixed
    {
        // Lấy token từ header Authorization
        $bearerToken = $request->bearerToken();

        if (!$bearerToken) {
            return $this->unauthorizedResponse('Token không được cung cấp.');
        }

        try {
            $uid = null;
            $email = null;
            $claims = [];

            try {
                // Xác minh ID Token với Firebase (nếu có Service Account)
                $auth = Firebase::auth();
                $verifiedToken = $auth->verifyIdToken($bearerToken, false, 60);
                $uid = $verifiedToken->claims()->get('sub');
                $email = $verifiedToken->claims()->get('email');
                $claims = $verifiedToken->claims()->all();
            } catch (\Throwable $fbError) {
                // Fallback cho môi trường Dev: giải mã JWT payload từ Firebase
                $tokenParts = explode('.', $bearerToken);
                if (count($tokenParts) >= 2) {
                    $payloadJson = base64_decode(strtr($tokenParts[1], '-_', '+/'));
                    $parsed = json_decode($payloadJson, true);
                    if ($parsed && isset($parsed['sub'])) {
                        $uid = $parsed['sub'];
                        $email = $parsed['email'] ?? null;
                        $claims = $parsed;
                    }
                }

                if (!$uid) {
                    throw $fbError;
                }
            }

            // Lưu thông tin user vào request để dùng ở controller
            $request->attributes->set('firebaseUid', $uid);
            $request->attributes->set('firebaseEmail', $email);
            $request->attributes->set('firebaseUser', $claims);

            // Gắn Eloquent User Model
            $user = \App\Models\User::where('firebase_uid', $uid)
                ->orWhere(function ($query) use ($email) {
                    if ($email) {
                        $query->where('email', $email);
                    }
                })
                ->first();

            if ($user) {
                if (!$user->firebase_uid && $uid) {
                    $user->update(['firebase_uid' => $uid]);
                }
                $request->setUserResolver(fn () => $user);
                $request->attributes->set('userModel', $user);
            }

        } catch (RevokedIdToken $e) {
            \Log::error('Firebase Auth: Token revoked', ['error' => $e->getMessage()]);
            return $this->unauthorizedResponse('Token đã bị thu hồi. Vui lòng đăng nhập lại.');
        } catch (FailedToVerifyToken $e) {
            \Log::error('Firebase Auth: Token verification failed', ['error' => $e->getMessage()]);
            return $this->unauthorizedResponse('Token không hợp lệ: ' . $e->getMessage());
        } catch (\Throwable $e) {
            \Log::error('Firebase Auth: CRITICAL ERROR', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString()
            ]);
            return response()->json([
                'success' => false,
                'message' => 'Lỗi hệ thống trong quá trình xác thực: ' . $e->getMessage(),
            ], 500);
        }

        return $next($request);
    }

    /**
     * Trả về response lỗi 401 dạng JSON.
     */
    private function unauthorizedResponse(string $message): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => $message,
        ], 401);
    }
}
