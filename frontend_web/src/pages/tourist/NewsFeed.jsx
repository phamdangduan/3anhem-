import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import CreatePostModal from '../../components/tourist/news_feed/CreatePostModal';
import Sidebar from '../../components/tourist/news_feed/Slidebar';
import RightSidebar from '../../components/tourist/news_feed/FollowerRecommend';
import FloatingMessageButton from '../../components/tourist/news_feed/FloatingMessageButton';
import { SocialDataProvider } from '../../contexts/SocialDataContext';

const NewsFeed = () => {
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [refreshTrigger, setRefreshTrigger] = useState(0);

    const refreshFeed = () => setRefreshTrigger(prev => prev + 1);

    return (
        <SocialDataProvider>
            <div className="min-h-dvh bg-slate-50/40 text-slate-900 flex justify-center overflow-x-clip">
                <div className="w-full max-w-7xl flex justify-center lg:justify-between relative md:px-4 lg:px-6">
                    <Sidebar openCreateModal={() => setIsCreateModalOpen(true)} />

                    <main className="flex-1 w-full max-w-[640px] min-h-dvh pb-20 md:pb-6 md:border-x border-slate-200/70 bg-white shadow-[0_0_40px_rgba(15,23,42,0.03)] min-w-0">
                        <Outlet context={{
                            openCreateModal: () => setIsCreateModalOpen(true),
                            refreshTrigger
                        }} />
                    </main>

                    <RightSidebar />
                </div>

                <CreatePostModal
                    isOpen={isCreateModalOpen}
                    onClose={() => setIsCreateModalOpen(false)}
                    onPostCreated={refreshFeed}
                />

                <FloatingMessageButton />
            </div>
        </SocialDataProvider>
    );
};

export default NewsFeed;
