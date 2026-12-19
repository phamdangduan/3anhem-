import React, { useState } from 'react';
import { MessageCircle, Send, X, Search, User, MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MOCK_USERS } from '../../../pages/tourist/news_feed/mockData';

const FloatingMessageButton = () => {
    const [isOpen, setIsOpen] = useState(false);
    const navigate = useNavigate();

    const followers = MOCK_USERS.slice(0, 0);

    const handleStartSearch = () => {
        setIsOpen(false);
        navigate('/newsfeed/search');
    };

    return (
        <>
            {/* Chat Window Popup */}
            {isOpen && (
                <div className="fixed bottom-36 md:bottom-24 right-4 md:right-6 w-[calc(100vw-2rem)] sm:w-[360px] h-[480px] sm:h-[520px] bg-white rounded-3xl shadow-2xl border border-slate-200/80 flex flex-col overflow-hidden z-50">
                    {/* Header */}
                    <div className="p-5 bg-white border-b border-slate-100 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="size-10 bg-[#0C4A6E] rounded-full flex items-center justify-center text-white">
                                <MessageSquare size={18} />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Tin nhắn</h3>
                                <div className="flex items-center gap-1.5">
                                    <span className="size-2 bg-emerald-500 rounded-full" />
                                    <span className="text-xs text-slate-500 font-medium">Đang hoạt động</span>
                                </div>
                            </div>
                        </div>
                        <button
                            type="button"
                            aria-label="Đóng hộp thoại tin nhắn"
                            onClick={() => setIsOpen(false)}
                            className="size-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 transition-colors"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    {/* Chat Content */}
                    <div className="flex-1 overflow-y-auto p-4 no-scrollbar">
                        {/* Support Chat Shortcut */}
                        <button
                            type="button"
                            onClick={() => {
                                setIsOpen(false);
                                navigate('/messages?userId=00000000-0000-0000-0000-000000000000&name=Trợ lý ảo Gemini');
                            }}
                            className="w-full flex items-center gap-3 p-3 mb-4 bg-sky-50 border border-sky-200/80 rounded-2xl hover:bg-sky-100/70 transition-colors text-left"
                        >
                            <div className="size-10 bg-[#0C4A6E] rounded-full flex items-center justify-center text-white shrink-0">
                                <MessageCircle size={18} />
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="font-bold text-slate-900 text-sm">Hỗ trợ đặt chỗ trực tuyến</p>
                                <p className="text-xs text-slate-600 truncate">Hỏi lịch trình, tìm phòng &amp; kiểm tra đơn đặt</p>
                            </div>
                        </button>

                        {followers.length > 0 ? (
                            <div className="space-y-2">
                                <p className="text-xs font-bold text-slate-400 uppercase ml-2 mb-3">Người theo dõi</p>
                                {followers.map(user => (
                                    <button
                                        type="button"
                                        key={user.id}
                                        className="w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-sky-50 transition-colors"
                                    >
                                        <div className="relative">
                                            <img src={user.avatar} className="size-11 rounded-full object-cover border border-slate-100" alt="" />
                                            <span className="absolute bottom-0 right-0 size-3 bg-emerald-500 border-2 border-white rounded-full" />
                                        </div>
                                        <div className="flex-1 text-left">
                                            <p className="font-bold text-slate-900 text-sm">{user.name}</p>
                                            <p className="text-xs text-slate-500 truncate">Nhấn để bắt đầu trò chuyện</p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="py-10 flex flex-col items-center justify-center text-center px-4">
                                <div className="size-14 bg-slate-100 rounded-full flex items-center justify-center mb-4">
                                    <User size={24} className="text-slate-400" />
                                </div>
                                <h4 className="font-bold text-slate-900 mb-1.5 text-sm">Chưa có cuộc hội thoại nào</h4>
                                <p className="text-slate-500 text-xs leading-relaxed mb-6 text-pretty">
                                    Bắt đầu theo dõi bạn bè để trò chuyện cùng cộng đồng TravelBook.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleStartSearch}
                                    className="w-full h-10 bg-[#0C4A6E] text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#0284C7] transition-colors"
                                >
                                    <Search size={16} />
                                    <span>Tìm kiếm bạn bè</span>
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Footer / Search Bar */}
                    <div className="p-3.5 bg-slate-50 border-t border-slate-100">
                        <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                            <input
                                type="text"
                                aria-label="Tìm kiếm bạn bè"
                                placeholder="Tìm kiếm bạn bè..."
                                className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-[#0EA5E9] outline-none"
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* Floating Toggle Button */}
            <button
                type="button"
                aria-label={isOpen ? 'Đóng tin nhắn' : 'Mở tin nhắn'}
                onClick={() => setIsOpen(!isOpen)}
                className={`fixed bottom-20 md:bottom-6 right-4 md:right-6 px-4 h-11 ${
                    isOpen ? 'bg-slate-800' : 'bg-[#0C4A6E] hover:bg-[#0284C7]'
                } text-white rounded-full shadow-lg flex items-center justify-center gap-2 transition-colors z-40`}
            >
                {isOpen ? <X size={18} /> : <Send size={17} />}
                <span className="font-semibold text-sm">{isOpen ? 'Đóng' : 'Tin nhắn'}</span>
            </button>
        </>
    );
};

export default FloatingMessageButton;
