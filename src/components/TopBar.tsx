import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Menu } from 'lucide-react';
import { AppNotification, AppUser } from '../types/rfq';
import { formatCompactTimestamp } from '../utils/formatters';

interface TopBarProps {
  currentUser: AppUser;
  breadcrumb: string;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onClickNotification: (notification: AppNotification) => void;
  onOpenMobileSidebar: () => void;
}

export function TopBar({
  currentUser,
  breadcrumb,
  notifications,
  onMarkAllRead,
  onClickNotification,
  onOpenMobileSidebar,
}: TopBarProps) {
  const [openNotif, setOpenNotif] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenNotif(false);
      }
    }
    if (openNotif) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [openNotif]);

  const portalLabel =
    currentUser.role === 'SUPER_ADMIN'
      ? 'Super Admin Console'
      : currentUser.role === 'B2B_HEAD'
      ? 'B2B Head Executive'
      : currentUser.role === 'SALES'
      ? 'Sales Portal'
      : currentUser.role === 'SALES_ADMIN'
      ? 'Sales Admin Portal'
      : currentUser.role === 'PRODUCT_PIC'
      ? 'Product PIC Portal'
      : currentUser.role === 'SALES_MANAGER'
      ? 'Sales Manager Portal'
      : currentUser.role === 'VP_SALES'
      ? 'VP Sales Executive'
      : currentUser.role === 'PRODUCT_MANAGER'
      ? 'Product Manager Portal'
      : 'VP Product Executive';

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
      {/* Left: Mobile Menu + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-semibold text-slate-900 whitespace-nowrap">
            {portalLabel}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            /
          </span>
          <span className="text-slate-600 truncate">{breadcrumb}</span>
        </div>
      </div>

      {/* Right: Notifications Bell + User Context */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setOpenNotif((prev) => !prev)}
            aria-label="Notifications"
            className="relative inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bell className="w-4 h-4 text-slate-600" />
            <span className="hidden sm:inline">Notifications</span>
            {unreadCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-xs font-sans font-semibold bg-blue-600 text-white rounded-full tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>

          {openNotif && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-800">
                    Notifications
                  </h3>
                  <p className="text-xs text-slate-500">
                    {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
                  </p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No notifications yet for {currentUser.name}.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onClickNotification(n);
                        setOpenNotif(false);
                      }}
                      className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                        !n.read ? 'bg-blue-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-xs font-semibold text-slate-900 truncate min-w-0">{n.title}</span>
                        <span className="text-xs text-slate-500 font-sans tabular-nums shrink-0">
                          {formatCompactTimestamp(n.createdAt)}
                        </span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-blue-600 mt-0.5 truncate">
                        {n.rfqNumber}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">{n.message}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
