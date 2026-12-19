import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import ServiceCard from '../services/ServiceCard';
import { ServiceCardVerticalSkeleton } from '../../common/HomeSkeletons';
import axios from 'axios';

const PopularActivities = () => {
    const [activeLocation, setActiveLocation] = useState('Tất cả');
    const [tours, setTours] = useState([]);
    const [locations, setLocations] = useState(['Tất cả']);
    const [loading, setLoading] = useState(true);
    const scrollRef = useRef(null);

    useEffect(() => {
        const fetchTours = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_API_URL}/general/get/services`);
                if (response.data.success) {
                    const filtered = response.data.data.filter(s => s.type === 'tour');
                    setTours(filtered);

                    const uniqueLocations = [...new Set(filtered.map(t => t.location?.name).filter(Boolean))];
                    setLocations(['Tất cả', ...uniqueLocations]);
                }
            } catch (error) {
                console.error("Lỗi khi lấy dữ liệu tour:", error);
            } finally {
                setLoading(false);
            }
        };
        fetchTours();
    }, []);

    const scrollCarousel = (direction) => {
        if (!scrollRef.current) return;
        const amount = scrollRef.current.clientWidth * 0.85;
        scrollRef.current.scrollBy({
            left: direction === 'left' ? -amount : amount,
            behavior: 'smooth'
        });
    };

    const filteredTours = activeLocation === 'Tất cả'
        ? tours
        : tours.filter(t => t.location?.name === activeLocation);

    if (loading) {
        return (
            <section className="py-14 sm:py-16 bg-white">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="mb-8 sm:mb-10 space-y-3">
                        <div className="w-12 h-1.5 bg-sky-100 rounded-full" />
                        <div className="h-9 w-64 bg-slate-100 rounded-lg animate-pulse" />
                        <div className="h-4 w-48 bg-slate-100 rounded-lg animate-pulse" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        {[...Array(4)].map((_, i) => (
                            <ServiceCardVerticalSkeleton key={i} />
                        ))}
                    </div>
                </div>
            </section>
        );
    }

    if (tours.length === 0) return null;

    return (
        <section className="py-14 sm:py-16 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 sm:mb-8">
                    <div>
                        <div className="flex items-center gap-1.5 mb-3">
                            <span className="w-8 h-1 bg-[#0EA5E9] rounded-full" />
                            <span className="w-3 h-1 bg-[#EA580C] rounded-full" />
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-1.5">
                            Hoạt động phổ biến
                        </h2>
                        <p className="text-slate-500 font-medium text-sm">
                            Khám phá những tour và trải nghiệm bản địa đáng thử nhất
                        </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3">
                        <Link
                            to="/search?type=tour"
                            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0C4A6E] hover:text-[#0EA5E9] transition-colors"
                        >
                            <span>Xem tất cả</span>
                            <ArrowRight size={16} />
                        </Link>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                aria-label="Xem hoạt động trước"
                                onClick={() => scrollCarousel('left')}
                                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                            >
                                <ChevronLeft size={20} />
                            </button>
                            <button
                                type="button"
                                aria-label="Xem hoạt động tiếp theo"
                                onClick={() => scrollCarousel('right')}
                                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                            >
                                <ChevronRight size={20} />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Filter Locations */}
                <div className="flex gap-2 mb-7 overflow-x-auto pb-2 scrollbar-hide">
                    {locations.map(loc => (
                        <button
                            type="button"
                            key={loc}
                            onClick={() => {
                                setActiveLocation(loc);
                                if (scrollRef.current) {
                                    scrollRef.current.scrollTo({ left: 0, behavior: 'smooth' });
                                }
                            }}
                            className={`px-4 py-2 min-h-[40px] rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
                                activeLocation === loc
                                    ? 'bg-[#0C4A6E] text-white shadow-md shadow-sky-900/15'
                                    : 'bg-slate-100/80 text-slate-600 hover:bg-sky-50 hover:text-[#0C4A6E]'
                            }`}
                        >
                            {loc}
                        </button>
                    ))}
                </div>

                {/* Responsive Snap Carousel */}
                <div
                    ref={scrollRef}
                    className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                    {filteredTours.map(tour => (
                        <div
                            key={tour.id}
                            className="w-[84vw] sm:w-[calc(50%-10px)] lg:w-[calc(25%-15px)] shrink-0 snap-start"
                        >
                            <ServiceCard service={tour} />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default PopularActivities;
