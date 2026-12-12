import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  ChevronDown,
  Database,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { DEFAULT_USER_PASSWORD } from '../data/seedData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { AppUser } from '../types/rfq';

interface LoginPageProps {
  users: AppUser[];
  isDbEmpty?: boolean;
  onSeedDatabase?: () => Promise<{ ok: boolean; error?: string }>;
  onOpenActivation?: (email: string) => void;
  onLogin: (user: AppUser) => void;
}

type DirectoryTab = 'sales' | 'product' | 'admin';

export function LoginPage({
  users,
  isDbEmpty = false,
  onSeedDatabase,
  onOpenActivation,
  onLogin,
}: LoginPageProps) {
  const initialUser = users.find((u) => u.id === 'super-admin') ?? users[0];
  const [selectedUserId, setSelectedUserId] = useState<string>(initialUser?.id ?? '');
  const [email, setEmail] = useState<string>(initialUser?.email ?? '');
  const [password, setPassword] = useState<string>(
    initialUser ? initialUser.password ?? DEFAULT_USER_PASSWORD : '',
  );
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string>('');
  const [pendingActivationEmail, setPendingActivationEmail] = useState<string>('');
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [seedFeedback, setSeedFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [directoryTab, setDirectoryTab] = useState<DirectoryTab>('sales');

  useEffect(() => {
    if (users.length > 0 && !selectedUserId) {
      const first = users.find((u) => u.id === 'super-admin') ?? users[0];
      if (first) {
        setSelectedUserId(first.id);
        setEmail(first.email);
        setPassword(first.password ?? DEFAULT_USER_PASSWORD);
      }
    }
  }, [users, selectedUserId]);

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

  const matchedUser =
    users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) ?? null;

  const verifyAndLogin = async (candidateEmail: string, candidatePassword: string) => {
    const normalizedEmail = candidateEmail.trim().toLowerCase();
    const user = users.find((u) => u.email.toLowerCase() === normalizedEmail);
    setPendingActivationEmail('');
    setLoginError('');

    if (!normalizedEmail || !candidatePassword) {
      setLoginError('Invalid email or password');
      return;
    }

    setSigningIn(true);
    try {
      // 1. Try Supabase Auth first if configured (for colleagues who activated personal passwords)
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password: candidatePassword,
        });
        if (!error && data.user && user) {
          setSigningIn(false);
          onLogin({ ...user, status: 'Active' });
          return;
        }
      }

      // 2. Fallback to UAT / app_users table credential check (sarjay8b / stored password)
      if (!user) {
        setLoginError('Invalid email or password');
        setSigningIn(false);
        return;
      }

      if (user.status === 'Pending Activation' && candidatePassword === DEFAULT_USER_PASSWORD) {
        setPendingActivationEmail(user.email);
        setLoginError(
          'This invited account is Pending Activation. Please set your password using the activation link first.',
        );
        setSigningIn(false);
        return;
      }

      const expectedPassword = user.password || DEFAULT_USER_PASSWORD;
      if (candidatePassword !== expectedPassword) {
        setLoginError('Invalid email or password');
        setSigningIn(false);
        return;
      }

      setSigningIn(false);
      onLogin(user);
    } catch {
      setLoginError('Invalid email or password');
      setSigningIn(false);
    }
  };

  const handleQuickSwitcherChange = (userId: string) => {
    setSelectedUserId(userId);
    const picked = users.find((u) => u.id === userId);
    if (picked) {
      setEmail(picked.email);
      setPassword(picked.password ?? DEFAULT_USER_PASSWORD);
      setLoginError('');
      setPendingActivationEmail('');
    }
  };

  const handleQuickDirectoryLogin = (user: AppUser) => {
    const credsPassword = user.password ?? DEFAULT_USER_PASSWORD;
    setSelectedUserId(user.id);
    setEmail(user.email);
    setPassword(credsPassword);
    void verifyAndLogin(user.email, credsPassword);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void verifyAndLogin(email, password);
  };

  const handleSeedClick = async () => {
    if (!onSeedDatabase) return;
    setSeeding(true);
    setSeedFeedback(null);
    const res = await onSeedDatabase();
    setSeeding(false);
    if (res.ok) {
      setSeedFeedback({
        ok: true,
        text: 'Initial UAT users (password: sarjay8b), categories, customers, and sample RFQs seeded into Supabase.',
      });
    } else {
      setSeedFeedback({
        ok: false,
        text: res.error || 'Failed to seed initial test data.',
      });
    }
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
        {/* Left Column: Hybrid Login & Quick Switcher Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <p className="text-xs font-medium text-blue-600 mb-1.5">Portal Access</p>
            <h1 className="text-2xl font-display font-bold text-slate-900 tracking-tight text-balance">
              Sign in to BFBPerjuangan
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Sign in with your corporate credentials or select a UAT profile below to test end-to-end RFQ workflows.
            </p>
          </div>

          {(isDbEmpty || users.length === 0) && onSeedDatabase && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <Database className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-blue-950">
                    Database Empty — Initialize UAT Dataset
                  </div>
                  <p className="text-xs text-blue-800 mt-0.5 leading-relaxed">
                    Populate all seeded corporate roles (password <span className="font-mono font-semibold">sarjay8b</span>), product categories, customers, and sample RFQs into Supabase in one click.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedClick}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium px-3.5 py-2 transition-colors cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{seeding ? 'Seeding Database...' : 'Seed Initial Test Data'}</span>
              </button>
            </div>
          )}

          {seedFeedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                seedFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {seedFeedback.text}
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="space-y-4">
            {loginError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 text-xs font-medium space-y-2"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{loginError}</span>
                </div>
                {pendingActivationEmail && onOpenActivation && (
                  <button
                    type="button"
                    onClick={() => onOpenActivation(pendingActivationEmail)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    <span>Open Account Activation Setup</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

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
                  disabled={users.length === 0}
                  onChange={(e) => handleQuickSwitcherChange(e.target.value)}
                  className="w-full appearance-none bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 pr-10 text-sm text-slate-900 disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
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
              <p className="text-[11px] text-slate-500 mt-1">
                Selecting an account auto-fills Email & Password for fast UAT testing.
              </p>
            </div>

            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    const nextEmail = e.target.value;
                    setEmail(nextEmail);
                    setLoginError('');
                    const found = users.find(
                      (u) => u.email.toLowerCase() === nextEmail.trim().toLowerCase(),
                    );
                    if (found) {
                      setSelectedUserId(found.id);
                    }
                  }}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <span className="text-[11px] font-mono text-slate-500">
                  Default: {DEFAULT_USER_PASSWORD}
                </span>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLoginError('');
                  }}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {matchedUser && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{matchedUser.name}</span>
                  <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 whitespace-nowrap">
                    {getRoleBadge(matchedUser)}
                  </span>
                </div>
                <div className="text-xs text-slate-500">{matchedUser.title}</div>
                {matchedUser.assignedCategories && (
                  <div className="text-xs text-slate-700">
                    Categories:{' '}
                    <span className="font-medium text-slate-900">
                      {matchedUser.assignedCategories.join(', ')}
                    </span>
                  </div>
                )}
                {matchedUser.sectors && (
                  <div className="text-xs text-slate-700">
                    Scope:{' '}
                    <span className="font-medium text-slate-900">
                      {matchedUser.sectors.join(' + ')} (Read-Only Executive)
                    </span>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium text-sm px-4 py-2.5 rounded-lg transition-colors cursor-pointer"
            >
              <span>{signingIn ? 'Signing In...' : 'Sign In to Workspace'}</span>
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
                    onClick={() => handleQuickDirectoryLogin(user)}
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
                    onClick={() => handleQuickDirectoryLogin(user)}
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
                      onClick={() => handleQuickDirectoryLogin(user)}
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
                      onClick={() => handleQuickDirectoryLogin(user)}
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
                      onClick={() => handleQuickDirectoryLogin(user)}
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
                      onClick={() => handleQuickDirectoryLogin(user)}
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
                          onClick={() => handleQuickDirectoryLogin(user)}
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
                          onClick={() => handleQuickDirectoryLogin(user)}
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
                      onClick={() => handleQuickDirectoryLogin(user)}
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
