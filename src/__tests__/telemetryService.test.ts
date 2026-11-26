import './setup-env';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resetMockStorage } from './setup-env';
import { getBundledFloorplanForMapId } from '../services/bundledFloorplanData';
import {
  DEMO_MAP_ID,
  DEMO_SCENE_REGIONS,
  swarmState,
  enableOfflineDemoMode,
  exitOfflineDemoMode,
  askGroundedQuestion,
  createMissionRequest,
  replyMissionClarification,
  checkMissionRequestDraft,
  executeMissionRequest,
  cancelMission,
  cancelMissionRequest,
  draftMissionWithPrefill,
  consumeComposerPrefill,
  focusMapOnRegion,
  focusMapOnDevice,
  triggerEmergencyStop,
  resetEmergencyStop,
  fetchControllerInventory,
  pollFastRobotPoses,
  switchEnvironment,
  triggerDemoHumanTask,
  respondToHumanTask,
  captureAndAttachReferencePhoto,
  setPendingReferencePhoto,
  clearPendingReferencePhoto,
  isMobileRobotDevice,
  deviceSupportsCameraView,
  formatDeviceStatusZh,
  formatPostureZh,
  computeLiveObservationAgeMs,
  isMissionQueuedWithoutDispatch,
  isActiveTrackedMission,
  clearHistoricalTrackedMissions,
  formatMissionStartTime,
  upsertMissionRequest,
  extractActiveSlotLocks,
  inspectAndReleaseDeviceSlot,
  formatArtifactFetchError,
  fetchRemoteArtifact,
  fetchLatestNodeCapture,
  observePendingCommand,
} from '../services/telemetryService';

const EXPECTED_DEMO_REGIONS = [
  '起点',
  '公司门口',
  '茶水间门口',
  '男卫生间门口',
  '电梯口',
  '王老师办公室门口',
  '李老师办公室门口',
];

test('DEMO mode loads shared map 1101_visual_dog2, 7 office regions, and both lite3 dogs', () => {
  resetMockStorage();
  enableOfflineDemoMode();

  assert.equal(swarmState.modeType, 'DEMO');
  assert.equal(swarmState.sharedMap.mapId, DEMO_MAP_ID);
  assert.equal(swarmState.sharedMap.localizationVerified, true);
  assert.equal(swarmState.mapData.has_map, true);

  const regionNames = swarmState.sceneRegions.map((r) => r.name);
  for (const expected of EXPECTED_DEMO_REGIONS) {
    assert.ok(regionNames.includes(expected), `Missing DEMO region: ${expected}`);
  }
  assert.equal(DEMO_SCENE_REGIONS.length, 7);
  for (const r of swarmState.sceneRegions) {
    assert.ok(r.points.length >= 4, `${r.name} should have polygon vertices`);
    assert.ok(Number.isFinite(r.center.x) && Number.isFinite(r.center.y));
  }

  assert.ok((swarmState.sharedMap.corridors?.length ?? 0) > 0);
  assert.ok((swarmState.sharedMap.waypoints?.length ?? 0) > 0);

  const dog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1');
  const dog2 = swarmState.devices.find((d) => d.id === 'lite3-dog2');
  assert.ok(dog1, 'lite3-dog1 must exist in DEMO mode');
  assert.ok(dog2, 'lite3-dog2 must exist in DEMO mode');
  assert.equal(dog1.mapId, DEMO_MAP_ID);
  assert.equal(dog2.mapId, DEMO_MAP_ID);
  assert.ok(dog1.pose && dog2.pose);
  assert.ok(typeof dog1.batteryPercent === 'number' && typeof dog2.batteryPercent === 'number');
  assert.ok(dog1.posture && dog2.posture);
});

test('DEMO grounded Q&A answers map/location, dual-dog status, and mission queries accurately', async () => {
  enableOfflineDemoMode();

  const mapAns = await askGroundedQuestion('当前地图有哪些目标地点，狗1和狗2在哪里？');
  assert.ok(mapAns.answerTitle.includes(DEMO_MAP_ID));
  const mapText = mapAns.answerLines.join('\n');
  for (const name of EXPECTED_DEMO_REGIONS) {
    assert.ok(mapText.includes(name), `Map Q&A missing region ${name}`);
  }
  assert.ok(mapText.includes('lite3-dog1') && mapText.includes('lite3-dog2'));

  const statusAns = await askGroundedQuestion('现在两只狗的电量和姿态怎么样？');
  const statusText = statusAns.answerLines.join('\n');
  assert.ok(statusText.includes('lite3-dog1') && statusText.includes('58%'));
  assert.ok(statusText.includes('lite3-dog2') && statusText.includes('34%'));
});

test('DEMO mission lifecycle supports clarification -> preflight /check -> /execute -> /cancel', async () => {
  enableOfflineDemoMode();

  // 1. Ambiguous instruction missing device -> NeedsClarification
  const created = await createMissionRequest('去茶水间门口');
  assert.equal(created.ok, true);
  assert.equal(created.data.lifecycle, 'NeedsClarification');
  const reqId = created.data.request_id;

  // 2. Clarify device -> AwaitingApproval rev 1
  const clarified = await replyMissionClarification(reqId, '让狗1去');
  assert.equal(clarified.ok, true);
  assert.equal(clarified.data.lifecycle, 'AwaitingApproval');
  assert.equal(clarified.data.draft_revision, 1);
  assert.ok(clarified.data.draft_digest);
  assert.equal(clarified.data.plan?.tasks?.[0]?.roles?.[0]?.node_id, 'lite3-dog1');

  // 3. Preflight /check
  const preflight = await checkMissionRequestDraft(clarified.data);
  assert.equal(preflight.planValid, true);
  assert.equal(preflight.supportOk, true);

  // 4. Stale digest / revision must be rejected
  const staleExec = await executeMissionRequest(reqId, 99, clarified.data.draft_digest!);
  assert.equal(staleExec.ok, false);
  assert.equal(staleExec.status, 409);

  // 5. E-Stop blocks DEMO execution
  triggerEmergencyStop();
  const estopExec = await executeMissionRequest(reqId, 1, clarified.data.draft_digest!);
  assert.equal(estopExec.ok, false);
  assert.equal(estopExec.status, 409);
  resetEmergencyStop();

  // 6. Execute valid draft -> Accepted + trackedMission DISPATCHED + dog1 BUSY
  const executed = await executeMissionRequest(reqId, 1, clarified.data.draft_digest!);
  assert.equal(executed.ok, true);
  assert.equal(executed.data.lifecycle, 'Accepted');
  const missionId = executed.data.mission_id;
  const tracked = swarmState.trackedMissions.find((m) => m.id === missionId);
  assert.ok(tracked);
  assert.equal(tracked.lifecycle, 'DISPATCHED');
  assert.equal(swarmState.devices.find((d) => d.id === 'lite3-dog1')?.status, 'BUSY');
  assert.equal(swarmState.activeGoal?.label, '茶水间门口');

  // 7. Cancel running mission -> CANCELLED + dog1 restored to ONLINE
  const cancelled = await cancelMission(missionId);
  assert.equal(cancelled.ok, true);
  assert.equal(tracked.lifecycle, 'CANCELLED');
  assert.equal(swarmState.devices.find((d) => d.id === 'lite3-dog1')?.status, 'ONLINE');

  // 8. Cancel an unexecuted draft request, and reject executing a cancelled draft
  const draft2 = await createMissionRequest('让狗2前往电梯口');
  assert.equal(draft2.data.lifecycle, 'AwaitingApproval');
  const reqCancelled = await cancelMissionRequest(draft2.data.request_id);
  assert.equal(reqCancelled.ok, true);
  assert.equal(reqCancelled.data.lifecycle, 'Cancelled');
  const execCancelled = await executeMissionRequest(
    draft2.data.request_id,
    draft2.data.draft_revision,
    draft2.data.draft_digest!
  );
  assert.equal(execCancelled.ok, false);
  assert.equal(execCancelled.status, 409);
});

test('Map <-> Chat navigation and prefill helpers update shared state cleanly', () => {
  enableOfflineDemoMode();
  assert.equal(swarmState.activeTab, 'map');

  draftMissionWithPrefill('让狗1前往「电梯口」并停稳', {
    mode: 'plan',
    switchToChat: true,
    targetRegionName: '电梯口',
    targetDeviceId: 'lite3-dog1',
  });

  assert.equal(swarmState.activeTab, 'chat');
  assert.equal(swarmState.selectedDeviceId, 'lite3-dog1');
  assert.equal(swarmState.activeGoal?.label, '电梯口');

  const consumed = consumeComposerPrefill();
  assert.equal(consumed?.text, '让狗1前往「电梯口」并停稳');
  assert.equal(consumed?.mode, 'plan');
  assert.equal(consumeComposerPrefill(), null);

  const focusedRegion = focusMapOnRegion('王老师办公室门口');
  assert.equal(focusedRegion?.name, '王老师办公室门口');
  assert.equal(swarmState.activeTab, 'map');
  assert.equal(swarmState.activeGoal?.label, '王老师办公室门口');

  const focusedDev = focusMapOnDevice('lite3-dog2');
  assert.equal(focusedDev?.id, 'lite3-dog2');
  assert.equal(swarmState.followDeviceId, 'lite3-dog2');
  assert.equal(swarmState.activeTab, 'map');
});

test('REAL mode strictly never fabricates devices, poses, or telemetry when offline or missing fields', async () => {
  resetMockStorage();
  enableOfflineDemoMode();
  assert.equal(swarmState.devices.length, 2);

  // Stub fetch to simulate offline controller
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('ECONNREFUSED');
  }) as typeof fetch;

  try {
    exitOfflineDemoMode('real_swarm');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(swarmState.modeType, 'REAL');
    assert.equal(swarmState.devices.length, 0);
    assert.equal(swarmState.sceneRegions.length, 0);
    assert.equal(swarmState.sharedMap.localizationVerified, false);
    assert.equal(swarmState.mapData.has_map, false);

    const offlineAns = await askGroundedQuestion('现在两只狗状态怎么样？');
    assert.ok(offlineAns.answerTitle.includes('尚未读取到'));
    assert.ok(offlineAns.answerLines.join('\n').includes('不猜测'));

    // Now simulate REAL controller responding WITHOUT pose/battery on dog2, and WITH scene-targets & pose on dog1
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            nodes: [
              { node_id: 'lite3-dog1', reported_health: 'Online', liveness: 'Reachable', contracts: ['mobility.legged.navigation@v1'] },
              { node_id: 'lite3-dog2', reported_health: 'Online', liveness: 'Unreachable', contracts: [] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/v1/state/records')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 1700000005000,
            records: [
              {
                semantic: 'reported',
                channel_id: 'physical-observation',
                object: { object_id: 'entity-lite3-dog1' },
                value: {
                  received_at_ms: 1700000004000,
                  value: {
                    physical_entity_id: 'entity-lite3-dog1',
                    battery: { percent: 72.4 },
                    posture: { reported_posture: 'standing' },
                    mapping: {
                      map_id: '1101_visual_dog2',
                      mode: 'localization',
                      reported_pose: { x: 6.8, y: -2.5, yaw: 1.57 },
                    },
                  },
                },
              },
              {
                semantic: 'reported',
                channel_id: 'scene-targets',
                object: { object_id: 'lite3-dog1' },
                value: {
                  value: {
                    definition_json: JSON.stringify({
                      map_binding: { map_id: '1101_visual_dog2' },
                      regions: [
                        {
                          annotation_id: 'anno.gate',
                          name: '公司门口',
                          points: [[6.34, -2.31], [8.64, -2.33], [8.64, -3.26], [6.85, -3.11]],
                        },
                      ],
                    }),
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, true);

    const realDog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1');
    const realDog2 = swarmState.devices.find((d) => d.id === 'lite3-dog2');
    assert.equal(realDog1?.status, 'ONLINE');
    assert.equal(realDog1?.batteryPercent, 72);
    assert.equal(realDog1?.posture, 'standing');
    assert.equal(realDog1?.mapId, '1101_visual_dog2');
    assert.deepEqual(realDog1?.pose, { x: 6.8, y: -2.5, theta: 1.57 });

    // Unreachable dog2 MUST be OFFLINE with undefined pose & undefined batteryPercent
    assert.equal(realDog2?.status, 'OFFLINE');
    assert.equal(realDog2?.pose, undefined);
    assert.equal(realDog2?.batteryPercent, undefined);

    // Real scene-targets polygon parsed cleanly
    assert.equal(swarmState.sceneRegions.length, 1);
    assert.equal(swarmState.sceneRegions[0].name, '公司门口');
    assert.equal(swarmState.sceneRegions[0].points.length, 4);
    assert.equal(swarmState.sharedMap.localizationVerified, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Switching to DEMO preserves saved custom ThinkPad endpoint in localStorage', () => {
  resetMockStorage();
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;

  switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
  assert.equal(localStorage.getItem('deaios_custom_endpoint'), 'https://192.168.20.113:8080');

  enableOfflineDemoMode();
  assert.equal(swarmState.modeType, 'DEMO');
  assert.equal(
    localStorage.getItem('deaios_custom_endpoint'),
    'https://192.168.20.113:8080',
    'Entering offline DEMO mode must not overwrite saved ThinkPad endpoint'
  );
});

test('Controller online status debounces single transient /v1/inventory failure and drops on second consecutive failure', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  let shouldSucceed = true;
  let shouldThrow = false;

  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/v1/inventory')) {
        if (shouldThrow) {
          throw new Error('transient timeout');
        }
        if (shouldSucceed) {
          return new Response(JSON.stringify({ nodes: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ records: [], revisions: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
    await new Promise((r) => setTimeout(r, 20));
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, true);

    // 1st transient failure while online keeps controllerOnline true
    shouldSucceed = false;
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, true);

    // 2nd consecutive failure marks controller offline
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, false);

    // Recovers immediately on success, and reset counter tolerates a subsequent thrown glitch once
    shouldSucceed = true;
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, true);

    shouldThrow = true;
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, true);

    shouldThrow = false;
    shouldSucceed = false;
    await fetchControllerInventory();
    assert.equal(swarmState.controllerOnline, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('DEMO human-in-the-loop collaborative tasks and reference photo attachments work end-to-end', async () => {
  resetMockStorage();
  enableOfflineDemoMode();

  const answerCountBefore = swarmState.chatAnswers.length;
  const assistTask = triggerDemoHumanTask('assist');
  assert.equal(swarmState.pendingHumanTasks.length, 1);
  assert.equal(swarmState.activeHumanTaskId, assistTask.executionId);

  const confirmRes = await respondToHumanTask(assistTask.executionId, 'confirm', '已推开门', true);
  assert.equal(confirmRes.ok, true);
  assert.equal(confirmRes.phase, 'COMPLETED');
  assert.ok(confirmRes.digest?.startsWith('sha256:demo-human-'));
  assert.equal(swarmState.pendingHumanTasks.length, 0);
  assert.equal(swarmState.activeHumanTaskId, null);
  assert.equal(swarmState.chatAnswers.length, answerCountBefore + 1);
  assert.ok(swarmState.chatAnswers[0].answerLines.join('\n').includes('已推开门'));

  const rejectTask = triggerDemoHumanTask('verify_arrival');
  const rejectRes = await respondToHumanTask(rejectTask.executionId, 'reject', '未发现到达', false);
  assert.equal(rejectRes.ok, true);
  assert.equal(rejectRes.phase, 'FAILED');
  assert.equal(swarmState.pendingHumanTasks.length, 0);

  const refRes = await captureAndAttachReferencePhoto('水杯参照');
  assert.equal(refRes.ok, true);
  assert.ok(swarmState.pendingReferencePhoto);
  assert.ok(swarmState.pendingReferencePhoto!.digest.startsWith('sha256:demo-ref-'));
  assert.equal(swarmState.pendingReferencePhoto!.uploadedToCluster, true);

  const draftRes = await createMissionRequest('让狗1去茶水间门口找水杯');
  assert.equal(draftRes.ok, true);
  assert.equal(swarmState.pendingReferencePhoto, null);
  const userContent = draftRes.data?.dialogue?.find((t: any) => t.speaker === 'User')?.content || '';
  assert.ok(userContent.includes('[参考图 Artifact: sha256:demo-ref-'));
});

test('Bundled 1101_visual_dog2 floorplan fallback activates only for matching live mapId in REAL mode', async () => {
  const bundled = getBundledFloorplanForMapId('1101_visual_dog2');
  assert.ok(bundled);
  assert.equal(bundled.widthPx, 799);
  assert.equal(bundled.heightPx, 780);
  assert.ok(Math.abs(bundled.resolution - 0.05) < 1e-6);
  assert.ok(Math.abs(bundled.originX - -11.844531) < 1e-5);
  assert.ok(Math.abs(bundled.originY - -13.457867) < 1e-5);
  assert.equal(bundled.matchReason, 'local_cache');
  assert.ok(bundled.pngDataUrl?.startsWith('data:image/png;base64,'));
  assert.equal(getBundledFloorplanForMapId('unknown_map'), null);
  assert.equal(getBundledFloorplanForMapId(''), null);

  resetMockStorage();
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    exitOfflineDemoMode('real_swarm');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(swarmState.clusterFloorplan, null);
    assert.equal(swarmState.mapData.has_map, false);

    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            nodes: [
              { node_id: 'lite3-dog1', reported_health: 'Online', liveness: 'Reachable', contracts: ['task.delegate@v1'] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/v1/state/records')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 1700000010000,
            records: [
              {
                semantic: 'reported',
                channel_id: 'physical-observation',
                object: { object_id: 'entity-lite3-dog1' },
                value: {
                  received_at_ms: 1700000009000,
                  value: {
                    physical_entity_id: 'entity-lite3-dog1',
                    battery: { percent: 91 },
                    posture: { reported_posture: 'down' },
                    mapping: {
                      map_id: '1101_visual_dog2',
                      mode: 'localization',
                      reported_pose: { x: -0.1, y: 0.02, yaw: -0.28 },
                    },
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.endsWith('/v1/maps')) {
        return new Response(
          JSON.stringify({
            revisions: [
              {
                status: 'Published',
                manifest: {
                  map_id: 'fused-explore-20261119',
                  revision_id: 'r1',
                  content_digest: 'sha256:fused1234',
                  byte_size: 119905,
                  media_type: 'application/gzip',
                  created_at_ms: 1795346851852,
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    await fetchControllerInventory();
    assert.equal(swarmState.clusterMapSync.status, 'loaded');
    assert.equal(swarmState.clusterMapSync.matchReason, 'local_cache');
    assert.equal(swarmState.clusterMapSync.loadedMapId, '1101_visual_dog2');
    const loadedFloorplan = swarmState.clusterFloorplan as ReturnType<typeof getBundledFloorplanForMapId>;
    assert.equal(loadedFloorplan?.widthPx, 799);
    assert.equal(loadedFloorplan?.heightPx, 780);
    assert.equal(swarmState.mapData.has_map, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('MissionCommander.vue, DeviceMesh.vue, and App.vue support AwaitingExecution, focused mission UI, and phone node status', async () => {
  const commanderSrc = readFileSync(resolve(process.cwd(), 'src/components/MissionCommander.vue'), 'utf8');
  const meshSrc = readFileSync(resolve(process.cwd(), 'src/components/DeviceMesh.vue'), 'utf8');
  const appSrc = readFileSync(resolve(process.cwd(), 'src/App.vue'), 'utf8');
  assert.ok(commanderSrc.includes('AwaitingExecution'));
  assert.ok(commanderSrc.includes('待授权执行'));
  assert.ok(commanderSrc.includes('待确认任务'));
  assert.ok(commanderSrc.includes('授权执行'));
  assert.ok(commanderSrc.includes('风险审批并下发'));
  assert.ok(commanderSrc.includes('查看历史指令'));
  assert.ok(commanderSrc.includes('查看历史执行记录'));
  assert.ok(meshSrc.includes('未接入'));
  assert.ok(meshSrc.includes('前往配网开启手机节点'));
  assert.ok(appSrc.includes("'AwaitingExecution'"));

  resetMockStorage();
  enableOfflineDemoMode();
  const created = await createMissionRequest('让狗1去公司门口');
  assert.equal(created.ok, true);
  const record = swarmState.missionRequests.find((r) => r.request_id === created.data.request_id)!;
  record.lifecycle = 'AwaitingExecution';
  const execRes = await executeMissionRequest(record.request_id, record.draft_revision, record.draft_digest!);
  assert.equal(execRes.ok, true);
  assert.equal(execRes.data.lifecycle, 'Accepted');
});

test('pollFastRobotPoses queries physical-observation channel, updates pose in-place, and appends trajectory', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  let currentPose = { x: 0.0, y: 0.0, yaw: 0.0 };
  let currentSeq = 100;
  let fastPollUrlHit = '';

  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('channel_id=physical-observation')) {
        fastPollUrlHit = u;
      }
      if (u.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            nodes: [
              { node_id: 'lite3-dog1', reported_health: 'Online', liveness: 'Reachable', contracts: ['task.delegate@v1'] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/v1/state/records')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 1700000020000 + currentSeq,
            records: [
              {
                semantic: 'reported',
                channel_id: 'physical-observation',
                object: { object_id: 'entity-lite3-dog1' },
                value: {
                  sequence: currentSeq,
                  received_at_ms: 1700000020000 + currentSeq,
                  value: {
                    physical_entity_id: 'entity-lite3-dog1',
                    battery: { percent: 85 },
                    posture: { reported_posture: 'standing' },
                    mapping: {
                      map_id: '1101_visual_dog2',
                      mode: 'localization',
                      reported_pose: { ...currentPose },
                    },
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.endsWith('/v1/maps')) {
        return new Response(JSON.stringify({ revisions: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
    await new Promise((r) => setTimeout(r, 20));
    await fetchControllerInventory();

    let dog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1')!;
    assert.deepEqual(dog1.pose, { x: 0.0, y: 0.0, theta: 0.0 });
    assert.equal(dog1.trajectory?.length, 1);

    currentPose = { x: 0.35, y: 0.05, yaw: 0.42 };
    currentSeq = 101;
    await pollFastRobotPoses();

    assert.ok(fastPollUrlHit.includes('include_stale=false&channel_id=physical-observation'));
    dog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1')!;
    assert.deepEqual(dog1.pose, { x: 0.35, y: 0.05, theta: 0.42 });
    assert.equal(dog1.trajectory?.length, 2);
    assert.deepEqual(dog1.trajectory?.[1], { x: 0.35, y: 0.05 });

    // Inventory refresh should preserve trajectory rather than wiping it
    currentPose = { x: 0.72, y: -0.1, yaw: -0.15 };
    currentSeq = 102;
    await fetchControllerInventory();
    dog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1')!;
    assert.deepEqual(dog1.pose, { x: 0.72, y: -0.1, theta: -0.15 });
    assert.equal(dog1.trajectory?.length, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchControllerInventory classifies phone-node-alpha as human_terminal before native phoneNodeId hydrates', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            nodes: [
              {
                node_id: 'phone-node-alpha',
                reported_health: 'Online',
                liveness: 'Reachable',
                contracts: [
                  'system.ping@v1',
                  'observation.acquire@v1',
                  'observation.patrol.verify-arrival@v1',
                  'human.assist@v1',
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/v1/state/records')) {
        return new Response(JSON.stringify({ records: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.endsWith('/v1/maps')) {
        return new Response(JSON.stringify({ revisions: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
    await new Promise((r) => setTimeout(r, 20));
    swarmState.phoneNodeId = 'node-phone-initializing';
    await fetchControllerInventory();

    const phone = swarmState.devices.find((d) => d.id === 'phone-node-alpha');
    assert.ok(phone, 'phone-node-alpha must be present in swarmState.devices');
    assert.equal(phone.kind, 'human_terminal');
    assert.equal(phone.name, '手机终端 (phone-node-alpha)');
    assert.equal(phone.status, 'ONLINE');
    assert.equal(phone.capabilities.length, 4);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('device role helpers, posture/status localization, clock-skew freshness, and queued mission alerts behave cleanly', async () => {
  resetMockStorage();

  // 1. Mobile robot & camera capability checks
  assert.equal(isMobileRobotDevice({ kind: 'legged_dog' }), true);
  assert.equal(isMobileRobotDevice({ kind: 'fixed_camera' }), false);
  assert.equal(isMobileRobotDevice({ kind: 'human_terminal' }), false);

  assert.equal(
    deviceSupportsCameraView({
      kind: 'fixed_camera',
      capabilities: [{ kind: 'Compute', contract: 'spatial.map.fuse@v0', detail: '', available: true }],
    }),
    false
  );
  assert.equal(
    deviceSupportsCameraView({
      kind: 'human_terminal',
      capabilities: [{ kind: 'Observation', contract: 'observation.acquire@v1', detail: '', available: true }],
    }),
    true
  );
  assert.equal(
    deviceSupportsCameraView({
      kind: 'legged_dog',
      capabilities: [{ kind: 'Mobility', contract: 'task.delegate@v1', detail: '', available: true }],
    }),
    true
  );

  // 2. Status & down posture Chinese labels
  assert.equal(formatDeviceStatusZh('ONLINE'), '在线');
  assert.equal(formatDeviceStatusZh('OFFLINE'), '离线');
  assert.equal(formatPostureZh('down').label, '趴卧 (down)');
  assert.equal(formatPostureZh('standing').label, '站立 (standing)');

  // 3. Server-relative observation age immune to clock skew between phone Date.now() and ThinkPad
  const skewedAge = computeLiveObservationAgeMs(
    {
      observationAgeMs: 1200,
      observationSyncedAtMs: 1_000_000,
      receivedAtMs: 9_999_999,
    },
    1_000_500,
    false
  );
  assert.equal(skewedAge, 1700);

  // 4. Queued mission detection when Running mission is stuck in Ready without attempts
  assert.equal(
    isMissionQueuedWithoutDispatch({
      id: 'mission-queued-1',
      objective: '让 dog2 前往 王老师办公室门口',
      contract: 'mission.intelligence@v0.5',
      submittedAtMs: Date.now(),
      lifecycle: 'Running',
      tasks: [{ task_id: 'reach-office-entrance', status: 'Ready' }],
      waitingTasks: { 'reach-office-entrance': 68926 },
      attempts: [],
    }),
    true
  );
  assert.equal(
    isMissionQueuedWithoutDispatch({
      id: 'mission-active-1',
      objective: '让 dog1 前往 公司门口',
      contract: 'mission.intelligence@v0.5',
      submittedAtMs: Date.now(),
      lifecycle: 'Running',
      tasks: [{ task_id: 'reach-company-entrance', status: 'Active' }],
      attempts: [
        {
          execution_id: 'exec-1',
          node_id: 'lite3-dog1',
          status: 'Running',
          phase: 'EXECUTING',
          task_id: 'reach-company-entrance',
        },
      ],
    }),
    false
  );

  // 5. Grounded Q&A identifies ThinkPad and phone as non-positioned nodes rather than missing localization
  enableOfflineDemoMode();
  swarmState.devices.push({
    id: 'thinkpad-spatial-fusion',
    name: 'thinkpad-spatial-fusion',
    kind: 'fixed_camera',
    status: 'ONLINE',
    ip: 'N/A',
    currentMode: 'Online (Reachable)',
    hasActiveMap: false,
    capabilities: [],
  });
  const ans = await askGroundedQuestion('当前地图和各个节点位置在哪里？');
  const combined = ans.answerLines.join('\n');
  assert.ok(combined.includes('thinkpad-spatial-fusion [在线] 固定算力节点（无需空间定位）'));
  assert.ok(!combined.includes('thinkpad-spatial-fusion [在线] 当前未上报空间定位坐标'));

  // 6. focusMapOnDevice does not activate follow cam on a device without finite coordinates
  focusMapOnDevice('thinkpad-spatial-fusion');
  assert.equal(swarmState.selectedDeviceId, 'thinkpad-spatial-fusion');
  assert.equal(swarmState.followDeviceId, null);

  // 7. pollFastRobotPoses must not repopulate pose on OFFLINE devices
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          observed_at_ms: 1700000030000,
          records: [
            {
              semantic: 'reported',
              channel_id: 'physical-observation',
              object: { object_id: 'entity-lite3-dog1' },
              value: {
                sequence: 999,
                received_at_ms: 1700000029500,
                value: {
                  physical_entity_id: 'entity-lite3-dog1',
                  mapping: {
                    map_id: '1101_visual_dog2',
                    reported_pose: { x: 4.5, y: 1.2, yaw: 0.5 },
                  },
                },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    swarmState.modeType = 'REAL';
    swarmState.controllerOnline = true;
    swarmState.devices = [
      {
        id: 'lite3-dog1',
        name: 'lite3-dog1',
        kind: 'legged_dog',
        status: 'OFFLINE',
        ip: 'N/A',
        currentMode: 'Online (Unreachable)',
        hasActiveMap: false,
        capabilities: [],
      },
    ];
    await pollFastRobotPoses();
    assert.equal(swarmState.devices[0].pose, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('mission tracking prevents phantom running count for old Accepted requests, preserves start time, and clears history cleanly', () => {
  resetMockStorage();
  swarmState.modeType = 'REAL';
  swarmState.trackedMissions = [];
  swarmState.missionRequests = [];

  // 1. Old Accepted mission request from yesterday (> 2 minutes old) without synced lifecycle
  const now = new Date(2026, 10, 25, 9, 15, 0).getTime();
  const yesterdayTs = new Date(2026, 10, 24, 17, 41, 0).getTime();
  upsertMissionRequest({
    request_id: 'req-old-accepted-1',
    mission_id: 'mission-old-1',
    lifecycle: 'Accepted',
    dialogue: [{ turn_id: 't1', speaker: 'User', kind: 'Instruction', content: '让狗1前往公司门口', created_at_ms: yesterdayTs }],
    draft_revision: 1,
    approval_required: true,
    approval_reasons: [],
    issues: [],
    created_at_ms: yesterdayTs,
    updated_at_ms: yesterdayTs,
  });

  const oldTracked = swarmState.trackedMissions.find((m) => m.id === 'mission-old-1');
  assert.ok(oldTracked);
  assert.equal(oldTracked.submittedAtMs, yesterdayTs);
  assert.equal(isActiveTrackedMission(oldTracked, now), false, 'Old unverified Accepted request must not inflate running count');

  // 2. Old Cancelling mission (> 6 hours old) is also folded out of runningMissions
  assert.equal(
    isActiveTrackedMission(
      {
        id: 'mission-stuck-cancel',
        objective: 'old cancel',
        contract: 'task.delegate@v1',
        submittedAtMs: now - 7 * 60 * 60 * 1000,
        lifecycle: 'Cancelling',
      },
      now
    ),
    false
  );

  // 3. Genuine fresh running mission stays active & survives clearHistoricalTrackedMissions()
  const todayActiveTs = new Date(2026, 10, 25, 9, 10, 5).getTime();
  swarmState.trackedMissions.push({
    id: 'mission-live-today',
    objective: '让狗2前往茶水间门口',
    contract: 'mission.intelligence@v0.5',
    submittedAtMs: todayActiveTs,
    lifecycle: 'Running',
  });
  swarmState.trackedMissions.push({
    id: 'mission-done-yesterday',
    objective: '已完成历史任务',
    contract: 'mission.intelligence@v0.5',
    submittedAtMs: yesterdayTs,
    lifecycle: 'Completed',
  });

  const liveM = swarmState.trackedMissions.find((m) => m.id === 'mission-live-today')!;
  assert.equal(isActiveTrackedMission(liveM, now), true);

  // 4. Start-time formatting
  assert.equal(formatMissionStartTime(todayActiveTs, now), '今天 09:10:05');
  assert.equal(formatMissionStartTime(yesterdayTs, now), '昨天 17:41');
  assert.equal(formatMissionStartTime(new Date(2026, 10, 20, 14, 5, 0).getTime(), now), '11-20 14:05');
  assert.equal(formatMissionStartTime(0, now), '');

  // 5. Clearing history removes completed & expired items while keeping active running missions
  const removed = clearHistoricalTrackedMissions();
  assert.equal(removed, 2);
  assert.deepEqual(
    swarmState.trackedMissions.map((m) => m.id),
    ['mission-live-today']
  );
});

test('in-flight mission command does not trigger pending reconciliation fence unless network fails or restarts', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  try {
    swarmState.modeType = 'REAL';
    swarmState.pendingCommand = null;
    localStorage.setItem('deaios_custom_endpoint', 'https://192.168.20.113:8080');

    // 1. In-flight POST must show status='in_flight' until HTTP 201 resolves, then clear completely
    let resolvePost!: (val: Response) => void;
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        resolvePost = resolve;
      })) as typeof fetch;

    const createPromise = createMissionRequest('让狗2去茶水间门口');
    const pendingInFlight = swarmState.pendingCommand as any;
    assert.equal(pendingInFlight?.status, 'in_flight');
    const persistedInFlight = JSON.parse(localStorage.getItem('deaios_pending_command') || '{}');
    assert.equal(persistedInFlight.status, 'in_flight');

    // Duplicate concurrent send while in_flight is rejected calmly without switching to pending
    const dupRes = await createMissionRequest('重复发送');
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.status, 409);
    assert.match(String(dupRes.error), /等待中枢响应/);

    resolvePost(
      new Response(
        JSON.stringify({
          request_id: 'req-inflight-1',
          mission_id: '',
          lifecycle: 'AwaitingApproval',
          dialogue: [],
          draft_revision: 1,
          approval_required: false,
          approval_reasons: [],
          issues: [],
          created_at_ms: Date.now(),
          updated_at_ms: Date.now(),
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const created = await createPromise;
    assert.equal(created.ok, true);
    assert.equal(swarmState.pendingCommand, null);
    assert.equal(localStorage.getItem('deaios_pending_command'), null);

    // 2. Network/transport failure (status === 0) escalates to status='pending' reconciliation fence
    globalThis.fetch = (async () => {
      throw new Error('ECONNABORTED');
    }) as typeof fetch;
    const failRes = await createMissionRequest('断网测试任务');
    assert.equal(failRes.ok, false);
    assert.equal(failRes.status, 0);
    const pendingAfterFail = swarmState.pendingCommand as any;
    assert.equal(pendingAfterFail?.status, 'pending');
    assert.ok(pendingAfterFail?.errorDetail);

    // 3. Switching back into REAL mode after an interrupted in_flight command promotes it to pending
    localStorage.setItem(
      'deaios_pending_command',
      JSON.stringify({
        method: 'POST',
        path: '/v1/mission-requests',
        idempotencyKey: 'mobile-interrupted-1',
        createdAtMs: Date.now(),
        description: '中断恢复测试',
        status: 'in_flight',
      })
    );
    switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
    const promoted = swarmState.pendingCommand as any;
    assert.equal(promoted?.status, 'pending');
    assert.equal(promoted?.idempotencyKey, 'mobile-interrupted-1');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchControllerInventory preserves fresher concurrent pose from pollFastRobotPoses', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  try {
    switchEnvironment('custom', 'https://192.168.20.113:8080', 'http://192.168.20.113:8095', 50051);
    swarmState.controllerOnline = true;
    swarmState.devices = [
      {
        id: 'lite3-dog2',
        name: 'lite3-dog2',
        kind: 'legged_dog',
        status: 'ONLINE',
        ip: '127.0.0.1',
        currentMode: 'Online (Reachable)',
        hasActiveMap: true,
        mapId: '1101_visual_dog2',
        receivedAtMs: 2000000,
        pose: { x: 4.5, y: -1.2, theta: 0.4 },
        posture: 'trotting',
        batteryPercent: 88,
        trajectory: [{ x: 4.0, y: -1.0 }, { x: 4.5, y: -1.2 }],
        capabilities: [],
      },
    ];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 2000100,
            nodes: [
              { node_id: 'lite3-dog2', name: 'lite3-dog2', reported_health: 'Online', liveness: 'Reachable' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/v1/state/records')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 2000100,
            records: [
              {
                channel_id: 'physical-observation',
                object: { class: 'world', object_type: 'robot-physical-observation', object_id: 'entity-lite3-dog2' },
                semantic: 'reported',
                stale: false,
                value: {
                  received_at_ms: 1998000,
                  value: {
                    physical_entity_id: 'entity-lite3-dog2',
                    battery: { percent: 87 },
                    posture: { reported_posture: 'standing' },
                    mapping: { map_id: '1101_visual_dog2', reported_pose: { x: 1.0, y: 0.0, theta: 0.0 } },
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ revisions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    await fetchControllerInventory();
    const dog2 = swarmState.devices.find((d) => d.id === 'lite3-dog2');
    assert.ok(dog2);
    assert.equal(dog2.receivedAtMs, 2000000);
    assert.deepEqual(dog2.pose, { x: 4.5, y: -1.2, theta: 0.4 });
    assert.equal(dog2.posture, 'trotting');
    assert.equal(dog2.batteryPercent, 88);
    assert.equal(dog2.trajectory?.length, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('captureAndAttachReferencePhoto supports preview-before-attach mode via attachImmediately=false', async () => {
  resetMockStorage();
  enableOfflineDemoMode();
  clearPendingReferencePhoto();

  const res = await captureAndAttachReferencePhoto('测试图', { attachImmediately: false });
  assert.equal(res.ok, true);
  assert.ok(res.attachment);
  assert.equal(res.attachment.label, '测试图');
  assert.equal(swarmState.pendingReferencePhoto, null, 'Must not attach before user confirms preview');

  setPendingReferencePhoto(res.attachment);
  const attached = swarmState.pendingReferencePhoto as any;
  assert.equal(attached?.digest, res.attachment.digest);
  clearPendingReferencePhoto();
  assert.equal(swarmState.pendingReferencePhoto, null);
});

test('extractActiveSlotLocks parses Blocked group-commitment, ignores terminal/stale records, and clears on Released', async () => {
  const activeRecords = [
    {
      channel_id: 'group-commitment',
      object: { class: 'roboguide', object_type: 'execution-group', object_id: 'group-mission-e0d4ae23' },
      semantic: 'committed',
      stale: false,
      value: {
        value: {
          lifecycle: 'Blocked',
          mission_id: 'mission-e0d4ae23',
          assignments: [
            {
              node_id: 'lite3-dog1',
              resource_ids: ['dog1-pilot-task-slot'],
              role_id: 'navigate-wp1',
              task_id: 'dog1-nav-south-wp1',
            },
          ],
        },
      },
    },
    {
      channel_id: 'group-commitment',
      object: { class: 'roboguide', object_type: 'execution-group', object_id: 'group-mission-done' },
      semantic: 'committed',
      stale: false,
      value: {
        value: {
          lifecycle: 'Released',
          mission_id: 'mission-done',
          assignments: [{ node_id: 'lite3-dog2', resource_ids: ['dog2-pilot-task-slot'] }],
        },
      },
    },
    {
      channel_id: 'group-commitment',
      object: { class: 'roboguide', object_type: 'execution-group', object_id: 'group-mission-stale' },
      semantic: 'committed',
      stale: true,
      value: {
        value: {
          lifecycle: 'Blocked',
          mission_id: 'mission-stale',
          assignments: [{ node_id: 'lite3-dog2', resource_ids: ['dog2-pilot-task-slot'] }],
        },
      },
    },
  ];

  const locks = extractActiveSlotLocks(activeRecords);
  assert.equal(locks.size, 1);
  const dog1Lock = locks.get('lite3-dog1');
  assert.ok(dog1Lock);
  assert.equal(dog1Lock.missionId, 'mission-e0d4ae23');
  assert.equal(dog1Lock.lifecycle, 'Blocked');
  assert.deepEqual(dog1Lock.resourceIds, ['dog1-pilot-task-slot']);
  assert.equal(locks.get('lite3-dog2'), undefined);

  // Verify end-to-end binding and clearing during fetchControllerInventory()
  resetMockStorage();
  let phase: 'blocked' | 'released' = 'blocked';
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 3000100,
            nodes: [
              { node_id: 'lite3-dog1', name: 'lite3-dog1', reported_health: 'Online', liveness: 'Reachable' },
              { node_id: 'lite3-dog2', name: 'lite3-dog2', reported_health: 'Online', liveness: 'Reachable' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/v1/state/records')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 3000100,
            records: phase === 'blocked' ? activeRecords : [{ ...activeRecords[0], value: { value: { lifecycle: 'Released', mission_id: 'mission-e0d4ae23', assignments: activeRecords[0].value.value.assignments } } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ revisions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    swarmState.modeType = 'REAL';
    swarmState.controllerEndpoint = 'https://192.168.20.113:8080';
    swarmState.devices = [];

    await fetchControllerInventory();
    const dog1 = swarmState.devices.find((d) => d.id === 'lite3-dog1');
    const dog2 = swarmState.devices.find((d) => d.id === 'lite3-dog2');
    assert.equal(dog1?.slotLock?.missionId, 'mission-e0d4ae23');
    assert.equal(dog2?.slotLock, undefined);

    phase = 'released';
    await fetchControllerInventory();
    const dog1After = swarmState.devices.find((d) => d.id === 'lite3-dog1');
    assert.equal(dog1After?.slotLock, undefined, 'slotLock must clear once group-commitment becomes Released');

    // Regression: transient /v1/state/records 503 must preserve existing slotLock (even on OFFLINE node)
    phase = 'blocked';
    await fetchControllerInventory();
    assert.equal(swarmState.devices.find((d) => d.id === 'lite3-dog1')?.slotLock?.missionId, 'mission-e0d4ae23');
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/inventory')) {
        return new Response(
          JSON.stringify({
            observed_at_ms: 3000200,
            nodes: [
              { node_id: 'lite3-dog1', name: 'lite3-dog1', reported_health: 'Online', liveness: 'Unreachable' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/v1/state/records')) {
        return new Response('upstream unavailable', { status: 503 });
      }
      return new Response(JSON.stringify({ revisions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    await fetchControllerInventory();
    const dog1Transient = swarmState.devices.find((d) => d.id === 'lite3-dog1');
    assert.equal(dog1Transient?.status, 'OFFLINE');
    assert.equal(
      dog1Transient?.slotLock?.missionId,
      'mission-e0d4ae23',
      'Transient /v1/state/records failure must not wipe existing slotLock'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('inspectAndReleaseDeviceSlot distinguishes normal cancel, SafetyStop admin settlement, and Unknown lock', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  let scenario: 'running' | 'safety_terminal' | 'safety_unknown' = 'running';
  let cancelCalled = false;

  try {
    swarmState.modeType = 'REAL';
    swarmState.controllerEndpoint = 'https://192.168.20.113:8080';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.includes('/recovery')) {
        if (scenario === 'running') {
          return new Response(JSON.stringify({ status: 'Running', ownership_retained: false, isolation: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            status: 'Cancelling',
            ownership_retained: true,
            review_due: true,
            isolation: { source: 'SafetyStop', generation: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/execution-attempts')) {
        const status =
          scenario === 'safety_unknown' ? 'Unknown' : scenario === 'safety_terminal' ? 'Cancelled' : 'Running';
        return new Response(
          JSON.stringify({ attempts: [{ execution_id: 'attempt-1', node_id: 'lite3-dog1', status }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/cancel') && method === 'POST') {
        cancelCalled = true;
        return new Response(JSON.stringify({ status: 'Cancelling' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/v1/inventory')) {
        return new Response(JSON.stringify({ nodes: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const r1 = await inspectAndReleaseDeviceSlot('lite3-dog1', 'mission-run-1');
    assert.equal(r1.ok, true);
    assert.equal(cancelCalled, true);

    scenario = 'safety_terminal';
    cancelCalled = false;
    const r2 = await inspectAndReleaseDeviceSlot('lite3-dog1', 'mission-ss-1');
    assert.equal(r2.ok, false);
    assert.equal(r2.requiresAdminSettlement, true);
    assert.equal(r2.hasUnknownAttempt, false);
    assert.equal(cancelCalled, false);
    assert.ok(r2.message.includes('rg-fleet-preflight --clean-slots --confirm-stopped'));

    scenario = 'safety_unknown';
    const r3 = await inspectAndReleaseDeviceSlot('lite3-dog1', 'mission-ss-unk');
    assert.equal(r3.ok, false);
    assert.equal(r3.requiresAdminSettlement, true);
    assert.equal(r3.hasUnknownAttempt, true);
    assert.ok(r3.message.includes('Unknown'));

    // Regression: /recovery 503 must abort without blindly firing POST /cancel
    cancelCalled = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/cancel') && (init?.method || 'GET').toUpperCase() === 'POST') {
        cancelCalled = true;
      }
      return new Response('controller busy', { status: 503 });
    }) as typeof fetch;
    const rErr = await inspectAndReleaseDeviceSlot('lite3-dog1', 'mission-net-err');
    assert.equal(rErr.ok, false);
    assert.equal(rErr.status, 503);
    assert.equal(cancelCalled, false, 'Must not blindly call POST /cancel when /recovery fails');

    // Regression: invalid missionId with path traversal/illegal chars rejected before request
    const rBad = await inspectAndReleaseDeviceSlot('lite3-dog1', '../bad id');
    assert.equal(rBad.ok, false);
    assert.equal(rBad.status, 400);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('formatArtifactFetchError and fetchRemoteArtifact distinguish HTTP 403, 404, and mTLS failures', async () => {
  const msg403 = formatArtifactFetchError(403, undefined, 'orphan CAS bytes require an explicit digest grant');
  assert.ok(msg403.includes('HTTP 403') && msg403.includes('--sync-mobile-photo-authz'));

  const msg404 = formatArtifactFetchError(404);
  assert.ok(msg404.includes('HTTP 404') && msg404.includes(':8090'));

  const msgTls = formatArtifactFetchError(0, 'SSLHandshakeException: UnknownIssuer');
  assert.ok(msgTls.includes('mTLS') && msgTls.includes(':8090'));

  resetMockStorage();
  const origFetch = globalThis.fetch;
  try {
    swarmState.modeType = 'REAL';
    swarmState.controllerEndpoint = 'https://192.168.20.113:8080';
    globalThis.fetch = (async () =>
      new Response('{"error":"orphan CAS bytes require an explicit digest grant"}', {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const res = await fetchRemoteArtifact(
      'sha256:d922e635d6b159bae064415f389e9278f3c6a325390734f621631c0f96a69c5b'
    );
    assert.equal(res.ok, false);
    assert.ok(res.error?.includes('HTTP 403') && res.error?.includes('--sync-mobile-photo-authz'));

    // Regression: fetchLatestNodeCapture preserves direct :8090 403 hint even if /v1/memories fails
    swarmState.devices = [
      {
        id: 'lite3-dog2',
        name: 'lite3-dog2',
        kind: 'legged_dog',
        status: 'ONLINE',
        ip: '127.0.0.1',
        currentMode: 'Online',
        hasActiveMap: true,
        latestCaptureDigest: 'sha256:d922e635d6b159bae064415f389e9278f3c6a325390734f621631c0f96a69c5b',
        capabilities: [],
      },
    ];
    const latest = await fetchLatestNodeCapture('lite3-dog2');
    assert.equal(latest.ok, false);
    assert.ok(
      latest.error?.includes('HTTP 403') && latest.error?.includes('--sync-mobile-photo-authz'),
      `Expected preserved 403 hint, got: ${latest.error}`
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('observePendingCommand distinguishes executing-in-progress, interrupted, complete reconciliation wrapper, and 404 auto-clear', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  try {
    swarmState.modeType = 'REAL';
    swarmState.controllerEndpoint = 'https://192.168.20.113:8080';
    swarmState.missionRequests = [];

    const setFence = (key: string) => {
      swarmState.pendingCommand = {
        method: 'POST',
        path: '/v1/mission-requests',
        idempotencyKey: key,
        createdAtMs: Date.now(),
        description: '创建新任务：测试',
        status: 'pending',
      };
    };

    // 1. pending + executing=true -> keeps fence, upserts progress, tells user MI is still planning
    setFence('mobile-test-exec-1');
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: 'pending',
          executing: true,
          request_id: 'request-inprog-1',
          progress: {
            request_id: 'request-inprog-1',
            mission_id: 'mission-inprog-1',
            lifecycle: 'Interpreting',
            dialogue: [],
            draft_revision: 0,
            approval_required: false,
            approval_reasons: [],
            issues: [],
            created_at_ms: 1000,
            updated_at_ms: 1001,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const r1 = await observePendingCommand(false);
    assert.equal(r1.ok, true);
    assert.equal(r1.clearedFence, false);
    assert.ok(r1.title?.includes('仍在规划'));
    assert.ok(swarmState.pendingCommand !== null, 'Fence stays active while MI is executing');
    assert.ok(swarmState.missionRequests.some((m) => m.request_id === 'request-inprog-1'));

    // 2. complete with reconciliation_required wrapper -> upserts nested request & clears fence
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: 'complete',
          executing: false,
          response: {
            status: 'reconciliation_required',
            request_id: 'request-inprog-1',
            request: {
              request_id: 'request-inprog-1',
              mission_id: 'mission-inprog-1',
              lifecycle: 'Failed',
              dialogue: [],
              draft_revision: 0,
              approval_required: false,
              approval_reasons: [],
              issues: ['provider request failed: The read operation timed out'],
              created_at_ms: 1000,
              updated_at_ms: 2000,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const r2 = await observePendingCommand(true);
    assert.equal(r2.ok, true);
    assert.equal(r2.clearedFence, true);
    assert.equal(swarmState.pendingCommand, null);
    assert.equal(
      swarmState.missionRequests.find((m) => m.request_id === 'request-inprog-1')?.lifecycle,
      'Failed'
    );

    // 3. HTTP 404 -> auto-clears fence and returns ok=true with clear explanation
    setFence('mobile-test-404');
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'unknown HTTP command identity' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const r3 = await observePendingCommand(false);
    assert.equal(r3.ok, true);
    assert.equal(r3.clearedFence, true);
    assert.equal(swarmState.pendingCommand, null);
    assert.ok(r3.title?.includes('围栏已解除'));
  } finally {
    globalThis.fetch = origFetch;
  }
});
