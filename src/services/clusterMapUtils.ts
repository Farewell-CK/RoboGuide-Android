import type { ClusterMapSyncStatus, MapData } from '../types/swarm';

export interface FloorplanBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ClusterMapRevisionEntry {
  mapId: string;
  revisionId: string;
  contentDigest: string;
  byteSize: number;
  mediaType: string;
  formatName: string;
  resolutionMeters?: number;
  spatialAnchorId?: string;
  createdAtMs: number;
  status: string;
}

export interface RosOccupancyMetadata {
  mapId?: string;
  resolution: number;
  originX: number;
  originY: number;
  yawRad: number;
  widthPx?: number;
  heightPx?: number;
  negate?: number;
  occupiedThresh?: number;
  freeThresh?: number;
}

export interface ClusterOccupancyFloorplan {
  mapId: string;
  revisionId: string;
  contentDigest: string;
  matchReason: 'exact' | 'anchor' | 'cluster_default' | 'local_cache' | 'preview';
  originX: number;
  originY: number;
  resolution: number;
  widthPx?: number;
  heightPx?: number;
  yawRad: number;
  pngDataUrl?: string;
  pgmBase64?: string;
  gridCells?: number[];
  bytesRead?: number;
  fetchedAtMs: number;
}

export interface ClusterMapSyncState {
  status: ClusterMapSyncStatus;
  requestedMapId?: string;
  loadedMapId?: string;
  revisionId?: string;
  matchReason?: ClusterOccupancyFloorplan['matchReason'];
  availableMapIds: string[];
  bytesRead?: number;
  error?: string;
}

export interface ParsedPgmRaster {
  width: number;
  height: number;
  maxVal: number;
  pixels: Uint8Array;
}

const KNOWN_REGION_KINDS = new Set([
  'staging',
  'entrance',
  'pantry',
  'restroom',
  'elevator',
  'office'
]);

function normalizeMapKey(id?: string | null): string {
  const s = (id || '').trim().toLowerCase();
  if (!s) return '';
  return s.startsWith('local-map-') ? s.slice('local-map-'.length) : s;
}

/** Parses `revision_id` like `"r12"` to a numeric sort key, falling back cleanly. */
function revisionOrdinal(rev?: string): number {
  const m = /^r(\d+)$/i.exec((rev || '').trim());
  return m ? parseInt(m[1], 10) : -1;
}

/** Parses GET `/v1/maps` JSON response into normalized catalog entries sorted newest-first. */
export function parseClusterMapsCatalog(raw: any): ClusterMapRevisionEntry[] {
  const list = Array.isArray(raw?.revisions)
    ? raw.revisions
    : Array.isArray(raw)
      ? raw
      : [];
  const entries: ClusterMapRevisionEntry[] = [];
  for (const item of list) {
    const manifest = item?.manifest && typeof item.manifest === 'object' ? item.manifest : item;
    if (!manifest || !manifest.map_id || !manifest.content_digest) continue;
    entries.push({
      mapId: String(manifest.map_id),
      revisionId: String(manifest.revision_id || 'r1'),
      contentDigest: String(manifest.content_digest),
      byteSize: Number(manifest.byte_size) || 0,
      mediaType: String(manifest.media_type || ''),
      formatName: String(manifest.format?.name || manifest.payload_schema || ''),
      resolutionMeters:
        typeof manifest.resolution_meters === 'number' && Number.isFinite(manifest.resolution_meters)
          ? manifest.resolution_meters
          : undefined,
      spatialAnchorId: manifest.spatial_anchor?.id ? String(manifest.spatial_anchor.id) : undefined,
      createdAtMs: Number(manifest.created_at_ms) || 0,
      status: String(item?.status || 'Published')
    });
  }

  entries.sort((a, b) => {
    const pubDiff = (b.status === 'Published' ? 1 : 0) - (a.status === 'Published' ? 1 : 0);
    if (pubDiff !== 0) return pubDiff;
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return revisionOrdinal(b.revisionId) - revisionOrdinal(a.revisionId);
  });
  return entries;
}

/**
 * Selects which cluster map revision to download upon joining a cluster or updating telemetry:
 * 1. Explicit user preview selection (`previewMapId`)
 * 2. Exact `map_id` or `spatial_anchor.id` match for the dogs' active `activeLiveMapId`
 * 3. Automatic latest published map (`cluster_default`) when no dog reports an active `map_id` yet
 * 4. Honest `mismatch` notice when dogs report an unpublished `activeLiveMapId`
 */
export function selectClusterMapRevision(
  entries: ClusterMapRevisionEntry[],
  activeLiveMapId?: string | null,
  previewMapId?: string | null
): {
  selected: ClusterMapRevisionEntry | null;
  matchReason: ClusterOccupancyFloorplan['matchReason'] | 'none';
  mismatch: boolean;
  availableMapIds: string[];
} {
  const published = entries.filter(e => !e.status || e.status === 'Published');
  const pool = published.length > 0 ? published : entries;
  const availableMapIds = Array.from(new Set(pool.map(e => e.mapId)));

  if (pool.length === 0) {
    return { selected: null, matchReason: 'none', mismatch: false, availableMapIds };
  }

  const wantedPreview = normalizeMapKey(previewMapId);
  if (wantedPreview) {
    const foundPreview = pool.find(
      e => normalizeMapKey(e.mapId) === wantedPreview || normalizeMapKey(e.spatialAnchorId) === wantedPreview
    );
    if (foundPreview) {
      return { selected: foundPreview, matchReason: 'preview', mismatch: false, availableMapIds };
    }
  }

  const wantedLive = normalizeMapKey(activeLiveMapId);
  if (wantedLive) {
    const exact = pool.find(e => normalizeMapKey(e.mapId) === wantedLive);
    if (exact) {
      return { selected: exact, matchReason: 'exact', mismatch: false, availableMapIds };
    }
    const anchor = pool.find(e => normalizeMapKey(e.spatialAnchorId) === wantedLive);
    if (anchor) {
      return { selected: anchor, matchReason: 'anchor', mismatch: false, availableMapIds };
    }
    return { selected: null, matchReason: 'none', mismatch: true, availableMapIds };
  }

  // Phone joined cluster before robots reported an active mapId: auto-load the cluster's latest map.
  return { selected: pool[0], matchReason: 'cluster_default', mismatch: false, availableMapIds };
}

/** Parses ROS `occupancy.yaml` and optional `meta.yaml` metadata text into structured values. */
export function parseRosOccupancyYaml(
  occupancyYaml?: string | null,
  metaYaml?: string | null
): RosOccupancyMetadata | null {
  const combined = [metaYaml || '', occupancyYaml || ''].filter(Boolean).join('\n');
  if (!combined.trim()) return null;

  let resolution: number | undefined;
  let origin: [number, number, number] | undefined;
  let widthPx: number | undefined;
  let heightPx: number | undefined;
  let mapId: string | undefined;
  let negate: number | undefined;
  let occupiedThresh: number | undefined;
  let freeThresh: number | undefined;

  for (const rawLine of combined.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'resolution') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) resolution = n;
    } else if (key === 'origin') {
      const m = /\[\s*([^\]]+)\s*\]/.exec(val);
      if (m) {
        const nums = m[1].split(',').map(s => Number(s.trim()));
        if (nums.length >= 2 && nums.slice(0, 2).every(Number.isFinite)) {
          origin = [nums[0], nums[1], Number.isFinite(nums[2]) ? nums[2] : 0];
        }
      }
    } else if (key === 'width') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) widthPx = n;
    } else if (key === 'height') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) heightPx = n;
    } else if (key === 'map_id') {
      mapId = val.replace(/^['"]|['"]$/g, '').trim() || undefined;
    } else if (key === 'negate') {
      const n = Number(val);
      if (Number.isFinite(n)) negate = n;
    } else if (key === 'occupied_thresh') {
      const n = Number(val);
      if (Number.isFinite(n)) occupiedThresh = n;
    } else if (key === 'free_thresh') {
      const n = Number(val);
      if (Number.isFinite(n)) freeThresh = n;
    }
  }

  if (resolution === undefined || !origin) {
    return null;
  }

  return {
    mapId,
    resolution,
    originX: origin[0],
    originY: origin[1],
    yawRad: origin[2],
    widthPx,
    heightPx,
    negate,
    occupiedThresh,
    freeThresh
  };
}

/** Parses standard Netpbm P5 (binary) or P2 (ASCII) grayscale occupancy PGM bytes. */
export function parsePgmRaster(bytes: Uint8Array): ParsedPgmRaster | null {
  if (!bytes || bytes.length < 7) return null;
  let pos = 0;

  const nextToken = (): string | null => {
    while (pos < bytes.length) {
      const c = bytes[pos];
      if (c === 35) {
        // '#' comment until newline
        while (pos < bytes.length && bytes[pos] !== 10 && bytes[pos] !== 13) pos++;
        continue;
      }
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        pos++;
        continue;
      }
      break;
    }
    if (pos >= bytes.length) return null;
    const start = pos;
    while (pos < bytes.length) {
      const c = bytes[pos];
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 35) break;
      pos++;
    }
    return new TextDecoder().decode(bytes.subarray(start, pos));
  };

  const magic = nextToken();
  if (magic !== 'P5' && magic !== 'P2') return null;
  const wStr = nextToken();
  const hStr = nextToken();
  const maxStr = nextToken();
  const width = wStr ? parseInt(wStr, 10) : 0;
  const height = hStr ? parseInt(hStr, 10) : 0;
  const maxVal = maxStr ? parseInt(maxStr, 10) : 0;
  if (width <= 0 || height <= 0 || maxVal <= 0 || maxVal > 255) return null;
  const expected = width * height;

  if (magic === 'P5') {
    // Exactly one whitespace byte separates header from binary pixel payload in P5
    if (pos >= bytes.length) return null;
    pos += 1;
    if (pos + expected > bytes.length) return null;
    return { width, height, maxVal, pixels: bytes.subarray(pos, pos + expected) };
  }

  const pixels = new Uint8Array(expected);
  for (let i = 0; i < expected; i++) {
    const t = nextToken();
    if (t === null) return null;
    pixels[i] = Math.max(0, Math.min(255, parseInt(t, 10) || 0));
  }
  return { width, height, maxVal, pixels };
}

export interface BundlePayloadInput {
  kind?: string;
  metaYaml?: string;
  occupancyYaml?: string;
  pngBase64?: string;
  pgmBase64?: string;
  jsonText?: string;
  bytesRead?: number;
}

/** Converts an extracted Android `/v1/artifacts/<digest>` bundle into a renderable floorplan object. */
export function buildClusterFloorplanFromBundle(
  entry: ClusterMapRevisionEntry,
  reason: ClusterOccupancyFloorplan['matchReason'],
  payload: BundlePayloadInput
): ClusterOccupancyFloorplan | null {
  if (payload.jsonText) {
    try {
      const parsed = JSON.parse(payload.jsonText);
      const res = Number(parsed?.resolution);
      const origin = Array.isArray(parsed?.origin) ? parsed.origin : null;
      const w = parseInt(String(parsed?.width || 0), 10);
      const h = parseInt(String(parsed?.height || 0), 10);
      if (w > 0 && h > 0 && Number.isFinite(res) && res > 0 && origin && origin.length >= 2 && Array.isArray(parsed?.cells)) {
        return {
          mapId: entry.mapId,
          revisionId: entry.revisionId,
          contentDigest: entry.contentDigest,
          matchReason: reason,
          originX: Number(origin[0]) || 0,
          originY: Number(origin[1]) || 0,
          resolution: res,
          widthPx: w,
          heightPx: h,
          yawRad: Number(origin[2]) || 0,
          gridCells: parsed.cells,
          bytesRead: payload.bytesRead,
          fetchedAtMs: Date.now()
        };
      }
    } catch {
      return null;
    }
  }

  const meta = parseRosOccupancyYaml(payload.occupancyYaml, payload.metaYaml);
  if (!meta) return null;

  const pngDataUrl = payload.pngBase64
    ? (payload.pngBase64.startsWith('data:') ? payload.pngBase64 : `data:image/png;base64,${payload.pngBase64}`)
    : undefined;

  if (!pngDataUrl && !payload.pgmBase64) return null;

  return {
    mapId: entry.mapId,
    revisionId: entry.revisionId,
    contentDigest: entry.contentDigest,
    matchReason: reason,
    originX: meta.originX,
    originY: meta.originY,
    resolution: meta.resolution,
    widthPx: meta.widthPx,
    heightPx: meta.heightPx,
    yawRad: meta.yawRad,
    pngDataUrl,
    pgmBase64: !pngDataUrl ? payload.pgmBase64 : undefined,
    bytesRead: payload.bytesRead,
    fetchedAtMs: Date.now()
  };
}

/** Converts live streamed `MapData.grid_base64` (if controller pushes one directly) into a floorplan. */
export function floorplanFromLiveMapData(
  mapId?: string | null,
  mapData?: MapData | null
): ClusterOccupancyFloorplan | null {
  if (
    !mapData?.has_map ||
    !mapData.grid_base64 ||
    !(mapData.width > 0) ||
    !(mapData.height > 0) ||
    !(mapData.resolution > 0)
  ) {
    return null;
  }
  const raw = mapData.grid_base64.trim();
  return {
    mapId: (mapId || mapData.mode || 'live').trim(),
    revisionId: 'live',
    contentDigest: 'live',
    matchReason: 'exact',
    originX: mapData.origin_x,
    originY: mapData.origin_y,
    resolution: mapData.resolution,
    widthPx: mapData.width,
    heightPx: mapData.height,
    yawRad: 0,
    pngDataUrl: raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`,
    fetchedAtMs: Date.now()
  };
}

/** Computes world bounding box corners of a cluster floorplan for map viewport fitting. */
export function computeFloorplanExtent(
  fp: Pick<ClusterOccupancyFloorplan, 'originX' | 'originY' | 'resolution' | 'widthPx' | 'heightPx'>,
  overrideWidthPx?: number,
  overrideHeightPx?: number
): FloorplanBounds | null {
  const wPx = overrideWidthPx ?? fp.widthPx;
  const hPx = overrideHeightPx ?? fp.heightPx;
  if (!wPx || !hPx || wPx <= 0 || hPx <= 0 || fp.resolution <= 0) return null;
  return {
    minX: fp.originX,
    maxX: fp.originX + wPx * fp.resolution,
    minY: fp.originY,
    maxY: fp.originY + hPx * fp.resolution
  };
}

/**
 * Infers semantic palette key from explicit `kind` or Chinese/English landmark `name`
 * (backend scene-targets records currently emit generic `kind: "region"`).
 */
export function inferRegionKind(kind?: string | null, name?: string | null): string {
  const k = (kind || '').trim().toLowerCase();
  if (KNOWN_REGION_KINDS.has(k)) {
    return k;
  }
  const n = (name || '').trim();
  if (!n) return '';
  if (/起点|origin|start|staging/i.test(n)) return 'staging';
  if (/卫生间|洗手间|厕所|restroom|toilet/i.test(n)) return 'restroom';
  if (/茶水|pantry|tea|coffee/i.test(n)) return 'pantry';
  if (/电梯|elevator|lift/i.test(n)) return 'elevator';
  if (/办公室|office/i.test(n)) return 'office';
  if (/门口|入口|大门|entrance|door|gate|lobby/i.test(n)) return 'entrance';
  return '';
}
