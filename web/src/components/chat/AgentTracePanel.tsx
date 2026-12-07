'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Loader2,
  Wrench,
} from 'lucide-react';

export interface ToolTraceItem {
  callId: string;
  toolName: string;
  status: 'running' | 'ok' | 'error';
  input?: string;
  output?: string;
  error?: string;
}

export interface SubagentTraceItem {
  agentId: string;
  role?: string;
  status: 'running' | 'done';
  summary?: string;
}

export interface TokenUsageSummary {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  totalTokens?: number;
}

interface AgentTracePanelProps {
  reasoning?: string;
  isStreaming?: boolean;
  tools?: ToolTraceItem[];
  subagents?: SubagentTraceItem[];
  usage?: TokenUsageSummary;
}

function ToolTraceRow({ item }: { item: ToolTraceItem }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetails = Boolean(item.input || item.output || item.error);

  return (
    <div
      className="rounded-xl overflow-hidden text-[11px]"
      style={{
        background: item.status === 'error' ? 'rgba(192, 88, 0, 0.08)' : 'rgba(244, 239, 228, 0.72)',
        border:
          item.status === 'error'
            ? '1px solid rgba(192, 88, 0, 0.3)'
            : '1px solid rgba(113, 54, 0, 0.14)',
      }}
    >
      <button
        type="button"
        disabled={!hasDetails}
        onClick={() => hasDetails && setExpanded((prev) => !prev)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left disabled:cursor-default"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {item.status === 'running' ? (
            <Loader2 className="w-3 h-3 animate-spin text-amberInk shrink-0" />
          ) : item.status === 'error' ? (
            <AlertCircle className="w-3 h-3 text-amberInk shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-[#15803D] shrink-0" />
          )}
          <Wrench className="w-3 h-3 text-cocoa shrink-0" />
          <span className="font-mono font-semibold text-espresso truncate">{item.toolName}</span>
        </div>
        {hasDetails && (
          <span className="text-cocoa shrink-0">
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </span>
        )}
      </button>

      {expanded && hasDetails && (
        <div
          className="px-2.5 pb-2 pt-1.5 space-y-1.5 font-mono text-[10.5px] leading-relaxed"
          style={{ borderTop: '1px solid rgba(113, 54, 0, 0.1)' }}
        >
          {item.input && (
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-cocoa font-sans font-semibold">
                Input
              </div>
              <pre className="whitespace-pre-wrap break-all text-espresso/90">{item.input}</pre>
            </div>
          )}
          {item.output && (
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-cocoa font-sans font-semibold">
                Result
              </div>
              <pre className="whitespace-pre-wrap break-all text-espresso/90">{item.output}</pre>
            </div>
          )}
          {item.error && (
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-amberInk font-sans font-semibold">
                Error
              </div>
              <pre className="whitespace-pre-wrap break-all text-amberInk">{item.error}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Codex/Claude-style inline DeepSeek Harness execution trace:
 * collapsible reasoning block, tool call cards, subagent badges, and token usage.
 */
export function AgentTracePanel({
  reasoning,
  isStreaming = false,
  tools = [],
  subagents = [],
  usage,
}: AgentTracePanelProps) {
  const [thinkingOpen, setThinkingOpen] = useState(false);

  const hasReasoning = Boolean(reasoning && reasoning.trim().length > 0);
  const hasTools = tools.length > 0;
  const hasSubagents = subagents.length > 0;
  if (!hasReasoning && !hasTools && !hasSubagents && !usage) return null;

  return (
    <div className="space-y-1.5 mb-2">
      {hasReasoning && (
        <div
          className="rounded-xl overflow-hidden text-[11px]"
          style={{
            background: 'rgba(253, 251, 212, 0.55)',
            border: '1px solid rgba(113, 54, 0, 0.14)',
          }}
        >
          <button
            type="button"
            onClick={() => setThinkingOpen((prev) => !prev)}
            className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-1.5 text-cocoa font-medium">
              {isStreaming ? (
                <Loader2 className="w-3 h-3 animate-spin text-amberInk" />
              ) : (
                <Brain className="w-3 h-3 text-amberInk" />
              )}
              <span>{isStreaming ? 'Thinking…' : 'Reasoning trace'}</span>
            </div>
            {thinkingOpen ? (
              <ChevronDown className="w-3 h-3 text-cocoa" />
            ) : (
              <ChevronRight className="w-3 h-3 text-cocoa" />
            )}
          </button>
          {thinkingOpen && (
            <div
              className="px-2.5 pb-2 pt-1.5 text-[11px] text-cocoa whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto"
              style={{ borderTop: '1px solid rgba(113, 54, 0, 0.1)' }}
            >
              {reasoning}
            </div>
          )}
        </div>
      )}

      {hasTools && (
        <div className="space-y-1">
          {tools.map((item) => (
            <ToolTraceRow key={item.callId} item={item} />
          ))}
        </div>
      )}

      {hasSubagents && (
        <div className="flex flex-wrap gap-1.5">
          {subagents.map((sub) => (
            <span
              key={sub.agentId}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-mono m3-pill"
              style={{
                background: 'var(--amber-soft)',
                color: 'var(--amber)',
                border: '1px solid rgba(192, 88, 0, 0.22)',
              }}
            >
              {sub.status === 'running' ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <Cpu className="w-2.5 h-2.5" />
              )}
              <span>{sub.role ?? 'subagent'}</span>
              {sub.summary && <span className="opacity-75">· {sub.summary}</span>}
            </span>
          ))}
        </div>
      )}

      {usage && (
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-cocoa/80 px-1">
          <span>
            {usage.inputTokens.toLocaleString()} in · {usage.outputTokens.toLocaleString()} out
            {usage.reasoningTokens ? ` · ${usage.reasoningTokens.toLocaleString()} think` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
