import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, HelpCircle, Menu, Phone, UserCheck, X } from 'lucide-react';
import { AppNotification, AppUser } from '../types/rfq';
import { formatCompactTimestamp } from '../utils/formatters';

interface TopBarProps {
  currentUser: AppUser;
  breadcrumb: string;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onClickNotification: (notification: AppNotification) => void;
  onOpenMobileSidebar: () => void;
  onUpdateMyPhone?: (phone: string) => void;
  isGuideOpen?: boolean;
  onToggleSystemGuide?: () => void;
}

export function TopBar({
  currentUser,
  breadcrumb,
  notifications,
  onMarkAllRead,
  onClickNotification,
  onOpenMobileSidebar,
  onUpdateMyPhone,
  isGuideOpen = false,
  onToggleSystemGuide,
}: TopBarProps) {
  const [openNotif, setOpenNotif] = useState(false);
  const [openProfile, setOpenProfile] = useState(false);
  const [phoneInput, setPhoneInput] = useState(currentUser.phone ?? '');
  const [phoneSaved, setPhoneSaved] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    setPhoneInput(currentUser.phone ?? '');
    setPhoneSaved(false);
  }, [currentUser.id, currentUser.phone]);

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

  const handleSavePhone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateMyPhone) return;
    onUpdateMyPhone(phoneInput.trim());
    setPhoneSaved(true);
    setTimeout(() => {
      setOpenProfile(false);
      setPhoneSaved(false);
    }, 650);
  };

  return (
    <>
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

        {/* Right: Notifications Bell + Profile Phone Trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          {onUpdateMyPhone && (
            <button
              type="button"
              onClick={() => {
                setPhoneInput(currentUser.phone ?? '');
                setPhoneSaved(false);
                setOpenProfile(true);
              }}
              title="Edit your profile phone number for Quotation PDF signatures"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="hidden md:inline max-w-[160px] truncate">{currentUser.name}</span>
              <span className="text-slate-400 hidden sm:inline tabular-nums">
                {currentUser.phone ? `· ${currentUser.phone}` : '· Add Phone'}
              </span>
            </button>
          )}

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
                          <span className="text-xs font-semibold text-slate-900 truncate min-w-0">
                            {n.title}
                          </span>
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

          {onToggleSystemGuide && (
            <button
              type="button"
              onClick={onToggleSystemGuide}
              aria-label="Help / System Guide"
              aria-pressed={isGuideOpen}
              title="System Flow & User Guide"
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isGuideOpen
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <HelpCircle className={`w-4 h-4 ${isGuideOpen ? 'text-white' : 'text-blue-600'}`} />
              <span className="hidden sm:inline">System Guide</span>
            </button>
          )}
        </div>
      </header>

      {openProfile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  My Profile &amp; Quotation Signature
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpenProfile(false)}
                aria-label="Close profile dialog"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePhone} className="p-5 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs">
                <div className="font-semibold text-slate-900 text-sm">{currentUser.name}</div>
                <div className="text-slate-600">{currentUser.email}</div>
                <div className="text-slate-500">Role: {currentUser.role.replace(/_/g, ' ')}</div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phone / WhatsApp Number (shown on Surat Penawaran PDF)
                </label>
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setPhoneSaved(false);
                  }}
                  placeholder="+62857-1006-5623"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Appears in the &quot;Hormat kami,&quot; signature block of downloaded official Quotation PDFs.
                </p>
              </div>

              {phoneSaved && (
                <div className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  Phone number updated.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpenProfile(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  Save Phone Number
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
