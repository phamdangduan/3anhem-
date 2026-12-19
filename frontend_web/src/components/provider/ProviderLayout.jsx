import React, { useState, useEffect } from 'react';
import { useLocation, Link, Outlet, Navigate } from 'react-router-dom';
import { LayoutDashboard, ChevronRight, Loader2, Menu } from 'lucide-react';
import ProviderSidebar from './ProviderSidebar';
import { useProviderData } from '../../contexts/ProviderDataContext';

const ProviderLayout = () => {
    const location = useLocation();
    const { stats, fetchStats, loadingStates } = useProviderData();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    useEffect(() => {
        setSidebarOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, []);

    if (loadingStates.stats && !stats) {
        return (
            <div className="min-h-dvh flex items-center justify-center bg-[#F8FAFC]">
                <div className="flex flex-col items-center gap-4">
                    <Loader2 className="w-10 h-10 text-[#0EA5E9] animate-spin" />
                    <p className="text-slate-500 font-semibold text-sm">Đang xác thực hồ sơ...</p>
                </div>
            </div>
        );
    }

    const isSetupPage = location.pathname === '/provider/setup';
    const isWaitingPage = location.pathname === '/provider/waiting';

    if (stats && !stats.has_profile && !isSetupPage) {
        return <Navigate to="/provider/setup" replace />;
    }

    if (stats && stats.has_profile && stats.provider_status !== 'approved' && !isWaitingPage && !isSetupPage) {
        return <Navigate to="/provider/waiting" replace />;
    }

    if (stats && stats.provider_status === 'approved' && (isSetupPage || isWaitingPage)) {
        return <Navigate to="/provider/dashboard" replace />;
    }

    if (isSetupPage || isWaitingPage) {
        return <Outlet />;
    }

    const getBreadcrumbs = () => {
        const pathnames = location.pathname.split('/').filter((x) => x);
        return pathnames.map((name, index) => {
            const routeTo = `/${pathnames.slice(0, index + 1).join('/')}`;
            const isLast = index === pathnames.length - 1;
            let label = name.charAt(0).toUpperCase() + name.slice(1);
            const map = {
                'provider': 'Nhà cung cấp',
                'services': 'Dịch vụ của tôi',
                'bookings': 'Lịch đặt chỗ',
                'reviews': 'Đánh giá',
                'wallet': 'Ví & Doanh thu',
                'settings': 'Cài đặt cửa hàng',
                'messages': 'Tin nhắn',
                'dashboard': 'Bảng điều khiển'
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
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm z-[45] lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            <ProviderSidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

            <div className="flex-1 lg:ml-64 flex flex-col min-w-0 w-full">
                <header className="h-16 sm:h-20 bg-white/90 backdrop-blur-xl border-b border-slate-200/70 flex items-center justify-between px-4 sm:px-6 lg:px-8 sticky top-0 z-[40] gap-3">
                    <div className="flex items-center min-w-0 gap-2">
                        <button
                            type="button"
                            aria-label="Mở menu đối tác"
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
                <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0">
                    <Outlet />
                </main>
            </div>
        </div>
    );
};

export default ProviderLayout;
