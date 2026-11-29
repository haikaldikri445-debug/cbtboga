import { useCallback, useEffect, useRef, useState } from 'react';

interface UseAntiCheatOptions {
  enabled: boolean;
  isLocked: boolean;
  initialViolations: number;
  maxViolations: number;
  onViolationRecorded: (awaySeconds: number, reason: string) => Promise<void> | void;
}

const TAB_HIDDEN_THRESHOLD_SEC = 0.35;
const BLUR_THRESHOLD_SEC = 0.5;
const MOUSE_LEAVE_THRESHOLD_SEC = 1.5;
const ACCUMULATED_AWAY_THRESHOLD_SEC = 1.2;
const SPLIT_SCREEN_THRESHOLD_SEC = 1.5;
const VIOLATION_COOLDOWN_MS = 1800;

function applyDomPrivacyBlur(active: boolean) {
  if (typeof document === 'undefined') return;
  if (active) {
    document.documentElement.classList.add('exam-privacy-blur');
  } else {
    document.documentElement.classList.remove('exam-privacy-blur');
  }
}

export function useAntiCheat({
  enabled,
  isLocked,
  initialViolations,
  maxViolations,
  onViolationRecorded,
}: UseAntiCheatOptions) {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [wasFullscreenEntered, setWasFullscreenEntered] = useState(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [fullscreenBlockedByBrowser, setFullscreenBlockedByBrowser] = useState(false);
  const [isSplitScreen, setIsSplitScreen] = useState(false);
  const [isPrivacyShieldActive, setIsPrivacyShieldActive] = useState(false);
  const [warningModal, setWarningModal] = useState<{
    open: boolean;
    awaySeconds: number;
    violationNumber: number;
    reason: string;
  }>({
    open: false,
    awaySeconds: 0,
    violationNumber: initialViolations,
    reason: '',
  });
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);

  const awayStartRef = useRef<number | null>(null);
  const awayKindRef = useRef<'hidden' | 'blur' | 'mouseleave'>('blur');
  const currentReasonRef = useRef<string>('Meninggalkan jendela ujian');
  const violationTriggeredForCurrentAwayRef = useRef(false);
  const accumulatedAwayMsRef = useRef(0);
  const violationCountRef = useRef(initialViolations);
  const lastViolationAtRef = useRef(0);
  const ignoringFullscreenExitRef = useRef(false);
  const isLockedRef = useRef(isLocked);
  const prevLockedRef = useRef(isLocked);
  const maxViolationsRef = useRef(maxViolations);
  const wasFullscreenRef = useRef(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const initialWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );
  const splitScreenStartRef = useRef<number | null>(null);
  const splitViolationTriggeredRef = useRef(false);
  const lastScreenshotComboAtRef = useRef(0);
  const shieldFlashTimeoutRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    violationCountRef.current = initialViolations;
  }, [initialViolations]);

  useEffect(() => {
    maxViolationsRef.current = maxViolations;
  }, [maxViolations]);

  useEffect(() => {
    isLockedRef.current = isLocked;
    if (prevLockedRef.current && !isLocked) {
      // Proctor unlocked this session — clear warning modal & reset local away state with a brief grace cooldown
      violationCountRef.current = initialViolations;
      awayStartRef.current = null;
      violationTriggeredForCurrentAwayRef.current = false;
      accumulatedAwayMsRef.current = 0;
      lastViolationAtRef.current = Date.now();
      splitScreenStartRef.current = null;
      splitViolationTriggeredRef.current = false;
      setWarningModal({
        open: false,
        awaySeconds: 0,
        violationNumber: initialViolations,
        reason: '',
      });
    }
    prevLockedRef.current = isLocked;
  }, [isLocked, initialViolations]);

  const triggerViolation = useCallback(
    async (elapsedSeconds: number, reason: string) => {
      if (isLockedRef.current) return;
      const now = Date.now();
      if (now - lastViolationAtRef.current < VIOLATION_COOLDOWN_MS) {
        return;
      }
      lastViolationAtRef.current = now;

      const nextNum = violationCountRef.current + 1;
      violationCountRef.current = nextNum;
      accumulatedAwayMsRef.current = 0;

      const cleanSeconds = Math.max(1, Math.round(elapsedSeconds));
      setWarningModal({
        open: nextNum < maxViolationsRef.current,
        awaySeconds: cleanSeconds,
        violationNumber: nextNum,
        reason,
      });

      await onViolationRecorded(cleanSeconds, reason);
    },
    [onViolationRecorded]
  );

  const enterFullscreen = useCallback(async (): Promise<boolean> => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        setIsFullscreen(true);
        setWasFullscreenEntered(true);
        wasFullscreenRef.current = true;
        setFullscreenBlockedByBrowser(false);
        return true;
      }
      setFullscreenBlockedByBrowser(true);
      return false;
    } catch {
      setFullscreenBlockedByBrowser(true);
      return false;
    }
  }, []);

  const exitFullscreenSafe = useCallback(async () => {
    ignoringFullscreenExitRef.current = true;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  // Fullscreen listener — exiting fullscreen after entering is treated as a strict violation
  useEffect(() => {
    if (!enabled) return;
    const handleFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        setWasFullscreenEntered(true);
        wasFullscreenRef.current = true;
        ignoringFullscreenExitRef.current = false;
      } else if (wasFullscreenRef.current && !ignoringFullscreenExitRef.current) {
        void triggerViolation(1, 'Keluar dari mode Layar Penuh (Fullscreen)');
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, [enabled, triggerViolation]);

  // Strict Tab Switch (>= 1s), Window Blur (>= 1.5s), Mouseleave (>= 2s),
  // plus Cumulative Short-Peek detection (>= 2.5s total)
  useEffect(() => {
    if (!enabled) return;

    const getThresholdForKind = (kind: 'hidden' | 'blur' | 'mouseleave') => {
      if (kind === 'hidden') return TAB_HIDDEN_THRESHOLD_SEC;
      if (kind === 'blur') return BLUR_THRESHOLD_SEC;
      return MOUSE_LEAVE_THRESHOLD_SEC;
    };

    const markAway = (kind: 'hidden' | 'blur' | 'mouseleave', reason: string) => {
      if (awayStartRef.current === null) {
        awayStartRef.current = Date.now();
        awayKindRef.current = kind;
        currentReasonRef.current = reason;
        violationTriggeredForCurrentAwayRef.current = false;
      } else if (kind === 'hidden' && awayKindRef.current !== 'hidden') {
        awayKindRef.current = 'hidden';
        currentReasonRef.current = reason;
      }
    };

    const markReturned = () => {
      if (awayStartRef.current !== null) {
        const elapsedMs = Date.now() - awayStartRef.current;
        const elapsedSec = elapsedMs / 1000;
        const threshold = getThresholdForKind(awayKindRef.current);

        if (elapsedSec >= threshold && !violationTriggeredForCurrentAwayRef.current) {
          violationTriggeredForCurrentAwayRef.current = true;
          void triggerViolation(elapsedSec, currentReasonRef.current);
        } else if (!violationTriggeredForCurrentAwayRef.current && elapsedMs >= 250) {
          // Accumulate brief tab/app peeks so repeated short switching cannot bypass detection
          accumulatedAwayMsRef.current += elapsedMs;
          if (accumulatedAwayMsRef.current >= ACCUMULATED_AWAY_THRESHOLD_SEC * 1000) {
            const totalSec = accumulatedAwayMsRef.current / 1000;
            accumulatedAwayMsRef.current = 0;
            violationTriggeredForCurrentAwayRef.current = true;
            void triggerViolation(
              totalSec,
              'Berulang kali meninggalkan layar ujian secara singkat'
            );
          }
        }
        awayStartRef.current = null;
        violationTriggeredForCurrentAwayRef.current = false;
      }
    };

    const setPrivacyShield = (active: boolean) => {
      applyDomPrivacyBlur(active);
      setIsPrivacyShieldActive(active);
    };

    const isAllowedNativeControlFocus = () => {
      const activeTag = document.activeElement?.tagName;
      return activeTag === 'IFRAME' || activeTag === 'SELECT';
    };

    const handleVisibility = () => {
      if (document.hidden) {
        setPrivacyShield(true);
        markAway('hidden', 'Berpindah tab, membuka aplikasi lain, atau meminimalkan browser');
      } else {
        if (document.hasFocus()) {
          setPrivacyShield(false);
        }
        markReturned();
      }
    };

    let blurTimeout: number | undefined;

    const handleBlur = () => {
      if (!isAllowedNativeControlFocus()) {
        setPrivacyShield(true);
      }
      if (blurTimeout) window.clearTimeout(blurTimeout);
      blurTimeout = window.setTimeout(() => {
        if (
          !document.hidden &&
          (document.hasFocus() || isAllowedNativeControlFocus())
        ) {
          setPrivacyShield(false);
          return;
        }
        if (Date.now() - lastScreenshotComboAtRef.current < 2500) {
          lastScreenshotComboAtRef.current = 0;
          violationTriggeredForCurrentAwayRef.current = true;
          void triggerViolation(1, 'Percobaan tangkapan layar (Screenshot / Snipping Tool)');
          return;
        }
        markAway('blur', 'Jendela ujian kehilangan fokus (Alt+Tab / Split App)');
      }, 40);
    };

    const handleFocus = () => {
      if (blurTimeout) {
        window.clearTimeout(blurTimeout);
        blurTimeout = undefined;
      }
      if (!document.hidden) {
        setPrivacyShield(false);
        markReturned();
      }
    };

    const isFinePointer =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(pointer: fine)').matches;

    const handleMouseLeave = (e: MouseEvent) => {
      if (!isFinePointer) return;
      if (
        e.clientY <= 0 ||
        e.clientX <= 0 ||
        e.clientX >= window.innerWidth ||
        e.clientY >= window.innerHeight
      ) {
        markAway('mouseleave', 'Kursor keluar dari area layar ujian');
      }
    };

    const handleMouseEnter = () => {
      if (!document.hidden && document.hasFocus()) {
        markReturned();
      }
    };

    const interval = window.setInterval(() => {
      // Detect true focus/tab loss even when active element was inside Google Form iframe
      if (document.hidden || !document.hasFocus()) {
        if (!isAllowedNativeControlFocus()) {
          setPrivacyShield(true);
        }
        if (awayStartRef.current === null) {
          markAway(
            document.hidden ? 'hidden' : 'blur',
            document.hidden
              ? 'Berpindah tab, membuka aplikasi lain, atau meminimalkan browser'
              : 'Jendela ujian kehilangan fokus (Alt+Tab / Split App)'
          );
        }
      } else if (
        awayStartRef.current !== null &&
        awayKindRef.current !== 'mouseleave'
      ) {
        setPrivacyShield(false);
        markReturned();
      }

      if (awayStartRef.current !== null && !violationTriggeredForCurrentAwayRef.current) {
        const elapsedSec = (Date.now() - awayStartRef.current) / 1000;
        const threshold = getThresholdForKind(awayKindRef.current);
        if (elapsedSec >= threshold) {
          violationTriggeredForCurrentAwayRef.current = true;
          void triggerViolation(elapsedSec, currentReasonRef.current);
        }
      }
    }, 200);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('mouseleave', handleMouseLeave);
    document.addEventListener('mouseenter', handleMouseEnter);

    return () => {
      if (blurTimeout) window.clearTimeout(blurTimeout);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('mouseleave', handleMouseLeave);
      document.removeEventListener('mouseenter', handleMouseEnter);
    };
  }, [enabled, triggerViolation]);

  // Split-screen / floating window width shrink detection
  useEffect(() => {
    if (!enabled) return;
    initialWidthRef.current = Math.max(window.innerWidth, initialWidthRef.current);

    const evaluateViewport = () => {
      const availW = window.screen?.availWidth || window.innerWidth;
      const isDesktopScreen = availW >= 768;
      const shrunkFromStart = window.innerWidth < initialWidthRef.current * 0.72;
      const narrowDesktopSplit = isDesktopScreen && window.innerWidth < availW * 0.65;
      const splitDetected = shrunkFromStart || narrowDesktopSplit;

      setIsSplitScreen(splitDetected);
      if (splitDetected) {
        if (splitScreenStartRef.current === null) {
          splitScreenStartRef.current = Date.now();
          splitViolationTriggeredRef.current = false;
        }
      } else {
        splitScreenStartRef.current = null;
        splitViolationTriggeredRef.current = false;
      }
    };

    const interval = window.setInterval(() => {
      if (splitScreenStartRef.current !== null && !splitViolationTriggeredRef.current) {
        const elapsed = (Date.now() - splitScreenStartRef.current) / 1000;
        if (elapsed >= SPLIT_SCREEN_THRESHOLD_SEC) {
          splitViolationTriggeredRef.current = true;
          void triggerViolation(elapsed, 'Menggunakan layar terbagi (Split-Screen) atau mengecilkan jendela');
        }
      }
    }, 500);

    window.addEventListener('resize', evaluateViewport);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('resize', evaluateViewport);
    };
  }, [enabled, triggerViolation]);

  // Strict Browser Lockout: Block right-click, selection, drag, copy/cut/paste, DevTools, PrintScreen, Refresh, Find
  useEffect(() => {
    if (!enabled) return;

    document.documentElement.classList.add('exam-no-select');

    let noticeTimeout: number | undefined;
    const showBlockedNotice = (msg: string) => {
      setShortcutNotice(msg);
      if (noticeTimeout) window.clearTimeout(noticeTimeout);
      noticeTimeout = window.setTimeout(() => setShortcutNotice(null), 2800);
    };

    const clearClipboardAndSelection = () => {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText('').catch(() => {});
      }
    };

    const blockContext = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      clearClipboardAndSelection();
      showBlockedNotice('Klik kanan dinonaktifkan selama ujian berlangsung.');
    };

    const blockClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.clipboardData?.setData('text/plain', '');
      } catch {
        // ignore
      }
      clearClipboardAndSelection();
      showBlockedNotice('Aksi salin, potong, dan tempel diblokir selama ujian.');
    };

    const blockDragOrSelect = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      e.preventDefault();
    };

    const activateTemporaryShield = () => {
      applyDomPrivacyBlur(true);
      setIsPrivacyShieldActive(true);
      if (shieldFlashTimeoutRef.current) {
        window.clearTimeout(shieldFlashTimeoutRef.current);
      }
      shieldFlashTimeoutRef.current = window.setTimeout(() => {
        if (!document.hidden && document.hasFocus()) {
          applyDomPrivacyBlur(false);
          setIsPrivacyShieldActive(false);
        }
      }, 1500);
    };

    const isPrintScreenEvent = (e: KeyboardEvent) =>
      e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44;

    const triggerScreenshotViolation = (reason: string, notice: string) => {
      clearClipboardAndSelection();
      activateTemporaryShield();
      showBlockedNotice(notice);
      void triggerViolation(1, reason);
    };

    const blockKeys = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      // Proactively blur on Win+Shift / Cmd+Shift before OS Snipping Tool captures screen
      if ((e.metaKey || e.key === 'Meta') && e.shiftKey) {
        lastScreenshotComboAtRef.current = Date.now();
        activateTemporaryShield();
      } else if (e.metaKey || e.key === 'Meta') {
        lastScreenshotComboAtRef.current = Date.now();
      }

      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        showBlockedNotice('Menu konteks dinonaktifkan selama ujian berlangsung.');
        return;
      }

      if (e.key === 'F12') {
        e.preventDefault();
        showBlockedNotice('Percobaan membuka Developer Tools (F12) dicatat sebagai pelanggaran.');
        void triggerViolation(1, 'Mencoba membuka Developer Tools (F12)');
        return;
      }

      if (e.key === 'F5' || (ctrlOrMeta && key === 'r')) {
        e.preventDefault();
        showBlockedNotice('Muat ulang halaman (Refresh) dinonaktifkan selama ujian.');
        return;
      }

      if (isPrintScreenEvent(e)) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Percobaan tangkapan layar (PrintScreen)',
          'Tangkapan layar (PrintScreen) dicatat sebagai pelanggaran.'
        );
        return;
      }

      // Windows Snipping Tool (Win+Shift+S), Browser Web Capture (Ctrl+Shift+S), or Meta+Alt+S
      if (
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (key === 's' || e.code === 'KeyS')) ||
        (e.metaKey && e.altKey && (key === 's' || e.code === 'KeyS'))
      ) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Percobaan tangkapan layar (Screenshot)',
          'Percobaan tangkapan layar dicatat sebagai pelanggaran.'
        );
        return;
      }

      // macOS Screenshot Shortcuts (Cmd+Shift+3 / 4 / 5 / 6)
      if (
        e.metaKey &&
        e.shiftKey &&
        (['3', '4', '5', '6', '#', '$', '%', '^'].includes(key) ||
          ['Digit3', 'Digit4', 'Digit5', 'Digit6'].includes(e.code))
      ) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Percobaan tangkapan layar (Shortcut Screenshot)',
          'Percobaan tangkapan layar dicatat sebagai pelanggaran.'
        );
        return;
      }

      if (ctrlOrMeta && (key === 'p' || e.code === 'KeyP')) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Percobaan mencetak / menyimpan layar (Print / PDF)',
          'Mencetak atau menyimpan halaman ujian dicatat sebagai pelanggaran.'
        );
        return;
      }

      if (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) {
        e.preventDefault();
        showBlockedNotice('Akses Developer Tools diblokir & dicatat sebagai pelanggaran.');
        void triggerViolation(1, 'Mencoba membuka Developer Tools');
        return;
      }

      if (ctrlOrMeta && key === 'u') {
        e.preventDefault();
        showBlockedNotice('Melihat kode sumber halaman dicatat sebagai pelanggaran.');
        void triggerViolation(1, 'Mencoba membuka kode sumber halaman (View Source)');
        return;
      }

      if (ctrlOrMeta && ['c', 'v', 'x', 's', 'a', 'f', 'g', 'h', 'n', 't', 'w'].includes(key)) {
        e.preventDefault();
        clearClipboardAndSelection();
        showBlockedNotice(`Pintasan Ctrl+${key.toUpperCase()} diblokir oleh sistem ujian.`);
      }
    };

    // Windows often suppresses PrintScreen keydown and only dispatches keyup
    const handleKeyUp = (e: KeyboardEvent) => {
      if (isPrintScreenEvent(e)) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Percobaan tangkapan layar (PrintScreen)',
          'Tangkapan layar (PrintScreen) dicatat sebagai pelanggaran.'
        );
      }
    };

    const handleBeforePrint = () => {
      triggerScreenshotViolation(
        'Percobaan mencetak / menyimpan layar (Print / PDF)',
        'Mencetak atau menyimpan halaman ujian dicatat sebagai pelanggaran.'
      );
    };

    // Detect 3-finger mobile screenshot gesture
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches && e.touches.length >= 3) {
        e.preventDefault();
        triggerScreenshotViolation(
          'Deteksi gestur 3 jari / percobaan tangkapan layar',
          'Gestur 3 jari tidak diizinkan dan dicatat sebagai pelanggaran.'
        );
      }
    };

    document.addEventListener('contextmenu', blockContext, true);
    document.addEventListener('copy', blockClipboard, true);
    document.addEventListener('cut', blockClipboard, true);
    document.addEventListener('paste', blockClipboard, true);
    document.addEventListener('dragstart', blockDragOrSelect, true);
    document.addEventListener('selectstart', blockDragOrSelect, true);
    window.addEventListener('keydown', blockKeys, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('beforeprint', handleBeforePrint, true);
    window.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });

    return () => {
      document.documentElement.classList.remove('exam-no-select');
      applyDomPrivacyBlur(false);
      if (noticeTimeout) window.clearTimeout(noticeTimeout);
      if (shieldFlashTimeoutRef.current) window.clearTimeout(shieldFlashTimeoutRef.current);
      document.removeEventListener('contextmenu', blockContext, true);
      document.removeEventListener('copy', blockClipboard, true);
      document.removeEventListener('cut', blockClipboard, true);
      document.removeEventListener('paste', blockClipboard, true);
      document.removeEventListener('dragstart', blockDragOrSelect, true);
      document.removeEventListener('selectstart', blockDragOrSelect, true);
      window.removeEventListener('keydown', blockKeys, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('beforeprint', handleBeforePrint, true);
      window.removeEventListener('touchstart', handleTouchStart, true);
    };
  }, [enabled, triggerViolation]);

  const dismissWarning = useCallback(() => {
    setWarningModal((prev) => ({ ...prev, open: false }));
  }, []);

  return {
    isFullscreen,
    wasFullscreenEntered,
    fullscreenBlockedByBrowser,
    isSplitScreen,
    isPrivacyShieldActive,
    enterFullscreen,
    exitFullscreenSafe,
    warningModal,
    dismissWarning,
    shortcutNotice,
  };
}
