import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import locationApi from '../../../api/locationApi';
import { MapPin, ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';
import { DestinationCardSkeleton } from '../../common/HomeSkeletons';

const TrendingDestinations = () => {
    const navigate = useNavigate();
    const [destinations, setDestinations] = useState([]);
    const [loading, setLoading] = useState(true);
    const scrollRef = useRef(null);

    useEffect(() => {
        const fetchPopularLocations = async () => {
            try {
                let response = await locationApi.getAll({ is_popular: 1 });
                if (response.success && response.data.length === 0) {
                    response = await locationApi.getAll({ limit: 8 });
                }
                if (response.success) {
                    setDestinations(response.data);
                }
            } catch (error) {
                console.error('Lỗi khi tải địa điểm thịnh hành:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchPopularLocations();
    }, []);

    const scrollCarousel = (direction) => {
        if (!scrollRef.current) return;
        const amount = scrollRef.current.clientWidth * 0.8;
        scrollRef.current.scrollBy({
            left: direction === 'left' ? -amount : amount,
            behavior: 'smooth'
        });
    };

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
                            <DestinationCardSkeleton key={i} />
                        ))}
                    </div>
                </div>
            </section>
        );
    }

    if (destinations.length === 0) return null;

    return (
        <section className="py-14 sm:py-16 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 sm:mb-10">
                    <div>
                        <div className="flex items-center gap-1.5 mb-3">
                            <span className="w-8 h-1 bg-[#0EA5E9] rounded-full" />
                            <span className="w-3 h-1 bg-[#EA580C] rounded-full" />
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-1.5">
                            Điểm đến thịnh hành
                        </h2>
                        <p className="text-slate-500 font-medium text-sm">
                            Khám phá những vùng đất được du khách yêu thích nhất
                        </p>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                            type="button"
                            aria-label="Xem điểm đến trước"
                            onClick={() => scrollCarousel('left')}
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <button
                            type="button"
                            aria-label="Xem điểm đến tiếp theo"
                            onClick={() => scrollCarousel('right')}
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                        >
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>

                {/* Responsive Snap Carousel */}
                <div
                    ref={scrollRef}
                    className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                    {destinations.map((dest, i) => (
                        <button
                            type="button"
                            key={dest.id || i}
                            onClick={() => navigate(`/search?q=${encodeURIComponent(dest.name)}`)}
                            className="relative w-[78vw] sm:w-[calc(50%-10px)] lg:w-[calc(25%-15px)] h-[320px] sm:h-[360px] shrink-0 snap-start rounded-3xl overflow-hidden group text-left shadow-md hover:shadow-xl transition-all duration-300"
                        >
                            {dest.image_url ? (
                                <img
                                    src={dest.image_url}
                                    loading="lazy"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                                    alt={dest.name}
                                />
                            ) : (
                                <div className="w-full h-full bg-gradient-to-br from-sky-100 to-slate-200 flex items-center justify-center">
                                    <MapPin size={48} className="text-slate-400" />
                                </div>
                            )}

                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />

                            <div className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/20 backdrop-blur-md text-white flex items-center justify-center opacity-90 group-hover:bg-[#0EA5E9] transition-colors">
                                <ArrowUpRight size={18} />
                            </div>

                            <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                                <div className="inline-flex items-center gap-1.5 text-sky-200 text-xs font-semibold mb-1.5">
                                    <MapPin size={13} />
                                    <span>Việt Nam</span>
                                </div>
                                <h3 className="text-xl sm:text-2xl font-extrabold text-white leading-tight mb-1">
                                    {dest.name}
                                </h3>
                                {dest.description && (
                                    <p className="text-xs sm:text-sm text-white/80 line-clamp-2 leading-relaxed">
                                        {dest.description}
                                    </p>
                                )}
                            </div>
                        </button>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default TrendingDestinations;
