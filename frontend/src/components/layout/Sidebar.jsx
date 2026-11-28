import { NavLink } from 'react-router-dom';
import {
  FiChevronLeft,
  FiChevronRight,
  FiLogOut,
  FiX,
} from 'react-icons/fi';
import { SIDEBAR_ITEMS } from '../../utils/navigation.js';
import { BrandLogo } from '../common/BrandLogo.jsx';

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Sidebar({
  user,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onLogout,
  isLoggingOut,
}) {
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#171411]/40 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Navigation"
        className={`fixed inset-y-0 left-0 z-50 lg:z-40 flex h-screen flex-col border-r border-[#D4BE9D] bg-[#F1E2C7] transition-all duration-200 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-72' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Top brand bar */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#D4BE9D] px-4">
          <NavLink
            to="/dashboard"
            onClick={onCloseMobile}
            className="min-w-0 focus:outline-none"
          >
            <BrandLogo compact={collapsed && !mobileOpen} />
          </NavLink>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-7 w-7 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411] focus:outline-none focus:ring-2 focus:ring-violet-500/30 lg:flex"
          >
            {collapsed ? (
              <FiChevronRight className="h-4 w-4" />
            ) : (
              <FiChevronLeft className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:text-[#171411] lg:hidden"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>

        {/* Locked 11-item navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const isCompactDesktop = collapsed && !mobileOpen;

            return (
              <NavLink
                key={item.key}
                to={item.path}
                onClick={onCloseMobile}
                title={
                  isCompactDesktop
                    ? `${item.label}${!item.implemented ? ` (Phase ${item.phase})` : ''}`
                    : undefined
                }
                className={({ isActive }) =>
                  `group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-violet-500/30 ${
                    isActive
                      ? 'bg-violet-500/15 text-[#4C1D95] border border-violet-400/45 shadow-xs'
                      : 'text-[#171411] border border-transparent hover:bg-[#E7D4B5]/70 hover:text-[#171411]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 transition ${
                          isActive
                            ? 'text-violet-700'
                            : 'text-[#625644] group-hover:text-[#171411]'
                        }`}
                        aria-hidden="true"
                      />
                      {!isCompactDesktop && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCompactDesktop && !item.implemented && (
                      <span
                        className={`ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium border ${
                          isActive
                            ? 'border-violet-400/40 bg-violet-500/15 text-violet-800'
                            : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644]'
                        }`}
                      >
                        P{item.phase}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom user profile & logout */}
        <div className="shrink-0 border-t border-[#D4BE9D] p-3">
          {collapsed && !mobileOpen ? (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${user?.name || 'User'} (${user?.email || ''})`}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 border border-violet-500/30 text-xs font-semibold text-violet-800"
              >
                {getInitials(user?.name)}
              </div>
              <button
                type="button"
                onClick={onLogout}
                disabled={isLoggingOut}
                title="Sign out"
                aria-label="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-rose-400 hover:bg-rose-500/10 hover:text-rose-700 disabled:opacity-50"
              >
                <FiLogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 border border-violet-500/30 text-xs font-semibold text-violet-800">
                  {getInitials(user?.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#171411]">
                    {user?.name || 'Learner'}
                  </p>
                  <p className="truncate text-xs text-[#625644]">{user?.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                disabled={isLoggingOut}
                className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-[#D4BE9D] bg-[#F3E4C8] px-3 py-1.5 text-xs font-medium text-[#171411] transition hover:border-rose-400 hover:bg-rose-500/10 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FiLogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isLoggingOut ? 'Signing out...' : 'Sign out'}</span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
