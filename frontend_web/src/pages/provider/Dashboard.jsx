import React, { useEffect } from 'react';
import {
    CalendarCheck, Bell, Wallet, Star, Plus, Package, ArrowRight, RotateCw
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useProviderData } from '../../contexts/ProviderDataContext';
import DashboardSkeleton from '../../components/common/DashboardSkeleton';

const ProviderDashboard = () => {
    const { stats, fetchStats, loadingStates } = useProviderData();
    const loading = loadingStates.stats;
    const navigate = useNavigate();

    useEffect(() => {
        if (stats) return;
        fetchStats();
    }, [fetchStats, stats]);

    if (loading || !stats) {
        return <DashboardSkeleton />;
    }

    const statCards = [
        {
            label: 'Dịch vụ hoạt động',
            value: Number(stats?.active_services || 0).toLocaleString('vi-VN'),
            tone: 'bg-sky-50 text-[#0284C7] ring-1 ring-sky-200/70',
            icon: Package,
            onClick: () => navigate('/provider/services')
        },
        {
            label: 'Tổng đặt chỗ',
            value: Number(stats?.total_bookings || 0).toLocaleString('vi-VN'),
            tone: 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/70',
            icon: CalendarCheck,
            onClick: () => navigate('/provider/bookings')
        },
        {
            label: 'Chờ xác nhận',
            value: Number(stats?.pending_bookings || 0).toLocaleString('vi-VN'),
            tone: 'bg-amber-50 text-amber-600 ring-1 ring-amber-200/70',
            icon: Bell,
            onClick: () => navigate('/provider/bookings')
        },
        {
            label: 'Doanh thu (VNĐ)',
            value: Number(stats?.revenue || 0).toLocaleString('vi-VN'),
            tone: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70',
            icon: Wallet,
            onClick: () => navigate('/provider/wallet')
        },
    ];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-extrabold text-slate-900 text-balance">Bảng điều khiển</h1>
                    <p className="text-slate-500 text-sm mt-1 text-pretty">
                        Chào mừng <span className="text-[#0C4A6E] font-bold">{stats?.business_name || 'Nhà cung cấp'}</span>, theo dõi hiệu suất kinh doanh của bạn tại đây.
                    </p>
                </div>
                <div className="flex items-center gap-2.5 self-start sm:self-auto">
                    <button
                        type="button"
                        aria-label="Làm mới thống kê"
                        onClick={() => fetchStats(true)}
                        className="size-10 flex items-center justify-center bg-white border border-slate-200 text-slate-600 hover:text-[#0284C7] hover:border-sky-300 rounded-xl transition-colors"
                    >
                        <RotateCw size={17} />
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/provider/services')}
                        className="inline-flex items-center gap-2 px-4 h-10 bg-[#0C4A6E] hover:bg-[#0284C7] text-white rounded-xl text-sm font-semibold transition-colors"
                    >
                        <Plus size={17} />
                        <span>Thêm dịch vụ</span>
                    </button>
                </div>
            </div>

            {/* Stats cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
                {statCards.map((stat, idx) => {
                    const Icon = stat.icon;
                    return (
                        <button
                            type="button"
                            key={idx}
                            onClick={stat.onClick}
                            className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs hover:border-sky-300 transition-colors text-left group"
                        >
                            <div className="flex items-center justify-between mb-4">
                                <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${stat.tone}`}>
                                    <Icon size={20} strokeWidth={2} />
                                </div>
                                <ArrowRight size={16} className="text-slate-300 group-hover:text-[#0284C7] group-hover:translate-x-0.5 transition-all" />
                            </div>
                            <p className="text-2xl font-extrabold text-slate-900 tabular-nums leading-tight">{stat.value}</p>
                            <p className="text-xs font-semibold text-slate-500 mt-1">{stat.label}</p>
                        </button>
                    );
                })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Rating Summary */}
                <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                        <div>
                            <h2 className="text-lg font-extrabold text-slate-900">Tổng quan đánh giá</h2>
                            <p className="text-slate-500 text-xs font-medium mt-0.5">Điểm đánh giá từ khách hàng đã trải nghiệm</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate('/provider/reviews')}
                            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 h-9 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold hover:bg-sky-50 hover:text-[#0C4A6E] transition-colors"
                        >
                            <span>Xem tất cả</span>
                            <ArrowRight size={14} />
                        </button>
                    </div>

                    {stats?.total_reviews > 0 ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-8 py-2">
                            <div className="text-center shrink-0 sm:pr-6 sm:border-r border-slate-100">
                                <div className="text-5xl font-black text-[#0C4A6E] tabular-nums">{stats?.avg_rating || '—'}</div>
                                <div className="flex items-center justify-center gap-1 mt-2">
                                    {[1, 2, 3, 4, 5].map(i => (
                                        <Star key={i} size={16} className={i <= Math.round(stats?.avg_rating || 0) ? 'text-amber-400 fill-amber-400' : 'text-slate-200'} />
                                    ))}
                                </div>
                                <p className="text-xs text-slate-500 font-semibold mt-2 tabular-nums">
                                    {stats?.total_reviews || 0} đánh giá
                                </p>
                            </div>
                            <div className="flex-1 space-y-2.5">
                                {[5, 4, 3, 2, 1].map(star => (
                                    <div key={star} className="flex items-center gap-3">
                                        <span className="text-xs font-semibold text-slate-500 w-3 tabular-nums">{star}</span>
                                        <Star size={12} className="text-amber-400 fill-amber-400 shrink-0" />
                                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-amber-400 rounded-full"
                                                style={{ width: star === Math.round(stats?.avg_rating || 0) ? '60%' : `${Math.max(10, (6 - star) * 10)}%` }}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-10 border border-dashed border-slate-200 rounded-2xl text-center px-4">
                            <Star size={32} className="text-slate-300 mb-3" />
                            <p className="text-slate-700 font-bold text-sm">Chưa có đánh giá nào</p>
                            <p className="text-slate-500 text-xs mt-1">Đánh giá sẽ hiển thị sau khi khách hàng hoàn thành dịch vụ.</p>
                        </div>
                    )}
                </div>

                {/* Quick Actions */}
                <div className="bg-[#0C4A6E] rounded-2xl p-6 text-white flex flex-col justify-between">
                    <div>
                        <h3 className="text-lg font-extrabold mb-1.5">Thao tác nhanh</h3>
                        <p className="text-sky-100/80 text-sm mb-6 leading-relaxed text-pretty">
                            Quản lý dịch vụ, xác nhận đặt chỗ và phản hồi đánh giá khách hàng.
                        </p>
                    </div>
                    <div className="space-y-2.5">
                        <button
                            type="button"
                            onClick={() => navigate('/provider/bookings')}
                            className="w-full h-11 px-4 bg-white text-[#0C4A6E] hover:bg-sky-50 rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2"
                        >
                            <CalendarCheck size={17} />
                            <span>Quản lý đặt chỗ</span>
                            {stats?.pending_bookings > 0 && (
                                <span className="bg-amber-400 text-slate-900 text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular-nums">
                                    {stats.pending_bookings}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/provider/services')}
                            className="w-full h-10 px-4 bg-white/10 hover:bg-white/20 rounded-xl text-sm font-semibold transition-colors border border-white/15 flex items-center justify-center gap-2"
                        >
                            <Plus size={16} />
                            <span>Thêm dịch vụ mới</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/provider/reviews')}
                            className="w-full h-10 px-4 bg-white/10 hover:bg-white/20 rounded-xl text-sm font-semibold transition-colors border border-white/15 flex items-center justify-center gap-2"
                        >
                            <Star size={16} />
                            <span>Xem đánh giá ({stats?.total_reviews || 0})</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ProviderDashboard;
