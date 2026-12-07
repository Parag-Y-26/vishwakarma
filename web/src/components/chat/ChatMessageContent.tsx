'use client';

import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { NodeChip } from './NodeChip';
import { parseInlineNodeChips } from '@/lib/nodeChips';
import type { SceneSnapshot } from '@/types/scene';

interface ChatMessageContentProps {
  text: string;
  messageId: string;
  snapshot: SceneSnapshot;
  selectedSet: Set<string>;
  onHoverNode: (nodeId: string | null) => void;
  onClickNode: (nodeId: string) => void;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <div
      className="my-2 rounded-xl overflow-hidden text-xs"
      style={{
        background: '#2C1C0A',
        color: '#FDFBD4',
        border: '1px solid rgba(113, 54, 0, 0.28)',
      }}
    >
      <div
        className="px-3 py-1.5 flex items-center justify-between text-[10.5px] font-mono"
        style={{
          background: 'rgba(253, 251, 212, 0.07)',
          borderBottom: '1px solid rgba(253, 251, 212, 0.1)',
        }}
      >
        <span className="opacity-75">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full hover:opacity-90 transition-opacity"
          style={{ background: 'rgba(253, 251, 212, 0.12)', color: '#FDFBD4' }}
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto font-mono text-[11.5px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(<span key={`${keyPrefix}-t-${idx++}`}>{text.slice(lastIndex, match.index)}</span>);
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="px-1.5 py-0.5 mx-0.5 rounded-md font-mono text-[11.5px]"
          style={{ background: 'rgba(113, 54, 0, 0.09)', color: 'var(--espresso)' }}
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw);
      if (linkMatch) {
        tokens.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[#C05800]/60 underline-offset-2 text-amberInk hover:opacity-80"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        tokens.push(<span key={`${keyPrefix}-r-${idx++}`}>{raw}</span>);
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push(<span key={`${keyPrefix}-e-${idx++}`}>{text.slice(lastIndex)}</span>);
  }
  return tokens;
}

function renderRichLine(
  line: string,
  lineKey: string,
  snapshot: SceneSnapshot,
  selectedSet: Set<string>,
  onHoverNode: (nodeId: string | null) => void,
  onClickNode: (nodeId: string) => void,
): ReactNode[] {
  return parseInlineNodeChips(line, snapshot).flatMap((segment, segIdx) => {
    if (segment.type === 'text') {
      return renderInlineFormatting(segment.value, `${lineKey}-s${segIdx}`);
    }
    const matchedNode = snapshot.nodes[segment.nodeId];
    return (
      <NodeChip
        key={`${lineKey}-chip-${segment.nodeId}-${segIdx}`}
        inline
        nodeId={segment.nodeId}
        label={segment.label}
        status={matchedNode?.status}
        subtitle={matchedNode?.subtitle}
        selected={selectedSet.has(segment.nodeId)}
        hovered={snapshot.selection.hoveredNodeId === segment.nodeId}
        onHoverChange={onHoverNode}
        onClick={onClickNode}
      />
    );
  });
}

/**
 * Lightweight, XSS-safe Markdown + interactive `[Node Chip]` renderer for Tethered Chat.
 */
export function ChatMessageContent({
  text,
  messageId,
  snapshot,
  selectedSet,
  onHoverNode,
  onClickNode,
}: ChatMessageContentProps) {
  const segments: Array<{ kind: 'text' | 'code'; content: string; language?: string }> = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', content: text.slice(lastIndex, match.index) });
    }
    segments.push({
      kind: 'code',
      language: match[1] ?? '',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ kind: 'text', content: text.slice(lastIndex) });
  }

  return (
    <div className="space-y-1.5 break-words">
      {segments.map((segment, segIdx) => {
        if (segment.kind === 'code') {
          return (
            <CodeBlock
              key={`${messageId}-code-${segIdx}`}
              language={segment.language ?? ''}
              code={segment.content}
            />
          );
        }

        const lines = segment.content.split('\n');
        return (
          <div key={`${messageId}-blk-${segIdx}`} className="space-y-1">
            {lines.map((line, lineIdx) => {
              const trimmed = line.trim();
              if (trimmed.length === 0) {
                return <div key={`${messageId}-sp-${segIdx}-${lineIdx}`} className="h-1" />;
              }

              const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
              if (headingMatch) {
                const level = headingMatch[1].length;
                return (
                  <div
                    key={`${messageId}-h-${segIdx}-${lineIdx}`}
                    className={
                      level === 1
                        ? 'text-sm font-bold text-espresso pt-1'
                        : 'text-[13px] font-semibold text-espresso pt-0.5'
                    }
                  >
                    {renderRichLine(
                      headingMatch[2],
                      `${messageId}-h-${segIdx}-${lineIdx}`,
                      snapshot,
                      selectedSet,
                      onHoverNode,
                      onClickNode,
                    )}
                  </div>
                );
              }

              const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
              if (bulletMatch) {
                return (
                  <div
                    key={`${messageId}-li-${segIdx}-${lineIdx}`}
                    className="flex items-start gap-1.5 pl-1"
                  >
                    <span className="text-amberInk font-bold leading-relaxed">•</span>
                    <span className="flex-1 min-w-0">
                      {renderRichLine(
                        bulletMatch[1],
                        `${messageId}-li-${segIdx}-${lineIdx}`,
                        snapshot,
                        selectedSet,
                        onHoverNode,
                        onClickNode,
                      )}
                    </span>
                  </div>
                );
              }

              const orderedMatch = /^(\d+\.)\s+(.+)$/.exec(trimmed);
              if (orderedMatch) {
                return (
                  <div
                    key={`${messageId}-ol-${segIdx}-${lineIdx}`}
                    className="flex items-start gap-1.5 pl-1"
                  >
                    <span className="text-cocoa font-mono text-[11.5px] font-semibold pt-0.5">
                      {orderedMatch[1]}
                    </span>
                    <span className="flex-1 min-w-0">
                      {renderRichLine(
                        orderedMatch[2],
                        `${messageId}-ol-${segIdx}-${lineIdx}`,
                        snapshot,
                        selectedSet,
                        onHoverNode,
                        onClickNode,
                      )}
                    </span>
                  </div>
                );
              }

              return (
                <p
                  key={`${messageId}-p-${segIdx}-${lineIdx}`}
                  className="whitespace-pre-wrap"
                >
                  {renderRichLine(
                    line,
                    `${messageId}-p-${segIdx}-${lineIdx}`,
                    snapshot,
                    selectedSet,
                    onHoverNode,
                    onClickNode,
                  )}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
