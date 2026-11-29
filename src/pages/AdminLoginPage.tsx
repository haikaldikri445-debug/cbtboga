import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowLeft,
  KeyRound,
  Lock,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { auth, googleAuthProvider } from '@/src/lib/firebase';
import { InstitutionProfile } from '@/src/types/cbt';

interface AdminLoginPageProps {
  institution: InstitutionProfile | null;
  onAuthenticated: (token: string, email: string) => void;
  onBackToStudent: () => void;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = ({
  institution,
  onAuthenticated,
  onBackToStudent,
}) => {
  const [needsPinSetup, setNeedsPinSetup] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth/status')
      .then((r) => r.json())
      .then((data) => {
        if (active) {
          setNeedsPinSetup(Boolean(data.needsPinSetup));
        }
      })
      .catch(() => {
        if (active) setNeedsPinSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsPinSetup) {
      if (pin.trim().length < 4) {
        setError('PIN Proktor minimal 4 karakter.');
        return;
      }
      if (pin !== confirmPin) {
        setError('Konfirmasi PIN tidak cocok.');
        return;
      }
    }

    setIsLoading(true);
    try {
      const endpoint = needsPinSetup
        ? '/api/admin/auth/claim-pin'
        : '/api/admin/auth/pin-login';

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pin.trim() }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Gagal memverifikasi PIN.');
        setIsLoading(false);
        return;
      }

      onAuthenticated(data.token, data.email || 'admin boga');
    } catch {
      setError('Gagal menghubungi server otentikasi.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();

      const resp = await fetch('/api/admin/auth/firebase-verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Verifikasi Google Sign-In gagal.');
        setIsLoading(false);
        return;
      }

      onAuthenticated(idToken, data.email || cred.user.email || 'admin boga');
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Login Google dibatalkan atau gagal.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      <header className="bg-gradient-to-r from-[#0D2347] via-[#194E94] to-[#2C72D8] text-white shadow-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              BOGACBT
            </span>
            <span className="hidden sm:inline text-xs text-sky-100/80 truncate">
              · {institution?.schoolName || 'SMP Negeri 1 Nusantara'}
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToStudent}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-semibold text-white transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Portal Peserta</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xl shadow-slate-900/5">
          <div className="space-y-1.5 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2 text-[#1D5ED6] dark:text-sky-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Panel Administrator &amp; Proktor</span>
            </div>
            <h1 className="font-display text-xl font-bold text-[#0F2447] dark:text-white">
              {needsPinSetup ? 'Aktivasi PIN Proktor Pertama' : 'Masuk Dashboard Proktor'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {institution?.schoolName || 'SMP Negeri 1 Nusantara'}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/50 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-200">
              <AlertCircle className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {needsPinSetup === null ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Memeriksa status otentikasi...
            </div>
          ) : (
            <form onSubmit={handlePinSubmit} className="space-y-4">
              {needsPinSetup && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-500/40 text-xs text-[#0F2447] dark:text-sky-200 leading-relaxed">
                  Belum ada PIN Admin tersimpan. Buat PIN baru Anda sekarang untuk mengunci
                  akses panel proktor.
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="adminPin"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {needsPinSetup ? 'Buat PIN Admin Baru (min. 4 karakter)' : 'PIN Proktor / Admin'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3.5" />
                  <input
                    id="adminPin"
                    type="password"
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Masukkan PIN Admin"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              {needsPinSetup && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="confirmPin"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Konfirmasi PIN Admin
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3.5" />
                    <input
                      id="confirmPin"
                      type="password"
                      required
                      value={confirmPin}
                      onChange={(e) => setConfirmPin(e.target.value)}
                      placeholder="Ulangi PIN Admin"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 rounded-2xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-50 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all"
              >
                {isLoading
                  ? 'Memproses...'
                  : needsPinSetup
                  ? 'Simpan PIN & Masuk Dashboard'
                  : 'Masuk dengan PIN'}
              </button>
            </form>
          )}

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="shrink mx-3 text-xs text-slate-400 dark:text-slate-500">atau</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full h-11 px-4 rounded-xl bg-[#F4F8FE] hover:bg-[#E4EEFF] dark:bg-[#090D16] dark:hover:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-[#0F2447] dark:text-slate-200 transition-colors flex items-center justify-center gap-2.5"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
              />
              <path
                fill="#4285F4"
                d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
              />
              <path
                fill="#FBBC05"
                d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.2-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.8z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.2 0 6-1.1 8-2.9l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 21.4 7.4 24 12 24z"
              />
            </svg>
            <span>Masuk dengan Akun Google</span>
          </button>
        </div>
      </main>
    </div>
  );
};
