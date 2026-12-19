import React, { useEffect, useMemo, useState } from 'react';

interface AppLaunchLoaderProps {
  mode: 'launch' | 'login';
  brandTitle?: string;
  subtitle?: string;
  durationMs?: number;
  exiting?: boolean;
}

const LAUNCH_STEPS = [
  'Opening Tours & Travels Agency Operations',
  'Preparing offline cache and modules',
  'Ready to launch workspace',
];

const LOGIN_STEPS = [
  'Verifying session credentials',
  'Syncing live exchange rates and records',
  'Opening your operations dashboard',
];

export const AppLaunchLoader: React.FC<AppLaunchLoaderProps> = ({
  mode,
  brandTitle = 'Tours & Travels Agency Operations',
  subtitle,
  durationMs = 3000,
  exiting = false,
}) => {
  const [progressPct, setProgressPct] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      // Matches cubic-bezier ease-out curve of the progress bar
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgressPct(Math.min(100, Math.round(eased * 100)));
      if (ratio < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [durationMs]);

  const activeStepText = useMemo(() => {
    if (subtitle) return subtitle;
    const steps = mode === 'login' ? LOGIN_STEPS : LAUNCH_STEPS;
    if (progressPct < 42) return steps[0];
    if (progressPct < 88) return steps[1];
    return steps[2];
  }, [mode, progressPct, subtitle]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={activeStepText}
      style={{
        backgroundColor: '#064e3b',
        backgroundImage:
          'radial-gradient(circle at 50% 42%, rgba(16, 185, 129, 0.22) 0%, rgba(6, 78, 59, 0.96) 52%, #022c22 100%)',
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 24px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
      }}
      className={`fixed inset-0 z-[100] min-h-[100dvh] flex flex-col items-center justify-center px-6 select-none overflow-hidden transition-opacity duration-300 ease-out ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="w-full max-w-sm flex flex-col items-center text-center">
        {/* Animated Orbital Compass Emblem */}
        <div className="relative w-28 h-28 flex items-center justify-center mb-6">
          {/* Expanding Subtle Radar Ripples */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-emerald-300/35 loader-ring-ripple"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-amber-300/25 loader-ring-ripple-delay"
          />

          {/* Outer Gold Rotating Arc */}
          <svg
            viewBox="0 0 112 112"
            className="w-28 h-28 absolute inset-0 loader-spin-cw"
            aria-hidden="true"
          >
            <circle
              cx="56"
              cy="56"
              r="51"
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="2"
            />
            <circle
              cx="56"
              cy="56"
              r="51"
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="84 240"
            />
          </svg>

          {/* Inner Counter-Rotating Emerald Arc */}
          <svg
            viewBox="0 0 100 100"
            className="w-[84px] h-[84px] absolute loader-spin-ccw"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="rgba(167,243,208,0.22)"
              strokeWidth="1.5"
              strokeDasharray="4 7"
            />
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="#34d399"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="58 206"
            />
          </svg>

          {/* Center Compass Star matching /public/icon.svg */}
          <div className="relative w-14 h-14 rounded-[14px] bg-[#022c22] border border-amber-300/45 flex items-center justify-center loader-emblem-breathe">
            <svg width="36" height="36" viewBox="0 0 512 512" fill="none" aria-hidden="true">
              <circle cx="256" cy="256" r="176" stroke="#fbbf24" strokeWidth="16" strokeOpacity="0.85" />
              <g className="loader-needle-sway">
                <path
                  d="M256 116L294 218L396 256L294 294L256 396L218 294L116 256L218 218Z"
                  fill="#ecfdf5"
                />
                <circle cx="256" cy="256" r="28" fill="#d97706" />
              </g>
            </svg>
          </div>
        </div>

        {/* Brand Title & Animated Step Subtitle */}
        <div className="space-y-2 max-w-full mb-7 loader-fade-up">
          <h1 className="text-lg sm:text-xl font-bold text-white font-display tracking-tight text-balance px-2">
            {brandTitle}
          </h1>
          <p className="text-xs sm:text-[13px] text-emerald-100/80 min-h-[1.25rem] transition-opacity duration-200">
            {activeStepText}
          </p>
        </div>

        {/* Smooth 3-Second Progress Track with Travelling Sheen */}
        <div className="w-[240px] max-w-[78vw] space-y-2.5 loader-fade-up">
          <div className="relative w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
            <div
              className="relative h-full w-full rounded-full overflow-hidden loader-progress-3s"
              style={{
                background: 'linear-gradient(90deg, #10b981 0%, #34d399 45%, #fbbf24 100%)',
                animationDuration: `${durationMs}ms`,
              }}
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent loader-bar-sheen"
              />
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-emerald-100/70 font-mono-nums">
            <span>{mode === 'login' ? 'Loading workspace' : 'Initializing app'}</span>
            <span>{progressPct}%</span>
          </div>
        </div>
      </div>
    </div>
  );
};
