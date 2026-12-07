import type McpServerManager from '@deepseek-ai/dsh-mcp-manager';
import type { McpManagedServerView } from '@deepseek-ai/dsh-mcp-manager';
import type { WebRuntime, WebSearchSource } from '@deepseek-ai/dsh-web';
import type { SceneNode } from '../../../web/src/types/scene.ts';
import type { CanvasUpdate } from '../../vishwakarma-canvas/src/scene.ts';

export interface ResearchInput {
  topic: string;
  options: string[];
  criteria?: string[];
  urls?: string[];
  llmProvider?: string;
}

export interface ResearchSummary {
  topic: string;
  optionCount: number;
  sourceCount: number;
  mcpServerCount: number;
  winnerId: string;
  winnerLabel: string;
  warnings: string[];
  update: CanvasUpdate;
}

function slugifyId(value: string): string {
  const clean = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  return clean.length > 0 ? clean : 'option';
}

function stripHtmlSummary(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function extractEvidenceScore(corpus: string, keyword: string, base: number): number {
  const lowerCorpus = corpus.toLowerCase();
  const terms = keyword.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  let hits = 0;
  for (const term of terms) {
    let idx = lowerCorpus.indexOf(term);
    while (idx !== -1 && hits < 8) {
      hits += 1;
      idx = lowerCorpus.indexOf(term, idx + term.length);
    }
  }
  return Math.max(3, Math.min(10, base + Math.min(5, hits)));
}

/**
 * Executes live web searches/fetches via `ctx.web` and inspects active MCP servers via
 * `ctx.mcpManager`, projecting grounded evidence straight onto a `decision` matrix canvas.
 */
export async function gatherResearchToDecision(params: {
  web?: WebRuntime;
  mcpManager?: McpServerManager;
  input: ResearchInput;
  signal?: AbortSignal;
}): Promise<ResearchSummary> {
  const { web, mcpManager, input, signal } = params;
  const criteriaNames = (input.criteria && input.criteria.length > 0
    ? input.criteria
    : ['Performance', 'Ecosystem Maturity', 'Operational Simplicity']).slice(0, 5);

  const criteria = criteriaNames.map((label, idx) => ({
    id: slugifyId(label),
    label,
    weight: Number((1 / criteriaNames.length).toFixed(2)),
    axis: idx % 2 === 0 ? 'x' : 'y',
  }));

  const warnings: string[] = [];
  const retrievedSources: WebSearchSource[] = [];
  const fetchedSnippets: { url: string; excerpt: string }[] = [];
  const optionCorpus = new Map<string, string>();

  const mcpServers = mcpManager?.list() ?? [];
  const mcpContextText = mcpServers
    .map((s: McpManagedServerView) => `${s.name} (${s.status.state})`)
    .join(', ');

  if (web) {
    let canSearch = false;
    try {
      canSearch = await web.searchReady(input.llmProvider);
    } catch {
      canSearch = false;
    }

    const searchTask = canSearch
      ? Promise.all(
          input.options.slice(0, 6).map(async (option) => {
            try {
              const res = await web.search(
                {
                  query: `${input.topic} ${option} comparison tradeoffs`,
                  maxResults: 4,
                  ...(input.llmProvider ? { llmProvider: input.llmProvider } : {}),
                },
                signal,
              );
              return { option, res };
            } catch (err) {
              warnings.push(`web.search("${option}"): ${err instanceof Error ? err.message : 'failed'}`);
              return null;
            }
          }),
        )
      : Promise.resolve([]).then((empty) => {
          warnings.push('No authenticated web search provider ready for the active LLM route.');
          return empty;
        });

    const fetchTask = Promise.all(
      (input.urls ?? []).slice(0, 6).map(async (url) => {
        try {
          const fetched = await web.fetch({ url }, signal);
          const excerpt = fetched.body.kind === 'html'
            ? stripHtmlSummary(fetched.body.content)
            : fetched.body.content.slice(0, 1200);
          return { url: fetched.url, excerpt };
        } catch (err) {
          warnings.push(`web.fetch("${url}"): ${err instanceof Error ? err.message : 'failed'}`);
          return null;
        }
      }),
    );

    const [settledSearches, settledFetches] = await Promise.all([searchTask, fetchTask]);

    for (const item of settledSearches) {
      if (!item) continue;
      const texts: string[] = [];
      if (item.res.content) texts.push(item.res.content);
      for (const src of item.res.sources) {
        retrievedSources.push(src);
        texts.push([src.title ?? '', src.snippet ?? '', src.summary ?? ''].join(' '));
      }
      optionCorpus.set(item.option, texts.join(' '));
    }

    for (const fetched of settledFetches) {
      if (!fetched) continue;
      fetchedSnippets.push(fetched);
      retrievedSources.push({ url: fetched.url, snippet: fetched.excerpt.slice(0, 180) });
    }
  } else {
    warnings.push('ctx.web is not mounted in this composition.');
  }

  const totalEvidence = retrievedSources.length + fetchedSnippets.length + mcpServers.length;
  if (totalEvidence === 0) {
    throw new Error(
      `No live web search results, fetched URLs, or MCP server resources were available for "${input.topic}". `
      + `Diagnostics: ${warnings.join(' | ')}`,
    );
  }

  const sharedCorpus = [
    ...fetchedSnippets.map((f) => f.excerpt),
    mcpContextText,
  ].join(' ');

  const scoredOptions = input.options.slice(0, 6).map((label) => {
    const id = slugifyId(label);
    const corpus = `${optionCorpus.get(label) ?? ''} ${sharedCorpus}`;
    const scores: Record<string, number> = {};
    let weightedSum = 0;

    for (const crit of criteria) {
      const score = extractEvidenceScore(corpus, `${label} ${crit.label}`, 4);
      scores[crit.id] = score;
      weightedSum += score * crit.weight;
    }

    const xCrit = criteria[0];
    const yCrit = criteria[1] ?? criteria[0];
    const xVal = Math.max(12, Math.min(88, Math.round((scores[xCrit.id] ?? 5) * 9.5)));
    const yVal = Math.max(12, Math.min(88, Math.round((scores[yCrit.id] ?? 5) * 9.5)));

    return {
      id,
      label,
      scores,
      weightedScore: Number(weightedSum.toFixed(2)),
      x: xVal,
      y: yVal,
      excerpt: corpus.trim().slice(0, 140),
    };
  });

  scoredOptions.sort((a, b) => b.weightedScore - a.weightedScore);
  const winner = scoredOptions[0];

  const nodes: SceneNode[] = scoredOptions.map((opt) => ({
    id: opt.id,
    label: opt.label,
    subtitle: `Score ${opt.weightedScore.toFixed(1)} · ${retrievedSources.length} sources`,
    kind: 'option',
    status: opt.id === winner.id ? 'active' : 'normal',
    meta: {
      weightedScore: opt.weightedScore,
      x: opt.x,
      y: opt.y,
    },
  }));

  const update: CanvasUpdate = {
    action: 'switch_surface',
    surface: 'decision',
    reason: `Grounded research decision matrix for "${input.topic}" (${retrievedSources.length} web citations, ${mcpServers.length} MCP servers)`,
    payload: {
      nodes,
      edges: [],
      focusIds: [winner.id],
      config: {
        topic: input.topic,
        xAxisLabel: criteria[0]?.label ?? 'Impact',
        yAxisLabel: criteria[1]?.label ?? 'Effort Fit',
        criteria,
        options: scoredOptions,
        sources: retrievedSources.slice(0, 8).map((s) => ({
          title: s.title ?? s.url,
          url: s.url,
          snippet: s.snippet ?? '',
        })),
        mcpServers: mcpServers.map((s: McpManagedServerView) => ({ name: s.name, state: s.status.state })),
      },
    },
  };

  return {
    topic: input.topic,
    optionCount: scoredOptions.length,
    sourceCount: retrievedSources.length,
    mcpServerCount: mcpServers.length,
    winnerId: winner.id,
    winnerLabel: winner.label,
    warnings,
    update,
  };
}
