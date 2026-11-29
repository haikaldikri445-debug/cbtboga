import React, { useEffect, useState } from 'react';
import { Clock, AlertTriangle, Watch } from 'lucide-react';

interface CountdownTimerProps {
  remainingSeconds: number;
}

export const CountdownTimer: React.FC<CountdownTimerProps> = ({ remainingSeconds }) => {
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const isCritical = remainingSeconds < 300; // < 5 menit

  const hours = Math.floor(remainingSeconds / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = remainingSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const formattedCountdown =
    hours > 0
      ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(minutes)}:${pad(seconds)}`;

  const formattedWallClock = currentTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="flex items-center gap-2">
      {/* Wall Clock Real-Time Widget */}
      <div
        className="hidden xl:flex items-center gap-2 px-3 py-2 rounded-xl bg-[#0B1B36]/85 border border-white/15 text-white text-xs"
        title="Waktu Real-Time Server / Lokal"
      >
        <Watch className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span className="font-mono tabular-nums font-semibold tracking-tight">
          {formattedWallClock}
        </span>
      </div>

      {/* Exam Countdown Timer */}
      <div
        className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl border transition-colors ${
          isCritical
            ? 'bg-red-950/80 border-red-400/60 text-red-100'
            : 'bg-[#0B1B36]/85 border-white/15 text-white'
        }`}
        aria-live="polite"
      >
        {isCritical ? (
          <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
        ) : (
          <Clock className="w-4 h-4 text-[#4FA3FF] shrink-0" />
        )}
        <div className="flex items-baseline gap-2">
          <span className="font-mono tabular-nums text-base font-semibold tracking-tight">
            {formattedCountdown}
          </span>
          {isCritical && (
            <span className="text-xs font-medium text-red-200 whitespace-nowrap">
              Sisa &lt; 5 Menit
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
