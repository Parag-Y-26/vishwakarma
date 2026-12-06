'use client';

import { useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Eraser, PenTool } from 'lucide-react';
import {
  buildWhiteboardFreehandPath,
  type WhiteboardInkStroke,
  type WhiteboardSceneResult,
} from '@/engine/surfaces/whiteboardEngine';
import { InkAnnotationLayer } from '@/components/canvas/primitives/InkAnnotationLayer';
import type { SceneAnnotation, SceneLayout } from '@/types/scene';

export interface WhiteboardSvgProps {
  scene: WhiteboardSceneResult;
  annotations: SceneAnnotation[];
  layout: SceneLayout;
  strokes: WhiteboardInkStroke[];
  drawMode: boolean;
  inkColor: string;
  activeStepIndex: number;
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
  onAddStroke: (stroke: WhiteboardInkStroke) => void;
}

export interface WhiteboardHudProps {
  scene: WhiteboardSceneResult;
  activeStepIndex: number;
  drawMode: boolean;
  inkColor: string;
  strokeCount: number;
  onChangeStep: (index: number) => void;
  onToggleDrawMode: () => void;
  onChangeInkColor: (color: string) => void;
  onClearStrokes: () => void;
}

/**
 * Pure-SVG Interactive Tutor Whiteboard combining `roughjs` concept containers,
 * `InkAnnotationLayer` callouts, and live `perfect-freehand` pointer ink drawing.
 */
export function WhiteboardSvgLayer({
  scene,
  annotations,
  strokes,
  drawMode,
  inkColor,
  activeStepIndex,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
  onAddStroke,
}: WhiteboardSvgProps) {
  const [draftPoints, setDraftPoints] = useState<[number, number, number][]>([]);
  const selectedSet = new Set(selectedNodeIds);
  const currentStep = scene.steps[activeStepIndex];

  const cardLayout: SceneLayout = {
    nodes: Object.fromEntries(
      scene.cards.map((c) => [c.id, { id: c.id, x: c.x, y: c.y, width: c.width, height: c.height }]),
    ),
    edges: [],
    groups: {},
  };

  const toLocalPoint = (e: PointerEvent<SVGRectElement>): [number, number, number] => {
    const ctm = e.currentTarget.getScreenCTM();
    if (ctm) {
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      return [pt.x, pt.y, e.pressure > 0 ? e.pressure : 0.55];
    }
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top, 0.55];
  };

  const handlePointerDown = (e: PointerEvent<SVGRectElement>) => {
    if (!drawMode || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftPoints([toLocalPoint(e)]);
  };

  const handlePointerMove = (e: PointerEvent<SVGRectElement>) => {
    if (!drawMode || draftPoints.length === 0) return;
    e.stopPropagation();
    setDraftPoints((prev) => [...prev, toLocalPoint(e)]);
  };

  const finishStroke = () => {
    if (draftPoints.length >= 2) {
      onAddStroke({
        id: `wb-stroke-${Date.now()}-${strokes.length}`,
        color: inkColor,
        points: draftPoints,
      });
    }
    setDraftPoints([]);
  };

  return (
    <g data-surface="whiteboard">
      <rect
        x={0}
        y={0}
        width={scene.width}
        height={scene.height}
        rx={20}
        fill="#FFFFFF"
        fillOpacity={0.86}
        stroke="#713600"
        strokeOpacity={0.18}
      />

      <text
        x={28}
        y={34}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {scene.title}
      </text>
      {currentStep && (
        <text
          x={28}
          y={54}
          fill="#C05800"
          fontSize={12}
          fontWeight={600}
          fontFamily="Inter, system-ui, sans-serif"
        >
          {`${currentStep.title}: ${currentStep.callout.slice(0, 72)}`}
        </text>
      )}

      {/* Sketchy Concept Cards (roughjs) */}
      {scene.cards.map((card) => {
        const isStepFocus = currentStep?.focusNodeId === card.id;
        const active = selectedSet.has(card.id) || hoveredNodeId === card.id || isStepFocus;

        return (
          <g
            key={card.id}
            style={{ cursor: 'pointer', userSelect: 'none' }}
            onMouseEnter={() => onHoverNode(card.id)}
            onMouseLeave={() => onHoverNode(null)}
            onClick={(e) => {
              e.stopPropagation();
              onSelectNode(card.id, e.shiftKey || e.metaKey || e.ctrlKey);
            }}
          >
            {active && (
              <rect
                x={card.x - 5}
                y={card.y - 5}
                width={card.width + 10}
                height={card.height + 10}
                rx={10}
                fill="rgba(192, 88, 0, 0.08)"
                stroke="#C05800"
                strokeWidth={1.6}
                strokeDasharray="6 4"
              />
            )}
            {card.sketchPaths.map((p, idx) => (
              <path
                key={`${card.id}-s-${idx}`}
                d={p.d}
                fill={p.fill ?? '#FDFBD4'}
                fillOpacity={p.fill ? 0.5 : 0.35}
                stroke={active ? '#C05800' : p.stroke}
                strokeWidth={p.strokeWidth}
                strokeLinecap="round"
              />
            ))}
            <text
              x={card.x + 14}
              y={card.y + 30}
              fill="#38240D"
              fontSize={13.5}
              fontWeight={600}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {card.label.slice(0, 22)}
            </text>
            {card.subtitle && (
              <text
                x={card.x + 14}
                y={card.y + 50}
                fill="#713600"
                fontSize={11}
                fontFamily="Inter, system-ui, sans-serif"
              >
                {card.subtitle.slice(0, 28)}
              </text>
            )}
          </g>
        );
      })}

      {/* Existing perfect-freehand semantic annotations */}
      <InkAnnotationLayer annotations={annotations} layout={cardLayout} />

      {/* Persisted user freehand ink strokes */}
      {strokes.map((stroke) => (
        <path
          key={stroke.id}
          d={buildWhiteboardFreehandPath(stroke.points)}
          fill={stroke.color}
          fillOpacity={0.92}
          pointerEvents="none"
        />
      ))}

      {/* Active in-progress freehand stroke */}
      {draftPoints.length > 0 && (
        <path
          d={buildWhiteboardFreehandPath(draftPoints)}
          fill={inkColor}
          fillOpacity={0.85}
          pointerEvents="none"
        />
      )}

      {/* Draw capture surface when drawMode is enabled (bypassing D3 pan/zoom) */}
      {drawMode && (
        <rect
          data-no-zoom="true"
          x={0}
          y={0}
          width={scene.width}
          height={scene.height}
          fill="transparent"
          style={{ cursor: 'crosshair' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={() => setDraftPoints([])}
        />
      )}
    </g>
  );
}

/**
 * Step-by-step tutor navigation and freehand ink pen controls outside `<svg>`.
 */
export function WhiteboardHudControls({
  scene,
  activeStepIndex,
  drawMode,
  inkColor,
  strokeCount,
  onChangeStep,
  onToggleDrawMode,
  onChangeInkColor,
  onClearStrokes,
}: WhiteboardHudProps) {
  return (
    <div
      data-surface-hud="whiteboard"
      className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-3 py-1.5 m3-pill shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.18)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <button
        type="button"
        onClick={onToggleDrawMode}
        className="px-2.5 py-1 text-xs font-semibold m3-pill inline-flex items-center gap-1"
        style={
          drawMode
            ? { background: '#C05800', color: '#FDFBD4' }
            : { background: 'var(--tonal)', color: 'var(--espresso)' }
        }
      >
        <PenTool className="w-3 h-3" />
        <span>{drawMode ? 'Drawing On' : 'Sketch Ink'}</span>
      </button>

      {drawMode && (
        <>
          <button
            type="button"
            onClick={() => onChangeInkColor('#C05800')}
            aria-label="Amber Ink"
            className="w-5 h-5 rounded-full border-2"
            style={{
              background: '#C05800',
              borderColor: inkColor === '#C05800' ? '#38240D' : 'transparent',
            }}
          />
          <button
            type="button"
            onClick={() => onChangeInkColor('#38240D')}
            aria-label="Espresso Ink"
            className="w-5 h-5 rounded-full border-2"
            style={{
              background: '#38240D',
              borderColor: inkColor === '#38240D' ? '#C05800' : 'transparent',
            }}
          />
        </>
      )}

      {strokeCount > 0 && (
        <button
          type="button"
          onClick={onClearStrokes}
          className="px-2 py-1 text-[11px] font-medium m3-pill inline-flex items-center gap-1"
          style={{ background: 'var(--tonal)', color: 'var(--cocoa)' }}
        >
          <Eraser className="w-3 h-3" />
          <span>Clear Ink</span>
        </button>
      )}

      <span className="h-3.5 w-px mx-0.5" style={{ background: 'rgba(113, 54, 0, 0.18)' }} />

      <button
        type="button"
        disabled={activeStepIndex <= 0}
        onClick={() => onChangeStep(activeStepIndex - 1)}
        className="px-2 py-1 text-[11px] font-medium m3-pill inline-flex items-center disabled:opacity-40"
        style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
      >
        <ChevronLeft className="w-3 h-3" />
      </button>
      <span className="font-mono text-[11px] font-semibold text-cocoa px-1">
        Tutor {activeStepIndex + 1}/{Math.max(1, scene.steps.length)}
      </span>
      <button
        type="button"
        disabled={activeStepIndex >= scene.steps.length - 1}
        onClick={() => onChangeStep(activeStepIndex + 1)}
        className="px-2 py-1 text-[11px] font-medium m3-pill inline-flex items-center disabled:opacity-40"
        style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
      >
        <ChevronRight className="w-3 h-3" />
      </button>
    </div>
  );
}
