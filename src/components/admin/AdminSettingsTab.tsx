import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Upload,
} from 'lucide-react';
import { AdminOverviewData } from '@/src/types/cbt';

interface AdminSettingsTabProps {
  overview: AdminOverviewData;
  adminToken: string;
  onRefresh: () => Promise<void>;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  overview,
  adminToken,
  onRefresh,
}) => {
  const [schoolName, setSchoolName] = useState(overview.institution.schoolName);
  const [logoUrl, setLogoUrl] = useState(overview.institution.logoUrl);
  const [academicYear, setAcademicYear] = useState(overview.institution.academicYear);
  const [examEventName, setExamEventName] = useState(
    overview.institution.examEventName
  );
  const [passingScore, setPassingScore] = useState(
    String(overview.institution.passingScore)
  );
  const [maxViolations, setMaxViolations] = useState(
    String(overview.institution.maxViolations ?? 3)
  );
  const [newPin, setNewPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [pinSaving, setPinSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          schoolName,
          logoUrl,
          academicYear,
          examEventName,
          passingScore: Number(passingScore),
          maxViolations: Number(maxViolations),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyimpan profil.' });
      } else {
        setFeedback({ type: 'ok', text: 'Profil satuan pendidikan berhasil disimpan.' });
        await onRefresh();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Terjadi gangguan jaringan.' });
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setFeedback(null);

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const resp = await fetch('/api/admin/media', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'image/png',
            dataBase64: result,
          }),
        });
        const data = await resp.json();
        if (resp.ok && data.url) {
          setLogoUrl(data.url);
          setFeedback({ type: 'ok', text: 'Logo berhasil diunggah. Klik Simpan Profil.' });
        } else {
          setFeedback({ type: 'err', text: data.error || 'Gagal mengunggah logo.' });
        }
        setUploadingLogo(false);
      };
      reader.readAsDataURL(file);
    } catch {
      setUploadingLogo(false);
      setFeedback({ type: 'err', text: 'Gagal membaca file logo.' });
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      setFeedback({ type: 'err', text: 'PIN baru minimal 4 karakter.' });
      return;
    }
    setPinSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/settings/change-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ newPin: newPin.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal mengganti PIN.' });
      } else {
        setNewPin('');
        setFeedback({
          type: 'ok',
          text: data.overriddenByEnv
            ? 'PIN database diperbarui (Catatan: ADMIN_PIN di environment server masih aktif).'
            : 'PIN Proktor/Admin berhasil diperbarui.',
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Gagal memperbarui PIN.' });
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Peserta Terdaftar</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#0F2447] dark:text-white mt-1">
            {overview.metrics.totalParticipants}
          </p>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Ujian Selesai</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#16C45D] dark:text-emerald-400 mt-1">
            {overview.metrics.totalCompleted}
          </p>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Peserta Belum Ujian</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {overview.metrics.notStartedCount}
          </p>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Jadwal Ujian Aktif</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#1D5ED6] dark:text-sky-400 mt-1">
            {overview.metrics.totalExams}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-500/50 text-emerald-700 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-500/50 text-red-700 dark:text-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Institution Settings + Change PIN */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-8 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-sm"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Building2 className="w-5 h-5 text-[#1D5ED6] dark:text-sky-400" />
            <h2 className="text-base font-bold text-[#0F2447] dark:text-white">
              Pengaturan Profil Satuan Pendidikan
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nama Sekolah / Instansi
              </label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tahun Pelajaran
              </label>
              <input
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nama Acara Ujian
              </label>
              <input
                type="text"
                required
                value={examEventName}
                onChange={(e) => setExamEventName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                KKM Default (0–100)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={passingScore}
                onChange={(e) => setPassingScore(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Batas Keluar Siswa (1–20x)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                required
                value={maxViolations}
                onChange={(e) => setMaxViolations(e.target.value)}
                title="Jumlah maksimal keluar tab/layar penuh sebelum layar siswa terkunci"
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Logo Institusi
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <img
                src={logoUrl}
                alt="Logo institusi"
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-[#F4F8FE] dark:bg-[#090D16]"
              />
              <div className="flex-1 min-w-[200px] space-y-2">
                <input
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#2E7CF6]"
                />
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#E4EEFF] hover:bg-[#D8E7FF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-blue-200/60 dark:border-slate-700 text-xs font-semibold text-[#0F2447] dark:text-slate-200 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#1D5ED6] dark:text-sky-400" />
                  <span>{uploadingLogo ? 'Mengunggah...' : 'Unggah File Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-50 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition-all"
            >
              {saving ? 'Menyimpan...' : 'Simpan Profil Institusi'}
            </button>
          </div>
        </form>

        {/* Change Admin PIN */}
        <form
          onSubmit={handleChangePin}
          className="lg:col-span-4 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <KeyRound className="w-5 h-5 text-amber-500 dark:text-amber-400" />
            <h2 className="text-base font-bold text-[#0F2447] dark:text-white">Ganti PIN Admin</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Perbarui PIN login proktor secara berkala untuk menjaga keamanan pengaturan
            ujian dan kontrol peserta.
          </p>
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              PIN Admin Baru
            </label>
            <input
              type="password"
              required
              minLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="Minimal 4 karakter"
              className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
            />
          </div>
          <button
            type="submit"
            disabled={pinSaving}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0F2447] hover:bg-[#194E94] dark:bg-slate-800 dark:hover:bg-slate-700 text-sm font-semibold text-white transition-colors"
          >
            {pinSaving ? 'Memperbarui...' : 'Perbarui PIN Admin'}
          </button>
        </form>
      </div>
    </div>
  );
};
