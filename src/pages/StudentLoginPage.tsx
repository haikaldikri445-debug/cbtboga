import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  FolderCheck,
  Home,
  LayoutGrid,
  Lock,
  Maximize2,
  Megaphone,
  Play,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ActiveExamPayload,
  ExamItem,
  InstitutionProfile,
} from '@/src/types/cbt';

interface StudentLoginPageProps {
  institution: InstitutionProfile | null;
  exams: ExamItem[];
  isDark: boolean;
  onToggleTheme: () => void;
  onLoginSuccess: (payload: ActiveExamPayload) => void;
  onNavigateAdmin: () => void;
}

function formatScheduleWindow(exam: ExamItem): string {
  if (exam.openAt && exam.closeAt) {
    const open = new Date(exam.openAt);
    const close = new Date(exam.closeAt);
    if (!Number.isNaN(open.getTime()) && !Number.isNaN(close.getTime())) {
      const dateStr = open.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
      });
      const openTime = open.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const closeTime = close.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${dateStr} · ${openTime}–${closeTime}`;
    }
  }
  if (exam.openAt) {
    const open = new Date(exam.openAt);
    if (!Number.isNaN(open.getTime())) {
      return `Buka ${open.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    }
  }
  return `${exam.examDate}${exam.examTime ? ` · ${exam.examTime}` : ''}`;
}

function getScheduleStatus(exam: ExamItem): {
  label: string;
  tone: 'open' | 'upcoming' | 'closed';
} {
  const now = Date.now();
  if (exam.openAt) {
    const openMs = new Date(exam.openAt).getTime();
    if (!Number.isNaN(openMs) && now < openMs) {
      return { label: 'Belum Dibuka', tone: 'upcoming' };
    }
  }
  if (exam.closeAt) {
    const closeMs = new Date(exam.closeAt).getTime();
    if (!Number.isNaN(closeMs) && now > closeMs) {
      return { label: 'Sudah Ditutup', tone: 'closed' };
    }
  }
  return { label: 'Siap Dikerjakan', tone: 'open' };
}

export const StudentLoginPage: React.FC<StudentLoginPageProps> = ({
  institution,
  exams,
  isDark,
  onToggleTheme,
  onLoginSuccess,
  onNavigateAdmin,
}) => {
  const [examNumber, setExamNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedExamId, setSelectedExamId] = useState<string>(
    exams.length > 0 ? String(exams[0].id) : ''
  );
  const [showAllExams, setShowAllExams] = useState(false);
  const [activeTile, setActiveTile] = useState<string>('mulai');
  const [isLoading, setIsLoading] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const [infoModal, setInfoModal] = useState<{
    open: boolean;
    title: string;
    content: string[];
  }>({ open: false, title: '', content: [] });

  const [modalError, setModalError] = useState<{
    open: boolean;
    title: string;
    message: string;
  }>({ open: false, title: '', message: '' });

  const examNumberInputRef = useRef<HTMLInputElement | null>(null);
  const loginSectionRef = useRef<HTMLElement | null>(null);
  const examsSectionRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (
      (!selectedExamId || !exams.some((e) => String(e.id) === selectedExamId)) &&
      exams.length > 0
    ) {
      setSelectedExamId(String(exams[0].id));
    }
  }, [exams, selectedExamId]);

  const focusLoginForm = () => {
    setActiveTile('mulai');
    loginSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      examNumberInputRef.current?.focus();
    }, 280);
  };

  const handleUseDemoStudent = () => {
    setActiveTile('contoh');
    setExamNumber('2026-001');
    setFullName('Ahmad Fauzan');
    focusLoginForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) {
      setModalError({
        open: true,
        title: 'Ujian Belum Dipilih',
        message: 'Silakan pilih jadwal ujian yang aktif terlebih dahulu.',
      });
      return;
    }

    setIsLoading(true);
    try {
      const resp = await fetch('/api/student/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examNumber: examNumber.trim(),
          fullName: fullName.trim(),
          examId: Number(selectedExamId),
        }),
      });

      const data = await resp.json();

      if (!resp.ok) {
        if (data.code === 'PARTICIPANT_NOT_FOUND' || data.code === 'NAME_MISMATCH') {
          setModalError({
            open: true,
            title: 'Data tidak ditemukan',
            message:
              'Data tidak ditemukan - No Peserta & Nama tidak ada di Database atau tidak cocok.',
          });
        } else if (data.code === 'ALREADY_COMPLETED') {
          setModalError({
            open: true,
            title: 'Sudah Ujian',
            message:
              'Maaf Anda sudah mengikuti ujian ini. Jika ingin mengulang, silakan hubungi admin.',
          });
        } else if (data.code === 'EXAM_NOT_OPEN') {
          setModalError({
            open: true,
            title: 'Ujian Belum Dibuka',
            message:
              data.message || 'Jadwal ujian ini belum memasuki waktu buka.',
          });
        } else if (data.code === 'EXAM_CLOSED') {
          setModalError({
            open: true,
            title: 'Ujian Sudah Ditutup',
            message:
              data.message || 'Batas waktu akses ujian ini sudah berakhir.',
          });
        } else {
          setModalError({
            open: true,
            title: 'Gagal Memulai Ujian',
            message:
              data.message || 'Terjadi kesalahan saat memverifikasi data peserta.',
          });
        }
        setIsLoading(false);
        return;
      }

      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Iframe sandbox fallback handled in ExamWorkspacePage
      }

      onLoginSuccess(data as ActiveExamPayload);
    } catch {
      setModalError({
        open: true,
        title: 'Gangguan Koneksi',
        message: 'Tidak dapat menghubungi server ujian. Periksa koneksi jaringan Anda.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const maxViolations = institution?.maxViolations ?? 3;
  const displayedExams = showAllExams ? exams : exams.slice(0, 6);

  const menuTiles = [
    {
      id: 'mulai',
      label: 'Mulai Ujian',
      icon: <BookOpen className="w-6 h-6" />,
      badge: null,
      onClick: focusLoginForm,
    },
    {
      id: 'jadwal',
      label: 'Jadwal Ujian',
      icon: <FileText className="w-6 h-6" />,
      badge: exams.length > 0 ? 'AKTIF' : null,
      badgeTone: 'emerald',
      onClick: () => {
        setActiveTile('jadwal');
        examsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    },
    {
      id: 'aturan',
      label: 'Tata Tertib',
      icon: <ShieldCheck className="w-6 h-6" />,
      badge: `${maxViolations}x`,
      badgeTone: 'red',
      onClick: () => {
        setActiveTile('aturan');
        setInfoModal({
          open: true,
          title: 'Tata Tertib & Protokol Anti-Curang Ketat',
          content: [
            '1. Ujian wajib dalam mode Layar Penuh (Fullscreen). Keluar layar penuh langsung dihitung pelanggaran.',
            '2. Berpindah tab/aplikasi >= 1 detik, split-screen, atau membuka DevTools langsung tercatat pelanggaran.',
            `3. Batas keluar/pelanggaran adalah ${maxViolations} kali. Jika mencapai batas, layar ujian terkunci dan hanya dapat dibuka oleh Admin / Proktor.`,
            '4. Klik kanan, salin-tempel, tangkapan layar, dan refresh dinonaktifkan.',
          ],
        });
      },
    },
    {
      id: 'contoh',
      label: 'Isi Contoh',
      icon: <ClipboardCheck className="w-6 h-6" />,
      badge: null,
      onClick: handleUseDemoStudent,
    },
    {
      id: 'sekolah',
      label: 'Info Sekolah',
      icon: <Megaphone className="w-6 h-6" />,
      badge: null,
      onClick: () => {
        setActiveTile('sekolah');
        setInfoModal({
          open: true,
          title: institution?.schoolName || 'Sekolah Penyelenggara Ujian',
          content: [
            `Acara Ujian: ${
              institution?.examEventName ||
              'Asesmen Sumatif Akhir Semester (ASAS 2026)'
            }`,
            `Tahun Pelajaran: ${institution?.academicYear || '2026/2027'}`,
            `Metode Soal: Google Form Terintegrasi (Batas keluar: ${maxViolations}x)`,
          ],
        });
      },
    },
    {
      id: 'tanggal',
      label: 'Kalender',
      icon: <Calendar className="w-6 h-6" />,
      badge: null,
      onClick: () => {
        setActiveTile('tanggal');
        setInfoModal({
          open: true,
          title: 'Kalender Jadwal Ujian',
          content:
            exams.length > 0
              ? exams.map(
                  (ex) =>
                    `${ex.subjectName} · ${formatScheduleWindow(ex)} (${ex.durationMinutes} menit)`
                )
              : ['Belum ada jadwal ujian aktif yang dipublikasikan.'],
        });
      },
    },
    {
      id: 'panduan',
      label: 'Panduan CBT',
      icon: <FolderCheck className="w-6 h-6" />,
      badge: null,
      onClick: () => {
        setActiveTile('panduan');
        setInfoModal({
          open: true,
          title: 'Panduan Pengerjaan Google Form',
          content: [
            '1. Masuk dengan Nomor Peserta dan Nama Lengkap lalu pilih ujian aktif.',
            '2. Kerjakan seluruh pertanyaan pada formulir Google Form yang tampil di layar penuh.',
            '3. Klik tombol Kirim (Submit) di dalam Google Form terlebih dahulu, baru kemudian klik Selesai Ujian di bar atas.',
          ],
        });
      },
    },
    {
      id: 'admin',
      label: 'Admin Boga',
      icon: <LayoutGrid className="w-6 h-6" />,
      badge: null,
      onClick: onNavigateAdmin,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-24 md:pb-12 transition-colors">
      {/* Curved Deep-Navy to Royal-Blue Top Header */}
      <div className="relative bg-gradient-to-br from-[#0D2347] via-[#194E94] to-[#2C72D8] text-white pt-5 pb-12 px-4 sm:px-6 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full bg-white/5 blur-2xl"
        />

        <div className="max-w-7xl mx-auto relative z-10">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-white/25 bg-white p-0.5 shrink-0 flex items-center justify-center shadow-md">
                {institution?.logoUrl && !logoFailed ? (
                  <img
                    src={institution.logoUrl}
                    alt={institution.schoolName}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-full h-full object-contain rounded-full"
                  />
                ) : (
                  <BookOpen className="w-5 h-5 text-[#1D5ED6]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate">
                  BOGACBT · {institution?.schoolName || 'Sekolah Penyelenggara Ujian'}
                </p>
                <p className="text-xs sm:text-sm text-sky-100/85 truncate">
                  {institution?.examEventName ||
                    'Asesmen Sumatif Akhir Semester (ASAS 2026)'}{' '}
                  · {institution?.academicYear || '2026/2027'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                title={isDark ? 'Mode Gelap Aktif' : 'Mode Terang Aktif'}
                className="h-9 p-1 rounded-full bg-white/95 shadow-sm flex items-center text-[11px] font-bold tracking-tight transition-all"
              >
                <span
                  className={`px-2.5 py-1 rounded-full transition-colors ${
                    !isDark
                      ? 'bg-gradient-to-r from-[#2E7CF6] to-[#1D5ED6] text-white'
                      : 'text-slate-500'
                  }`}
                >
                  TERANG
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full transition-colors ${
                    isDark ? 'bg-[#0F2447] text-white' : 'text-slate-500'
                  }`}
                >
                  GELAP
                </span>
              </button>

              <button
                type="button"
                onClick={onNavigateAdmin}
                className="h-10 px-3 sm:px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white flex items-center gap-2 transition-colors whitespace-nowrap"
                title="Masuk Panel Admin / Proktor"
              >
                <Lock className="w-4 h-4 text-sky-200" />
                <span className="hidden sm:inline text-xs font-semibold">
                  Admin Boga
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Curved Ice-Blue / Dark Content Surface */}
      <main className="-mt-7 relative z-20 rounded-t-[28px] bg-[#F4F8FE] dark:bg-[#090D16] pt-7 px-4 sm:px-6 transition-colors">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column */}
          <div className="lg:col-span-7 space-y-7">
            {/* Menu Utama */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0F2447] dark:text-white">
                  Menu Utama
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Akses Cepat Peserta &amp; Proktor
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
                {menuTiles.map((tile) => {
                  const isActive = activeTile === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={tile.onClick}
                      className={`relative rounded-2xl p-3 sm:p-4 flex flex-col items-center justify-center gap-2 min-h-[88px] sm:min-h-[96px] border transition-all active:scale-[0.98] ${
                        isActive
                          ? 'bg-[#0F2447] border-[#1B3A6E] text-white shadow-lg shadow-slate-900/20'
                          : 'bg-[#E4EEFF] hover:bg-[#D8E7FF] dark:bg-[#0F172A] dark:hover:bg-slate-800 border-blue-200/60 dark:border-slate-800 text-[#0F2447] dark:text-slate-100'
                      }`}
                    >
                      {tile.badge && (
                        <span
                          className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none ${
                            tile.badgeTone === 'red'
                              ? 'bg-red-500 text-white'
                              : 'bg-[#16C45D] text-white'
                          }`}
                        >
                          {tile.badge}
                        </span>
                      )}
                      <span
                        className={
                          isActive
                            ? 'text-[#4FA3FF]'
                            : 'text-[#1D5ED6] dark:text-sky-400'
                        }
                      >
                        {tile.icon}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-center leading-tight line-clamp-2">
                        {tile.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-1.5 pt-1" aria-hidden="true">
                <span className="w-6 h-1.5 rounded-full bg-[#1B539B] dark:bg-sky-500" />
                <span className="w-2 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                <span className="w-2 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>
            </section>

            {/* Daftar Ujian Google Form Aktif */}
            <section ref={examsSectionRef} className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0F2447] dark:text-white">
                  Jadwal Ujian Google Form
                </h2>
                {exams.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllExams((v) => !v)}
                    className="text-xs sm:text-sm font-semibold text-[#1D5ED6] dark:text-sky-400 hover:underline underline-offset-4"
                  >
                    {showAllExams ? 'Tampilkan Ringkas' : 'Lihat Semua'}
                  </button>
                )}
              </div>

              {exams.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-6 text-sm text-slate-500 dark:text-slate-400">
                  Belum ada jadwal ujian aktif yang dibuka oleh proktor.
                </div>
              ) : (
                <div className="flex sm:grid sm:grid-cols-2 xl:grid-cols-3 gap-3.5 overflow-x-auto pb-2 sm:overflow-visible snap-x">
                  {displayedExams.map((exam, idx) => {
                    const isSelected = String(exam.id) === selectedExamId;
                    const scheduleStatus = getScheduleStatus(exam);
                    const cardGradient =
                      idx % 3 === 1
                        ? 'from-[#18529D] to-[#2D75D3]'
                        : idx % 3 === 2
                        ? 'from-[#172030] to-[#26334A]'
                        : 'from-[#0D2140] to-[#153566]';

                    return (
                      <button
                        key={exam.id}
                        type="button"
                        onClick={() => {
                          setSelectedExamId(String(exam.id));
                          focusLoginForm();
                        }}
                        className={`snap-start min-w-[215px] sm:min-w-0 text-left rounded-2xl bg-gradient-to-br ${cardGradient} p-4 text-white flex flex-col justify-between gap-4 border transition-all active:scale-[0.98] ${
                          isSelected
                            ? 'ring-2 ring-[#2E7CF6] border-sky-300/60 shadow-lg shadow-blue-900/20'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <p className="font-display text-base font-bold text-white line-clamp-1">
                            {exam.subjectName}
                          </p>
                          <p className="text-xs text-sky-100/85 font-mono tabular-nums">
                            Google Form · {exam.durationMinutes} mnt
                          </p>
                          <p className="text-[11px] text-sky-100/75 font-mono tabular-nums flex items-center gap-1.5">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span className="truncate">{formatScheduleWindow(exam)}</span>
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/15">
                          <span
                            className={`text-[11px] font-semibold ${
                              scheduleStatus.tone === 'open'
                                ? 'text-emerald-300'
                                : scheduleStatus.tone === 'upcoming'
                                ? 'text-amber-300'
                                : 'text-red-300'
                            }`}
                          >
                            {scheduleStatus.label}
                          </span>
                          {isSelected && (
                            <span className="text-[11px] font-mono tabular-nums font-bold text-[#16C45D] flex items-center gap-1">
                              <Play className="w-3 h-3 fill-current" />
                              Dipilih
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Protokol Keamanan */}
            <section className="space-y-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0F2447] dark:text-white">
                Protokol Keamanan Ujian
              </h2>
              <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-sky-950/60 text-[#1D5ED6] dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Maximize2 className="w-4 h-4" />
                    </span>
                    <div>
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                        Mode Layar Penuh &amp; Anti-Pindah Tab Ketat
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pindah tab &ge; 1 detik, keluar fullscreen, atau split-screen dicatat (batas {maxViolations}x, buka kunci oleh Admin/Proktor)
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#16C45D] whitespace-nowrap">
                    Aktif
                  </span>
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                    <div>
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                        Pengumpulan Soal via Google Form Terintegrasi
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Kerjakan &amp; kirim jawaban langsung melalui Google Form di dalam ruang ujian aman
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#1D5ED6] dark:text-sky-400 whitespace-nowrap">
                    Siap
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Student Login Form Card */}
          <section
            ref={loginSectionRef}
            id="login-peserta"
            className="lg:col-span-5 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-sm space-y-5"
          >
            <div className="space-y-1 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-2 text-[#1D5ED6] dark:text-sky-400 text-xs font-semibold">
                <UserCheck className="w-4 h-4" />
                <span>Verifikasi Peserta Ujian</span>
              </div>
              <h2 className="font-display text-xl font-bold text-[#0F2447] dark:text-white">
                Masuk Ruang Ujian CBT
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Masukkan Nomor Peserta dan Nama Lengkap sesuai kartu ujian Anda.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="examNumber"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Masukkan Nomor Peserta
                </label>
                <input
                  ref={examNumberInputRef}
                  id="examNumber"
                  type="text"
                  required
                  value={examNumber}
                  onChange={(e) => setExamNumber(e.target.value)}
                  placeholder="Masukkan nomor peserta..."
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="fullName"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Masukkan Nama
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Masukkan nama..."
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="examSelect"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Pilih Ujian
                </label>
                <select
                  id="examSelect"
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                >
                  {exams.length === 0 ? (
                    <option value="">Tidak ada ujian aktif</option>
                  ) : (
                    exams.map((exam) => (
                      <option key={exam.id} value={exam.id}>
                        {exam.subjectName} (Google Form · {exam.durationMinutes} Menit)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <button
                type="submit"
                disabled={isLoading || exams.length === 0}
                className="w-full h-12 px-5 rounded-2xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-lg shadow-blue-600/25 transition-all flex items-center justify-center gap-2 mt-2 active:scale-[0.98]"
              >
                <Maximize2 className="w-4 h-4" />
                <span>
                  {isLoading ? 'Memverifikasi Data...' : 'Mulai Ujian Sekarang'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Uji coba simulasi ujian?
              </span>
              <button
                type="button"
                onClick={handleUseDemoStudent}
                className="text-[#1D5ED6] dark:text-sky-400 hover:underline underline-offset-4 font-semibold whitespace-nowrap"
              >
                Isi Data Contoh (2026-001)
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Mobile Docked Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Utama Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 h-16 px-4 rounded-t-3xl shadow-2xl"
      >
        <div className="max-w-md mx-auto h-full grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex flex-col items-center justify-center gap-0.5 text-[#0F2447] dark:text-sky-400 min-h-[44px]"
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Beranda</span>
          </button>

          <button
            type="button"
            onClick={() =>
              examsSectionRef.current?.scrollIntoView({ behavior: 'smooth' })
            }
            className="flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-[#1D5ED6] min-h-[44px]"
          >
            <Calendar className="w-5 h-5" />
            <span className="text-[10px] font-medium">Jadwal</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={focusLoginForm}
              aria-label="Mulai Ujian"
              className="-mt-7 w-14 h-14 rounded-full bg-gradient-to-br from-[#2E7CF6] to-[#1B539B] text-white shadow-xl shadow-blue-600/35 flex items-center justify-center ring-4 ring-[#F4F8FE] dark:ring-[#090D16] active:scale-95 transition-transform"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              setInfoModal({
                open: true,
                title: 'Tata Tertib Ujian CBT',
                content: [
                  '1. Mode layar penuh wajib aktif (keluar fullscreen langsung dihitung pelanggaran).',
                  `2. Perpindahan tab >= 1 detik, split-screen, atau DevTools dihitung pelanggaran (batas ${maxViolations}x, layar terkunci & hanya bisa dibuka Admin/Proktor).`,
                  '3. Pastikan menekan Kirim (Submit) pada Google Form sebelum mengakhiri ujian.',
                ],
              })
            }
            className="flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-[#1D5ED6] min-h-[44px]"
          >
            <Bell className="w-5 h-5" />
            <span className="text-[10px] font-medium">Aturan</span>
          </button>

          <button
            type="button"
            onClick={onNavigateAdmin}
            className="flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-[#1D5ED6] min-h-[44px]"
          >
            <Lock className="w-5 h-5" />
            <span className="text-[10px] font-medium">Admin</span>
          </button>
        </div>
      </nav>

      {/* Info Modal */}
      {infoModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-[#0F2447] dark:text-white">
                {infoModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal((p) => ({ ...p, open: false }))}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {infoModal.content.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setInfoModal((p) => ({ ...p, open: false }))}
                className="px-5 py-2.5 rounded-xl bg-[#1D5ED6] hover:bg-blue-600 text-xs font-semibold text-white"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error / Status Pop-up Modal */}
      {modalError.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-red-300 dark:border-red-500/50 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-500/20 border border-red-200 dark:border-red-500/40 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {modalError.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalError((p) => ({ ...p, open: false }))}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {modalError.message}
            </p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setModalError((p) => ({ ...p, open: false }))}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-sm font-semibold text-white transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
