import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Link2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AdminOverviewData, ExamDisplayMode, ExamItem } from '@/src/types/cbt';

interface AdminExamsTabProps {
  overview: AdminOverviewData;
  adminToken: string;
  onRefresh: () => Promise<void>;
}

function toLocalDateTimeInput(isoOrNull?: string | null): string {
  if (!isoOrNull) return '';
  const d = new Date(isoOrNull);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function formatScheduleDisplay(exam: ExamItem): string {
  if (exam.openAt || exam.closeAt) {
    const fmt = (iso?: string | null) => {
      if (!iso) return 'Bebas';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '-';
      return d.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    };
    return `${fmt(exam.openAt)} – ${fmt(exam.closeAt)}`;
  }
  return `${exam.examDate}${exam.examTime ? ` · ${exam.examTime}` : ''}`;
}

function isSafeHttpsUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const AdminExamsTab: React.FC<AdminExamsTabProps> = ({
  overview,
  adminToken,
  onRefresh,
}) => {
  // Create New Exam Form State
  const [examName, setExamName] = useState('');
  const [examUrl, setExamUrl] = useState('');
  const [displayMode, setDisplayMode] = useState<ExamDisplayMode>('native');
  const [openAt, setOpenAt] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('90');
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Edit Exam Modal State
  const [editModalExam, setEditModalExam] = useState<ExamItem | null>(null);
  const [editExamName, setEditExamName] = useState('');
  const [editExamUrl, setEditExamUrl] = useState('');
  const [editDisplayMode, setEditDisplayMode] = useState<ExamDisplayMode>('native');
  const [editOpenAt, setEditOpenAt] = useState('');
  const [editCloseAt, setEditCloseAt] = useState('');
  const [editDurationMinutes, setEditDurationMinutes] = useState('90');
  const [editIsActive, setEditIsActive] = useState(true);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const handleOpenEditModal = (exam: ExamItem) => {
    setEditModalExam(exam);
    setEditExamName(exam.subjectName || exam.title);
    setEditExamUrl(exam.examUrl || '');
    setEditDisplayMode(exam.displayMode === 'iframe' ? 'iframe' : 'native');
    setEditOpenAt(toLocalDateTimeInput(exam.openAt));
    setEditCloseAt(toLocalDateTimeInput(exam.closeAt));
    setEditDurationMinutes(String(exam.durationMinutes));
    setEditIsActive(exam.isActive);
    setModalError(null);
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);

    try {
      const resp = await fetch('/api/admin/exams', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          examName: examName.trim(),
          examUrl: examUrl.trim(),
          displayMode,
          openAt: localInputToIso(openAt),
          closeAt: localInputToIso(closeAt),
          durationMinutes: Number(durationMinutes),
          isActive: true,
        }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setFeedback({
          type: 'ok',
          text:
            displayMode === 'native'
              ? `Ujian "${examName.trim()}" berhasil dibuat dalam Mode Tampilan CBT Asli (anti-salin & anti-klik kanan aktif 100%).`
              : `Ujian "${examName.trim()}" berhasil dibuat dalam Mode Iframe Google Form.`,
        });
        setExamName('');
        setExamUrl('');
        setOpenAt('');
        setCloseAt('');
        setDurationMinutes('90');
        await onRefresh();
      } else {
        setFeedback({
          type: 'err',
          text: data.error || 'Gagal membuat ujian Google Form.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: 'Gangguan jaringan saat menyimpan ujian baru.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEditExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalExam) return;
    setModalSaving(true);
    setModalError(null);
    try {
      const resp = await fetch(`/api/admin/exams/${editModalExam.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          examName: editExamName.trim(),
          examUrl: editExamUrl.trim(),
          displayMode: editDisplayMode,
          openAt: localInputToIso(editOpenAt),
          closeAt: localInputToIso(editCloseAt),
          durationMinutes: Number(editDurationMinutes),
          isActive: editIsActive,
        }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setFeedback({
          type: 'ok',
          text: `Ujian "${editExamName.trim()}" berhasil diperbarui.`,
        });
        setEditModalExam(null);
        await onRefresh();
      } else {
        setModalError(data.error || 'Gagal memperbarui ujian.');
      }
    } catch {
      setModalError('Gangguan jaringan saat menyimpan perubahan.');
    } finally {
      setModalSaving(false);
    }
  };

  const handleToggleActive = async (exam: ExamItem) => {
    try {
      const resp = await fetch(`/api/admin/exams/${exam.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          examName: exam.subjectName || exam.title,
          examUrl: exam.examUrl,
          displayMode: exam.displayMode === 'iframe' ? 'iframe' : 'native',
          openAt: exam.openAt ?? null,
          closeAt: exam.closeAt ?? null,
          durationMinutes: exam.durationMinutes,
          isActive: !exam.isActive,
        }),
      });
      if (!resp.ok) {
        const data = await resp.json();
        setFeedback({
          type: 'err',
          text: data.error || 'Gagal mengubah status aktif ujian.',
        });
        return;
      }
      await onRefresh();
    } catch {
      setFeedback({
        type: 'err',
        text: 'Gagal mengubah status aktif ujian.',
      });
    }
  };

  const handleDeleteExam = async (examId: number) => {
    const target = overview.exams.find((e) => e.id === examId);
    const confirmName = target ? target.subjectName : 'ujian ini';
    if (
      !window.confirm(
        `Yakin ingin menghapus ujian "${confirmName}"? Riwayat sesi peserta pada ujian ini juga akan ikut terhapus.`
      )
    ) {
      return;
    }
    try {
      const resp = await fetch(`/api/admin/exams/${examId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (resp.ok) {
        setFeedback({
          type: 'ok',
          text: `Ujian "${confirmName}" berhasil dihapus.`,
        });
        await onRefresh();
      } else {
        setFeedback({
          type: 'err',
          text: 'Gagal menghapus ujian.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: 'Gangguan jaringan saat menghapus ujian.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Buat Ujian Baru Form Card */}
      <form
        onSubmit={handleCreateExam}
        className="bg-white dark:bg-[#0B0F1A] border border-slate-200/90 dark:border-indigo-500/40 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm"
      >
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7C4DFF] to-[#5B35E5] text-white flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/25">
            <Plus className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F2447] dark:text-white tracking-tight">
              Buat Ujian Baru
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Konfigurasi parameter &amp; tautan Google Form untuk sesi ujian.
            </p>
          </div>
        </div>

        {/* Section 1: INFORMASI DASAR */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-[#F8FBFF] dark:bg-[#0E1422] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase text-[#1D5ED6] dark:text-cyan-400">
            <Link2 className="w-4 h-4" />
            <span>Informasi Dasar</span>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="examNameInput"
              className="block text-xs font-bold text-[#0F2447] dark:text-slate-200"
            >
              Nama Ujian (examName)
            </label>
            <input
              id="examNameInput"
              type="text"
              required
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="Contoh: Penilaian Akhir Semester"
              className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#7C4DFF] focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="examUrlInput"
              className="block text-xs font-bold text-[#0F2447] dark:text-slate-200"
            >
              URL Soal (examUrl)
            </label>
            <input
              id="examUrlInput"
              type="text"
              inputMode="url"
              required
              value={examUrl}
              onChange={(e) => setExamUrl(e.target.value)}
              placeholder="https://docs.google.com/forms/... atau https://bit.ly/..."
              className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#7C4DFF] focus:ring-2 focus:ring-indigo-500/20"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tempel tautan Google Form atau short link (mendukung <span className="font-mono">docs.google.com/forms/...</span>, <span className="font-mono">forms.gle/...</span>, <span className="font-mono">bit.ly/...</span>, <span className="font-mono">s.id/...</span>, <span className="font-mono">tinyurl.com/...</span>).
            </p>
          </div>

          {/* Mode Tampilan CBT Asli vs Iframe */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-bold text-[#0F2447] dark:text-slate-200">
              Mode Tampilan Soal ke Siswa
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDisplayMode('native')}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  displayMode === 'native'
                    ? 'bg-[#E4EEFF] dark:bg-indigo-500/15 border-[#7C4DFF] ring-2 ring-indigo-500/20'
                    : 'bg-white dark:bg-[#090D16] border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F2447] dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#16C45D]" />
                    <span>Mode Tampilan CBT Asli</span>
                  </span>
                  <span className="text-[10px] font-semibold text-[#16C45D]">
                    Anti-Salin 100%
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Tarik soal Google Form publik ke tampilan CBT asli. Salin, cut, &amp; klik kanan mati total di browser biasa.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setDisplayMode('iframe')}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  displayMode === 'iframe'
                    ? 'bg-[#E4EEFF] dark:bg-indigo-500/15 border-[#7C4DFF] ring-2 ring-indigo-500/20'
                    : 'bg-white dark:bg-[#090D16] border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F2447] dark:text-white flex items-center gap-1.5">
                    <ExternalLink className="w-4 h-4 text-[#1D5ED6] dark:text-sky-400" />
                    <span>Mode Iframe Google Form</span>
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Menampilkan halaman Google Form asli. Pilih ini jika form mewajibkan login Google atau upload file.
                </p>
              </button>
            </div>
          </div>
        </div>

        {/* Section 2: JADWAL & BATASAN */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-[#F8FBFF] dark:bg-[#0E1422] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase text-[#1D5ED6] dark:text-cyan-400">
            <Clock className="w-4 h-4" />
            <span>Jadwal &amp; Batasan</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="openAtInput"
                className="block text-xs font-bold text-[#0F2447] dark:text-slate-200"
              >
                Buka Ujian
              </label>
              <input
                id="openAtInput"
                type="datetime-local"
                value={openAt}
                onChange={(e) => setOpenAt(e.target.value)}
                className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF] focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="closeAtInput"
                className="block text-xs font-bold text-[#0F2447] dark:text-slate-200"
              >
                Tutup Ujian
              </label>
              <input
                id="closeAtInput"
                type="datetime-local"
                value={closeAt}
                onChange={(e) => setCloseAt(e.target.value)}
                className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF] focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="durationInput"
              className="block text-xs font-bold text-[#0F2447] dark:text-slate-200"
            >
              Durasi Pengerjaan (Menit)
            </label>
            <input
              id="durationInput"
              type="number"
              min={5}
              max={360}
              required
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className="w-full h-11 px-4 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF] focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Kosongkan Buka/Tutup Ujian jika ujian dapat diakses kapan saja selama status Aktif.
          </p>
          <button
            type="submit"
            disabled={creating}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7C4DFF] to-[#2E7CF6] hover:from-[#6D3DF5] hover:to-[#1D5ED6] text-xs font-semibold text-white flex items-center gap-2 transition-all shadow-md shadow-indigo-600/20 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? 'Memverifikasi & Menyimpan...' : 'Buat & Simpan Ujian'}</span>
          </button>
        </div>
      </form>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Exams Table */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0F2447] dark:text-white">
            Daftar Ujian Google Form ({overview.exams.length})
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Klik Edit untuk mengubah mode tampilan, tautan Google Form, atau jadwal ujian
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F4F8FE] dark:bg-[#0B1120] text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Nama Ujian</th>
                <th className="px-4 py-3 font-semibold">Mode Tampilan</th>
                <th className="px-4 py-3 font-semibold">Tautan Google Form</th>
                <th className="px-4 py-3 font-semibold">Jadwal Buka – Tutup</th>
                <th className="px-4 py-3 font-semibold">Durasi</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {overview.exams.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                  >
                    Belum ada ujian Google Form yang dibuat. Silakan isi form di atas.
                  </td>
                </tr>
              ) : (
                overview.exams.map((exam) => {
                  const isNative = exam.displayMode !== 'iframe';
                  return (
                    <tr
                      key={exam.id}
                      className="hover:bg-[#F4F8FE]/70 dark:hover:bg-slate-900/50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F2447] dark:text-white">
                          {exam.subjectName}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={
                            isNative
                              ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                              : 'font-semibold text-[#1D5ED6] dark:text-sky-400'
                          }
                        >
                          {isNative ? 'CBT Asli (Anti-Salin)' : 'Iframe Google Form'}
                        </span>
                      </td>
                      <td className="px-4 py-3 max-w-[220px]">
                        {isSafeHttpsUrl(exam.examUrl) ? (
                          <a
                            href={exam.examUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-[11px] text-[#1D5ED6] dark:text-sky-400 hover:underline inline-flex items-center gap-1 truncate max-w-full"
                            title={exam.examUrl}
                          >
                            <span className="truncate">{exam.examUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-red-500 font-medium">
                            URL belum diatur
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatScheduleDisplay(exam)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {exam.durationMinutes} mnt
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(exam)}
                          className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                            exam.isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-500/50 text-emerald-700 dark:text-emerald-200'
                              : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {exam.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(exam)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#E4EEFF] hover:bg-[#D8E7FF] dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-[#1D5ED6] dark:text-sky-300 flex items-center gap-1.5 transition-colors"
                            title="Edit Ujian Google Form"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteExam(exam.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            title="Hapus Ujian"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Exam Modal */}
      {editModalExam && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-xl w-full bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E4EEFF] dark:bg-indigo-500/20 flex items-center justify-center text-[#1D5ED6] dark:text-indigo-400">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F2447] dark:text-white">
                    Edit Ujian Google Form
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ID #{editModalExam.id} · {editModalExam.subjectName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditModalExam(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditExam} className="p-6 space-y-4 overflow-y-auto">
              {modalError && (
                <div className="px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/40 text-xs text-red-600 dark:text-red-300">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nama Ujian (examName)
                </label>
                <input
                  type="text"
                  required
                  value={editExamName}
                  onChange={(e) => setEditExamName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  URL Soal (examUrl)
                </label>
                <input
                  type="text"
                  inputMode="url"
                  required
                  value={editExamUrl}
                  onChange={(e) => setEditExamUrl(e.target.value)}
                  placeholder="https://docs.google.com/forms/... atau https://bit.ly/..."
                  className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Mode Tampilan Soal
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditDisplayMode('native')}
                    className={`text-left p-3 rounded-xl border text-xs transition-all ${
                      editDisplayMode === 'native'
                        ? 'bg-[#E4EEFF] dark:bg-indigo-500/15 border-[#7C4DFF] text-[#0F2447] dark:text-white font-semibold'
                        : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Mode Tampilan CBT Asli (Anti-Salin 100%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditDisplayMode('iframe')}
                    className={`text-left p-3 rounded-xl border text-xs transition-all ${
                      editDisplayMode === 'iframe'
                        ? 'bg-[#E4EEFF] dark:bg-indigo-500/15 border-[#7C4DFF] text-[#0F2447] dark:text-white font-semibold'
                        : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Mode Iframe Google Form
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Buka Ujian
                  </label>
                  <input
                    type="datetime-local"
                    value={editOpenAt}
                    onChange={(e) => setEditOpenAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tutup Ujian
                  </label>
                  <input
                    type="datetime-local"
                    value={editCloseAt}
                    onChange={(e) => setEditCloseAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Durasi Pengerjaan (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={360}
                    required
                    value={editDurationMinutes}
                    onChange={(e) => setEditDurationMinutes(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#7C4DFF]"
                  />
                </div>

                <div className="space-y-1.5 flex flex-col justify-end">
                  <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700">
                    <input
                      type="checkbox"
                      checked={editIsActive}
                      onChange={(e) => setEditIsActive(e.target.checked)}
                      className="accent-emerald-600 w-4 h-4 rounded"
                    />
                    <span className="font-semibold">Ujian Aktif</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditModalExam(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={modalSaving}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7C4DFF] to-[#2E7CF6] hover:from-[#6D3DF5] hover:to-[#1D5ED6] text-xs font-semibold text-white flex items-center gap-2 transition-all shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{modalSaving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
