import React, { useState, useEffect } from 'react';
import { Star, MapPin, Clock, Users, Heart, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useWishlist } from '../../../contexts/WishlistContext';
import echo from '../../../utils/echo';

const ServiceCard = ({ service, className = '' }) => {
    // Mapping backend fields to local variables
    const {
        id,
        name,
        slug,
        type,
        location,
        base_price,
        rating_avg,
        total_bookings,
        duration_days,
        duration_nights,
        max_guests,
        price_unit,
        media = [],
        tags = [],
        provider,
        media_count,
        status,
    } = service;

    const [isSuspended, setIsSuspended] = useState(status ? status !== 'active' : false);

    useEffect(() => {
        const channel = echo.channel('services');
        const listener = (e) => {
            if (e.service_id === id) {
                setIsSuspended(e.status !== 'active');
            }
        };
        channel.listen('.PublicServiceStatusUpdated', listener);
        
        return () => {
            channel.stopListening('.PublicServiceStatusUpdated', listener);
        };
    }, [id]);

    const { addToWishlist, removeFromWishlist, isInWishlist } = useWishlist();
    const isFavorited = isInWishlist(id);

    // Format data
    const price = base_price;
    const rating = rating_avg || 0;
    const soldCount = total_bookings || 0;
    const locationName = location?.name || 'Việt Nam';
    const mainImage = media.find(m => m.is_cover)?.url || media[0]?.url || 'https://images.unsplash.com/photo-1583417319070-4a69db38a482?w=800';
    
    // Price unit label
    const unitLabel = price_unit === 'per_person' ? 'người' : 'phòng';
    
    // Duration label
    const duration = (type === 'tour' && duration_days)
        ? `${duration_days} ngày ${duration_nights ? duration_nights + ' đêm' : ''}`
        : (type === 'tour' ? 'Trong ngày' : 'Lưu trú');

    const typeLabel = type === 'tour' ? 'Tour' : 'Lưu trú';
    const typeColor = type === 'tour' ? 'bg-amber-500' : 'bg-sky-600';

    const formatPrice = (p) =>
        new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(p);

    const handleFavorite = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isFavorited) {
            removeFromWishlist(id);
        } else {
            addToWishlist(service);
        }
    };

    return (
        <Link
            to={`/service/${slug}`}
            className={`group flex flex-col h-full bg-white rounded-3xl overflow-hidden shadow-[0_4px_24px_rgb(15,23,42,0.05)] hover:shadow-[0_12px_32px_rgb(12,74,110,0.12)] hover:-translate-y-1 transition-all duration-300 border border-slate-200/70 ${className}`}
        >
            {/* Image Section */}
            <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
                <img
                    src={mainImage}
                    alt={name}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />

                {/* Glassmorphism Badge: Type */}
                <div className="absolute top-3.5 left-3.5 flex flex-col gap-2">
                    <span className={`backdrop-blur-md ${type === 'tour' ? 'bg-[#EA580C]/90' : 'bg-[#0C4A6E]/90'} text-white text-[11px] font-bold px-3 py-1 rounded-full uppercase tracking-wider shadow-sm self-start`}>
                        {typeLabel}
                    </span>
                    {isSuspended && (
                        <span className="backdrop-blur-md bg-rose-600/90 text-white text-[11px] font-bold px-3 py-1 rounded-full uppercase tracking-wider shadow-sm self-start flex items-center gap-1">
                            <AlertCircle size={12} />
                            Tạm ngưng
                        </span>
                    )}
                </div>

                {/* Favorite Button */}
                <button
                    type="button"
                    onClick={handleFavorite}
                    aria-label={isFavorited ? `Bỏ lưu ${name}` : `Lưu ${name} vào yêu thích`}
                    className={`absolute top-3.5 right-3.5 w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md shadow-sm transition-all ${
                        isFavorited
                            ? 'bg-rose-500 text-white'
                            : 'bg-white/85 text-slate-600 hover:text-rose-500 hover:bg-white'
                    }`}
                >
                    <Heart size={17} className={isFavorited ? 'fill-current' : ''} />
                </button>

                {/* Sold Badge */}
                <div className="absolute bottom-3.5 left-3.5 bg-slate-950/65 backdrop-blur-sm text-white text-[11px] font-bold px-3 py-1 rounded-lg flex items-center gap-1.5 tabular-nums">
                    <Users size={12} />
                    <span>{soldCount} lượt đặt</span>
                </div>
            </div>

            {/* Content Section */}
            <div className="p-5 flex flex-col flex-grow">
                {/* Location & Rating */}
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-1 text-sky-600 text-[11px] font-bold uppercase tracking-wider">
                        <MapPin size={12} strokeWidth={2.5} />
                        <span>{locationName}</span>
                    </div>
                    <div className="flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-md">
                        <Star size={10} className="text-amber-400 fill-amber-400" />
                        <span className="text-[11px] font-bold text-amber-700">{rating}</span>
                    </div>
                </div>

                {/* Service Name */}
                <h3 className="text-slate-900 font-extrabold text-[15px] leading-snug mb-3 line-clamp-2 group-hover:text-sky-700 transition-colors">
                    {name}
                </h3>

                {/* Provider Info */}
                <div className="flex items-center gap-2 mb-4">
                    <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-500 border border-slate-200">
                        {provider?.business_name?.[0] || 'P'}
                    </div>
                    <span className="text-[12px] text-slate-400 font-medium">{provider?.business_name || 'Hệ thống'}</span>
                </div>

                {/* Tags */}
                {tags && tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-4">
                        {tags.slice(0, 2).map((t, i) => (
                            <span key={i} className="text-[10px] font-bold text-slate-500 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-100 uppercase tracking-tighter">
                                # {t}
                            </span>
                        ))}
                    </div>
                )}

                {/* Footer Info Row */}
                <div className="mt-auto pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex flex-col min-w-0">
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Từ</span>
                        <div className="flex items-baseline gap-1 flex-wrap">
                            <span className="text-[17px] font-black text-[#EA580C] tabular-nums">{formatPrice(price)}</span>
                            {type === 'hotel' || type === 'homestay' ? (
                                <span className="text-[11px] text-slate-500 font-semibold">/ đêm</span>
                            ) : (
                                <span className="text-[11px] text-slate-500 font-semibold">/ {unitLabel}</span>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-1 text-slate-500 shrink-0">
                        <Clock size={12} />
                        <span className="text-[11px] font-bold">{duration}</span>
                    </div>
                </div>
            </div>
        </Link>
    );
};


export default ServiceCard;