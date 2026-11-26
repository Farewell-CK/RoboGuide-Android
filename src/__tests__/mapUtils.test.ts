import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePolygonCentroid,
  isPointInPolygon,
  findRegionAtPoint,
  parseSceneTargetRegions,
  computeMapBounds,
  worldToScreen,
  screenToWorld,
  computeFitTransform,
  distanceMeters,
  formatYawDeg,
  nearestRegion,
  advancePoseGlide,
  normalizeAngleDelta,
} from '../services/mapUtils';
import type { DeviceTelemetry, SceneTargetRegion } from '../types/swarm';
import {
  buildClusterFloorplanFromBundle,
  computeFloorplanExtent,
  inferRegionKind,
  parseClusterMapsCatalog,
  parsePgmRaster,
  parseRosOccupancyYaml,
  selectClusterMapRevision,
} from '../services/clusterMapUtils';

test('computePolygonCentroid handles squares, triangles, winding orders, and degenerate inputs', () => {
  const square: Array<[number, number]> = [
    [0, 0],
    [4, 0],
    [4, 2],
    [0, 2],
  ];
  assert.deepEqual(computePolygonCentroid(square), { x: 2, y: 1 });

  // Clockwise winding should produce the exact same centroid
  const cwSquare: Array<[number, number]> = [...square].reverse();
  const cwCenter = computePolygonCentroid(cwSquare);
  assert.ok(Math.abs(cwCenter.x - 2) < 1e-9);
  assert.ok(Math.abs(cwCenter.y - 1) < 1e-9);

  // Triangle centroid = average of 3 vertices
  const tri: Array<[number, number]> = [
    [0, 0],
    [6, 0],
    [0, 3],
  ];
  const triCenter = computePolygonCentroid(tri);
  assert.ok(Math.abs(triCenter.x - 2) < 1e-9);
  assert.ok(Math.abs(triCenter.y - 1) < 1e-9);

  // Edge cases
  assert.deepEqual(computePolygonCentroid([]), { x: 0, y: 0 });
  assert.deepEqual(computePolygonCentroid([[3, -4]]), { x: 3, y: -4 });
  assert.deepEqual(computePolygonCentroid([[0, 0], [4, 2]]), { x: 2, y: 1 });

  // Collinear fallback to vertex mean
  const collinear: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [2, 0],
  ];
  assert.deepEqual(computePolygonCentroid(collinear), { x: 1, y: 0 });
});

test('parseSceneTargetRegions extracts polygons, strips duplicate closing vertex, and preserves metadata', () => {
  const rawJson = JSON.stringify({
    schema_version: 'roboguide.world.scene-targets/v0.2',
    map_binding: { map_id: '1101_visual_dog2' },
    regions: [
      {
        annotation_id: 'anno.2cb4c8ba',
        name: '茶水间门口',
        kind: 'pantry',
        points: [
          [10.66, 0.29],
          [11.95, 0.17],
          [11.93, 0.89],
          [10.84, 0.99],
          [10.66, 0.29], // duplicate closing point
        ],
      },
      {
        annotation_id: 'anno.stale',
        name: '废弃区域',
        stale: true,
        stale_reason: 'map_reindexed',
        polygon: {
          points: [
            { x: 1, y: 1 },
            { x: 2, y: 1 },
            { x: 2, y: 2 },
            { x: 1, y: 2 },
          ],
        },
      },
    ],
  });

  const regions = parseSceneTargetRegions(rawJson, 'fallback_map', 'lite3-dog1');
  assert.equal(regions.length, 2);

  const pantry = regions[0];
  assert.equal(pantry.annotationId, 'anno.2cb4c8ba');
  assert.equal(pantry.name, '茶水间门口');
  assert.equal(pantry.mapId, '1101_visual_dog2');
  assert.equal(pantry.sourceNodeId, 'lite3-dog1');
  assert.equal(pantry.kind, 'pantry');
  assert.equal(pantry.points.length, 4);
  assert.ok(pantry.center.x > 10.6 && pantry.center.x < 12.0);
  assert.ok(pantry.center.y > 0.1 && pantry.center.y < 1.0);

  const staleReg = regions[1];
  assert.equal(staleReg.stale, true);
  assert.equal(staleReg.staleReason, 'map_reindexed');
  assert.deepEqual(staleReg.center, { x: 1.5, y: 1.5 });

  assert.deepEqual(parseSceneTargetRegions('{invalid json'), []);
  assert.deepEqual(parseSceneTargetRegions(null), []);
});

test('isPointInPolygon and findRegionAtPoint handle hits, fallback touch radius, and stale filtering', () => {
  const regions: SceneTargetRegion[] = parseSceneTargetRegions({
    map_binding: { map_id: '1101_visual_dog2' },
    regions: [
      {
        annotation_id: 'anno.start',
        name: '起点',
        points: [[0, 0], [2, 0], [2, -1], [0, -1]],
      },
      {
        annotation_id: 'anno.stale',
        name: '旧区域',
        stale: true,
        points: [[4, 4], [6, 4], [6, 6], [4, 6]],
      },
    ],
  });

  assert.equal(isPointInPolygon(1, -0.5, regions[0].points), true);
  assert.equal(isPointInPolygon(3, -0.5, regions[0].points), false);

  // Inside polygon
  assert.equal(findRegionAtPoint(1.0, -0.5, regions)?.name, '起点');
  // Slightly outside polygon (edge is y=0, center is (1,-0.5); (1.2, 0.15) is dist ~0.68 <= 0.75)
  assert.equal(findRegionAtPoint(1.2, 0.15, regions, 0.75)?.name, '起点');
  // Far outside fallback radius
  assert.equal(findRegionAtPoint(8.0, 8.0, regions, 0.75), undefined);
  // Stale region must never be hit
  assert.equal(findRegionAtPoint(5.0, 5.0, regions, 1.0), undefined);
});

test('computeMapBounds and computeFitTransform frame off-center office map and devices without clipping', () => {
  const regions = parseSceneTargetRegions({
    map_binding: { map_id: '1101_visual_dog2' },
    regions: [
      { annotation_id: 'a1', name: '起点', points: [[0.2, 0.02], [1.62, -0.01], [1.57, -1.14], [-0.06, -1.04]] },
      { annotation_id: 'a2', name: '电梯口', points: [[13.34, -0.04], [14.43, -0.12], [14.78, 0.52], [13.41, 0.68]] },
      { annotation_id: 'a3', name: '男卫生间门口', points: [[9.61, 1.85], [11.4, 1.63], [11.44, 2.65], [10.04, 2.73]] },
      { annotation_id: 'a4', name: '李老师办公室门口', points: [[11.4, -6.16], [13.21, -6.23], [13.1, -7.14], [11.48, -7.06]] },
    ],
  });

  const devices: DeviceTelemetry[] = [
    {
      id: 'lite3-dog1',
      name: 'dog1',
      kind: 'legged_dog',
      status: 'ONLINE',
      ip: '1.1.1.1',
      currentMode: 'patrol',
      hasActiveMap: true,
      pose: { x: 1.45, y: -0.56, theta: 0 },
      capabilities: [],
    },
  ];

  const bounds = computeMapBounds(regions, devices);
  assert.ok(bounds.minX < -0.06);
  assert.ok(bounds.maxX > 14.78);
  assert.ok(bounds.minY < -7.14);
  assert.ok(bounds.maxY > 2.73);
  assert.ok(bounds.width > 15);
  assert.ok(bounds.height > 10);

  const view = computeFitTransform(bounds, 400, 720, { top: 64, right: 20, bottom: 96, left: 20 });
  const topLeft = worldToScreen(bounds.minX, bounds.maxY, view);
  const bottomRight = worldToScreen(bounds.maxX, bounds.minY, view);

  assert.ok(topLeft.x >= 19.5 && bottomRight.x <= 380.5, `X out of insets: ${topLeft.x}..${bottomRight.x}`);
  assert.ok(topLeft.y >= 63.5 && bottomRight.y <= 624.5, `Y out of insets: ${topLeft.y}..${bottomRight.y}`);

  // Round-trip world <-> screen
  const worldPt = { x: 11.4, y: -6.16 };
  const scr = worldToScreen(worldPt.x, worldPt.y, view);
  const back = screenToWorld(scr.x, scr.y, view);
  assert.ok(Math.abs(back.x - worldPt.x) < 1e-9);
  assert.ok(Math.abs(back.y - worldPt.y) < 1e-9);

  // Empty bounds fallback
  const emptyBounds = computeMapBounds([], []);
  assert.deepEqual(emptyBounds, { minX: -5, maxX: 5, minY: -5, maxY: 5, width: 10, height: 10 });
});

test('distanceMeters, formatYawDeg, and nearestRegion return accurate values', () => {
  assert.equal(distanceMeters({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(formatYawDeg(Math.PI / 2), '90°');
  assert.equal(formatYawDeg(0), '0°');

  const regions = parseSceneTargetRegions({
    regions: [
      { annotation_id: 'a1', name: 'A', points: [[0, 0], [1, 0], [1, 1], [0, 1]] },
      { annotation_id: 'a2', name: 'B', points: [[10, 0], [11, 0], [11, 1], [10, 1]] },
    ],
  });
  const near = nearestRegion(9.5, 0.5, regions);
  assert.equal(near?.region.name, 'B');
  assert.ok(Math.abs((near?.distance ?? 99) - 1.0) < 1e-9);
});

test('cluster catalog auto-loads cluster map on join, matches active map, and flags unpublished mismatch', () => {
  const catalog = parseClusterMapsCatalog({
    revisions: [
      {
        status: 'Published',
        manifest: {
          map_id: 'explore-1116-0939',
          revision_id: 'r1',
          content_digest: 'sha256:aaaa',
          byte_size: 1442531811,
          media_type: 'application/gzip',
          format: { name: 'rtabmap-db-occupancy-bundle', version: 'v1' },
          resolution_meters: 0.05,
          spatial_anchor: { id: 'local-map-1116_0939_explore', kind: 'fixed' },
          created_at_ms: 1000,
        },
      },
      {
        status: 'Published',
        manifest: {
          map_id: 'explore-1116-0939',
          revision_id: 'r2',
          content_digest: 'sha256:bbbb',
          byte_size: 1442531811,
          media_type: 'application/gzip',
          format: { name: 'rtabmap-db-occupancy-bundle', version: 'v1' },
          resolution_meters: 0.05,
          spatial_anchor: { id: 'local-map-1116_0939_explore', kind: 'fixed' },
          created_at_ms: 2000,
        },
      },
    ],
  });

  assert.equal(catalog.length, 2);
  assert.equal(catalog[0].revisionId, 'r2');

  // 1. Joining cluster when no dog currently reports a map -> auto-load latest Published map
  const onJoin = selectClusterMapRevision(catalog, '');
  assert.equal(onJoin.matchReason, 'cluster_default');
  assert.equal(onJoin.mismatch, false);
  assert.equal(onJoin.selected?.contentDigest, 'sha256:bbbb');

  // 2. Exact match & anchor match
  assert.equal(selectClusterMapRevision(catalog, 'explore-1116-0939').matchReason, 'exact');
  assert.equal(selectClusterMapRevision(catalog, '1116_0939_explore').matchReason, 'anchor');

  // 3. Dogs report a map not published to :8090/v1/maps -> flag mismatch honestly, allow explicit preview
  const mismatch = selectClusterMapRevision(catalog, '1101_visual_dog2');
  assert.equal(mismatch.selected, null);
  assert.equal(mismatch.mismatch, true);
  assert.deepEqual(mismatch.availableMapIds, ['explore-1116-0939']);

  const preview = selectClusterMapRevision(catalog, '1101_visual_dog2', 'explore-1116-0939');
  assert.equal(preview.matchReason, 'preview');
  assert.equal(preview.mismatch, false);
  assert.equal(preview.selected?.revisionId, 'r2');
});

test('ROS occupancy yaml, PGM raster, and extracted cluster bundle build valid floorplans', () => {
  const occYaml = 'image: occupancy.pgm\nresolution: 0.05\norigin: [-16.6139, -22.1862, 0.0]\nnegate: 0\n';
  const metaYaml = 'map_id: 1116_0939_explore\nwidth: 831\nheight: 884\nresolution: 0.05\norigin: [-16.6139, -22.1862, 0.0]\n';
  const meta = parseRosOccupancyYaml(occYaml, metaYaml);
  assert.ok(meta);
  assert.equal(meta.mapId, '1116_0939_explore');
  assert.equal(meta.widthPx, 831);
  assert.equal(meta.heightPx, 884);
  assert.ok(Math.abs(meta.originX - -16.6139) < 1e-6);

  const [entry] = parseClusterMapsCatalog({
    revisions: [{
      status: 'Published',
      manifest: {
        map_id: 'explore-1116-0939',
        revision_id: 'r2',
        content_digest: 'sha256:d766',
        byte_size: 1442531811,
        media_type: 'application/gzip',
        created_at_ms: 2000,
      },
    }],
  });
  const fp = buildClusterFloorplanFromBundle(entry, 'cluster_default', {
    occupancyYaml: occYaml,
    metaYaml,
    pngBase64: 'iVBORw0KGgo=',
    bytesRead: 32000,
  });
  assert.ok(fp);
  assert.ok(fp.pngDataUrl?.startsWith('data:image/png;base64,'));
  const ext = computeFloorplanExtent(fp);
  assert.ok(ext && Math.abs(ext.maxX - (-16.6139 + 831 * 0.05)) < 1e-6);

  // PGM P5 binary & P2 ASCII parsing
  const pgmHeader = new TextEncoder().encode('P5\n# comment\n2 2\n255\n');
  const pgmBytes = new Uint8Array(pgmHeader.length + 4);
  pgmBytes.set(pgmHeader, 0);
  pgmBytes.set([0, 205, 254, 254], pgmHeader.length);
  const parsedP5 = parsePgmRaster(pgmBytes);
  assert.ok(parsedP5);
  assert.equal(parsedP5.width, 2);
  assert.deepEqual(Array.from(parsedP5.pixels), [0, 205, 254, 254]);
});

test('inferRegionKind maps generic region kind using Chinese office landmarks', () => {
  assert.equal(inferRegionKind('staging', '任意名称'), 'staging');
  assert.equal(inferRegionKind('region', '起点'), 'staging');
  assert.equal(inferRegionKind('region', '公司门口'), 'entrance');
  assert.equal(inferRegionKind('region', '茶水间门口'), 'pantry');
  assert.equal(inferRegionKind('region', '男卫生间门口'), 'restroom');
  assert.equal(inferRegionKind('region', '电梯口'), 'elevator');
  assert.equal(inferRegionKind('region', '王老师办公室门口'), 'office');
  assert.equal(inferRegionKind('region', '李老师办公室门口'), 'office');
  assert.equal(inferRegionKind('region', '未知区域'), '');
});

test('advancePoseGlide interpolates smoothly over 1000ms, handles angle wraparound, adapts EMA, and snaps on large jumps', () => {
  // Initial snap
  const s0 = advancePoseGlide(undefined, { x: 0, y: 0, theta: 0 }, 1000);
  assert.deepEqual(s0.current, { x: 0, y: 0, theta: 0 });
  assert.equal(s0.estimatedIntervalMs, 950);

  // First 1 Hz sample arrives at t=2000ms (1m move along X)
  const s1 = advancePoseGlide(s0, { x: 1.0, y: 0, theta: 0 }, 2000);
  assert.ok(s1.segmentDurationMs >= 950 && s1.segmentDurationMs <= 1100);

  // Halfway through 1s interval (at t=2500ms), progress should be ~45%-55% (not 90%!)
  const mid = advancePoseGlide(s1, { x: 1.0, y: 0, theta: 0 }, 2500);
  assert.ok(mid.current.x > 0.4 && mid.current.x < 0.6, `Expected smooth midpoint near 0.5m, got ${mid.current.x}`);

  // Completion at end of segment (t=3050ms)
  const done = advancePoseGlide(mid, { x: 1.0, y: 0, theta: 0 }, 3050);
  assert.ok(Math.abs(done.current.x - 1.0) < 1e-6);

  // Shortest-arc +/-PI wraparound: from +170 deg toward -170 deg goes through +/-180 (short 20 deg delta)
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI * 1.9)) < 0.35);
  const a0 = advancePoseGlide(undefined, { x: 0, y: 0, theta: Math.PI * 0.95 }, 100);
  const a1 = advancePoseGlide(a0, { x: 0, y: 0, theta: -Math.PI * 0.95 }, 500, { defaultDurationMs: 400 });
  const aMid = advancePoseGlide(a1, { x: 0, y: 0, theta: -Math.PI * 0.95 }, 710, { defaultDurationMs: 400 });
  assert.ok(Math.abs(aMid.current.theta) > Math.PI * 0.9, `Expected wraparound near +/-PI, got ${aMid.current.theta}`);

  // Teleports > 5m snap immediately
  const snapped = advancePoseGlide(done, { x: 20.0, y: 15.0, theta: 0 }, 3100);
  assert.deepEqual(snapped.current, { x: 20.0, y: 15.0, theta: 0 });
});
