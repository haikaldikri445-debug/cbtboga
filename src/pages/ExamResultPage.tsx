import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { ExamResultSummary, InstitutionProfile } from '@/src/types/cbt';

interface ExamResultPageProps {
  institution: InstitutionProfile | null;
  result: ExamResultSummary;
  onLogout: () => void;
}

export const ExamResultPage: React.FC<ExamResultPageProps> = ({
  institution,
  result,
  onLogout,
}) => {
  const isFlagged = result.integrityStatus === 'Dicurigai Curang';

  return (
    <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 py-10 px-4 sm:px-6 flex flex-col items-center justify-center transition-colors">
      <div className="max-w-2xl w-full bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl shadow-slate-900/5 print-only-light">
        {/* Top Navy Header Strip */}
        <div className="bg-gradient-to-r from-[#0D2347] via-[#194E94] to-[#2C72D8] text-white px-6 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {institution?.logoUrl && (
              <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-white/25 bg-white p-0.5 shrink-0 flex items-center justify-center shadow-md">
                <img
                  src={institution.logoUrl}
                  alt={institution.schoolName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
            )}
            <div>
              <p className="text-xs text-sky-100/85">
                {institution?.schoolName || 'BOGACBT'} ·{' '}
                {institution?.academicYear || '2026/2027'}
              </p>
              <h1 className="font-display text-xl font-bold text-white">
                Bukti Selesai Ujian CBT
              </h1>
            </div>
          </div>

          <div className="text-right text-xs font-mono tabular-nums text-sky-100/90">
            <p>{new Date(result.completedAt).toLocaleDateString('id-ID')}</p>
            <p>{new Date(result.completedAt).toLocaleTimeString('id-ID')}</p>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Integrity Notice if Forced Submit */}
          {isFlagged && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/50 flex items-start gap-3 text-sm text-red-700 dark:text-red-200">
              <AlertTriangle className="w-5 h-5 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Sesi Ujian Ditandai Pelanggaran (Dicurigai Curang)</p>
                <p className="text-xs text-red-600 dark:text-red-300 mt-0.5">
                  Tercatat {result.violationsCount} kali pelanggaran meninggalkan halaman ujian.
                  Hubungi admin/proktor jika terjadi kendala perangkat.
                </p>
              </div>
            </div>
          )}

          {/* Completion Hero Card */}
          <div className="p-5 rounded-2xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 flex items-start gap-4 print-only-light">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                isFlagged
                  ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-500/40 text-red-600 dark:text-red-400'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-500/40 text-[#16C45D] dark:text-emerald-400'
              }`}
            >
              {isFlagged ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <CheckCircle2 className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#0F2447] dark:text-white print-only-light">
                Sesi Ujian Google Form Selesai
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Status sesi ujian Anda telah tercatat pada sistem. Jawaban dikumpulkan
                melalui formulir Google Form dan penilaian dikelola langsung oleh panitia
                atau guru mata pelajaran.
              </p>
            </div>
          </div>

          {/* Participant & Exam Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 print-only-light">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Nama Peserta</p>
              <p className="font-bold text-[#0F2447] dark:text-white print-only-light">
                {result.participantName}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Nomor Peserta · Kelas</p>
              <p className="font-mono tabular-nums font-bold text-[#0F2447] dark:text-white print-only-light">
                {result.examNumber} · {result.className}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Nama Ujian</p>
              <p className="font-bold text-[#0F2447] dark:text-white print-only-light">
                {result.subjectName}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Metode Soal</p>
              <p className="font-semibold text-[#1D5ED6] dark:text-sky-400 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 shrink-0" />
                <span>Google Form Terintegrasi</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Status Pengiriman</p>
              <p
                className={`font-bold ${
                  isFlagged
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#16C45D] dark:text-emerald-400'
                }`}
              >
                {result.passingStatus}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Status Integritas</p>
              <p
                className={`font-bold flex items-center gap-1.5 ${
                  isFlagged
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#16C45D] dark:text-emerald-400'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {result.integrityStatus} ({result.violationsCount}x pelanggaran)
                </span>
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] text-sm font-semibold text-white transition-all flex items-center gap-2 shadow-md shadow-blue-600/20"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout &amp; Selesai</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
