import React, { useState, useEffect } from 'react';
import { useLocation, Link, Outlet } from 'react-router-dom';
import {
    LayoutDashboard, ChevronRight, Users, MapPin,
    Compass, Hotel, Settings, LogOut, Ticket, ShieldAlert,
    Briefcase, Star, Zap, Tag, Wallet, Menu, X
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { API_ENDPOINTS } from '../../utils/ConstantSystems';

const menuItems = [
    { icon: LayoutDashboard, label: 'Dashboard', path: API_ENDPOINTS.ADMIN_DASHBOARD },
    { icon: Users, label: 'Người dùng', path: API_ENDPOINTS.USERS_ADMIN },
    { icon: Briefcase, label: 'Nhà cung cấp', path: API_ENDPOINTS.PROVIDERS_ADMIN },
    { icon: Tag, label: 'Danh mục', path: API_ENDPOINTS.CATEGORIES_ADMIN },
    { icon: MapPin, label: 'Địa điểm', path: API_ENDPOINTS.LOCATIONS_ADMIN },
    { icon: Compass, label: 'Dịch vụ & Tours', path: API_ENDPOINTS.SERVICES_ADMIN },
    { icon: Hotel, label: 'Đặt chỗ', path: API_ENDPOINTS.BOOKINGS_ADMIN },
    { icon: Ticket, label: 'Mã giảm giá', path: API_ENDPOINTS.COUPONS_ADMIN },
    { icon: Star, label: 'Đánh giá', path: API_ENDPOINTS.REVIEWS_ADMIN },
    { icon: Zap, label: 'Tự động hóa', path: API_ENDPOINTS.AUTOMATION_ADMIN },
    { icon: ShieldAlert, label: 'Báo cáo', path: API_ENDPOINTS.REPORTS_ADMIN },
    { icon: Wallet, label: 'Ví & Thanh toán', path: '/admin/wallet' },
    { icon: Settings, label: 'Cài đặt', path: API_ENDPOINTS.SETTINGS_ADMIN },
];

const AdminLayout = () => {
    const location = useLocation();
    const { currentUser, logout } = useAuth() || {};
    const [sidebarOpen, setSidebarOpen] = useState(false);

    useEffect(() => {
        setSidebarOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, []);

    const getBreadcrumbs = () => {
        const pathnames = location.pathname.split('/').filter((x) => x);
        return pathnames.map((name, index) => {
            const routeTo = `/${pathnames.slice(0, index + 1).join('/')}`;
            const isLast = index === pathnames.length - 1;
            let label = name.charAt(0).toUpperCase() + name.slice(1);
            if (name === 'admin') label = 'Quản trị';
            const map = {
                'users': 'Người dùng', 'providers': 'Nhà cung cấp', 'locations': 'Địa điểm',
                'categories': 'Danh mục', 'services': 'Dịch vụ', 'bookings': 'Đặt chỗ',
                'coupons': 'Mã giảm giá', 'reviews': 'Đánh giá', 'automation': 'Tự động hóa',
                'reports': 'Báo cáo', 'settings': 'Cài đặt', 'dashboard': 'Bảng điều khiển',
                'wallet': 'Ví & Thanh toán'
            };
            label = map[name] || label;
            return (
                <div key={routeTo} className="flex items-center min-w-0">
                    <ChevronRight size={14} className="mx-1.5 sm:mx-2 text-slate-300 shrink-0" />
                    {isLast ? (
                        <span className="text-slate-900 font-bold text-sm truncate">{label}</span>
                    ) : (
                        <Link to={routeTo} className="text-slate-400 hover:text-[#0EA5E9] transition-colors text-sm font-medium truncate">
                            {label}
                        </Link>
                    )}
                </div>
            );
        });
    };

    return (
        <div className="flex min-h-dvh bg-[#F8FAFC] overflow-x-clip">
            {/* Mobile Backdrop */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm z-[90] lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Responsive Sidebar */}
            <aside
                className={`w-64 bg-[#0f172a] text-white flex flex-col fixed inset-y-0 left-0 z-[100] shadow-2xl transition-transform duration-300 ease-out ${
                    sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
                }`}
            >
                <div className="p-5 border-b border-white/10 flex items-center justify-between gap-2">
                    <Link to="/" className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center p-1 shadow-lg shrink-0">
                            <img src="/images/logo-icon.png" alt="TravelBook" className="w-full h-full object-contain" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-lg font-black tracking-tight leading-none truncate">
                                <span className="text-white">Travel</span><span className="text-[#FF7A00]">Book</span>
                            </h1>
                            <p className="text-[10px] text-sky-300/70 mt-1 uppercase tracking-widest font-bold">Admin Portal</p>
                        </div>
                    </Link>
                    <button
                        type="button"
                        aria-label="Đóng thanh điều hướng"
                        onClick={() => setSidebarOpen(false)}
                        className="lg:hidden w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                    >
                        <X size={18} />
                    </button>
                </div>

                <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto no-scrollbar scroll-smooth">
                    {menuItems.map((item) => {
                        const isActive = location.pathname === item.path;
                        return (
                            <Link
                                key={item.label}
                                to={item.path}
                                className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-bold transition-all duration-200 uppercase tracking-wider min-h-[44px] ${
                                    isActive
                                        ? 'bg-[#0EA5E9] text-white shadow-lg shadow-sky-500/25'
                                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                                }`}
                            >
                                <item.icon size={17} className={isActive ? 'text-white shrink-0' : 'text-slate-400 shrink-0'} />
                                <span className="truncate">{item.label}</span>
                            </Link>
                        );
                    })}
                </nav>

                <div className="p-4 border-t border-white/10 bg-[#0a101f]">
                    <div className="flex items-center gap-3 mb-3 px-3 py-2.5 rounded-2xl bg-white/5 border border-white/5">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0EA5E9] to-[#0C4A6E] flex items-center justify-center text-white text-sm font-bold shrink-0">
                            {((currentUser?.displayName || currentUser?.email || 'A')[0]).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold truncate text-slate-100">{currentUser?.displayName || 'Admin'}</p>
                            <p className="text-[10px] text-sky-400/80 truncate uppercase font-bold tracking-tight">Administrator</p>
                        </div>
                    </div>
                    {logout && (
                        <button
                            type="button"
                            onClick={logout}
                            className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors uppercase tracking-wider"
                        >
                            <LogOut size={16} />
                            <span>Đăng xuất</span>
                        </button>
                    )}
                </div>
            </aside>

            {/* Main Content Area */}
            <div className="flex-1 lg:ml-64 flex flex-col min-w-0 w-full relative">
                <header className="h-16 sm:h-20 bg-white/90 backdrop-blur-xl border-b border-slate-200/70 flex items-center justify-between px-4 sm:px-6 lg:px-8 sticky top-0 z-[40] gap-3">
                    <div className="flex items-center min-w-0 gap-2">
                        <button
                            type="button"
                            aria-label="Mở menu quản trị"
                            onClick={() => setSidebarOpen(true)}
                            className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 shrink-0"
                        >
                            <Menu size={20} />
                        </button>
                        <div className="flex items-center text-slate-400 min-w-0 overflow-hidden">
                            <LayoutDashboard size={18} className="text-[#0EA5E9] shrink-0" />
                            {getBreadcrumbs()}
                        </div>
                    </div>
                </header>

                <main className="flex-1 p-4 sm:p-6 lg:p-8 bg-[#F8FAFC] min-w-0">
                    <Outlet />
                </main>
            </div>
        </div>
    );
};

export default AdminLayout;
