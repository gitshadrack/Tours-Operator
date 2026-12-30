import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  FileText,
  LayoutDashboard,
  Palette,
  Receipt,
  RotateCcw,
  Save,
  Sparkles,
  Type,
} from 'lucide-react';
import { apiUpdateTenant } from '../api/client';
import type {
  Tenant,
  TenantAppearance,
  ThemeFontFamily,
  ThemeIconStyle,
  ThemePaletteId,
} from '../types';
import {
  applyTenantAppearance,
  DEFAULT_TENANT_APPEARANCE,
  normalizeAppearance,
  THEME_FONT_SIZES,
  THEME_FONT_STYLES,
  THEME_FONTS,
  THEME_ICON_STYLES,
  THEME_PALETTES,
} from '../utils/theme';

interface WorkspaceAppearancePanelProps {
  tenant: Tenant;
  onSaved: () => Promise<void>;
}

const PALETTE_SWATCH_CLASSES: Record<ThemePaletteId, { dot: string; ring: string; tint: string }> = {
  emerald: { dot: 'bg-[#065f46]', ring: 'bg-[#d1fae5]', tint: 'bg-[#ecfdf5]' },
  ocean: { dot: 'bg-[#0e7490]', ring: 'bg-[#cffafe]', tint: 'bg-[#ecfeff]' },
  slate: { dot: 'bg-[#3730a3]', ring: 'bg-[#e0e7ff]', tint: 'bg-[#eef2ff]' },
  terracotta: { dot: 'bg-[#9a3412]', ring: 'bg-[#ffedd5]', tint: 'bg-[#fff7ed]' },
  amber: { dot: 'bg-[#92400e]', ring: 'bg-[#fef3c7]', tint: 'bg-[#fffbeb]' },
  plum: { dot: 'bg-[#6b21a8]', ring: 'bg-[#f3e8ff]', tint: 'bg-[#faf5ff]' },
};

const FONT_PREVIEW_CLASSES: Record<ThemeFontFamily, string> = {
  modern: 'font-preview-modern',
  clean: 'font-preview-clean',
  humanist: 'font-preview-humanist',
  classic: 'font-preview-classic',
  editorial: 'font-preview-editorial',
};

const ICON_SAMPLE_STROKE: Record<ThemeIconStyle, number> = {
  thin: 1.4,
  standard: 2,
  bold: 2.55,
  tinted: 2,
};

function appearancesEqual(a: TenantAppearance, b: TenantAppearance): boolean {
  return (
    a.palette === b.palette &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.fontStyle === b.fontStyle &&
    a.iconStyle === b.iconStyle
  );
}

export const WorkspaceAppearancePanel: React.FC<WorkspaceAppearancePanelProps> = ({
  tenant,
  onSaved,
}) => {
  const savedAppearance = useMemo(
    () => normalizeAppearance(tenant.appearance),
    [
      tenant.appearance?.palette,
      tenant.appearance?.fontFamily,
      tenant.appearance?.fontSize,
      tenant.appearance?.fontStyle,
      tenant.appearance?.iconStyle,
    ]
  );

  const [draft, setDraft] = useState<TenantAppearance>(savedAppearance);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const savedRef = useRef<TenantAppearance>(savedAppearance);
  const lastTenantIdRef = useRef<string>(tenant.id);

  useEffect(() => {
    savedRef.current = savedAppearance;
    if (lastTenantIdRef.current !== tenant.id) {
      lastTenantIdRef.current = tenant.id;
      setDraft(savedAppearance);
      setFeedback(null);
      return;
    }
    setDraft((prev) => (appearancesEqual(prev, savedAppearance) ? prev : savedAppearance));
  }, [tenant.id, savedAppearance]);

  // Apply live preview immediately while customizing; restore saved theme on unmount.
  useEffect(() => {
    applyTenantAppearance(draft);
  }, [draft]);

  useEffect(() => {
    return () => {
      applyTenantAppearance(savedRef.current);
    };
  }, []);

  const isDirty = !appearancesEqual(draft, savedAppearance);
  const isDefault = appearancesEqual(draft, DEFAULT_TENANT_APPEARANCE);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const normalized = normalizeAppearance(draft);
      await apiUpdateTenant({ appearance: normalized });
      savedRef.current = normalized;
      applyTenantAppearance(normalized);
      await onSaved();
      setFeedback({
        kind: 'ok',
        text: `Appearance saved for ${tenant.name}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save appearance settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = () => {
    setDraft(savedAppearance);
    setFeedback(null);
  };

  const handleResetDefault = () => {
    setDraft(DEFAULT_TENANT_APPEARANCE);
    setFeedback(null);
  };

  const activePaletteMeta = THEME_PALETTES.find((p) => p.id === draft.palette) || THEME_PALETTES[0];
  const activeFontMeta = THEME_FONTS.find((f) => f.id === draft.fontFamily) || THEME_FONTS[0];

  return (
    <section
      aria-labelledby="workspace-appearance-heading"
      className="bg-white border border-slate-200 rounded-lg p-6 space-y-6"
    >
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Palette className="w-5 h-5 text-emerald-800 mt-0.5 shrink-0" />
          <div>
            <h3
              id="workspace-appearance-heading"
              className="text-base font-semibold text-slate-900"
            >
              Workspace Appearance &amp; Typography
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize colors, fonts, text size, and icon style for{' '}
              <span className="font-medium text-slate-700">{tenant.name}</span>. Changes apply
              live as you preview and only affect this workspace once saved.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetDefault}
          disabled={isDefault || saving}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset to Default
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-md border text-xs font-medium ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className="xl:col-span-8 space-y-6">
          {/* Color Palettes */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Color Palette
              </label>
              <span className="text-xs text-slate-500">{activePaletteMeta.label}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {THEME_PALETTES.map((palette) => {
                const selected = draft.palette === palette.id;
                const swatch = PALETTE_SWATCH_CLASSES[palette.id];
                return (
                  <button
                    key={palette.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setFeedback(null);
                      setDraft((p) => ({ ...p, palette: palette.id }));
                    }}
                    className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-colors min-h-[60px] focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1 ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center ${swatch.ring}`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center ${swatch.dot}`}
                      >
                        {selected && <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.75} />}
                      </span>
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 truncate">
                        {palette.label}
                      </span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {palette.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Typography Family */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <Type className="w-3.5 h-3.5 text-slate-500" />
                Typography Pairing
              </label>
              <span className="text-xs text-slate-500">{activeFontMeta.label}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {THEME_FONTS.map((font) => {
                const selected = draft.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setFeedback(null);
                      setDraft((p) => ({ ...p, fontFamily: font.id }));
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors min-h-[64px] focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1 ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-lg font-semibold text-slate-900 leading-none ${FONT_PREVIEW_CLASSES[font.id]}`}
                      >
                        Aa
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-800 shrink-0" />}
                    </div>
                    <span className="block text-xs font-semibold text-slate-900 mt-1.5">
                      {font.label}
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate">
                      {font.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Size & Font Style */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-100">
            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Font Size
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
                {THEME_FONT_SIZES.map((opt) => {
                  const selected = draft.fontSize === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setFeedback(null);
                        setDraft((p) => ({ ...p, fontSize: opt.id }));
                      }}
                      className={`px-2 py-2.5 rounded-md text-center transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                        selected
                          ? 'bg-white text-emerald-900 shadow-xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label}</span>
                      <span className="block text-[10px] text-slate-500 mt-0.5 leading-tight">
                        {opt.detail.split('·')[0].trim()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Font Style
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
                {THEME_FONT_STYLES.map((opt) => {
                  const selected = draft.fontStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setFeedback(null);
                        setDraft((p) => ({ ...p, fontStyle: opt.id }));
                      }}
                      className={`px-2 py-2.5 rounded-md text-center transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                        selected
                          ? 'bg-white text-emerald-900 shadow-xs border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <span
                        className={`block text-xs ${
                          opt.id === 'bold'
                            ? 'font-bold'
                            : opt.id === 'crisp'
                              ? 'font-semibold tracking-tight'
                              : 'font-medium'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="block text-[10px] text-slate-500 mt-0.5 leading-tight truncate">
                        {opt.id === 'regular'
                          ? 'Balanced'
                          : opt.id === 'crisp'
                            ? 'Tight'
                            : 'Strong'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Icon Style */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <Sparkles className="w-3.5 h-3.5 text-slate-500" />
              Icon Style
            </label>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {THEME_ICON_STYLES.map((opt) => {
                const selected = draft.iconStyle === opt.id;
                const stroke = ICON_SAMPLE_STROKE[opt.id];
                const tintClass = opt.id === 'tinted' ? 'text-emerald-700' : 'text-slate-700';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setFeedback(null);
                      setDraft((p) => ({ ...p, iconStyle: opt.id }));
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors min-h-[68px] focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1 ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        <LayoutDashboard
                          className={`w-4 h-4 ${tintClass}`}
                          strokeWidth={stroke}
                        />
                        <CalendarDays className={`w-4 h-4 ${tintClass}`} strokeWidth={stroke} />
                        <Receipt className={`w-4 h-4 ${tintClass}`} strokeWidth={stroke} />
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-800 shrink-0" />}
                    </div>
                    <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{opt.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Preview & Actions Column */}
        <div className="xl:col-span-4 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Live Workspace Preview
              </span>
              <span className="text-[11px] text-slate-500">
                {isDirty ? 'Unsaved preview' : 'Saved theme'}
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-semibold text-slate-900 leading-tight">
                    Operations Overview
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {tenant.name}
                  </p>
                </div>
                <span className="w-8 h-8 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <LayoutDashboard className="w-4 h-4 text-emerald-800" />
                </span>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="text-[11px] text-slate-500">Confirmed Safari Revenue</div>
                <div className="font-mono-nums text-2xl font-bold text-slate-900 mt-0.5">
                  {tenant.currency} 48,250
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2 border-t border-slate-100 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
                  Bookings
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  Invoices
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-slate-500" />
                  Vouchers
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  tabIndex={-1}
                  className="px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md"
                >
                  New Booking
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  className="px-3 py-1.5 text-xs font-medium border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-md"
                >
                  View Ledger
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || !isDirty}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving Appearance...' : 'Save Appearance'}
              </button>
              {isDirty && (
                <button
                  type="button"
                  onClick={handleRevert}
                  disabled={saving}
                  className="w-full px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel Preview
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
