import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  FileDown,
  FileSpreadsheet,
  Lock,
  RotateCcw,
  Search,
  Square,
  Unlock,
} from 'lucide-react';
import { AdminOverviewData, AdminSessionRow } from '@/src/types/cbt';

interface AdminResultsAndResetTabProps {
  mode: 'results' | 'reset';
  overview: AdminOverviewData;
  adminToken: string;
  onRefresh: () => Promise<void>;
}

export const AdminResultsAndResetTab: React.FC<AdminResultsAndResetTabProps> = ({
  mode,
  overview,
  adminToken,
  onRefresh,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<number>>(new Set());
  const [resetTarget, setResetTarget] = useState<AdminSessionRow | null>(null);
  const [bulkResetConfirmOpen, setBulkResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [unlockingSessionId, setUnlockingSessionId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.results.filter((r) => {
      if (selectedExamId !== 'all' && String(r.examId) !== selectedExamId) {
        return false;
      }
      if (!q) return true;
      return (
        r.examNumber.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.subjectName.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
      );
    });
  }, [overview.results, selectedExamId, search]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.sessions.filter((s) => {
      if (selectedExamId !== 'all' && String(s.examId) !== selectedExamId) {
        return false;
      }
      if (!q) return true;
      return (
        s.examNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    });
  }, [overview.sessions, selectedExamId, search]);

  const visibleSelectedSessions = useMemo(
    () => filteredSessions.filter((s) => selectedSessionIds.has(s.id)),
    [filteredSessions, selectedSessionIds]
  );

  const allFilteredSelected =
    filteredSessions.length > 0 &&
    visibleSelectedSessions.length === filteredSessions.length;

  const toggleSelectSession = (sessionId: number) => {
    setSelectedSessionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedSessionIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const s of filteredSessions) {
          next.delete(s.id);
        }
      } else {
        for (const s of filteredSessions) {
          next.add(s.id);
        }
      }
      return next;
    });
  };

  const handleExportExcel = () => {
    const rows = filteredResults.map((r, idx) => ({
      No: idx + 1,
      Nomor_Peserta: r.examNumber,
      Nama_Peserta: r.fullName,
      Kelas: r.className,
      Nama_Ujian: r.subjectName,
      Status_Pengiriman: r.passingStatus,
      Integritas: r.integrityStatus,
      Waktu_Selesai: new Date(r.completedAt).toLocaleString('id-ID'),
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Peserta_Ujian');
    XLSX.writeFile(
      wb,
      `Rekap_Peserta_Ujian_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text(overview.institution.schoolName, 14, 16);
    doc.setFontSize(10);
    doc.text(
      `${overview.institution.examEventName} · Tahun Pelajaran ${overview.institution.academicYear}`,
      14,
      23
    );

    autoTable(doc, {
      startY: 30,
      head: [
        [
          'No',
          'No. Peserta',
          'Nama Peserta',
          'Kelas',
          'Nama Ujian',
          'Status Pengiriman',
          'Integritas',
          'Waktu Selesai',
        ],
      ],
      body: filteredResults.map((r, idx) => [
        idx + 1,
        r.examNumber,
        r.fullName,
        r.className,
        r.subjectName,
        r.passingStatus,
        r.integrityStatus,
        new Date(r.completedAt).toLocaleString('id-ID'),
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [13, 35, 71] },
    });

    doc.save(`Rekap_Peserta_Ujian_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const handleConfirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/reset-participant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          participantId: resetTarget.participantId,
          examId: resetTarget.examId,
        }),
      });
      if (resp.ok) {
        setFeedback(
          `Sesi ujian untuk ${resetTarget.fullName} (${resetTarget.subjectName}) berhasil direset.`
        );
        setSelectedSessionIds((prev) => {
          const next = new Set(prev);
          next.delete(resetTarget.id);
          return next;
        });
        setResetTarget(null);
        await onRefresh();
      } else {
        const data = await resp.json();
        setFeedback(data.error || 'Gagal mereset status peserta.');
      }
    } catch {
      setFeedback('Gangguan jaringan saat mereset peserta.');
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmBulkReset = async () => {
    if (visibleSelectedSessions.length === 0) return;
    setResetting(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/reset-participants-bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          items: visibleSelectedSessions.map((s) => ({
            participantId: s.participantId,
            examId: s.examId,
          })),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        const count = Number(data.resetCount ?? visibleSelectedSessions.length);
        setFeedback(
          `${count} sesi ujian peserta terpilih berhasil direset. Peserta dapat login ulang.`
        );
        setSelectedSessionIds((prev) => {
          const next = new Set(prev);
          for (const s of visibleSelectedSessions) {
            next.delete(s.id);
          }
          return next;
        });
        setBulkResetConfirmOpen(false);
        await onRefresh();
      } else {
        setFeedback(data.error || 'Gagal mereset status peserta terpilih.');
      }
    } catch {
      setFeedback('Gangguan jaringan saat mereset peserta terpilih.');
    } finally {
      setResetting(false);
    }
  };

  const handleUnlockSession = async (session: AdminSessionRow) => {
    setUnlockingSessionId(session.id);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/unlock-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ sessionId: session.id }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setFeedback(
          `Kunci layar ujian untuk ${session.fullName} (${session.subjectName}) berhasil dibuka. Peserta dapat melanjutkan ujian.`
        );
        await onRefresh();
      } else {
        setFeedback(data.error || 'Gagal membuka kunci layar peserta.');
      }
    } catch {
      setFeedback('Gangguan jaringan saat membuka kunci layar peserta.');
    } finally {
      setUnlockingSessionId(null);
    }
  };

  const maxViolationsLimit = overview.institution.maxViolations ?? 3;

  return (
    <div className="space-y-6">
      {/* Filter and Export Bar */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="h-9 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#0F2447] dark:text-white focus:outline-none focus:border-[#2E7CF6]"
          >
            <option value="all">Semua Ujian</option>
            {overview.exams.map((e) => (
              <option key={e.id} value={String(e.id)}>
                {e.subjectName}
              </option>
            ))}
          </select>

          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari peserta..."
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
          </div>
        </div>

        {mode === 'results' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredResults.length === 0}
              className="px-3.5 py-2 rounded-xl bg-[#16C45D] hover:bg-emerald-600 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={filteredResults.length === 0}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-blue-50 dark:bg-sky-950/50 border border-blue-200 dark:border-sky-500/40 text-xs text-[#0F2447] dark:text-sky-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {mode === 'results' ? (
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F2447] dark:text-white">
              Rekap Peserta Selesai Google Form ({filteredResults.length})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Skor &amp; jawaban terperinci tersedia di spreadsheet Google Form masing-masing ujian
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F8FE] dark:bg-[#0B1120] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">No. Peserta</th>
                  <th className="px-4 py-3 font-semibold">Nama Peserta</th>
                  <th className="px-4 py-3 font-semibold">Kelas</th>
                  <th className="px-4 py-3 font-semibold">Nama Ujian</th>
                  <th className="px-4 py-3 font-semibold">Status Pengiriman</th>
                  <th className="px-4 py-3 font-semibold">Integritas</th>
                  <th className="px-4 py-3 font-semibold">Waktu Selesai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredResults.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      Belum ada peserta yang menyelesaikan ujian untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredResults.map((r) => (
                    <tr
                      key={r.id}
                      className="hover:bg-[#F4F8FE]/70 dark:hover:bg-slate-900/50"
                    >
                      <td className="px-4 py-3 font-mono tabular-nums text-[#1D5ED6] dark:text-sky-300 font-semibold">
                        {r.examNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-900 dark:text-white font-semibold">
                        {r.fullName}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {r.className}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                        {r.subjectName}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            r.passingStatus === 'Dicurigai Curang'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          }
                        >
                          {r.passingStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            r.integrityStatus === 'Dicurigai Curang'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {r.integrityStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(r.completedAt).toLocaleString('id-ID')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-[#0F2447] dark:text-white">
                Status Sesi Ujian Peserta ({filteredSessions.length})
              </h3>
              {visibleSelectedSessions.length > 0 && (
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {visibleSelectedSessions.length} ditandai
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={filteredSessions.length === 0}
                onClick={toggleSelectAllFiltered}
                className="px-3 py-1.5 rounded-xl bg-[#F4F8FE] hover:bg-[#E4EEFF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-xs font-semibold text-[#0F2447] dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
              >
                {allFilteredSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#1D5ED6] dark:text-sky-400" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                )}
                <span>{allFilteredSelected ? 'Batal Tandai Semua' : 'Tandai Semua'}</span>
              </button>

              <button
                type="button"
                disabled={visibleSelectedSessions.length === 0}
                onClick={() => setBulkResetConfirmOpen(true)}
                className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Terpilih ({visibleSelectedSessions.length})</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F8FE] dark:bg-[#0B1120] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="pl-4 pr-2 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      disabled={filteredSessions.length === 0}
                      onChange={toggleSelectAllFiltered}
                      aria-label="Tandai semua peserta"
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#2E7CF6] focus:ring-[#2E7CF6] cursor-pointer"
                    />
                  </th>
                  <th className="px-4 py-3 font-semibold">No. Peserta</th>
                  <th className="px-4 py-3 font-semibold">Nama Peserta</th>
                  <th className="px-4 py-3 font-semibold">Nama Ujian</th>
                  <th className="px-4 py-3 font-semibold">Pelanggaran</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      Belum ada sesi ujian peserta yang berjalan atau selesai.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((s) => {
                    const isChecked = selectedSessionIds.has(s.id);
                    return (
                      <tr
                        key={s.id}
                        className={
                          isChecked
                            ? 'bg-amber-50/70 dark:bg-amber-950/25'
                            : 'hover:bg-[#F4F8FE]/70 dark:hover:bg-slate-900/50'
                        }
                      >
                        <td className="pl-4 pr-2 py-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectSession(s.id)}
                            aria-label={`Pilih ${s.fullName}`}
                            className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#2E7CF6] focus:ring-[#2E7CF6] cursor-pointer"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#1D5ED6] dark:text-sky-300 font-semibold">
                          {s.examNumber}
                        </td>
                        <td className="px-4 py-3 text-slate-900 dark:text-white font-semibold">
                          {s.fullName}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                          {s.subjectName}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {s.violationsCount}/{maxViolationsLimit}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={
                              s.isLocked && !s.isCompleted
                                ? 'text-red-600 dark:text-red-400 font-semibold inline-flex items-center gap-1'
                                : s.statusNote === 'Dicurigai Curang'
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : s.isCompleted
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-[#1D5ED6] dark:text-sky-400 font-semibold'
                            }
                            title={s.statusNote}
                          >
                            {s.isLocked && !s.isCompleted ? (
                              <>
                                <Lock className="w-3.5 h-3.5 shrink-0" />
                                <span>Layar Terkunci</span>
                              </>
                            ) : s.statusNote === 'Dicurigai Curang' ? (
                              'Terkunci (Dicurigai Curang)'
                            ) : s.isCompleted ? (
                              'Selesai'
                            ) : (
                              'Sedang Mengerjakan'
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {s.isLocked && !s.isCompleted && (
                              <button
                                type="button"
                                disabled={unlockingSessionId === s.id}
                                onClick={() => void handleUnlockSession(s)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 border border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-200 font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>
                                  {unlockingSessionId === s.id
                                    ? 'Membuka...'
                                    : 'Buka Kunci Layar'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setResetTarget(s)}
                              className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-600/20 dark:hover:bg-amber-600/30 border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-200 font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset Ujian</span>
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
      )}

      {/* Confirm Single Reset Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-amber-300 dark:border-amber-500/50 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 dark:text-amber-400 shrink-0" />
              <h3 className="text-base font-bold text-[#0F2447] dark:text-white">
                Konfirmasi Reset Status Peserta
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Anda akan menghapus sesi ujian dan status penyelesaian milik{' '}
              <strong className="text-slate-900 dark:text-white">
                {resetTarget.fullName}
              </strong>{' '}
              (<span className="font-mono">{resetTarget.examNumber}</span>) untuk
              ujian{' '}
              <strong className="text-slate-900 dark:text-white">
                {resetTarget.subjectName}
              </strong>
              . Peserta dapat login ulang setelah direset.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleConfirmReset()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white transition-colors"
              >
                {resetting ? 'Mereset...' : 'Ya, Reset Peserta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Bulk Reset Modal */}
      {bulkResetConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-amber-300 dark:border-amber-500/50 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 dark:text-amber-400 shrink-0" />
              <h3 className="text-base font-bold text-[#0F2447] dark:text-white">
                Konfirmasi Reset Massal ({visibleSelectedSessions.length} Peserta)
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Anda akan mereset sesi ujian dan status penyelesaian untuk{' '}
              <strong className="text-slate-900 dark:text-white">
                {visibleSelectedSessions.length} peserta terpilih
              </strong>
              . Semua peserta tersebut dapat login dan mengerjakan ulang ujian.
            </p>
            <div className="max-h-36 overflow-y-auto bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
              {visibleSelectedSessions.slice(0, 12).map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{s.fullName}</span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {s.examNumber}
                  </span>
                </div>
              ))}
              {visibleSelectedSessions.length > 12 && (
                <p className="text-[10px] text-slate-500 pt-1">
                  ...dan {visibleSelectedSessions.length - 12} peserta lainnya
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setBulkResetConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleConfirmBulkReset()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white transition-colors"
              >
                {resetting
                  ? 'Mereset...'
                  : `Ya, Reset ${visibleSelectedSessions.length} Peserta`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
