import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import ServiceCard from '../services/ServiceCard';
import { ServiceCardVerticalSkeleton } from '../../common/HomeSkeletons';
import axios from 'axios';

const Accommodations = () => {
    const [accommodations, setAccommodations] = useState([]);
    const [loading, setLoading] = useState(true);
    const scrollRef = useRef(null);

    useEffect(() => {
        const fetchAccommodations = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_API_URL}/general/get/services`);
                if (response.data.success) {
                    const filtered = response.data.data.filter(s =>
                        s.type === 'hotel' || s.type === 'homestay'
                    );
                    setAccommodations(filtered);
                }
            } catch (error) {
                console.error("Lỗi khi lấy dữ liệu chỗ ở:", error);
            } finally {
                setLoading(false);
            }
        };
        fetchAccommodations();
    }, []);

    const scrollCarousel = (direction) => {
        if (!scrollRef.current) return;
        const amount = scrollRef.current.clientWidth * 0.85;
        scrollRef.current.scrollBy({
            left: direction === 'left' ? -amount : amount,
            behavior: 'smooth'
        });
    };

    if (loading) {
        return (
            <section className="py-14 sm:py-16 bg-slate-50/60">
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

    if (accommodations.length === 0) return null;

    return (
        <section className="py-14 sm:py-16 bg-slate-50/60">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 sm:mb-10">
                    <div>
                        <div className="flex items-center gap-1.5 mb-3">
                            <span className="w-8 h-1 bg-[#0EA5E9] rounded-full" />
                            <span className="w-3 h-1 bg-[#EA580C] rounded-full" />
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-1.5">
                            Chỗ ở nổi bật
                        </h2>
                        <p className="text-slate-500 font-medium text-sm">
                            Từ homestay ấm cúng đến resort nghỉ dưỡng sang trọng
                        </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3">
                        <Link
                            to="/search?type=hotel"
                            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0C4A6E] hover:text-[#0EA5E9] transition-colors"
                        >
                            <span>Xem tất cả</span>
                            <ArrowRight size={16} />
                        </Link>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                aria-label="Xem chỗ ở trước"
                                onClick={() => scrollCarousel('left')}
                                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                            >
                                <ChevronLeft size={20} />
                            </button>
                            <button
                                type="button"
                                aria-label="Xem chỗ ở tiếp theo"
                                onClick={() => scrollCarousel('right')}
                                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-all active:scale-95"
                            >
                                <ChevronRight size={20} />
                            </button>
                        </div>
                    </div>
                </div>

                <div
                    ref={scrollRef}
                    className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                    {accommodations.map(item => (
                        <div
                            key={item.id}
                            className="w-[84vw] sm:w-[calc(50%-10px)] lg:w-[calc(25%-15px)] shrink-0 snap-start"
                        >
                            <ServiceCard service={item} />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default Accommodations;
