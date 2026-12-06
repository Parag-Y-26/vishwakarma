'use client';

import type {
  WireframeLayoutVariant,
  WireframeSceneResult,
  WireframeViewport,
} from '@/engine/surfaces/wireframeEngine';

export interface WireframeSvgProps {
  scene: WireframeSceneResult;
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

export interface WireframeHudProps {
  viewport: WireframeViewport;
  variant: WireframeLayoutVariant;
  onChangeViewport: (viewport: WireframeViewport) => void;
  onChangeVariant: (variant: WireframeLayoutVariant) => void;
}

/**
 * Pure-SVG low-fidelity sketchy UI wireframe backed by deterministic `roughjs` path generation.
 */
export function WireframeSvgLayer({
  scene,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
}: WireframeSvgProps) {
  const selectedSet = new Set(selectedNodeIds);

  return (
    <g data-surface="wireframe">
      <text
        x={0}
        y={-18}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {scene.title}
      </text>

      {/* White Cream Frame Backing */}
      <rect
        x={0}
        y={0}
        width={scene.frameWidth}
        height={scene.frameHeight}
        rx={12}
        fill="#FFFFFF"
      />

      {/* Sketchy outer device frame via roughjs */}
      {scene.framePaths.map((p, idx) => (
        <path
          key={`wf-frame-${idx}`}
          d={p.d}
          fill={p.fill ?? 'none'}
          stroke={p.stroke}
          strokeWidth={p.strokeWidth}
          strokeLinecap="round"
        />
      ))}

      {/* Browser / Phone top chrome dots & divider */}
      <circle cx={18} cy={21} r={4.5} fill="#C05800" />
      <circle cx={34} cy={21} r={4.5} fill="#713600" fillOpacity={0.55} />
      <circle cx={50} cy={21} r={4.5} fill="#38240D" fillOpacity={0.35} />
      <text
        x={scene.frameWidth / 2}
        y={25}
        textAnchor="middle"
        fill="#713600"
        fontSize={10.5}
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        {`${scene.viewport.toUpperCase()} · ${scene.layoutVariant.toUpperCase()}`}
      </text>

      {scene.dividerPaths.map((p, idx) => (
        <path
          key={`wf-div-${idx}`}
          d={p.d}
          fill="none"
          stroke={p.stroke}
          strokeWidth={p.strokeWidth}
        />
      ))}

      {/* Sketchy UI Region Blocks */}
      {scene.blocks.map((block) => {
        const linked = block.linkedNodeId;
        const active = linked ? selectedSet.has(linked) || hoveredNodeId === linked : false;

        return (
          <g
            key={block.id}
            style={{ cursor: linked ? 'pointer' : 'default', userSelect: 'none' }}
            onMouseEnter={() => linked && onHoverNode(linked)}
            onMouseLeave={() => linked && onHoverNode(null)}
            onClick={(e) => {
              if (!linked) return;
              e.stopPropagation();
              onSelectNode(linked, e.shiftKey || e.metaKey || e.ctrlKey);
            }}
          >
            {active && (
              <rect
                x={block.x - 4}
                y={block.y - 4}
                width={block.width + 8}
                height={block.height + 8}
                rx={8}
                fill="rgba(192, 88, 0, 0.09)"
                stroke="#C05800"
                strokeWidth={1.6}
              />
            )}

            {block.strokePaths.map((p, idx) => (
              <path
                key={`${block.id}-p-${idx}`}
                d={p.d}
                fill={p.fill ?? 'none'}
                stroke={active ? '#C05800' : p.stroke}
                strokeWidth={p.strokeWidth}
                strokeLinecap="round"
              />
            ))}

            <text
              x={block.x + 12}
              y={block.y + 22}
              fill="#38240D"
              fontSize={12.5}
              fontWeight={600}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {block.label.slice(0, 30)}
            </text>
            <text
              x={block.x + 12}
              y={block.y + 39}
              fill="#713600"
              fontSize={10}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {`[${block.role}]`}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/**
 * Clickable viewport (`Desktop`/`Mobile`) and layout swap (`Split`/`Stacked`/`Grid`) HUD bar.
 */
export function WireframeHudControls({
  viewport,
  variant,
  onChangeViewport,
  onChangeVariant,
}: WireframeHudProps) {
  return (
    <div
      data-surface-hud="wireframe"
      className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 m3-pill shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.18)',
        backdropFilter: 'blur(8px)',
      }}
    >
      {(['desktop', 'mobile'] as const).map((vp) => (
        <button
          key={vp}
          type="button"
          onClick={() => onChangeViewport(vp)}
          className="px-2.5 py-1 text-[11px] font-medium m3-pill capitalize"
          style={
            viewport === vp
              ? { background: 'var(--espresso)', color: 'var(--cream)' }
              : { background: 'var(--tonal)', color: 'var(--espresso)' }
          }
        >
          {vp}
        </button>
      ))}
      <span className="h-3.5 w-px" style={{ background: 'rgba(113, 54, 0, 0.18)' }} />
      {(['split', 'stacked', 'grid'] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChangeVariant(v)}
          className="px-2.5 py-1 text-[11px] font-medium m3-pill capitalize"
          style={
            variant === v
              ? { background: '#C05800', color: '#FDFBD4' }
              : { background: 'var(--tonal)', color: 'var(--espresso)' }
          }
        >
          {v} Layout
        </button>
      ))}
    </div>
  );
}
