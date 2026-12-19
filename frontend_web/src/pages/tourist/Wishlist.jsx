import React from 'react';
import { Heart, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ServiceCard from '../../components/tourist/services/ServiceCard';
import { useWishlist } from '../../contexts/WishlistContext';

const Wishlist = () => {
    const { wishlist } = useWishlist();
    const navigate = useNavigate();

    if (wishlist.length === 0) {
        return (
            <div className="min-h-dvh pt-24 pb-16 px-4 bg-slate-50 flex items-center justify-center">
                <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/80 p-8 sm:p-10 text-center shadow-sm">
                    <div className="size-14 mx-auto rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-5">
                        <Heart size={26} />
                    </div>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mb-2 text-balance">
                        Danh sách yêu thích trống
                    </h1>
                    <p className="text-sm text-slate-500 mb-6 text-pretty leading-relaxed">
                        Lưu lại những khách sạn, homestay và tour bạn quan tâm để dễ dàng so sánh và đặt sau.
                    </p>
                    <button
                        type="button"
                        onClick={() => navigate('/search')}
                        className="inline-flex items-center justify-center gap-2 px-5 h-11 bg-[#0C4A6E] text-white rounded-xl text-sm font-semibold hover:bg-[#0284C7] transition-colors"
                    >
                        <span>Khám phá dịch vụ</span>
                        <ArrowRight size={16} />
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-dvh bg-slate-50 pt-24 sm:pt-28 pb-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-slate-200">
                    <div>
                        <p className="text-xs font-bold uppercase text-[#0284C7] mb-1.5">Đã lưu</p>
                        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 text-balance">
                            Danh sách yêu thích
                        </h1>
                        <p className="text-slate-500 text-sm mt-1 tabular-nums">
                            Bạn đang lưu {wishlist.length} dịch vụ.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate('/search')}
                        className="self-start sm:self-auto inline-flex items-center gap-1.5 text-sm font-bold text-[#0C4A6E] hover:text-[#0284C7] transition-colors"
                    >
                        <span>Tìm thêm dịch vụ</span>
                        <ArrowRight size={16} />
                    </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {wishlist.map(service => (
                        <ServiceCard key={service.id} service={service} />
                    ))}
                </div>
            </div>
        </div>
    );
};

export default Wishlist;
