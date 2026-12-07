'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, RefreshCw, Search } from 'lucide-react';
import type { DshDiscoveredModel } from '@/lib/dshClient';

interface ModelSelectMenuProps {
  value: string;
  models: DshDiscoveredModel[];
  loading: boolean;
  error: string | null;
  fallbackModel?: string;
  onChange: (modelId: string) => void;
  onRefresh: () => void;
}

function formatContextWindow(tokens?: number): string | null {
  if (!tokens) return null;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(tokens);
}

/**
 * Searchable Chocolate Truffle dropdown menu populated from `/api/dsh/models`.
 */
export function ModelSelectMenu({
  value,
  models,
  loading,
  error,
  fallbackModel,
  onChange,
  onRefresh,
}: ModelSelectMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    searchInputRef.current?.focus();

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const options = useMemo<DshDiscoveredModel[]>(() => {
    const map = new Map<string, DshDiscoveredModel>();
    for (const model of models) {
      map.set(model.id, model);
    }
    const trimmedValue = value.trim();
    if (trimmedValue && !map.has(trimmedValue)) {
      map.set(trimmedValue, { id: trimmedValue, name: trimmedValue });
    }
    const trimmedFallback = fallbackModel?.trim();
    if (trimmedFallback && !map.has(trimmedFallback)) {
      map.set(trimmedFallback, { id: trimmedFallback, name: trimmedFallback });
    }
    return [...map.values()];
  }, [models, value, fallbackModel]);

  const filteredOptions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter(
      (item) =>
        item.id.toLowerCase().includes(normalized) ||
        item.name.toLowerCase().includes(normalized),
    );
  }, [options, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = options.some(
    (item) => item.id.toLowerCase() === trimmedQuery.toLowerCase(),
  );

  const handleSelect = (modelId: string) => {
    onChange(modelId);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-medium text-cocoa mb-1">Model</label>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="Model selection menu"
          onClick={() => setOpen((prev) => !prev)}
          className="flex-1 min-w-0 px-3.5 py-2 text-xs font-mono rounded-2xl outline-none flex items-center justify-between gap-2 text-left transition-colors"
          style={{
            background: 'var(--backdrop)',
            border: open
              ? '1px solid rgba(192, 88, 0, 0.55)'
              : '1px solid rgba(113, 54, 0, 0.2)',
            color: 'var(--espresso)',
          }}
        >
          <span className="truncate">{value || 'Select a model...'}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-cocoa shrink-0 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          title="Fetch available models from provider API"
          aria-label="Refresh models from API"
          className="w-8 h-8 rounded-2xl shrink-0 flex items-center justify-center transition-opacity hover:opacity-85 disabled:opacity-50"
          style={{
            background: 'var(--tonal)',
            color: 'var(--espresso)',
            border: '1px solid rgba(113, 54, 0, 0.14)',
          }}
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amberInk" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {open && (
        <div
          role="listbox"
          aria-label="Available provider models"
          className="absolute top-full left-0 right-0 mt-1 z-50 rounded-2xl bg-white shadow-xl overflow-hidden"
          style={{ border: '1px solid rgba(113, 54, 0, 0.2)' }}
        >
          <div
            className="p-2 flex items-center gap-2"
            style={{ borderBottom: '1px solid rgba(113, 54, 0, 0.1)' }}
          >
            <Search className="w-3.5 h-3.5 text-cocoa shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${options.length} models or enter custom ID...`}
              className="w-full bg-transparent text-xs font-mono text-espresso outline-none"
            />
          </div>

          <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5">
            {filteredOptions.length === 0 && !trimmedQuery && (
              <div className="px-2.5 py-2 text-[11px] text-cocoa">
                No models loaded yet. Click refresh after entering your API key.
              </div>
            )}

            {filteredOptions.map((model) => {
              const selected = model.id === value;
              const ctxLabel = formatContextWindow(model.contextWindow);
              const showSubtitle = model.name !== model.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => handleSelect(model.id)}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors hover:bg-[#F4EFE4]"
                  style={
                    selected
                      ? { background: 'var(--espresso)', color: 'var(--cream)' }
                      : { color: 'var(--espresso)' }
                  }
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11.5px] font-medium truncate">
                      {model.id}
                    </div>
                    {showSubtitle && (
                      <div
                        className={`text-[10px] truncate ${
                          selected ? 'opacity-80' : 'text-cocoa'
                        }`}
                      >
                        {model.name}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {ctxLabel && (
                      <span
                        className="px-1.5 py-0.5 text-[9.5px] font-mono rounded-full"
                        style={
                          selected
                            ? { background: 'rgba(253, 251, 212, 0.16)', color: 'var(--cream)' }
                            : { background: 'var(--tonal)', color: 'var(--cocoa)' }
                        }
                      >
                        {ctxLabel}
                      </span>
                    )}
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                </button>
              );
            })}

            {trimmedQuery && !hasExactMatch && (
              <button
                type="button"
                onClick={() => handleSelect(trimmedQuery)}
                className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left text-xs hover:bg-[#F4EFE4]"
                style={{ color: 'var(--amber)' }}
              >
                <span className="font-mono truncate">Use custom: {trimmedQuery}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="mt-1 min-h-[15px] text-[10.5px] leading-tight">
        {loading ? (
          <span className="text-cocoa">Fetching models from provider API…</span>
        ) : error ? (
          <span className="text-amberInk">{error}</span>
        ) : models.length > 0 ? (
          <span className="text-[#15803D]">
            {models.length} {models.length === 1 ? 'model' : 'models'} fetched via API
          </span>
        ) : (
          <span className="text-cocoa/80">Click refresh to load models from API</span>
        )}
      </div>
    </div>
  );
}
