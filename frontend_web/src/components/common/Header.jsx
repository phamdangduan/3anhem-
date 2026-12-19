import React, { useState, useRef, useEffect } from 'react';
import {
    Bell,
    User,
    LogOut,
    ChevronDown,
    MessageSquare,
    Heart,
    BookOpen,
    Menu,
    X,
    Home,
    Compass,
    Hotel,
    Users
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import BrandLogo from './BrandLogo';

const NAV_ITEMS = [
    { text: 'Trang chủ', path: '/', match: (loc) => loc.pathname === '/', icon: Home },
    { text: 'Hoạt động', path: '/search?type=tour', match: (loc) => loc.pathname === '/search' && loc.search.includes('type=tour'), icon: Compass },
    { text: 'Lưu trú', path: '/search?type=hotel', match: (loc) => loc.pathname === '/search' && (loc.search.includes('type=hotel') || loc.search.includes('type=stay')), icon: Hotel },
    { text: 'Cộng đồng', path: '/newsfeed', match: (loc) => loc.pathname.startsWith('/newsfeed'), icon: Users },
];

const Header = ({ onLoginClick }) => {
    const { currentUser, logout } = useAuth();
    const location = useLocation();
    const [showDropdown, setShowDropdown] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const dropdownRef = useRef(null);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 12);
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    // Đóng dropdown khi click ra ngoài hoặc nhấn Escape
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setShowDropdown(false);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setShowDropdown(false);
                setMobileMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    // Tự đóng menu mobile khi chuyển trang
    useEffect(() => {
        setMobileMenuOpen(false);
        setShowDropdown(false);
    }, [location.pathname, location.search]);

    // Khóa cuộn nền khi mở mobile drawer
    useEffect(() => {
        if (mobileMenuOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => { document.body.style.overflow = ''; };
    }, [mobileMenuOpen]);

    const handleLogout = async () => {
        setShowDropdown(false);
        setMobileMenuOpen(false);
        await logout();
    };

    return (
        <>
            <header
                className={`fixed top-0 left-0 right-0 z-[100] transition-all duration-300 ${
                    scrolled
                        ? 'bg-white/95 backdrop-blur-xl shadow-md shadow-sky-950/5 border-b border-slate-200/80'
                        : 'bg-white/85 backdrop-blur-lg border-b border-slate-200/50'
                }`}
            >
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-3">
                    {/* Logo */}
                    <Link
                        to="/"
                        className="flex items-center shrink-0 whitespace-nowrap focus-visible:rounded-lg"
                        aria-label="TravelBook - Trang chủ"
                    >
                        <BrandLogo className="h-9 sm:h-11 lg:h-12 w-auto" />
                    </Link>

                    {/* Desktop Navigation */}
                    <nav aria-label="Điều hướng chính" className="hidden md:flex items-center gap-1 lg:gap-2">
                        {NAV_ITEMS.map((item) => {
                            const active = item.match(location);
                            return (
                                <Link
                                    key={item.text}
                                    to={item.path}
                                    className={`px-3.5 lg:px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all duration-200 ${
                                        active
                                            ? 'bg-sky-50 text-[#0C4A6E] ring-1 ring-sky-200/80'
                                            : 'text-slate-600 hover:text-[#0C4A6E] hover:bg-slate-100/80'
                                    }`}
                                >
                                    {item.text}
                                </Link>
                            );
                        })}
                    </nav>

                    {/* Right Actions */}
                    <div className="flex items-center gap-1.5 sm:gap-2.5 text-slate-600">
                        {currentUser && (
                            <Link
                                to="/wishlist"
                                aria-label="Danh sách yêu thích"
                                title="Yêu thích"
                                className="hidden sm:inline-flex w-10 h-10 items-center justify-center rounded-full hover:bg-sky-50 hover:text-[#0EA5E9] transition-colors"
                            >
                                <Heart size={20} />
                            </Link>
                        )}

                        <Link
                            to="/messages"
                            aria-label="Tin nhắn"
                            title="Tin nhắn"
                            className="inline-flex w-10 h-10 items-center justify-center rounded-full hover:bg-sky-50 hover:text-[#0EA5E9] transition-colors"
                        >
                            <MessageSquare size={20} />
                        </Link>

                        <button
                            type="button"
                            aria-label="Thông báo"
                            title="Thông báo"
                            className="hidden sm:inline-flex w-10 h-10 items-center justify-center rounded-full hover:bg-sky-50 hover:text-[#0EA5E9] transition-colors"
                        >
                            <Bell size={20} />
                        </button>

                        {currentUser ? (
                            <div className="relative" ref={dropdownRef}>
                                <button
                                    type="button"
                                    onClick={() => setShowDropdown(!showDropdown)}
                                    aria-expanded={showDropdown}
                                    aria-haspopup="menu"
                                    className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-slate-100/80 transition-colors cursor-pointer group"
                                >
                                    {currentUser.photoURL || currentUser.avatar_url ? (
                                        <img
                                            src={currentUser.photoURL || currentUser.avatar_url}
                                            alt={currentUser.displayName || 'Avatar'}
                                            className="w-9 h-9 rounded-full object-cover border-2 border-sky-200 group-hover:border-sky-400 transition-all"
                                        />
                                    ) : (
                                        <div className="w-9 h-9 rounded-full bg-[#0C4A6E] flex items-center justify-center text-white text-sm font-bold">
                                            {(currentUser.displayName || currentUser.display_name || currentUser.email || '?')[0].toUpperCase()}
                                        </div>
                                    )}
                                    <span className="hidden lg:block text-sm font-semibold text-slate-700 max-w-[120px] truncate group-hover:text-[#0C4A6E] transition-colors">
                                        {currentUser.displayName || currentUser.display_name || currentUser.email?.split('@')[0]}
                                    </span>
                                    <ChevronDown size={16} className={`hidden sm:block text-slate-400 transition-transform duration-200 ${showDropdown ? 'rotate-180' : ''}`} />
                                </button>

                                {showDropdown && (
                                    <div
                                        role="menu"
                                        className="absolute right-0 top-full mt-2 w-60 bg-white rounded-2xl shadow-xl shadow-slate-900/10 border border-slate-100 py-2 animate-[fadeIn_0.15s_ease-out]"
                                    >
                                        <div className="px-4 py-3 border-b border-slate-100">
                                            <p className="text-sm font-bold text-slate-900 truncate">
                                                {currentUser.displayName || currentUser.display_name || 'Người dùng'}
                                            </p>
                                            <p className="text-xs text-slate-500 truncate mt-0.5">
                                                {currentUser.email}
                                            </p>
                                        </div>

                                        <Link
                                            to="/profile"
                                            onClick={() => setShowDropdown(false)}
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-sky-50 hover:text-[#0C4A6E] transition-colors"
                                        >
                                            <User size={16} />
                                            Thông tin cá nhân
                                        </Link>

                                        <Link
                                            to="/my-bookings"
                                            onClick={() => setShowDropdown(false)}
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-sky-50 hover:text-[#0C4A6E] transition-colors"
                                        >
                                            <BookOpen size={16} />
                                            Chuyến đi của tôi
                                        </Link>

                                        <Link
                                            to="/wishlist"
                                            onClick={() => setShowDropdown(false)}
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-sky-50 hover:text-[#0C4A6E] transition-colors"
                                        >
                                            <Heart size={16} />
                                            Đã lưu yêu thích
                                        </Link>

                                        <div className="border-t border-slate-100 mt-1 pt-1">
                                            <button
                                                type="button"
                                                onClick={handleLogout}
                                                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                                            >
                                                <LogOut size={16} />
                                                Đăng xuất
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={onLoginClick}
                                className="hidden sm:inline-flex items-center justify-center h-10 px-4 rounded-full text-sm font-semibold text-white bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] hover:from-[#0284C7] hover:to-[#0369A1] shadow-sm shadow-sky-500/20 transition-all duration-200 active:scale-95"
                            >
                                Đăng nhập
                            </button>
                        )}

                        {/* Mobile Hamburger Button */}
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen((prev) => !prev)}
                            aria-label="Mở menu điều hướng"
                            aria-expanded={mobileMenuOpen}
                            aria-hidden={mobileMenuOpen}
                            tabIndex={mobileMenuOpen ? -1 : 0}
                            className="md:hidden inline-flex w-11 h-11 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
                        </button>
                    </div>
                </div>
            </header>

            {/* Mobile Drawer Overlay */}
            <div
                className={`fixed inset-0 z-[110] md:hidden transition-opacity duration-300 ${
                    mobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
            >
                <div
                    className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
                    onClick={() => setMobileMenuOpen(false)}
                />

                <aside
                    aria-label="Menu di động"
                    className={`absolute top-0 right-0 h-full w-[min(85vw,320px)] bg-white shadow-2xl flex flex-col transition-transform duration-300 ease-out ${
                        mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
                    }`}
                >
                    <div className="h-16 px-4 flex items-center justify-between border-b border-slate-100">
                        <BrandLogo className="h-8 w-auto" />
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen(false)}
                            aria-label="Đóng menu"
                            className="w-11 h-11 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 transition-colors"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <nav className="flex-1 overflow-y-auto p-4 space-y-1.5">
                        <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Khám phá
                        </p>
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const active = item.match(location);
                            return (
                                <Link
                                    key={item.text}
                                    to={item.path}
                                    className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors min-h-[44px] ${
                                        active
                                            ? 'bg-sky-50 text-[#0C4A6E] ring-1 ring-sky-200/80'
                                            : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    <Icon size={18} className={active ? 'text-[#0EA5E9]' : 'text-slate-400'} />
                                    {item.text}
                                </Link>
                            );
                        })}

                        {currentUser && (
                            <>
                                <div className="my-3 border-t border-slate-100" />
                                <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                    Tài khoản
                                </p>
                                <Link
                                    to="/profile"
                                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                                >
                                    <User size={18} className="text-slate-400" />
                                    Thông tin cá nhân
                                </Link>
                                <Link
                                    to="/my-bookings"
                                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                                >
                                    <BookOpen size={18} className="text-slate-400" />
                                    Chuyến đi của tôi
                                </Link>
                                <Link
                                    to="/wishlist"
                                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                                >
                                    <Heart size={18} className="text-slate-400" />
                                    Đã lưu yêu thích
                                </Link>
                            </>
                        )}
                    </nav>

                    <div className="p-4 border-t border-slate-100 bg-slate-50/70">
                        {currentUser ? (
                            <button
                                type="button"
                                onClick={handleLogout}
                                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 transition-colors"
                            >
                                <LogOut size={16} />
                                Đăng xuất
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => {
                                    setMobileMenuOpen(false);
                                    onLoginClick();
                                }}
                                className="w-full min-h-[44px] flex items-center justify-center px-4 py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] hover:from-[#0284C7] hover:to-[#0369A1] shadow-md shadow-sky-500/20 transition-all"
                            >
                                Đăng nhập / Đăng ký
                            </button>
                        )}
                    </div>
                </aside>
            </div>

            <style>{`
                @keyframes fadeIn {
                    from { opacity: 0; transform: translateY(-6px); }
                    to { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </>
    );
};

export default Header;
