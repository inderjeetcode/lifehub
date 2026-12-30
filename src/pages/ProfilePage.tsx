import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, CheckCircle2, LogOut, MailCheck, Shield, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser } from '../shared/types.ts';
import { formatShortDate } from '../shared/constants.ts';
import { ConfirmDialog, GlassCard, UserAvatar, useToast } from '../components/ui/Primitives.tsx';

export function ProfilePage() {
  const { user, setUser, logout, refreshSession } = useAuth();
  const { pushToast } = useToast();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const [verifyToken, setVerifyToken] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!user) return null;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ profile: AuthUser }>('/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName }),
      });
      if (res?.profile) setUser(res.profile);
      pushToast('Profile updated.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const form = new FormData();
      form.append('avatar', file);
      const res = await apiRequest<{ avatarUrl: string }>('/profile/avatar', {
        method: 'POST',
        body: form,
      });
      if (res?.avatarUrl) setUser({ ...user, avatarUrl: res.avatarUrl });
      pushToast('Profile photo updated.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      pushToast('New passwords do not match.', 'error');
      return;
    }
    setSavingPass(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: user.hasPassword ? currentPassword : undefined,
          newPassword,
        }),
      });
      pushToast('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await refreshSession();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to change password.', 'error');
    } finally {
      setSavingPass(false);
    }
  };

  const handleResendVerify = async () => {
    try {
      const res = await apiRequest<{ previewVerificationToken?: string }>('/auth/resend-verification', { method: 'POST' });
      if (res?.previewVerificationToken) {
        setVerifyToken(res.previewVerificationToken);
      } else {
        pushToast('Verification email sent.');
      }
    } catch {
      pushToast('Unable to start email verification.', 'error');
    }
  };

  const handleVerifyNow = async (token: string) => {
    try {
      await apiRequest('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
      setVerifyToken(null);
      pushToast('Email verified!');
      refreshSession();
    } catch {
      pushToast('Verification failed.', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiRequest('/profile', { method: 'DELETE' });
      pushToast('Account deleted.', 'info');
      await logout();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete account.', 'error');
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Profile</h2>
        <p className="text-sm lh-text-muted">Manage your personal details, profile photo, and account security.</p>
      </div>

      <GlassCard>
        <div className="flex flex-wrap items-center gap-5 pb-5 mb-5 border-b lh-border">
          <div className="relative">
            <UserAvatar name={user.fullName} avatarUrl={user.avatarUrl} size="xl" />
            <label className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full lh-btn-primary flex items-center justify-center cursor-pointer shadow-md" title="Upload photo">
              <Camera className="w-4 h-4" />
              <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} disabled={uploadingAvatar} />
            </label>
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold truncate">{user.fullName}</h3>
            <p className="text-sm lh-text-muted truncate">{user.email}</p>
            <div className="text-xs lh-text-muted mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Joined {formatShortDate(user.createdAt)}</span>
              <span aria-hidden="true">·</span>
              {user.emailVerifiedAt ? (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Verified email
                </span>
              ) : (
                <button type="button" onClick={handleResendVerify} className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium hover:underline">
                  <MailCheck className="w-3.5 h-3.5" /> Verify email
                </button>
              )}
              {user.isDemo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-sky-600 dark:text-sky-400">Demo Account</span>
                </>
              )}
            </div>
          </div>
        </div>

        {verifyToken && (
          <div className="mb-5 rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs">
            <p className="font-semibold text-amber-800 dark:text-amber-200">No SMTP provider configured — verify directly for preview:</p>
            <button type="button" onClick={() => handleVerifyNow(verifyToken)} className="mt-2 px-3 py-1.5 rounded-lg lh-btn-primary text-xs font-semibold">
              Confirm Email Verification Now
            </button>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5">Full Name</label>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Email Address</label>
              <input type="email" disabled value={user.email} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm opacity-65" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={savingProfile} className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold disabled:opacity-60">
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </GlassCard>

      {!user.isDemo && (
        <GlassCard>
          <div className="flex items-center gap-2 mb-4">
            <Shield className="w-4 h-4 text-sky-500" />
            <h3 className="text-base font-semibold">{user.hasPassword ? 'Change Password' : 'Set Account Password'}</h3>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3.5">
            {user.hasPassword && (
              <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Current password" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password (min 8 chars)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
              <input type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm new password" className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={savingPass} className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold disabled:opacity-60">
                {savingPass ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </GlassCard>
      )}

      <GlassCard className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={logout}
          className="px-4 py-2 rounded-xl lh-glass-control text-sm font-medium inline-flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" /> Log Out
        </button>
        {!user.isDemo && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="px-4 py-2 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/10 inline-flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" /> Delete Account
          </button>
        )}
      </GlassCard>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your Life Hub account?"
        description="This permanently removes your profile, tasks, events, finance ledger, health logs, study materials, and uploaded files. This cannot be undone."
        confirmLabel="Delete Permanently"
        danger
        onConfirm={handleDeleteAccount}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
