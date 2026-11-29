import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { formatVnThousandsComma } from '../chat/chat.constants';
import {
  ProviderProfile,
  ProviderProfileDocument,
} from '../profile/schemas/provider-profile.schema';
import { Review, ReviewDocument } from '../review/schemas/review.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';

function formatDiffForHumans(dateValue: Date | string | null | undefined): string {
  if (!dateValue) return 'N/A';
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(date.getTime())) return 'N/A';

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec} giây trước`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} ngày trước`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} tháng trước`;
  return `${Math.floor(diffMonth / 12)} năm trước`;
}

@Injectable()
export class AdminDashboardService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Review.name) private readonly reviewModel: Model<ReviewDocument>,
  ) {}

  async getAdminDashboardStats(): Promise<Record<string, any>> {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const endOfLastMonth = new Date(startOfThisMonth.getTime() - 1);

    const [
      totalUsers,
      newUsersThisMonth,
      newUsersLastMonth,
      totalProviders,
      pendingProviders,
      totalServices,
      activeServices,
      pendingServices,
      totalBookings,
      newBookingsToday,
      bookingsThisMonth,
      revenueStatsAgg,
      revenueThisMonthAgg,
      revenueLastMonthAgg,
      reviewStatsAgg,
      recentBookingsDocs,
    ] = await Promise.all([
      this.userModel.countDocuments({}),
      this.userModel.countDocuments({ created_at: { $gte: startOfThisMonth } }),
      this.userModel.countDocuments({
        created_at: { $gte: startOfLastMonth, $lte: endOfLastMonth },
      }),
      this.userModel.countDocuments({ role: 'provider' }),
      this.providerProfileModel.countDocuments({ status: 'pending' }),
      this.serviceModel.countDocuments({ deleted_at: null }),
      this.serviceModel.countDocuments({ deleted_at: null, status: 'active' }),
      this.serviceModel.countDocuments({ deleted_at: null, status: 'pending_review' }),
      this.bookingModel.countDocuments({}),
      this.bookingModel.countDocuments({ created_at: { $gte: startOfToday } }),
      this.bookingModel.countDocuments({ created_at: { $gte: startOfThisMonth } }),
      this.bookingModel.aggregate([
        { $match: { payment_status: 'paid' } },
        { $group: { _id: null, total: { $sum: '$total_amount' } } },
      ]),
      this.bookingModel.aggregate([
        { $match: { payment_status: 'paid', created_at: { $gte: startOfThisMonth } } },
        { $group: { _id: null, total: { $sum: '$total_amount' } } },
      ]),
      this.bookingModel.aggregate([
        {
          $match: {
            payment_status: 'paid',
            created_at: { $gte: startOfLastMonth, $lte: endOfLastMonth },
          },
        },
        { $group: { _id: null, total: { $sum: '$total_amount' } } },
      ]),
      this.reviewModel.aggregate([
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            avg: { $avg: '$rating' },
          },
        },
      ]),
      this.bookingModel.find({}).sort({ created_at: -1, _id: -1 }).limit(5).lean(),
    ]);

    const userGrowth =
      newUsersLastMonth > 0
        ? Math.round(((newUsersThisMonth - newUsersLastMonth) / newUsersLastMonth) * 1000) / 10
        : newUsersThisMonth > 0
          ? 100
          : 0;

    const totalRevenue = Number(revenueStatsAgg[0]?.total ?? 0);
    const revenueThisMonth = Number(revenueThisMonthAgg[0]?.total ?? 0);
    const revenueLastMonth = Number(revenueLastMonthAgg[0]?.total ?? 0);
    const revenueGrowth =
      revenueLastMonth > 0
        ? Math.round(((revenueThisMonth - revenueLastMonth) / revenueLastMonth) * 1000) / 10
        : revenueThisMonth > 0
          ? 100
          : 0;

    const totalReviews = Number(reviewStatsAgg[0]?.count ?? 0);
    const rawAvgRating = Number(reviewStatsAgg[0]?.avg ?? 0);
    const avgRating = Math.round(rawAvgRating * 10) / 10;

    // 6-month revenue chart (matching Carbon::now()->subMonths($i), i=5..0)
    const revenueChart: Array<{ name: string; revenue: number; bookings: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1, 0, 0, 0, 0);
      const nextMonthStart = new Date(
        monthStart.getFullYear(),
        monthStart.getMonth() + 1,
        1,
        0,
        0,
        0,
        0,
      );
      const [mRevAgg, mBookCount] = await Promise.all([
        this.bookingModel.aggregate([
          {
            $match: {
              payment_status: 'paid',
              created_at: { $gte: monthStart, $lt: nextMonthStart },
            },
          },
          { $group: { _id: null, total: { $sum: '$total_amount' } } },
        ]),
        this.bookingModel.countDocuments({
          created_at: { $gte: monthStart, $lt: nextMonthStart },
        }),
      ]);

      const mRev = Number(mRevAgg[0]?.total ?? 0);
      revenueChart.push({
        name: `T${monthStart.getMonth() + 1}`,
        revenue: Math.round((mRev / 1_000_000) * 10) / 10,
        bookings: mBookCount,
      });
    }

    // Recent bookings hydration
    const recentUserIds = Array.from(
      new Set(recentBookingsDocs.map((b) => b.user_id).filter(Boolean)),
    );
    const recentServiceIds = Array.from(
      new Set(recentBookingsDocs.map((b) => b.service_id).filter(Boolean)),
    );
    const [recentUsers, recentServices] = await Promise.all([
      recentUserIds.length > 0
        ? this.userModel.find({ id: { $in: recentUserIds } }, { id: 1, display_name: 1, email: 1 }).lean()
        : [],
      recentServiceIds.length > 0
        ? this.serviceModel.find({ id: { $in: recentServiceIds } }, { id: 1, name: 1 }).lean()
        : [],
    ]);
    const recentUserMap = new Map(recentUsers.map((u) => [u.id, u]));
    const recentServiceMap = new Map(recentServices.map((s) => [s.id, s]));

    const recent_bookings = recentBookingsDocs.map((b) => {
      const user = recentUserMap.get(b.user_id);
      const svc = recentServiceMap.get(b.service_id);
      return {
        id: b.id,
        booking_code: b.booking_code ?? `BK-${String(b.id ?? '').slice(0, 4)}`,
        customer: user?.display_name ?? user?.email ?? 'N/A',
        service: svc?.name ?? 'N/A',
        amount: `${formatVnThousandsComma(Number(b.total_amount ?? 0))}₫`,
        status: b.status ?? 'pending',
        payment_status: b.payment_status ?? 'pending',
        date: formatDiffForHumans(b.created_at),
      };
    });

    // Revenue sources by service type (join bookings.payment_status = 'paid' with services)
    const paidByService = await this.bookingModel.aggregate([
      { $match: { payment_status: 'paid' } },
      { $group: { _id: '$service_id', total: { $sum: '$total_amount' } } },
    ]);

    const paidServiceIds = paidByService.map((row: any) => row._id).filter(Boolean);
    const paidServicesDocs =
      paidServiceIds.length > 0
        ? await this.serviceModel.find({ id: { $in: paidServiceIds } }, { id: 1, type: 1 }).lean()
        : [];
    const serviceTypeMap = new Map(paidServicesDocs.map((s) => [s.id, s.type]));

    const revenueByType = new Map<string, number>();
    let totalPaidRevenue = 0;

    for (const row of paidByService) {
      const svcType = serviceTypeMap.get(String(row._id));
      if (!svcType) continue;
      const amt = Number(row.total ?? 0);
      totalPaidRevenue += amt;
      revenueByType.set(svcType, (revenueByType.get(svcType) ?? 0) + amt);
    }

    const revenue_sources =
      revenueByType.size > 0
        ? Array.from(revenueByType.entries()).map(([type, total]) => ({
            label: this.getTypeLabel(type),
            value: totalPaidRevenue > 0 ? `${Math.round((total / totalPaidRevenue) * 100)}%` : '0%',
            color: this.getTypeColor(type),
          }))
        : [
            { label: 'Tours & Trải nghiệm', value: '0%', color: 'bg-sky-500' },
            { label: 'Khách sạn & Resort', value: '0%', color: 'bg-emerald-500' },
            { label: 'Dịch vụ di chuyển', value: '0%', color: 'bg-amber-500' },
          ];

    return {
      success: true,
      data: {
        stats: {
          total_users: totalUsers,
          user_growth: userGrowth,
          total_providers: totalProviders,
          pending_providers: pendingProviders,
          total_revenue: totalRevenue,
          revenue_growth: revenueGrowth,
          total_bookings: totalBookings,
          new_bookings_today: newBookingsToday,
          bookings_this_month: bookingsThisMonth,
          total_services: totalServices,
          active_services: activeServices,
          pending_services: pendingServices,
          total_reviews: totalReviews,
          avg_rating: avgRating,
        },
        revenue_chart: revenueChart,
        recent_bookings,
        revenue_sources,
      },
    };
  }

  async getProviderDashboardStats(userId: string): Promise<Record<string, any>> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      return {
        success: true,
        data: {
          has_profile: false,
          active_services: 0,
          total_bookings: 0,
          pending_bookings: 0,
          revenue: 0,
          avg_rating: 0,
          total_reviews: 0,
        },
      };
    }

    const providerServices = await this.serviceModel
      .find({ provider_id: provider.id, deleted_at: null }, { id: 1, status: 1 })
      .lean();
    const serviceIds = providerServices.map((s) => s.id);
    const activeServices = providerServices.filter((s) => s.status === 'active').length;

    const [totalBookings, pendingBookings, revenueAgg, reviewStatsAgg] = await Promise.all([
      this.bookingModel.countDocuments({ provider_id: provider.id }),
      this.bookingModel.countDocuments({ provider_id: provider.id, status: 'pending' }),
      this.bookingModel.aggregate([
        {
          $match: {
            provider_id: provider.id,
            status: { $in: ['confirmed', 'completed'] },
          },
        },
        { $group: { _id: null, total: { $sum: '$total_amount' } } },
      ]),
      serviceIds.length > 0
        ? this.reviewModel.aggregate([
            { $match: { service_id: { $in: serviceIds } } },
            { $group: { _id: null, count: { $sum: 1 }, avg: { $avg: '$rating' } } },
          ])
        : Promise.resolve([]),
    ]);

    const revenue = Number(revenueAgg[0]?.total ?? 0);
    const totalReviews = Number(reviewStatsAgg[0]?.count ?? 0);
    const rawAvg = Number(reviewStatsAgg[0]?.avg ?? 0);

    return {
      success: true,
      data: {
        has_profile: true,
        provider_id: provider.id,
        business_name: provider.business_name,
        provider_status: provider.status,
        active_services: activeServices,
        total_bookings: totalBookings,
        pending_bookings: pendingBookings,
        revenue,
        avg_rating: Math.round(rawAvg * 10) / 10,
        total_reviews: totalReviews,
      },
    };
  }

  private getTypeLabel(type: string | null | undefined): string {
    switch (type) {
      case 'tour':
        return 'Tours & Trải nghiệm';
      case 'hotel':
        return 'Khách sạn & Resort';
      case 'homestay':
        return 'Homestay';
      case 'vehicle':
        return 'Dịch vụ di chuyển';
      default:
        return 'Khác';
    }
  }

  private getTypeColor(type: string | null | undefined): string {
    switch (type) {
      case 'tour':
        return 'bg-sky-500';
      case 'hotel':
        return 'bg-emerald-500';
      case 'homestay':
        return 'bg-indigo-500';
      case 'vehicle':
        return 'bg-amber-500';
      default:
        return 'bg-gray-500';
    }
  }
}
