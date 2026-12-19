import React, { useState, useEffect, useRef } from 'react';
import { Loader2, Copy, CheckCircle2, Tag, ChevronLeft, ChevronRight } from 'lucide-react';
import axios from 'axios';

const SpecialOffers = () => {
    const [offers, setOffers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [copiedId, setCopiedId] = useState(null);
    const scrollRef = useRef(null);

    useEffect(() => {
        const fetchCoupons = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_API_URL}/general/get/coupons`);
                if (response.data.success) {
                    setOffers(response.data.data);
                }
            } catch (error) {
                console.error("Lỗi khi lấy mã giảm giá:", error);
            } finally {
                setLoading(false);
            }
        };
        fetchCoupons();
    }, []);

    const scroll = (direction) => {
        if (scrollRef.current) {
            const container = scrollRef.current;
            const scrollAmount = direction === 'left' ? -container.offsetWidth * 0.75 : container.offsetWidth * 0.75;
            container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
    };

    const handleCopy = (code, id) => {
        navigator.clipboard.writeText(code);
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
    };

    if (loading) {
        return (
            <div className="py-14 flex items-center justify-center bg-[#F0F9FF]/60">
                <Loader2 className="animate-spin text-[#0EA5E9]" size={32} />
            </div>
        );
    }

    if (offers.length === 0) return null;

    return (
        <section className="py-14 sm:py-16 bg-gradient-to-b from-[#F0F9FF]/80 to-slate-50">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 sm:mb-10 gap-4">
                    <div>
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-100/80 text-[#EA580C] font-bold text-xs uppercase tracking-wider mb-3">
                            <Tag size={14} />
                            <span>Ưu đãi độc quyền</span>
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                            Mã giảm giá cho chuyến đi
                        </h2>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                            type="button"
                            aria-label="Xem mã giảm giá trước"
                            onClick={() => scroll('left')}
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-colors shadow-sm"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <button
                            type="button"
                            aria-label="Xem mã giảm giá tiếp theo"
                            onClick={() => scroll('right')}
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-700 hover:border-[#0EA5E9] hover:text-[#0EA5E9] transition-colors shadow-sm"
                        >
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>

                {/* Horizontal Scroll Container */}
                <div
                    ref={scrollRef}
                    className="flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                    {offers.map((offer) => (
                        <div
                            key={offer.id}
                            className="flex bg-white rounded-2xl shadow-sm border border-slate-200/70 overflow-hidden w-[84vw] sm:w-[340px] shrink-0 snap-start group hover:shadow-md hover:border-orange-200 transition-all"
                        >
                            {/* Left Part: Discount */}
                            <div className="bg-gradient-to-br from-orange-50 to-amber-50/70 text-[#EA580C] p-5 flex flex-col items-center justify-center w-[38%] border-r border-dashed border-orange-200 relative">
                                <div className="absolute -top-3.5 -right-3.5 w-7 h-7 bg-[#F0F9FF] rounded-full border-b border-l border-slate-200/70" />
                                <div className="absolute -bottom-3.5 -right-3.5 w-7 h-7 bg-slate-50 rounded-full border-t border-l border-slate-200/70" />

                                <span className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums">
                                    {offer.type === 'percent' ? `${offer.discount_value}%` : `${offer.discount_value / 1000}K`}
                                </span>
                                <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] mt-1 text-orange-600/80">
                                    GIẢM
                                </span>
                            </div>

                            {/* Right Part: Details */}
                            <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between min-w-0">
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm leading-snug mb-1.5 line-clamp-2">
                                        {offer.name || 'Ưu đãi đặt phòng & dịch vụ'}
                                    </h3>
                                    <p className="text-xs text-slate-500 font-medium">
                                        {offer.min_order_amount > 0
                                            ? `Đơn tối thiểu ${new Intl.NumberFormat('vi-VN').format(offer.min_order_amount)}đ`
                                            : 'Không yêu cầu đơn tối thiểu'}
                                    </p>
                                </div>

                                <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100">
                                    <span className="font-mono font-bold text-[#0C4A6E] bg-sky-50 px-2.5 py-1.5 rounded-lg text-xs sm:text-sm tracking-wider truncate">
                                        {offer.code}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => handleCopy(offer.code, offer.id)}
                                        aria-label={`Sao chép mã ${offer.code}`}
                                        className="w-10 h-10 shrink-0 flex items-center justify-center bg-white border border-slate-200 text-slate-600 rounded-xl hover:bg-sky-50 hover:text-[#0EA5E9] hover:border-sky-200 transition-colors"
                                        title="Sao chép mã"
                                    >
                                        {copiedId === offer.id ? <CheckCircle2 size={17} className="text-emerald-600" /> : <Copy size={16} />}
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default SpecialOffers;
