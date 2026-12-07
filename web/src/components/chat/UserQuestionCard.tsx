'use client';

import { useState } from 'react';
import { HelpCircle, Send, X } from 'lucide-react';
import { answerDshQuestion } from '@/lib/dshClient';

export interface AgentQuestionOption {
  label: string;
  description?: string;
}

export interface AgentQuestionItem {
  id: string;
  header?: string;
  question: string;
  options?: AgentQuestionOption[];
  multiSelect?: boolean;
}

export interface UserQuestionCardProps {
  requestId: string;
  questions: AgentQuestionItem[];
  onResolved?: (requestId: string) => void;
}

/**
 * Chocolate Truffle inline chat card for answering native DeepSeek Harness
 * `tool-ask-user` (`onUserQuestion`) prompts.
 */
export function UserQuestionCard({
  requestId,
  questions,
  onResolved,
}: UserQuestionCardProps) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [customText, setCustomText] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleOption = (qId: string, label: string, multiSelect?: boolean) => {
    setSelected((prev) => {
      const current = prev[qId] ?? [];
      if (multiSelect) {
        return {
          ...prev,
          [qId]: current.includes(label)
            ? current.filter((item) => item !== label)
            : [...current, label],
        };
      }
      return { ...prev, [qId]: [label] };
    });
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const answers: Array<{ id: string; selected: string[]; custom?: string }> = questions.map((q) => {
        const picked = selected[q.id] ?? [];
        const typed = (customText[q.id] ?? '').trim();
        return {
          id: q.id,
          selected: picked,
          ...(typed ? { custom: typed } : {}),
        };
      });
      await answerDshQuestion({ requestId, answers });
      onResolved?.(requestId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit answer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await answerDshQuestion({ requestId, cancelled: true });
      onResolved?.(requestId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Agent clarifying question"
      className="rounded-2xl border border-[#C05800]/35 bg-[#FDFBD4] p-3.5 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#713600]">
          <HelpCircle className="h-3.5 w-3.5 text-[#C05800]" />
          <span>Agent needs your input</span>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={handleCancel}
          className="rounded-full p-1 text-[#713600]/70 hover:bg-[#38240D]/10 hover:text-[#38240D]"
          title="Dismiss question"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3">
        {questions.map((q) => {
          const picked = selected[q.id] ?? [];
          return (
            <div key={q.id} className="space-y-1.5">
              <p className="text-[13px] font-medium text-[#38240D]">{q.question}</p>
              {q.options && q.options.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => {
                    const active = picked.includes(opt.label);
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={submitting}
                        onClick={() => toggleOption(q.id, opt.label, q.multiSelect)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-[#C05800] bg-[#C05800] text-[#FDFBD4]'
                            : 'border-[#713600]/30 bg-white text-[#38240D] hover:border-[#C05800]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                type="text"
                disabled={submitting}
                value={customText[q.id] ?? ''}
                onChange={(e) =>
                  setCustomText((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                placeholder="Or type a custom answer..."
                className="w-full rounded-xl border border-[#713600]/25 bg-white px-2.5 py-1.5 text-xs text-[#38240D] placeholder:text-[#713600]/50 focus:border-[#C05800] focus:outline-none"
              />
            </div>
          );
        })}
      </div>

      {error && <p className="mt-2 text-xs text-[#C05800]">{error}</p>}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={handleCancel}
          className="rounded-full border border-[#713600]/30 bg-white px-3 py-1 text-xs font-medium text-[#713600] hover:bg-[#38240D]/5"
        >
          Skip
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="inline-flex items-center gap-1 rounded-full bg-[#38240D] px-3 py-1 text-xs font-semibold text-[#FDFBD4] hover:bg-[#713600] disabled:opacity-50"
        >
          <Send className="h-3 w-3" />
          <span>{submitting ? 'Sending…' : 'Answer'}</span>
        </button>
      </div>
    </div>
  );
}
