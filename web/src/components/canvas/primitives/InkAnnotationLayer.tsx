'use client';

import { motion } from 'motion/react';
import { measureEdgePill } from '@/engine/pretextMeasurer';
import { resolveAnnotationNotePositions } from '@/engine/spatialOverlap';
import {
  buildFreehandArrowPaths,
  buildFreehandCirclePath,
  buildFreehandUnderlinePath,
} from '@/lib/inkStrokes';
import type { SceneAnnotation, SceneLayout } from '@/types/scene';

const DEFAULT_INK_AMBER = '#C05800';
const MAX_ANNOTATION_NOTE_CHARS = 54;

function isValidBox(box: { x: number; y: number; width: number; height: number } | undefined): boolean {
  return (
    box !== undefined &&
    Number.isFinite(box.x) &&
    Number.isFinite(box.y) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height) &&
    box.width > 0 &&
    box.height > 0
  );
}

function formatAnnotationNote(note: string | undefined): string {
  const trimmed = note?.trim() ?? '';
  if (trimmed.length <= MAX_ANNOTATION_NOTE_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_ANNOTATION_NOTE_CHARS - 1)}…`;
}

export interface InkAnnotationLayerProps {
  annotations: SceneAnnotation[];
  layout: SceneLayout;
}

/**
 * Pure-SVG `perfect-freehand` ink overlay rendering burnt-amber warning circles,
 * sketchy underlines, curved arrows, and Pretext-sized callout pills. Zero `<foreignObject>`.
 */
export function InkAnnotationLayer({ annotations, layout }: InkAnnotationLayerProps) {
  if (annotations.length === 0) {
    return null;
  }

  const resolvedNotePositions = resolveAnnotationNotePositions(annotations, layout);

  return (
    <g data-layer="annotations" data-ink-engine="perfect-freehand" pointerEvents="none" style={{ userSelect: 'none' }}>
      {annotations.map((ann) => {
        const targetBox = layout.nodes[ann.targetId] ?? layout.groups?.[ann.targetId];
        if (!targetBox || !isValidBox(targetBox)) {
          return null;
        }

        const inkColor = ann.color?.trim() ? ann.color.trim() : DEFAULT_INK_AMBER;
        const cx = targetBox.x + targetBox.width / 2;
        const displayNote = formatAnnotationNote(ann.note);
        const pillMeasure = displayNote ? measureEdgePill(displayNote) : null;
        const resolvedNotePos = resolvedNotePositions[ann.id];
        const notePillX = resolvedNotePos ? resolvedNotePos.x : cx;
        const notePillY = resolvedNotePos
          ? resolvedNotePos.y
          : ann.style === 'arrow'
            ? targetBox.y - 34
            : targetBox.y + targetBox.height + 24;

        const circlePath =
          ann.style === 'circle' ? buildFreehandCirclePath(targetBox, ann.id) : null;
        const underlinePath =
          ann.style === 'underline' ? buildFreehandUnderlinePath(targetBox, ann.id) : null;
        const arrowPaths =
          ann.style === 'arrow' ? buildFreehandArrowPaths(targetBox, ann.id) : null;

        return (
          <g key={ann.id} data-annotation-id={ann.id} data-annotation-style={ann.style}>
            {circlePath && (
              <>
                <motion.path
                  d={circlePath}
                  fill={inkColor}
                  fillOpacity={0.18}
                  initial={{ scale: 0.94, opacity: 0 }}
                  animate={{ scale: [1, 1.03, 1], opacity: [0.35, 0.85, 0.35] }}
                  transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }}
                  style={{ transformOrigin: `${cx}px ${targetBox.y + targetBox.height / 2}px` }}
                />
                <motion.path
                  d={circlePath}
                  fill={inkColor}
                  fillOpacity={0.9}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 0.9, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                  style={{ transformOrigin: `${cx}px ${targetBox.y + targetBox.height / 2}px` }}
                />
                <circle
                  cx={targetBox.x + targetBox.width + 7}
                  cy={targetBox.y + 3}
                  r={8.5}
                  fill={inkColor}
                />
                <text
                  x={targetBox.x + targetBox.width + 7}
                  y={targetBox.y + 6.5}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fill="#FDFBD4"
                >
                  !
                </text>
              </>
            )}

            {underlinePath && (
              <motion.path
                d={underlinePath}
                fill={inkColor}
                fillOpacity={0.88}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 0.88, x: 0 }}
                transition={{ duration: 0.28 }}
              />
            )}

            {arrowPaths && (
              <g>
                <motion.path
                  d={arrowPaths.shaftPath}
                  fill={inkColor}
                  fillOpacity={0.88}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.88 }}
                  transition={{ duration: 0.25 }}
                />
                <path d={arrowPaths.headPath} fill={inkColor} fillOpacity={0.94} />
              </g>
            )}

            {displayNote && pillMeasure && (
              <g>
                <rect
                  x={notePillX - pillMeasure.width / 2}
                  y={notePillY - pillMeasure.height / 2}
                  width={pillMeasure.width}
                  height={pillMeasure.height}
                  rx={pillMeasure.height / 2}
                  fill="#FDFBD4"
                  stroke={inkColor}
                  strokeWidth={1.3}
                />
                <text
                  x={notePillX}
                  y={notePillY + 3.4}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={500}
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fill={inkColor}
                  textRendering="geometricPrecision"
                >
                  {displayNote}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

export default InkAnnotationLayer;
