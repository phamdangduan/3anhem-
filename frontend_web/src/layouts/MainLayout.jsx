import React, { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Header from '../components/common/Header';
import Footer from '../components/common/Footer';
import LoginModal from '../components/common/LoginModal';
import RegisterModal from '../components/common/RegisterModal';
import { useAuth } from '../contexts/AuthContext';
import { MessageCircle } from 'lucide-react';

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

            {/* Floating Support Chat Button — chỉ hiện khi đã đăng nhập */}
            {currentUser && (
                <button
                    type="button"
                    onClick={() => navigate('/messages?userId=00000000-0000-0000-0000-000000000000&name=Trợ lý ảo Gemini')}
                    aria-label="Hỗ trợ trực tuyến"
                    title="Hỗ trợ trực tuyến"
                    className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 inline-flex items-center gap-2 px-4 h-11 rounded-full shadow-lg text-white font-semibold text-sm transition-colors duration-200 bg-[#0C4A6E] hover:bg-[#0284C7] border border-white/20"
                >
                    <MessageCircle size={18} className="shrink-0" />
                    <span className="hidden sm:inline whitespace-nowrap">
                        Hỗ trợ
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
