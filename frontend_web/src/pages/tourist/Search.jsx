import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, MapPin, Star, X, ChevronDown, Grid, LayoutList } from 'lucide-react';
import ServiceCard from '../../components/tourist/services/ServiceCard';
import { MOCK_SERVICES, MOCK_LOCATIONS } from '../../data/mockServices';
import axios from 'axios';

const ALL_TYPES = [
    { value: 'all', label: 'Tất cả' },
    { value: 'tour', label: 'Tour' },
    { value: 'hotel', label: 'Lưu trú' },
];

const SORT_OPTIONS = [
    { value: 'popular', label: 'Phổ biến nhất' },
    { value: 'rating', label: 'Đánh giá cao' },
    { value: 'price_asc', label: 'Giá: Thấp → Cao' },
    { value: 'price_desc', label: 'Giá: Cao → Thấp' },
    { value: 'newest', label: 'Mới nhất' },
];

const PRICE_RANGES = [
    { label: 'Tất cả', min: 0, max: Infinity },
    { label: 'Dưới 500K', min: 0, max: 500000 },
    { label: '500K - 1 triệu', min: 500000, max: 1000000 },
    { label: '1 - 2 triệu', min: 1000000, max: 2000000 },
    { label: '2 - 5 triệu', min: 2000000, max: 5000000 },
    { label: 'Trên 5 triệu', min: 5000000, max: Infinity },
];

const DURATIONS = [
    { value: 'all', label: 'Tất cả' },
    { value: '1', label: '1 ngày' },
    { value: '2', label: '2 ngày' },
    { value: '3', label: '3 ngày' },
    { value: '5', label: '5+ ngày' },
];

const SearchPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();

    // Search & filter state
    const [services, setServices] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [guests, setGuests] = useState(0);
    const [selectedType, setSelectedType] = useState('all');
    const [selectedLocation, setSelectedLocation] = useState('all');
    const [selectedPriceRange, setSelectedPriceRange] = useState(0);
    const [selectedDuration, setSelectedDuration] = useState('all');
    const [minRating, setMinRating] = useState(0);

    // Fetch services from API
    useEffect(() => {
        const fetchServices = async () => {
            setLoading(true);
            try {
                const response = await axios.get(`${import.meta.env.VITE_API_URL}/general/get/services`);
                if (response.data.success) {
                    setServices(response.data.data);
                }
            } catch (error) {
                console.error("Lỗi khi tải danh sách dịch vụ:", error);
            } finally {
                setLoading(false);
            }
        };
        fetchServices();
    }, []);

    // Sync state with URL parameters when component mounts or URL changes
    useEffect(() => {
        const typeParam = searchParams.get('type');
        if (typeParam === 'accommodation' || typeParam === 'hotel' || typeParam === 'stay') {
            setSelectedType('hotel');
        } else if (typeParam === 'tour') {
            setSelectedType('tour');
        } else {
            setSelectedType('all');
        }

        const qParam = searchParams.get('q');
        if (qParam) {
            setSearchQuery(decodeURIComponent(qParam));
        } else {
            setSearchQuery('');
        }

        const guestsParam = searchParams.get('guests');
        if (guestsParam && !isNaN(guestsParam)) {
            setGuests(parseInt(guestsParam, 10));
        } else {
            setGuests(0);
        }
    }, [searchParams]);

    const handleTypeChange = (typeStr) => {
        setSelectedType(typeStr);
        const newParams = new URLSearchParams(searchParams);
        if (typeStr !== 'all') {
            newParams.set('type', typeStr);
        } else {
            newParams.delete('type');
        }
        setSearchParams(newParams);
    };

    // UI state
    const [showFilters, setShowFilters] = useState(false);
    const [sortBy, setSortBy] = useState('popular');
    const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
    const [showSortDropdown, setShowSortDropdown] = useState(false);
    const [showLocationDropdown, setShowLocationDropdown] = useState(false);

    // Filter & sort logic
    const filteredServices = useMemo(() => {
        let result = [...services];

        // Text search
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            result = result.filter(
                (s) =>
                    s.name.toLowerCase().includes(q) ||
                    s.location?.name?.toLowerCase().includes(q)
            );
        }

        // Guests filter (max_participants)
        if (guests > 0) {
            result = result.filter((s) => {
                const capacity = s.max_participants || 0;
                if (capacity > 0) {
                    return capacity >= guests;
                }
                return true; 
            });
        }

        // Type filter
        if (selectedType !== 'all') {
            if (selectedType === 'hotel') {
                result = result.filter((s) => s.type === 'hotel' || s.type === 'homestay');
            } else {
                result = result.filter((s) => s.type === selectedType);
            }
        }

        // Location filter
        if (selectedLocation !== 'all') {
            result = result.filter((s) => s.location?.slug === selectedLocation);
        }

        // Price filter
        const range = PRICE_RANGES[selectedPriceRange];
        if (range.min > 0 || range.max < Infinity) {
            result = result.filter((s) => s.base_price >= range.min && s.base_price <= range.max);
        }

        // Duration filter
        if (selectedDuration !== 'all') {
            result = result.filter((s) => {
                const days = s.duration_days || 1;
                if (selectedDuration === '5') return days >= 5;
                return days === parseInt(selectedDuration);
            });
        }

        // Rating filter
        if (minRating > 0) {
            result = result.filter((s) => (s.rating_avg || 0) >= minRating);
        }

        // Sort
        switch (sortBy) {
            case 'rating':
                result.sort((a, b) => (b.rating_avg || 0) - (a.rating_avg || 0));
                break;
            case 'price_asc':
                result.sort((a, b) => a.base_price - b.base_price);
                break;
            case 'price_desc':
                result.sort((a, b) => b.base_price - a.base_price);
                break;
            case 'newest':
                result.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                break;
            default:
                result.sort((a, b) => (b.total_bookings || 0) - (a.total_bookings || 0));
        }

        return result;
    }, [services, searchQuery, selectedType, selectedLocation, selectedPriceRange, selectedDuration, minRating, sortBy, guests]);

    const clearFilters = () => {
        setSearchQuery('');
        setSelectedType('all');
        setSelectedLocation('all');
        setSelectedPriceRange(0);
        setSelectedDuration('all');
        setMinRating(0);
    };

    const hasActiveFilters =
        searchQuery ||
        selectedType !== 'all' ||
        selectedLocation !== 'all' ||
        selectedPriceRange !== 0 ||
        selectedDuration !== 'all' ||
        minRating > 0;

    return (
        <div className="min-h-dvh bg-slate-50 selection:bg-sky-100 pt-16 sm:pt-20">
            {/* Clean Editorial Search Header */}
            <div className="bg-[#0C4A6E] py-8 sm:py-12 px-4">
                <div className="max-w-3xl mx-auto text-center mb-5 sm:mb-6">
                    <h1 className="text-2xl sm:text-4xl font-extrabold text-white mb-2 text-balance">
                        Khám phá Việt Nam
                    </h1>
                    <p className="text-sky-100/80 text-sm text-pretty">
                        {services.length > 0
                            ? `${services.length} tour & chỗ ở đang sẵn sàng để đặt`
                            : 'Tìm kiếm tour và chỗ ở phù hợp nhất cho chuyến đi của bạn'}
                    </p>
                </div>

                {/* Search bar */}
                <div className="max-w-3xl mx-auto">
                    <div className="bg-white rounded-2xl p-2 shadow-lg flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-slate-50 sm:bg-transparent">
                            <Search size={18} className="text-[#0284C7] shrink-0" />
                            <input
                                type="text"
                                aria-label="Tìm kiếm tour, khách sạn, địa điểm"
                                placeholder="Tìm kiếm tour, khách sạn, địa điểm..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full bg-transparent outline-none text-base sm:text-sm text-slate-800 placeholder-slate-400"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    aria-label="Xóa từ khóa tìm kiếm"
                                    onClick={() => setSearchQuery('')}
                                    className="text-slate-400 hover:text-slate-600 p-1"
                                >
                                    <X size={16} />
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowFilters(!showFilters)}
                            className={`flex items-center justify-center gap-2 px-4 h-10 rounded-xl font-semibold text-sm transition-colors ${
                                showFilters
                                    ? 'bg-[#0284C7] text-white'
                                    : 'bg-slate-100 text-slate-700 hover:bg-sky-50 hover:text-[#0C4A6E]'
                            }`}
                        >
                            <SlidersHorizontal size={16} />
                            <span>Bộ lọc</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Expanded Filters */}
            {showFilters && (
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-4">
                    <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200/80">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="font-bold text-slate-900">Bộ lọc nâng cao</h3>
                            {hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                    className="text-xs text-rose-600 font-semibold hover:underline"
                                >
                                    Xóa tất cả
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                            {/* Location */}
                            <div className="relative">
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Địa điểm</label>
                                <div
                                    onClick={() => setShowLocationDropdown(!showLocationDropdown)}
                                    className="flex items-center justify-between px-3 py-2.5 bg-gray-50 rounded-xl cursor-pointer hover:bg-gray-100 transition-colors"
                                >
                                    <span className="text-sm text-slate-700 truncate">
                                        {MOCK_LOCATIONS.find((l) => l.slug === selectedLocation)?.name || 'Chọn địa điểm'}
                                    </span>
                                    <ChevronDown size={14} className="text-gray-400 shrink-0" />
                                </div>
                                {showLocationDropdown && (
                                    <div className="absolute z-20 mt-1 w-full bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden">
                                        <div onClick={() => { setSelectedLocation('all'); setShowLocationDropdown(false); }}
                                            className={`px-3 py-2 text-sm cursor-pointer hover:bg-sky-50 ${selectedLocation === 'all' ? 'text-sky-600 font-semibold bg-sky-50' : 'text-slate-600'}`}>
                                            Tất cả
                                        </div>
                                        {MOCK_LOCATIONS.map((loc) => (
                                            <div key={loc.id} onClick={() => { setSelectedLocation(loc.slug); setShowLocationDropdown(false); }}
                                                className={`px-3 py-2 text-sm cursor-pointer hover:bg-sky-50 ${selectedLocation === loc.slug ? 'text-sky-600 font-semibold bg-sky-50' : 'text-slate-600'}`}>
                                                {loc.name} ({loc.count})
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Price Range */}
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Mức giá</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {PRICE_RANGES.map((r, i) => (
                                        <button key={i} onClick={() => setSelectedPriceRange(i)}
                                            className={`text-xs px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer ${selectedPriceRange === i ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-600 border-gray-200 hover:border-sky-400'}`}>
                                            {r.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Duration */}
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Thời gian</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {DURATIONS.map((d) => (
                                        <button key={d.value} onClick={() => setSelectedDuration(d.value)}
                                            className={`text-xs px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer ${selectedDuration === d.value ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-600 border-gray-200 hover:border-sky-400'}`}>
                                            {d.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Rating */}
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Đánh giá</label>
                                <div className="flex gap-1.5">
                                    {[0, 4, 4.5].map((r) => (
                                        <button key={r} onClick={() => setMinRating(r === minRating ? 0 : r)}
                                            className={`text-xs px-3 py-1.5 rounded-lg border transition-all flex items-center gap-1 cursor-pointer ${minRating === r ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-600 border-gray-200 hover:border-sky-400'}`}>
                                            {r === 0 ? 'Tất cả' : <><Star size={10} className="text-amber-400 fill-amber-400" />{r}+</>}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
                {/* Top bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                    <div className="flex flex-wrap items-center gap-3">
                        {/* Type tabs */}
                        <div className="flex bg-white rounded-xl p-1 shadow-sm border border-slate-200/80">
                            {ALL_TYPES.map((t) => (
                                <button
                                    type="button"
                                    key={t.value}
                                    onClick={() => handleTypeChange(t.value)}
                                    className={`px-3.5 sm:px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                                        selectedType === t.value
                                            ? 'bg-[#0C4A6E] text-white'
                                            : 'text-slate-600 hover:text-[#0C4A6E]'
                                    }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        <span className="text-sm font-medium text-slate-500 tabular-nums">
                            {filteredServices.length} kết quả
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        {/* Sort */}
                        <div className="relative">
                            <button onClick={() => setShowSortDropdown(!showSortDropdown)}
                                className="flex items-center gap-2 px-3 py-2 bg-white rounded-xl border border-gray-100 text-sm text-slate-600 hover:border-sky-300 cursor-pointer">
                                <span>{SORT_OPTIONS.find((s) => s.value === sortBy)?.label}</span>
                                <ChevronDown size={14} />
                            </button>
                            {showSortDropdown && (
                                <div className="absolute right-0 mt-1 w-48 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden z-10">
                                    {SORT_OPTIONS.map((opt) => (
                                        <button key={opt.value} onClick={() => { setSortBy(opt.value); setShowSortDropdown(false); }}
                                            className={`w-full text-left px-4 py-2.5 text-sm cursor-pointer hover:bg-sky-50 ${sortBy === opt.value ? 'text-sky-600 font-semibold bg-sky-50' : 'text-slate-600'}`}>
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* View mode */}
                        <div className="flex bg-white rounded-xl p-1 shadow-sm border border-gray-100">
                            <button onClick={() => setViewMode('grid')}
                                className={`p-2 rounded-lg transition-all cursor-pointer ${viewMode === 'grid' ? 'bg-sky-100 text-sky-600' : 'text-gray-400'}`}>
                                <Grid size={16} />
                            </button>
                            <button onClick={() => setViewMode('list')}
                                className={`p-2 rounded-lg transition-all cursor-pointer ${viewMode === 'list' ? 'bg-sky-100 text-sky-600' : 'text-gray-400'}`}>
                                <LayoutList size={16} />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Service Grid */}
                {loading ? (
                    <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5' : 'flex flex-col gap-4'}>
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                            <div key={n} className={`bg-white rounded-2xl border border-slate-100 overflow-hidden animate-pulse ${viewMode === 'list' ? 'flex gap-4 p-3 h-32' : 'h-80'}`}>
                                <div className={viewMode === 'list' ? 'w-32 h-full bg-slate-200 rounded-xl' : 'h-48 bg-slate-200'} />
                                <div className="p-4 space-y-3 flex-1">
                                    <div className="h-4 bg-slate-200 rounded w-3/4" />
                                    <div className="h-3 bg-slate-100 rounded w-1/2" />
                                    <div className="flex justify-between items-center pt-4">
                                        <div className="h-5 bg-slate-200 rounded w-1/4" />
                                        <div className="h-8 bg-slate-200 rounded w-1/4" />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : filteredServices.length > 0 ? (
                    <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5' : 'flex flex-col gap-4'}>
                        {filteredServices.map((service) => (
                            <ServiceCard
                                key={service.id}
                                service={service}
                                className={viewMode === 'list' ? 'flex-row !aspect-auto' : ''}
                            />
                        ))}
                    </div>
                ) : (
                    <div className="text-center py-16">
                        <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
                            <Search size={32} className="text-gray-300" />
                        </div>
                        <h3 className="text-lg font-bold text-slate-700 mb-1">Không tìm thấy dịch vụ phù hợp</h3>
                        <p className="text-sm text-gray-400 mb-4">Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm</p>
                        <button onClick={clearFilters} className="text-sm text-sky-600 font-semibold hover:underline cursor-pointer">
                            Xóa bộ lọc
                        </button>
                    </div>
                )}

                {/* Pagination — only shown when results exceed one page */}
                {filteredServices.length > 12 && (
                    <div className="flex justify-center mt-10">
                        <div className="flex items-center gap-2">
                            {Array.from({ length: Math.ceil(filteredServices.length / 12) }, (_, idx) => idx + 1).map((n) => (
                                <button key={n}
                                    className={`w-9 h-9 rounded-lg font-semibold text-sm transition-all cursor-pointer ${n === 1 ? 'bg-sky-600 text-white' : 'bg-white text-slate-600 border border-gray-200 hover:border-sky-300'}`}>
                                    {n}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* CSS animation */}
            <style>{`
                @keyframes slideDown {
                    from { opacity: 0; transform: translateY(-10px); }
                    to { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </div>
    );
};

export default SearchPage;