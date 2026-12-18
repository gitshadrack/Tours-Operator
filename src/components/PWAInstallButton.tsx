import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'card'
            ? 'w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors'
            : 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0'
        }
        title="Install Tours & Travels Agency Operations on your device"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'card'
              ? 'w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 transition-colors'
              : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 bg-white rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0'
          }
          title="Install on iPhone or iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-emerald-800" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-950 font-display">
                    Install on iPhone / iPad
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add Tours &amp; Travels Agency Operations to your Home Screen for full-screen app access.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label="Close install instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 border border-slate-200 rounded-lg p-3.5">
                <li className="flex items-center gap-2">
                  <span className="font-mono-nums font-bold text-emerald-800">1.</span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1 text-slate-900">Share <Share className="w-3.5 h-3.5 inline" /></strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="font-mono-nums font-bold text-emerald-800">2.</span>
                  <span>
                    Scroll down and select <strong className="text-slate-900">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="font-mono-nums font-bold text-emerald-800">3.</span>
                  <span>
                    Tap <strong className="text-slate-900">Add</strong> in the top right corner.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
