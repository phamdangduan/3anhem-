import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
    MapPin,
    Calendar,
    Users,
    Search,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Minus,
    Plus,
    Hotel,
    Compass,
    ArrowRight,
    Phone,
    Plane,
    CheckCircle2
} from 'lucide-react';

const QUICK_TAGS = ['Đà Nẵng', 'Phú Quốc', 'Đà Lạt', 'Hội An', 'Sapa', 'Nha Trang'];

const PACKAGE_PERKS = [
    'Khách sạn & Resort chọn lọc',
    'Tour trải nghiệm bản địa',
    'Mã giảm giá độc quyền',
    'Hỗ trợ du khách 24/7',
];

const HERO_CARDS = [
    {
        src: '/images/phu-quoc.jpg',
        title: 'Phú Quốc',
        tag: 'Biển đảo',
        offsetClass: 'mt-4 sm:mt-8',
        floatY: [0, -8, 0],
        duration: 4.8,
        delay: 0.15,
    },
    {
        src: '/images/da-nang.jpg',
        title: 'Đà Nẵng',
        tag: 'Năng động',
        offsetClass: '-mt-2 sm:-mt-4',
        floatY: [0, -10, 0],
        duration: 5.4,
        delay: 0.28,
    },
    {
        src: '/images/ha-long.jpg',
        title: 'Hạ Long',
        tag: 'Kỳ quan',
        offsetClass: 'mt-6 sm:mt-14',
        floatY: [0, -7, 0],
        duration: 4.5,
        delay: 0.4,
    },
];

const HeroBanner = () => {
    const navigate = useNavigate();
    const prefersReducedMotion = useReducedMotion();
    const [searchQuery, setSearchQuery] = useState('');
    const [searchTab, setSearchTab] = useState('stay');
    const [activeField, setActiveField] = useState(null);
    const [guestCount, setGuestCount] = useState({ adults: 2, children: 0, rooms: 1 });
    const today = new Date();
    const defaultCheckin = new Date(today);
    const defaultCheckout = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);

    const [checkinDay, setCheckinDay] = useState(defaultCheckin.getDate());
    const [checkinMonth, setCheckinMonth] = useState(defaultCheckin.getMonth());
    const [checkinYear, setCheckinYear] = useState(defaultCheckin.getFullYear());
    const [checkoutDay, setCheckoutDay] = useState(defaultCheckout.getDate());
    const [checkoutMonth, setCheckoutMonth] = useState(defaultCheckout.getMonth());
    const [checkoutYear, setCheckoutYear] = useState(defaultCheckout.getFullYear());
    const [calendarMonth, setCalendarMonth] = useState(defaultCheckin.getMonth());
    const [calendarYear, setCalendarYear] = useState(defaultCheckin.getFullYear());
    const wrapperRef = useRef(null);
    const searchSectionRef = useRef(null);

    const handleSearch = (customQuery) => {
        const q = typeof customQuery === 'string' ? customQuery : searchQuery;
        const mappedType = searchTab === 'stay' ? 'hotel' : 'tour';
        let url = `/search?type=${mappedType}`;
        if (q.trim()) {
            url += `&q=${encodeURIComponent(q.trim())}`;
        }
        const totalGuests = guestCount.adults + guestCount.children;
        if (totalGuests > 0) {
            url += `&guests=${totalGuests}`;
        }
        navigate(url);
    };

    const scrollToSearch = () => {
        searchSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    const monthNames = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
    const fmtDate = (d, m, y) => `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`;

    useEffect(() => {
        const handler = (e) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setActiveField(null);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') setActiveField(null);
        };
        document.addEventListener('mousedown', handler);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', handler);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

    const updateGuest = (key, delta) => {
        setGuestCount(prev => ({
            ...prev,
            [key]: Math.max(key === 'rooms' || key === 'adults' ? 1 : 0, prev[key] + delta)
        }));
    };

    const handleSelectDate = (day) => {
        if (activeField === 'checkin') {
            setCheckinDay(day);
            setCheckinMonth(calendarMonth);
            setCheckinYear(calendarYear);
            const selectedDate = new Date(calendarYear, calendarMonth, day);
            const currentCheckout = new Date(checkoutYear, checkoutMonth, checkoutDay);
            if (currentCheckout <= selectedDate) {
                const nextCheckout = new Date(calendarYear, calendarMonth, day + 1);
                setCheckoutDay(nextCheckout.getDate());
                setCheckoutMonth(nextCheckout.getMonth());
                setCheckoutYear(nextCheckout.getFullYear());
            }
            setActiveField(searchTab === 'stay' ? 'checkout' : null);
        } else if (activeField === 'checkout') {
            setCheckoutDay(day);
            setCheckoutMonth(calendarMonth);
            setCheckoutYear(calendarYear);
            setActiveField(null);
        }
    };

    const isDayDisabled = (day) => {
        const candidate = new Date(calendarYear, calendarMonth, day);
        const minToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        if (candidate < minToday) return true;
        if (activeField === 'checkout') {
            const checkinDate = new Date(checkinYear, checkinMonth, checkinDay);
            if (candidate <= checkinDate) return true;
        }
        return false;
    };

    const handlePrevMonth = (e) => {
        e.stopPropagation();
        if (calendarMonth === 0) {
            setCalendarMonth(11);
            setCalendarYear(y => y - 1);
        } else {
            setCalendarMonth(m => m - 1);
        }
    };

    const handleNextMonth = (e) => {
        e.stopPropagation();
        if (calendarMonth === 11) {
            setCalendarMonth(0);
            setCalendarYear(y => y + 1);
        } else {
            setCalendarMonth(m => m + 1);
        }
    };

    const showCalendar = activeField === 'checkin' || activeField === 'checkout';
    const showGuests = activeField === 'guests';

    return (
        <section className="relative pt-20 sm:pt-24 pb-12 sm:pb-16 overflow-x-clip bg-gradient-to-br from-[#0284C7] via-[#0EA5E9] to-[#0369A1]">
            {/* Subtle background travel texture */}
            <div
                className="absolute inset-0 bg-cover bg-center opacity-[0.12] mix-blend-luminosity pointer-events-none"
                style={{ backgroundImage: "url('/images/nha-trang.jpg')" }}
            />

            {/* Diagonal Sunny Yellow / Amber Wave on Bottom-Right (Matching reference banner) */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <svg
                    viewBox="0 0 1440 720"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id="tbSunWave" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#FBBF24" />
                            <stop offset="100%" stopColor="#F59E0B" />
                        </linearGradient>
                    </defs>
                    {/* Main golden diagonal sweep on right */}
                    <path
                        d="M 880 720 C 960 520, 1120 350, 1440 210 L 1440 720 Z"
                        fill="url(#tbSunWave)"
                    />
                    {/* Thin accent yellow ribbon curve */}
                    <path
                        d="M 845 720 C 930 500, 1100 325, 1440 180"
                        fill="none"
                        stroke="#FDE68A"
                        strokeWidth="6"
                        strokeOpacity="0.65"
                    />
                </svg>

                {/* Soft glowing clouds */}
                <motion.div
                    animate={prefersReducedMotion ? undefined : { x: [0, 18, 0], opacity: [0.22, 0.32, 0.22] }}
                    transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute -top-20 -left-24 w-[380px] h-[380px] rounded-full bg-white/30 blur-[110px]"
                />
                <motion.div
                    animate={prefersReducedMotion ? undefined : { x: [0, -16, 0], opacity: [0.18, 0.28, 0.18] }}
                    transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute bottom-10 left-1/3 w-[340px] h-[220px] rounded-full bg-sky-200/30 blur-[90px]"
                />

                {/* Animated flying airplane trail */}
                {!prefersReducedMotion && (
                    <motion.div
                        initial={{ x: '-5%', y: 20, opacity: 0 }}
                        animate={{ x: '110%', y: -70, opacity: [0, 0.85, 0.85, 0] }}
                        transition={{ duration: 14, repeat: Infinity, ease: 'linear', repeatDelay: 2 }}
                        className="hidden md:flex items-center gap-2 absolute top-28 left-0 text-white/75"
                    >
                        <div className="w-20 h-[2px] bg-gradient-to-r from-transparent via-white/50 to-white/90 rounded-full" />
                        <Plane size={20} className="rotate-45 drop-shadow" />
                    </motion.div>
                )}
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 pt-6 sm:pt-10">
                {/* === CINEMATIC HERO SPLIT === */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
                    {/* LEFT: Bold Travel Typography + CTA */}
                    <motion.div
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 24 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                        className="lg:col-span-5 text-center lg:text-left"
                    >
                        <motion.p
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.5, delay: 0.08 }}
                            className="inline-block text-sky-100 font-semibold text-base sm:text-xl tracking-wide mb-1 -rotate-1"
                        >
                            Đã Đến Lúc
                        </motion.p>

                        <motion.h1
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.6, delay: 0.16 }}
                            className="font-display font-black leading-[0.95] tracking-tight -rotate-1 select-none"
                        >
                            <span className="block text-5xl sm:text-6xl xl:text-[72px] text-white drop-shadow-[0_6px_18px_rgba(3,105,161,0.45)]">
                                DU LỊCH
                            </span>
                            <span className="block text-4xl sm:text-5xl xl:text-[58px] text-[#FCD34D] drop-shadow-[0_6px_16px_rgba(12,74,110,0.4)] mt-1">
                                KHÁM PHÁ
                            </span>
                        </motion.h1>

                        <motion.p
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.55, delay: 0.26 }}
                            className="mt-4 text-sm sm:text-base font-semibold text-white/90 tracking-[0.14em] uppercase"
                        >
                            Việt Nam &amp; Thế Giới Cùng TravelBook!
                        </motion.p>

                        {/* Golden Pill CTA + Hotline */}
                        <motion.div
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.55, delay: 0.34 }}
                            className="mt-6 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4"
                        >
                            <button
                                type="button"
                                onClick={scrollToSearch}
                                className="group inline-flex items-center gap-3 pl-6 pr-2 py-2 h-11 rounded-full bg-[#FBBF24] hover:bg-[#F59E0B] text-slate-900 font-extrabold text-sm tracking-wide shadow-lg shadow-amber-900/20 transition-all duration-200 active:scale-95"
                            >
                                <span>ĐẶT NGAY</span>
                                <span className="w-7 h-7 rounded-full bg-[#0284C7] text-white flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                                    <ArrowRight size={15} strokeWidth={2.6} />
                                </span>
                            </button>

                            <div className="flex items-center gap-2 text-white/95">
                                <span className="w-8 h-8 rounded-full bg-white/15 backdrop-blur-sm flex items-center justify-center">
                                    <Phone size={14} className="text-[#FCD34D]" />
                                </span>
                                <div className="text-left leading-tight">
                                    <p className="text-base font-black tracking-wide tabular-nums">1900 6868</p>
                                    <p className="text-[10px] font-bold tracking-[0.18em] text-sky-100/85 uppercase">
                                        TRAVELBOOK.VN
                                    </p>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>

                    {/* CENTER-RIGHT: 3 Staggered Photo Cards + Perks + Discount Badge */}
                    <div className="lg:col-span-7 relative">
                        <div className="grid grid-cols-12 gap-3 sm:gap-4 items-center">
                            {/* 3 Staggered Travel Photo Cards */}
                            <div className="col-span-12 md:col-span-8 grid grid-cols-3 gap-2.5 sm:gap-4 items-start relative py-2">
                                {/* Soft white cloud glow top-left of card 1 */}
                                <div className="absolute -top-3 left-2 w-24 h-12 bg-white/75 rounded-full blur-xl pointer-events-none z-20" />
                                {/* Soft white cloud glow bottom-right of card 3 */}
                                <div className="absolute -bottom-2 right-2 w-28 h-12 bg-white/75 rounded-full blur-xl pointer-events-none z-20" />

                                {HERO_CARDS.map((card) => (
                                    <motion.button
                                        type="button"
                                        key={card.title}
                                        onClick={() => handleSearch(card.title)}
                                        initial={prefersReducedMotion ? false : { opacity: 0, y: 36, scale: 0.94 }}
                                        animate={
                                            prefersReducedMotion
                                                ? { opacity: 1, y: 0, scale: 1 }
                                                : {
                                                      opacity: 1,
                                                      y: card.floatY,
                                                      scale: 1,
                                                  }
                                        }
                                        transition={
                                            prefersReducedMotion
                                                ? { duration: 0.3 }
                                                : {
                                                      opacity: { duration: 0.6, delay: card.delay },
                                                      scale: { duration: 0.6, delay: card.delay },
                                                      y: {
                                                          duration: card.duration,
                                                          repeat: Infinity,
                                                          ease: 'easeInOut',
                                                          delay: card.delay,
                                                      },
                                                  }
                                        }
                                        whileHover={prefersReducedMotion ? undefined : { y: -12, scale: 1.03 }}
                                        className={`group relative ${card.offsetClass} aspect-[3/4.6] rounded-xl sm:rounded-2xl overflow-hidden border-[3px] sm:border-4 border-white shadow-2xl shadow-slate-950/35 text-left -rotate-1 hover:rotate-0 transition-transform duration-300`}
                                    >
                                        <img
                                            src={card.src}
                                            alt={card.title}
                                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                                        <div className="absolute bottom-2 inset-x-2 sm:bottom-3 sm:inset-x-3">
                                            <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider text-[#FCD34D]">
                                                {card.tag}
                                            </span>
                                            <p className="text-xs sm:text-sm font-extrabold text-white leading-tight truncate">
                                                {card.title}
                                            </p>
                                        </div>
                                    </motion.button>
                                ))}
                            </div>

                            {/* Right Info Column: "Trọn gói bao gồm" + "Ưu đãi đến 45%" */}
                            <div className="col-span-12 md:col-span-4 flex flex-row md:flex-col items-center md:items-start justify-between gap-4 mt-2 md:mt-0">
                                {/* Package Perks */}
                                <motion.div
                                    initial={prefersReducedMotion ? false : { opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ duration: 0.6, delay: 0.35 }}
                                    className="text-left bg-[#0C4A6E]/40 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none rounded-2xl p-3.5 md:p-0 border border-white/15 md:border-0 flex-1 md:flex-none"
                                >
                                    <p className="text-xs font-semibold text-sky-100 uppercase tracking-wider">
                                        Trọn gói
                                    </p>
                                    <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-none mb-3">
                                        BAO GỒM
                                    </h2>
                                    <ul className="space-y-1.5 text-xs sm:text-[13px] font-semibold text-white/95">
                                        {PACKAGE_PERKS.map((perk, idx) => (
                                            <li key={perk} className="flex items-start gap-2">
                                                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#FBBF24] text-slate-900 text-[10px] font-black shrink-0 mt-0.5">
                                                    {idx + 1}
                                                </span>
                                                <span className="leading-snug">{perk}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </motion.div>

                                {/* Discount 45% Badge */}
                                <motion.div
                                    initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.88 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ duration: 0.6, delay: 0.48 }}
                                    className="shrink-0 bg-gradient-to-br from-[#F59E0B] to-[#D97706] md:bg-none md:from-transparent md:to-transparent rounded-2xl px-4 py-3 md:p-0 shadow-lg md:shadow-none border border-white/25 md:border-0 text-center md:text-left"
                                >
                                    <p className="text-xs font-bold text-white/95 uppercase tracking-wider">
                                        Ưu đãi lên đến
                                    </p>
                                    <p className="text-4xl sm:text-5xl font-black text-white leading-none tracking-tight drop-shadow-[0_4px_12px_rgba(146,64,14,0.4)] tabular-nums">
                                        45%
                                    </p>
                                    <p className="text-xs sm:text-sm font-extrabold text-amber-50 uppercase tracking-widest mt-0.5">
                                        Giảm giá
                                    </p>
                                </motion.div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* === UNIFIED COMPACT SEARCH BLOCK === */}
                <motion.div
                    ref={searchSectionRef}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.6, delay: 0.42 }}
                    className="mt-8 sm:mt-10 max-w-5xl mx-auto"
                >
                    <div ref={wrapperRef} className="relative">
                        <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl shadow-slate-950/25 border border-white/80 overflow-visible">
                            {/* Tabs */}
                            <div className="flex border-b border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => { setSearchTab('stay'); setActiveField(null); }}
                                    className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-bold transition-all border-b-2 min-h-[44px] ${
                                        searchTab === 'stay'
                                            ? 'border-[#0EA5E9] text-[#0C4A6E] bg-sky-50/50 rounded-tl-2xl sm:rounded-tl-3xl'
                                            : 'border-transparent text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    <Hotel className={searchTab === 'stay' ? 'text-[#0EA5E9]' : 'text-slate-400'} size={17} />
                                    <span>Lưu trú</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setSearchTab('tour'); setActiveField(null); }}
                                    className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-bold transition-all border-b-2 min-h-[44px] ${
                                        searchTab === 'tour'
                                            ? 'border-[#0EA5E9] text-[#0C4A6E] bg-sky-50/50 rounded-tr-2xl sm:rounded-tr-3xl'
                                            : 'border-transparent text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    <Compass className={searchTab === 'tour' ? 'text-[#0EA5E9]' : 'text-slate-400'} size={17} />
                                    <span>Tour &amp; Hoạt động</span>
                                </button>
                            </div>

                            {/* Search fields */}
                            <div className="p-2.5 sm:p-3 grid grid-cols-1 sm:grid-cols-2 xl:flex xl:flex-nowrap items-stretch gap-1.5 sm:gap-2 xl:gap-0 text-left">
                                {searchTab === 'stay' ? (
                                    <>
                                        <SearchField
                                            icon={<MapPin size={17} />}
                                            label="Điểm đến"
                                            active={activeField === 'location'}
                                            className="sm:col-span-2 xl:flex-[1.35]"
                                            onClick={() => setActiveField(activeField === 'location' ? null : 'location')}
                                        >
                                            <input
                                                type="text"
                                                aria-label="Điểm đến"
                                                placeholder="Bạn muốn đi đâu?"
                                                className="w-full bg-transparent focus:outline-none text-slate-900 font-semibold placeholder:text-slate-400 text-base sm:text-sm"
                                                value={searchQuery}
                                                onChange={(e) => setSearchQuery(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                                            />
                                        </SearchField>
                                        <Divider />
                                        <SearchField
                                            icon={<Calendar size={17} />}
                                            label="Ngày đến"
                                            active={activeField === 'checkin'}
                                            onClick={() => {
                                                setCalendarMonth(checkinMonth);
                                                setCalendarYear(checkinYear);
                                                setActiveField(activeField === 'checkin' ? null : 'checkin');
                                            }}
                                            hasChevron
                                            chevronOpen={activeField === 'checkin'}
                                        >
                                            <span className="text-slate-800 font-bold text-sm tabular-nums">{fmtDate(checkinDay, checkinMonth, checkinYear)}</span>
                                        </SearchField>
                                        <Divider />
                                        <SearchField
                                            icon={<Calendar size={17} />}
                                            label="Ngày đi"
                                            active={activeField === 'checkout'}
                                            onClick={() => {
                                                setCalendarMonth(checkoutMonth);
                                                setCalendarYear(checkoutYear);
                                                setActiveField(activeField === 'checkout' ? null : 'checkout');
                                            }}
                                            hasChevron
                                            chevronOpen={activeField === 'checkout'}
                                        >
                                            <span className="text-slate-800 font-bold text-sm tabular-nums">{fmtDate(checkoutDay, checkoutMonth, checkoutYear)}</span>
                                        </SearchField>
                                        <Divider />
                                        <SearchField
                                            icon={<Users size={17} />}
                                            label="Khách & Phòng"
                                            active={activeField === 'guests'}
                                            className="sm:col-span-2 xl:flex-1"
                                            onClick={() => setActiveField(activeField === 'guests' ? null : 'guests')}
                                            hasChevron
                                            chevronOpen={activeField === 'guests'}
                                        >
                                            <span className="text-slate-800 font-bold text-sm whitespace-nowrap">
                                                {guestCount.adults + guestCount.children} khách, {guestCount.rooms} phòng
                                            </span>
                                        </SearchField>
                                    </>
                                ) : (
                                    <>
                                        <SearchField
                                            icon={<Compass size={17} />}
                                            label="Địa điểm Tour"
                                            active={activeField === 'tour-location'}
                                            className="sm:col-span-2 xl:flex-[1.5]"
                                            onClick={() => setActiveField('tour-location')}
                                        >
                                            <input
                                                type="text"
                                                aria-label="Địa điểm Tour"
                                                placeholder="Tìm điểm đến tour..."
                                                className="w-full bg-transparent focus:outline-none text-slate-900 font-semibold placeholder:text-slate-400 text-base sm:text-sm"
                                                value={searchQuery}
                                                onChange={(e) => setSearchQuery(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                                            />
                                        </SearchField>
                                        <Divider />
                                        <SearchField
                                            icon={<Calendar size={17} />}
                                            label="Ngày khởi hành"
                                            active={activeField === 'checkin'}
                                            onClick={() => {
                                                setCalendarMonth(checkinMonth);
                                                setCalendarYear(checkinYear);
                                                setActiveField(activeField === 'checkin' ? null : 'checkin');
                                            }}
                                            hasChevron
                                            chevronOpen={activeField === 'checkin'}
                                        >
                                            <span className="text-slate-800 font-bold text-sm tabular-nums">{fmtDate(checkinDay, checkinMonth, checkinYear)}</span>
                                        </SearchField>
                                        <Divider />
                                        <SearchField
                                            icon={<Users size={17} />}
                                            label="Số người"
                                            active={activeField === 'guests'}
                                            onClick={() => setActiveField(activeField === 'guests' ? null : 'guests')}
                                            hasChevron
                                            chevronOpen={activeField === 'guests'}
                                        >
                                            <span className="text-slate-800 font-bold text-sm whitespace-nowrap">
                                                {guestCount.adults + guestCount.children} người
                                            </span>
                                        </SearchField>
                                    </>
                                )}

                                <button
                                    type="button"
                                    onClick={() => handleSearch()}
                                    className="sm:col-span-2 xl:w-auto xl:self-center xl:ml-2 xl:mr-1 h-11 px-6 rounded-xl font-semibold text-white bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] hover:from-[#0284C7] hover:to-[#0369A1] shadow-md shadow-sky-500/20 flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.98] shrink-0"
                                >
                                    <Search size={16} strokeWidth={2.5} />
                                    <span className="text-sm whitespace-nowrap">Tìm kiếm</span>
                                </button>
                            </div>
                        </div>

                        {/* Calendar dropdown */}
                        {showCalendar && (
                            <div
                                className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[min(calc(100vw-2rem),336px)] bg-white rounded-2xl shadow-2xl border border-slate-100 p-4 sm:p-5 z-[80]"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="flex justify-between items-center mb-4">
                                    <button
                                        type="button"
                                        aria-label="Tháng trước"
                                        onClick={handlePrevMonth}
                                        className="w-9 h-9 flex items-center justify-center hover:bg-slate-100 rounded-full text-slate-600"
                                    >
                                        <ChevronLeft size={16} />
                                    </button>
                                    <span className="font-bold text-slate-900 text-sm">{monthNames[calendarMonth]}, {calendarYear}</span>
                                    <button
                                        type="button"
                                        aria-label="Tháng sau"
                                        onClick={handleNextMonth}
                                        className="w-9 h-9 flex items-center justify-center hover:bg-slate-100 rounded-full text-slate-600"
                                    >
                                        <ChevronRight size={16} />
                                    </button>
                                </div>
                                <div className="grid grid-cols-7 gap-1 text-center">
                                    {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(d => (
                                        <span key={d} className="text-[11px] font-bold text-slate-400 py-1">{d}</span>
                                    ))}
                                    {Array.from({ length: new Date(calendarYear, calendarMonth + 1, 0).getDate() }).map((_, i) => {
                                        const day = i + 1;
                                        const sel = (activeField === 'checkin' && checkinDay === day && checkinMonth === calendarMonth && checkinYear === calendarYear) ||
                                            (activeField === 'checkout' && checkoutDay === day && checkoutMonth === calendarMonth && checkoutYear === calendarYear);
                                        const dis = isDayDisabled(day);
                                        return (
                                            <button
                                                type="button"
                                                key={i}
                                                disabled={dis}
                                                onClick={(e) => { e.stopPropagation(); if (!dis) handleSelectDate(day); }}
                                                className={`text-xs h-9 w-9 mx-auto flex items-center justify-center rounded-full transition-all font-bold tabular-nums ${
                                                    sel ? 'bg-[#0EA5E9] text-white shadow-md' : ''
                                                } ${
                                                    dis ? 'text-slate-300 cursor-not-allowed' : !sel ? 'text-slate-700 hover:bg-sky-50 hover:text-[#0C4A6E]' : ''
                                                }`}
                                            >
                                                {day}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Guest dropdown */}
                        {showGuests && (
                            <div
                                className="absolute left-1/2 -translate-x-1/2 xl:left-auto xl:translate-x-0 xl:right-0 top-full mt-2 w-[min(calc(100vw-2rem),320px)] bg-white rounded-2xl shadow-2xl border border-slate-100 p-5 z-[80]"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="space-y-4">
                                    {[
                                        { label: 'Người lớn', sub: 'Từ 13 tuổi', key: 'adults' },
                                        { label: 'Trẻ em', sub: '2 - 12 tuổi', key: 'children' },
                                        ...(searchTab === 'stay' ? [{ label: 'Phòng', sub: 'Số phòng', key: 'rooms' }] : [])
                                    ].map((item) => (
                                        <div key={item.key} className="flex items-center justify-between">
                                            <div className="text-left">
                                                <p className="font-bold text-slate-800 text-sm">{item.label}</p>
                                                <p className="text-xs text-slate-500">{item.sub}</p>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <button
                                                    type="button"
                                                    aria-label={`Giảm ${item.label}`}
                                                    onClick={(e) => { e.stopPropagation(); updateGuest(item.key, -1); }}
                                                    className="w-9 h-9 rounded-full border border-slate-200 flex items-center justify-center text-slate-600 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-colors"
                                                >
                                                    <Minus size={14} />
                                                </button>
                                                <span className="w-6 text-center font-bold text-slate-900 tabular-nums">{guestCount[item.key]}</span>
                                                <button
                                                    type="button"
                                                    aria-label={`Tăng ${item.label}`}
                                                    onClick={(e) => { e.stopPropagation(); updateGuest(item.key, 1); }}
                                                    className="w-9 h-9 rounded-full border border-slate-200 flex items-center justify-center text-slate-600 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-colors"
                                                >
                                                    <Plus size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setActiveField(null)}
                                    className="w-full mt-5 py-2.5 h-10 bg-[#0C4A6E] text-white rounded-xl font-bold text-sm hover:bg-sky-900 transition-colors"
                                >
                                    Xong
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Quick destination chips */}
                    <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white/90 mr-1">Điểm đến nổi bật:</span>
                        {QUICK_TAGS.map(tag => (
                            <button
                                type="button"
                                key={tag}
                                onClick={() => {
                                    setSearchQuery(tag);
                                    handleSearch(tag);
                                }}
                                className="px-3.5 py-1.5 bg-slate-950/20 hover:bg-slate-950/35 backdrop-blur-sm rounded-full text-xs font-semibold text-white border border-white/25 transition-all"
                            >
                                {tag}
                            </button>
                        ))}
                    </div>
                </motion.div>
            </div>
        </section>
    );
};

const SearchField = ({ icon, label, active, onClick, children, hasChevron, chevronOpen, className = '' }) => (
    <div
        onClick={onClick}
        className={`flex-1 min-w-0 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl transition-colors cursor-pointer ${
            active ? 'bg-sky-50 ring-1 ring-sky-200' : 'bg-slate-50/70 xl:bg-transparent hover:bg-slate-50'
        } ${className}`}
    >
        <span className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">{label}</span>
        <div className="flex items-center gap-2 min-w-0">
            <span className="text-[#0EA5E9] shrink-0">{icon}</span>
            <div className="min-w-0 flex-1">{children}</div>
            {hasChevron && (
                <ChevronDown
                    size={14}
                    className={`ml-auto text-slate-400 shrink-0 transition-transform duration-200 ${chevronOpen ? 'rotate-180' : ''}`}
                />
            )}
        </div>
    </div>
);

const Divider = () => <div className="hidden xl:block w-px bg-slate-200/80 my-2.5 shrink-0" />;

export default HeroBanner;
