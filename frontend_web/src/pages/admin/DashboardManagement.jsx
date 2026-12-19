import React, { useState, useEffect } from 'react';
import {
    Users,
    Briefcase,
    Compass,
    BarChart3,
    TrendingUp,
    TrendingDown,
    Clock,
    RotateCw,
    Star
} from 'lucide-react';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer
} from 'recharts';
import AdminMetricCard from '../../components/admin/AdminMetricCard';
import AdminTable from '../../components/admin/AdminTable';
import { useAdminData } from '../../contexts/AdminDataContext';
import { useAuth } from '../../contexts/AuthContext';
import DashboardSkeleton from '../../components/common/DashboardSkeleton';

const DashboardManagement = () => {
    const auth = useAuth();
    const currentUser = auth ? auth.currentUser : null;
    const { stats: dashboardData, fetchStats, loadingStates } = useAdminData();

    const loading = loadingStates.stats;
    const [error] = useState(null);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    const formatRevenue = (value) => {
        if (!value || value === 0) return '0₫';
        if (value >= 1000000000) return (value / 1000000000).toFixed(1) + 'B₫';
        if (value >= 1000000) return (value / 1000000).toFixed(1) + 'M₫';
        if (value >= 1000) return (value / 1000).toFixed(0) + 'K₫';
        return value.toLocaleString('vi-VN') + '₫';
    };

    const formatGrowth = (value) => {
        if (value > 0) return `+${value}%`;
        if (value < 0) return `${value}%`;
        return '0%';
    };

    const getStatusStyle = (status) => {
        switch (status) {
            case 'completed': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
            case 'confirmed': return 'bg-sky-50 text-[#0284C7] border-sky-200';
            case 'pending': return 'bg-amber-50 text-amber-700 border-amber-200';
            case 'cancelled': return 'bg-rose-50 text-rose-700 border-rose-200';
            default: return 'bg-slate-50 text-slate-600 border-slate-200';
        }
    };

    const getStatusLabel = (status) => {
        switch (status) {
            case 'completed': return 'Hoàn thành';
            case 'confirmed': return 'Đã xác nhận';
            case 'pending': return 'Chờ xử lý';
            case 'cancelled': return 'Đã hủy';
            default: return status;
        }
    };

    const getGreeting = () => {
        const hour = new Date().getHours();
        if (hour < 12) return 'Chào buổi sáng';
        if (hour < 18) return 'Chào buổi chiều';
        return 'Chào buổi tối';
    };

    if (loading) {
        return <DashboardSkeleton />;
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
                <div className="size-16 rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 mb-5">
                    <BarChart3 size={32} />
                </div>
                <h2 className="text-xl font-extrabold text-slate-900 mb-2 text-balance">Không thể tải Dashboard</h2>
                <p className="text-slate-500 text-sm mb-6">{error}</p>
                <button
                    type="button"
                    onClick={fetchStats}
                    className="bg-[#0C4A6E] text-white px-6 h-10 rounded-xl text-sm font-semibold hover:bg-[#0284C7] transition-colors"
                >
                    Thử lại
                </button>
            </div>
        );
    }

    const { stats, revenue_chart, recent_bookings, revenue_sources } = dashboardData || {};

    const statCards = [
        {
            label: 'Tổng người dùng',
            value: stats?.total_users?.toLocaleString('vi-VN') || '0',
            icon: Users,
            change: formatGrowth(stats?.user_growth || 0),
            trend: (stats?.user_growth || 0) >= 0 ? 'up' : 'down',
            color: 'sky'
        },
        {
            label: 'Nhà cung cấp',
            value: stats?.total_providers?.toLocaleString('vi-VN') || '0',
            icon: Briefcase,
            change: `${stats?.pending_providers || 0} chờ duyệt`,
            trend: 'up',
            color: 'indigo'
        },
        {
            label: 'Tổng doanh thu',
            value: formatRevenue(stats?.total_revenue || 0),
            icon: BarChart3,
            change: formatGrowth(stats?.revenue_growth || 0),
            trend: (stats?.revenue_growth || 0) >= 0 ? 'up' : 'down',
            color: 'emerald'
        },
        {
            label: 'Booking hôm nay',
            value: stats?.new_bookings_today?.toLocaleString('vi-VN') || '0',
            icon: Clock,
            change: `${stats?.bookings_this_month || 0} tháng này`,
            trend: 'up',
            color: 'amber'
        },
    ];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-extrabold text-slate-900 text-balance">
                        {getGreeting()}, {currentUser?.displayName || currentUser?.full_name || 'Admin'}
                    </h1>
                    <p className="text-slate-500 text-sm mt-1 tabular-nums">
                        Hệ thống có {stats?.total_services || 0} dịch vụ hoạt động
                        {stats?.pending_services > 0 && ` • ${stats.pending_services} dịch vụ chờ duyệt`}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => fetchStats(true)}
                    className="self-start sm:self-auto inline-flex items-center gap-2 bg-white border border-slate-200 px-4 h-10 rounded-xl text-sm font-semibold text-slate-700 hover:border-sky-300 hover:text-[#0C4A6E] transition-colors"
                >
                    <RotateCw size={15} />
                    <span>Làm mới dữ liệu</span>
                </button>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
                {statCards.map((stat, idx) => (
                    <AdminMetricCard key={idx} {...stat} />
                ))}
            </div>

            {/* Revenue Chart */}
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                    <div>
                        <h2 className="text-lg font-extrabold text-slate-900">Phân tích doanh thu</h2>
                        <p className="text-slate-500 text-xs font-medium mt-0.5">
                            Dữ liệu 6 tháng gần nhất (Triệu VND)
                        </p>
                    </div>
                    <div
                        className={`self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold tabular-nums ${
                            (stats?.revenue_growth || 0) >= 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                    >
                        {(stats?.revenue_growth || 0) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                        <span>{formatGrowth(stats?.revenue_growth || 0)} so với tháng trước</span>
                    </div>
                </div>

                <div className="h-72 sm:h-80 w-full">
                    {revenue_chart && revenue_chart.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                            <AreaChart data={revenue_chart}>
                                <defs>
                                    <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#0284c7" stopOpacity={0.14} />
                                        <stop offset="95%" stopColor="#0284c7" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis
                                    dataKey="name"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
                                    dy={8}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
                                />
                                <Tooltip
                                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 8px 20px -4px rgb(15 23 42 / 0.1)' }}
                                    cursor={{ stroke: '#0284c7', strokeWidth: 1.5 }}
                                    formatter={(value, name) => [
                                        name === 'revenue' ? `${value}M₫` : value,
                                        name === 'revenue' ? 'Doanh thu' : 'Bookings'
                                    ]}
                                />
                                <Area
                                    type="monotone"
                                    dataKey="revenue"
                                    stroke="#0284c7"
                                    strokeWidth={2.5}
                                    fillOpacity={1}
                                    fill="url(#colorRevenue)"
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="flex items-center justify-center h-full text-slate-400 text-sm font-semibold">
                            Chưa có dữ liệu doanh thu
                        </div>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Recent Bookings Table */}
                <div className="lg:col-span-2 min-w-0">
                    <AdminTable
                        title="Giao dịch mới nhất"
                        description={`${recent_bookings?.length || 0} đơn đặt chỗ gần đây nhất từ hệ thống.`}
                        headers={['Mã', 'Khách hàng', 'Dịch vụ', 'Giá trị', 'Trạng thái']}
                    >
                        {recent_bookings && recent_bookings.length > 0 ? (
                            recent_bookings.map((bk, idx) => (
                                <tr key={bk.id || idx} className="hover:bg-slate-50/70 transition-colors">
                                    <td className="px-6 py-3.5 font-mono text-xs font-semibold text-slate-500 whitespace-nowrap">
                                        {bk.booking_code}
                                    </td>
                                    <td className="px-6 py-3.5">
                                        <span className="text-sm font-semibold text-slate-800 whitespace-nowrap">{bk.customer}</span>
                                    </td>
                                    <td className="px-6 py-3.5">
                                        <span className="text-sm text-slate-600 block max-w-[200px] truncate">{bk.service}</span>
                                    </td>
                                    <td className="px-6 py-3.5 whitespace-nowrap">
                                        <span className="text-sm font-bold text-slate-900 tabular-nums">{bk.amount}</span>
                                    </td>
                                    <td className="px-6 py-3.5 whitespace-nowrap">
                                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${getStatusStyle(bk.status)}`}>
                                            {getStatusLabel(bk.status)}
                                        </span>
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td colSpan={5} className="px-6 py-10 text-center text-slate-400 text-sm font-medium">
                                    Chưa có đơn đặt chỗ nào
                                </td>
                            </tr>
                        )}
                    </AdminTable>
                </div>

                {/* Revenue Sources + Quick Summary */}
                <div className="space-y-5">
                    <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
                        <h3 className="text-base font-extrabold text-slate-900 mb-5">Nguồn doanh thu</h3>
                        <div className="space-y-4">
                            {(revenue_sources || []).map((item, idx) => (
                                <div key={idx}>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-xs font-semibold text-slate-600">{item.label}</span>
                                        <span className="text-sm font-bold text-slate-900 tabular-nums">{item.value}</span>
                                    </div>
                                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                        <div className={`h-full rounded-full ${item.color || 'bg-[#0284C7]'}`} style={{ width: item.value }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="bg-[#0C4A6E] rounded-2xl p-6 text-white">
                        <div className="size-10 rounded-xl bg-white/10 flex items-center justify-center text-sky-300 mb-4">
                            <Compass size={20} />
                        </div>
                        <h3 className="text-base font-bold mb-2">Tổng quan nhanh</h3>
                        <p className="text-sky-100/85 text-sm leading-relaxed text-pretty">
                            {stats?.pending_providers > 0 ? (
                                `Có ${stats.pending_providers} nhà cung cấp đang chờ phê duyệt.`
                            ) : (
                                <>
                                    Hệ thống đang có <strong className="text-white tabular-nums">{stats?.total_services || 0}</strong> dịch vụ và{' '}
                                    <strong className="text-white tabular-nums">{stats?.total_reviews || 0}</strong> đánh giá
                                    {' '}
                                    <span className="inline-flex items-center gap-1 align-middle text-amber-300 font-bold tabular-nums">
                                        (<Star size={13} className="fill-amber-300" /> {stats?.avg_rating || 0})
                                    </span>.
                                </>
                            )}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default DashboardManagement;
