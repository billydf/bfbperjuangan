import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  Eye,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AppUser } from '../types/rfq';

interface LoginPageProps {
  users: AppUser[];
  onLogin: (user: AppUser) => void;
}

type DirectoryTab = 'sales' | 'product' | 'admin';

export function LoginPage({ users, onLogin }: LoginPageProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>('super-admin');
  const [directoryTab, setDirectoryTab] = useState<DirectoryTab>('sales');

  const b2bHeads = users.filter((u) => u.role === 'B2B_HEAD');
  const superAdmins = users.filter((u) => u.role === 'SUPER_ADMIN');
  const salesReps = users.filter((u) => u.role === 'SALES');
  const salesAdmins = users.filter((u) => u.role === 'SALES_ADMIN');
  const salesManagers = users.filter((u) => u.role === 'SALES_MANAGER');
  const vpSales = users.filter((u) => u.role === 'VP_SALES');
  const productPics = users.filter((u) => u.role === 'PRODUCT_PIC');
  const productManagers = users.filter((u) => u.role === 'PRODUCT_MANAGER');
  const vpProduct = users.filter((u) => u.role === 'VP_PRODUCT');

  const salesOrgCount =
    salesReps.length + salesAdmins.length + salesManagers.length + vpSales.length;
  const productOrgCount = productPics.length + productManagers.length + vpProduct.length;

  const selectedUser = users.find((u) => u.id === selectedUserId) ?? users[0];

  const handleQuickLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUser) onLogin(selectedUser);
  };

  const getRoleBadge = (user: AppUser) => {
    switch (user.role) {
      case 'B2B_HEAD':
        return 'B2B Head · Global (Read-Only)';
      case 'SUPER_ADMIN':
        return 'Super Admin · Global';
      case 'SALES':
        return `Sales · ${user.sector}`;
      case 'SALES_ADMIN':
        return 'Sales Admin · Quotation Desk';
      case 'SALES_MANAGER':
        return `Sales Manager · ${user.sectors?.join(', ')}`;
      case 'VP_SALES':
        return `VP Sales · ${user.sectors?.join(' + ')}`;
      case 'PRODUCT_PIC':
        return `Product PIC · ${user.productGroup}`;
      case 'PRODUCT_MANAGER':
        return `Product Manager · ${user.productGroup}`;
      case 'VP_PRODUCT':
        return 'VP Product · All Groups';
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-display font-bold text-sm">
              BF
            </div>
            <span className="font-display font-bold text-lg tracking-tight text-slate-900">
              BFBPerjuangan
            </span>
          </div>
          <div className="text-xs text-slate-500 hidden sm:block whitespace-nowrap">
            Enterprise RFQ & Multi-Tier Organizational Workspace
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Quick Switcher Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="mb-6">
            <p className="text-xs font-medium text-blue-600 mb-1.5">Portal Access</p>
            <h1 className="text-2xl font-display font-bold text-slate-900 tracking-tight text-balance">
              Sign in to BFBPerjuangan
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Select Super Admin, Sales Rep, Product PIC, Manager, or VP profile to test end-to-end RFQ workflows and global administration.
            </p>
          </div>

          <form onSubmit={handleQuickLoginSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="quick-user-select"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Quick-Login Account Switcher ({users.length} Accounts)
              </label>
              <div className="relative">
                <select
                  id="quick-user-select"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full appearance-none bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                >
                  <optgroup label="Global Executive (Read-Only)">
                    {b2bHeads.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Global Administration">
                    {superAdmins.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Sales Reps">
                    {salesReps.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.sector}) — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Sales Admins (Quotation Desk)">
                    {salesAdmins.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Sales Managers (Read-Only)">
                    {salesManagers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="VP Sales (Read-Only)">
                    {vpSales.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Product PICs — HICE Group">
                    {productPics
                      .filter((u) => u.productGroup === 'HICE')
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({(u.assignedCategories ?? []).join(', ')}) — {u.email}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Product PICs — General Industrial Group">
                    {productPics
                      .filter((u) => u.productGroup === 'General Industrial')
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({(u.assignedCategories ?? []).join(', ')}) — {u.email}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Product Managers & VP (Read-Only)">
                    {[...productManagers, ...vpProduct].map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.email}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {selectedUser && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{selectedUser.name}</span>
                  <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 whitespace-nowrap">
                    {getRoleBadge(selectedUser)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 font-mono">{selectedUser.email}</div>
                <div className="text-xs text-slate-500">{selectedUser.title}</div>
                {selectedUser.assignedCategories && (
                  <div className="pt-1 text-xs text-slate-700">
                    Categories:{' '}
                    <span className="font-medium text-slate-900">
                      {selectedUser.assignedCategories.join(', ')}
                    </span>
                  </div>
                )}
                {selectedUser.sectors && (
                  <div className="pt-1 text-xs text-slate-700">
                    Scope:{' '}
                    <span className="font-medium text-slate-900">
                      {selectedUser.sectors.join(' + ')} (Read-Only Executive)
                    </span>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm px-4 py-2.5 rounded-lg transition-colors cursor-pointer"
            >
              <span>Enter Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* Right Column: Organized One-Click Directory by Organization */}
        <section className="lg:col-span-7 space-y-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setDirectoryTab('sales')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                directoryTab === 'sales'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sales Organization ({salesOrgCount})
            </button>
            <button
              type="button"
              onClick={() => setDirectoryTab('product')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                directoryTab === 'product'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Product Organization ({productOrgCount})
            </button>
            <button
              type="button"
              onClick={() => setDirectoryTab('admin')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                directoryTab === 'admin'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Executive & Admin ({b2bHeads.length + superAdmins.length})
            </button>
          </div>

          {directoryTab === 'admin' ? (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-display font-semibold text-slate-900">
                    Global Executive & System Administration
                  </h2>
                </div>
                <span className="text-xs text-slate-500">B2B Head (Read-Only) & Super Admin</span>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {b2bHeads.map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => onLogin(user)}
                    className="text-left p-4 rounded-xl border border-indigo-200 bg-indigo-50/30 hover:border-indigo-400 hover:bg-indigo-50/60 transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                          {user.name}
                        </span>
                        <span className="text-[11px] font-medium text-indigo-700 bg-white border border-indigo-200 rounded px-2 py-0.5">
                          Read-Only Global Executive
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                    </div>
                    <div className="text-xs font-mono text-slate-600 mt-1">{user.email}</div>
                    <p className="text-xs text-slate-500 mt-1.5">
                      Global executive visibility across all Sales sectors and Product groups with multi-dimensional filters and Win/Loss exports. Configuration tabs hidden.
                    </p>
                  </button>
                ))}

                {superAdmins.map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => onLogin(user)}
                    className="text-left p-4 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-700">
                        {user.name}
                      </span>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0" />
                    </div>
                    <div className="text-xs font-mono text-slate-600 mt-1">{user.email}</div>
                    <p className="text-xs text-slate-500 mt-1.5">
                      Global RFQ Dashboard, Dynamic User & Multi-Category PIC Management, and Product Category Configuration.
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : directoryTab === 'sales' ? (
            <div className="space-y-4">
              {/* Sales Reps */}
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-blue-600" />
                    <h2 className="text-sm font-display font-semibold text-slate-900">
                      Sales Representatives
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Create & Edit (24h Window)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {salesReps.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => onLogin(user)}
                      className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 group-hover:text-blue-700 truncate">
                          {user.name}
                        </span>
                        <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                          {user.sector}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                        {user.email}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Sales Admins */}
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <h2 className="text-sm font-display font-semibold text-slate-900">
                      Sales Admins (Quotation & Shipping Desk)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Pool & Direct Assignment · PDF Publish</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {salesAdmins.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => onLogin(user)}
                      className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 group-hover:text-blue-700 truncate">
                          {user.name}
                        </span>
                        <span className="text-[11px] font-medium text-violet-700 bg-violet-50 border border-violet-200 px-1.5 py-0.5 rounded shrink-0">
                          Sales Admin
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                        {user.email}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Sales Managers & VPs */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-indigo-600" />
                    <h2 className="text-sm font-display font-semibold text-slate-900">
                      Sales Managers & VP Sales (Read-Only)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Executive Dashboards</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {salesManagers.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => onLogin(user)}
                      className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 group-hover:text-indigo-700 truncate">
                          {user.name}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                        {user.email}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                  {vpSales.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => onLogin(user)}
                      className="text-left p-3 rounded-lg border border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/50 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 group-hover:text-indigo-700 truncate">
                          {user.name}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                        {user.email}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1">
                        Sectors: {user.sectors?.join(' + ')}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* HICE & General Industrial PICs */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <h2 className="text-sm font-display font-semibold text-slate-900">
                      Product PICs by Division
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Supports Multi-Category Assignment</span>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-500 mb-2">
                    Group 1: HICE (Hardware, Infrastructure, Cloud & Enterprise)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {productPics
                      .filter((u) => u.productGroup === 'HICE')
                      .map((user) => (
                        <button
                          key={user.id}
                          type="button"
                          onClick={() => onLogin(user)}
                          className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer group"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900 group-hover:text-blue-700 truncate">
                              {user.name}
                            </span>
                            <span className="text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0 max-w-[140px] truncate">
                              {(user.assignedCategories ?? []).join(', ')}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                            {user.email}
                          </div>
                        </button>
                      ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-500 mb-2">
                    Group 2: General Industrial
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {productPics
                      .filter((u) => u.productGroup === 'General Industrial')
                      .map((user) => (
                        <button
                          key={user.id}
                          type="button"
                          onClick={() => onLogin(user)}
                          className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer group"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900 group-hover:text-blue-700 truncate">
                              {user.name}
                            </span>
                            <span className="text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0 max-w-[140px] truncate">
                              {(user.assignedCategories ?? []).join(', ')}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                            {user.email}
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              {/* Product Managers & VP Product */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-indigo-600" />
                    <h2 className="text-sm font-display font-semibold text-slate-900">
                      Product Managers & VP Product (Read-Only)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Executive Dashboards</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[...productManagers, ...vpProduct].map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => onLogin(user)}
                      className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 group-hover:text-indigo-700 truncate">
                          {user.name}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                        {user.email}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1">
                        {user.productGroups?.join(' + ')}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Building2 className="w-3.5 h-3.5 text-slate-400" />
            <span>BFBPerjuangan Enterprise B2B Procurement Suite</span>
          </div>
          <span>Pre-seeded multi-tier organization persisted locally in browser</span>
        </div>
      </footer>
    </div>
  );
}
