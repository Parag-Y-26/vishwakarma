'use client';

import {
  FileCode2,
  GitFork,
  Layers,
  LayoutGrid,
  RotateCcw,
  Search,
  Wand2,
} from 'lucide-react';

export interface SlashCommandOption {
  id: 'blueprint' | 'research' | 'critique' | 'declutter' | 'parallel' | 'clear';
  command: string;
  label: string;
  description: string;
}

export interface InternalSlashCommandOption {
  id: SlashCommandOption['id'] | 'graph';
  command: string;
  label: string;
  description: string;
}

export const SLASH_COMMANDS: InternalSlashCommandOption[] = [
  {
    id: 'graph',
    command: '/graph',
    label: 'Select Graph Type',
    description: 'Request a specific visual surface (graph, simulation, stepper, decision…)',
  },
  {
    id: 'blueprint',
    command: '/blueprint',
    label: 'Codebase Blueprint',
    description: 'Scan web/src with fs + lsp into a Living Blueprint',
  },
  {
    id: 'research',
    command: '/research',
    label: 'Research Matrix',
    description: 'Gather web + MCP sources into a Decision Matrix',
  },
  {
    id: 'critique',
    command: '/critique',
    label: 'Critique Subagent',
    description: 'Spawn Critique Subagent for burnt-amber warning circles',
  },
  {
    id: 'declutter',
    command: '/declutter',
    label: 'Declutter Subagent',
    description: 'Cluster crowded canvas nodes into semantic groups',
  },
  {
    id: 'parallel',
    command: '/parallel',
    label: 'Parallel Review',
    description: 'Run Critique + Declutter Subagents concurrently',
  },
  {
    id: 'clear',
    command: '/clear',
    label: 'New Chat Session',
    description: 'Start a fresh DeepSeek Harness conversation',
  },
];

export function filterSlashCommands(query: string): InternalSlashCommandOption[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized.startsWith('/')) return [];
  return SLASH_COMMANDS.filter(
    (item) =>
      item.command.startsWith(normalized) ||
      item.label.toLowerCase().includes(normalized.slice(1)),
  );
}

function CommandIcon({ id }: { id: InternalSlashCommandOption['id'] }) {
  switch (id) {
    case 'graph':
      return <LayoutGrid className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'blueprint':
      return <FileCode2 className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'research':
      return <Search className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'critique':
      return <Wand2 className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'declutter':
      return <Layers className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'parallel':
      return <GitFork className="w-3.5 h-3.5 text-amberInk shrink-0" />;
    case 'clear':
      return <RotateCcw className="w-3.5 h-3.5 text-cocoa shrink-0" />;
  }
}

interface SlashCommandMenuProps {
  matches: InternalSlashCommandOption[];
  activeIndex: number;
  onSelect: (option: InternalSlashCommandOption) => void;
}

export function SlashCommandMenu({
  matches,
  activeIndex,
  onSelect,
}: SlashCommandMenuProps) {
  if (matches.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="DeepSeek Harness slash commands"
      className="rounded-2xl p-1.5 shadow-md space-y-0.5"
      style={{
        background: '#FFFFFF',
        border: '1px solid rgba(113, 54, 0, 0.18)',
      }}
    >
      <div className="px-2.5 py-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-cocoa">
        <span>dsh Commands</span>
        <span className="font-mono font-normal opacity-75">↑↓ · Enter · Esc</span>
      </div>
      {matches.map((item, idx) => {
        const isActive = idx === activeIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={isActive}
            onClick={() => onSelect(item)}
            className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2.5 text-left transition-colors"
            style={{
              background: isActive ? '#F4EFE4' : 'transparent',
            }}
          >
            <CommandIcon id={item.id} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-espresso">
                  {item.command}
                </span>
                <span className="text-[11px] font-medium text-cocoa">{item.label}</span>
              </div>
              <p className="text-[10.5px] text-cocoa/80 truncate">{item.description}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
