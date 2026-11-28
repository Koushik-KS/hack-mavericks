import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FiCpu, FiMenu } from 'react-icons/fi';
import { useAuth } from '../../hooks/useAuth.js';
import { SIDEBAR_ITEMS } from '../../utils/navigation.js';
import { Sidebar } from './Sidebar.jsx';
import { SystemLlmSettingsModal } from '../settings/SystemLlmSettingsModal.jsx';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [llmModalOpen, setLlmModalOpen] = useState(false);

  const currentNavItem = SIDEBAR_ITEMS.find((item) => item.path === location.pathname);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full bg-[#F3E4C8] text-[#171411]">
      <Sidebar
        user={user}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
      />

      <div
        className={`flex min-w-0 flex-1 flex-col transition-all duration-200 ${
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        }`}
      >
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-[#D4BE9D] bg-[#F3E4C8]/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] text-[#171411] transition hover:border-[#BBA17B] lg:hidden"
            >
              <FiMenu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-[#171411] sm:text-lg">
                {currentNavItem ? currentNavItem.label : 'KNOWORA'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setLlmModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2F2842] bg-[#1E192B] px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-[#2A233D]"
            >
              <FiCpu className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
              <span>System &amp; LLM</span>
              {user?.llmSettings?.hasCustomKey && (
                <span className="h-2 w-2 rounded-full bg-teal-400" title="Custom API Key Active" />
              )}
            </button>
            <span className="hidden rounded-full border border-teal-700/40 bg-[#0B3D35] px-2.5 py-1 text-xs font-medium text-teal-300 sm:inline-flex">
              Workspace Active
            </span>
          </div>
        </header>

        {/* Main workspace content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>

      <SystemLlmSettingsModal open={llmModalOpen} onClose={() => setLlmModalOpen(false)} />
    </div>
  );
}
