import React from 'react';
import { Link } from 'react-router-dom';
import { Facebook, Instagram, Twitter, Globe, Phone, Mail, MapPin } from 'lucide-react';
import BrandLogo from './BrandLogo';

const SOCIAL_LINKS = [
    { Icon: Facebook, label: 'Facebook TravelBook' },
    { Icon: Instagram, label: 'Instagram TravelBook' },
    { Icon: Twitter, label: 'Twitter TravelBook' },
    { Icon: Globe, label: 'Website TravelBook' },
];

const Footer = () => {
    return (
        <footer className="bg-gradient-to-br from-[#0C4A6E] via-slate-900 to-slate-950 text-white pt-14 sm:pt-16 pb-8 border-t border-white/10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 mb-12">
                    <div className="sm:col-span-2 lg:col-span-1">
                        <BrandLogo variant="dark" className="mb-4" />
                        <p className="text-sky-100/75 text-sm leading-relaxed mb-6 max-w-xs">
                            Kết nối bạn với những hành trình đáng nhớ, chỗ nghỉ chọn lọc và cộng đồng du lịch sôi nổi trên khắp Việt Nam.
                        </p>
                        <div className="flex items-center gap-2.5">
                            {SOCIAL_LINKS.map(({ Icon, label }) => (
                                <a
                                    key={label}
                                    href="#footer"
                                    aria-label={label}
                                    className="w-10 h-10 flex items-center justify-center bg-white/10 rounded-xl text-sky-100/80 hover:text-white hover:bg-[#0EA5E9] transition-all duration-200"
                                >
                                    <Icon size={18} />
                                </a>
                            ))}
                        </div>
                    </div>

                    <div>
                        <h4 className="font-bold text-white mb-4 uppercase text-xs tracking-widest">Khám phá</h4>
                        <ul className="space-y-3 text-sm text-sky-100/75">
                            <li><Link to="/" className="hover:text-white transition-colors">Trang chủ</Link></li>
                            <li><Link to="/search?type=tour" className="hover:text-white transition-colors">Tour & Hoạt động</Link></li>
                            <li><Link to="/search?type=hotel" className="hover:text-white transition-colors">Khách sạn & Homestay</Link></li>
                            <li><Link to="/newsfeed" className="hover:text-white transition-colors">Cộng đồng du lịch</Link></li>
                        </ul>
                    </div>

                    <div>
                        <h4 className="font-bold text-white mb-4 uppercase text-xs tracking-widest">Hỗ trợ</h4>
                        <ul className="space-y-3 text-sm text-sky-100/75">
                            <li><Link to="/search" className="hover:text-white transition-colors">Tìm kiếm dịch vụ</Link></li>
                            <li><a href="#footer" className="hover:text-white transition-colors">Trung tâm trợ giúp</a></li>
                            <li><a href="#footer" className="hover:text-white transition-colors">Điều khoản sử dụng</a></li>
                            <li><a href="#footer" className="hover:text-white transition-colors">Chính sách bảo mật</a></li>
                        </ul>
                    </div>

                    <div>
                        <h4 className="font-bold text-white mb-4 uppercase text-xs tracking-widest">Liên hệ</h4>
                        <ul className="space-y-3 text-sm text-sky-100/75">
                            <li className="flex items-center gap-2.5">
                                <Phone size={15} className="text-[#38BDF8] shrink-0" />
                                <span>Hotline: 1900 6868</span>
                            </li>
                            <li className="flex items-start gap-2.5">
                                <Mail size={15} className="text-[#38BDF8] shrink-0 mt-0.5" />
                                <span className="text-[13px] leading-snug [overflow-wrap:anywhere]">sociatravelbooking.business@gmail.com</span>
                            </li>
                            <li className="flex items-center gap-2.5">
                                <MapPin size={15} className="text-[#38BDF8] shrink-0" />
                                <span>Đà Nẵng, Việt Nam</span>
                            </li>
                        </ul>
                    </div>
                </div>

                <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row justify-between items-center gap-4 text-center sm:text-left">
                    <p className="text-sm text-sky-100/60">© 2026 TravelBook. All rights reserved.</p>
                    <div className="flex flex-wrap justify-center gap-6 text-sm text-sky-100/60">
                        <a href="#footer" className="hover:text-white transition-colors">Về chúng tôi</a>
                        <a href="#footer" className="hover:text-white transition-colors">Chính sách bảo mật</a>
                        <a href="#footer" className="hover:text-white transition-colors">Điều khoản</a>
                    </div>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
