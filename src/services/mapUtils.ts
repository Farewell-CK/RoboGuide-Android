import type {
  DeviceTelemetry,
  MapBounds,
  MapTransform,
  SceneTargetRegion
} from '../types/swarm';

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Normalizes raw coordinate entry (`[x, y]` or `{ x, y }`) into a finite `[x, y]` tuple. */
function normalizePoint(raw: unknown): [number, number] | null {
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
    return null;
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const x = Number(obj.x);
    const y = Number(obj.y);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
  }
  return null;
}

/** Extracts an array of `[x, y]` polygon vertices from common region geometry shapes. */
function extractPolygonPoints(reg: Record<string, unknown>): Array<[number, number]> {
  const geom = reg.geometry as Record<string, unknown> | undefined;
  const poly = reg.polygon as Record<string, unknown> | unknown[] | undefined;
  const candidates: unknown[] = [
    reg.points,
    Array.isArray(poly) ? poly : poly?.points,
    geom?.points,
    Array.isArray(geom?.coordinates) ? (geom?.coordinates as unknown[])[0] : undefined,
    reg.vertices,
    reg.footprint,
    reg.boundary
  ];

  for (const candidate of candidates) {
    if (!Array.isArray(candidate) || candidate.length === 0) continue;
    const pts: Array<[number, number]> = [];
    for (const item of candidate) {
      const pt = normalizePoint(item);
      if (pt) pts.push(pt);
    }
    if (pts.length > 0) {
      // Drop explicit duplicate closing vertex if present so vertex count stays clean.
      if (pts.length > 3) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) {
          pts.pop();
        }
      }
      return pts;
    }
  }
  return [];
}

/**
 * Computes the geometric centroid of a 2D polygon using the shoelace area formula,
 * falling back to vertex mean when vertices are fewer than 3 or collinear.
 */
export function computePolygonCentroid(points: Array<[number, number]>): { x: number; y: number } {
  if (!Array.isArray(points) || points.length === 0) {
    return { x: 0, y: 0 };
  }
  if (points.length === 1) {
    return { x: points[0][0], y: points[0][1] };
  }
  if (points.length === 2) {
    return {
      x: (points[0][0] + points[1][0]) / 2,
      y: (points[0][1] + points[1][1]) / 2
    };
  }

  let doubleArea = 0;
  let cxSum = 0;
  let cySum = 0;
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    doubleArea += cross;
    cxSum += (x0 + x1) * cross;
    cySum += (y0 + y1) * cross;
  }

  if (Math.abs(doubleArea) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of points) {
      sx += x;
      sy += y;
    }
    return { x: sx / n, y: sy / n };
  }

  return {
    x: cxSum / (3 * doubleArea),
    y: cySum / (3 * doubleArea)
  };
}

/** Ray-casting point-in-polygon test in world meters. */
export function isPointInPolygon(x: number, y: number, points: Array<[number, number]>): boolean {
  if (!Array.isArray(points) || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersects = (yi > y) !== (yj > y) &&
      x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Finds the named region hit at world coordinates `(x, y)`, with optional touch radius fallback. */
export function findRegionAtPoint(
  x: number,
  y: number,
  regions: SceneTargetRegion[],
  fallbackHitRadiusMeters = 0.75
): SceneTargetRegion | undefined {
  for (const reg of regions) {
    if (!reg.stale && reg.points.length >= 3 && isPointInPolygon(x, y, reg.points)) {
      return reg;
    }
  }
  if (fallbackHitRadiusMeters <= 0) return undefined;

  let closest: SceneTargetRegion | undefined;
  let minDist = fallbackHitRadiusMeters;
  for (const reg of regions) {
    if (reg.stale) continue;
    const d = Math.hypot(x - reg.center.x, y - reg.center.y);
    if (d <= minDist) {
      minDist = d;
      closest = reg;
    }
  }
  return closest;
}

/** Parses `roboguide.world.scene-targets/v0.2` definition JSON into normalized region polygons & centroids. */
export function parseSceneTargetRegions(
  definitionJson: unknown,
  fallbackMapId = '',
  sourceNodeId = ''
): SceneTargetRegion[] {
  if (!definitionJson) return [];
  let def: unknown = definitionJson;
  if (typeof definitionJson === 'string') {
    try {
      def = JSON.parse(definitionJson);
    } catch {
      return [];
    }
  }
  if (!def || typeof def !== 'object') return [];

  const defObj = def as Record<string, unknown>;
  const mapBinding = defObj.map_binding as Record<string, unknown> | undefined;
  const resolvedMapId = String(
    mapBinding?.map_id ?? defObj.map_id ?? defObj.mapId ?? fallbackMapId ?? ''
  ).trim();

  const rawRegions = Array.isArray(def)
    ? def
    : (Array.isArray(defObj.regions) ? defObj.regions : []);

  const parsed: SceneTargetRegion[] = [];
  for (const item of rawRegions) {
    if (!item || typeof item !== 'object') continue;
    const reg = item as Record<string, unknown>;
    const rawName = reg.name ?? reg.label;
    if (typeof rawName !== 'string' || !rawName.trim()) continue;

    const points = extractPolygonPoints(reg);
    let center: { x: number; y: number };
    if (points.length > 0) {
      center = computePolygonCentroid(points);
    } else {
      const explicitCenter = normalizePoint(reg.center ?? reg.pose ?? reg.position);
      if (explicitCenter) {
        center = { x: explicitCenter[0], y: explicitCenter[1] };
      } else if (isFiniteNum(reg.x) && isFiniteNum(reg.y)) {
        center = { x: reg.x, y: reg.y };
      } else {
        center = { x: 0, y: 0 };
      }
    }

    const kindVal = reg.kind ?? reg.category ?? reg.region_type;
    const staleReasonVal = reg.stale_reason ?? reg.staleReason;

    parsed.push({
      annotationId: String(reg.annotation_id ?? reg.annotationId ?? reg.id ?? rawName).trim(),
      name: rawName.trim(),
      mapId: String(reg.map_id ?? reg.mapId ?? resolvedMapId).trim(),
      sourceNodeId: String(reg.source_node_id ?? reg.sourceNodeId ?? sourceNodeId).trim(),
      points,
      center,
      kind: typeof kindVal === 'string' && kindVal.trim() ? kindVal.trim() : undefined,
      stale: Boolean(reg.stale),
      staleReason: typeof staleReasonVal === 'string' && staleReasonVal.trim()
        ? staleReasonVal.trim()
        : undefined
    });
  }
  return parsed;
}

export interface ComputeBoundsOptions {
  paddingMeters?: number;
  minSpanMeters?: number;
  extraPoints?: Array<[number, number] | { x: number; y: number }>;
}

/**
 * Computes world-space bounding box enclosing all regions, device poses, trajectories, and optional points,
 * adding symmetric margin padding so off-center indoor maps fit cleanly without edge clipping.
 */
export function computeMapBounds(
  regions: SceneTargetRegion[] = [],
  devices: DeviceTelemetry[] = [],
  options: ComputeBoundsOptions = {}
): MapBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;

  const includeXY = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    count++;
  };

  for (const reg of regions) {
    if (reg.points && reg.points.length > 0) {
      for (const [x, y] of reg.points) includeXY(x, y);
    } else if (reg.center) {
      includeXY(reg.center.x, reg.center.y);
    }
  }

  for (const dev of devices) {
    if (dev.pose) includeXY(dev.pose.x, dev.pose.y);
    if (Array.isArray(dev.trajectory)) {
      for (const pt of dev.trajectory) includeXY(pt.x, pt.y);
    }
  }

  if (Array.isArray(options.extraPoints)) {
    for (const raw of options.extraPoints) {
      const pt = normalizePoint(raw);
      if (pt) includeXY(pt[0], pt[1]);
    }
  }

  if (count === 0) {
    return { minX: -5, maxX: 5, minY: -5, maxY: 5, width: 10, height: 10 };
  }

  const rawSpanX = maxX - minX;
  const rawSpanY = maxY - minY;
  const minSpan = options.minSpanMeters ?? 6.0;

  if (rawSpanX < minSpan) {
    const midX = (minX + maxX) / 2;
    minX = midX - minSpan / 2;
    maxX = midX + minSpan / 2;
  }
  if (rawSpanY < minSpan) {
    const midY = (minY + maxY) / 2;
    minY = midY - minSpan / 2;
    maxY = midY + minSpan / 2;
  }

  const padding = options.paddingMeters ?? Math.max(1.2, Math.min(2.5, Math.max(maxX - minX, maxY - minY) * 0.12));
  minX -= padding;
  maxX += padding;
  minY -= padding;
  maxY += padding;

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(0.1, maxX - minX),
    height: Math.max(0.1, maxY - minY)
  };
}

/** Converts world meters `(wx, wy)` (+X right, +Y up) into canvas logical pixels. */
export function worldToScreen(wx: number, wy: number, view: MapTransform): { x: number; y: number } {
  return {
    x: view.offsetX + wx * view.scale,
    y: view.offsetY - wy * view.scale
  };
}

/** Converts canvas logical pixels `(sx, sy)` back into world meters. */
export function screenToWorld(sx: number, sy: number, view: MapTransform): { x: number; y: number } {
  const safeScale = view.scale !== 0 && Number.isFinite(view.scale) ? view.scale : 1;
  return {
    x: (sx - view.offsetX) / safeScale,
    y: -(sy - view.offsetY) / safeScale
  };
}

export interface ViewportInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/** Computes scale & offsets to center and fit `bounds` inside a viewport with optional HUD insets. */
export function computeFitTransform(
  bounds: MapBounds,
  viewportWidth: number,
  viewportHeight: number,
  paddingPx: number | ViewportInsets = 24,
  scaleRange: { min?: number; max?: number } = { min: 10, max: 120 }
): MapTransform {
  const insets: Required<ViewportInsets> = typeof paddingPx === 'number'
    ? { top: paddingPx, right: paddingPx, bottom: paddingPx, left: paddingPx }
    : {
        top: paddingPx.top ?? 24,
        right: paddingPx.right ?? 24,
        bottom: paddingPx.bottom ?? 24,
        left: paddingPx.left ?? 24
      };

  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);
  const availW = Math.max(40, w - insets.left - insets.right);
  const availH = Math.max(40, h - insets.top - insets.bottom);

  const rawScale = Math.min(availW / Math.max(0.1, bounds.width), availH / Math.max(0.1, bounds.height));
  const minScale = scaleRange.min ?? 10;
  const maxScale = scaleRange.max ?? 120;
  const scale = Math.max(minScale, Math.min(maxScale, rawScale));

  const worldCenterX = (bounds.minX + bounds.maxX) / 2;
  const worldCenterY = (bounds.minY + bounds.maxY) / 2;
  const screenCenterX = insets.left + availW / 2;
  const screenCenterY = insets.top + availH / 2;

  return {
    scale,
    offsetX: screenCenterX - worldCenterX * scale,
    offsetY: screenCenterY + worldCenterY * scale
  };
}

export function distanceMeters(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function formatYawDeg(thetaRad: number): string {
  const deg = Math.round((thetaRad * 180) / Math.PI);
  return `${deg}°`;
}

export function nearestRegion(
  x: number,
  y: number,
  regions: SceneTargetRegion[]
): { region: SceneTargetRegion; distance: number } | null {
  let best: SceneTargetRegion | null = null;
  let bestDist = Infinity;
  for (const reg of regions) {
    if (reg.stale) continue;
    const d = Math.hypot(x - reg.center.x, y - reg.center.y);
    if (d < bestDist) {
      bestDist = d;
      best = reg;
    }
  }
  return best ? { region: best, distance: bestDist } : null;
}

export interface Pose2D {
  x: number;
  y: number;
  theta: number;
}

export interface PoseGlideState {
  current: Pose2D;
  from: Pose2D;
  target: Pose2D;
  segmentStartMs: number;
  segmentDurationMs: number;
  lastSampleMs: number;
  estimatedIntervalMs: number;
}

export interface PoseGlideOptions {
  defaultDurationMs?: number;
  minDurationMs?: number;
  maxDurationMs?: number;
  snapDistanceM?: number;
}

/** Wraps an angular difference into `[-PI, PI]`. */
export function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Advances a velocity-preserving pose glide toward `target` using an adaptive sample interval EMA
 * so low-rate (e.g. 1 Hz) telemetry renders as continuous motion without stop-and-go jerks.
 */
export function advancePoseGlide(
  state: PoseGlideState | undefined,
  target: Pose2D,
  nowMs: number,
  options: PoseGlideOptions = {}
): PoseGlideState {
  const defaultDurationMs = options.defaultDurationMs ?? 950;
  const minDurationMs = options.minDurationMs ?? 260;
  const maxDurationMs = options.maxDurationMs ?? 1250;
  const snapDistanceM = options.snapDistanceM ?? 5.0;

  if (!state || Math.hypot(target.x - state.current.x, target.y - state.current.y) > snapDistanceM) {
    const snap = { x: target.x, y: target.y, theta: target.theta };
    return {
      current: { ...snap },
      from: { ...snap },
      target: { ...snap },
      segmentStartMs: nowMs,
      segmentDurationMs: 0,
      lastSampleMs: nowMs,
      estimatedIntervalMs: defaultDurationMs
    };
  }

  let { current, from, target: prevTarget, segmentStartMs, segmentDurationMs, lastSampleMs, estimatedIntervalMs } = state;

  const posDelta = Math.hypot(target.x - prevTarget.x, target.y - prevTarget.y);
  const yawDelta = Math.abs(normalizeAngleDelta(target.theta - prevTarget.theta));
  if (posDelta > 0.002 || yawDelta > 0.004) {
    const rawInterval = nowMs - lastSampleMs;
    if (rawInterval >= 80 && rawInterval <= 2500) {
      estimatedIntervalMs = 0.7 * estimatedIntervalMs + 0.3 * rawInterval;
    }
    from = { ...current };
    prevTarget = { x: target.x, y: target.y, theta: target.theta };
    segmentStartMs = nowMs;
    lastSampleMs = nowMs;
    segmentDurationMs = Math.max(minDurationMs, Math.min(maxDurationMs, estimatedIntervalMs * 1.05));
  }

  const t = segmentDurationMs > 0
    ? Math.max(0, Math.min(1, (nowMs - segmentStartMs) / segmentDurationMs))
    : 1;
  // Blend linear constant velocity (80%) with slight smoothstep easing (20%) to mask discrete hops
  const s = 0.8 * t + 0.2 * (t * t * (3 - 2 * t));
  const nextCurrent: Pose2D = {
    x: from.x + (prevTarget.x - from.x) * s,
    y: from.y + (prevTarget.y - from.y) * s,
    theta: from.theta + normalizeAngleDelta(prevTarget.theta - from.theta) * s
  };

  return {
    current: nextCurrent,
    from,
    target: prevTarget,
    segmentStartMs,
    segmentDurationMs,
    lastSampleMs,
    estimatedIntervalMs
  };
}
