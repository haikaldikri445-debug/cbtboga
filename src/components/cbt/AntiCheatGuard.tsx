import React from 'react';
import { ShieldAlert, Maximize2, Lock, Columns2, RefreshCw } from 'lucide-react';

interface AntiCheatGuardProps {
  isLocked: boolean;
  violationsCount: number;
  maxViolations: number;
  participantName: string;
  examNumber: string;
  checkingUnlock: boolean;
  onCheckUnlock: () => void;
  wasFullscreenEntered: boolean;
  isFullscreen: boolean;
  isSplitScreen: boolean;
  isPrivacyShieldActive?: boolean;
  onReenterFullscreen: () => void;
  warningModal: {
    open: boolean;
    awaySeconds: number;
    violationNumber: number;
    reason: string;
  };
  onDismissWarning: () => void;
  shortcutNotice: string | null;
}

export const AntiCheatGuard: React.FC<AntiCheatGuardProps> = ({
  isLocked,
  violationsCount,
  maxViolations,
  participantName,
  examNumber,
  checkingUnlock,
  onCheckUnlock,
  wasFullscreenEntered,
  isFullscreen,
  isSplitScreen,
  isPrivacyShieldActive = false,
  onReenterFullscreen,
  warningModal,
  onDismissWarning,
  shortcutNotice,
}) => {
  const remainingTolerance = Math.max(
    0,
    maxViolations - warningModal.violationNumber
  );

  return (
    <>
      {/* Instant Privacy Veil while focus lost / OS screenshot tool / tab hidden */}
      {!isLocked && isPrivacyShieldActive && !warningModal.open && !isSplitScreen && (
        <div className="fixed inset-0 z-[55] bg-slate-950/95 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#0F172A] border border-amber-400/50 rounded-3xl p-6 text-center space-y-3 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center mx-auto text-amber-300">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Layar Ujian Dilindungi
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Konten soal disembunyikan sementara karena jendela kehilangan fokus atau terdeteksi percobaan tangkapan layar. Klik kembali area ujian untuk melanjutkan.
            </p>
          </div>
        </div>
      )}

      {/* Shortcut / Context Menu Block Notice */}
      {shortcutNotice && !isLocked && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#0F2447] border border-amber-400/60 text-amber-100 text-sm shadow-xl">
          <Lock className="w-4 h-4 text-amber-300 shrink-0" />
          <span>{shortcutNotice}</span>
        </div>
      )}

      {/* Unclosable Exam Lock Screen (Requires Admin / Proctor Unlock) */}
      {isLocked && (
        <div className="fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-[#0F172A] border-2 border-red-500/80 rounded-3xl p-6 sm:p-8 space-y-5 shadow-2xl text-center">
            <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-500/20 border border-red-200 dark:border-red-500/40 flex items-center justify-center mx-auto">
              <Lock className="w-8 h-8 text-red-600 dark:text-red-400" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 dark:bg-red-950/70 border border-red-200 dark:border-red-500/40 text-xs font-mono font-bold text-red-700 dark:text-red-300">
                Pelanggaran: {Math.min(maxViolations, Math.max(violationsCount, maxViolations))}/{maxViolations}
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0F2447] dark:text-white pt-1">
                Layar Ujian Terkunci
              </h2>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {participantName} · {examNumber}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-left space-y-2">
              <p>
                Akses pengerjaan ujian Anda telah <strong>dikunci oleh sistem</strong>{' '}
                karena melebihi batas keluar/pelanggaran yang ditetapkan (
                <span className="font-mono font-bold text-red-600 dark:text-red-300">
                  {maxViolations}x
                </span>
                ).
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Hanya <strong>Admin / Proktor</strong> yang dapat membuka kunci layar
                Anda melalui panel proktor. Jawaban yang sudah Anda pilih sebelumnya tetap
                tersimpan aman.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={checkingUnlock}
                onClick={onCheckUnlock}
                className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/25"
              >
                <RefreshCw
                  className={`w-4 h-4 ${checkingUnlock ? 'animate-spin' : ''}`}
                />
                <span>
                  {checkingUnlock
                    ? 'Memeriksa Status Buka Kunci...'
                    : 'Periksa Status Buka Kunci'}
                </span>
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Halaman juga memeriksa otomatis setiap beberapa detik setelah Admin / Proktor
                membuka kunci.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Split-Screen / Narrow Viewport Blocker Modal */}
      {!isLocked && isSplitScreen && !warningModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-red-300 dark:border-red-500/60 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
              <Columns2 className="w-6 h-6 shrink-0" />
              <h3 className="text-lg font-bold text-[#0F2447] dark:text-white">
                Layar Terbagi (Split-Screen) Terdeteksi
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Ujian tidak dapat dikerjakan dalam mode layar terbagi atau jendela sempit.
              Silakan maksimalkan kembali jendela browser atau aktifkan Layar Penuh.
            </p>
            <button
              type="button"
              onClick={onReenterFullscreen}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] text-white text-sm font-semibold transition-all"
            >
              Maksimalkan Layar Penuh
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Exit Enforcement Modal (when fullscreen was previously active) */}
      {!isLocked && wasFullscreenEntered && !isFullscreen && !isSplitScreen && !warningModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-amber-300 dark:border-amber-500/50 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-600 dark:text-amber-300">
              <Maximize2 className="w-6 h-6 shrink-0" />
              <h3 className="text-lg font-bold text-[#0F2447] dark:text-white">
                Mode Layar Penuh Wajib Aktif
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Sistem mewajibkan pengerjaan ujian dalam mode layar penuh (Fullscreen).
              Keluar dari layar penuh tercatat sebagai pelanggaran integritas.
            </p>
            <button
              type="button"
              onClick={onReenterFullscreen}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] text-white text-sm font-semibold transition-all"
            >
              Aktifkan Kembali Layar Penuh
            </button>
          </div>
        </div>
      )}

      {/* Strict Violation Warning Modal */}
      {!isLocked && warningModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-[#0F172A] border border-red-300 dark:border-red-500/60 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-500/20 border border-red-200 dark:border-red-500/40 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0F2447] dark:text-white">
                  Peringatan Pelanggaran Ketat ({Math.min(maxViolations, warningModal.violationNumber)}/{maxViolations})
                </h3>
                <p className="text-xs font-semibold text-red-600 dark:text-red-300">
                  {warningModal.reason}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              Sistem mendeteksi pelanggaran integritas ujian (durasi{' '}
              <span className="font-mono tabular-nums font-bold text-red-600 dark:text-red-300">
                {warningModal.awaySeconds}
              </span>{' '}
              detik).{' '}
              {remainingTolerance === 0
                ? `Batas pelanggaran (${maxViolations}/${maxViolations}) telah tercapai! Layar ujian Anda akan dikunci dan hanya dapat dibuka oleh Admin / Proktor.`
                : remainingTolerance === 1
                ? `Ini adalah PERINGATAN TERAKHIR! Pelanggaran berikutnya (ke-${maxViolations}) akan mengunci layar ujian Anda sampai dibuka oleh Admin / Proktor.`
                : `Pelanggaran telah dicatat ke server pengawas. Toleransi tersisa ${remainingTolerance} kali lagi sebelum layar ujian dikunci.`}
            </div>

            {remainingTolerance > 0 && (
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onDismissWarning();
                    onReenterFullscreen();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition-colors"
                >
                  Saya Mengerti &amp; Lanjutkan Ujian
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
