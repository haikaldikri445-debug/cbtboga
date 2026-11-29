import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Database,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  Users,
} from 'lucide-react';
import { AdminExamsTab } from '@/src/components/admin/AdminExamsTab';
import { AdminParticipantsTab } from '@/src/components/admin/AdminParticipantsTab';
import { AdminResultsAndResetTab } from '@/src/components/admin/AdminResultsAndResetTab';
import { AdminSettingsTab } from '@/src/components/admin/AdminSettingsTab';
import { AdminSupabaseTab } from '@/src/components/admin/AdminSupabaseTab';
import { AdminOverviewData } from '@/src/types/cbt';

type AdminTab = 'dashboard' | 'peserta' | 'ujian' | 'nilai' | 'reset' | 'supabase';

interface AdminDashboardPageProps {
  adminToken: string;
  adminEmail: string;
  onLogout: () => void;
  onInstitutionUpdated: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  {
    id: 'dashboard',
    label: 'Ringkasan & Lembaga',
    icon: <LayoutDashboard className="w-4 h-4" />,
  },
  { id: 'peserta', label: 'Manajemen Peserta', icon: <Users className="w-4 h-4" /> },
  { id: 'ujian', label: 'Buat Ujian (Google Form)', icon: <Calendar className="w-4 h-4" /> },
  { id: 'nilai', label: 'Rekap Peserta Ujian', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'reset', label: 'Reset & Buka Kunci', icon: <RotateCcw className="w-4 h-4" /> },
  { id: 'supabase', label: 'Integrasi Supabase', icon: <Database className="w-4 h-4" /> },
];

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  adminToken,
  adminEmail,
  onLogout,
  onInstitutionUpdated,
  isDark,
  onToggleTheme,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const resp = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (resp.status === 401) {
        onLogout();
        return;
      }
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Gagal memuat dashboard admin.');
      } else {
        setOverview(data as AdminOverviewData);
        onInstitutionUpdated();
      }
    } catch {
      setError('Gagal terhubung ke server admin.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onLogout, onInstitutionUpdated]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const activeLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors">
      {/* Left Sidebar Navigation (Deep Navy matching reference card) */}
      <aside className="lg:w-64 bg-gradient-to-b from-[#0D2347] to-[#0B1B36] text-white border-b lg:border-b-0 lg:border-r border-[#173361] flex flex-col shrink-0">
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between">
          <span
            className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap truncate"
            title="UJIAN CBT & ANDORID BOGA"
          >
            UJIAN CBT &amp; ANDORID BOGA
          </span>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1.5 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const lockedBadge =
              item.id === 'reset' && overview && overview.metrics.flaggedCount > 0
                ? overview.metrics.flaggedCount
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-gradient-to-r from-[#2E7CF6] to-[#1D5ED6] text-white shadow-md shadow-blue-600/25'
                    : 'text-sky-100/75 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {lockedBadge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white font-mono text-[10px] leading-none">
                    {lockedBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto p-4 border-t border-white/10 hidden lg:block space-y-3">
          <div className="text-xs">
            <p className="text-sky-200/70">Masuk sebagai</p>
            <p className="font-mono text-white truncate">{adminEmail}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Panel Admin</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0B1120] flex items-center justify-between gap-4 transition-colors">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            <span className="truncate font-medium">
              {overview?.institution.schoolName || 'Panel Proktor'}
            </span>
            <span aria-hidden="true">/</span>
            <span className="text-[#0F2447] dark:text-white font-bold whitespace-nowrap">
              {activeLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
              title={isDark ? 'Mode Gelap Aktif' : 'Mode Terang Aktif'}
              className="h-8 p-1 rounded-full bg-[#E4EEFF] dark:bg-slate-800 border border-blue-200/60 dark:border-slate-700 flex items-center text-[10px] font-bold tracking-tight transition-all"
            >
              <span
                className={`px-2 py-0.5 rounded-full transition-colors ${
                  !isDark
                    ? 'bg-gradient-to-r from-[#2E7CF6] to-[#1D5ED6] text-white'
                    : 'text-slate-400'
                }`}
              >
                TERANG
              </span>
              <span
                className={`px-2 py-0.5 rounded-full transition-colors ${
                  isDark ? 'bg-[#0F2447] text-white' : 'text-slate-500'
                }`}
              >
                GELAP
              </span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 rounded-xl bg-[#0F2447] hover:bg-[#194E94] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
          {loading ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              Memuat data panel administrator...
            </div>
          ) : error || !overview ? (
            <div className="p-6 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/40 text-sm text-red-700 dark:text-red-200">
              {error || 'Data tidak tersedia.'}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <AdminSettingsTab
                  overview={overview}
                  adminToken={adminToken}
                  onRefresh={loadOverview}
                />
              )}
              {activeTab === 'peserta' && (
                <AdminParticipantsTab
                  overview={overview}
                  adminToken={adminToken}
                  onRefresh={loadOverview}
                />
              )}
              {activeTab === 'ujian' && (
                <AdminExamsTab
                  overview={overview}
                  adminToken={adminToken}
                  onRefresh={loadOverview}
                />
              )}
              {activeTab === 'nilai' && (
                <AdminResultsAndResetTab
                  mode="results"
                  overview={overview}
                  adminToken={adminToken}
                  onRefresh={loadOverview}
                />
              )}
              {activeTab === 'reset' && (
                <AdminResultsAndResetTab
                  mode="reset"
                  overview={overview}
                  adminToken={adminToken}
                  onRefresh={loadOverview}
                />
              )}
              {activeTab === 'supabase' && (
                <AdminSupabaseTab adminToken={adminToken} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
