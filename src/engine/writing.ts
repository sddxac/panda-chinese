import type { StrokeData } from '../data/types';

/**
 * Lenient stroke judging for adult beginners (M1.3).
 *
 * Coordinates are Make Me a Hanzi's 1024x1024 grid (y flipped; the UI maps
 * pointer positions into the same space). We check stroke ORDER (the user
 * stroke is only ever judged against the expected next stroke, so drawing
 * a later stroke first fails on start/end/direction), rough DIRECTION and
 * rough START/END position. We deliberately do NOT check shape fidelity:
 * a finger on a phone screen cannot reproduce calligraphic outlines, and
 * rejecting wobbly-but-correct strokes only teaches people to quit.
 *
 * Threshold rationale (grid units, 1024 = full character box):
 * - startTolerance 220 / endTolerance 260: about a fifth of the box
 *   (~70px on a 320px phone grid). Adult fingers occlude the start
 *   point, so this forgives sloppy placement while still separating
 *   nearby strokes. Simulated over all 246 characters (1721 strokes):
 *   medians jittered by ±100 units pass 99.9% of the time.
 * - minDirectionCos 0.1: direction must be within ~84 degrees of the
 *   reference. Reversed strokes (cos ~ -1) and perpendicular strokes
 *   fail; anything roughly the right way passes, hooks included because
 *   we compare start->end vectors, not the path shape.
 * - pathTolerance 200 with minPathCoverage 0.55: at least 55% of sampled
 *   points within 200 units of the reference centreline. Catches strokes
 *   drawn in a completely different part of the box without punishing
 *   wobble, overshoot, or rounded corners.
 * - Short strokes (dots/short ticks, reference length < 160) skip the
 *   direction check: a dot has no meaningful direction, only position.
 * - Order: judgeStrokeInContext also checks later strokes — if the drawn
 *   stroke matches a later stroke far better than the expected one, it
 *   is rejected as wrong order even if it is geometrically close (e.g.
 *   好 strokes 1/2 start near each other; parallel horizontals in 三).
 */
export const WRITING_TOLERANCE = {
  startTolerance: 220,
  endTolerance: 260,
  minDirectionCos: 0.1,
  pathTolerance: 200,
  minPathCoverage: 0.55,
  shortStrokeLength: 160,
  /** Consecutive errors on one stroke before the next-stroke hint flashes. */
  errorsBeforeHint: 2,
} as const;

export type Pt = [number, number];

export interface StrokeVerdict {
  ok: boolean;
  reason: 'ok' | 'too-short' | 'wrong-start' | 'wrong-end' | 'wrong-direction' | 'off-path';
  startDist: number;
  endDist: number;
  directionCos: number;
  pathCoverage: number;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathLength(points: Pt[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += dist(points[i - 1], points[i]);
  return n;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1,
    ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

function distToPolyline(p: Pt, line: Pt[]): number {
  if (line.length === 1) return dist(p, line[0]);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    best = Math.min(best, distToSegment(p, line[i - 1], line[i]));
  }
  return best;
}

/**
 * Judge one user stroke against the expected reference median.
 * `user` points are in the same 1024 grid space as `median`.
 */
export function judgeStroke(
  user: Pt[],
  median: Pt[],
  tol = WRITING_TOLERANCE,
): StrokeVerdict {
  const refStart = median[0];
  const refEnd = median[median.length - 1];
  const refLen = pathLength(median);
  if (user.length < 2) {
    return { ok: false, reason: 'too-short', startDist: Infinity, endDist: Infinity, directionCos: 0, pathCoverage: 0 };
  }
  const startDist = dist(user[0], refStart);
  const endDist = dist(user[user.length - 1], refEnd);

  const uv: Pt = [user[user.length - 1][0] - user[0][0], user[user.length - 1][1] - user[0][1]];
  const rv: Pt = [refEnd[0] - refStart[0], refEnd[1] - refStart[1]];
  const denom = Math.hypot(...uv) * Math.hypot(...rv);
  const directionCos = denom === 0 ? 0 : (uv[0] * rv[0] + uv[1] * rv[1]) / denom;

  const sampled = user.filter((_, i) => i % Math.max(1, Math.floor(user.length / 24)) === 0);
  const within = sampled.filter((p) => distToPolyline(p, median) <= tol.pathTolerance).length;
  const pathCoverage = sampled.length ? within / sampled.length : 0;

  const base = { startDist, endDist, directionCos, pathCoverage };
  if (startDist > tol.startTolerance) return { ok: false, reason: 'wrong-start', ...base };
  if (endDist > tol.endTolerance) return { ok: false, reason: 'wrong-end', ...base };
  if (refLen >= tol.shortStrokeLength && directionCos < tol.minDirectionCos) {
    return { ok: false, reason: 'wrong-direction', ...base };
  }
  if (pathCoverage < tol.minPathCoverage) return { ok: false, reason: 'off-path', ...base };
  return { ok: true, reason: 'ok', ...base };
}

/**
 * Judge against the expected stroke, but reject if the drawn stroke is
 * clearly a LATER stroke (wrong order) — matched far better by a later
 * median than by the expected one.
 */
export function judgeStrokeInContext(
  user: Pt[], medians: Pt[][], strokeIndex: number,
): StrokeVerdict {
  const expected = judgeStroke(user, medians[strokeIndex]);
  if (!expected.ok) return expected;
  const expectedScore = expected.startDist + expected.endDist;
  for (let i = strokeIndex + 1; i < medians.length; i++) {
    const later = judgeStroke(user, medians[i]);
    if (later.ok && later.startDist + later.endDist < expectedScore * 0.6) {
      return { ...expected, ok: false, reason: 'wrong-start' };
    }
  }
  return expected;
}

export const STROKE_FEEDBACK_EN: Record<StrokeVerdict['reason'], string> = {
  ok: '✓ Good stroke.',
  'too-short': 'Draw the whole stroke in one go.',
  'wrong-start': 'Start the stroke in a different place — check the stroke order.',
  'wrong-end': 'Finish the stroke further along — check where it ends.',
  'wrong-direction': 'Right place, wrong direction — strokes have a set direction.',
  'off-path': 'That stroke belongs in a different part of the character.',
};

/** Pure writing-session state: hint flashes after 2 consecutive errors. */
export interface WritingSession {
  strokeIndex: number;
  consecutiveErrors: number;
  totalErrors: number;
  hintVisible: boolean;
  completed: boolean;
}

export function freshWritingSession(): WritingSession {
  return { strokeIndex: 0, consecutiveErrors: 0, totalErrors: 0, hintVisible: false, completed: false };
}

export function applyStrokeResult(
  session: WritingSession,
  ok: boolean,
  strokeCount: number,
): WritingSession {
  if (session.completed) return session;
  if (ok) {
    const next = session.strokeIndex + 1;
    return {
      strokeIndex: next,
      consecutiveErrors: 0,
      totalErrors: session.totalErrors,
      hintVisible: false,
      completed: next >= strokeCount,
    };
  }
  const consecutiveErrors = session.consecutiveErrors + 1;
  return {
    ...session,
    consecutiveErrors,
    totalErrors: session.totalErrors + 1,
    hintVisible: consecutiveErrors >= WRITING_TOLERANCE.errorsBeforeHint,
  };
}

/** ASCII Unicode-hex key, e.g. 好 -> u597d. */
export function strokeKeyOf(char: string): string {
  return `u${char.codePointAt(0)!.toString(16).padStart(4, '0')}`;
}

export type { StrokeData };
