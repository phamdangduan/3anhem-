import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import behaviorApi from '../../api/behaviorApi';
import { Link } from 'react-router-dom';
import { Sparkles, ArrowRight, MapPin, Star, ChevronLeft, ChevronRight } from 'lucide-react';

const RecommendedServices = () => {
    const { currentUser } = useAuth();
    const [recommendation, setRecommendation] = useState(null);
    const [loading, setLoading] = useState(true);
    const scrollRef = useRef(null);

    useEffect(() => {
        const fetchRecs = async () => {
            if (!currentUser) {
                setLoading(false);
                return;
            }

            try {
                setLoading(true);
                const res = await behaviorApi.getRecommendations();
                if (res?.success && res?.data) {
                    setRecommendation(res.data);
                }
            } catch (error) {
                console.error('Failed to fetch recommendations:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchRecs();
    }, [currentUser]);

    const scroll = (direction) => {
        if (scrollRef.current) {
            const { scrollLeft, clientWidth } = scrollRef.current;
            const scrollTo = direction === 'left'
                ? scrollLeft - clientWidth * 0.8
                : scrollLeft + clientWidth * 0.8;

            scrollRef.current.scrollTo({
                left: scrollTo,
                behavior: 'smooth'
            });
        }
    };

    if (loading || !recommendation || !recommendation.suggested_services?.length) {
        return null;
    }

    const { location_name, suggested_services } = recommendation;

    return (
        <section className="py-10 sm:py-14 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="relative rounded-3xl sm:rounded-[32px] bg-gradient-to-br from-[#F0F9FF] via-white to-orange-50/60 border border-sky-100 shadow-lg shadow-sky-950/5 p-5 sm:p-8 lg:p-12 overflow-hidden">
                    <div className="absolute -top-10 -right-10 opacity-[0.06] pointer-events-none">
                        <Sparkles size={200} className="text-[#0EA5E9]" />
                    </div>

                    <div className="relative z-10">
                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7 sm:mb-9">
                            <div>
                                <div className="inline-flex items-center gap-2 bg-[#0C4A6E] text-white px-3.5 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider mb-3">
                                    <Sparkles size={14} className="text-amber-300" />
                                    <span>Gợi ý dành riêng cho bạn</span>
                                </div>
                                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 leading-tight">
                                    Có thể bạn đang quan tâm{' '}
                                    <span className="text-[#0EA5E9]">tại {location_name}</span>
                                </h2>
                            </div>

                            {suggested_services.length > 1 && (
                                <div className="flex items-center gap-2 self-end sm:self-auto">
                                    <button
                                        type="button"
                                        aria-label="Xem gợi ý trước"
                                        onClick={() => scroll('left')}
                                        className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] flex items-center justify-center shadow-sm transition-colors"
                                    >
                                        <ChevronLeft size={20} />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Xem gợi ý tiếp theo"
                                        onClick={() => scroll('right')}
                                        className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] flex items-center justify-center shadow-sm transition-colors"
                                    >
                                        <ChevronRight size={20} />
                                    </button>
                                </div>
                            )}
                        </div>

                        <div
                            ref={scrollRef}
                            className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-2"
                        >
                            {suggested_services.map((service) => (
                                <Link
                                    key={service.id}
                                    to={`/service/${service.slug}`}
                                    className="group w-[78vw] sm:w-[290px] shrink-0 snap-start bg-white rounded-3xl border border-slate-200/70 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col"
                                >
                                    <div className="aspect-[16/10] relative overflow-hidden bg-slate-100">
                                        <img
                                            src={service.cover_image || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=400&h=300&fit=crop'}
                                            alt={service.name}
                                            loading="lazy"
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                            onError={(e) => {
                                                e.target.onerror = null;
                                                e.target.src = 'https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=400&h=300&fit=crop';
                                            }}
                                        />
                                        <div className="absolute top-3 right-3 bg-white/95 backdrop-blur-sm px-2.5 py-1 rounded-full flex items-center gap-1 text-xs font-extrabold text-slate-900 shadow-sm">
                                            <Star size={13} className="text-amber-500 fill-amber-500" />
                                            <span>{service.rating_avg || '5.0'}</span>
                                        </div>
                                    </div>

                                    <div className="p-5 flex-1 flex flex-col">
                                        <h3 className="text-base font-extrabold text-slate-900 truncate mb-1.5 group-hover:text-[#0C4A6E] transition-colors">
                                            {service.name}
                                        </h3>
                                        <div className="flex items-center gap-1.5 text-slate-500 text-xs font-semibold mb-4">
                                            <MapPin size={13} className="text-[#EA580C] shrink-0" />
                                            <span className="truncate">{location_name}</span>
                                        </div>

                                        <div className="mt-auto pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                            <div>
                                                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Giá từ</div>
                                                <div className="text-lg font-black text-[#EA580C] tabular-nums">
                                                    {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(service.base_price)}
                                                </div>
                                            </div>
                                            <div className="w-10 h-10 rounded-xl bg-sky-50 text-[#0C4A6E] group-hover:bg-[#0EA5E9] group-hover:text-white flex items-center justify-center transition-colors">
                                                <ArrowRight size={18} />
                                            </div>
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default RecommendedServices;
