<?php

namespace App\Http\Controllers\General;

use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\SystemHoliday;
use App\Models\Service;
use App\Models\ProviderProfile;
use App\Models\Coupon;
use App\Events\BookingStatusUpdated;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Carbon\Carbon;

class BookingController extends Controller
{


    /**
     * Tạo đơn đặt chỗ mới (Tourist)
     * POST /api/bookings
     */
    public function store(Request $request)
    {
        $request->validate([
            'service_id'   => 'required|uuid|exists:services,id',
            'check_in_date' => 'required|date|after_or_equal:today',
            'check_out_date' => 'nullable|date|after_or_equal:check_in_date',
            'num_adults'  => 'required|integer|min:1|max:50',
            'num_children' => 'nullable|integer|min:0|max:20',
            'contact_name'  => 'required|string|max:255',
            'contact_email' => 'required|email|max:255',
            'contact_phone' => 'required|string|max:20',
            'special_requests' => 'nullable|string|max:1000',
            'coupon_code'  => 'nullable|string|max:50',
            'payment_method' => 'required|in:momo,vnpay,banking,sepay,wallet',
            'room_type_id' => 'nullable|uuid|exists:hotel_room_types,id',
        ]);

        try {
            $service = Service::with('provider')->findOrFail($request->service_id);

            // ===== KIỂM TRA NGÀY LỄ HỆ THỐNG =====
            // Ngày đặt có nằm trong System Holiday bị chặn không?
            $checkInDate = $request->check_in_date;
            $blockedHoliday = SystemHoliday::where('date', $checkInDate)
                ->where('is_block_booking', true)
                ->first();

            if ($blockedHoliday) {
                return response()->json([
                    'success' => false,
                    'message' => "Ngày {$blockedHoliday->date->format('d/m/Y')} là \"{$blockedHoliday->name}\" ({$blockedHoliday->type_label}). Dịch vụ tạm ngừng nhận đặt vào ngày này.",
                    'holiday' => [
                        'name'        => $blockedHoliday->name,
                        'type'        => $blockedHoliday->type,
                        'description' => $blockedHoliday->description,
                    ],
                ], 422);
            }

            // Tính giá dựa trên loại phòng (nếu là khách sạn/homestay) hoặc dịch vụ chung

            $basePrice = $service->base_price ?? $service->price ?? 0;
            $roomType = null;

            if ($request->room_type_id) {
                $roomType = \App\Models\HotelRoomType::where('service_id', $service->id)->findOrFail($request->room_type_id);
                $basePrice = $roomType->base_price;
            }

            $adultCount = (int) $request->num_adults;
            $childCount = (int) ($request->num_children ?? 0);

            // Tính subtotal
            if (in_array($service->type, ['hotel', 'homestay'])) {
                // Với khách sạn/homestay: Tính theo đêm (giá phòng)
                $checkIn = new \DateTime($request->check_in_date);
                $checkOut = new \DateTime($request->check_out_date ?? $request->check_in_date);
                $nights = $checkIn->diff($checkOut)->days;
                if ($nights < 1) $nights = 1;
                
                $subtotal = $basePrice * $nights;
            } else {
                // Với tour/xe/khác: Tính theo số người
                $subtotal = $basePrice * $adultCount + ($basePrice * 0.5 * $childCount);
            }

            // Kiểm tra & áp dụng coupon
            $discountAmount = 0;
            $appliedCoupon = null;
            if ($request->coupon_code) {
                $coupon = Coupon::where('code', $request->coupon_code)->first();

                if ($coupon && 
                    (!$coupon->valid_until || $coupon->valid_until > now()) && 
                    (!$coupon->valid_from || $coupon->valid_from <= now()) &&
                    (!$coupon->usage_limit || $coupon->used_count < $coupon->usage_limit) &&
                    $subtotal >= $coupon->min_order_amount
                ) {
                    $isAllowed = true;
                    if (!$coupon->is_public) {
                        $pivot = $request->user->coupons()->where('coupon_id', $coupon->id)->first();
                        if (!$pivot || $pivot->pivot->is_used) {
                            $isAllowed = false;
                        }
                    }

                    if ($isAllowed) {
                        $coupon->increment('used_count');
                        $appliedCoupon = $coupon;
                        
                        if (!$coupon->is_public) {
                            $request->user->coupons()->updateExistingPivot($coupon->id, [
                                'is_used' => true,
                                'used_at' => now()
                            ]);
                        }

                        if ($coupon->type === 'percent') {
                            $discountAmount = (int) ($subtotal * $coupon->discount_value / 100);
                            if ($coupon->max_discount && $discountAmount > $coupon->max_discount) {
                                $discountAmount = (int) $coupon->max_discount;
                            }
                        } else {
                            $discountAmount = (int) $coupon->discount_value;
                        }
                    }
                }
            }

            $totalAmount = max(0, $subtotal - $discountAmount);

            // Tạo booking
            $booking = DB::transaction(function () use ($request, $service, $adultCount, $childCount, $subtotal, $discountAmount, $totalAmount, $appliedCoupon, $basePrice) {
                
                // --- PHÂN TÁCH LOGIC QUẢN LÝ KHO/SLOT ---
                
                if (in_array($service->type, ['hotel', 'homestay'])) {
                    // 1. LOGIC CHO CHỖ Ở: Trừ trực tiếp vào inventory của HotelRoomType
                    if (!$request->room_type_id) {
                        throw new \Exception("Vui lòng chọn loại phòng.");
                    }

                    $roomType = \App\Models\HotelRoomType::lockForUpdate()->find($request->room_type_id);
                    
                    if (!$roomType || $roomType->inventory <= 0) {
                        throw new \Exception("Xin lỗi, loại phòng này đã hết chỗ.");
                    }

                    // Trừ 1 vào inventory (mỗi booking chỗ ở tính là 1 phòng)
                    $roomType->decrement('inventory');
                    
                } else {
                    // 2. LOGIC CHO TOUR/KHÁC: Dùng bảng service_availability quản lý theo ngày
                    $checkIn = Carbon::parse($request->check_in_date);
                    $date = $checkIn->toDateString();
                    
                    $requiredSlots = $adultCount + $childCount;

                    $availability = \App\Models\ServiceAvailability::lockForUpdate()->firstOrCreate(
                        [
                            'service_id' => $service->id,
                            'available_date' => $date
                        ],
                        [
                            'total_slots' => $service->max_guests ?? 10,
                            'booked_slots' => 0,
                            'is_blocked' => false
                        ]
                    );

                    if ($availability->is_blocked) {
                        throw new \Exception("Dịch vụ đã bị chặn vào ngày " . $date);
                    }

                    if (($availability->booked_slots + $requiredSlots) > $availability->total_slots) {
                        throw new \Exception("Xin lỗi, tour đã hết chỗ vào ngày " . $date);
                    }

                    $availability->increment('booked_slots', $requiredSlots);
                }

                $booking = Booking::create([
                    'booking_code' => 'BK-' . strtoupper(Str::random(6)) . '-' . date('ymd'),
                    'user_id' => $request->user->id,
                    'service_id' => $service->id,
                    'room_type_id' => $request->room_type_id,
                    'provider_id' => $service->provider_id,
                    'check_in_date' => $request->check_in_date,
                    'check_out_date' => $request->check_out_date,
                    'num_adults' => $adultCount,
                    'num_children' => $childCount,
                    'contact_name' => $request->contact_name,
                    'contact_email' => $request->contact_email,
                    'contact_phone' => $request->contact_phone,
                    'special_requests' => $request->special_requests,
                    'coupon_id' => $appliedCoupon?->id,
                    'coupon_code' => $appliedCoupon?->code,
                    'discount_amount' => $discountAmount,
                    'unit_price' => $basePrice,
                    'subtotal' => $subtotal,
                    'total_amount' => $totalAmount,
                    'payment_method' => $request->payment_method,
                    'payment_status' => 'pending',
                    'status' => 'pending',
                ]);

                return $booking;
            });

            $booking->loadMissing(['service.provider.user', 'service.location', 'service.media', 'roomType', 'user']);
            try {
                broadcast(new BookingStatusUpdated($booking, 'created', 'Có đơn đặt chỗ mới!'));
            } catch (\Throwable $be) {
                Log::warning('Broadcast failed on booking creation: ' . $be->getMessage());
            }

            $booking->load(['service:id,name,slug,type,base_price', 'user:id,display_name,email', 'roomType']);

            return response()->json([
                'success' => true,
                'message' => 'Đặt chỗ thành công! Vui lòng hoàn tất thanh toán.',
                'data' => $booking
            ], 201);

        } catch (\Throwable $e) {
            Log::error('Booking store error: ' . $e->getMessage(), [
                'trace' => $e->getTraceAsString()
            ]);
            return response()->json([
                'success' => false,
                'message' => 'Lỗi khi tạo đơn đặt chỗ: ' . $e->getMessage()
            ], 500);
        }
    }
    /**
     * Lấy thông tin chi tiết một đơn đặt chỗ
     * GET /api/bookings/{id}
     */
    public function show(Request $request, $id)
    {
        try {
            // Lấy User từ Request (Firebase Auth đã gán vào)
            $user = $request->user();
            if (!$user) {
                return response()->json(['success' => false, 'message' => 'Bạn chưa đăng nhập.'], 401);
            }

            $booking = Booking::with(['service.provider', 'service.media', 'service.roomTypes'])
                ->where('id', $id)
                ->first();

            if (!$booking) {
                return response()->json(['success' => false, 'message' => 'Không tìm thấy đơn hàng này trên hệ thống.'], 404);
            }

            // Kiểm tra quyền sở hữu
            if ($booking->user_id !== $user->id) {
                return response()->json(['success' => false, 'message' => 'Bạn không có quyền xem đơn hàng này.'], 403);
            }

            return response()->json([
                'success' => true,
                'data' => $booking
            ]);

        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => 'Lỗi hệ thống: ' . $e->getMessage()
            ], 500);
        }
    }

    /**
     * Lấy danh sách đặt chỗ của user hiện tại
     * GET /api/user/bookings
     */
    public function myBookings(Request $request)
    {
        $userId = $request->user->id;

        $bookings = Booking::with(['service.media', 'roomType', 'provider.user'])
            ->where('user_id', $userId)
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($bk) {
                return [
                    'id' => $bk->id,
                    'booking_code' => $bk->booking_code,
                    'service' => $bk->service ? [
                        'id'   => $bk->service->id,
                        'name' => $bk->service->name,
                        'slug' => $bk->service->slug,
                        'type' => $bk->service->type,
                        'price' => $bk->service->base_price,
                        'image' => (count($bk->service->media) > 0) ? $bk->service->media[0]->url : null,
                    ] : null,
                    'room_type' => $bk->roomType ? [
                        'id'   => $bk->roomType->id,
                        'name' => $bk->roomType->name,
                        'rank' => $bk->roomType->rank,
                    ] : null,
                    'check_in_date' => $bk->check_in_date,
                    'check_out_date' => $bk->check_out_date,
                    'num_adults' => $bk->num_adults,
                    'num_children' => $bk->num_children,
                    'total_amount' => $bk->total_amount,
                    'contact_name' => $bk->contact_name,
                    'contact_phone' => $bk->contact_phone,
                    'payment_method' => $bk->payment_method,
                    'payment_status' => $bk->payment_status,
                    'status' => $bk->status,
                    'tourist_check_in_at' => $bk->tourist_check_in_at,
                    'is_checked_in' => (bool)$bk->is_checked_in,
                    'checked_in_at' => $bk->checked_in_at,
                    'checked_out_at' => $bk->checked_out_at,
                    'provider' => $bk->provider ? [
                        'id' => $bk->provider->id,
                        'business_name' => $bk->provider->business_name,
                        'avatar_url' => $bk->provider->user?->avatar_url,
                        'user_id' => $bk->provider->user_id
                    ] : null,
                    'created_at' => $bk->created_at?->toISOString(),
                ];
            });

        return response()->json([
            'success' => true,
            'data' => $bookings
        ]);
    }

    /**
     * Hủy đơn đặt chỗ (Tourist)
     * POST /api/user/bookings/{id}/cancel
     */
    public function cancel(Request $request, $id)
    {
        $userId = $request->user->id;
        $booking = Booking::with('service')->where('id', $id)->where('user_id', $userId)->firstOrFail();

        if ($booking->status !== 'pending') {
            return response()->json([
                'success' => false,
                'message' => 'Chỉ có thể hủy đơn đặt chỗ đang ở trạng thái chờ xử lý.'
            ], 400);
        }

        try {
            DB::transaction(function () use ($booking, $request) {
                // 1. Hoàn trả lại slots/inventory
                if (in_array($booking->service->type, ['hotel', 'homestay'])) {
                    if ($booking->room_type_id) {
                        $roomType = \App\Models\HotelRoomType::find($booking->room_type_id);
                        if ($roomType) {
                            $roomType->increment('inventory');
                        }
                    }
                } else {
                    $date = $booking->check_in_date->toDateString();
                    $requiredSlots = $booking->num_adults + $booking->num_children;
                    
                    $availability = \App\Models\ServiceAvailability::where('service_id', $booking->service_id)
                        ->where('available_date', $date)
                        ->first();
                    
                    if ($availability) {
                        $availability->decrement('booked_slots', $requiredSlots);
                    }
                }

                // 2. Cập nhật trạng thái booking
                $booking->update([
                    'status' => 'cancelled',
                    'cancelled_at' => now(),
                    'cancel_reason' => $request->cancel_reason ?? 'Người dùng yêu cầu hủy'
                ]);
            });

            $booking->loadMissing(['service.provider.user', 'service.location', 'service.media', 'roomType', 'user']);
            broadcast(new BookingStatusUpdated($booking, 'cancelled', 'Đơn đặt chỗ đã bị hủy.'));

            return response()->json([
                'success' => true,
                'message' => 'Đã hủy đơn đặt chỗ thành công và hoàn trả chỗ trống.'
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Lỗi khi hủy đơn: ' . $e->getMessage()
            ], 500);
        }
    }

    
    /**
     * Check-in (Tourist nhấn nút yêu cầu)
     * POST /api/user/bookings/{id}/check-in
     */
    public function checkIn(Request $request, $id, \App\Services\ChatService $chatService)
    {
        $userId = $request->user->id;
        $booking = Booking::where('id', $id)->where('user_id', $userId)->firstOrFail();

        // Kiểm tra đơn hàng đã được thanh toán chưa (full hoặc cọc)
        $isFullyPaid = $booking->payment_status === 'paid';
        $isDepositPaid = $booking->payment_type === 'deposit_30' && $booking->deposit_paid_at !== null;

        if (!$isFullyPaid && !$isDepositPaid) {
            return response()->json(['success' => false, 'message' => 'Đơn hàng chưa được thanh toán, không thể check-in.'], 400);
        }

        // Kiểm tra trạng thái đơn hàng phải là 'confirmed' (Provider đã xác nhận)
        if ($booking->status !== 'confirmed') {
            return response()->json([
                'success' => false,
                'message' => 'Đơn hàng phải được nhà cung cấp xác nhận trước khi check-in. Trạng thái hiện tại: ' . $booking->status
            ], 400);
        }

        // Kiểm tra ngày check-in: chỉ được check-in từ ngày đặt trở đi
        $today = Carbon::today();
        $checkInDate = Carbon::parse($booking->check_in_date);
        if ($today->lt($checkInDate)) {
            return response()->json([
                'success' => false,
                'message' => 'Chưa đến ngày nhận dịch vụ. Ngày check-in là: ' . $checkInDate->format('d/m/Y') . '.'
            ], 400);
        }

        if ($booking->tourist_check_in_at) {
            return response()->json(['success' => false, 'message' => 'Bạn đã gửi yêu cầu check-in rồi.'], 400);
        }

        $booking->update([
            'tourist_check_in_at' => now(),
            // Chúng ta chưa cập nhật status chính thức sang 'ongoing' cho đến khi provider xác nhận
        ]);

        $chatService->sendCheckInRequestMessage($booking);

        $booking->loadMissing(['service.provider.user', 'service.location', 'service.media', 'roomType', 'user']);
        broadcast(new BookingStatusUpdated($booking, 'checkin_requested', 'Khách hàng vừa gửi yêu cầu Check-in!'));

        return response()->json([
            'success' => true,
            'message' => 'Đã gửi yêu cầu check-in! Vui lòng chờ nhà cung cấp xác nhận.',
            'data' => $booking
        ]);
    }

    /**
     * Hoàn tác Check-in (Tourist nhấn nút hủy yêu cầu nếu nhầm)
     * POST /api/user/bookings/{id}/undo-check-in
     */
    public function undoCheckIn(Request $request, $id, \App\Services\ChatService $chatService)
    {
        $userId = $request->user->id;
        $booking = Booking::where('id', $id)->where('user_id', $userId)->firstOrFail();

        if ($booking->is_checked_in) {
            return response()->json(['success' => false, 'message' => 'Nhà cung cấp đã xác nhận, không thể hoàn tác.'], 400);
        }

        if (!$booking->tourist_check_in_at) {
            return response()->json(['success' => false, 'message' => 'Bạn chưa thực hiện check-in.'], 400);
        }

        $booking->update([
            'tourist_check_in_at' => null,
        ]);

        $chatService->sendUndoCheckInMessage($booking);

        $booking->loadMissing(['service.provider.user', 'service.location', 'service.media', 'roomType', 'user']);
        broadcast(new BookingStatusUpdated($booking, 'checkin_undone', 'Khách hàng vừa hủy yêu cầu Check-in.'));

        return response()->json([
            'success' => true,
            'message' => 'Đã hoàn tác yêu cầu check-in.',
            'data' => $booking
        ]);
    }

    /**
     * Check-out (Tourist)
     * POST /api/user/bookings/{id}/check-out
     */
    public function checkOut(Request $request, $id, \App\Services\ChatService $chatService)
    {
        $userId = $request->user->id;
        $booking = Booking::with('service')->where('id', $id)->where('user_id', $userId)->firstOrFail();

        if (!$booking->is_checked_in) {
            return response()->json(['success' => false, 'message' => 'Bạn chưa được xác nhận check-in, không thể check-out.'], 400);
        }

        if ($booking->checked_out_at) {
            return response()->json(['success' => false, 'message' => 'Bạn đã check-out rồi.'], 400);
        }

        // Kiểm tra ngày check-out cho dịch vụ lưu trú nhiều đêm (hotel/homestay)
        // Tour 1 ngày hoặc không có check_out_date thì được phép check-out ngay
        $today = Carbon::today();
        if ($booking->check_out_date && in_array($booking->service?->type, ['hotel', 'homestay'])) {
            $checkOutDate = Carbon::parse($booking->check_out_date);
            if ($today->lt($checkOutDate)) {
                return response()->json([
                    'success' => false,
                    'message' => 'Chưa đến ngày trả phòng. Ngày check-out là: ' . $checkOutDate->format('d/m/Y') . '. Nếu muốn trả sớm, vui lòng liên hệ nhà cung cấp.'
                ], 400);
            }
        }

        $booking->update([
            'checked_out_at' => now(),
            'status' => 'completed' // Chuyển sang trạng thái hoàn thành
        ]);

        $chatService->sendCheckOutMessage($booking);

        $booking->loadMissing(['service.provider.user', 'service.location', 'service.media', 'roomType', 'user']);
        broadcast(new BookingStatusUpdated($booking, 'checked_out', 'Khách hàng đã Check-out.'));

        return response()->json([
            'success' => true,
            'message' => 'Check-out thành công! Hy vọng bạn hài lòng với dịch vụ.',
            'data' => $booking
        ]);
    }

    /**
     * Lấy lịch sử booking theo User ID (Dành riêng cho n8n)
     */
    public function myBookingsByUserId($userId)
    {
        // Kiểm tra UUID hợp lệ để tránh lỗi SQLSTATE[22P02] với PostgreSQL
        if (!\Illuminate\Support\Str::isUuid($userId)) {
            return response()->json([
                'success' => false,
                'message' => 'Invalid User ID format. Expected UUID, got: ' . $userId
            ], 400);
        }

        $bookings = Booking::with(['service.media'])
            ->where('user_id', $userId)
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json([
            'success' => true,
            'data' => $bookings
        ]);
    }

    /**
     * Lấy thông tin chi tiết đơn hàng qua mã code (Dành cho link trong chat)
     */
    public function getByCode(Request $request, $code)
    {
        $userId = $request->user->id;
        $booking = Booking::with(['service.media', 'service.location', 'provider.user', 'roomType'])
            ->where('booking_code', $code)
            ->where('user_id', $userId)
            ->first();

        if (!$booking) {
            return response()->json([
                'success' => false,
                'message' => 'Không tìm thấy đơn đặt chỗ này.'
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $booking
        ]);
    }
}
