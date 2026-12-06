import katex from 'katex';
import { layoutTextWithObstacles } from '@/engine/pretextMeasurer';
import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asFiniteNumber,
  asRecord,
  asString,
  orderedNodes,
} from './shared';

export interface EditorialSection {
  id: string;
  heading: string;
  body: string;
  latex?: string;
  linkedNodeId?: string;
}

export interface EditorialPositionedLine {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface EditorialEquationRender {
  latex: string;
  displayText: string;
  numerator?: string;
  denominator?: string;
}

export interface EditorialLayoutResult {
  title: string;
  width: number;
  height: number;
  diagramBox: { x: number; y: number; width: number; height: number };
  bars: { id: string; label: string; value: number; linkedNodeId?: string }[];
  blocks: {
    id: string;
    heading: string;
    headingY: number;
    lines: EditorialPositionedLine[];
    equation?: { render: EditorialEquationRender; y: number };
    linkedNodeId?: string;
  }[];
}

const EDITORIAL_BODY_FONT = '400 13.5px Inter, system-ui, sans-serif';
const EDITORIAL_LINE_HEIGHT = 21;

function decodeHtmlEntities(input: string): string {
  return input
    .replaceAll('&minus;', '−')
    .replaceAll('&times;', '×')
    .replaceAll('&middot;', '·')
    .replaceAll('&le;', '≤')
    .replaceAll('&ge;', '≥')
    .replaceAll('&ne;', '≠')
    .replaceAll('&approx;', '≈')
    .replaceAll('&rarr;', '→')
    .replaceAll('&sum;', '∑')
    .replaceAll('&alpha;', 'α')
    .replaceAll('&beta;', 'β')
    .replaceAll('&lambda;', 'λ')
    .replaceAll('&mu;', 'μ')
    .replaceAll('&sigma;', 'σ')
    .replaceAll('&tau;', 'τ')
    .replaceAll('&rho;', 'ρ')
    .replaceAll('&infty;', '∞')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function stripTagsToMathText(mathml: string): string {
  const withoutAnnotation = mathml.replace(/<annotation[\s\S]*?<\/annotation>/g, '');
  const withScripts = withoutAnnotation
    .replace(/<msup>\s*<m[inop][^>]*>([^<]*)<\/m[inop]>\s*<m[inop][^>]*>([^<]*)<\/m[inop]>\s*<\/msup>/g, '$1^$2')
    .replace(/<msub>\s*<m[inop][^>]*>([^<]*)<\/m[inop]>\s*<m[inop][^>]*>([^<]*)<\/m[inop]>\s*<\/msub>/g, '$1_$2');
  return decodeHtmlEntities(withScripts.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

/**
 * Parses LaTeX via `katex` MathML output into a pure-SVG friendly structure
 * (stacked fraction numerator/denominator when present + crisp normalized glyphs).
 */
export function parseLatexForSvg(latex: string): EditorialEquationRender {
  const trimmed = latex.trim();
  if (!trimmed) {
    return { latex: '', displayText: '' };
  }

  try {
    const mathml = katex.renderToString(trimmed, {
      output: 'mathml',
      throwOnError: false,
      displayMode: true,
    });

    const mfracMatch = /<mfrac>\s*(<mrow>[\s\S]*?<\/mrow>|<m[a-z]+>[^<]*<\/m[a-z]+>)\s*(<mrow>[\s\S]*?<\/mrow>|<m[a-z]+>[^<]*<\/m[a-z]+>)\s*<\/mfrac>/.exec(mathml);
    if (mfracMatch) {
      const numerator = stripTagsToMathText(mfracMatch[1]);
      const denominator = stripTagsToMathText(mfracMatch[2]);
      const displayText = stripTagsToMathText(mathml);
      if (numerator && denominator) {
        return { latex: trimmed, displayText, numerator, denominator };
      }
    }

    return {
      latex: trimmed,
      displayText: stripTagsToMathText(mathml) || trimmed,
    };
  } catch {
    return { latex: trimmed, displayText: trimmed };
  }
}

/**
 * Computes pure `@chenglou/pretext` `layoutNextLine` prose wrapping around an inline
 * floated SVG chart obstacle plus rendered KaTeX equations.
 */
export function buildEditorialLayout(snapshot: SceneSnapshot): EditorialLayoutResult {
  const config = asRecord(snapshot.payload?.config);
  const nodes = orderedNodes(snapshot);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Interactive Technical Monograph';

  const rawSections = asArray(config?.sections);
  const sections: EditorialSection[] = [];

  for (let i = 0; i < rawSections.length; i += 1) {
    const sec = asRecord(rawSections[i]);
    if (!sec) continue;
    const heading = asString(sec.heading) || asString(sec.title) || `Section ${i + 1}`;
    const body = asString(sec.body) || asString(sec.text) || '';
    const latex = asString(sec.latex) || asString(sec.equation) || undefined;
    const linkedNodeId = asString(sec.nodeId) || undefined;
    if (body || latex) {
      sections.push({
        id: asString(sec.id, `sec-${i + 1}`),
        heading,
        body,
        ...(latex ? { latex } : {}),
        ...(linkedNodeId ? { linkedNodeId } : {}),
      });
    }
  }

  if (sections.length === 0) {
    sections.push({
      id: 'sec-overview',
      heading: 'System Flow & Queueing Bound',
      body:
        nodes.length > 0
          ? `This walkthrough decomposes ${nodes.map((n) => n.label).join(', ')} while wrapping prose cleanly around the right-hand utilization profile via @chenglou/pretext line-by-line obstacle negotiation.`
          : 'Structured editorial prose flows dynamically around the live inline SVG figure via @chenglou/pretext layoutNextLine without touching DOM or HTML foreignObject.',
      latex: asString(config?.latex, 'U = \\frac{\\lambda}{\\mu \\cdot c} \\le 0.85'),
      linkedNodeId: nodes[0]?.id,
    });

    for (const node of nodes.slice(0, 4)) {
      sections.push({
        id: `sec-${node.id}`,
        heading: node.label,
        body: `${node.label}${node.subtitle ? ` (${node.subtitle})` : ''} operates as a ${node.kind} stage in "${node.status}" status within this architecture.`,
        linkedNodeId: node.id,
      });
    }
  }

  const rawSeries = asArray(config?.series);
  const bars =
    rawSeries.length > 0
      ? rawSeries.flatMap((entry, idx) => {
          const item = asRecord(entry);
          if (!item) return [];
          return [{
            id: asString(item.id, `bar-${idx + 1}`),
            label: asString(item.label, `M${idx + 1}`),
            value: Math.max(0, asFiniteNumber(item.value, 50)),
            linkedNodeId: asString(item.nodeId) || undefined,
          }];
        })
      : (nodes.length > 0
          ? nodes.slice(0, 6).map((n, idx) => ({
              id: n.id,
              label: n.label.slice(0, 12),
              value: n.status === 'warning' ? 92 : n.status === 'active' ? 76 : 42 + ((idx * 17) % 38),
              linkedNodeId: n.id,
            }))
          : [
              { id: 'ingress', label: 'Ingress', value: 64 },
              { id: 'compute', label: 'Compute', value: 82 },
              { id: 'storage', label: 'Storage', value: 48 },
            ]);

  const width = 760;
  const paddingX = 32;
  const contentWidth = width - paddingX * 2;
  const diagramBox = {
    x: width - paddingX - 252,
    y: 78,
    width: 252,
    height: 196,
  };
  const obstacleGap = 24;

  let cursorY = 82;
  const blocks: EditorialLayoutResult['blocks'] = [];

  for (const sec of sections) {
    const headingY = cursorY;
    cursorY += 24;

    const bodyStartY = cursorY;
    const measuredLines = layoutTextWithObstacles(sec.body || ' ', {
      font: EDITORIAL_BODY_FONT,
      lineHeight: EDITORIAL_LINE_HEIGHT,
      getLineWidth: (_lineIndex, relY) => {
        const lineY = bodyStartY + relY;
        const overlapsDiagram =
          lineY + EDITORIAL_LINE_HEIGHT > diagramBox.y - 6 &&
          lineY < diagramBox.y + diagramBox.height + 10;
        return overlapsDiagram
          ? Math.max(160, diagramBox.x - paddingX - obstacleGap)
          : contentWidth;
      },
    });

    const lines: EditorialPositionedLine[] = measuredLines.map((ml, idx) => ({
      text: ml.text,
      x: paddingX,
      y: bodyStartY + idx * EDITORIAL_LINE_HEIGHT,
      width: ml.width,
    }));
    cursorY = bodyStartY + measuredLines.length * EDITORIAL_LINE_HEIGHT;

    let equationBlock: { render: EditorialEquationRender; y: number } | undefined;
    if (sec.latex) {
      cursorY += 8;
      equationBlock = {
        render: parseLatexForSvg(sec.latex),
        y: cursorY,
      };
      cursorY += 56;
    }

    cursorY += 16;
    blocks.push({
      id: sec.id,
      heading: sec.heading,
      headingY,
      lines,
      ...(equationBlock ? { equation: equationBlock } : {}),
      ...(sec.linkedNodeId ? { linkedNodeId: sec.linkedNodeId } : {}),
    });
  }

  const totalHeight = Math.max(cursorY + 24, diagramBox.y + diagramBox.height + 36);

  return {
    title,
    width,
    height: totalHeight,
    diagramBox,
    bars,
    blocks,
  };
}
