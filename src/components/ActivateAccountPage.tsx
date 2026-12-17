import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  checkProfileIsActive,
  mapDbUserToAppUser,
  updateUserActivationInDb,
} from '../lib/supabaseData';
import { AppUser, UserRole } from '../types/rfq';
import { isUserActive } from '../utils/formatters';

interface ActivateAccountPageProps {
  users: AppUser[];
  onActivatedLogin: (activatedUser: AppUser) => void;
  onBackToLogin: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SALES: 'Sales Representative',
  SALES_ADMIN: 'Sales Admin',
  PRODUCT_PIC: 'Product PIC',
  SALES_MANAGER: 'Sales Manager',
  VP_SALES: 'VP Sales',
  PRODUCT_MANAGER: 'Product Manager',
  VP_PRODUCT: 'VP Product',
  B2B_HEAD: 'B2B Head (Read-Only)',
  SUPER_ADMIN: 'Super Admin',
};

export function ActivateAccountPage({
  users,
  onActivatedLogin,
  onBackToLogin,
}: ActivateAccountPageProps) {
  const [resolving, setResolving] = useState(true);
  const [targetUser, setTargetUser] = useState<AppUser | null>(null);
  const [resolvedEmail, setResolvedEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    async function resolveInvitedUser() {
      setResolving(true);
      try {
        const params = new URLSearchParams(window.location.search);
        let emailFromParam = (params.get('email') || '').trim().toLowerCase();

        if (supabase) {
          const { data: sessionData } = await supabase.auth.getUser();
          if (sessionData?.user?.email) {
            emailFromParam = sessionData.user.email.toLowerCase();
          }
        }

        if (!active) return;
        setResolvedEmail(emailFromParam);

        if (emailFromParam) {
          let found =
            users.find((u) => u.email.toLowerCase() === emailFromParam) ?? null;

          if (!found && supabase) {
            const { data } = await supabase
              .from('app_users')
              .select('*')
              .eq('email', emailFromParam)
              .maybeSingle();
            if (data) {
              found = mapDbUserToAppUser(data);
            }
          }

          if (active) {
            setTargetUser(found);
          }
        }
      } catch {
        // Ignore lookup error
      } finally {
        if (active) setResolving(false);
      }
    }

    void resolveInvitedUser();
    return () => {
      active = false;
    };
  }, [users]);

  const assignmentSummary = (() => {
    if (!targetUser) return '-';
    if (targetUser.role === 'SALES') return `Sales Sector: ${targetUser.sector || '-'}`;
    if (targetUser.role === 'PRODUCT_PIC') {
      const cats = (targetUser.assignedCategories ?? []).join(', ') || 'Unassigned';
      return `${targetUser.productGroup || 'Product'} · ${cats}`;
    }
    if (targetUser.role === 'SALES_MANAGER' || targetUser.role === 'VP_SALES') {
      return `Managed Sectors: ${(targetUser.sectors ?? []).join(', ') || '-'}`;
    }
    if (targetUser.role === 'PRODUCT_MANAGER' || targetUser.role === 'VP_PRODUCT') {
      return `Managed Divisions: ${(targetUser.productGroups ?? []).join(', ') || '-'}`;
    }
    return targetUser.title || 'Organization Scope';
  })();

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!targetUser) {
      setErrorMsg('No invited user profile found for this activation link.');
      return;
    }

    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setSubmitting(true);
    try {
      const dbActive = await checkProfileIsActive(
        targetUser.profileId ?? targetUser.id,
        targetUser.email,
      );
      if (dbActive === false || !isUserActive(targetUser)) {
        if (supabase) await supabase.auth.signOut();
        setErrorMsg('Your account has been deactivated. Please contact your administrator.');
        setSubmitting(false);
        return;
      }

      if (supabase) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session) {
          const { error: authErr } = await supabase.auth.updateUser({
            password: newPassword,
          });
          if (authErr) {
            setErrorMsg(authErr.message);
            setSubmitting(false);
            return;
          }
        }
      }

      await updateUserActivationInDb(targetUser.id, targetUser.email, newPassword);

      const activatedUser: AppUser = {
        ...targetUser,
        password: newPassword,
        status: 'Active',
      };

      onActivatedLogin(activatedUser);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to complete account activation.',
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
              BF
            </div>
            <span className="font-bold text-lg tracking-tight text-slate-900">
              BFBPerjuangan
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToLogin}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Sign In</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-blue-600">Account Activation</p>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Complete Your Workspace Setup
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Verify your assigned role below and create a personal password (minimum 8 characters) to activate your account.
              </p>
            </div>
          </div>

          {resolving ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Verifying invitation link...
            </div>
          ) : !targetUser ? (
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Invitation Details Not Found</div>
                  <p className="mt-1 leading-relaxed text-amber-800">
                    {resolvedEmail
                      ? `No invited profile matching ${resolvedEmail} was found in the directory.`
                      : 'Open the invitation email link sent by your Super Admin or use the copied activation URL.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onBackToLogin}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium px-4 py-2.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Return to Sign In</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleActivateSubmit} className="space-y-4">
              {/* Invited User Summary Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Invited Profile</span>
                  </span>
                  <span
                    className={`text-xs font-medium px-2.5 py-0.5 rounded-full border ${
                      targetUser.status === 'Pending Activation'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {targetUser.status ?? 'Pending Activation'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500">Full Name</div>
                    <div className="font-semibold text-slate-900 truncate">{targetUser.name}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500">Work Email</div>
                    <div className="text-slate-800 truncate" title={targetUser.email}>
                      {targetUser.email}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500">Role</div>
                    <div className="font-medium text-slate-900">
                      {ROLE_LABELS[targetUser.role]}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500">
                      Assigned Sector / Categories
                    </div>
                    <div className="font-medium text-slate-800">{assignmentSummary}</div>
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 text-xs font-medium"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="activate-new-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  New Password <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="activate-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((p) => !p)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="activate-confirm-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Confirm Password <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="activate-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((p) => !p)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium px-4 py-2.5 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submitting ? 'Activating Account...' : 'Activate & Enter Workspace'}
                </span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
