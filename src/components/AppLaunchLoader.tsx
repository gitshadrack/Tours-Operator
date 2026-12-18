import React, { useEffect, useState } from 'react';

interface AppLaunchLoaderProps {
  mode: 'launch' | 'login';
  brandTitle?: string;
  subtitle?: string;
  durationMs?: number;
}

export const AppLaunchLoader: React.FC<AppLaunchLoaderProps> = ({
  mode,
  brandTitle = 'Tours & Travels Agency Operations',
  subtitle,
  durationMs = 3000,
}) => {
  const [progressPct, setProgressPct] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      // Ease-out curve matching CSS progress bar
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgressPct(Math.min(100, Math.round(eased * 100)));
      if (ratio < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [durationMs]);

  const resolvedSubtitle =
    subtitle ||
    (mode === 'login'
      ? 'Signing in and preparing your live workspace'
      : 'Opening Tours & Travels Agency Operations');

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={resolvedSubtitle}
      className="min-h-screen bg-stone-50 flex flex-col items-center justify-center p-6 select-none"
    >
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-8 shadow-xs flex flex-col items-center text-center space-y-6">
        {/* Orbital Compass Emblem */}
        <div className="relative w-24 h-24 flex items-center justify-center">
          {/* Outer Rotating Arc */}
          <svg
            viewBox="0 0 100 100"
            className="w-24 h-24 absolute inset-0 loader-spin-cw"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="2"
            />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="#065f46"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="78 205"
            />
          </svg>

          {/* Inner Counter-Rotating Arc */}
          <svg
            viewBox="0 0 100 100"
            className="w-18 h-18 absolute loader-spin-ccw"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r="34"
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="1.5"
              strokeDasharray="4 6"
            />
            <circle
              cx="50"
              cy="50"
              r="34"
              fill="none"
              stroke="#047857"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="44 170"
            />
          </svg>

          {/* Center Agency Icon */}
          <div className="w-12 h-12 rounded-xl bg-emerald-950/5 border border-emerald-900/15 flex items-center justify-center loader-emblem-breathe">
            <img
              src="/icon.svg"
              alt=""
              className="w-8 h-8 rounded-md object-contain"
            />
          </div>
        </div>

        {/* Title & Context */}
        <div className="space-y-1.5 max-w-full">
          <h1 className="text-base font-bold text-slate-950 font-display tracking-tight truncate px-1">
            {brandTitle}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {resolvedSubtitle}
          </p>
        </div>

        {/* 3-Second Smooth Progress Track */}
        <div className="w-full space-y-2">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70">
            <div
              className="h-full w-full bg-emerald-800 rounded-full loader-progress-3s"
              style={{ animationDuration: `${durationMs}ms` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono-nums">
            <span>{mode === 'login' ? 'Loading workspace' : 'Initializing app'}</span>
            <span>{progressPct}%</span>
          </div>
        </div>
      </div>
    </div>
  );
};
