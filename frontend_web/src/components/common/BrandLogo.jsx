import React from 'react';

const BrandLogo = ({ variant = 'light', className = 'h-11 w-auto', showTagline = true }) => {
    if (variant === 'icon') {
        return (
            <img
                src="/images/logo-icon.png"
                alt="TravelBook"
                className={`object-contain select-none ${className}`}
            />
        );
    }

    if (variant === 'dark') {
        return (
            <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
                <img
                    src="/images/logo-icon.png"
                    alt="TravelBook"
                    className="h-11 w-11 object-contain shrink-0"
                />
                <div className="flex flex-col leading-none">
                    <span className="text-2xl font-black tracking-tight">
                        <span className="text-white">Travel</span>
                        <span className="text-[#FF7A00]">Book</span>
                    </span>
                    {showTagline && (
                        <span className="text-[10px] tracking-[0.18em] text-sky-200/75 font-medium mt-1">
                            — Book Your Dream Trip —
                        </span>
                    )}
                </div>
            </div>
        );
    }

    return (
        <img
            src="/images/logo.png"
            alt="TravelBook - Book Your Dream Trip"
            className={`object-contain select-none ${className}`}
        />
    );
};

export default BrandLogo;
