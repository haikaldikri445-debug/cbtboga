import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Maximize2,
  RefreshCw,
  Send,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AntiCheatGuard } from '@/src/components/cbt/AntiCheatGuard';
import { CountdownTimer } from '@/src/components/cbt/CountdownTimer';
import { useAntiCheat } from '@/src/hooks/useAntiCheat';
import { useExamSession } from '@/src/hooks/useExamSession';
import {
  ActiveExamPayload,
  ExamResultSummary,
  GoogleFormItem,
  InstitutionProfile,
} from '@/src/types/cbt';

interface ExamWorkspacePageProps {
  institution: InstitutionProfile | null;
  sessionData: ActiveExamPayload;
  onFinished: (result: ExamResultSummary) => void;
}

const OPTION_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function buildSafeEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (
      parsed.hostname !== 'docs.google.com' &&
      parsed.hostname !== 'forms.gle'
    ) {
      return null;
    }
    if (parsed.hostname === 'docs.google.com') {
      if (parsed.pathname.endsWith('/edit')) {
        parsed.pathname = parsed.pathname.replace(/\/edit$/, '/viewform');
      }
      if (!parsed.searchParams.has('embedded')) {
        parsed.searchParams.set('embedded', 'true');
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractDirectFallbackUrl(src: string): string | null {
  try {
    if (!src.startsWith('/api/google-form-image?')) return null;
    const query = src.slice(src.indexOf('?'));
    const params = new URLSearchParams(query);
    const decoded = params.get('u');
    if (decoded && decoded.startsWith('https://')) {
      return decoded;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

const ExamImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className }) => {
  const [stage, setStage] = useState<'proxy' | 'direct' | 'failed'>('proxy');
  const [retrySeed, setRetrySeed] = useState(0);

  useEffect(() => {
    setStage('proxy');
    setRetrySeed(0);
  }, [src]);

  const directUrl = useMemo(() => extractDirectFallbackUrl(src), [src]);
  const activeSrc =
    stage === 'proxy'
      ? retrySeed > 0 && src.includes('?')
        ? `${src}&_r=${retrySeed}`
        : src
      : stage === 'direct' && directUrl
      ? directUrl
      : '';

  if (stage === 'failed' || !activeSrc) {
    return (
      <div className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-3">
        <span>Gambar soal tidak termuat.</span>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            setRetrySeed((n) => n + 1);
            setStage('proxy');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              setRetrySeed((n) => n + 1);
              setStage('proxy');
            }
          }}
          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[#1D5ED6] dark:text-sky-400 font-semibold cursor-pointer hover:bg-slate-50"
        >
          Muat Ulang
        </span>
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="eager"
      decoding="async"
      draggable={false}
      onError={() => {
        if (stage === 'proxy' && directUrl) {
          setStage('direct');
        } else {
          setStage('failed');
        }
      }}
      className={className}
    />
  );
};

function isItemAnswered(
  item: GoogleFormItem,
  val: string | string[] | undefined
): boolean {
  if (!item.entryId) return true;
  if (Array.isArray(val)) {
    return val.some((v) => v.length > 0);
  }
  if (typeof val !== 'string') return false;
  if (item.type === 'short_text' || item.type === 'long_text') {
    return val.trim().length > 0;
  }
  return val.length > 0;
}

export const ExamWorkspacePage: React.FC<ExamWorkspacePageProps> = ({
  institution,
  sessionData,
  onFinished,
}) => {
  const safeEmbedUrl = useMemo(
    () => buildSafeEmbedUrl(sessionData.exam.examUrl || ''),
    [sessionData.exam.examUrl]
  );

  const hasRestrictedWorkspaceImages = Boolean(
    sessionData.nativeForm?.hasUnreachableImages && safeEmbedUrl
  );
  const isNativeMode =
    sessionData.exam.displayMode === 'native' &&
    Boolean(sessionData.nativeForm) &&
    !hasRestrictedWorkspaceImages;
  const storageKey = `bogacbt_native_draft_${sessionData.sessionId}`;

  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);

  const [nativeAnswers, setNativeAnswers] = useState<
    Record<string, string | string[]>
  >(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          answers?: Record<string, string | string[]>;
        };
        if (parsed && parsed.answers && typeof parsed.answers === 'object') {
          return parsed.answers;
        }
      }
    } catch {
      // ignore corrupted draft
    }
    return {};
  });

  const [emailAddress, setEmailAddress] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { emailAddress?: string };
        if (typeof parsed?.emailAddress === 'string') {
          return parsed.emailAddress;
        }
      }
    } catch {
      // ignore
    }
    return '';
  });

  const {
    remainingSeconds,
    isOnline,
    violationsCount,
    maxViolations,
    isLocked,
    checkingUnlock,
    isSubmitting,
    setNativeDraft,
    recordViolation,
    checkLockStatus,
    submitExam,
  } = useExamSession({
    sessionData,
    onFinished: (res) => {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      void exitFullscreenSafe();
      onFinished(res);
    },
  });

  // Sync draft to localStorage & session ref
  useEffect(() => {
    if (!isNativeMode) return;
    setNativeDraft(nativeAnswers, emailAddress);
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ answers: nativeAnswers, emailAddress })
      );
    } catch {
      // ignore quota errors
    }
  }, [emailAddress, isNativeMode, nativeAnswers, setNativeDraft, storageKey]);

  const {
    isFullscreen,
    wasFullscreenEntered,
    isSplitScreen,
    isPrivacyShieldActive,
    enterFullscreen,
    exitFullscreenSafe,
    warningModal,
    dismissWarning,
    shortcutNotice,
  } = useAntiCheat({
    enabled: true,
    isLocked,
    initialViolations: violationsCount,
    maxViolations,
    onViolationRecorded: recordViolation,
  });

  // Auto-poll unlock status while screen is locked by proctor limit
  useEffect(() => {
    if (!isLocked) return;
    const poll = window.setInterval(() => {
      void checkLockStatus();
    }, 5000);
    return () => window.clearInterval(poll);
  }, [isLocked, checkLockStatus]);

  // Build interactive questions list + active section & stimulus image context for Native Mode
  const {
    interactiveItems,
    sectionForIndex,
    stimulusImagesForIndex,
    identityEntries,
    questionEntries,
  } = useMemo(() => {
    const items = sessionData.nativeForm?.items ?? [];
    const interactive: GoogleFormItem[] = [];
    const sections: Array<{
      title: string;
      description: string;
      imageUrl?: string | null;
    } | null> = [];
    const stimulusImages: Array<
      Array<{ id: number; title: string; description?: string; imageUrl: string }>
    > = [];
    const identities: Array<{ item: GoogleFormItem; index: number }> = [];
    const questions: Array<{ item: GoogleFormItem; index: number }> = [];
    let currentSection: {
      title: string;
      description: string;
      imageUrl?: string | null;
    } | null = null;
    let pendingImages: Array<{
      id: number;
      title: string;
      description?: string;
      imageUrl: string;
    }> = [];
    let fallbackQuestionNum = 0;

    for (const item of items) {
      if (item.type === 'section_header') {
        currentSection = {
          title: item.title,
          description: item.description || '',
          imageUrl: item.imageUrl || null,
        };
        continue;
      }
      if (item.type === 'title_desc') {
        currentSection = {
          title: item.title,
          description: item.description || '',
        };
        if (item.imageUrl) {
          pendingImages.push({
            id: item.id,
            title: item.title,
            description: item.description,
            imageUrl: item.imageUrl,
          });
        }
        continue;
      }
      if (item.type === 'image') {
        if (item.imageUrl) {
          pendingImages.push({
            id: item.id,
            title: item.title,
            description: item.description,
            imageUrl: item.imageUrl,
          });
        }
        continue;
      }
      if (item.entryId) {
        const isIdentity = Boolean(item.isIdentity || item.questionNumber === null);
        const normalizedItem: GoogleFormItem = isIdentity
          ? { ...item, isIdentity: true, questionNumber: null }
          : {
              ...item,
              isIdentity: false,
              questionNumber: item.questionNumber ?? ++fallbackQuestionNum,
            };
        const idx = interactive.length;
        interactive.push(normalizedItem);
        sections.push(currentSection);
        stimulusImages.push(pendingImages);
        pendingImages = [];
        if (isIdentity) {
          identities.push({ item: normalizedItem, index: idx });
        } else {
          questions.push({ item: normalizedItem, index: idx });
        }
      }
    }

    if (pendingImages.length > 0 && stimulusImages.length > 0) {
      stimulusImages[stimulusImages.length - 1] = [
        ...stimulusImages[stimulusImages.length - 1],
        ...pendingImages,
      ];
    }

    return {
      interactiveItems: interactive,
      sectionForIndex: sections,
      stimulusImagesForIndex: stimulusImages,
      identityEntries: identities,
      questionEntries: questions,
    };
  }, [sessionData.nativeForm]);

  const currentItem = interactiveItems[currentQuestionIdx] ?? null;
  const currentSection = sectionForIndex[currentQuestionIdx] ?? null;
  const currentStimulusImages = stimulusImagesForIndex[currentQuestionIdx] ?? [];
  const totalNumberedQuestions = questionEntries.length;

  const nativeStats = useMemo(() => {
    let answeredQuestions = 0;
    let answeredTotal = 0;
    const missingRequiredIndices: number[] = [];
    interactiveItems.forEach((item, idx) => {
      const ok = isItemAnswered(item, item.entryId ? nativeAnswers[item.entryId] : undefined);
      if (ok) {
        answeredTotal += 1;
        if (!item.isIdentity) {
          answeredQuestions += 1;
        }
      } else if (item.required) {
        missingRequiredIndices.push(idx);
      }
    });
    return {
      total: totalNumberedQuestions > 0 ? totalNumberedQuestions : interactiveItems.length,
      answered: totalNumberedQuestions > 0 ? answeredQuestions : answeredTotal,
      unanswered:
        (totalNumberedQuestions > 0 ? totalNumberedQuestions : interactiveItems.length) -
        (totalNumberedQuestions > 0 ? answeredQuestions : answeredTotal),
      missingRequiredIndices,
    };
  }, [interactiveItems, nativeAnswers, totalNumberedQuestions]);

  const setSingleAnswer = (entryId: string, value: string) => {
    if (isLocked) return;
    setNativeAnswers((prev) => ({ ...prev, [entryId]: value }));
  };

  const toggleCheckboxAnswer = (entryId: string, value: string) => {
    if (isLocked) return;
    setNativeAnswers((prev) => {
      const current = Array.isArray(prev[entryId]) ? (prev[entryId] as string[]) : [];
      const exists = current.includes(value);
      const next = exists
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [entryId]: next };
    });
  };

  const handleConfirmSubmit = async () => {
    setSubmitError(null);
    if (isNativeMode) {
      if (
        sessionData.nativeForm?.hasEmailField &&
        !emailAddress.trim()
      ) {
        setSubmitError('Alamat email peserta wajib diisi terlebih dahulu.');
        return;
      }
      if (nativeStats.missingRequiredIndices.length > 0) {
        const firstMissingIdx = nativeStats.missingRequiredIndices[0];
        const firstItem = interactiveItems[firstMissingIdx];
        const locationLabel = firstItem?.isIdentity
          ? `Data Peserta (${firstItem.title})`
          : `Soal No. ${firstItem?.questionNumber ?? firstMissingIdx + 1}`;
        setSubmitError(
          `Masih ada ${nativeStats.missingRequiredIndices.length} isian wajib (*) yang belum diisi (pertama di ${locationLabel}).`
        );
        return;
      }
    }

    try {
      await submitExam(
        false,
        isNativeMode
          ? {
              nativeAnswers,
              emailAddress: emailAddress.trim() || undefined,
            }
          : undefined
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Gagal mengakhiri sesi ujian. Silakan coba lagi.'
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8FE] dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col select-none [-webkit-touch-callout:none] transition-colors relative">
      {/* Subtle Non-Intrusive Traceability Watermark */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-40 pointer-events-none select-none overflow-hidden opacity-[0.045] dark:opacity-[0.06] flex flex-wrap items-center justify-around gap-12 p-8 -rotate-12"
      >
        {Array.from({ length: 12 }).map((_, i) => (
          <span
            key={i}
            className="font-mono text-xs font-bold tracking-wider text-slate-900 dark:text-sky-200 whitespace-nowrap"
          >
            {sessionData.participant.fullName} · {sessionData.participant.examNumber}
          </span>
        ))}
      </div>

      {/* Anti-Cheat Overlay Guard */}
      <AntiCheatGuard
        isLocked={isLocked}
        violationsCount={violationsCount}
        maxViolations={maxViolations}
        participantName={sessionData.participant.fullName}
        examNumber={sessionData.participant.examNumber}
        checkingUnlock={checkingUnlock}
        onCheckUnlock={() => {
          void checkLockStatus().then(() => {
            void enterFullscreen();
          });
        }}
        wasFullscreenEntered={wasFullscreenEntered}
        isFullscreen={isFullscreen}
        isSplitScreen={isSplitScreen}
        isPrivacyShieldActive={isPrivacyShieldActive}
        onReenterFullscreen={() => void enterFullscreen()}
        warningModal={warningModal}
        onDismissWarning={dismissWarning}
        shortcutNotice={shortcutNotice}
      />

      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-[#0D2347] via-[#194E94] to-[#2C72D8] text-white shadow-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {institution?.logoUrl && (
              <div className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-white/25 bg-white p-0.5 shrink-0 flex items-center justify-center shadow-md">
                <img
                  src={institution.logoUrl}
                  alt={institution.schoolName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold text-white truncate">
                {sessionData.exam.subjectName || sessionData.exam.title}
              </h1>
              <div className="flex items-center gap-2 text-xs text-sky-100/85 truncate">
                <span>{sessionData.participant.fullName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {sessionData.participant.examNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {isNativeMode
                    ? `${totalNumberedQuestions > 0 ? `${totalNumberedQuestions} Soal` : `${interactiveItems.length} Isian`} (${sessionData.exam.durationMinutes} Menit)`
                    : `Google Form (${sessionData.exam.durationMinutes} Menit)`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <CountdownTimer remainingSeconds={remainingSeconds} />

            {!isOnline ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-950/70 border border-amber-400/60 text-amber-200 text-xs font-medium">
                <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
                <span>Koneksi Terputus</span>
              </div>
            ) : (
              <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-xl bg-[#0B1B36]/80 border border-white/15 text-xs text-sky-100">
                <Wifi className="w-3.5 h-3.5 text-[#16C45D] shrink-0" />
                <span>Terhubung ke Server</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-mono tabular-nums font-medium ${
                violationsCount > 0
                  ? 'bg-red-950/80 border-red-400/60 text-red-200'
                  : 'bg-[#0B1B36]/80 border-white/15 text-sky-100'
              }`}
              title="Batas toleransi pelanggaran anti-curang"
            >
              <ShieldAlert
                className={`w-3.5 h-3.5 ${
                  violationsCount > 0 ? 'text-red-300' : 'text-sky-200'
                }`}
              />
              <span>
                Pelanggaran: {violationsCount}/{maxViolations}
              </span>
            </div>

            {!isFullscreen && (
              <button
                type="button"
                onClick={() => void enterFullscreen()}
                className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-medium text-white transition-colors whitespace-nowrap"
                title="Masuk Mode Layar Penuh"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Layar Penuh</span>
              </button>
            )}

            <button
              type="button"
              disabled={isLocked}
              onClick={() => {
                setSubmitError(null);
                setConfirmSubmitOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-[#16C45D] hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shadow-md"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isNativeMode ? 'Kirim & Selesai' : 'Selesai Ujian'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      {isNativeMode && sessionData.nativeForm ? (
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Navigator Sidebar */}
          <aside className="lg:col-span-3 lg:sticky lg:top-24 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2447] dark:text-white">
                Navigasi Pertanyaan
              </h2>
              <span className="text-xs font-mono tabular-nums font-bold text-[#1D5ED6] dark:text-sky-400">
                {nativeStats.answered}/{nativeStats.total}
              </span>
            </div>

            {sessionData.nativeForm.hasEmailField && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label
                  htmlFor="nativeEmailInput"
                  className="block text-[11px] font-bold text-slate-700 dark:text-slate-300"
                >
                  Email Peserta (Wajib Form)
                </label>
                <input
                  id="nativeEmailInput"
                  type="email"
                  value={emailAddress}
                  onChange={(e) => setEmailAddress(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full h-9 px-3 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
                />
              </div>
            )}

            {identityEntries.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Data Peserta
                </p>
                <div className="space-y-1.5">
                  {identityEntries.map(({ item, index }) => {
                    const isCurrent = index === currentQuestionIdx;
                    const answered = isItemAnswered(
                      item,
                      item.entryId ? nativeAnswers[item.entryId] : undefined
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCurrentQuestionIdx(index)}
                        className={`w-full px-3 py-2 rounded-xl text-left text-xs font-semibold border transition-all flex items-center justify-between gap-2 ${
                          isCurrent
                            ? 'bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] border-[#2E7CF6] text-white shadow-sm'
                            : answered
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-600/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-300'
                        }`}
                      >
                        <span className="truncate">{item.title}</span>
                        <span className="shrink-0 text-[10px]">
                          {answered ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : item.required ? (
                            <span className={isCurrent ? 'text-amber-200' : 'text-red-500'}>
                              Wajib
                            </span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {questionEntries.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {identityEntries.length > 0 && (
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Nomor Soal
                  </p>
                )}
                <div className="grid grid-cols-5 gap-2">
                  {questionEntries.map(({ item, index }) => {
                    const isCurrent = index === currentQuestionIdx;
                    const answered = isItemAnswered(
                      item,
                      item.entryId ? nativeAnswers[item.entryId] : undefined
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCurrentQuestionIdx(index)}
                        className={`h-10 rounded-xl font-mono tabular-nums text-xs font-bold border transition-all relative ${
                          isCurrent
                            ? 'bg-gradient-to-br from-[#2E7CF6] to-[#1B539B] border-[#2E7CF6] text-white shadow-md shadow-blue-600/20'
                            : answered
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-600/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-300'
                        }`}
                      >
                        {item.questionNumber}
                        {item.required && !answered && (
                          <span
                            className="absolute top-1 right-1 text-[9px] text-red-500 leading-none"
                            title="Wajib diisi"
                          >
                            *
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Terjawab: {nativeStats.answered}</span>
              <span>Kosong: {nativeStats.unanswered}</span>
            </div>
          </aside>

          {/* Main Question Sheet */}
          <section className="lg:col-span-9 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl flex flex-col shadow-sm overflow-hidden">
            {currentSection && (currentSection.title || currentSection.imageUrl) && (
              <div className="px-6 py-3.5 bg-[#E4EEFF]/70 dark:bg-sky-950/30 border-b border-blue-200/60 dark:border-sky-500/20 space-y-2.5">
                {currentSection.title && (
                  <p className="text-xs font-bold text-[#0F2447] dark:text-sky-200">
                    {currentSection.title}
                  </p>
                )}
                {currentSection.description && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 whitespace-pre-line">
                    {currentSection.description}
                  </p>
                )}
                {currentSection.imageUrl && (
                  <div className="inline-block max-w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-1">
                    <ExamImage
                      src={currentSection.imageUrl}
                      alt={currentSection.title || 'Gambar bagian soal'}
                      className="max-h-72 w-auto object-contain mx-auto pointer-events-none"
                    />
                  </div>
                )}
              </div>
            )}

            {currentItem && currentItem.entryId ? (
              <>
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-sm font-bold text-[#1D5ED6] dark:text-sky-400">
                      {currentItem.isIdentity || currentItem.questionNumber === null
                        ? 'Data Peserta'
                        : `Soal No. ${currentItem.questionNumber} dari ${totalNumberedQuestions}`}
                    </span>
                    {currentItem.required && (
                      <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                        * Wajib diisi
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-6 sm:p-8 space-y-6">
                  {currentStimulusImages.length > 0 && (
                    <div className="space-y-4">
                      {currentStimulusImages.map((stim) => (
                        <div
                          key={stim.id}
                          className="p-4 rounded-2xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 space-y-2.5"
                        >
                          {stim.title && (
                            <p className="text-sm font-semibold text-[#0F2447] dark:text-slate-100 whitespace-pre-line">
                              {stim.title}
                            </p>
                          )}
                          <div className="inline-block max-w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-1">
                            <ExamImage
                              src={stim.imageUrl}
                              alt={stim.title || 'Gambar stimulus soal'}
                              className="max-w-full h-auto max-h-[480px] object-contain mx-auto pointer-events-none"
                            />
                          </div>
                          {stim.description && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-pre-line">
                              {stim.description}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {currentItem.imageUrl && (
                    <div className="inline-block max-w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-1">
                      <ExamImage
                        src={currentItem.imageUrl}
                        alt={
                          currentItem.questionNumber
                            ? `Gambar soal ${currentItem.questionNumber}`
                            : 'Gambar formulir'
                        }
                        className="max-w-full h-auto max-h-[480px] object-contain mx-auto pointer-events-none"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <p className="text-base sm:text-[17px] text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-line font-medium">
                      {currentItem.title}
                    </p>
                    {currentItem.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-pre-line">
                        {currentItem.description}
                      </p>
                    )}
                  </div>

                  {/* Field Type Rendering */}
                  {currentItem.type === 'short_text' && (
                    <input
                      type="text"
                      value={
                        typeof nativeAnswers[currentItem.entryId] === 'string'
                          ? (nativeAnswers[currentItem.entryId] as string)
                          : ''
                      }
                      onChange={(e) =>
                        setSingleAnswer(currentItem.entryId!, e.target.value)
                      }
                      placeholder="Ketik jawaban singkat Anda..."
                      className="w-full h-12 px-4 rounded-2xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                    />
                  )}

                  {currentItem.type === 'long_text' && (
                    <textarea
                      rows={5}
                      value={
                        typeof nativeAnswers[currentItem.entryId] === 'string'
                          ? (nativeAnswers[currentItem.entryId] as string)
                          : ''
                      }
                      onChange={(e) =>
                        setSingleAnswer(currentItem.entryId!, e.target.value)
                      }
                      placeholder="Ketik jawaban uraian Anda..."
                      className="w-full p-4 rounded-2xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                    />
                  )}

                  {currentItem.type === 'dropdown' && (
                    <select
                      value={
                        typeof nativeAnswers[currentItem.entryId] === 'string'
                          ? (nativeAnswers[currentItem.entryId] as string)
                          : ''
                      }
                      onChange={(e) =>
                        setSingleAnswer(currentItem.entryId!, e.target.value)
                      }
                      className="w-full h-12 px-4 rounded-2xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6] focus:ring-2 focus:ring-blue-500/20"
                    >
                      <option value="">-- Pilih Jawaban --</option>
                      {(currentItem.options || []).map((opt, oIdx) => {
                        const optVal = opt.value ?? opt.label;
                        return (
                          <option key={oIdx} value={optVal}>
                            {opt.label || optVal}
                          </option>
                        );
                      })}
                    </select>
                  )}

                  {currentItem.type === 'single_choice' && (
                    <div className="space-y-3">
                      {(currentItem.options || []).map((opt, oIdx) => {
                        const letter = OPTION_LETTERS[oIdx] || String(oIdx + 1);
                        const optVal = opt.value ?? opt.label;
                        const selected =
                          nativeAnswers[currentItem.entryId!] === optVal;
                        return (
                          <button
                            key={`${oIdx}-${optVal}`}
                            type="button"
                            onClick={() =>
                              setSingleAnswer(currentItem.entryId!, optVal)
                            }
                            className={`w-full text-left p-4 rounded-2xl border transition-all flex items-start gap-4 ${
                              selected
                                ? 'bg-[#E4EEFF] dark:bg-sky-600/15 border-[#2E7CF6] text-[#0F2447] dark:text-white shadow-sm'
                                : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-blue-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <span
                              className={`w-8 h-8 rounded-xl border font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                selected
                                  ? 'bg-gradient-to-br from-[#2E7CF6] to-[#1B539B] border-[#2E7CF6] text-white'
                                  : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {letter}
                            </span>
                            <div className="flex-1 space-y-2.5 pt-1">
                              {opt.label ? (
                                <span className="block text-sm sm:text-base leading-relaxed whitespace-pre-line">
                                  {opt.label}
                                </span>
                              ) : opt.imageUrl ? (
                                <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                                  Pilihan {letter}
                                </span>
                              ) : null}
                              {opt.imageUrl && (
                                <div className="inline-block max-w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-1">
                                  <ExamImage
                                    src={opt.imageUrl}
                                    alt={`Gambar pilihan ${letter}`}
                                    className="max-h-52 w-auto object-contain pointer-events-none"
                                  />
                                </div>
                              )}
                            </div>
                            {selected && (
                              <CheckCircle2 className="w-5 h-5 text-[#1D5ED6] dark:text-sky-400 shrink-0 mt-1" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentItem.type === 'multiple_choice' && (
                    <div className="space-y-3">
                      <p className="text-xs text-[#1D5ED6] dark:text-sky-400 font-semibold">
                        Anda dapat memilih lebih dari satu jawaban.
                      </p>
                      {(currentItem.options || []).map((opt, oIdx) => {
                        const letter = OPTION_LETTERS[oIdx] || String(oIdx + 1);
                        const optVal = opt.value ?? opt.label;
                        const list = Array.isArray(nativeAnswers[currentItem.entryId!])
                          ? (nativeAnswers[currentItem.entryId!] as string[])
                          : [];
                        const selected = list.includes(optVal);
                        return (
                          <button
                            key={`${oIdx}-${optVal}`}
                            type="button"
                            onClick={() =>
                              toggleCheckboxAnswer(currentItem.entryId!, optVal)
                            }
                            className={`w-full text-left p-4 rounded-2xl border transition-all flex items-start gap-4 ${
                              selected
                                ? 'bg-[#E4EEFF] dark:bg-sky-600/15 border-[#2E7CF6] text-[#0F2447] dark:text-white shadow-sm'
                                : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-blue-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <span
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                selected
                                  ? 'bg-[#2E7CF6] border-[#2E7CF6] text-white'
                                  : 'bg-white dark:bg-[#0F172A] border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {selected && <Check className="w-4 h-4" />}
                            </span>
                            <div className="flex-1 space-y-2.5 pt-0.5">
                              {opt.label ? (
                                <span className="block text-sm sm:text-base leading-relaxed whitespace-pre-line">
                                  {opt.label}
                                </span>
                              ) : opt.imageUrl ? (
                                <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                                  Pilihan {letter}
                                </span>
                              ) : null}
                              {opt.imageUrl && (
                                <div className="inline-block max-w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white p-1">
                                  <ExamImage
                                    src={opt.imageUrl}
                                    alt={`Gambar pilihan ${letter}`}
                                    className="max-h-52 w-auto object-contain pointer-events-none"
                                  />
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentItem.type === 'linear_scale' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {(currentItem.options || []).map((opt) => {
                          const selected =
                            nativeAnswers[currentItem.entryId!] === opt.label;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setSingleAnswer(currentItem.entryId!, opt.label)
                              }
                              className={`min-w-[48px] h-12 px-4 rounded-xl border font-mono text-sm font-bold transition-all ${
                                selected
                                  ? 'bg-gradient-to-br from-[#2E7CF6] to-[#1B539B] border-[#2E7CF6] text-white shadow-md'
                                  : 'bg-[#F4F8FE] dark:bg-[#090D16] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-blue-400'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                      {(currentItem.scaleMinLabel || currentItem.scaleMaxLabel) && (
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span>{currentItem.scaleMinLabel}</span>
                          <span>{currentItem.scaleMaxLabel}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {currentItem.type === 'date' && (
                    <input
                      type="date"
                      value={
                        typeof nativeAnswers[currentItem.entryId] === 'string'
                          ? (nativeAnswers[currentItem.entryId] as string)
                          : ''
                      }
                      onChange={(e) =>
                        setSingleAnswer(currentItem.entryId!, e.target.value)
                      }
                      className="h-11 px-4 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
                    />
                  )}

                  {currentItem.type === 'time' && (
                    <input
                      type="time"
                      value={
                        typeof nativeAnswers[currentItem.entryId] === 'string'
                          ? (nativeAnswers[currentItem.entryId] as string)
                          : ''
                      }
                      onChange={(e) =>
                        setSingleAnswer(currentItem.entryId!, e.target.value)
                      }
                      className="h-11 px-4 rounded-xl bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2E7CF6]"
                    />
                  )}
                </div>

                {/* Bottom Action Bar */}
                <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 bg-[#F4F8FE]/80 dark:bg-[#0B1120]">
                  <button
                    type="button"
                    disabled={currentQuestionIdx === 0}
                    onClick={() =>
                      setCurrentQuestionIdx((i) => Math.max(0, i - 1))
                    }
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold text-[#0F2447] dark:text-white transition-colors flex items-center gap-2 whitespace-nowrap"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Sebelumnya</span>
                  </button>

                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {currentItem.isIdentity || currentItem.questionNumber === null
                      ? 'Data Peserta'
                      : `Soal ${currentItem.questionNumber} / ${totalNumberedQuestions}`}
                  </span>

                  <button
                    type="button"
                    disabled={currentQuestionIdx >= interactiveItems.length - 1}
                    onClick={() =>
                      setCurrentQuestionIdx((i) =>
                        Math.min(interactiveItems.length - 1, i + 1)
                      )
                    }
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2E7CF6] to-[#1B539B] hover:from-[#3B82F6] hover:to-[#2563EB] disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold text-white transition-all flex items-center gap-2 whitespace-nowrap shadow-md shadow-blue-600/20"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="p-8 text-center text-sm text-slate-500">
                Tidak ada pertanyaan yang tersedia pada formulir ini.
              </div>
            )}
          </section>
        </main>
      ) : (
        /* Mode Iframe Google Form Fallback */
        <main className="flex-1 max-w-[1200px] w-full mx-auto px-3 sm:px-6 py-4 flex flex-col gap-3">
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E4EEFF] dark:bg-sky-950/60 text-[#1D5ED6] dark:text-sky-400 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0F2447] dark:text-white truncate">
                  Lembar Soal Google Form
                </p>
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
                  Pastikan klik tombol <strong className="text-[#0F2447] dark:text-white">Kirim / Submit</strong> di dalam formulir Google Form terlebih dahulu sebelum menekan <strong className="text-[#16C45D] dark:text-emerald-400">Selesai Ujian</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => setIframeKey((k) => k + 1)}
                className="px-3 py-1.5 rounded-xl bg-[#F4F8FE] hover:bg-[#E4EEFF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#0F2447] dark:text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#1D5ED6] dark:text-sky-400" />
                <span>Muat Ulang Form</span>
              </button>
            </div>
          </div>

          <section className="flex-1 min-h-[72vh] bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm flex flex-col">
            {isLocked ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 bg-slate-50 dark:bg-[#090D16]">
                <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-500/40 flex items-center justify-center text-red-600 dark:text-red-400">
                  <Lock className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Formulir Ujian Dinonaktifkan Sementara
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  Layar terkunci karena batas pelanggaran tercapai. Hubungi admin/proktor
                  untuk membuka kunci layar Anda.
                </p>
              </div>
            ) : safeEmbedUrl ? (
              <iframe
                key={iframeKey}
                src={safeEmbedUrl}
                title={`Formulir Ujian ${sessionData.exam.subjectName}`}
                className="w-full flex-1 min-h-[74vh] bg-white border-0"
                allow="fullscreen"
                referrerPolicy="no-referrer-when-downgrade"
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-red-500" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Tautan Google Form Tidak Valid
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  URL Google Form pada jadwal ujian ini belum dikonfigurasi dengan benar.
                  Silakan laporkan ke admin/proktor ruang ujian.
                </p>
              </div>
            )}
          </section>
        </main>
      )}

      {/* Confirm Submit Dialog Modal */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center shrink-0">
                <ExternalLink className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0F2447] dark:text-white">
                  {isNativeMode ? 'Kirim Jawaban ke Google Form?' : 'Akhiri Sesi Ujian?'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isNativeMode
                    ? 'Jawaban akan dikirim otomatis ke Google Form ujian.'
                    : 'Konfirmasi penyelesaian pengerjaan Google Form'}
                </p>
              </div>
            </div>

            {isNativeMode ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 text-center bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl p-3">
                  <div>
                    <p className="font-mono tabular-nums text-lg font-bold text-[#16C45D] dark:text-emerald-400">
                      {nativeStats.answered}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Dijawab</p>
                  </div>
                  <div>
                    <p className="font-mono tabular-nums text-lg font-bold text-slate-700 dark:text-slate-300">
                      {nativeStats.unanswered}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Kosong</p>
                  </div>
                </div>
                {nativeStats.missingRequiredIndices.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/40 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                    <span>
                      {nativeStats.missingRequiredIndices.length} isian wajib (*) belum diisi.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentQuestionIdx(nativeStats.missingRequiredIndices[0]);
                        setConfirmSubmitOpen(false);
                      }}
                      className="font-bold underline underline-offset-2 shrink-0"
                    >
                      Lengkapi Sekarang
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-[#F4F8FE] dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed space-y-2">
                <p>
                  Pastikan Anda <strong className="text-[#0F2447] dark:text-white">sudah menekan tombol Kirim (Submit)</strong> di dalam formulir Google Form sebelum mengakhiri ujian.
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Setelah diakhiri, sesi Anda akan ditandai selesai dan tidak dapat dibuka ulang kecuali direset oleh admin.
                </p>
              </div>
            )}

            {submitError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">
                {submitError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Kembali ke Soal
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmSubmit()}
                className="px-5 py-2.5 rounded-xl bg-[#16C45D] hover:bg-emerald-600 disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                {isSubmitting ? 'Mengirim...' : 'Kirim Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
