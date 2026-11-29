import { useCallback, useEffect, useRef, useState } from 'react';
import { ActiveExamPayload, ExamResultSummary } from '@/src/types/cbt';

interface SubmitExamOptions {
  nativeAnswers?: Record<string, string | string[]>;
  emailAddress?: string;
  isAutoTimeout?: boolean;
}

interface UseExamSessionOptions {
  sessionData: ActiveExamPayload;
  onFinished: (result: ExamResultSummary) => void;
}

export function useExamSession({ sessionData, onFinished }: UseExamSessionOptions) {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    sessionData.remainingSeconds
  );
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [violationsCount, setViolationsCount] = useState<number>(
    sessionData.violationsCount
  );
  const [maxViolations, setMaxViolations] = useState<number>(
    sessionData.maxViolations ?? 3
  );
  const [isLocked, setIsLocked] = useState<boolean>(Boolean(sessionData.isLocked));
  const [checkingUnlock, setCheckingUnlock] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const finishedRef = useRef(false);
  const isLockedRef = useRef(isLocked);
  const maxViolationsRef = useRef(maxViolations);
  const latestNativeDraftRef = useRef<{
    nativeAnswers?: Record<string, string | string[]>;
    emailAddress?: string;
  }>({});

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);

  useEffect(() => {
    maxViolationsRef.current = maxViolations;
  }, [maxViolations]);

  const setNativeDraft = useCallback(
    (nativeAnswers: Record<string, string | string[]>, emailAddress?: string) => {
      latestNativeDraftRef.current = { nativeAnswers, emailAddress };
    },
    []
  );

  // Network connectivity listeners
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const checkLockStatus = useCallback(async () => {
    if (finishedRef.current) return;
    setCheckingUnlock(true);
    try {
      const resp = await fetch('/api/student/session-status', {
        headers: {
          'x-exam-session-token': sessionData.sessionToken,
        },
      });
      if (resp.ok) {
        const data = await resp.json();
        if (typeof data.maxViolations === 'number') {
          setMaxViolations(data.maxViolations);
        }
        if (typeof data.violationsCount === 'number') {
          setViolationsCount(data.violationsCount);
        }
        setIsLocked(Boolean(data.isLocked));
      }
    } catch {
      // ignore temporary connection glitch while checking unlock status
    } finally {
      setCheckingUnlock(false);
    }
  }, [sessionData.sessionToken]);

  const submitExam = useCallback(
    async (forceCheat = false, options?: SubmitExamOptions) => {
      if (finishedRef.current || isSubmitting || isLockedRef.current) return;
      setIsSubmitting(true);

      try {
        const resp = await fetch('/api/student/submit', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-exam-session-token': sessionData.sessionToken,
          },
          body: JSON.stringify({
            forceCheat,
            isAutoTimeout: options?.isAutoTimeout ?? false,
            emailAddress:
              options?.emailAddress ?? latestNativeDraftRef.current.emailAddress,
            nativeAnswers:
              options?.nativeAnswers ?? latestNativeDraftRef.current.nativeAnswers,
          }),
        });

        if (resp.status === 423) {
          setIsLocked(true);
          setIsSubmitting(false);
          throw new Error(
            'Layar ujian sedang terkunci. Hubungi admin/proktor untuk membuka kunci.'
          );
        }

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data.error || 'Gagal mengakhiri sesi ujian.');
        }

        finishedRef.current = true;
        onFinished(data.result);
      } catch (err) {
        setIsSubmitting(false);
        throw err;
      }
    },
    [isSubmitting, onFinished, sessionData.sessionToken]
  );

  // Accurate 1-second countdown timer with auto-submit at 00:00 (paused while locked)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (isLockedRef.current) return;
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!finishedRef.current && !isLockedRef.current) {
            const jitterMs = Math.floor(Math.random() * 3500);
            window.setTimeout(() => {
              if (!finishedRef.current && !isLockedRef.current) {
                void submitExam(false, { isAutoTimeout: true });
              }
            }, jitterMs);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [submitExam]);

  const recordViolation = useCallback(
    async (awaySeconds: number, reason: string) => {
      if (finishedRef.current || isLockedRef.current) return;
      try {
        const resp = await fetch('/api/student/violation', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-exam-session-token': sessionData.sessionToken,
          },
          body: JSON.stringify({ awaySeconds, reason }),
        });

        if (resp.ok) {
          const data = await resp.json();
          if (typeof data.maxViolations === 'number') {
            setMaxViolations(data.maxViolations);
          }
          setViolationsCount(data.violationsCount);
          const limit =
            typeof data.maxViolations === 'number'
              ? data.maxViolations
              : maxViolationsRef.current;
          if (data.locked || data.violationsCount >= limit) {
            setIsLocked(true);
          }
        }
      } catch {
        setViolationsCount((prev) => {
          const next = prev + 1;
          if (next >= maxViolationsRef.current) {
            setIsLocked(true);
          }
          return next;
        });
      }
    },
    [sessionData.sessionToken]
  );

  return {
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
  };
}
