import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { SupabaseConfigView, SupabaseTestResult } from '@/src/types/cbt';

interface AdminSupabaseTabProps {
  adminToken: string;
}

const SUPABASE_SCHEMA_SQL = `-- Skema PostgreSQL & RLS untuk BOGACBT (Multi-Jenis Soal, Tingkat SMP)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor

CREATE TABLE IF NOT EXISTS public.institution_settings (
  id BIGINT PRIMARY KEY,
  school_name TEXT NOT NULL DEFAULT 'SMP NEGERI 3 BOJONG',
  logo_url TEXT NOT NULL DEFAULT '',
  academic_year TEXT NOT NULL DEFAULT '2026/2027',
  exam_event_name TEXT NOT NULL DEFAULT 'UJIAN CBT & ANDORID BOGA',
  passing_score INTEGER NOT NULL DEFAULT 75,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.participants (
  id BIGINT PRIMARY KEY,
  exam_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  nisn TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT 'IX A',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.exams (
  id BIGINT PRIMARY KEY,
  title TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  exam_date TEXT NOT NULL DEFAULT '2026-11-27',
  passing_score INTEGER NOT NULL DEFAULT 75,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  randomize_questions BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id BIGINT PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_number INTEGER NOT NULL,
  question_type TEXT NOT NULL DEFAULT 'single_choice',
  question_text TEXT NOT NULL,
  image_url TEXT,
  option_a TEXT NOT NULL DEFAULT '',
  option_b TEXT NOT NULL DEFAULT '',
  option_c TEXT NOT NULL DEFAULT '',
  option_d TEXT NOT NULL DEFAULT '',
  option_a_image TEXT,
  option_b_image TEXT,
  option_c_image TEXT,
  option_d_image TEXT,
  matching_pairs_json TEXT NOT NULL DEFAULT '[]',
  correct_answer TEXT NOT NULL,
  score_weight INTEGER NOT NULL DEFAULT 1
);

-- Migrasi aman bila tabel public.questions sudah ada sebelumnya
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS question_type TEXT NOT NULL DEFAULT 'single_choice';
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS matching_pairs_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_correct_answer_check;

CREATE TABLE IF NOT EXISTS public.exam_results (
  id BIGINT PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  participant_id BIGINT NOT NULL REFERENCES public.participants(id) ON DELETE CASCADE,
  total_correct INTEGER NOT NULL DEFAULT 0,
  total_wrong INTEGER NOT NULL DEFAULT 0,
  total_empty INTEGER NOT NULL DEFAULT 0,
  final_score INTEGER NOT NULL DEFAULT 0,
  passing_status TEXT NOT NULL DEFAULT 'Belum Lulus',
  integrity_status TEXT NOT NULL DEFAULT 'Normal',
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (exam_id, participant_id)
);

-- Aktifkan Row Level Security (akses penuh dilakukan lewat Service Role di server)
ALTER TABLE public.institution_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_results ENABLE ROW LEVEL SECURITY;

-- Bucket Storage opsional untuk gambar soal
INSERT INTO storage.buckets (id, name, public)
VALUES ('cbt-media', 'cbt-media', true)
ON CONFLICT (id) DO NOTHING;`;

export const AdminSupabaseTab: React.FC<AdminSupabaseTabProps> = ({
  adminToken,
}) => {
  const [config, setConfig] = useState<SupabaseConfigView | null>(null);
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [serviceRoleKey, setServiceRoleKey] = useState('');
  const [storageBucket, setStorageBucket] = useState('cbt-media');
  const [isEnabled, setIsEnabled] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [testResult, setTestResult] = useState<SupabaseTestResult | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/supabase/config', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as SupabaseConfigView;
        setConfig(data);
        setSupabaseUrl(data.supabaseUrl || '');
        setStorageBucket(data.storageBucket || 'cbt-media');
        setIsEnabled(data.isEnabled);
      }
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/supabase/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          supabaseUrl: supabaseUrl.trim(),
          anonKey: anonKey.trim() || undefined,
          serviceRoleKey: serviceRoleKey.trim() || undefined,
          storageBucket: storageBucket.trim() || 'cbt-media',
          isEnabled,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFeedback({
          type: 'err',
          text: data.error || 'Gagal menyimpan konfigurasi Supabase.',
        });
      } else {
        setConfig(data.config as SupabaseConfigView);
        setAnonKey('');
        setServiceRoleKey('');
        setFeedback({
          type: 'ok',
          text: 'Konfigurasi koneksi API Supabase berhasil disimpan dengan enkripsi server.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: 'Terjadi gangguan jaringan saat menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKeys = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/supabase/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          supabaseUrl: supabaseUrl.trim(),
          storageBucket: storageBucket.trim() || 'cbt-media',
          isEnabled: false,
          clearKeys: true,
        }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setConfig(data.config as SupabaseConfigView);
        setIsEnabled(false);
        setTestResult(null);
        setFeedback({
          type: 'ok',
          text: 'Kunci API Supabase tersimpan di database telah dihapus.',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/supabase/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await resp.json()) as SupabaseTestResult;
      setTestResult(data);
      await loadConfig();
    } catch {
      setTestResult({
        ok: false,
        latencyMs: 0,
        message: 'Gagal menghubungi server aplikasi untuk uji koneksi.',
        tables: [],
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSyncToSupabase = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/supabase/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFeedback({
          type: 'err',
          text: data.error || 'Gagal menyinkronkan data ke Supabase.',
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Sinkronisasi sukses: ${data.totalSynced} baris data (Institusi: ${data.counts.institution}, Peserta: ${data.counts.participants}, Ujian: ${data.counts.exams}, Soal: ${data.counts.questions}, Nilai: ${data.counts.results}) terkirim ke Supabase.`,
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: 'Gangguan jaringan saat menyinkronkan data ke Supabase.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Fallback ignored cleanly
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
        Memuat pengaturan integrasi Supabase...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Status Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Status Integrasi</p>
          <p
            className={`font-display text-lg font-bold mt-1 ${
              config?.isEnabled && config?.supabaseUrl
                ? 'text-[#16C45D] dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {config?.isEnabled && config?.supabaseUrl
              ? 'Terhubung & Aktif'
              : config?.lastTestStatus === 'Terhubung'
              ? 'Belum Diaktifkan'
              : config?.supabaseUrl && (config?.hasAnonKey || config?.hasServiceKey)
              ? 'Siap Diuji'
              : 'Belum Terhubung'}
          </p>
          {!config?.isEnabled && config?.lastTestStatus === 'Terhubung' && (
            <p className="text-[11px] text-amber-600 dark:text-amber-300 mt-1">
              Centang &ldquo;Aktifkan Integrasi&rdquo; lalu simpan, atau klik Uji Koneksi API.
            </p>
          )}
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Sumber Kredensial</p>
          <p className="font-display text-lg font-bold text-[#0F2447] dark:text-white mt-1">
            {config?.envOverrideActive
              ? 'Server Secrets (.env)'
              : config?.hasServiceKey || config?.hasAnonKey
              ? 'Terenkripsi di Admin'
              : 'Belum Diisi'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">Hasil Uji Terakhir</p>
          <p className="font-mono text-sm font-bold text-[#1D5ED6] dark:text-sky-400 mt-1.5">
            {config?.lastTestStatus || 'Belum pernah diuji'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs font-medium flex items-start gap-2.5 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-500/50 text-red-700 dark:text-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: API Settings Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-[#1D5ED6] dark:text-sky-400" />
              <h2 className="text-base font-bold text-[#0F2447] dark:text-white">
                Pengaturan Koneksi API Supabase
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/40 px-2.5 py-1 rounded-full">
              <ShieldCheck className="w-3.5 h-3.5" />
              Enkripsi Server-Side
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Supabase Project URL
            </label>
            <input
              type="url"
              value={supabaseUrl}
              onChange={(e) => {
                setSupabaseUrl(e.target.value);
                if (!config?.supabaseUrl && e.target.value.trim()) {
                  setIsEnabled(true);
                }
              }}
              placeholder="https://kodeproyekanda.supabase.co"
              className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Diambil dari Dashboard Supabase &rarr; Project Settings &rarr; Data API &rarr; Project URL.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Anon / Publishable Key
              </label>
              {config?.anonKeyPreview && (
                <span className="text-[11px] font-mono text-[#1D5ED6] dark:text-sky-400">
                  Tersimpan: {config.anonKeyPreview}
                </span>
              )}
            </div>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder={
                  config?.hasAnonKey
                    ? 'Kosongkan jika tidak ingin mengubah key tersimpan'
                    : 'Tempel eyJhbGciOi... (anon public key)'
                }
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Service Role Key (Wajib untuk Sinkronisasi Penuh)
              </label>
              {config?.serviceKeyPreview && (
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  Tersimpan: {config.serviceKeyPreview}
                </span>
              )}
            </div>
            <div className="relative">
              <Server className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                value={serviceRoleKey}
                onChange={(e) => setServiceRoleKey(e.target.value)}
                placeholder={
                  config?.hasServiceKey
                    ? 'Kosongkan jika tidak ingin mengubah secret tersimpan'
                    : 'Tempel service_role secret key (hanya disimpan di server)'
                }
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Service Role Key dienkripsi AES-256-GCM di server dan tidak pernah dikirim ulang ke browser.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nama Storage Bucket
              </label>
              <input
                type="text"
                value={storageBucket}
                onChange={(e) => setStorageBucket(e.target.value)}
                placeholder="cbt-media"
                className="w-full h-10 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                className="accent-[#1D5ED6] w-4 h-4"
              />
              <span>Aktifkan Integrasi &amp; Sinkronisasi Supabase</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-50 text-xs font-semibold text-white transition-all"
              >
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>

              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestConnection()}
                className="px-4 py-2.5 rounded-xl bg-[#E4EEFF] hover:bg-[#D8E7FF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-blue-200/70 dark:border-slate-700 text-xs font-semibold text-[#0F2447] dark:text-white flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                <span>{testing ? 'Menguji...' : 'Uji Koneksi API'}</span>
              </button>

              <button
                type="button"
                disabled={syncing || !config?.supabaseUrl || !config?.hasServiceKey}
                onClick={() => void handleSyncToSupabase()}
                className="px-4 py-2.5 rounded-xl bg-[#16C45D] hover:bg-emerald-600 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Data'}</span>
              </button>
            </div>

            {(config?.hasAnonKey || config?.hasServiceKey) && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleClearKeys()}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Key</span>
              </button>
            )}
          </div>

          {testResult && (
            <div
              className={`p-4 rounded-2xl border space-y-3 ${
                testResult.ok
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/40'
                  : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-500/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F2447] dark:text-white">
                  {testResult.message}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {testResult.latencyMs} ms
                </span>
              </div>
              {testResult.tables.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {testResult.tables.map((t) => (
                    <div
                      key={t.table}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {t.table}
                      </span>
                      <span
                        className={`font-semibold ${
                          t.exists
                            ? 'text-[#16C45D] dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {t.exists ? 'Siap' : 'Belum Ada'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Right: Step-by-Step Setup & Copyable SQL Schema */}
        <div className="lg:col-span-5 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
          <h3 className="text-base font-bold text-[#0F2447] dark:text-white">
            Panduan Cepat Koneksi Supabase
          </h3>
          <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 list-decimal pl-4 leading-relaxed">
            <li>
              Buat proyek baru di <strong>supabase.com</strong> (pilih region{' '}
              <span className="font-mono">Singapore / ap-southeast-1</span> agar latensi
              rendah).
            </li>
            <li>
              Buka menu <strong>SQL Editor &rarr; New Query</strong> di Supabase, salin skema
              SQL di bawah ini lalu klik <strong>Run</strong> untuk membuat 5 tabel CBT &amp;
              bucket media.
            </li>
            <li>
              Buka menu <strong>Project Settings &rarr; API</strong>, salin{' '}
              <strong>Project URL</strong>, <strong>anon key</strong>, dan{' '}
              <strong>service_role key</strong> ke formulir di samping.
            </li>
            <li>
              Klik <strong>Simpan Pengaturan</strong>, lalu tekan{' '}
              <strong>Uji Koneksi API</strong> dan <strong>Sinkronkan Data</strong>.
            </li>
          </ol>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F2447] dark:text-white">
                Skema SQL Tabel Supabase (Opsi A–D)
              </span>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="px-3 py-1.5 rounded-lg bg-[#0F2447] hover:bg-[#194E94] text-[11px] font-semibold text-white flex items-center gap-1.5"
              >
                {copiedSql ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16C45D]" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin SQL</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-[#0B1B36] text-sky-100 text-[11px] font-mono overflow-x-auto max-h-72 leading-relaxed">
              {SUPABASE_SCHEMA_SQL}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
