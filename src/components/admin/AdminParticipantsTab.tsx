import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { AdminOverviewData, ParticipantItem } from '@/src/types/cbt';

interface AdminParticipantsTabProps {
  overview: AdminOverviewData;
  adminToken: string;
  onRefresh: () => Promise<void>;
}

export const AdminParticipantsTab: React.FC<AdminParticipantsTabProps> = ({
  overview,
  adminToken,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [examNumber, setExamNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [className, setClassName] = useState('IX A');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const completedByParticipant = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of overview.results) {
      map.set(r.participantId, (map.get(r.participantId) ?? 0) + 1);
    }
    return map;
  }, [overview.results]);

  const filteredParticipants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return overview.participants;
    return overview.participants.filter(
      (p) =>
        p.examNumber.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q)
    );
  }, [overview.participants, search]);

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const resp = await fetch('/api/admin/participants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          examNumber,
          fullName,
          className,
          isActive: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setMessage(data.error || 'Gagal menambah peserta.');
      } else {
        setExamNumber('');
        setFullName('');
        setMessage('Peserta baru berhasil ditambahkan.');
        await onRefresh();
      }
    } catch {
      setMessage('Gangguan koneksi saat menyimpan peserta.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (p: ParticipantItem) => {
    setMessage(null);
    try {
      const resp = await fetch(`/api/admin/participants/${p.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (resp.ok) {
        await onRefresh();
      }
    } catch {
      setMessage('Gagal menghapus peserta.');
    }
  };

  const handleDownloadTemplate = () => {
    const templateRows = [
      {
        Nomor_Peserta: '2026-101',
        Nama_Lengkap: 'Contoh Siswa SMP',
        Kelas: 'IX A',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Peserta');
    XLSX.writeFile(wb, 'Template_Import_Peserta_CBT.xlsx');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMessage(null);

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);

      const items = rows
        .map((row) => ({
          examNumber: String(
            row.Nomor_Peserta ?? row.exam_number ?? row.no_peserta ?? ''
          ).trim(),
          fullName: String(
            row.Nama_Lengkap ?? row.full_name ?? row.nama ?? ''
          ).trim(),
          className:
            String(row.Kelas ?? row.class_name ?? row.kelas ?? 'IX A').trim() ||
            'IX A',
          isActive: true,
        }))
        .filter((i) => i.examNumber.length > 0 && i.fullName.length > 0);

      if (items.length === 0) {
        setMessage(
          'Tidak ditemukan baris valid. Gunakan kolom Nomor_Peserta, Nama_Lengkap, Kelas.'
        );
        return;
      }

      const resp = await fetch('/api/admin/participants/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ items }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setMessage(`Berhasil mengimpor ${data.importedCount} data peserta.`);
        await onRefresh();
      } else {
        setMessage(data.error || 'Gagal mengimpor file peserta.');
      }
    } catch {
      setMessage('File Excel/CSV tidak dapat dibaca.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Add Single & Excel Import Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddSingle}
          className="lg:col-span-8 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <h2 className="text-base font-bold text-[#0F2447] dark:text-white">
            Tambah Peserta Satuan
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={examNumber}
              onChange={(e) => setExamNumber(e.target.value)}
              placeholder="No. Peserta (2026-009)"
              className="h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nama Lengkap"
              className="h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
            <input
              type="text"
              required
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="Kelas"
              className="h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] text-xs font-semibold text-white flex items-center gap-2 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'Menyimpan...' : 'Tambah Peserta'}</span>
            </button>
          </div>
        </form>

        <div className="lg:col-span-4 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
              <FileSpreadsheet className="w-4 h-4" />
              <span>Import Massal Excel / CSV</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Unduh template .xlsx lalu unggah daftar peserta sekaligus untuk sinkronisasi
              database.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="flex-1 py-2 px-3 rounded-xl bg-[#E4EEFF] hover:bg-[#D8E7FF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-blue-200/60 dark:border-slate-700 text-xs font-semibold text-[#0F2447] dark:text-slate-200 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Template .xlsx</span>
            </button>
            <label className="flex-1 py-2 px-3 rounded-xl bg-[#16C45D] hover:bg-emerald-600 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              <span>Import Excel</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportFile}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {message && (
        <div className="px-4 py-3 rounded-xl bg-blue-50 dark:bg-sky-950/50 border border-blue-200 dark:border-sky-500/40 text-xs text-[#0F2447] dark:text-sky-200">
          {message}
        </div>
      )}

      {/* Participants Table */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F2447] dark:text-white">
            Daftar Peserta Ujian ({filteredParticipants.length})
          </h3>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. peserta / nama..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F4F8FE] dark:bg-[#0B1120] text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">No. Peserta</th>
                <th className="px-4 py-3 font-semibold">Nama Lengkap</th>
                <th className="px-4 py-3 font-semibold">Kelas</th>
                <th className="px-4 py-3 font-semibold">Status Ujian</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredParticipants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada peserta yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                filteredParticipants.map((p) => {
                  const finishedCount = completedByParticipant.get(p.id) ?? 0;
                  return (
                    <tr key={p.id} className="hover:bg-[#F4F8FE]/70 dark:hover:bg-slate-900/50">
                      <td className="px-4 py-3 font-mono tabular-nums font-semibold text-[#1D5ED6] dark:text-sky-300">
                        {p.examNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-900 dark:text-white font-semibold">{p.fullName}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{p.className}</td>
                      <td className="px-4 py-3">
                        {finishedCount > 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            Selesai ({finishedCount} Mapel)
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">Belum Ujian</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDelete(p)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          title="Hapus Peserta"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
