import React, { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Header from '../components/common/Header';
import Footer from '../components/common/Footer';
import LoginModal from '../components/common/LoginModal';
import RegisterModal from '../components/common/RegisterModal';
import { useAuth } from '../contexts/AuthContext';
import { Sparkles } from 'lucide-react';

const MainLayout = () => {
    const [activeModal, setActiveModal] = useState(null);
    const { currentUser } = useAuth();
    const navigate = useNavigate();

    const openLogin = () => setActiveModal('login');
    const openRegister = () => setActiveModal('register');
    const closeModal = () => setActiveModal(null);

    return (
        <div className="min-h-dvh flex flex-col bg-white text-slate-900 selection:bg-sky-100 selection:text-[#0C4A6E] overflow-x-clip">
            <Header onLoginClick={openLogin} />

            <main className="flex-grow">
                <Outlet context={{ openLogin, openRegister }} />
            </main>

            <Footer />

            {/* Floating Gemini AI Chat Button — chỉ hiện khi đã đăng nhập */}
            {currentUser && (
                <button
                    type="button"
                    onClick={() => navigate('/messages?userId=00000000-0000-0000-0000-000000000000&name=Trợ lý ảo Gemini')}
                    aria-label="Chat với Trợ lý ảo Gemini AI"
                    title="Chat với Trợ lý ảo Gemini AI"
                    className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[90] group flex items-center gap-2 px-4 py-3 min-h-[48px] rounded-full shadow-xl text-white font-bold text-sm transition-all duration-300 hover:scale-105 bg-gradient-to-r from-[#0EA5E9] to-[#0C4A6E] ring-2 ring-white/40 hover:shadow-sky-500/30"
                >
                    <Sparkles size={18} className="text-amber-300 shrink-0" />
                    <span className="hidden sm:inline whitespace-nowrap">
                        Trợ lý AI
                    </span>
                </button>
            )}

            <LoginModal
                isOpen={activeModal === 'login'}
                onClose={closeModal}
                onSwitchToRegister={openRegister}
            />
            <RegisterModal
                isOpen={activeModal === 'register'}
                onClose={closeModal}
                onSwitchToLogin={openLogin}
            />
        </div>
    );
};

export default MainLayout;
