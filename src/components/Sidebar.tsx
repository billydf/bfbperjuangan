import {
  BarChart3,
  Calculator,
  ClipboardList,
  FilePlus2,
  FolderCog,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageSquareShare,
  RotateCcw,
  UserCog,
  Users,
} from 'lucide-react';
import { AppUser } from '../types/rfq';
import { SalesAdminTab } from './SalesAdminPortal';
import { SuperAdminTab } from './SuperAdminConsole';

export type SalesTab = 'create' | 'ongoing' | 'reports';
export type ProductTab = 'queue' | 'reports';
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
  onLogout: () => void;
  onResetData: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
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
  onLogout,
  onResetData,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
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

  const navContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100 w-[264px] shrink-0">
      {/* Brand Header */}
      <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
          BF
        </div>
        <div className="min-w-0">
          <div className="font-bold text-base tracking-tight text-white truncate">
            BFBPerjuangan
          </div>
          <div className="text-[11px] text-slate-400 truncate">{roleSubtitle}</div>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">
          {isSales
            ? 'Sales Portal'
            : isSalesAdmin
            ? 'Sales Admin Portal'
            : isProductPic
            ? 'Product PIC Portal'
            : isSuperAdmin
            ? 'Global Administration'
            : isB2BHead
            ? 'Global Executive (Read-Only)'
            : 'Executive Monitoring (Read-Only)'}
        </div>

        {isSuperAdmin && (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectSuperAdminTab('overview');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                superAdminTab === 'overview'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span>Global RFQ Dashboard</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSuperAdminTab('users');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                superAdminTab === 'users'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <UserCog className="w-4 h-4 shrink-0" />
              <span>Manage Users</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSuperAdminTab('categories');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                superAdminTab === 'categories'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <FolderCog className="w-4 h-4 shrink-0" />
              <span>Manage Categories</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSuperAdminTab('teams');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                superAdminTab === 'teams'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <MessageSquareShare className="w-4 h-4 shrink-0" />
              <span>Teams Integration</span>
            </button>
          </>
        )}

        {isSales && (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectSalesTab('create');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                salesTab === 'create'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>Create RFQ</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSalesTab('ongoing');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                salesTab === 'ongoing'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>On-Going RFQs</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSalesTab('reports');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                salesTab === 'reports'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Win/Loss & Reports</span>
            </button>
          </>
        )}

        {isSalesAdmin && (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectSalesAdminTab('incoming');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                salesAdminTab === 'incoming'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Inbox className="w-4 h-4 shrink-0" />
              <span>Incoming Requests</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSalesAdminTab('builder');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                salesAdminTab === 'builder'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" />
              <span>Quotation Builder</span>
            </button>
          </>
        )}

        {isProductPic && (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectProductTab('queue');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                productTab === 'queue'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Inbox className="w-4 h-4 shrink-0" />
              <span>Incoming & Active Queue</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectProductTab('reports');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                productTab === 'reports'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Win/Loss & Reports</span>
            </button>
          </>
        )}

        {(isExecutive || isB2BHead) && (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectExecutiveTab('overview');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                executiveTab === 'overview'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span>{isB2BHead ? 'Global Dashboard' : 'Executive Dashboard'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectExecutiveTab('reports');
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                executiveTab === 'reports'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Win/Loss & History</span>
            </button>
          </>
        )}

        {/* Quick Account Switcher for Testing */}
        <div className="pt-6 mt-6 border-t border-slate-800">
          <label
            htmlFor="sidebar-user-switcher"
            className="flex items-center gap-1.5 px-2.5 pb-2 text-[11px] font-medium text-slate-400"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Quick Switch User ({users.length})</span>
          </label>
          <select
            id="sidebar-user-switcher"
            value={currentUser.id}
            onChange={(e) => {
              const found = users.find((u) => u.id === e.target.value);
              if (found) onSwitchUser(found);
            }}
            className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <optgroup label="B2B Head (Global Read-Only)">
              {b2bHeads.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Super Admin">
              {superAdmins.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Sales Reps">
              {salesReps.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.sector})
                </option>
              ))}
            </optgroup>
            <optgroup label="Sales Admins (Quotation Desk)">
              {salesAdmins.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Sales Managers (Read-Only)">
              {salesManagers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="VP Sales (Read-Only)">
              {vpSales.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Product PICs — HICE">
              {productPics
                .filter((u) => u.productGroup === 'HICE')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({(u.assignedCategories ?? []).join(', ')})
                  </option>
                ))}
            </optgroup>
            <optgroup label="Product PICs — General Industrial">
              {productPics
                .filter((u) => u.productGroup === 'General Industrial')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({(u.assignedCategories ?? []).join(', ')})
                  </option>
                ))}
            </optgroup>
            <optgroup label="Product Managers & VP (Read-Only)">
              {[...productManagers, ...vpProduct].map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </nav>

      {/* Bottom User Card & Controls */}
      <div className="p-3.5 border-t border-slate-800 space-y-2.5 min-w-0">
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
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex h-screen sticky top-0 no-print">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
