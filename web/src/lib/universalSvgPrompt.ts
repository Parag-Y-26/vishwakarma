export interface UniversalSvgMessageInput {
  preparedImageDataUrl: string;
  imageMode: 'diagram' | 'photo';
  model: string;
  /** Optional partial SVG from a previous take when auto-continuing past token limits. */
  partialSvg?: string;
  /** 1-indexed take counter for multi-take continuation. */
  takeIndex?: number;
}

export interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

const BAIDU_UNLIMITED_SVG_PATTERN = /(^|\/)unlimited[-_]?svg(\b|$)/i;

/**
 * Detects whether the target model is the fine-tuned `baidu/Unlimited-SVG` checkpoint
 * (which expects the minimal `<image> SVG:` trigger) vs. a general-purpose VLM/LLM.
 */
export function isBaiduUnlimitedSvgModel(model: string): boolean {
  return BAIDU_UNLIMITED_SVG_PATTERN.test(model.trim());
}

/**
 * Trims a truncated streaming SVG back to the last complete XML element boundary (`>`)
 * so multi-take continuation stitches cleanly without broken attributes or mid-number cuts.
 */
export function trimToLastCompleteSvgElement(rawPartial: string): string {
  const startIdx = rawPartial.search(/<svg\b/i);
  if (startIdx < 0) return '';
  const slice = rawPartial.slice(startIdx).replace(/<\/svg>\s*$/i, '');
  const lastClose = slice.lastIndexOf('>');
  if (lastClose < 0) return '';
  return slice.slice(0, lastClose + 1);
}

/**
 * Builds the system + user (+ optional assistant continuation) messages that allow ANY
 * OpenAI-compatible vision model to replicate `baidu/Unlimited-SVG`'s 2048x2048 layered,
 * back-to-front pure-SVG vectorization and multi-take continuation workflow.
 */
export function buildUniversalSvgMessages(
  input: UniversalSvgMessageInput,
): OpenAiChatMessage[] {
  const { preparedImageDataUrl, imageMode, model, partialSvg, takeIndex = 1 } = input;
  const trimmedPartial = partialSvg ? trimToLastCompleteSvgElement(partialSvg) : '';

  if (isBaiduUnlimitedSvgModel(model)) {
    const messages: OpenAiChatMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: preparedImageDataUrl } },
          { type: 'text', text: '<image> SVG:' },
        ],
      },
    ];
    if (trimmedPartial.length > 0) {
      messages.push({ role: 'assistant', content: trimmedPartial });
    }
    return messages;
  }

  const modeGuidance =
    imageMode === 'diagram'
      ? 'Preserve exact geometry, sharp orthogonal/curved connectors, crisp shapes, and readable `<text>` labels. Prioritize structural accuracy over decorative shading.'
      : 'Decompose lighting, shadows, silhouettes, and color blocks into layered painterly `<path>` shapes using smooth cubic Bézier (`C`/`S`) curves and `<linearGradient>`/`<radialGradient>` fills.';

  const systemPrompt = [
    'You are a precision Image-to-SVG Vectorizer operating on a canonical 2048×2048 canvas.',
    'The input image has been aspect-ratio-fitted and centered onto a 2048×2048 rgb(127,127,127) canvas.',
    'Output ONLY valid, self-contained pure SVG markup starting with `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2048 2048">` and ending with `</svg>`. No markdown fences or prose.',
    'Rules:',
    '1. Coordinate fidelity: Map every visible feature directly to its 0..2048 pixel coordinates. Round coordinates to integers (zero trailing decimals) to maximize detail per token.',
    '2. Back-to-front painter order: Group elements into semantic `<g id="...">` layers (`layer-background`, `layer-structure`, `layer-midground`, `layer-foreground`, `layer-details`, `layer-text`).',
    '3. Compact vector math: Prefer `<rect>`, `<circle>`, `<ellipse>`, `<polygon>`, and compact cubic Bézier `<path d="M...C...Z"/>` commands. Never emit `<script>`, `<foreignObject>`, `<iframe>`, or external image URLs.',
    `4. Style target: ${modeGuidance}`,
  ].join('\n');

  const messages: OpenAiChatMessage[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: preparedImageDataUrl } },
        {
          type: 'text',
          text:
            trimmedPartial.length > 0
              ? `Continue redrawing this 2048×2048 image as structured pure SVG (take ${takeIndex}). Resume immediately after the last element of the partial SVG below—do NOT repeat `<svg>` or already-drawn layers—and finish cleanly with \`</svg>\`.`
              : 'Redraw this 2048×2048 image as a structured, multi-layer editable pure SVG.',
        },
      ],
    },
  ];

  if (trimmedPartial.length > 0) {
    const contextTail =
      trimmedPartial.length > 12_000
        ? `<!-- earlier layers omitted -->\n${trimmedPartial.slice(-12_000)}`
        : trimmedPartial;
    messages.push({ role: 'assistant', content: contextTail });
  }

  return messages;
}
