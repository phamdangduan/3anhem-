import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Search, PlusSquare, Heart, User, ArrowLeft } from 'lucide-react';

const Sidebar = ({ openCreateModal }) => {
    const location = useLocation();

    const navItems = [
        { id: 'home', label: 'Bảng tin', icon: Home, path: '/newsfeed' },
        { id: 'search', label: 'Tìm kiếm', icon: Search, path: '/newsfeed/search' },
        { id: 'create', label: 'Đăng bài', icon: PlusSquare, path: null },
        { id: 'activity', label: 'Hoạt động', icon: Heart, path: '/newsfeed/activity' },
        { id: 'profile', label: 'Trang cá nhân', icon: User, path: '/newsfeed/profile' },
    ];

    const isActive = (item) => {
        if (!item.path) return false;
        if (item.id === 'home') return location.pathname === '/newsfeed';
        return location.pathname.startsWith(item.path);
    };

    return (
        <nav
            aria-label="Điều hướng cộng đồng"
            className="fixed bottom-0 inset-x-0 z-50 h-16 bg-white/95 backdrop-blur-lg border-t border-slate-200 px-2 flex items-center justify-around md:static md:w-[76px] md:sticky md:top-0 md:h-dvh md:flex-col md:justify-between md:py-6 md:px-0 md:border-t-0 md:bg-transparent md:backdrop-blur-none shrink-0"
        >
            <div className="flex md:flex-col items-center justify-around w-full md:gap-0">
                {/* Nút quay về trang Đặt chỗ */}
                <Link
                    to="/"
                    aria-label="Về trang Đặt chỗ TravelBook"
                    title="Về trang Đặt chỗ"
                    className="w-11 h-11 md:w-12 md:h-12 md:mb-8 flex items-center justify-center text-[#0C4A6E] bg-sky-50 hover:bg-sky-100 rounded-xl transition-colors group relative shrink-0"
                >
                    <ArrowLeft size={22} strokeWidth={2.5} />
                    <span className="hidden md:block absolute left-14 top-1/2 -translate-y-1/2 bg-slate-900 text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 whitespace-nowrap transition-opacity pointer-events-none z-50">
                        Về trang Đặt chỗ
                    </span>
                </Link>

                <div className="flex md:flex-col items-center justify-around flex-1 md:flex-none md:gap-5">
                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item);
                        const baseClass = `w-11 h-11 md:w-12 md:h-12 flex items-center justify-center rounded-xl transition-all ${
                            active
                                ? 'text-[#0C4A6E] bg-sky-50'
                                : 'text-slate-400 hover:text-slate-900 hover:bg-slate-100'
                        }`;

                        if (item.id === 'create') {
                            return (
                                <button
                                    type="button"
                                    key={item.id}
                                    aria-label={item.label}
                                    title={item.label}
                                    onClick={openCreateModal}
                                    className="w-11 h-11 md:w-12 md:h-12 flex items-center justify-center rounded-xl text-white bg-gradient-to-br from-[#0EA5E9] to-[#0284C7] hover:from-[#0284C7] hover:to-[#0369A1] shadow-md shadow-sky-500/25 transition-all active:scale-95"
                                >
                                    <Icon size={22} strokeWidth={2.2} />
                                </button>
                            );
                        }

                        return (
                            <Link
                                key={item.id}
                                to={item.path}
                                aria-label={item.label}
                                title={item.label}
                                className={baseClass}
                            >
                                <Icon size={23} strokeWidth={active ? 2.5 : 2} fill={active && item.id === 'home' ? 'currentColor' : 'none'} />
                            </Link>
                        );
                    })}
                </div>
            </div>

            <Link
                to="/"
                aria-label="TravelBook"
                className="hidden md:flex w-10 h-10 items-center justify-center rounded-xl hover:bg-slate-100 transition-colors"
            >
                <img src="/images/logo-icon.png" alt="TravelBook" className="w-8 h-8 object-contain" />
            </Link>
        </nav>
    );
};

export default Sidebar;
