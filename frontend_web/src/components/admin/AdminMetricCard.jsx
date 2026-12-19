import React from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';

const ICON_TONES = {
    sky: 'bg-sky-50 text-[#0284C7] ring-1 ring-sky-200/70',
    blue: 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/70',
    indigo: 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/70',
    emerald: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70',
    amber: 'bg-amber-50 text-amber-600 ring-1 ring-amber-200/70',
    rose: 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/70',
    violet: 'bg-sky-50 text-[#0C4A6E] ring-1 ring-sky-200/70',
    slate: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/80',
};

const AdminMetricCard = ({ label, value, icon: Icon, change, trend, color = 'sky', onClick }) => {
    const toneClass = ICON_TONES[color] || ICON_TONES.sky;

    return (
        <div
            onClick={onClick}
            className={`bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs transition-colors duration-200 ${
                onClick ? 'cursor-pointer hover:border-sky-300' : 'hover:border-slate-300'
            }`}
        >
            <div className="flex items-center justify-between gap-3 mb-4">
                <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${toneClass}`}>
                    {Icon && <Icon size={20} strokeWidth={2} />}
                </div>
                {change && (
                    <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                            trend === 'down'
                                ? 'text-rose-700 bg-rose-50'
                                : 'text-emerald-700 bg-emerald-50'
                        }`}
                    >
                        {trend === 'down' ? <TrendingDown size={12} /> : <TrendingUp size={12} />}
                        {change}
                    </span>
                )}
            </div>
            <div>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums leading-tight">{value}</p>
                <p className="text-xs font-semibold text-slate-500 mt-1">{label}</p>
            </div>
        </div>
    );
};

export default AdminMetricCard;
