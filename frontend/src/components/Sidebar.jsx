import React from 'react';
import {
  LayoutDashboard,
  Package,
  Bike,
  MapPin,
  BarChart3,
  Plus,
  LogOut,
  X,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: Package },
  { id: 'riders', label: 'Riders', icon: Bike },
  { id: 'tracking', label: 'Tracking', icon: MapPin },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
];

export default function Sidebar({
  user,
  activeTab,
  onSelectTab,
  onCreateOrderClick,
  onLogout,
  badges = {},
  mobileOpen,
  onCloseMobile,
}) {
  const initials = (user?.name || 'Admin')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const content = (
    <aside className="flex h-full w-64 flex-col justify-between bg-white px-4 py-6 shadow-soft">
      <div>
        {/* User Profile Header */}
        <div className="mb-7 flex items-center justify-between px-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-coral-500 to-rose-400 text-sm font-bold text-white shadow-sm">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {user?.name || 'Ops Admin'}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {user?.email || 'admin@beram.delivery'}
              </p>
            </div>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-lavender-100 lg:hidden"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const badgeCount = badges[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  if (onCloseMobile) onCloseMobile();
                }}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-coral-500 text-white shadow-coral'
                    : 'text-slate-600 hover:bg-lavender-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-[18px] w-[18px] ${
                      isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
                    }`}
                  />
                  {item.label}
                </span>
                {typeof badgeCount === 'number' && badgeCount > 0 && (
                  <span
                    className={`flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                      isActive
                        ? 'bg-white/25 text-white'
                        : 'bg-coral-500 text-white'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Actions */}
      <div className="space-y-2.5 pt-4">
        <button
          type="button"
          onClick={() => {
            onCreateOrderClick();
            if (onCloseMobile) onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-coral-500 px-4 py-3 text-sm font-semibold text-white shadow-coral transition hover:bg-coral-600 active:scale-[0.99]"
        >
          <Plus className="h-4 w-4" />
          Create new order
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-lavender-200 px-4 py-2 text-xs font-medium text-slate-500 transition hover:bg-lavender-100 hover:text-slate-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <div className="hidden lg:block lg:h-full lg:shrink-0">{content}</div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
