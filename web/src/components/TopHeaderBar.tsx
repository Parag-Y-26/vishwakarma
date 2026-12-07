'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Download, SlidersHorizontal, Sparkles } from 'lucide-react';
import { PROVIDER_PRESETS, type ProviderConfig } from '@/lib/providers';
import { SurfaceTypeSchema, type SurfaceType } from '@/types/scene';

interface TopHeaderBarProps {
  activeSurface: string;
  turnLabel: string;
  providerConfig: ProviderConfig;
  dshConnected: boolean;
  hasActiveApiKey?: boolean;
  onSelectSurface?: (surface: SurfaceType) => void;
  surfaceSwitchDisabled?: boolean;
  onOpenProviders: () => void;
  onExportSvg: () => void;
}

export function TopHeaderBar({
  activeSurface,
  turnLabel,
  providerConfig,
  dshConnected,
  hasActiveApiKey = true,
  onSelectSurface,
  surfaceSwitchDisabled = false,
  onOpenProviders,
  onExportSvg,
}: TopHeaderBarProps) {
  const [surfaceMenuOpen, setSurfaceMenuOpen] = useState(false);
  const surfaceMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!surfaceMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        surfaceMenuRef.current &&
        event.target instanceof Node &&
        !surfaceMenuRef.current.contains(event.target)
      ) {
        setSurfaceMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSurfaceMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [surfaceMenuOpen]);

  const providerLabel =
    PROVIDER_PRESETS.find((p) => p.id === providerConfig.providerId)?.label ?? 'Provider';
  const providerReady =
    dshConnected && (hasActiveApiKey || providerConfig.providerId === 'custom');
  const providerTitle = !dshConnected
    ? `dsh is offline — click to configure ${providerLabel}`
    : !providerReady
      ? `API key required for ${providerLabel}`
      : `${providerLabel} ready`;

  return (
    <header className="w-full px-4 pt-3 pb-2 flex flex-wrap items-center justify-between gap-3">
      {/* Brand Mark */}
      <div className="flex items-center gap-2.5">
        <div
          className="w-9 h-9 rounded-2xl flex items-center justify-center"
          style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3L4 20h16L12 3z" />
            <circle cx="12" cy="14" r="2.2" fill="currentColor" />
          </svg>
        </div>
        <div>
          <div className="text-[17px] font-semibold tracking-tight leading-none text-espresso">
            Vishwakarma
          </div>
          <div className="text-[11px] font-medium mt-0.5 text-cocoa">
            DeepSeek Harness · Living SVG Canvas
          </div>
        </div>
      </div>

      {/* Auto-Selected Surface Indicator + Compact Override Dropdown */}
      <div ref={surfaceMenuRef} className="relative">
        <button
          type="button"
          disabled={surfaceSwitchDisabled || !onSelectSurface}
          aria-haspopup="menu"
          aria-expanded={surfaceMenuOpen}
          onClick={() => setSurfaceMenuOpen((open) => !open)}
          className="flex items-center gap-2 px-3.5 py-1.5 m3-pill bg-white/85 transition-opacity hover:opacity-90 disabled:cursor-default"
          style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
          title="Switch active canvas surface manually"
        >
          <Sparkles className="w-3.5 h-3.5 text-amberInk" />
          <span className="text-xs font-medium text-cocoa">Auto Surface:</span>
          <span
            className="px-2.5 py-0.5 text-xs font-mono font-semibold m3-pill"
            style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
          >
            {activeSurface}
          </span>
          {onSelectSurface && (
            <ChevronDown
              className={[
                'w-3.5 h-3.5 text-cocoa transition-transform',
                surfaceMenuOpen ? 'rotate-180' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          )}
        </button>

        {surfaceMenuOpen && onSelectSurface && (
          <div
            role="menu"
            aria-label="Select canvas surface"
            className="absolute left-1/2 -translate-x-1/2 mt-2 w-48 py-1.5 px-1.5 m3-card z-40 shadow-lg"
            style={{
              background: '#FDFBD4',
              border: '1px solid rgba(113, 54, 0, 0.2)',
            }}
          >
            {SurfaceTypeSchema.options.map((surface) => {
              const isSelected = activeSurface === surface;
              return (
                <button
                  key={surface}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => {
                    onSelectSurface(surface);
                    setSurfaceMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-xs font-medium m3-pill flex items-center justify-between capitalize transition-colors"
                  style={
                    isSelected
                      ? { background: '#38240D', color: '#FDFBD4' }
                      : { background: 'transparent', color: '#38240D' }
                  }
                >
                  <span>{surface}</span>
                  {isSelected && <Check className="w-3.5 h-3.5" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Action Pills */}
      <div className="flex items-center gap-2">
        <span
          className="px-3 py-1.5 text-xs font-medium m3-pill"
          style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
        >
          {turnLabel}
        </span>

        <button
          type="button"
          onClick={onOpenProviders}
          title={providerTitle}
          className="px-3 py-1.5 text-xs font-medium m3-pill inline-flex items-center gap-1.5 transition-opacity hover:opacity-85"
          style={{
            background: '#FFFFFF',
            color: 'var(--espresso)',
            border: '1px solid rgba(113, 54, 0, 0.16)',
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ background: providerReady ? '#16A34A' : 'var(--amber)' }}
          />
          <SlidersHorizontal className="w-3.5 h-3.5 text-cocoa" />
          <span>{providerLabel}</span>
        </button>

        <button
          type="button"
          onClick={onExportSvg}
          className="px-4 py-1.5 text-xs font-semibold m3-pill inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
          style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
        >
          <Download className="w-3.5 h-3.5" />
          Export SVG
        </button>
      </div>
    </header>
  );
}
