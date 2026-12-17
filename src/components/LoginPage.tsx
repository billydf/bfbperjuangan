import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { DEFAULT_USER_PASSWORD } from '../data/seedData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { checkProfileIsActive, mapDbUserToAppUser } from '../lib/supabaseData';
import { AppUser } from '../types/rfq';
import { isUserActive } from '../utils/formatters';

export const DEACTIVATED_ACCOUNT_ERROR =
  'Your account has been deactivated. Please contact your administrator.';

interface LoginPageProps {
  users: AppUser[];
  externalError?: string;
  onClearExternalError?: () => void;
  onLogin: (user: AppUser) => void;
}

export function LoginPage({
  users,
  externalError = '',
  onClearExternalError,
  onLogin,
}: LoginPageProps) {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string>('');
  const [signingIn, setSigningIn] = useState<boolean>(false);

  const visibleError = loginError || externalError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    setLoginError('');
    onClearExternalError?.();

    if (!normalizedEmail || !password) {
      setLoginError('Invalid email or password');
      return;
    }

    setSigningIn(true);
    try {
      let matchedUser =
        users.find((u) => u.email.toLowerCase() === normalizedEmail) ?? null;

      // 1. Try Supabase Auth first if configured
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (!error && data.user) {
          if (!matchedUser) {
            const { data: dbRow } = await supabase
              .from('app_users')
              .select('*')
              .eq('email', normalizedEmail)
              .maybeSingle();
            if (dbRow) {
              matchedUser = mapDbUserToAppUser(dbRow);
            }
          }

          const dbActive = await checkProfileIsActive(
            data.user.id ?? matchedUser?.id,
            normalizedEmail,
          );
          const localActive = matchedUser ? isUserActive(matchedUser) : true;
          if (dbActive === false || !localActive) {
            await supabase.auth.signOut();
            setLoginError(DEACTIVATED_ACCOUNT_ERROR);
            setSigningIn(false);
            return;
          }

          if (matchedUser) {
            setSigningIn(false);
            const liveActive = dbActive !== null ? dbActive : isUserActive(matchedUser);
            onLogin({
              ...matchedUser,
              status: liveActive
                ? matchedUser.status === 'Pending Activation'
                  ? 'Pending Activation'
                  : 'Active'
                : 'Deactivated',
              isActive: liveActive,
            });
            return;
          }
        }
      }

      // 2. Fallback to app_users table / local credentials validation
      if (!matchedUser && isSupabaseConfigured && supabase) {
        const { data: dbRow } = await supabase
          .from('app_users')
          .select('*')
          .eq('email', normalizedEmail)
          .maybeSingle();
        if (dbRow) {
          matchedUser = mapDbUserToAppUser(dbRow);
        }
      }

      if (!matchedUser) {
        setLoginError('Invalid email or password');
        setSigningIn(false);
        return;
      }

      // Check deactivation status before checking activation/password or after credentials
      const expectedPassword = matchedUser.password || DEFAULT_USER_PASSWORD;
      const dbActive = await checkProfileIsActive(
        matchedUser.profileId ?? matchedUser.id,
        normalizedEmail,
      );
      const isDeactivated = dbActive === false || !isUserActive(matchedUser);

      if (isDeactivated && password === expectedPassword) {
        if (isSupabaseConfigured && supabase) {
          await supabase.auth.signOut();
        }
        setLoginError(DEACTIVATED_ACCOUNT_ERROR);
        setSigningIn(false);
        return;
      }

      if (
        matchedUser.status === 'Pending Activation' &&
        password === DEFAULT_USER_PASSWORD
      ) {
        setLoginError(
          'This account is pending activation. Please open the invitation link sent to your email.',
        );
        setSigningIn(false);
        return;
      }

      if (password !== expectedPassword) {
        setLoginError('Invalid email or password');
        setSigningIn(false);
        return;
      }

      if (isDeactivated) {
        if (isSupabaseConfigured && supabase) {
          await supabase.auth.signOut();
        }
        setLoginError(DEACTIVATED_ACCOUNT_ERROR);
        setSigningIn(false);
        return;
      }

      setSigningIn(false);
      const liveActive = dbActive !== null ? dbActive : isUserActive(matchedUser);
      onLogin({
        ...matchedUser,
        isActive: liveActive,
        status: liveActive
          ? matchedUser.status === 'Pending Activation'
            ? 'Pending Activation'
            : 'Active'
          : 'Deactivated',
      });
    } catch {
      setLoginError('Invalid email or password');
      setSigningIn(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[420px] bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
        {/* Application Logo & Title */}
        <div className="flex items-center gap-3 mb-7">
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-base shrink-0">
            BF
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-xl tracking-tight text-slate-900 leading-tight">
              BFBPerjuangan
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">B2B RFQ Portal</p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {visibleError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 text-xs font-medium"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{visibleError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (loginError) setLoginError('');
                  if (externalError) onClearExternalError?.();
                }}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (loginError) setLoginError('');
                  if (externalError) onClearExternalError?.();
                }}
                placeholder="Enter your password"
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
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

          <div className="pt-1">
            <button
              type="submit"
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium text-sm px-4 py-2.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {signingIn ? 'Signing In...' : 'Sign In'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

