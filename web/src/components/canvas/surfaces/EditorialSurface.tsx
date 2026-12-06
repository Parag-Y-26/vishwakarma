'use client';

import { max, scaleBand, scaleLinear } from 'd3';
import type { EditorialLayoutResult } from '@/engine/surfaces/editorialEngine';

export interface EditorialSvgProps {
  layout: EditorialLayoutResult;
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

/**
 * Pure-SVG Editorial canvas rendering Pretext-wrapped prose (`layoutNextLine` around an
 * embedded D3 SVG chart figure) alongside KaTeX-parsed mathematical callout boxes.
 */
export function EditorialSvgLayer({
  layout,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
}: EditorialSvgProps) {
  const selectedSet = new Set(selectedNodeIds);
  const { diagramBox, bars } = layout;

  const innerLeft = diagramBox.x + 14;
  const innerTop = diagramBox.y + 34;
  const innerWidth = diagramBox.width - 28;
  const innerHeight = diagramBox.height - 62;

  const xBand = scaleBand<string>()
    .domain(bars.map((b) => b.id))
    .range([innerLeft, innerLeft + innerWidth])
    .padding(0.28);

  const maxBar = Math.max(100, max(bars, (b) => b.value) ?? 100);
  const yScale = scaleLinear().domain([0, maxBar]).range([innerTop + innerHeight, innerTop]);

  return (
    <g data-surface="editorial">
      <rect
        x={0}
        y={0}
        width={layout.width}
        height={layout.height}
        rx={22}
        fill="#FFFFFF"
        stroke="#713600"
        strokeOpacity={0.2}
        strokeWidth={1.4}
      />

      <text
        x={32}
        y={42}
        fill="#38240D"
        fontSize={18}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {layout.title}
      </text>
      <line x1={32} y1={56} x2={layout.width - 32} y2={56} stroke="#713600" strokeOpacity={0.18} />

      {/* Embedded Right-Floated D3 Quantitative Diagram Obstacle */}
      <g>
        <rect
          x={diagramBox.x}
          y={diagramBox.y}
          width={diagramBox.width}
          height={diagramBox.height}
          rx={16}
          fill="#FDFBD4"
          stroke="#713600"
          strokeWidth={1.3}
          strokeOpacity={0.45}
        />
        <text
          x={diagramBox.x + 14}
          y={diagramBox.y + 20}
          fill="#38240D"
          fontSize={11}
          fontWeight={600}
          fontFamily="JetBrains Mono, ui-monospace, monospace"
        >
          Live Telemetry Figure
        </text>

        <line
          x1={innerLeft}
          y1={innerTop + innerHeight}
          x2={innerLeft + innerWidth}
          y2={innerTop + innerHeight}
          stroke="#713600"
          strokeOpacity={0.35}
        />

        {bars.map((bar) => {
          const bx = xBand(bar.id) ?? innerLeft;
          const bw = xBand.bandwidth();
          const by = yScale(bar.value);
          const bh = Math.max(4, innerTop + innerHeight - by);
          const isLinked =
            bar.linkedNodeId !== undefined &&
            (selectedSet.has(bar.linkedNodeId) || hoveredNodeId === bar.linkedNodeId);

          return (
            <g
              key={bar.id}
              style={{ cursor: bar.linkedNodeId ? 'pointer' : 'default' }}
              onMouseEnter={() => bar.linkedNodeId && onHoverNode(bar.linkedNodeId)}
              onMouseLeave={() => bar.linkedNodeId && onHoverNode(null)}
              onClick={(e) => {
                if (!bar.linkedNodeId) return;
                e.stopPropagation();
                onSelectNode(bar.linkedNodeId, e.shiftKey || e.metaKey || e.ctrlKey);
              }}
            >
              <rect
                x={bx}
                y={by}
                width={bw}
                height={bh}
                rx={4}
                fill={isLinked || bar.value >= 80 ? '#C05800' : '#713600'}
                fillOpacity={isLinked ? 1 : 0.85}
              />
              <text
                x={bx + bw / 2}
                y={innerTop + innerHeight + 13}
                textAnchor="middle"
                fill="#713600"
                fontSize={9}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {bar.label.slice(0, 7)}
              </text>
            </g>
          );
        })}
      </g>

      {/* Pretext layoutNextLine wrapped prose blocks + pure-SVG KaTeX math boxes */}
      {layout.blocks.map((block) => {
        const linked =
          block.linkedNodeId !== undefined &&
          (selectedSet.has(block.linkedNodeId) || hoveredNodeId === block.linkedNodeId);

        return (
          <g
            key={block.id}
            style={{ cursor: block.linkedNodeId ? 'pointer' : 'default' }}
            onMouseEnter={() => block.linkedNodeId && onHoverNode(block.linkedNodeId)}
            onMouseLeave={() => block.linkedNodeId && onHoverNode(null)}
            onClick={(e) => {
              if (!block.linkedNodeId) return;
              e.stopPropagation();
              onSelectNode(block.linkedNodeId, e.shiftKey || e.metaKey || e.ctrlKey);
            }}
          >
            <text
              x={32}
              y={block.headingY}
              fill={linked ? '#C05800' : '#38240D'}
              fontSize={14.5}
              fontWeight={700}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {block.heading}
            </text>

            {block.lines.map((line, lIdx) => (
              <text
                key={`${block.id}-l-${lIdx}`}
                x={line.x}
                y={line.y}
                fill="#38240D"
                fontSize={13.5}
                fontFamily="Inter, system-ui, sans-serif"
              >
                {line.text}
              </text>
            ))}

            {block.equation && (
              <g>
                <rect
                  x={32}
                  y={block.equation.y}
                  width={layout.width - 64}
                  height={48}
                  rx={12}
                  fill="#F4EFE4"
                  stroke="#C05800"
                  strokeOpacity={0.35}
                />
                {block.equation.render.numerator && block.equation.render.denominator ? (
                  <g>
                    <text
                      x={layout.width / 2}
                      y={block.equation.y + 18}
                      textAnchor="middle"
                      fill="#38240D"
                      fontSize={12}
                      fontWeight={600}
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {block.equation.render.numerator}
                    </text>
                    <line
                      x1={layout.width / 2 - 48}
                      y1={block.equation.y + 24}
                      x2={layout.width / 2 + 48}
                      y2={block.equation.y + 24}
                      stroke="#713600"
                      strokeWidth={1.3}
                    />
                    <text
                      x={layout.width / 2}
                      y={block.equation.y + 39}
                      textAnchor="middle"
                      fill="#38240D"
                      fontSize={12}
                      fontWeight={600}
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {block.equation.render.denominator}
                    </text>
                  </g>
                ) : (
                  <text
                    x={layout.width / 2}
                    y={block.equation.y + 29}
                    textAnchor="middle"
                    fill="#38240D"
                    fontSize={14}
                    fontWeight={600}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                  >
                    {block.equation.render.displayText}
                  </text>
                )}
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
