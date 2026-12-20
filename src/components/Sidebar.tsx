import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calculator,
  ClipboardList,
  FilePlus2,
  FolderCog,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquareShare,
  Pin,
  PinOff,
  RotateCcw,
  Truck,
  UserCog,
  Users,
} from 'lucide-react';
import { toast } from '../lib/toast';
import { AppUser } from '../types/rfq';
import { isUserActive } from '../utils/formatters';
import { SalesAdminTab } from './SalesAdminPortal';
import { SuperAdminTab } from './SuperAdminConsole';

export type SalesTab = 'create' | 'ongoing' | 'reports';
export type ProductTab = 'queue' | 'multiloc' | 'reports';
export type ExecutiveTab = 'overview' | 'reports';

interface SidebarProps {
  currentUser: AppUser;
  users: AppUser[];
  salesTab: SalesTab;
  salesAdminTab: SalesAdminTab;
  productTab: ProductTab;
  executiveTab: ExecutiveTab;
  superAdminTab: SuperAdminTab;
  onSelectSalesTab: (tab: SalesTab) => void;
  onSelectSalesAdminTab: (tab: SalesAdminTab) => void;
  onSelectProductTab: (tab: ProductTab) => void;
  onSelectExecutiveTab: (tab: ExecutiveTab) => void;
  onSelectSuperAdminTab: (tab: SuperAdminTab) => void;
  onSwitchUser: (user: AppUser) => void;
  onRefreshProfiles?: () => Promise<{ ok: boolean; error?: string } | void> | void;
  onLogout: () => void;
  onResetData: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface FloatingTooltipState {
  label: string;
  top: number;
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Sidebar({
  currentUser,
  users,
  salesTab,
  salesAdminTab,
  productTab,
  executiveTab,
  superAdminTab,
  onSelectSalesTab,
  onSelectSalesAdminTab,
  onSelectProductTab,
  onSelectExecutiveTab,
  onSelectSuperAdminTab,
  onSwitchUser,
  onRefreshProfiles,
  onLogout,
  onResetData,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isClickedOpen, setIsClickedOpen] = useState(false);
  const [tooltip, setTooltip] = useState<FloatingTooltipState | null>(null);

  const isDesktopExpanded = isPinned || isHovered || isClickedOpen;
  const lastProfileErrorRef = useRef<string>('');

  const triggerProfileRefresh = useCallback(() => {
    if (!onRefreshProfiles) return;
    void Promise.resolve(onRefreshProfiles()).then((res) => {
      if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
        const msg = res.error || 'Failed to load live user status from public.profiles.';
        if (lastProfileErrorRef.current !== msg) {
          lastProfileErrorRef.current = msg;
          toast.error(msg);
        }
      } else {
        lastProfileErrorRef.current = '';
      }
    });
  }, [onRefreshProfiles]);

  useEffect(() => {
    triggerProfileRefresh();
  }, [triggerProfileRefresh]);

  useEffect(() => {
    if (isDesktopExpanded || mobileOpen) {
      triggerProfileRefresh();
    }
  }, [isDesktopExpanded, mobileOpen, triggerProfileRefresh]);

  const isSales = currentUser.role === 'SALES';
  const isSalesAdmin = currentUser.role === 'SALES_ADMIN';
  const isProductPic = currentUser.role === 'PRODUCT_PIC';
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const isB2BHead = currentUser.role === 'B2B_HEAD';
  const isExecutive =
    !isSales && !isSalesAdmin && !isProductPic && !isSuperAdmin && !isB2BHead;

  const b2bHeads = users.filter((u) => u.role === 'B2B_HEAD');
  const superAdmins = users.filter((u) => u.role === 'SUPER_ADMIN');
  const salesReps = users.filter((u) => u.role === 'SALES');
  const salesAdmins = users.filter((u) => u.role === 'SALES_ADMIN');
  const salesManagers = users.filter((u) => u.role === 'SALES_MANAGER');
  const vpSales = users.filter((u) => u.role === 'VP_SALES');
  const productPics = users.filter((u) => u.role === 'PRODUCT_PIC');
  const productManagers = users.filter((u) => u.role === 'PRODUCT_MANAGER');
  const vpProduct = users.filter((u) => u.role === 'VP_PRODUCT');

  const roleSubtitle = isSales
    ? `Sales · ${currentUser.sector}`
    : isSalesAdmin
    ? 'Sales Admin · Quotation Desk'
    : isProductPic
    ? `Product · ${currentUser.productGroup}`
    : isSuperAdmin
    ? 'Super Admin · Global'
    : isB2BHead
    ? 'B2B Head · Global (Read-Only)'
    : currentUser.role === 'SALES_MANAGER'
    ? `Sales Mgr · ${currentUser.sectors?.join(', ')}`
    : currentUser.role === 'VP_SALES'
    ? `VP Sales · ${currentUser.sectors?.join(' + ')}`
    : currentUser.role === 'PRODUCT_MANAGER'
    ? `Product Mgr · ${currentUser.productGroup}`
    : 'VP Product · All Divisions';

  const navItems: Array<{
    id: string;
    label: string;
    active: boolean;
    icon: typeof LayoutDashboard;
    onClick: () => void;
  }> = isSuperAdmin
    ? [
        {
          id: 'overview',
          label: 'Global RFQ Dashboard',
          active: superAdminTab === 'overview',
          icon: LayoutDashboard,
          onClick: () => onSelectSuperAdminTab('overview'),
        },
        {
          id: 'users',
          label: 'Manage Users',
          active: superAdminTab === 'users',
          icon: UserCog,
          onClick: () => onSelectSuperAdminTab('users'),
        },
        {
          id: 'categories',
          label: 'Manage Categories',
          active: superAdminTab === 'categories',
          icon: FolderCog,
          onClick: () => onSelectSuperAdminTab('categories'),
        },
        {
          id: 'teams',
          label: 'Teams Integration',
          active: superAdminTab === 'teams',
          icon: MessageSquareShare,
          onClick: () => onSelectSuperAdminTab('teams'),
        },
        {
          id: 'branding',
          label: 'Quotation Branding',
          active: superAdminTab === 'branding',
          icon: ImageIcon,
          onClick: () => onSelectSuperAdminTab('branding'),
        },
        {
          id: 'guide',
          label: 'System Flow & Guide',
          active: superAdminTab === 'guide',
          icon: BookOpen,
          onClick: () => onSelectSuperAdminTab('guide'),
        },
      ]
    : isSales
    ? [
        {
          id: 'create',
          label: 'Create RFQ',
          active: salesTab === 'create',
          icon: FilePlus2,
          onClick: () => onSelectSalesTab('create'),
        },
        {
          id: 'ongoing',
          label: 'On-Going RFQs',
          active: salesTab === 'ongoing',
          icon: ClipboardList,
          onClick: () => onSelectSalesTab('ongoing'),
        },
        {
          id: 'reports',
          label: 'Win/Loss & Reports',
          active: salesTab === 'reports',
          icon: BarChart3,
          onClick: () => onSelectSalesTab('reports'),
        },
      ]
    : isSalesAdmin
    ? [
        {
          id: 'multiloc',
          label: 'Shared-Pool Multi-Loc',
          active: salesAdminTab === 'multiloc',
          icon: MapPin,
          onClick: () => onSelectSalesAdminTab('multiloc'),
        },
        {
          id: 'incoming',
          label: 'Incoming Requests',
          active: salesAdminTab === 'incoming',
          icon: Inbox,
          onClick: () => onSelectSalesAdminTab('incoming'),
        },
        {
          id: 'builder',
          label: 'Quotation Builder',
          active: salesAdminTab === 'builder',
          icon: Calculator,
          onClick: () => onSelectSalesAdminTab('builder'),
        },
        {
          id: 'calculator',
          label: 'Logistics Calculator',
          active: salesAdminTab === 'calculator',
          icon: Truck,
          onClick: () => onSelectSalesAdminTab('calculator'),
        },
      ]
    : isProductPic
    ? [
        {
          id: 'queue',
          label: 'Incoming & Active Queue',
          active: productTab === 'queue',
          icon: Inbox,
          onClick: () => onSelectProductTab('queue'),
        },
        {
          id: 'multiloc',
          label: 'Multi-Location SKUs',
          active: productTab === 'multiloc',
          icon: MapPin,
          onClick: () => onSelectProductTab('multiloc'),
        },
        {
          id: 'reports',
          label: 'Win/Loss & Reports',
          active: productTab === 'reports',
          icon: BarChart3,
          onClick: () => onSelectProductTab('reports'),
        },
      ]
    : isExecutive || isB2BHead
    ? [
        {
          id: 'overview',
          label: isB2BHead ? 'Global Dashboard' : 'Executive Dashboard',
          active: executiveTab === 'overview',
          icon: LayoutDashboard,
          onClick: () => onSelectExecutiveTab('overview'),
        },
        {
          id: 'reports',
          label: 'Win/Loss & History',
          active: executiveTab === 'reports',
          icon: BarChart3,
          onClick: () => onSelectExecutiveTab('reports'),
        },
      ]
    : [];

  const portalLabel = isSales
    ? 'Sales Portal'
    : isSalesAdmin
    ? 'Sales Admin Portal'
    : isProductPic
    ? 'Product PIC Portal'
    : isSuperAdmin
    ? 'Global Administration'
    : isB2BHead
    ? 'Global Executive (Read-Only)'
    : 'Executive Monitoring (Read-Only)';

  const showTooltip = (el: HTMLElement, label: string) => {
    const rect = el.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
    });
  };

  const renderSidebarBody = (expanded: boolean, isMobileDrawer: boolean) => (
    <div
      className={`flex flex-col h-full bg-slate-900 text-slate-100 shrink-0 overflow-hidden transition-all duration-200 ${
        expanded ? 'w-64' : 'w-16'
      }`}
    >
      {/* Brand Header */}
      <div
        className={`border-b border-slate-800 flex items-center shrink-0 transition-all duration-200 ${
          expanded ? 'px-4 py-3.5 justify-between gap-2' : 'px-0 py-3.5 justify-center'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (!isMobileDrawer && !expanded) {
                setIsClickedOpen(true);
              }
            }}
            title={expanded ? 'BFBPerjuangan' : 'Expand sidebar'}
            className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0 cursor-pointer"
          >
            BF
          </button>
          {expanded && (
            <div className="min-w-0">
              <div className="font-bold text-base tracking-tight text-white truncate">
                BFBPerjuangan
              </div>
              <div className="text-[11px] text-slate-400 truncate">{roleSubtitle}</div>
            </div>
          )}
        </div>

        {expanded && !isMobileDrawer && (
          <button
            type="button"
            onClick={() => {
              const nextPinned = !isPinned;
              setIsPinned(nextPinned);
              if (!nextPinned) {
                setIsClickedOpen(false);
              }
            }}
            title={isPinned ? 'Unpin Sidebar (Auto-collapse)' : 'Pin Sidebar Open'}
            aria-label={isPinned ? 'Unpin Sidebar' : 'Pin Sidebar'}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isPinned
                ? 'bg-blue-600/20 text-blue-300 hover:bg-blue-600/30'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav
        className={`flex-1 py-4 space-y-1.5 overflow-y-auto overflow-x-hidden ${
          expanded ? 'px-3' : 'px-2'
        }`}
      >
        {expanded && (
          <div className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 truncate">
            {portalLabel}
          </div>
        )}

        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.onClick();
                if (isMobileDrawer) onCloseMobile();
              }}
              onMouseEnter={(e) => {
                if (!expanded) showTooltip(e.currentTarget, item.label);
              }}
              onMouseLeave={() => setTooltip(null)}
              title={!expanded ? item.label : undefined}
              aria-label={item.label}
              className={`w-full flex items-center rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                expanded ? 'gap-2.5 px-3 py-2.5 justify-start' : 'justify-center px-0 py-2.5'
              } ${
                item.active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {expanded && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}

        {/* Quick Account Switcher for Testing (Expanded only) */}
        {expanded && (
          <div className="pt-5 mt-5 border-t border-slate-800">
            <label
              htmlFor="sidebar-user-switcher"
              className="flex items-center gap-1.5 px-2.5 pb-2 text-[11px] font-medium text-slate-400"
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Quick Switch User ({users.filter((u) => isUserActive(u)).length})
              </span>
            </label>
            <select
              id="sidebar-user-switcher"
              value={currentUser.id}
              onFocus={() => {
                triggerProfileRefresh();
              }}
              onChange={(e) => {
                const found = users.find((u) => u.id === e.target.value);
                if (found && isUserActive(found)) onSwitchUser(found);
              }}
              className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <optgroup label="B2B Head (Global Read-Only)">
                {b2bHeads.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Super Admin">
                {superAdmins.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Sales Reps">
                {salesReps.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name} ({u.sector}){active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Sales Admins (Quotation Desk)">
                {salesAdmins.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Sales Managers (Read-Only)">
                {salesManagers.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="VP Sales (Read-Only)">
                {vpSales.map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Product PICs — HICE">
                {productPics
                  .filter((u) => u.productGroup === 'HICE')
                  .map((u) => {
                    const active = isUserActive(u);
                    return (
                      <option key={u.id} value={u.id} disabled={!active}>
                        {u.name} ({(u.assignedCategories ?? []).join(', ')})
                        {active ? '' : ' (Deactivated)'}
                      </option>
                    );
                  })}
              </optgroup>
              <optgroup label="Product PICs — General Industrial">
                {productPics
                  .filter((u) => u.productGroup === 'General Industrial')
                  .map((u) => {
                    const active = isUserActive(u);
                    return (
                      <option key={u.id} value={u.id} disabled={!active}>
                        {u.name} ({(u.assignedCategories ?? []).join(', ')})
                        {active ? '' : ' (Deactivated)'}
                      </option>
                    );
                  })}
              </optgroup>
              <optgroup label="Product Managers & VP (Read-Only)">
                {[...productManagers, ...vpProduct].map((u) => {
                  const active = isUserActive(u);
                  return (
                    <option key={u.id} value={u.id} disabled={!active}>
                      {u.name}{active ? '' : ' (Deactivated)'}
                    </option>
                  );
                })}
              </optgroup>
            </select>
          </div>
        )}
      </nav>

      {/* Bottom User Card & Controls */}
      {expanded ? (
        <div className="p-3.5 border-t border-slate-800 space-y-2.5 min-w-0 shrink-0">
          <div className="px-2 py-1 min-w-0">
            <div className="text-sm font-medium text-white truncate">{currentUser.name}</div>
            <div
              className="text-xs text-slate-400 font-sans truncate"
              title={currentUser.email}
            >
              {currentUser.email}
            </div>
            {currentUser.assignedCategories && (
              <div className="text-[11px] text-blue-300 mt-0.5 truncate">
                {currentUser.assignedCategories.join(', ')}
              </div>
            )}
            {currentUser.sectors && (
              <div className="text-[11px] text-blue-300 mt-0.5 truncate">
                Sectors: {currentUser.sectors.join(' + ')}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onResetData}
              title="Restore initial sample RFQs, users, categories, and customers"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="py-3 px-2 border-t border-slate-800 flex flex-col items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsClickedOpen(true)}
            onMouseEnter={(e) =>
              showTooltip(e.currentTarget, `${currentUser.name} (${roleSubtitle})`)
            }
            onMouseLeave={() => setTooltip(null)}
            title={`${currentUser.name} — Click to expand`}
            aria-label="User Profile"
            className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center justify-center hover:bg-slate-700 transition-colors cursor-pointer"
          >
            {getUserInitials(currentUser.name)}
          </button>
          <button
            type="button"
            onClick={onLogout}
            onMouseEnter={(e) => showTooltip(e.currentTarget, 'Sign Out')}
            onMouseLeave={() => setTooltip(null)}
            title="Sign Out"
            aria-label="Sign Out"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className="hidden lg:flex h-screen sticky top-0 z-30 no-print"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          setIsClickedOpen(false);
          setTooltip(null);
        }}
        onClick={() => {
          if (!isDesktopExpanded) {
            setIsClickedOpen(true);
          }
        }}
      >
        {renderSidebarBody(isDesktopExpanded, false)}
      </aside>

      {!isDesktopExpanded && tooltip && (
        <div
          role="tooltip"
          style={{ top: `${tooltip.top}px` }}
          className="hidden lg:block fixed left-[72px] -translate-y-1/2 z-50 pointer-events-none px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-white text-xs font-medium shadow-lg whitespace-nowrap"
        >
          {tooltip.label}
        </div>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderSidebarBody(true, true)}</div>
        </div>
      )}
    </>
  );
}
