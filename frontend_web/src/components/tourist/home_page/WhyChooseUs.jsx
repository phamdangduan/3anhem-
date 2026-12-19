import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, Headphones, ShieldCheck } from 'lucide-react';

const WhyChooseUs = () => {
    return (
        <section className="py-16 sm:py-24 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                {/* Editorial Section Header */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10 sm:mb-12">
                    <div className="max-w-xl">
                        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#0284C7] mb-2.5">
                            Cam kết từ TravelBook
                        </p>
                        <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-[1.15]">
                            Đặt chỗ nhanh gọn, trải nghiệm thật từ cộng đồng
                        </h2>
                    </div>
                    <p className="text-sm sm:text-base text-slate-500 max-w-md leading-relaxed">
                        Mọi khách sạn, homestay và tour bản địa đều được kiểm duyệt trực tiếp kèm đánh giá thật từ người đã đi.
                    </p>
                </div>

                {/* Asymmetric Editorial Bento Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Full-bleed Photo Story Card */}
                    <div className="lg:col-span-5 relative rounded-3xl overflow-hidden min-h-[360px] sm:min-h-[420px] flex flex-col justify-between p-6 sm:p-8 group">
                        <img
                            src="/images/hoi-an.jpg"
                            alt="Trải nghiệm du lịch Việt Nam cùng TravelBook"
                            loading="lazy"
                            className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/15" />

                        <div className="relative z-10 flex items-center justify-between">
                            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-xs font-semibold text-white">
                                Đối tác xác thực trên toàn quốc
                            </span>
                        </div>

                        <div className="relative z-10 mt-auto">
                            <div className="grid grid-cols-3 gap-3 pb-5 mb-5 border-b border-white/20">
                                <div>
                                    <p className="text-xl sm:text-2xl font-black text-white tabular-nums">10K+</p>
                                    <p className="text-[11px] text-white/75 font-medium">Lượt đặt chỗ</p>
                                </div>
                                <div>
                                    <p className="text-xl sm:text-2xl font-black text-[#FCD34D] tabular-nums">4.9/5</p>
                                    <p className="text-[11px] text-white/75 font-medium">Đánh giá thật</p>
                                </div>
                                <div>
                                    <p className="text-xl sm:text-2xl font-black text-white tabular-nums">63</p>
                                    <p className="text-[11px] text-white/75 font-medium">Điểm đến VN</p>
                                </div>
                            </div>

                            <h3 className="text-xl sm:text-2xl font-bold text-white leading-snug mb-4">
                                Lên lịch trình trọn gói chỉ trong vài phút.
                            </h3>

                            <Link
                                to="/search"
                                className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-white text-slate-900 font-bold text-sm hover:bg-[#FBBF24] transition-colors"
                            >
                                <span>Khám phá ngay</span>
                                <ArrowUpRight size={16} />
                            </Link>
                        </div>
                    </div>

                    {/* Right: Structured Proof Bento */}
                    <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
                        {/* Top Full-Width Deep Ocean Card */}
                        <div className="sm:col-span-2 rounded-3xl bg-[#0C4A6E] text-white p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
                            <div className="absolute -right-12 -bottom-12 w-48 h-48 rounded-full bg-[#38BDF8]/15 blur-2xl pointer-events-none" />

                            <div className="relative z-10 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                                <div className="max-w-md">
                                    <div className="inline-flex items-center gap-1.5 text-sky-300 text-xs font-bold uppercase tracking-wider mb-2">
                                        <ShieldCheck size={15} />
                                        <span>Bảo vệ đặt chỗ</span>
                                    </div>
                                    <h3 className="text-xl sm:text-2xl font-extrabold leading-snug mb-2">
                                        Thanh toán minh bạch, không phí ẩn
                                    </h3>
                                    <p className="text-sm text-sky-100/80 leading-relaxed">
                                        Giá hiển thị là giá cuối cùng. Xác nhận booking tức thì và chính sách hoàn hủy rõ ràng ngay trên đơn đặt chỗ.
                                    </p>
                                </div>

                                <div className="shrink-0 sm:text-right">
                                    <span className="text-3xl sm:text-4xl font-black text-[#FCD34D] tabular-nums">100%</span>
                                    <p className="text-xs text-sky-200/80 font-medium mt-0.5">Kiểm duyệt đối tác</p>
                                </div>
                            </div>

                            <div className="relative z-10 mt-6 pt-5 border-t border-white/15 flex flex-wrap gap-x-6 gap-y-2 text-xs sm:text-sm font-medium text-sky-100">
                                <span className="inline-flex items-center gap-1.5">
                                    <Check size={15} className="text-[#38BDF8]" />
                                    Xác nhận tức thì
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <Check size={15} className="text-[#38BDF8]" />
                                    Hoàn hủy minh bạch
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <Check size={15} className="text-[#38BDF8]" />
                                    Hóa đơn điện tử rõ ràng
                                </span>
                            </div>
                        </div>

                        {/* Bottom-Left: Direct Pricing Editorial Card */}
                        <div className="rounded-3xl bg-slate-50 border border-slate-200/80 p-6 sm:p-7 flex flex-col justify-between">
                            <div className="flex items-baseline justify-between mb-6">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                    Giá trực tiếp
                                </span>
                                <span className="text-2xl font-black text-[#0284C7] tabular-nums">-45%</span>
                            </div>
                            <div>
                                <h3 className="text-lg font-extrabold text-slate-900 mb-2">
                                    Ưu đãi thẳng từ nhà cung cấp
                                </h3>
                                <p className="text-sm text-slate-600 leading-relaxed">
                                    Kết nối trực tiếp chủ homestay và đơn vị lữ hành bản địa, kết hợp mã giảm giá độc quyền theo mùa.
                                </p>
                            </div>
                        </div>

                        {/* Bottom-Right: Community + 24/7 Support Card */}
                        <div className="rounded-3xl bg-[#F0F9FF] border border-sky-200/70 p-6 sm:p-7 flex flex-col justify-between">
                            <div className="flex items-center justify-between mb-6">
                                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0C4A6E]">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                    Trực tuyến 24/7
                                </span>
                                <Headphones size={18} className="text-[#0284C7]" />
                            </div>
                            <div>
                                <h3 className="text-lg font-extrabold text-slate-900 mb-2">
                                    Cộng đồng thật &amp; Trợ lý AI
                                </h3>
                                <p className="text-sm text-slate-600 leading-relaxed">
                                    Xem review ảnh thật từ cộng đồng du lịch trước khi đặt và nhận hỗ trợ tức thời xuyên suốt chuyến đi.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default WhyChooseUs;
