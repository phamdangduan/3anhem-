<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use App\Models\Booking;
use App\Models\AutomationLog;
use App\Http\Controllers\General\BehaviorDatabaseController;
use Illuminate\Support\Facades\Log;

class RunSystemAutomation extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'automation:process';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Chạy quy trình tự động hóa hệ thống: phục hồi đơn, nhắc nhở đánh giá, cập nhật gợi ý';

    /**
     * Execute the console command.
     */
    public function handle()
    {
        $this->info('Đang chạy quy trình tự động hóa...');

        // 1. Phục hồi đơn đặt phòng bỏ dở (Pending > 1 giờ)
        $abandonedThreshold = now()->subHours(1);
        $abandonedBookings = Booking::with(['user', 'service'])
            ->where('payment_status', 'pending')
            ->where('created_at', '<=', $abandonedThreshold)
            ->whereNull('last_reminded_at')
            ->limit(50)
            ->get();

        $recoveredCount = 0;
        foreach ($abandonedBookings as $booking) {
            AutomationLog::create([
                'user_id'       => $booking->user_id,
                'email'         => $booking->contact_email ?? $booking->user->email ?? 'customer@example.com',
                'display_name'  => $booking->contact_name ?? $booking->user->display_name ?? 'Khách hàng',
                'campaign_type' => 'abandoned_booking',
                'service_name'  => $booking->service->name ?? 'Dịch vụ',
                'status'        => 'sent',
                'metadata'      => [
                    'booking_id'   => $booking->id,
                    'booking_code' => $booking->booking_code,
                    'total_amount' => $booking->total_amount,
                ]
            ]);

            $booking->update(['last_reminded_at' => now()]);
            $recoveredCount++;
        }

        $this->info("Đã xử lý {$recoveredCount} đơn đặt phòng bỏ dở.");

        // 2. Nhắc nhở đánh giá sau chuyến đi (Completed chưa gửi nhắc)
        $completedBookings = Booking::with(['user', 'service'])
            ->where('status', 'completed')
            ->whereNull('review_requested_at')
            ->limit(50)
            ->get();

        $reviewRequestsCount = 0;
        foreach ($completedBookings as $booking) {
            AutomationLog::create([
                'user_id'       => $booking->user_id,
                'email'         => $booking->contact_email ?? $booking->user->email ?? 'customer@example.com',
                'display_name'  => $booking->contact_name ?? $booking->user->display_name ?? 'Khách hàng',
                'campaign_type' => 'post_trip_review',
                'service_name'  => $booking->service->name ?? 'Dịch vụ',
                'status'        => 'sent',
                'metadata'      => [
                    'booking_id'   => $booking->id,
                    'booking_code' => $booking->booking_code,
                ]
            ]);

            $booking->update(['review_requested_at' => now()]);
            $reviewRequestsCount++;
        }

        $this->info("Đã xử lý {$reviewRequestsCount} yêu cầu đánh giá sau chuyến đi.");

        // 3. Cập nhật gợi ý hành vi thông minh (Behavior Recommendations)
        try {
            $controller = app(BehaviorDatabaseController::class);
            $recResponse = $controller->processBulkRecommendations();
            $this->info('Đã cập nhật hệ thống gợi ý hành vi.');
        } catch (\Throwable $e) {
            Log::warning('Automation recommendations process failed: ' . $e->getMessage());
        }

        $this->info('Hoàn tất quy trình tự động hóa thành công!');
        return Command::SUCCESS;
    }
}
