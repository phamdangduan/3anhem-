<?php

namespace App\Http\Controllers\General;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class BehaviorTrackingController extends Controller
{
    /**
     * Ghi nhận hành vi người dùng và tính điểm trực tiếp vào hệ thống
     */
    public function track(Request $request)
    {
        try {
            $validated = $request->validate([
                'user_id'      => 'required|uuid',
                'action_type'  => 'required|string', 
                'location_id'  => 'nullable|integer',
                'service_type' => 'nullable|string',
                'service_id'   => 'nullable|string',
                'post_id'      => 'nullable|string',
                'comment_text' => 'nullable|string',
                'dwell_time'   => 'nullable|numeric',
                'tags'         => 'nullable|array',
            ]);

            $action = $validated['action_type'];
            $baseScore = match ($action) {
                'view_service' => 15,
                'like_post'    => 8,
                'comment_post' => 10,
                'view_post'    => 5,
                default        => 1,
            };

            $dwellTimeBonus = ((float)($validated['dwell_time'] ?? 0)) / 5;
            $totalScore = $baseScore + $dwellTimeBonus;

            // Chuẩn hóa loại dịch vụ (hotel / tour)
            $rawType = strtolower($validated['service_type'] ?? '');
            $serviceType = 'tour';
            $hotelTypes = ['hotel', 'khách sạn', 'homestay', 'resort', 'villa', 'studio', 'apartment', 'căn hộ', 'chỗ ở'];
            foreach ($hotelTypes as $hType) {
                if (str_contains($rawType, $hType)) {
                    $serviceType = 'hotel';
                    break;
                }
            }

            // Xử lý location_id
            $locationId = $validated['location_id'] ?? null;
            if (!$locationId && !empty($validated['service_id'])) {
                $service = \App\Models\Service::find($validated['service_id']);
                if ($service) {
                    $locationId = $service->location_id;
                    if (in_array($service->type, ['hotel', 'homestay', 'resort'])) {
                        $serviceType = 'hotel';
                    }
                }
            }

            $tags = $validated['tags'] ?? [];

            // UPSERT vào bảng user_behaviors
            $existing = DB::table('user_behaviors')
                ->where('user_id', $validated['user_id'])
                ->where('location_id', $locationId)
                ->where('service_type', $serviceType)
                ->first();

            if ($existing) {
                DB::table('user_behaviors')
                    ->where('id', $existing->id)
                    ->update([
                        'score'       => $existing->score + $totalScore,
                        'tags'        => json_encode($tags),
                        'action_type' => $action,
                        'is_pending'  => true,
                        'updated_at'  => now()
                    ]);
            } else {
                DB::table('user_behaviors')->insert([
                    'user_id'      => $validated['user_id'],
                    'location_id'  => $locationId,
                    'action_type'  => $action,
                    'service_type' => $serviceType,
                    'score'        => $totalScore,
                    'tags'         => json_encode($tags),
                    'is_pending'   => true,
                    'created_at'   => now(),
                    'updated_at'   => now()
                ]);
            }

            // Tự động làm mới danh sách gợi ý khi có đủ điểm
            if ($locationId) {
                app(BehaviorDatabaseController::class)->processBulkRecommendations();
            }

            return response()->json(['success' => true]);
        } catch (\Exception $e) {
            Log::error('Behavior Tracking Error: ' . $e->getMessage());
            return response()->json(['success' => false, 'message' => $e->getMessage()], 500);
        }
    }
}
