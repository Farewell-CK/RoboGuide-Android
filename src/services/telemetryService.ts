import { reactive } from 'vue';
import { Capacitor } from '@capacitor/core';
import type {
  ActiveMission,
  AppTab,
  CapabilitySummary,
  ChatAnswerCard,
  ClarificationQuestion,
  ClusterSecurityConfig,
  DeviceKind,
  DeviceSlotLock,
  DeviceTelemetry,
  EnvProfileConfig,
  EnvProfileType,
  HumanTaskItem,
  HumanTaskKind,
  MapData,
  MapSegment,
  MapViewState,
  MissionRequestItem,
  PendingCommandFence,
  PreflightCheckResult,
  ReferencePhotoAttachment,
  SceneTargetRegion,
  SharedMapInfo,
  TargetGoal,
  TrackedMission
} from '../types/swarm';
export type { DeviceSlotLock, ReferencePhotoAttachment };
import {
  computeMapBounds,
  distanceMeters,
  formatYawDeg,
  nearestRegion,
  parseSceneTargetRegions
} from './mapUtils';
import {
  buildClusterFloorplanFromBundle,
  parseClusterMapsCatalog,
  selectClusterMapRevision,
  type ClusterMapRevisionEntry,
  type ClusterMapSyncState,
  type ClusterOccupancyFloorplan
} from './clusterMapUtils';
import { PhoneNode, type ExecutionJournalRecord, type HumanTaskPayload, type NodeStatus } from './phoneNodePlugin';
import { getBundledFloorplanForMapId } from './bundledFloorplanData';

export const DEMO_MAP_ID = '1101_visual_dog2';

export const DEMO_SCENE_DEFINITION = {
  schema_version: 'roboguide.world.scene-targets/v0.2',
  map_binding: {
    map_id: DEMO_MAP_ID,
    frame_id: 'map'
  },
  regions: [
    {
      annotation_id: 'anno.start_001',
      name: '起点',
      kind: 'staging',
      points: [[0.20, 0.02], [1.62, -0.01], [1.57, -1.14], [-0.06, -1.04]]
    },
    {
      annotation_id: 'anno.2637f95d',
      name: '公司门口',
      kind: 'entrance',
      points: [[6.34, -2.31], [8.64, -2.33], [8.64, -3.26], [6.85, -3.11]]
    },
    {
      annotation_id: 'anno.2cb4c8ba',
      name: '茶水间门口',
      kind: 'pantry',
      points: [[10.66, 0.29], [11.95, 0.17], [11.93, 0.89], [10.84, 0.99]]
    },
    {
      annotation_id: 'anno.9a31f4c2',
      name: '男卫生间门口',
      kind: 'restroom',
      points: [[9.61, 1.85], [11.40, 1.63], [11.44, 2.65], [10.04, 2.73]]
    },
    {
      annotation_id: 'anno.a5d2efa9',
      name: '电梯口',
      kind: 'elevator',
      points: [[13.34, -0.04], [14.43, -0.12], [14.78, 0.52], [13.41, 0.68]]
    },
    {
      annotation_id: 'anno.4c5ac08a',
      name: '王老师办公室门口',
      kind: 'office',
      points: [[6.52, -6.41], [8.09, -6.93], [8.77, -5.77], [6.78, -5.33]]
    },
    {
      annotation_id: 'anno.23fe6c4b',
      name: '李老师办公室门口',
      kind: 'office',
      points: [[11.40, -6.16], [13.21, -6.23], [13.10, -7.14], [11.48, -7.06]]
    }
  ]
};

export const DEMO_SCENE_REGIONS: SceneTargetRegion[] = parseSceneTargetRegions(
  DEMO_SCENE_DEFINITION,
  DEMO_MAP_ID,
  'lite3-dog1'
);

export const DEMO_CORRIDORS: MapSegment[] = [
  {
    id: 'office-corridor-shell',
    label: '办公区共享走廊轮廓 (DEMO)',
    kind: 'corridor',
    closed: true,
    points: [
      [-0.4, 1.2],
      [9.4, 1.2],
      [9.4, 3.0],
      [11.7, 3.0],
      [11.7, 1.2],
      [15.1, 1.2],
      [15.1, -1.3],
      [8.9, -1.3],
      [8.9, -5.1],
      [13.6, -5.1],
      [13.6, -7.4],
      [6.1, -7.4],
      [6.1, -1.3],
      [-0.4, -1.3]
    ]
  },
  {
    id: 'corridor-main-spine',
    kind: 'waypoint',
    closed: false,
    points: [[0.8, -0.45], [7.55, -0.45], [14.0, 0.28]]
  },
  {
    id: 'corridor-south-spine',
    kind: 'waypoint',
    closed: false,
    points: [[7.55, -0.45], [7.55, -6.1], [12.3, -6.5]]
  },
  {
    id: 'corridor-restroom-spur',
    kind: 'waypoint',
    closed: false,
    points: [[10.65, 0.35], [10.65, 2.15]]
  }
];

export const DEMO_WAYPOINTS: Array<{ name: string; x: number; y: number }> = [
  { name: '起点前', x: 0.85, y: -0.52 },
  { name: '主走廊中段', x: 4.2, y: -0.45 },
  { name: '主十字路口', x: 7.55, y: -0.45 },
  { name: '茶水间通道', x: 11.2, y: 0.42 },
  { name: '电梯厅前', x: 13.85, y: 0.28 },
  { name: '南翼过道', x: 7.65, y: -2.75 },
  { name: '南走廊转角', x: 7.65, y: -6.0 }
];

export interface SwarmState {
  currentProfile: EnvProfileType;
  profiles: Record<EnvProfileType, EnvProfileConfig>;
  modeType: 'DEMO' | 'REAL';
  activeTab: AppTab;
  requestedTab: AppTab;
  selectedRegionId: string | null;
  composerPrefill: string;
  composerPrefillMode: 'plan' | 'ask';
  composerPrefillNonce: number;
  controllerOnline: boolean;
  controllerEndpoint: string;
  missionServiceUrl: string;
  enableEdgeNode: boolean;
  grpcPort: number;
  videoStreamBaseUrl: string;
  phoneNodeId: string;
  nodeStatus: NodeStatus;
  journalRecords: ExecutionJournalRecord[];
  trackedMissions: TrackedMission[];
  missionRequests: MissionRequestItem[];
  sceneRegions: SceneTargetRegion[];
  sharedMap: SharedMapInfo;
  mapViewState: MapViewState;
  chatAnswers: ChatAnswerCard[];
  pendingCommand: PendingCommandFence | null;
  showDeviceDrawer: boolean;
  eStopTriggered: boolean;
  selectedDeviceId: string | null;
  followDeviceId: string | null;
  activeGoal: TargetGoal | null;
  activeMission: ActiveMission | null;
  activeClarification: ClarificationQuestion | null;
  mapData: MapData;
  devices: DeviceTelemetry[];
  humanPose: { x: number; y: number; theta: number };
  showEnvSettings: boolean;
  showFpvModal: boolean;
  fpvDeviceId: string | null;
  inventoryLastUpdatedMs: number;
  clusterMapCatalog: ClusterMapRevisionEntry[];
  clusterFloorplan: ClusterOccupancyFloorplan | null;
  clusterMapSync: ClusterMapSyncState;
  previewClusterMapId: string | null;
  pendingHumanTasks: HumanTaskItem[];
  activeHumanTaskId: string | null;
  pendingReferencePhoto: ReferencePhotoAttachment | null;
}

const DEFAULT_PROFILES: Record<EnvProfileType, EnvProfileConfig> = {
  real_swarm: {
    id: 'real_swarm',
    name: '实机集群 (RoboGuide Controller)',
    badge: '实机',
    description: '通过 gRPC NodeSession 与 HTTP Control Plane 正式接入 RoboGuide',
    controllerEndpoint: 'http://127.0.0.1:8080',
    videoStreamBaseUrl: 'http://127.0.0.1:8092',
    artifactPort: 8090,
    isSimulated: false
  },
  isaac_sim: {
    id: 'isaac_sim',
    name: '双狗共享地图演示 (离线 DEMO)',
    badge: 'DEMO',
    description: '1101_visual_dog2 办公区共享地图离线演示: lite3-dog1 + lite3-dog2 双狗巡检与对话',
    controllerEndpoint: 'http://127.0.0.1:8080',
    videoStreamBaseUrl: 'http://127.0.0.1:8095',
    artifactPort: 8090,
    isSimulated: true
  },
  standalone_thor2: {
    id: 'standalone_thor2',
    name: '单机直连调试 (Robonix Host)',
    badge: '单机',
    description: '直连机载端 Robonix WebUI 端口 (127.0.0.1:8092)',
    controllerEndpoint: 'http://127.0.0.1:8092',
    videoStreamBaseUrl: 'http://127.0.0.1:8092',
    artifactPort: 8090,
    isSimulated: false
  },
  custom: {
    id: 'custom',
    name: '自定义中枢 (Custom Endpoint)',
    badge: '自定义',
    description: '手动指定局域网或 WSL DEAIOS Controller IP 与端口',
    controllerEndpoint: 'http://127.0.0.1:8080',
    videoStreamBaseUrl: 'http://127.0.0.1:8095',
    artifactPort: 8090,
    isSimulated: false
  }
};

function createDemoDevices(): DeviceTelemetry[] {
  const now = Date.now();
  return [
    {
      id: 'lite3-dog1',
      name: '[DEMO] lite3-dog1 (领航巡检)',
      physicalEntityId: 'entity-lite3-dog1',
      roleTag: 'DEMO巡检',
      kind: 'legged_dog',
      status: 'ONLINE',
      ip: '192.168.20.201 (DEMO)',
      batteryPercent: 58,
      batteryVoltage: 24.4,
      temperatureC: 39.2,
      posture: 'trotting',
      mapId: DEMO_MAP_ID,
      mapMode: 'localization',
      receivedAtMs: now,
      observationAgeMs: 240,
      connectivity: { transport: 'wifi', rssiDbm: -52, linkSpeedMbps: 433 },
      pose: { x: 1.45, y: -0.56, theta: 0.02 },
      trajectory: [
        { x: 0.45, y: -0.58 },
        { x: 0.85, y: -0.57 },
        { x: 1.15, y: -0.56 },
        { x: 1.45, y: -0.56 }
      ],
      linearVelocity: 0.42,
      angularVelocity: 0.0,
      currentMode: 'patrol (DEMO)',
      hasActiveMap: true,
      capabilities: [
        { kind: 'Mobility', contract: 'mobility.legged.navigation@v1', detail: '走廊自主巡航与定点停靠 (DEMO)', available: true },
        { kind: 'Observation', contract: 'observation.camera.capture@v1', detail: '前视广角抓拍与深度感知 (DEMO)', available: true },
        { kind: 'Compute', contract: 'localization.rtabmap@v1', detail: `${DEMO_MAP_ID} 共享定位`, available: true }
      ]
    },
    {
      id: 'lite3-dog2',
      name: '[DEMO] lite3-dog2 (协同观测)',
      physicalEntityId: 'entity-lite3-dog2',
      roleTag: 'DEMO伴随',
      kind: 'legged_dog',
      status: 'ONLINE',
      ip: '192.168.20.202 (DEMO)',
      batteryPercent: 34,
      batteryVoltage: 23.6,
      temperatureC: 41.0,
      posture: 'standing',
      mapId: DEMO_MAP_ID,
      mapMode: 'localization',
      receivedAtMs: now,
      observationAgeMs: 310,
      connectivity: { transport: 'wifi', rssiDbm: -58, linkSpeedMbps: 300 },
      pose: { x: 11.12, y: 0.36, theta: -3.05 },
      trajectory: [
        { x: 12.6, y: 0.30 },
        { x: 11.9, y: 0.34 },
        { x: 11.4, y: 0.36 },
        { x: 11.12, y: 0.36 }
      ],
      linearVelocity: 0.0,
      angularVelocity: 0.0,
      currentMode: 'standby (DEMO)',
      hasActiveMap: true,
      capabilities: [
        { kind: 'Mobility', contract: 'mobility.legged.navigation@v1', detail: '室内多点定点导航 (DEMO)', available: true },
        { kind: 'Observation', contract: 'observation.camera.capture@v1', detail: '双目 RGB-D 观测 (DEMO)', available: true }
      ]
    }
  ];
}

function createEmptySharedMap(): SharedMapInfo {
  return {
    mapId: '',
    frame: 'map',
    regions: [],
    originPose: { x: 0, y: 0, theta: 0 },
    bounds: computeMapBounds([], []),
    lastUpdatedMs: 0,
    localizationVerified: false
  };
}

function createDemoMapData(): MapData {
  return {
    has_map: true,
    mode: 'demo_1101_visual_dog2',
    width: 320,
    height: 240,
    resolution: 0.05,
    origin_x: -1.0,
    origin_y: -8.0,
    pose: { x: 0.0, y: 0.0, theta: 0.0 }
  };
}

function createRealIdleMapData(): MapData {
  return {
    has_map: false,
    mode: 'standby',
    width: 200,
    height: 200,
    resolution: 0.05,
    origin_x: -5.0,
    origin_y: -5.0,
    pose: { x: 0.0, y: 0.0, theta: 0.0 }
  };
}

// Restore saved configuration
const LAST_REAL_PROFILE_KEY = 'deaios_last_real_profile';
const savedProfileId = (localStorage.getItem('deaios_profile') as EnvProfileType) || 'real_swarm';
const savedEndpoint = localStorage.getItem('deaios_custom_endpoint');
const savedMissionUrl = localStorage.getItem('deaios_mission_service_url') || 'https://192.168.20.113:8073';
const savedEnableEdgeNode = localStorage.getItem('deaios_enable_edge_node') === 'true';
const savedStreamUrl = localStorage.getItem('deaios_custom_stream_url');
const savedGrpcPort = parseInt(localStorage.getItem('deaios_grpc_port') || '50051', 10);

const activeCfg = DEFAULT_PROFILES[savedProfileId] || DEFAULT_PROFILES.real_swarm;
if (!activeCfg.isSimulated) {
  if (savedEndpoint) activeCfg.controllerEndpoint = savedEndpoint;
  if (savedStreamUrl) activeCfg.videoStreamBaseUrl = savedStreamUrl;
}

const initialIsDemo = activeCfg.isSimulated;
const initialDevices = initialIsDemo ? createDemoDevices() : [];
const initialRegions = initialIsDemo ? DEMO_SCENE_REGIONS.map(r => ({ ...r, points: r.points.map(p => [...p] as [number, number]), center: { ...r.center } })) : [];
const initialSharedMap = createEmptySharedMap();

export const swarmState = reactive<SwarmState>({
  currentProfile: activeCfg.id,
  profiles: DEFAULT_PROFILES,
  modeType: initialIsDemo ? 'DEMO' : 'REAL',
  activeTab: 'map',
  requestedTab: 'map',
  selectedRegionId: null,
  composerPrefill: '',
  composerPrefillMode: 'plan',
  composerPrefillNonce: 0,
  controllerOnline: false,
  controllerEndpoint: activeCfg.controllerEndpoint,
  missionServiceUrl: savedMissionUrl,
  enableEdgeNode: savedEnableEdgeNode,
  grpcPort: savedGrpcPort,
  videoStreamBaseUrl: activeCfg.videoStreamBaseUrl,
  phoneNodeId: 'node-phone-initializing',
  nodeStatus: {
    connected: false,
    state: 'DISCONNECTED',
    detail: 'Client-only mode (Edge Node disabled)',
    nodeId: '',
    sessionId: '',
    leaseId: '',
    heartbeatCount: 0,
    lastHeartbeatAckMs: 0,
    endpoint: '',
    hasCameraPermission: false,
  },
  journalRecords: [],
  trackedMissions: initialIsDemo ? [] : loadTrackedMissions(),
  missionRequests: initialIsDemo ? [] : loadMissionRequests(),
  sceneRegions: initialRegions,
  sharedMap: initialSharedMap,
  mapViewState: {
    ...initialSharedMap,
    selectedRegionId: null
  },
  chatAnswers: [],
  pendingCommand: initialIsDemo ? null : loadPendingCommand(),
  showDeviceDrawer: false,
  eStopTriggered: false,
  selectedDeviceId: null,
  followDeviceId: null,
  activeGoal: null,
  activeMission: null,
  activeClarification: null,
  humanPose: { x: 0.5, y: -0.2, theta: 1.57 },
  showEnvSettings: false,
  showFpvModal: false,
  fpvDeviceId: null,
  inventoryLastUpdatedMs: 0,
  clusterMapCatalog: [],
  clusterFloorplan: null,
  clusterMapSync: { status: 'idle', availableMapIds: [] },
  previewClusterMapId: null,
  pendingHumanTasks: [],
  activeHumanTaskId: null,
  pendingReferencePhoto: null,
  mapData: initialIsDemo ? createDemoMapData() : createRealIdleMapData(),
  devices: initialDevices
});

const floorplanBundleCache = new Map<string, ClusterOccupancyFloorplan>();
let lastMapsCatalogPollMs = 0;
let lastCatalogLiveMapId = '';
let inFlightClusterMapDigest: string | null = null;

function resetRealClusterMapState(clearBlobCache = false) {
  if (clearBlobCache) {
    floorplanBundleCache.clear();
  }
  lastMapsCatalogPollMs = 0;
  lastCatalogLiveMapId = '';
  inFlightClusterMapDigest = null;
  swarmState.clusterMapCatalog = [];
  swarmState.clusterFloorplan = null;
  swarmState.previewClusterMapId = null;
  swarmState.clusterMapSync = { status: 'idle', availableMapIds: [] };
}

/** Recomputes `swarmState.sharedMap` and `swarmState.mapViewState` from current regions/devices. */
export function syncSharedMapState() {
  const isDemo = swarmState.modeType === 'DEMO';
  const regions = swarmState.sceneRegions;
  const devices = swarmState.devices;

  const resolvedMapId = isDemo
    ? DEMO_MAP_ID
    : (
        devices.find(d => d.mapId && d.kind === 'legged_dog')?.mapId ||
        devices.find(d => d.mapId)?.mapId ||
        regions.find(r => r.mapId)?.mapId ||
        swarmState.clusterFloorplan?.mapId ||
        ''
      );

  const extraPoints: Array<[number, number] | { x: number; y: number }> = [];
  if (isDemo) {
    for (const seg of DEMO_CORRIDORS) {
      for (const pt of seg.points) extraPoints.push(pt);
    }
  }
  if (swarmState.activeGoal) {
    extraPoints.push({ x: swarmState.activeGoal.x, y: swarmState.activeGoal.y });
  }

  const localizationVerified = isDemo
    ? true
    : devices.some(d => Boolean(d.pose && d.mapId));

  const latestDeviceTs = devices.reduce((max, d) => Math.max(max, d.receivedAtMs || 0), 0);
  const lastUpdatedMs = isDemo
    ? Date.now()
    : (latestDeviceTs || swarmState.inventoryLastUpdatedMs || 0);

  const bounds = computeMapBounds(regions, devices, { extraPoints });

  swarmState.sharedMap = {
    mapId: resolvedMapId,
    frame: 'map',
    regions,
    originPose: { x: 0, y: 0, theta: 0 },
    bounds,
    lastUpdatedMs,
    localizationVerified,
    corridors: isDemo ? DEMO_CORRIDORS : undefined,
    waypoints: isDemo ? DEMO_WAYPOINTS : undefined
  };

  swarmState.mapViewState = {
    mapId: resolvedMapId,
    frame: 'map',
    regions,
    originPose: { x: 0, y: 0, theta: 0 },
    bounds,
    lastUpdatedMs,
    localizationVerified,
    selectedRegionId: swarmState.selectedRegionId
  };
}

// Initialize sharedMap snapshot immediately on module load
syncSharedMapState();

// ---------------------------------------------------------------------------
// Tab Navigation & Map -> Chat Prefill Helpers
// ---------------------------------------------------------------------------

export function setActiveTab(tab: AppTab) {
  swarmState.activeTab = tab;
  swarmState.requestedTab = tab;
}

export function navigateToTab(tab: AppTab) {
  setActiveTab(tab);
}

export function selectRegion(annotationIdOrName: string | null) {
  if (!annotationIdOrName) {
    swarmState.selectedRegionId = null;
    swarmState.mapViewState.selectedRegionId = null;
    return;
  }
  const match = swarmState.sceneRegions.find(
    r => r.annotationId === annotationIdOrName || r.name === annotationIdOrName
  );
  swarmState.selectedRegionId = match ? match.annotationId : annotationIdOrName;
  swarmState.mapViewState.selectedRegionId = swarmState.selectedRegionId;
}

export function draftMissionWithPrefill(
  text: string,
  options?: {
    mode?: 'plan' | 'ask';
    switchToChat?: boolean;
    targetRegionName?: string;
    targetDeviceId?: string;
  }
) {
  swarmState.composerPrefill = text;
  swarmState.composerPrefillMode = options?.mode ?? 'plan';
  swarmState.composerPrefillNonce += 1;

  if (options?.targetRegionName) {
    const reg = swarmState.sceneRegions.find(
      r => r.name === options.targetRegionName || r.annotationId === options.targetRegionName
    );
    if (reg) {
      swarmState.selectedRegionId = reg.annotationId;
      swarmState.activeGoal = {
        x: reg.center.x,
        y: reg.center.y,
        label: reg.name,
        assignedDeviceId: options?.targetDeviceId
      };
    }
  }
  if (options?.targetDeviceId) {
    swarmState.selectedDeviceId = options.targetDeviceId;
  }

  if (options?.switchToChat !== false) {
    setActiveTab('chat');
  }
}

export function consumeComposerPrefill(): { text: string; mode: 'plan' | 'ask'; nonce: number } | null {
  if (!swarmState.composerPrefill) return null;
  const payload = {
    text: swarmState.composerPrefill,
    mode: swarmState.composerPrefillMode,
    nonce: swarmState.composerPrefillNonce
  };
  swarmState.composerPrefill = '';
  return payload;
}

export function focusMapOnRegion(nameOrAnnotationId: string): SceneTargetRegion | null {
  const clean = nameOrAnnotationId.trim();
  const reg = swarmState.sceneRegions.find(
    r => r.annotationId === clean || r.name === clean || clean.includes(r.name) || r.name.includes(clean)
  );
  if (!reg) {
    setActiveTab('map');
    return null;
  }
  swarmState.selectedRegionId = reg.annotationId;
  swarmState.selectedDeviceId = null;
  swarmState.followDeviceId = null;
  swarmState.activeGoal = {
    x: reg.center.x,
    y: reg.center.y,
    label: reg.name
  };
  syncSharedMapState();
  setActiveTab('map');
  return reg;
}

export function focusMapOnDevice(deviceId: string): DeviceTelemetry | null {
  const dev = swarmState.devices.find(d => d.id === deviceId || d.name.includes(deviceId));
  if (!dev) {
    setActiveTab('map');
    return null;
  }
  swarmState.selectedDeviceId = dev.id;
  const hasPose = Boolean(
    dev.pose &&
      typeof dev.pose.x === 'number' &&
      Number.isFinite(dev.pose.x) &&
      typeof dev.pose.y === 'number' &&
      Number.isFinite(dev.pose.y)
  );
  swarmState.followDeviceId = hasPose ? dev.id : null;
  swarmState.selectedRegionId = null;
  syncSharedMapState();
  setActiveTab('map');
  return dev;
}

export function enableOfflineDemoMode() {
  switchEnvironment('isaac_sim');
}

export function exitOfflineDemoMode(profile?: Exclude<EnvProfileType, 'isaac_sim'>) {
  const savedLastReal = localStorage.getItem(LAST_REAL_PROFILE_KEY) as EnvProfileType | null;
  const fallbackProfile: Exclude<EnvProfileType, 'isaac_sim'> =
    savedLastReal && savedLastReal !== 'isaac_sim'
      ? savedLastReal
      : (localStorage.getItem('deaios_custom_endpoint') ? 'custom' : 'real_swarm');
  switchEnvironment(profile ?? fallbackProfile);
}

function parseHostAndPort(endpointUrl: string): { host: string; port: number } {
  try {
    const url = new URL(endpointUrl);
    return {
      host: url.hostname || '127.0.0.1',
      port: parseInt(url.port || '8080', 10)
    };
  } catch {
    const clean = endpointUrl.replace(/^https?:\/\//, '');
    const parts = clean.split(':');
    return {
      host: parts[0] || '127.0.0.1',
      port: parts[1] ? parseInt(parts[1], 10) : 8080
    };
  }
}

export function switchEnvironment(
  profileId: EnvProfileType,
  customEndpoint?: string,
  customStreamUrl?: string,
  customGrpcPort?: number
) {
  swarmState.currentProfile = profileId;
  const cfg = swarmState.profiles[profileId];

  // Never overwrite the user's saved real ThinkPad endpoint/stream/port when entering DEMO mode.
  if (!cfg.isSimulated) {
    if (customEndpoint) {
      cfg.controllerEndpoint = customEndpoint;
      localStorage.setItem('deaios_custom_endpoint', customEndpoint);
    } else {
      const savedEp = localStorage.getItem('deaios_custom_endpoint');
      if (savedEp && (profileId === 'custom' || profileId === 'real_swarm')) {
        cfg.controllerEndpoint = savedEp;
      }
    }
    if (customStreamUrl) {
      cfg.videoStreamBaseUrl = customStreamUrl;
      localStorage.setItem('deaios_custom_stream_url', customStreamUrl);
    } else {
      const savedStream = localStorage.getItem('deaios_custom_stream_url');
      if (savedStream) cfg.videoStreamBaseUrl = savedStream;
    }
    if (customGrpcPort) {
      swarmState.grpcPort = customGrpcPort;
      localStorage.setItem('deaios_grpc_port', String(customGrpcPort));
    }
    localStorage.setItem(LAST_REAL_PROFILE_KEY, profileId);
  }

  swarmState.controllerEndpoint = cfg.controllerEndpoint;
  swarmState.videoStreamBaseUrl = cfg.videoStreamBaseUrl;
  swarmState.modeType = cfg.isSimulated ? 'DEMO' : 'REAL';

  localStorage.setItem('deaios_profile', profileId);

  swarmState.eStopTriggered = false;
  swarmState.selectedRegionId = null;
  swarmState.selectedDeviceId = null;
  swarmState.followDeviceId = null;
  swarmState.activeGoal = null;
  clearDemoActiveNavigations();
  resetRealClusterMapState(false);
  consecutiveInventoryFailures = 0;
  swarmState.pendingReferencePhoto = null;
  swarmState.activeHumanTaskId = null;
  swarmState.pendingHumanTasks = [];

  if (profileId === 'isaac_sim') {
    dog1PatrolIdx = 1;
    dog2PatrolIdx = 1;
    swarmState.controllerOnline = false;
    swarmState.pendingCommand = null;
    swarmState.devices = createDemoDevices();
    swarmState.sceneRegions = DEMO_SCENE_REGIONS.map(r => ({
      ...r,
      points: r.points.map(p => [...p] as [number, number]),
      center: { ...r.center }
    }));
    swarmState.mapData = createDemoMapData();
    swarmState.trackedMissions = [];
    swarmState.missionRequests = [];
    swarmState.chatAnswers = [];
    syncSharedMapState();
    PhoneNode.disconnect().catch(() => {});
  } else {
    // In real mode, clear synthetic devices/regions and restore real persisted tracking only
    swarmState.devices = [];
    swarmState.sceneRegions = [];
    swarmState.mapData = createRealIdleMapData();
    swarmState.trackedMissions = loadTrackedMissions();
    swarmState.missionRequests = loadMissionRequests();
    swarmState.pendingCommand = loadPendingCommand();
    swarmState.chatAnswers = [];
    syncSharedMapState();

    if (swarmState.enableEdgeNode) {
      connectNativeNode();
    } else {
      PhoneNode.disconnect().catch(() => {});
    }
    fetchControllerInventory();
    refreshMissionRequests();
  }
}

export async function executeOperatorRequest(
  method: 'GET' | 'POST',
  path: string,
  body?: any,
  idempotencyKey?: string
): Promise<{
  ok: boolean;
  status: number;
  data?: any;
  rawBody?: string;
  error?: string;
  mimeType?: string;
  dataBase64?: string;
  sizeBytes?: number;
}> {
  try {
    const res = await PhoneNode.operatorRequest({ method, path, body, idempotencyKey });
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      data: res.data,
      rawBody: res.rawBody,
      mimeType: res.mimeType,
      dataBase64: res.dataBase64,
      sizeBytes: res.sizeBytes
    };
  } catch (e: any) {
    console.warn(`Native operatorRequest failed for ${path}:`, e);
    // On native Android runtime, fail immediately without falling back to cleartext fetch
    if (Capacitor.isNativePlatform()) {
      return {
        ok: false,
        status: 0,
        error: e?.message || String(e)
      };
    }
    // Fallback strictly for pure web browser preview development
    try {
      const url = `${swarmState.controllerEndpoint.replace(/\/$/, '')}${path.startsWith('/') ? path : '/' + path}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(url, {
        method,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, error: 'Web preview network error' };
    }
  }
}

export async function loadClusterSecurityConfig(): Promise<ClusterSecurityConfig> {
  return await PhoneNode.getConfig();
}

export async function saveClusterSecurityConfig(cfg: ClusterSecurityConfig): Promise<any> {
  if (cfg.missionServiceUrl) {
    swarmState.missionServiceUrl = cfg.missionServiceUrl;
    localStorage.setItem('deaios_mission_service_url', cfg.missionServiceUrl);
  }
  swarmState.enableEdgeNode = Boolean(cfg.enableEdgeNode);
  localStorage.setItem('deaios_enable_edge_node', String(swarmState.enableEdgeNode));

  const res = await PhoneNode.saveConfig({ config: cfg });
  resetRealClusterMapState(true);
  swarmState.mapData = createRealIdleMapData();
  syncSharedMapState();
  if (swarmState.enableEdgeNode) {
    await connectNativeNode(cfg);
  } else {
    await PhoneNode.disconnect().catch(() => {});
    await refreshNodeStatus();
  }
  if (!isDemoMode()) {
    fetchControllerInventory().catch(() => {});
  }
  return res;
}

export async function generateDeviceIdentity(algorithm: 'EC' | 'RSA' = 'EC', nodeId?: string) {
  return await PhoneNode.generateDeviceIdentity({ algorithm, nodeId });
}

export async function importNodeCertificate(certPem: string) {
  return await PhoneNode.importNodeCertificate({ certPem });
}

export async function generateOperatorIdentity(algorithm: 'EC' | 'RSA' = 'EC') {
  return await PhoneNode.generateOperatorIdentity({ algorithm });
}

export async function importOperatorCertificate(certPem: string) {
  return await PhoneNode.importOperatorCertificate({ certPem });
}

export async function clearCredentials(target: 'node' | 'operator' | 'all' = 'all') {
  const res = await PhoneNode.clearCredentials({ target });
  resetRealClusterMapState(true);
  syncSharedMapState();
  return res;
}

export async function connectNativeNode(explicitConfig?: any) {
  try {
    if (explicitConfig) {
      await PhoneNode.connect({ config: explicitConfig });
    } else {
      const savedConfig = await PhoneNode.getConfig();
      if (savedConfig && (savedConfig.nodeGrpcHost || savedConfig.useMtls)) {
        await PhoneNode.connect({ config: savedConfig });
      } else {
        const { host } = parseHostAndPort(swarmState.controllerEndpoint);
        const grpcPort = swarmState.grpcPort || 50051;
        const artifactPort = swarmState.profiles[swarmState.currentProfile]?.artifactPort || 8090;
        await PhoneNode.connect({ host, port: grpcPort, artifactPort });
      }
    }
    await refreshNodeStatus();
  } catch (e) {
    console.error('Failed to initiate native PhoneNode connection', e);
  }
}

export async function refreshNodeStatus() {
  try {
    const status = await PhoneNode.getNodeStatus();
    swarmState.nodeStatus = status;
    if (status.nodeId) {
      swarmState.phoneNodeId = status.nodeId;
    }
  } catch (e) {
    console.error('Failed to query node status', e);
  }
}

export async function refreshJournalRecords() {
  try {
    const res = await PhoneNode.getJournalRecords({ limit: 50 });
    swarmState.journalRecords = res.records || [];
  } catch (e) {
    console.error('Failed to fetch journal records', e);
  }
}

let isPollingInventory = false;
let consecutiveInventoryFailures = 0;

function isDemoMode(): boolean {
  return swarmState.modeType === 'DEMO';
}

export async function fetchControllerInventory() {
  if (isPollingInventory || isDemoMode()) return;
  isPollingInventory = true;

  try {
    const res = await executeOperatorRequest('GET', '/v1/inventory');
    if (isDemoMode()) return;

    if (res.ok && res.data) {
      const data = res.data;
      consecutiveInventoryFailures = 0;
      swarmState.controllerOnline = true;
      swarmState.inventoryLastUpdatedMs = Date.now();

      if (Array.isArray(data.nodes)) {
        const prevById = new Map(swarmState.devices.map(d => [d.id, d]));
        const mappedDevices: DeviceTelemetry[] = data.nodes.map((node: any) => {
          const isPhone =
            node.node_id === swarmState.phoneNodeId ||
            node.node_id?.startsWith('node-phone-') ||
            node.node_id?.startsWith('phone-');
          const isDog = node.node_id?.includes('dog') || node.node_id?.includes('thor');

          // Formal RG Inventory Contract: reported_health ("Online" | "Degraded" | "Offline" | "SafeStopped")
          // and liveness ("Reachable" | "Unreachable") are independent facts.
          let devStatus: 'ONLINE' | 'BUSY' | 'IDLE' | 'OFFLINE' | 'ESTOP' = 'OFFLINE';
          const rh = String(node.reported_health || node.status || '').toLowerCase();
          const liveness = String(node.liveness || '').toLowerCase();

          // SafeStopped takes absolute precedence: ESTOP
          if (rh === 'safestopped' || rh === 'estop') {
            devStatus = 'ESTOP';
          } else if (liveness === 'unreachable') {
            // Unreachable means communication lost; cannot be displayed as ONLINE regardless of stale health report
            devStatus = 'OFFLINE';
          } else if (rh === 'degraded' || rh === 'busy') {
            devStatus = 'BUSY';
          } else if (rh === 'online' || rh === 'healthy') {
            devStatus = 'ONLINE';
          } else {
            devStatus = 'OFFLINE';
          }

          // Parse capabilities (categories) and contracts (concrete interfaces) independently
          let caps: CapabilitySummary[] = [];

          if (Array.isArray(node.capability_profiles)) {
            // Explicit profiles from gRPC where each entry directly binds contract and kind
            caps = node.capability_profiles.map((cp: any) => {
              const kindUpper = cp.kind ? cp.kind.charAt(0).toUpperCase() + cp.kind.slice(1) : 'Compute';
              return {
                kind: kindUpper as any,
                contract: cp.contract || 'unknown',
                detail: `Ready: ${cp.ready}`,
                available: Boolean(cp.ready)
              };
            });
          } else {
            // RG Inventory v0.1: capabilities (categories) and contracts are independent arrays
            if (Array.isArray(node.capabilities)) {
              for (const c of node.capabilities) {
                const kindUpper = c.kind ? c.kind.charAt(0).toUpperCase() + c.kind.slice(1) : 'Compute';
                caps.push({
                  kind: kindUpper as any,
                  contract: `category:${c.kind}`,
                  detail: `Category: ${c.kind} (${c.available ? 'available' : 'unavailable'})`,
                  available: Boolean(c.available)
                });
              }
            }

            if (Array.isArray(node.contracts)) {
              for (const contractStr of node.contracts) {
                let inferredKind = 'Compute';
                if (contractStr.startsWith('observation.') || contractStr.startsWith('sensor.')) {
                  inferredKind = 'Observation';
                } else if (contractStr.startsWith('mobility.')) {
                  inferredKind = 'Mobility';
                } else if (contractStr.startsWith('transport.')) {
                  inferredKind = 'Transport';
                }
                caps.push({
                  kind: inferredKind as any,
                  contract: contractStr,
                  detail: 'Registered contract',
                  available: true
                });
              }
            }
          }

          const nodeId = node.node_id || 'unknown-node';
          const prev = devStatus !== 'OFFLINE' ? prevById.get(nodeId) : undefined;

          // Pose: only present if genuine coordinates are provided by localization; otherwise carry active pose or leave undefined
          const genuinePose =
            node.pose && typeof node.pose.x === 'number' && !isNaN(node.pose.x)
              ? { x: node.pose.x, y: node.pose.y, theta: node.pose.theta || 0 }
              : prev?.pose
                ? { ...prev.pose }
                : undefined;

          const modeDisplay = node.reported_health
            ? `${node.reported_health} (${node.liveness || 'Unknown'})`
            : node.status || 'unknown';

          return {
            id: nodeId,
            name: isPhone ? `手机终端 (${node.node_id})` : node.name || node.node_id,
            roleTag: isPhone ? '交互与采图' : isDog ? '自主机器狗' : '计算节点',
            kind: isPhone ? 'human_terminal' : isDog ? 'legged_dog' : 'fixed_camera',
            status: devStatus,
            ip: node.endpoint || 'N/A',
            physicalEntityId: prev?.physicalEntityId,
            batteryPercent: prev?.batteryPercent,
            posture: prev?.posture,
            mapId: prev?.mapId,
            mapMode: prev?.mapMode,
            receivedAtMs: prev?.receivedAtMs,
            observationAgeMs: prev?.observationAgeMs,
            observationSyncedAtMs: prev?.observationSyncedAtMs,
            latestCaptureDigest: prev?.latestCaptureDigest,
            latestCaptureBytes: prev?.latestCaptureBytes,
            slotLock: prevById.get(nodeId)?.slotLock,
            pose: genuinePose,
            trajectory: prev?.trajectory ? prev.trajectory.map(pt => ({ ...pt })) : undefined,
            currentMode: modeDisplay,
            hasActiveMap: Boolean(prev?.hasActiveMap),
            capabilities: caps
          };
        });
        await overlayStateRecords(mappedDevices);
        if (isDemoMode()) return;
        // Preserve fresher live poses populated concurrently by pollFastRobotPoses
        const liveById = new Map(swarmState.devices.map(d => [d.id, d]));
        for (const mapped of mappedDevices) {
          if (mapped.status === 'OFFLINE') continue;
          const live = liveById.get(mapped.id);
          if (live && live.receivedAtMs && (!mapped.receivedAtMs || live.receivedAtMs > mapped.receivedAtMs)) {
            mapped.receivedAtMs = live.receivedAtMs;
            mapped.observationAgeMs = live.observationAgeMs;
            mapped.observationSyncedAtMs = live.observationSyncedAtMs;
            if (live.pose) mapped.pose = { ...live.pose };
            if (live.posture) mapped.posture = live.posture;
            if (live.batteryPercent !== undefined) mapped.batteryPercent = live.batteryPercent;
            if (Array.isArray(live.trajectory)) {
              mapped.trajectory = live.trajectory.map(pt => ({ ...pt }));
            }
          }
        }
        swarmState.devices = mappedDevices;
        await syncClusterFloorplan(mappedDevices, false);
        if (isDemoMode()) return;
        syncSharedMapState();
      }
    } else {
      consecutiveInventoryFailures += 1;
      if (!swarmState.controllerOnline || consecutiveInventoryFailures >= 2) {
        swarmState.controllerOnline = false;
      }
    }
  } catch {
    consecutiveInventoryFailures += 1;
    if (!swarmState.controllerOnline || consecutiveInventoryFailures >= 2) {
      swarmState.controllerOnline = false;
    }
  } finally {
    isPollingInventory = false;
  }
}

function applyLoadedFloorplanToState(
  fp: ClusterOccupancyFloorplan,
  activeLiveMapId: string,
  availableMapIds: string[]
) {
  swarmState.clusterFloorplan = fp;
  swarmState.mapData = {
    ...swarmState.mapData,
    has_map: true,
    mode: fp.mapId,
    width: fp.widthPx ?? swarmState.mapData.width,
    height: fp.heightPx ?? swarmState.mapData.height,
    resolution: fp.resolution,
    origin_x: fp.originX,
    origin_y: fp.originY
  };
  swarmState.clusterMapSync = {
    status: 'loaded',
    requestedMapId: activeLiveMapId || undefined,
    loadedMapId: fp.mapId,
    revisionId: fp.revisionId,
    matchReason: fp.matchReason,
    availableMapIds,
    bytesRead: fp.bytesRead
  };
}

/**
 * Queries `/v1/maps` on the RoboGuide Artifact plane and automatically downloads the
 * lightweight 2D occupancy map matching live robot telemetry (or the latest cluster map when joining).
 */
export async function syncClusterFloorplan(
  devicesSnapshot: DeviceTelemetry[] = swarmState.devices,
  forceCatalogRefresh = false
) {
  if (isDemoMode()) return;

  const activeLiveMapId =
    devicesSnapshot.find(d => d.mapId && d.kind === 'legged_dog')?.mapId ||
    devicesSnapshot.find(d => d.mapId)?.mapId ||
    swarmState.sceneRegions.find(r => r.mapId)?.mapId ||
    '';

  const now = Date.now();
  const shouldRefreshCatalog =
    forceCatalogRefresh ||
    lastMapsCatalogPollMs === 0 ||
    now - lastMapsCatalogPollMs >= 15000 ||
    activeLiveMapId !== lastCatalogLiveMapId;

  if (shouldRefreshCatalog) {
    lastMapsCatalogPollMs = now;
    lastCatalogLiveMapId = activeLiveMapId;
    const mapsRes = await executeOperatorRequest('GET', '/v1/maps');
    if (isDemoMode()) return;
    if (mapsRes.ok && mapsRes.data) {
      swarmState.clusterMapCatalog = parseClusterMapsCatalog(mapsRes.data);
    } else if (swarmState.clusterMapCatalog.length === 0) {
      const bundledFallback = activeLiveMapId ? getBundledFloorplanForMapId(activeLiveMapId) : null;
      if (bundledFallback) {
        if (
          swarmState.clusterFloorplan?.contentDigest !== bundledFallback.contentDigest ||
          swarmState.clusterMapSync.matchReason !== 'local_cache' ||
          swarmState.clusterMapSync.requestedMapId !== (activeLiveMapId || undefined)
        ) {
          applyLoadedFloorplanToState(bundledFallback, activeLiveMapId, []);
        }
        return;
      }
      if (!swarmState.clusterFloorplan) {
        swarmState.clusterMapSync = {
          status: 'error',
          requestedMapId: activeLiveMapId || undefined,
          availableMapIds: [],
          error: mapsRes.error || mapsRes.rawBody || (mapsRes.status ? `HTTP ${mapsRes.status}` : 'Artifact 服务不可达')
        };
      }
      return;
    }
  }

  const { selected, matchReason, mismatch, availableMapIds } = selectClusterMapRevision(
    swarmState.clusterMapCatalog,
    activeLiveMapId,
    swarmState.previewClusterMapId
  );

  if (!selected || matchReason === 'none') {
    const bundled = activeLiveMapId ? getBundledFloorplanForMapId(activeLiveMapId) : null;
    if (bundled) {
      if (
        swarmState.clusterFloorplan?.contentDigest !== bundled.contentDigest ||
        swarmState.clusterMapSync.matchReason !== 'local_cache' ||
        swarmState.clusterMapSync.requestedMapId !== (activeLiveMapId || undefined)
      ) {
        applyLoadedFloorplanToState(bundled, activeLiveMapId, availableMapIds);
      }
      return;
    }
    swarmState.clusterFloorplan = null;
    if (swarmState.sceneRegions.length === 0) {
      swarmState.mapData = createRealIdleMapData();
    }
    swarmState.clusterMapSync = {
      status: mismatch ? 'mismatch' : 'empty',
      requestedMapId: activeLiveMapId || undefined,
      availableMapIds
    };
    return;
  }

  const cached = floorplanBundleCache.get(selected.contentDigest);
  if (cached) {
    applyLoadedFloorplanToState({ ...cached, matchReason }, activeLiveMapId, availableMapIds);
    return;
  }

  if (inFlightClusterMapDigest === selected.contentDigest) {
    return;
  }
  inFlightClusterMapDigest = selected.contentDigest;
  swarmState.clusterMapSync = {
    status: 'loading',
    requestedMapId: activeLiveMapId || undefined,
    loadedMapId: selected.mapId,
    revisionId: selected.revisionId,
    matchReason,
    availableMapIds
  };

  try {
    const bundleRes = await PhoneNode.fetchClusterMapBundle({
      path: `/v1/artifacts/${selected.contentDigest}`
    });
    if (isDemoMode()) return;
    if (bundleRes.status >= 200 && bundleRes.status < 300) {
      const fp = buildClusterFloorplanFromBundle(selected, matchReason, bundleRes);
      if (fp) {
        floorplanBundleCache.set(selected.contentDigest, fp);
        applyLoadedFloorplanToState(fp, activeLiveMapId, availableMapIds);
        return;
      }
      swarmState.clusterMapSync = {
        status: 'error',
        requestedMapId: activeLiveMapId || undefined,
        loadedMapId: selected.mapId,
        revisionId: selected.revisionId,
        availableMapIds,
        error: '集群地图包缺少 occupancy 栅格或坐标元数据'
      };
    } else {
      swarmState.clusterMapSync = {
        status: 'error',
        requestedMapId: activeLiveMapId || undefined,
        loadedMapId: selected.mapId,
        revisionId: selected.revisionId,
        availableMapIds,
        error: bundleRes.rawBody || `拉取失败 HTTP ${bundleRes.status}`
      };
    }
  } catch (e: any) {
    if (!swarmState.clusterFloorplan) {
      swarmState.clusterMapSync = {
        status: 'error',
        requestedMapId: activeLiveMapId || undefined,
        loadedMapId: selected.mapId,
        availableMapIds,
        error: e?.message || String(e)
      };
    }
  } finally {
    if (inFlightClusterMapDigest === selected.contentDigest) {
      inFlightClusterMapDigest = null;
    }
  }
}

/** Manually selects or clears a published cluster map revision to preview on the canvas. */
export async function selectPreviewClusterMap(mapId: string | null) {
  swarmState.previewClusterMapId = mapId ? mapId.trim() : null;
  await syncClusterFloorplan(swarmState.devices, false);
  syncSharedMapState();
}

// ---------------------------------------------------------------------------
// Reported state overlay: real battery / thermal / link / pose, never fabricated.
// ---------------------------------------------------------------------------

function finiteNumber(v: any): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function isMobileRobotDevice(dev: Pick<DeviceTelemetry, 'kind'>): boolean {
  return dev.kind === 'legged_dog' || dev.kind === 'wheeled_agv';
}

export function deviceSupportsCameraView(
  dev: Pick<DeviceTelemetry, 'kind' | 'capabilities' | 'latestCaptureDigest'>
): boolean {
  if (dev.kind === 'human_terminal' || dev.kind === 'legged_dog' || dev.kind === 'wheeled_agv') {
    return true;
  }
  if (dev.latestCaptureDigest) {
    return true;
  }
  return Array.isArray(dev.capabilities)
    ? dev.capabilities.some(c =>
        /capture|camera|image\.inspect|observation\.acquire/i.test(String(c.contract || ''))
      )
    : false;
}

export function formatDeviceStatusZh(status: string): string {
  switch (String(status || '').toUpperCase()) {
    case 'ONLINE':
      return '在线';
    case 'BUSY':
      return '执行中';
    case 'IDLE':
      return '待命';
    case 'ESTOP':
      return '急停';
    case 'OFFLINE':
    default:
      return '离线';
  }
}

export function formatPostureZh(posture?: string): { icon: string; label: string } {
  const raw = String(posture || '').trim();
  const p = raw.toLowerCase();
  if (!p) return { icon: '•', label: '未上报' };
  if (p.includes('trot') || p.includes('run')) return { icon: '🏃', label: `小跑 (${raw})` };
  if (p.includes('walk')) return { icon: '🚶', label: `行走 (${raw})` };
  if (p.includes('stand')) return { icon: '🧍', label: `站立 (${raw})` };
  if (
    p.includes('down') ||
    p.includes('sit') ||
    p.includes('lie') ||
    p.includes('crouch') ||
    p.includes('prone')
  ) {
    return { icon: '🛋️', label: `趴卧 (${raw})` };
  }
  if (p.includes('brake') || p.includes('estop')) return { icon: '🛑', label: `制动 (${raw})` };
  return { icon: '🐕', label: raw };
}

export function getDeviceKindEmoji(kind: DeviceKind): string {
  switch (kind) {
    case 'legged_dog':
      return '🐕';
    case 'wheeled_agv':
      return '🚗';
    case 'manipulator':
      return '🦾';
    case 'fixed_camera':
      return '🖥️';
    case 'human_terminal':
      return '📱';
    default:
      return '🤖';
  }
}

/**
 * Computes age in ms relative to the server's observed_at_ms snapshot plus elapsed local time
 * since that sync, eliminating false staleness/freshness caused by client-server clock skew.
 */
export function computeLiveObservationAgeMs(
  dev: Pick<DeviceTelemetry, 'observationAgeMs' | 'observationSyncedAtMs' | 'receivedAtMs'>,
  nowMs = Date.now(),
  isDemo = false
): number | undefined {
  if (dev.observationAgeMs !== undefined && Number.isFinite(dev.observationAgeMs)) {
    const baseAge = Math.max(0, dev.observationAgeMs);
    if (isDemo) return baseAge;
    const elapsedSinceSync =
      dev.observationSyncedAtMs && dev.observationSyncedAtMs > 0
        ? Math.max(0, nowMs - dev.observationSyncedAtMs)
        : 0;
    return baseAge + elapsedSinceSync;
  }
  if (dev.receivedAtMs && dev.receivedAtMs > 0) {
    return Math.max(0, nowMs - dev.receivedAtMs);
  }
  return undefined;
}

export function isMissionQueuedWithoutDispatch(m: TrackedMission): boolean {
  if (isTerminalLifecycle(m.lifecycle)) return false;
  if ((m.lifecycle || '').toLowerCase().includes('cancell')) return false;
  const tasks = Array.isArray(m.tasks) ? m.tasks : [];
  if (tasks.length === 0) return false;
  const hasQueuedTask = tasks.some(t => /^(ready|pending)$/i.test(String(t.status || '').trim()));
  const hasDispatchedTask = tasks.some(t =>
    /^(active|running|dispatched)$/i.test(String(t.status || '').trim())
  );
  if (!hasQueuedTask || hasDispatchedTask) return false;
  const hasWaitingTimer = Object.values(m.waitingTasks || {}).some(
    v => typeof v === 'number' && v > 0
  );
  return (m.attempts?.length ?? 0) === 0 || hasWaitingTimer;
}

/** Extracts a planar pose from the common shapes a Node may report; undefined when absent. */
export function extractPose(v: any): { x: number; y: number; theta: number } | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const candidates = [v, v.pose, v.position, v.transform?.translation, v.pose?.position];
  for (const c of candidates) {
    const x = finiteNumber(c?.x);
    const y = finiteNumber(c?.y);
    if (x === undefined || y === undefined) continue;
    let theta =
      finiteNumber(c.theta) ?? finiteNumber(c.yaw) ?? finiteNumber(v.theta) ?? finiteNumber(v.yaw);
    if (theta === undefined) {
      const q = v.orientation ?? v.pose?.orientation ?? c.orientation;
      const qz = finiteNumber(q?.z);
      const qw = finiteNumber(q?.w);
      if (qz !== undefined && qw !== undefined) {
        const qx = finiteNumber(q.x) ?? 0;
        const qy = finiteNumber(q.y) ?? 0;
        theta = Math.atan2(2 * (qw * qz + qx * qy), 1 - 2 * (qy * qy + qz * qz));
      }
    }
    return { x, y, theta: theta ?? 0 };
  }
  return undefined;
}

const MAX_TRAJECTORY_POINTS = 60;
let isFastPosePolling = false;

function appendTrajectorySample(
  dev: DeviceTelemetry,
  pose: { x: number; y: number; theta: number },
  prevMapId?: string
) {
  if (prevMapId && dev.mapId && prevMapId !== dev.mapId) {
    dev.trajectory = [];
  }
  if (!Array.isArray(dev.trajectory)) {
    dev.trajectory = [];
  }
  const last = dev.trajectory[dev.trajectory.length - 1];
  if (!last) {
    dev.trajectory.push({ x: pose.x, y: pose.y });
    return;
  }
  const dist = Math.hypot(pose.x - last.x, pose.y - last.y);
  if (dist > 4.0) {
    dev.trajectory = [{ x: pose.x, y: pose.y }];
    return;
  }
  if (dist >= 0.1) {
    dev.trajectory.push({ x: pose.x, y: pose.y });
    if (dev.trajectory.length > MAX_TRAJECTORY_POINTS) {
      dev.trajectory.splice(0, dev.trajectory.length - MAX_TRAJECTORY_POINTS);
    }
  }
}

function resolveRecordDevice(rec: any, byId: Map<string, DeviceTelemetry>): DeviceTelemetry | undefined {
  const objId = String(rec?.object?.object_id || '');
  if (byId.has(objId)) return byId.get(objId);
  if (objId.startsWith('entity-')) {
    const stripped = objId.replace(/^entity-/, '');
    if (byId.has(stripped)) return byId.get(stripped);
  }
  const src = String(rec?.source || '');
  if (src.startsWith('node:')) {
    const nodeId = src.slice(5).split('/')[0];
    if (byId.has(nodeId)) return byId.get(nodeId);
  }
  return undefined;
}

function applyPhysicalObservationRecord(
  dev: DeviceTelemetry,
  rec: any,
  val: any,
  observedAtMs: number
): boolean {
  if (!val || typeof val !== 'object') return false;
  let updated = false;
  const recTs = finiteNumber(rec?.value?.received_at_ms);
  if (recTs && (!dev.receivedAtMs || recTs >= dev.receivedAtMs)) {
    dev.receivedAtMs = recTs;
    dev.observationAgeMs = Math.max(0, observedAtMs - recTs);
    dev.observationSyncedAtMs = Date.now();
    updated = true;
  }
  if (val.physical_entity_id) dev.physicalEntityId = String(val.physical_entity_id);
  const batPct = finiteNumber(val.battery?.percent);
  if (batPct !== undefined) {
    dev.batteryPercent = Math.round(batPct);
    updated = true;
  }
  const post = val.posture?.reported_posture;
  if (typeof post === 'string' && post.trim()) {
    dev.posture = post.trim();
    updated = true;
  }
  const mapObj = val.mapping;
  if (mapObj && typeof mapObj === 'object') {
    const prevMapId = dev.mapId;
    if (typeof mapObj.map_id === 'string' && mapObj.map_id) {
      dev.mapId = mapObj.map_id;
      dev.hasActiveMap = true;
      updated = true;
    }
    if (typeof mapObj.mode === 'string' && mapObj.mode) {
      dev.mapMode = mapObj.mode;
    }
    const rPose = extractPose(mapObj.reported_pose);
    if (rPose) {
      dev.pose = rPose;
      appendTrajectorySample(dev, rPose, prevMapId);
      updated = true;
    }
  }
  return updated;
}

/**
 * High-frequency (~2.5 Hz) lightweight pose poller fetching only `physical-observation`
 * records (~3 KB) so live dog positions and trails update smoothly without waiting for heavy polls.
 */
export async function pollFastRobotPoses() {
  if (
    isFastPosePolling ||
    isDemoMode() ||
    !swarmState.controllerOnline ||
    swarmState.devices.length === 0
  ) {
    return;
  }
  isFastPosePolling = true;
  try {
    const res = await executeOperatorRequest(
      'GET',
      '/v1/state/records?include_stale=false&channel_id=physical-observation'
    );
    if (isDemoMode() || !res.ok || !Array.isArray(res.data?.records)) return;
    const observedAtMs = finiteNumber(res.data?.observed_at_ms) || Date.now();
    const byId = new Map(swarmState.devices.map(d => [d.id, d]));
    let anyUpdated = false;

    for (const rec of res.data.records) {
      if (rec?.stale === true || rec?.channel_id !== 'physical-observation') continue;
      const semantic = String(rec.semantic || '');
      if (semantic && semantic !== 'reported' && semantic !== 'observed') continue;
      const dev = resolveRecordDevice(rec, byId);
      if (!dev || dev.status === 'OFFLINE') continue;
      const val = rec.value?.value !== undefined ? rec.value.value : rec.value;
      if (applyPhysicalObservationRecord(dev, rec, val, observedAtMs)) {
        anyUpdated = true;
      }
    }

    if (anyUpdated) {
      syncSharedMapState();
    }
  } catch {
    /* full inventory cycle handles controller offline debouncing */
  } finally {
    isFastPosePolling = false;
  }
}

const TERMINAL_GROUP_COMMITMENT_LIFECYCLES = new Set([
  'released',
  'completed',
  'failed',
  'cancelled'
]);

/**
 * Extracts active/blocked resource slot locks per robot node from Controller `/v1/state/records`
 * (`channel_id === 'group-commitment'`, semantic `'committed'`). Terminal commitments
 * (`Released`/`Completed`/`Failed`/`Cancelled`) and stale records are ignored so cleared slots
 * disappear immediately on the next poll.
 */
export function extractActiveSlotLocks(records: any[]): Map<string, DeviceSlotLock> {
  const locks = new Map<string, DeviceSlotLock>();
  if (!Array.isArray(records)) return locks;

  for (const rec of records) {
    if (!rec || rec.stale === true) continue;
    if (String(rec.channel_id || '') !== 'group-commitment') continue;

    const val = rec.value?.value ?? rec.value;
    if (!val || typeof val !== 'object') continue;

    const lifecycle = String(val.lifecycle || '').trim();
    if (!lifecycle || TERMINAL_GROUP_COMMITMENT_LIFECYCLES.has(lifecycle.toLowerCase())) {
      continue;
    }

    const groupId = String(rec.object?.object_id || '').trim();
    const rawMissionId = String(val.mission_id || '').trim();
    const missionId =
      rawMissionId || (groupId.startsWith('group-') ? groupId.slice('group-'.length) : '');
    if (!missionId) continue;

    const assignments = Array.isArray(val.assignments) ? val.assignments : [];
    for (const a of assignments) {
      const nodeId = String(a?.node_id || '').trim();
      const resourceIds: string[] = Array.isArray(a?.resource_ids)
        ? a.resource_ids.map((r: any) => String(r || '').trim()).filter(Boolean)
        : [];
      if (!nodeId || resourceIds.length === 0) continue;

      const existing = locks.get(nodeId);
      if (!existing) {
        locks.set(nodeId, {
          missionId,
          groupId: groupId || `group-${missionId}`,
          lifecycle,
          resourceIds: Array.from(new Set(resourceIds)),
          taskId: a?.task_id ? String(a.task_id) : undefined,
          roleId: a?.role_id ? String(a.role_id) : undefined
        });
      } else if (existing.missionId === missionId) {
        existing.resourceIds = Array.from(new Set([...existing.resourceIds, ...resourceIds]));
      } else if (
        lifecycle.toLowerCase() === 'blocked' &&
        existing.lifecycle.toLowerCase() !== 'blocked'
      ) {
        locks.set(nodeId, {
          missionId,
          groupId: groupId || `group-${missionId}`,
          lifecycle,
          resourceIds: Array.from(new Set(resourceIds)),
          taskId: a?.task_id ? String(a.task_id) : undefined,
          roleId: a?.role_id ? String(a.role_id) : undefined
        });
      }
    }
  }
  return locks;
}

/** Merges `/v1/state/records` Reported/Observed node state into the inventory-derived devices. */
async function overlayStateRecords(devices: DeviceTelemetry[]) {
  const res = await executeOperatorRequest('GET', '/v1/state/records?include_stale=false');
  const records: any[] = res.ok && Array.isArray(res.data?.records) ? res.data.records : [];
  const byId = new Map(devices.map(d => [d.id, d]));

  const discoveredMissions = new Map<string, { objective?: string; lifecycle?: string; contract?: string }>();
  const discoveredRegions = new Map<string, SceneTargetRegion>();
  const observedAtMs = finiteNumber(res.data?.observed_at_ms) || Date.now();

  // Bind or clear group-commitment resource slot locks BEFORE filtering semantic==='reported'|'observed'
  // Only overwrite existing slotLock when /v1/state/records succeeded so transient network glitches don't hide locks.
  if (res.ok && Array.isArray(res.data?.records)) {
    const activeSlotLocks = extractActiveSlotLocks(records);
    for (const dev of devices) {
      dev.slotLock = activeSlotLocks.get(dev.id);
    }
    for (const lock of activeSlotLocks.values()) {
      if (!discoveredMissions.has(lock.missionId)) {
        discoveredMissions.set(lock.missionId, { lifecycle: lock.lifecycle });
      }
    }
  }

  for (const rec of records) {
    if (rec?.stale === true) continue;

    // Discover cluster-wide missions from /v1/state/records (object_class=roboguide, object_type=mission)
    if (rec?.object?.class === 'roboguide' && rec?.object?.object_type === 'mission' && rec?.object?.object_id) {
      const mId = String(rec.object.object_id);
      const entry = discoveredMissions.get(mId) || {};
      const val = rec.value?.value ?? rec.value;
      if (rec.channel_id === 'accepted-plan' && val && typeof val === 'object') {
        if (val.objective) entry.objective = String(val.objective);
        const firstContract = val.tasks?.[0]?.roles?.[0]?.contract;
        if (firstContract && typeof firstContract === 'object') {
          entry.contract = `${firstContract.namespace || ''}.${firstContract.name || ''}@${firstContract.version || 'v1'}`;
        }
      } else if (rec.channel_id === 'mission-lifecycle') {
        const lc = typeof val === 'string' ? val : val?.lifecycle ?? val?.state ?? val?.status;
        if (lc) entry.lifecycle = String(lc);
      }
      discoveredMissions.set(mId, entry);
      continue;
    }

    const dev = resolveRecordDevice(rec, byId);
    if (!dev) continue;
    const semantic = String(rec.semantic || '');
    if (semantic !== 'reported' && semantic !== 'observed') continue;
    const channelId = String(rec.channel_id || '');
    const tag = `${rec.object?.object_type || ''} ${channelId}`.toLowerCase();
    const outerVal = rec.value;
    const val = outerVal?.value !== undefined ? outerVal.value : outerVal;
    const recTs = finiteNumber(outerVal?.received_at_ms);
    if (recTs && (!dev.receivedAtMs || recTs >= dev.receivedAtMs)) {
      dev.receivedAtMs = recTs;
      dev.observationAgeMs = Math.max(0, observedAtMs - recTs);
      dev.observationSyncedAtMs = Date.now();
    }

    // 1. Parse roboguide.world.robot-physical-observation/v0.1
    if (channelId === 'physical-observation' && val && typeof val === 'object') {
      applyPhysicalObservationRecord(dev, rec, val, observedAtMs);
      continue;
    }

    // 2. Parse roboguide.world.scene-targets/v0.2 (named map regions with polygon points & centroid)
    if (channelId === 'scene-targets' && val && typeof val === 'object') {
      const parsedRegions = parseSceneTargetRegions(val.definition_json, dev.mapId || '', dev.id);
      for (const reg of parsedRegions) {
        if (reg.mapId && !dev.mapId) dev.mapId = reg.mapId;
        if (reg.stale) continue;
        const key = `${reg.mapId}:${reg.name}`;
        const existing = discoveredRegions.get(key);
        if (!existing || (existing.points.length === 0 && reg.points.length > 0)) {
          discoveredRegions.set(key, reg);
        }
      }
      continue;
    }

    // 3. Parse lite3.camera-capture/v0.1 (latest photo artifact digest)
    if (channelId === 'capture-result' && val && typeof val === 'object') {
      try {
        const rawDetail = val.capture?.detail;
        const detail = typeof rawDetail === 'string' ? JSON.parse(rawDetail) : rawDetail;
        const digest = detail?.artifact?.artifact_content_digest;
        const bytes = finiteNumber(detail?.artifact?.artifact_byte_size);
        if (typeof digest === 'string' && digest.startsWith('sha256:')) {
          dev.latestCaptureDigest = digest;
          if (bytes !== undefined) dev.latestCaptureBytes = bytes;
        }
      } catch {
        /* ignore */
      }
      continue;
    }

    if (/battery/.test(tag)) {
      const pct =
        finiteNumber(val) ?? finiteNumber(val?.percent) ?? finiteNumber(val?.battery_percent) ?? finiteNumber(val?.level);
      if (pct !== undefined) dev.batteryPercent = Math.round(pct);
      const mv = finiteNumber(val?.voltage_mv);
      const volts = mv !== undefined ? mv / 1000 : finiteNumber(val?.voltage_v) ?? finiteNumber(val?.voltage);
      if (volts !== undefined) dev.batteryVoltage = volts;
      if (typeof val?.charging === 'boolean') dev.batteryCharging = val.charging;
      const t = finiteNumber(val?.temperature_c);
      if (t !== undefined) dev.temperatureC = t;
    } else if (/connectivity/.test(tag) && val && typeof val === 'object') {
      dev.connectivity = {
        transport: String(val.transport || 'unknown'),
        rssiDbm: finiteNumber(val.rssi_dbm),
        linkSpeedMbps: finiteNumber(val.link_speed_mbps)
      };
    } else if (/pose|odom|localiz|position/.test(tag)) {
      const pose = extractPose(val);
      if (pose) dev.pose = pose;
    }
  }

  if (discoveredRegions.size > 0) {
    swarmState.sceneRegions = Array.from(discoveredRegions.values());
    swarmState.mapData.has_map = true;
  }

  // The phone's own readings are first-hand; prefer them over anything relayed through the Controller.
  const ns = swarmState.nodeStatus;
  const phone = byId.get(swarmState.phoneNodeId);
  if (phone && ns) {
    if (ns.batteryPercent !== undefined) phone.batteryPercent = ns.batteryPercent;
    if (ns.batteryVoltageV !== undefined) phone.batteryVoltage = ns.batteryVoltageV;
    if (ns.batteryCharging !== undefined) phone.batteryCharging = ns.batteryCharging;
    if (ns.temperatureC !== undefined) phone.temperatureC = ns.temperatureC;
  }

  // Merge cluster-discovered missions into trackedMissions & cache
  if (discoveredMissions.size > 0) {
    let changed = false;
    for (const [mId, info] of discoveredMissions.entries()) {
      const prevCache = clusterMissionStateCache.get(mId) || {};
      clusterMissionStateCache.set(mId, {
        objective: info.objective || prevCache.objective,
        lifecycle: info.lifecycle || prevCache.lifecycle,
        contract: info.contract || prevCache.contract
      });

      const existing = swarmState.trackedMissions.find(m => m.id === mId);
      if (existing) {
        if (info.objective && (!existing.objective || existing.objective === existing.id)) {
          existing.objective = info.objective;
          changed = true;
        }
        if (info.lifecycle && existing.lifecycle !== info.lifecycle) {
          existing.lifecycle = info.lifecycle;
          changed = true;
        }
        if (info.contract && (!existing.contract || existing.contract === 'cluster.mission')) {
          existing.contract = info.contract;
          changed = true;
        }
        const resolvedTs = resolveMissionStartTimeMs(mId, existing.submittedAtMs);
        if (resolvedTs > 0 && existing.submittedAtMs !== resolvedTs) {
          existing.submittedAtMs = resolvedTs;
          changed = true;
        }
      } else {
        const matchesUserRequest = swarmState.missionRequests.some(r => r.mission_id === mId);
        const startMs = resolveMissionStartTimeMs(
          mId,
          isTerminalLifecycle(info.lifecycle) ? 0 : Date.now()
        );
        const stub: TrackedMission = {
          id: mId,
          objective: info.objective || mId,
          contract: info.contract || 'cluster.mission',
          submittedAtMs: startMs,
          lifecycle: info.lifecycle
        };
        if (isActiveTrackedMission(stub) || matchesUserRequest) {
          swarmState.trackedMissions.push(stub);
          changed = true;
        }
      }
    }
    if (changed) {
      sortTrackedMissions();
      swarmState.trackedMissions.splice(MAX_TRACKED);
      persistTrackedMissions();
    }
  }
}

// ---------------------------------------------------------------------------
// Mission tracking. RoboGuide exposes no "list missions" route, so the phone remembers the
// Missions it submitted and reads each one back from the Controller.
// ---------------------------------------------------------------------------

const TRACKED_KEY = 'deaios_tracked_missions';
const MAX_TRACKED = 20;
const TERMINAL_RE = /complet|fail|cancel|abort|releas|terminat|reject|succeed/i;
const clusterMissionStateCache = new Map<
  string,
  { objective?: string; lifecycle?: string; contract?: string }
>();

export function formatMissionStartTime(tsMs?: number, nowMs = Date.now()): string {
  if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return '';
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDay) / 86_400_000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  if (dayDiff === 0) return `今天 ${hh}:${mm}:${ss}`;
  if (dayDiff === 1) return `昨天 ${hh}:${mm}`;
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) return `${mo}-${da} ${hh}:${mm}`;
  return `${d.getFullYear()}-${mo}-${da} ${hh}:${mm}`;
}

export function isActiveTrackedMission(m: TrackedMission, nowMs = Date.now()): boolean {
  if (isTerminalLifecycle(m.lifecycle)) return false;
  const lc = (m.lifecycle || '').trim();
  if (!lc || /^unknown$/i.test(lc)) {
    return Boolean(m.submittedAtMs > 0 && nowMs - m.submittedAtMs <= 2 * 60_000);
  }
  if (/^cancell/i.test(lc) && m.submittedAtMs > 0 && nowMs - m.submittedAtMs > 6 * 60 * 60 * 1000) {
    return false;
  }
  return true;
}

export function clearHistoricalTrackedMissions(): number {
  const before = swarmState.trackedMissions.length;
  swarmState.trackedMissions = swarmState.trackedMissions.filter(m => isActiveTrackedMission(m));
  persistTrackedMissions();
  return before - swarmState.trackedMissions.length;
}

function parseTimestampFromMissionId(missionId: string): number {
  const isoMatch = missionId.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
  if (isoMatch) {
    const [, y, mo, d, h, mi, s] = isoMatch;
    const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    if (Number.isFinite(ms)) return ms;
  }
  const dateMatch = missionId.match(/(?:^|[-_])(20\d{2})(\d{2})(\d{2})(?:[-_]|$)/);
  if (dateMatch) {
    const [, y, mo, d] = dateMatch;
    const ms = new Date(Number(y), Number(mo) - 1, Number(d)).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function resolveMissionStartTimeMs(missionId: string, preferredMs?: number): number {
  const matchedReq = swarmState.missionRequests.find(r => r.mission_id === missionId);
  const reqTs = matchedReq ? matchedReq.updated_at_ms || matchedReq.created_at_ms || 0 : 0;
  if (reqTs > 0) return reqTs;
  if (preferredMs && preferredMs > 0) return preferredMs;
  return parseTimestampFromMissionId(missionId);
}

function sortTrackedMissions() {
  swarmState.trackedMissions.sort((a, b) => {
    const aActive = isActiveTrackedMission(a) ? 1 : 0;
    const bActive = isActiveTrackedMission(b) ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aTerm = isTerminalLifecycle(a.lifecycle) ? 1 : 0;
    const bTerm = isTerminalLifecycle(b.lifecycle) ? 1 : 0;
    if (aTerm !== bTerm) return aTerm - bTerm;
    return (b.submittedAtMs || 0) - (a.submittedAtMs || 0);
  });
}

function loadTrackedMissions(): TrackedMission[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(TRACKED_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed
      .filter((m: TrackedMission) => {
        if (!m || !m.id) return false;
        const lc = (m.lifecycle || '').trim();
        const isUnverified = !lc || /^unknown$/i.test(lc);
        if (isUnverified && (!m.submittedAtMs || now - m.submittedAtMs > 5 * 60_000)) {
          return false;
        }
        return true;
      })
      .slice(0, MAX_TRACKED);
  } catch {
    return [];
  }
}

function persistTrackedMissions() {
  if (swarmState.modeType !== 'REAL') return;
  try {
    localStorage.setItem(TRACKED_KEY, JSON.stringify(swarmState.trackedMissions.slice(0, MAX_TRACKED)));
  } catch {
    /* storage full or unavailable: tracking stays in-memory only */
  }
}

export function trackMission(
  m: Pick<TrackedMission, 'id' | 'objective' | 'contract'> & {
    submittedAtMs?: number;
    lifecycle?: string;
  }
) {
  swarmState.trackedMissions.unshift({
    ...m,
    submittedAtMs: m.submittedAtMs ?? Date.now(),
    lifecycle: m.lifecycle
  });
  sortTrackedMissions();
  swarmState.trackedMissions.splice(MAX_TRACKED);
  persistTrackedMissions();
}

export function isTerminalLifecycle(lifecycle?: string): boolean {
  return !!lifecycle && TERMINAL_RE.test(lifecycle);
}

let isRefreshingTrackedMissions = false;

export async function refreshTrackedMissions() {
  if (isRefreshingTrackedMissions || isDemoMode()) return;
  isRefreshingTrackedMissions = true;
  try {
    const nonTerminal = swarmState.trackedMissions.filter(m => !isTerminalLifecycle(m.lifecycle));
    const candidates = [
      ...nonTerminal.filter(m => isActiveTrackedMission(m)),
      ...nonTerminal.filter(m => !isActiveTrackedMission(m))
    ].slice(0, 6);
    for (const m of candidates) {
      const id = encodeURIComponent(m.id);
      const [detail, attempts] = await Promise.all([
        executeOperatorRequest('GET', `/v1/missions/${id}`),
        executeOperatorRequest('GET', `/v1/missions/${id}/execution-attempts`)
      ]);
      if (isDemoMode()) return;
      if (detail.ok && detail.data) {
        const d = detail.data;
        m.lifecycle = String(d.lifecycle ?? d.status ?? d.state ?? m.lifecycle ?? '');
        if (Array.isArray(d.tasks)) m.tasks = d.tasks;
        m.waitingTasks =
          d.scheduling_policy?.waiting && typeof d.scheduling_policy.waiting === 'object'
            ? d.scheduling_policy.waiting
            : undefined;
        m.isolationSource = d.isolation?.source ? String(d.isolation.source) : undefined;
        const backfilledStart =
          finiteNumber(d.accepted_at_ms) ??
          finiteNumber(d.created_at_ms) ??
          finiteNumber(d.isolation?.isolated_at);
        if (backfilledStart && (!m.submittedAtMs || m.submittedAtMs <= 0)) {
          m.submittedAtMs = backfilledStart;
        }
        m.lastError = undefined;
      } else {
        m.lastError = detail.status === 404 ? 'Controller 未找到该 Mission' : detail.error || `HTTP ${detail.status}`;
      }
      if (attempts.ok && Array.isArray(attempts.data?.attempts)) m.attempts = attempts.data.attempts;
      m.lastRefreshedMs = Date.now();
    }
    if (candidates.length) {
      sortTrackedMissions();
      persistTrackedMissions();
    }
  } finally {
    isRefreshingTrackedMissions = false;
  }
}

export async function cancelMission(missionId: string) {
  if (swarmState.modeType === 'DEMO') {
    const mission = swarmState.trackedMissions.find(m => m.id === missionId);
    if (!mission) {
      return { ok: false, status: 404, error: `[DEMO] 未找到任务 ${missionId}` };
    }
    mission.lifecycle = 'CANCELLED';
    mission.lastRefreshedMs = Date.now();
    if (Array.isArray(mission.tasks)) {
      mission.tasks = mission.tasks.map(t => ({ ...t, status: 'Cancelled' }));
    }
    if (Array.isArray(mission.attempts)) {
      mission.attempts = mission.attempts.map(a => ({ ...a, status: 'Cancelled', phase: 'CANCELLED_BY_OPERATOR' }));
    }
    stopDemoMissionNavigation(missionId);
    return {
      ok: true,
      status: 200,
      data: { mission_id: missionId, lifecycle: 'CANCELLED', demo: true }
    };
  }
  const safeId = /^[A-Za-z0-9._:-]{1,128}$/.test(missionId)
    ? missionId
    : encodeURIComponent(missionId);
  const res = await executeOperatorRequest('POST', `/v1/missions/${safeId}/cancel`, {});
  await refreshTrackedMissions();
  return res;
}

export interface SlotReleaseResult {
  ok: boolean;
  requiresAdminSettlement?: boolean;
  hasUnknownAttempt?: boolean;
  status?: number;
  missionId: string;
  title: string;
  message: string;
}

/**
 * Inspects a mission holding a device's resource slot via `/recovery` and `/execution-attempts`.
 * - Normal active missions are cancelled via `POST /v1/missions/{id}/cancel`.
 * - `SafetyStop` / `Unknown` locks require ThinkPad `recovery-admin` settlement and cannot be
 *   bypassed by the mobile `operator` cert; returns explicit, actionable guidance instead.
 */
export async function inspectAndReleaseDeviceSlot(
  deviceId: string,
  missionId: string
): Promise<SlotReleaseResult> {
  if (swarmState.modeType === 'DEMO') {
    const dev = swarmState.devices.find(d => d.id === deviceId);
    if (dev) dev.slotLock = undefined;
    const m = swarmState.trackedMissions.find(item => item.id === missionId);
    if (m) m.lifecycle = 'CANCELLED';
    return {
      ok: true,
      status: 200,
      missionId,
      title: '演示槽位已释放',
      message: `[DEMO] 已释放 ${deviceId} 的任务槽位 (${missionId})。`
    };
  }

  const cleanMissionId = missionId.trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(cleanMissionId)) {
    return {
      ok: false,
      status: 400,
      missionId,
      title: `无效的任务 ID`,
      message: `任务标识 "${missionId}" 格式不符合 RoboGuide 路径规范，无法释放 ${deviceId} 槽位。`
    };
  }

  // Keep literal ':' unencoded to match OperatorPathPolicy ID regex [A-Za-z0-9._:-]
  const [recRes, attRes] = await Promise.all([
    executeOperatorRequest('GET', `/v1/missions/${cleanMissionId}/recovery`),
    executeOperatorRequest('GET', `/v1/missions/${cleanMissionId}/execution-attempts`)
  ]);

  if (!recRes.ok) {
    if (recRes.status === 404) {
      await fetchControllerInventory();
      return {
        ok: true,
        status: 404,
        missionId: cleanMissionId,
        title: `${deviceId} 原占位任务已结束`,
        message: `Controller 未找到任务 ${cleanMissionId}（HTTP 404），已刷新设备槽位状态。`
      };
    }
    return {
      ok: false,
      status: recRes.status,
      missionId: cleanMissionId,
      title: `查询 ${deviceId} 槽位恢复状态失败`,
      message: `无法获取任务 ${cleanMissionId} 的 /recovery 状态 (HTTP ${recRes.status}: ${recRes.rawBody || recRes.error || '网络异常'})，已中止取消操作以免误判 SafetyStop 状态。`
    };
  }

  const rec = recRes.data || null;
  const attempts: any[] =
    attRes.ok && Array.isArray(attRes.data?.attempts) ? attRes.data.attempts : [];
  const isoSource = String(rec?.isolation?.source || '');
  const missionStatus = String(rec?.status || '');
  const ownershipRetained = Boolean(rec?.ownership_retained);
  const hasUnknownAttempt = attempts.some(
    a => String(a?.status || '').toLowerCase() === 'unknown'
  );

  if (
    hasUnknownAttempt ||
    isoSource === 'SafetyStop' ||
    (missionStatus === 'Cancelling' && ownershipRetained)
  ) {
    if (hasUnknownAttempt) {
      return {
        ok: false,
        requiresAdminSettlement: true,
        hasUnknownAttempt: true,
        status: recRes.status || 409,
        missionId: cleanMissionId,
        title: `${deviceId} 槽位处于 SafetyStop (Unknown 锁)`,
        message:
          `任务 ${cleanMissionId} 存在 Unknown 执行记录（Controller fail-closed 保护拒绝手机侧强制释放）。` +
          `请确认机器狗已停稳并在 ThinkPad 运行 rg-fleet-preflight --check 查看恢复指引。`
      };
    }
    return {
      ok: false,
      requiresAdminSettlement: true,
      hasUnknownAttempt: false,
      status: recRes.status || 409,
      missionId: cleanMissionId,
      title: `${deviceId} 槽位需 ThinkPad 管理员结案`,
      message:
        `任务 ${cleanMissionId} 处于 SafetyStop 人工复核状态，手机 operator 证书无权执行安全结案。` +
        `请确认机器狗已停稳，在 ThinkPad 执行：rg-fleet-preflight --clean-slots --confirm-stopped`
    };
  }

  const cancelRes = await cancelMission(cleanMissionId);
  await fetchControllerInventory();
  if (cancelRes.ok) {
    return {
      ok: true,
      status: cancelRes.status,
      missionId: cleanMissionId,
      title: `已提交释放 ${deviceId} 槽位`,
      message: `Controller 已受理任务 ${cleanMissionId} 的取消请求 (HTTP ${cancelRes.status})，槽位将在机器狗回报停稳后自动释放。`
    };
  }
  return {
    ok: false,
    status: cancelRes.status,
    missionId: cleanMissionId,
    title: `释放 ${deviceId} 槽位失败`,
    message: `HTTP ${cancelRes.status}: ${cancelRes.rawBody || cancelRes.error || '取消请求被拒，请在 ThinkPad 运行 rg-fleet-preflight --check'}`
  };
}

// ---------------------------------------------------------------------------
// Mission Intelligence Client (/v1/mission-requests): deliberation, clarification & approval
// ---------------------------------------------------------------------------

const MISSION_REQ_KEY = 'deaios_mission_requests';

function loadMissionRequests(): MissionRequestItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(MISSION_REQ_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, MAX_TRACKED) : [];
  } catch {
    return [];
  }
}

function persistMissionRequests() {
  if (swarmState.modeType !== 'REAL') return;
  try {
    localStorage.setItem(MISSION_REQ_KEY, JSON.stringify(swarmState.missionRequests.slice(0, MAX_TRACKED)));
  } catch {
    /* ignore */
  }
}

export function upsertMissionRequest(record: MissionRequestItem) {
  if (!record || !record.request_id) return;
  const idx = swarmState.missionRequests.findIndex(r => r.request_id === record.request_id);
  if (idx >= 0) {
    const prevCheck = swarmState.missionRequests[idx].preflightCheck;
    if (prevCheck && prevCheck.draftRevision === record.draft_revision && prevCheck.draftDigest === record.draft_digest) {
      record.preflightCheck = prevCheck;
    }
    swarmState.missionRequests[idx] = record;
  } else {
    swarmState.missionRequests.unshift(record);
    swarmState.missionRequests.splice(MAX_TRACKED);
  }
  persistMissionRequests();

  // If accepted by Controller, also track its authoritative execution lifecycle
  if (record.lifecycle === 'Accepted' && record.mission_id) {
    const reqStartMs = record.updated_at_ms || record.created_at_ms || Date.now();
    const known = clusterMissionStateCache.get(record.mission_id);
    const existing = swarmState.trackedMissions.find(m => m.id === record.mission_id);
    if (existing) {
      if (reqStartMs > 0 && (!existing.submittedAtMs || existing.submittedAtMs <= 0 || reqStartMs < existing.submittedAtMs)) {
        existing.submittedAtMs = reqStartMs;
      }
      if (!existing.lifecycle && known?.lifecycle) {
        existing.lifecycle = known.lifecycle;
      }
      sortTrackedMissions();
      persistTrackedMissions();
    } else {
      const obj =
        known?.objective ||
        record.assessment?.objective ||
        record.dialogue?.[0]?.content ||
        record.mission_id;
      const initialLifecycle =
        known?.lifecycle ?? (Date.now() - reqStartMs <= 2 * 60_000 ? undefined : 'Unknown');
      trackMission({
        id: record.mission_id,
        objective: obj,
        contract:
          known?.contract ||
          (swarmState.modeType === 'DEMO' ? 'demo.mission.intelligence@v0.5' : 'mission.intelligence@v0.5'),
        submittedAtMs: reqStartMs,
        lifecycle: initialLifecycle
      });
    }
  }
}

const PENDING_CMD_KEY = 'deaios_pending_command';

function loadPendingCommand(): PendingCommandFence | null {
  try {
    const raw = localStorage.getItem(PENDING_CMD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.idempotencyKey) return null;
    if (parsed.status === 'pending') return parsed;
    if (parsed.status === 'in_flight') {
      // App restarted mid-flight before an explicit HTTP response was recorded
      return { ...parsed, status: 'pending' };
    }
    return null;
  } catch {
    return null;
  }
}

function setPendingCommand(cmd: PendingCommandFence | null) {
  swarmState.pendingCommand = cmd;
  if (swarmState.modeType !== 'REAL') return;
  try {
    if (cmd) {
      localStorage.setItem(PENDING_CMD_KEY, JSON.stringify(cmd));
    } else {
      localStorage.removeItem(PENDING_CMD_KEY);
    }
  } catch {
    /* ignore */
  }
}

async function runIdempotentMissionCommand(path: string, body: any, description: string) {
  if (swarmState.pendingCommand?.status === 'in_flight') {
    return {
      ok: false,
      status: 409,
      error: '上一条指令正在等待中枢响应，请稍候…'
    };
  }
  if (swarmState.pendingCommand?.status === 'pending') {
    return {
      ok: false,
      status: 409,
      error: '上一条指令尚未确认结果，请先点击「对账查询 (/observe)」确认后再发新指令，避免重复下发。'
    };
  }
  const idempotencyKey = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const cmd: PendingCommandFence = {
    method: 'POST',
    path,
    idempotencyKey,
    createdAtMs: Date.now(),
    description,
    status: 'in_flight'
  };
  setPendingCommand(cmd);
  const res = await executeOperatorRequest('POST', path, body, idempotencyKey);
  if (res.status > 0) {
    // Server returned an explicit HTTP response, so the network outcome is known
    setPendingCommand(null);
  } else {
    // Network drop, timeout, or socket error: activate the reconciliation fence
    setPendingCommand({
      ...cmd,
      status: 'pending',
      errorDetail: res.error || '网络连接中断或超时'
    });
  }
  if (res.ok && res.data?.request_id) {
    upsertMissionRequest(res.data as MissionRequestItem);
  }
  return res;
}

export async function observePendingCommand(reconcile = false) {
  if (swarmState.modeType === 'DEMO') {
    setPendingCommand(null);
    return {
      ok: true,
      status: 200,
      clearedFence: true,
      title: '演示围栏已解除',
      message: '已清除离线演示模式的挂起指令状态。',
      data: { status: 'complete', demo: true }
    };
  }
  const pending = swarmState.pendingCommand;
  if (!pending) {
    return {
      ok: false,
      status: 400,
      clearedFence: false,
      title: '无待对账指令',
      message: '当前没有待对账的挂起指令。',
      error: '当前没有待对账的挂起指令'
    };
  }
  const route = reconcile ? '/v1/http-commands/reconcile' : '/v1/http-commands/observe';
  const res = await executeOperatorRequest('POST', route, {
    method: pending.method,
    path: pending.path,
    idempotency_key: pending.idempotencyKey
  });

  if (res.ok && res.data) {
    pending.lastObservation = res.data;
    if (res.data.progress?.request_id && res.data.progress?.lifecycle) {
      upsertMissionRequest(res.data.progress as MissionRequestItem);
    }
    if (res.data.status === 'complete') {
      const respObj = res.data.response;
      const resolvedRequest =
        respObj?.request?.request_id && respObj?.request?.lifecycle
          ? respObj.request
          : respObj?.request_id && respObj?.lifecycle
            ? respObj
            : null;
      if (resolvedRequest) {
        upsertMissionRequest(resolvedRequest as MissionRequestItem);
      }
      setPendingCommand(null);
      const lc = resolvedRequest?.lifecycle ? `（任务状态：${resolvedRequest.lifecycle}）` : '';
      return {
        ...res,
        clearedFence: true,
        title: '对账完成，围栏已解除',
        message: `中枢已确认该指令的最终结果${lc}，现在可以继续发送新任务。`
      };
    }

    setPendingCommand({ ...pending });
    if (res.data.executing === true) {
      const lc = res.data.progress?.lifecycle ? `（当前阶段：${res.data.progress.lifecycle}）` : '';
      return {
        ...res,
        clearedFence: false,
        title: '中枢仍在规划处理中',
        message: `Mission Service 已受理该指令且仍在执行规划${lc}，请稍候 10–20 秒后再点「对账查询 (/observe)」，切勿重复下发。`
      };
    }

    return {
      ...res,
      clearedFence: false,
      title: '原请求中断，等待恢复对账',
      message: '中枢记录该请求已中断且未在执行，请点击「恢复对账 (/reconcile)」清理挂起状态。'
    };
  }

  if (res.status === 404) {
    // Server never received the request; safe to clear fence
    setPendingCommand(null);
    return {
      ...res,
      ok: true,
      clearedFence: true,
      title: '中枢未收到该指令，围栏已解除',
      message: 'Mission Service 中无此幂等键记录（请求发出前已超时或断开），已自动解除防重发围栏，可直接重新发送。'
    };
  }

  return {
    ...res,
    clearedFence: false,
    title: '对账查询失败',
    message: `HTTP ${res.status}: ${res.rawBody || res.error || '未能连接 Mission Service'}`
  };
}

export function clearPendingCommandFence() {
  setPendingCommand(null);
}

// ---------------------------------------------------------------------------
// DEMO Mission Intelligence & Corridor Navigation Simulation
// ---------------------------------------------------------------------------

interface DemoNavTask {
  missionId: string;
  deviceId: string;
  targetRegionName: string;
  waypoints: Array<{ x: number; y: number }>;
  waypointIndex: number;
  taskId: string;
}

const demoActiveNavs = new Map<string, DemoNavTask>();

function clearDemoActiveNavigations() {
  demoActiveNavs.clear();
}

function stopDemoMissionNavigation(missionId: string) {
  for (const [devId, task] of demoActiveNavs.entries()) {
    if (task.missionId === missionId) {
      demoActiveNavs.delete(devId);
      const dev = swarmState.devices.find(d => d.id === devId);
      if (dev) {
        dev.status = swarmState.eStopTriggered ? 'ESTOP' : 'ONLINE';
        dev.posture = 'standing';
        dev.linearVelocity = 0;
        dev.currentMode = swarmState.eStopTriggered ? 'estop_brake' : 'cancelled (DEMO)';
      }
    }
  }
  if (swarmState.activeGoal && demoActiveNavs.size === 0) {
    swarmState.activeGoal = null;
  }
}

function parseDemoTargetDevices(text: string): string[] {
  const lower = text.toLowerCase();
  const hasDog1 = /狗\s*1|dog\s*1|lite3-dog1|1号|一号/.test(lower);
  const hasDog2 = /狗\s*2|dog\s*2|lite3-dog2|2号|二号/.test(lower);
  const hasBoth = /双狗|两只|编队|一起|同时/.test(lower);
  if (hasBoth || (hasDog1 && hasDog2)) return ['lite3-dog1', 'lite3-dog2'];
  if (hasDog1) return ['lite3-dog1'];
  if (hasDog2) return ['lite3-dog2'];
  return [];
}

function parseDemoTargetRegion(text: string): SceneTargetRegion | undefined {
  const regions = swarmState.sceneRegions.length > 0 ? swarmState.sceneRegions : DEMO_SCENE_REGIONS;
  // Exact or substring match against full region names first (longest name wins so 王老师办公室门口 beats 门口)
  const sorted = [...regions].sort((a, b) => b.name.length - a.name.length);
  for (const reg of sorted) {
    if (text.includes(reg.name)) return reg;
  }
  const aliases: Array<[RegExp, string]> = [
    [/茶水间|水房|咖啡/, '茶水间门口'],
    [/卫生间|洗手间|厕所/, '男卫生间门口'],
    [/电梯/, '电梯口'],
    [/王老师/, '王老师办公室门口'],
    [/李老师/, '李老师办公室门口'],
    [/公司大门|公司门|大门/, '公司门口'],
    [/起点|出发点|原点/, '起点']
  ];
  for (const [pattern, targetName] of aliases) {
    if (pattern.test(text)) {
      return regions.find(r => r.name === targetName);
    }
  }
  return undefined;
}

function buildDemoPlan(deviceIds: string[], region: SceneTargetRegion) {
  const tasks = deviceIds.map((devId, idx) => ({
    id: `task_nav_${idx + 1}`,
    description: `[DEMO] 派遣 ${devId} 前往「${region.name}」 (${region.center.x.toFixed(2)}, ${region.center.y.toFixed(2)}) 并停稳`,
    target_region: region.name,
    target_annotation_id: region.annotationId,
    target_pose: { x: region.center.x, y: region.center.y },
    roles: [
      {
        node_id: devId,
        execution: {
          capability_contract: {
            namespace: 'mobility',
            name: 'legged.navigation',
            version: 'v1'
          }
        }
      }
    ]
  }));
  return {
    schema_version: 'roboguide.mission-plan/v0.5',
    map_id: DEMO_MAP_ID,
    target_region: region.name,
    target_annotation_id: region.annotationId,
    tasks
  };
}

function buildCorridorPath(from: { x: number; y: number }, to: { x: number; y: number }): Array<{ x: number; y: number }> {
  const zoneOf = (p: { x: number; y: number }) => {
    if (p.y > 1.25) return 'restroom';
    if (p.y >= -1.35) return 'main';
    if (p.y >= -4.8) return 'south_conn';
    return 'south_wing';
  };
  const fromZone = zoneOf(from);
  const toZone = zoneOf(to);
  const pts: Array<{ x: number; y: number }> = [];

  if (fromZone === toZone) {
    pts.push({ x: to.x, y: to.y });
    return pts;
  }

  // Exit starting alcove onto main or south spine
  if (fromZone === 'restroom') {
    pts.push({ x: 10.65, y: 0.35 });
  } else if (fromZone === 'south_wing') {
    pts.push({ x: 7.55, y: -6.0 });
    if (toZone !== 'south_conn') {
      pts.push({ x: 7.55, y: -0.45 });
    }
  } else if (fromZone === 'south_conn') {
    if (toZone === 'south_wing') {
      pts.push({ x: 7.55, y: -6.0 });
    } else {
      pts.push({ x: 7.55, y: -0.45 });
    }
  } else if (fromZone === 'main' && (toZone === 'south_conn' || toZone === 'south_wing')) {
    pts.push({ x: 7.55, y: -0.45 });
  }

  // Enter destination zone
  if (toZone === 'restroom') {
    pts.push({ x: 10.65, y: 0.35 });
  } else if (toZone === 'south_conn') {
    pts.push({ x: 7.55, y: -2.6 });
  } else if (toZone === 'south_wing') {
    if (!pts.some(p => Math.abs(p.x - 7.55) < 0.2 && Math.abs(p.y + 6.0) < 0.2)) {
      pts.push({ x: 7.55, y: -6.0 });
    }
  }

  pts.push({ x: to.x, y: to.y });
  return pts;
}

function createDemoMissionRecord(instruction: string): MissionRequestItem {
  const now = Date.now();
  const suffix = Math.random().toString(36).slice(2, 8);
  const reqId = `req-demo-${now}-${suffix}`;
  const missionId = `msn-demo-${now}-${suffix}`;
  const devices = parseDemoTargetDevices(instruction);
  const region = parseDemoTargetRegion(instruction);

  const baseItem: MissionRequestItem = {
    request_id: reqId,
    mission_id: missionId,
    lifecycle: 'NeedsClarification',
    dialogue: [
      {
        turn_id: `turn-${now}-u1`,
        speaker: 'User',
        kind: 'Instruction',
        content: instruction,
        created_at_ms: now
      }
    ],
    assessment: {
      objective: instruction,
      constraints: [`共享地图: ${DEMO_MAP_ID}`, '[DEMO] 仅生成离线演示规划草案'],
      assumptions: [],
      open_questions: []
    },
    plan: null,
    draft_revision: 0,
    draft_digest: null,
    submission_intent: { mode: 'draft_only', draft_revision: null, draft_digest: null },
    approval_required: true,
    approval_reasons: [],
    issues: [],
    created_at_ms: now,
    updated_at_ms: now
  };

  if (devices.length === 0 || !region) {
    let question = '';
    if (devices.length === 0 && !region) {
      question = '请明确执行设备与目标区域：例如「让狗1前往茶水间门口」或「让狗2去电梯口」（可用地点：起点、公司门口、茶水间门口、男卫生间门口、电梯口、王老师办公室门口、李老师办公室门口）。';
    } else if (devices.length === 0) {
      question = `已识别目标「${region!.name}」，请确认指派哪台设备执行：狗1 (lite3-dog1, 电量58%) 还是 狗2 (lite3-dog2, 电量34%)，或双狗协同？`;
    } else {
      question = `已识别执行设备 ${devices.join(' + ')}，请补充目标区域名称（如：茶水间门口、公司门口、电梯口、王老师办公室门口、李老师办公室门口等）。`;
    }
    baseItem.dialogue.push({
      turn_id: `turn-${now}-q1`,
      speaker: 'MissionIntelligence',
      kind: 'ClarificationQuestion',
      content: question,
      created_at_ms: now + 10
    });
    baseItem.assessment!.open_questions = [question];
    return baseItem;
  }

  const plan = buildDemoPlan(devices, region);
  const digest = `sha256:demo${now.toString(16)}${suffix}`;
  baseItem.lifecycle = 'AwaitingApproval';
  baseItem.draft_revision = 1;
  baseItem.draft_digest = digest;
  baseItem.submission_intent = { mode: 'draft_only', draft_revision: 1, draft_digest: digest };
  baseItem.plan = plan;
  baseItem.approval_reasons = ['[DEMO] 涉及四足机器人空间移动导航，需操作员预检与授权执行'];
  baseItem.assessment = {
    objective: `[DEMO] 控制 ${devices.join(' + ')} 前往「${region.name}」 (${region.center.x.toFixed(2)}, ${region.center.y.toFixed(2)})`,
    constraints: [`共享地图: ${DEMO_MAP_ID}`, '室内走廊巡航速度 ≤ 0.55 m/s'],
    assumptions: ['[DEMO] 离线仿真双狗均已加载 1101_visual_dog2 地图坐标'],
    open_questions: []
  };
  return baseItem;
}

export async function createMissionRequest(instruction: string) {
  const attachedPhoto = swarmState.pendingReferencePhoto;
  const effectiveInstruction = attachedPhoto
    ? `${instruction}\n[参考图 Artifact: ${attachedPhoto.digest} (${attachedPhoto.uploadedToCluster ? '已上传至集群 :8090' : '本机已采集'})]`
    : instruction;

  if (swarmState.modeType === 'DEMO') {
    const record = createDemoMissionRecord(effectiveInstruction);
    upsertMissionRequest(record);
    if (attachedPhoto) swarmState.pendingReferencePhoto = null;
    return { ok: true, status: 201, data: record };
  }
  const res = await runIdempotentMissionCommand(
    '/v1/mission-requests',
    {
      schema_version: 'roboguide.mission-request-create/v0.2',
      instruction: effectiveInstruction,
      submission_mode: 'draft_only'
    },
    `创建任务草案: ${instruction.slice(0, 28)}`
  );
  if (res.ok && attachedPhoto) {
    swarmState.pendingReferencePhoto = null;
  }
  return res;
}

export async function fetchMissionRequest(requestId: string) {
  if (swarmState.modeType === 'DEMO') {
    const existing = swarmState.missionRequests.find(r => r.request_id === requestId);
    return existing
      ? { ok: true, status: 200, data: existing }
      : { ok: false, status: 404, error: `[DEMO] 未找到请求 ${requestId}` };
  }
  const res = await executeOperatorRequest('GET', `/v1/mission-requests/${encodeURIComponent(requestId)}`);
  if (res.ok && res.data?.request_id) {
    upsertMissionRequest(res.data as MissionRequestItem);
  }
  return res;
}

export async function replyMissionClarification(requestId: string, text: string, questionId?: string) {
  if (swarmState.modeType === 'DEMO') {
    const existing = swarmState.missionRequests.find(r => r.request_id === requestId);
    if (!existing) {
      return { ok: false, status: 404, error: `[DEMO] 未找到规划请求 ${requestId}` };
    }
    const now = Date.now();
    const updated: MissionRequestItem = JSON.parse(JSON.stringify(existing));
    updated.dialogue.push({
      turn_id: `turn-${now}-u`,
      speaker: 'User',
      kind: 'ClarificationAnswer',
      content: text,
      created_at_ms: now,
      in_reply_to: questionId || null
    });
    const combinedText = updated.dialogue
      .filter(t => t.speaker === 'User')
      .map(t => t.content)
      .join(' ');
    const devices = parseDemoTargetDevices(combinedText);
    const region = parseDemoTargetRegion(combinedText);

    if (devices.length > 0 && region) {
      const nextRev = (updated.draft_revision || 0) + 1;
      const digest = `sha256:demo${now.toString(16)}rev${nextRev}`;
      updated.lifecycle = 'AwaitingApproval';
      updated.draft_revision = nextRev;
      updated.draft_digest = digest;
      updated.submission_intent = { mode: 'draft_only', draft_revision: nextRev, draft_digest: digest };
      updated.plan = buildDemoPlan(devices, region);
      updated.approval_reasons = ['[DEMO] 涉及四足机器人空间移动导航，需操作员预检与授权执行'];
      updated.assessment = {
        objective: `[DEMO] 控制 ${devices.join(' + ')} 前往「${region.name}」 (${region.center.x.toFixed(2)}, ${region.center.y.toFixed(2)})`,
        constraints: [`共享地图: ${DEMO_MAP_ID}`, '室内走廊巡航速度 ≤ 0.55 m/s'],
        assumptions: ['[DEMO] 已结合澄清补充内容生成可执行草案'],
        open_questions: []
      };
      updated.updated_at_ms = now;
    } else {
      const q =
        devices.length === 0
          ? '仍需确认执行设备：请回复「狗1」「狗2」或「双狗」。'
          : '仍需明确目标地点（如：起点、公司门口、茶水间门口、男卫生间门口、电梯口、王老师办公室门口、李老师办公室门口）。';
      updated.lifecycle = 'NeedsClarification';
      updated.dialogue.push({
        turn_id: `turn-${now}-q`,
        speaker: 'MissionIntelligence',
        kind: 'ClarificationQuestion',
        content: q,
        created_at_ms: now + 5
      });
      if (updated.assessment) {
        updated.assessment.open_questions = [q];
      }
      updated.updated_at_ms = now;
    }
    upsertMissionRequest(updated);
    return { ok: true, status: 200, data: updated };
  }

  const payload: Record<string, string> = { text };
  if (questionId && questionId.trim()) {
    payload.question_id = questionId.trim();
  }
  return await runIdempotentMissionCommand(
    `/v1/mission-requests/${encodeURIComponent(requestId)}/messages`,
    payload,
    `回复澄清 (${requestId.slice(0, 14)})`
  );
}

/** Preflight `/check` on the exact displayed draft plan without granting execution authority. */
export async function checkMissionRequestDraft(r: MissionRequestItem): Promise<PreflightCheckResult> {
  if (!r.plan) {
    const emptyRes: PreflightCheckResult = {
      checkedAtMs: Date.now(),
      draftRevision: r.draft_revision,
      draftDigest: r.draft_digest || '',
      planValid: false,
      supportOk: false,
      summary: '当前草案尚未生成可执行 MissionPlan'
    };
    r.preflightCheck = emptyRes;
    return emptyRes;
  }

  if (swarmState.modeType === 'DEMO') {
    const tasks: any[] = Array.isArray(r.plan.tasks) ? r.plan.tasks : [];
    const targetRegionName = String(r.plan.target_region || tasks[0]?.target_region || '');
    const regionExists = swarmState.sceneRegions.some(reg => reg.name === targetRegionName);
    const assignedIds: string[] = tasks
      .map(t => String(t?.roles?.[0]?.node_id || ''))
      .filter(Boolean);
    const onlineOk = assignedIds.every(id => {
      const dev = swarmState.devices.find(d => d.id === id);
      return Boolean(dev && dev.status !== 'OFFLINE' && dev.status !== 'ESTOP');
    });
    const planValid = tasks.length > 0 && regionExists;
    const supportOk = !swarmState.eStopTriggered && onlineOk;
    const summary = [
      planValid ? `✓ [DEMO] 计划合同校验通过 (${tasks.length} 个导航子任务)` : '✗ [DEMO] 计划缺少有效目标区域',
      supportOk ? `✓ ${assignedIds.join(' & ')} 在地图 ${DEMO_MAP_ID} 上就绪` : '⚠ [DEMO] 节点处于急停或离线状态'
    ].join(' ｜ ');

    const demoResult: PreflightCheckResult = {
      checkedAtMs: Date.now(),
      draftRevision: r.draft_revision,
      draftDigest: r.draft_digest || '',
      planValid,
      supportOk,
      summary,
      rawValidate: { valid: planValid, demo: true },
      rawSupport: { status: supportOk ? 'ready' : 'blocked', demo: true }
    };
    r.preflightCheck = demoResult;
    return demoResult;
  }

  const [valRes, supRes] = await Promise.all([
    executeOperatorRequest('POST', '/v1/missions/validate-plan', r.plan),
    executeOperatorRequest('POST', '/v1/missions/assess-initial-support', r.plan)
  ]);
  const planValid = valRes.ok && valRes.data?.valid !== false;
  const supportStatus = String(supRes.data?.status ?? supRes.data?.outcome ?? (supRes.ok ? 'ready' : 'blocked')).toLowerCase();
  const supportOk = supRes.ok && !/block|unsupport|reject|fail|unavail/.test(supportStatus);
  const summaryParts: string[] = [];
  summaryParts.push(planValid ? '✓ 计划合同校验通过' : `✗ 合同校验未通过 (${valRes.data?.error || valRes.rawBody || valRes.status})`);
  summaryParts.push(supportOk ? '✓ 当前集群具备初始执行支持' : `⚠ 初始支持受阻 (${supRes.data?.reason || supRes.data?.error || supportStatus})`);

  const result: PreflightCheckResult = {
    checkedAtMs: Date.now(),
    draftRevision: r.draft_revision,
    draftDigest: r.draft_digest || '',
    planValid,
    supportOk,
    summary: summaryParts.join(' ｜ '),
    rawValidate: valRes.data,
    rawSupport: supRes.data
  };
  r.preflightCheck = result;
  persistMissionRequests();
  return result;
}

function dispatchDemoMissionExecution(record: MissionRequestItem) {
  const tasks: any[] = Array.isArray(record.plan?.tasks) ? record.plan.tasks : [];
  if (tasks.length === 0) return;

  const tracked = swarmState.trackedMissions.find(m => m.id === record.mission_id);
  if (tracked) {
    tracked.lifecycle = 'DISPATCHED';
    tracked.tasks = tasks.map(t => ({ task_id: String(t.id), status: 'Pending' }));
    tracked.attempts = tasks.map((t, idx) => ({
      attempt_id: `att-demo-${Date.now()}-${idx}`,
      execution_id: `exec-demo-${Date.now()}-${idx}`,
      node_id: String(t?.roles?.[0]?.node_id || 'lite3-dog1'),
      status: 'Running',
      phase: 'PLANNING_CORRIDOR_PATH',
      task_id: String(t.id)
    }));
    tracked.lastRefreshedMs = Date.now();
  }

  for (const t of tasks) {
    const devId = String(t?.roles?.[0]?.node_id || 'lite3-dog1');
    const dev = swarmState.devices.find(d => d.id === devId);
    const targetRegionName = String(t.target_region || record.plan?.target_region || '');
    const region = swarmState.sceneRegions.find(r => r.name === targetRegionName);
    const goalPt = t.target_pose || region?.center;
    if (!dev || !goalPt) continue;

    const fromPt = dev.pose ? { x: dev.pose.x, y: dev.pose.y } : { x: 0.85, y: -0.55 };
    const waypoints = buildCorridorPath(fromPt, { x: Number(goalPt.x), y: Number(goalPt.y) });
    dev.status = swarmState.eStopTriggered ? 'ESTOP' : 'BUSY';
    dev.posture = swarmState.eStopTriggered ? 'braked' : 'trotting';
    dev.currentMode = `navigating → ${targetRegionName || '目标点'} (DEMO)`;

    demoActiveNavs.set(devId, {
      missionId: record.mission_id,
      deviceId: devId,
      targetRegionName: targetRegionName || '目标点',
      waypoints,
      waypointIndex: 0,
      taskId: String(t.id)
    });
  }

  const firstTask = tasks[0];
  const firstPose = firstTask?.target_pose;
  if (firstPose) {
    swarmState.activeGoal = {
      x: Number(firstPose.x),
      y: Number(firstPose.y),
      label: String(firstTask.target_region || '目标点'),
      assignedDeviceId: String(firstTask?.roles?.[0]?.node_id || '')
    };
  }
  syncSharedMapState();
}

/** Grants submission of exactly the displayed draft revision/digest (workbench `/execute`). */
export async function executeMissionRequest(requestId: string, draftRevision: number, draftDigest: string) {
  if (swarmState.modeType === 'DEMO') {
    const existing = swarmState.missionRequests.find(r => r.request_id === requestId);
    if (!existing) {
      return { ok: false, status: 404, error: `[DEMO] 未找到规划请求 ${requestId}` };
    }
    if (['Cancelled', 'Accepted', 'Failed'].includes(existing.lifecycle) || !['AwaitingApproval', 'AwaitingExecution', 'Drafted'].includes(existing.lifecycle)) {
      return {
        ok: false,
        status: 409,
        error: `[DEMO] 当前草案状态为 ${existing.lifecycle}，不可重复授权或执行`
      };
    }
    if (existing.draft_revision !== draftRevision || existing.draft_digest !== draftDigest) {
      return { ok: false, status: 409, error: '[DEMO] 草案版本已变化，请核对最新草案后再授权执行' };
    }
    if (swarmState.eStopTriggered) {
      return { ok: false, status: 409, error: '[DEMO] 当前处于仿真急停状态，请先解除急停再下发执行' };
    }
    const updated: MissionRequestItem = {
      ...existing,
      lifecycle: 'Accepted',
      updated_at_ms: Date.now()
    };
    upsertMissionRequest(updated);
    dispatchDemoMissionExecution(updated);
    return { ok: true, status: 200, data: updated };
  }

  const res = await runIdempotentMissionCommand(
    `/v1/mission-requests/${encodeURIComponent(requestId)}/execute`,
    {
      draft_revision: draftRevision,
      draft_digest: draftDigest
    },
    `授权执行草案 rev ${draftRevision}`
  );
  if (res.ok) {
    await refreshTrackedMissions();
  }
  return res;
}

/** Independent risk approval of the displayed draft (needs an approver-role certificate). */
export async function approveMissionRequest(requestId: string, draftRevision: number, draftDigest: string) {
  if (swarmState.modeType === 'DEMO') {
    return await executeMissionRequest(requestId, draftRevision, draftDigest);
  }
  const res = await runIdempotentMissionCommand(
    `/v1/mission-requests/${encodeURIComponent(requestId)}/approve`,
    {
      draft_revision: draftRevision,
      draft_digest: draftDigest
    },
    `风险审批草案 rev ${draftRevision}`
  );
  if (res.ok) {
    await refreshTrackedMissions();
  }
  return res;
}

export async function cancelMissionRequest(requestId: string) {
  if (swarmState.modeType === 'DEMO') {
    const existing = swarmState.missionRequests.find(r => r.request_id === requestId);
    if (!existing) {
      return { ok: false, status: 404, error: `[DEMO] 未找到规划请求 ${requestId}` };
    }
    const updated: MissionRequestItem = {
      ...existing,
      lifecycle: 'Cancelled',
      updated_at_ms: Date.now()
    };
    upsertMissionRequest(updated);
    return { ok: true, status: 200, data: updated };
  }
  return await runIdempotentMissionCommand(
    `/v1/mission-requests/${encodeURIComponent(requestId)}/cancel`,
    {},
    `取消规划请求 ${requestId.slice(0, 14)}`
  );
}

export async function retryMissionRequest(requestId: string) {
  if (swarmState.modeType === 'DEMO') {
    return await fetchMissionRequest(requestId);
  }
  return await runIdempotentMissionCommand(
    `/v1/mission-requests/${encodeURIComponent(requestId)}/retry`,
    {},
    `重试对账 ${requestId.slice(0, 14)}`
  );
}

export async function refreshMissionRequests() {
  if (isDemoMode()) return;
  // 1. Try listing recent requests if Mission Service supports GET /v1/mission-requests
  const listRes = await executeOperatorRequest('GET', '/v1/mission-requests?limit=15');
  if (isDemoMode()) return;
  if (listRes.ok && Array.isArray(listRes.data?.mission_requests)) {
    for (const item of [...listRes.data.mission_requests].reverse()) {
      if (item && item.request_id) {
        upsertMissionRequest(item as MissionRequestItem);
      }
    }
    return;
  }
  // 2. Otherwise refresh known active request IDs
  const active = swarmState.missionRequests
    .filter(r => !['Accepted', 'Cancelled', 'Failed'].includes(r.lifecycle))
    .slice(0, 5);
  for (const r of active) {
    await fetchMissionRequest(r.request_id);
  }
}

export function formatArtifactFetchError(
  status: number,
  error?: string,
  rawBody?: string
): string {
  const detail = (rawBody || error || '').trim();
  const lower = detail.toLowerCase();
  if (status === 403) {
    const suffix = detail ? ` (${detail.slice(0, 120)})` : '';
    return `无权读取 :8090 实拍产物 (HTTP 403)${suffix}。请在 ThinkPad 运行 rg-fleet-preflight --sync-mobile-photo-authz 授权手机读取孤立实拍产物。`;
  }
  if (status === 404) {
    return 'Artifact Store (:8090) 未找到该实拍摘要 (HTTP 404)，产物可能尚未上传完成或已清理。';
  }
  if (
    status === 0 ||
    lower.includes('unknownissuer') ||
    lower.includes('ssl') ||
    lower.includes('tls') ||
    lower.includes('handshake') ||
    lower.includes('certificate')
  ) {
    const suffix = detail ? ` (${detail.slice(0, 120)})` : '';
    return `无法连接 :8090 实拍存储或 mTLS 证书校验失败${suffix}，请检查手机 Artifact 证书与 Tailscale 网络。`;
  }
  return detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`;
}

export async function fetchRemoteArtifact(
  digest: string
): Promise<{ ok: boolean; dataUri?: string; sizeBytes?: number; error?: string }> {
  const clean = digest.trim();
  if (!/^(sha256:)?[a-fA-F0-9]{64}$/.test(clean)) {
    return { ok: false, error: '无效的 Artifact 摘要格式' };
  }
  // Keep literal ':' unencoded to match OperatorPathPolicy & integration-server artifact_http route
  const res = await executeOperatorRequest('GET', `/v1/artifacts/${clean}`);
  if (res.ok && res.dataBase64) {
    return {
      ok: true,
      dataUri: `data:${res.mimeType || 'image/jpeg'};base64,${res.dataBase64}`,
      sizeBytes: res.sizeBytes || 0
    };
  }
  return {
    ok: false,
    error: formatArtifactFetchError(res.status, res.error, res.rawBody)
  };
}

/**
 * Fetches the newest remote camera capture artifact uploaded by a specific robot node
 * (first trying live `capture-result.latestCaptureDigest`, then `/v1/memories` photo artifacts).
 */
export async function fetchLatestNodeCapture(deviceId: string): Promise<{
  ok: boolean;
  dataUri?: string;
  digest?: string;
  memoryId?: string;
  createdAtMs?: number;
  sizeBytes?: number;
  source?: 'capture-result' | 'memories';
  error?: string;
}> {
  const dev = swarmState.devices.find(d => d.id === deviceId);
  let lastErr = '';

  if (dev?.latestCaptureDigest) {
    const direct = await fetchRemoteArtifact(dev.latestCaptureDigest);
    if (direct.ok && direct.dataUri) {
      return {
        ok: true,
        dataUri: direct.dataUri,
        digest: dev.latestCaptureDigest,
        createdAtMs: dev.receivedAtMs,
        sizeBytes: direct.sizeBytes,
        source: 'capture-result'
      };
    }
    lastErr = direct.error || '';
  }

  const memRes = await executeOperatorRequest('GET', '/v1/memories');
  if (memRes.ok && Array.isArray(memRes.data?.memories)) {
    const candidates = memRes.data.memories
      .filter((m: any) => {
        const ownerId = String(m?.owner?.node_id || '');
        const mediaType = String(m?.media_type || '').toLowerCase();
        return ownerId === deviceId && mediaType.startsWith('image/') && m?.artifact?.content_digest;
      })
      .sort((a: any, b: any) => (Number(b?.created_at) || 0) - (Number(a?.created_at) || 0));

    for (const item of candidates) {
      const digest = String(item.artifact.content_digest);
      const art = await fetchRemoteArtifact(digest);
      if (art.ok && art.dataUri) {
        return {
          ok: true,
          dataUri: art.dataUri,
          digest,
          memoryId: item?.selector?.memory_id ? String(item.selector.memory_id) : undefined,
          createdAtMs: Number(item?.created_at) || undefined,
          sizeBytes: art.sizeBytes,
          source: 'memories'
        };
      }
      lastErr = lastErr || art.error || '';
    }
  } else if (!memRes.ok && !lastErr) {
    lastErr = formatArtifactFetchError(memRes.status, memRes.error, memRes.rawBody);
  }

  return {
    ok: false,
    error: lastErr || '该节点暂无可读取的远端抓拍图像产物'
  };
}

/** Grounded natural-language Q&A backed by live Controller state (REAL) or labeled DEMO world state. */
export async function askGroundedQuestion(question: string): Promise<ChatAnswerCard> {
  const isDemo = swarmState.modeType === 'DEMO';
  if (!isDemo) {
    await Promise.all([fetchControllerInventory(), refreshTrackedMissions()]);
  }
  const q = question.trim();
  const lower = q.toLowerCase();
  const lines: string[] = [];
  let title = isDemo ? '[DEMO] 共享地图与双狗状态核对' : '集群实时状态核对';

  if (!swarmState.controllerOnline && !isDemo) {
    title = '⚠️ 尚未读取到 Controller 实时数据';
    lines.push(`当前未能连接到中枢 (${swarmState.controllerEndpoint})。`);
    lines.push('请点击右上角「配网 ⚙️」检查 ThinkPad IP (192.168.20.113) 与 Operator mTLS 证书。');
    lines.push('（也可点击「开启本地离线演示」先体验双狗共享地图 1101_visual_dog2 与交互流程；未接通真实数据源时不猜测实机在线状态或电量）');
  } else if (/地点|目标|区域|哪|地图|位置|坐标|scene|region|map/.test(lower)) {
    const activeMapId = swarmState.sharedMap.mapId || '未知地图';
    title = isDemo
      ? `🗺️ [DEMO] 共享地图 ${activeMapId} 目标点与双狗位置 (${swarmState.sceneRegions.length} 处)`
      : `🗺️ 现场可用场景目标点 (${swarmState.sceneRegions.length})`;

    if (swarmState.sceneRegions.length === 0) {
      lines.push('当前未从 /v1/state/records 读到已发布的 scene-targets 区域。');
    } else {
      for (const r of swarmState.sceneRegions) {
        const coordText = r.points.length > 0 || (r.center && (r.center.x !== 0 || r.center.y !== 0))
          ? `中心(${r.center.x.toFixed(2)}, ${r.center.y.toFixed(2)})`
          : '待解析坐标';
        lines.push(`• 「${r.name}」 ${coordText} · ID: ${r.annotationId} · 地图: ${r.mapId}`);
      }
    }

    for (const d of swarmState.devices) {
      if (d.pose) {
        const near = nearestRegion(d.pose.x, d.pose.y, swarmState.sceneRegions);
        const nearStr = near ? ` · 邻近「${near.region.name}」(${near.distance.toFixed(2)}m)` : '';
        lines.push(
          `📍 ${d.id} [${formatDeviceStatusZh(d.status)}] 坐标: (${d.pose.x.toFixed(2)}, ${d.pose.y.toFixed(2)}), 朝向 ${formatYawDeg(d.pose.theta)} [地图: ${d.mapId || '未知'}]${nearStr}`
        );
      } else if (d.kind === 'fixed_camera') {
        lines.push(`🖥️ ${d.id} [${formatDeviceStatusZh(d.status)}] 固定算力节点（无需空间定位）`);
      } else if (d.kind === 'human_terminal') {
        lines.push(`📱 ${d.id} [${formatDeviceStatusZh(d.status)}] 手持协同终端（无需地图定位）`);
      } else {
        lines.push(`📍 ${d.id} [${formatDeviceStatusZh(d.status)}] 当前未上报空间定位坐标`);
      }
    }
  } else if (/任务|卡住|失败|原因|运行|进度|草案|mission|why|fail/.test(lower)) {
    title = isDemo
      ? `📋 [DEMO] 演示任务进度 (${swarmState.trackedMissions.length} 执行 / ${swarmState.missionRequests.length} 草案)`
      : `📋 集群任务与执行依据 (${swarmState.trackedMissions.length})`;

    if (swarmState.trackedMissions.length === 0 && swarmState.missionRequests.length === 0) {
      lines.push(isDemo ? '当前 DEMO 会话尚无任务记录，可点击地图区域或直接输入指令生成任务草案。' : '当前没有已知的活跃或历史 Mission 记录。');
    } else {
      for (const m of swarmState.trackedMissions.slice(0, 5)) {
        const statusStr = m.lifecycle || 'Unknown';
        const taskStr = m.tasks?.map(t => `${t.task_id}:${t.status}`).join(', ') || '无子任务详情';
        const queueNote = isMissionQueuedWithoutDispatch(m)
          ? '（控制器排队待调度，尚未派发给机器狗）'
          : '';
        lines.push(`• [${statusStr}] ${m.objective} (#${m.id.slice(0, 18)}) — 任务: ${taskStr}${queueNote}`);
        if (m.lastError) lines.push(`  ⚠ 异常/阻塞原因: ${m.lastError}`);
      }
      for (const req of swarmState.missionRequests.slice(0, 3)) {
        if (req.lifecycle !== 'Accepted') {
          lines.push(`• [草案:${req.lifecycle}] ${req.assessment?.objective || req.dialogue?.[0]?.content || req.request_id} (rev ${req.draft_revision})`);
        }
      }
    }
  } else {
    title = isDemo
      ? `🐕 [DEMO] 双狗实时状态 (${swarmState.devices.length} 台在线 · ${DEMO_MAP_ID})`
      : `🐕 集群节点实时状态 (${swarmState.devices.length} 台在线)`;

    if (swarmState.devices.length === 0) {
      lines.push('Controller 在线，但 /v1/inventory 当前无注册节点。');
    } else {
      for (const d of swarmState.devices) {
        const bat = d.batteryPercent !== undefined ? `⚡${d.batteryPercent}%` : '电量未上报';
        const post = d.posture ? `姿态:${d.posture}` : '姿态未上报';
        const mapInfo = d.mapId ? `地图:${d.mapId}(${d.mapMode || 'loc'})` : '无地图绑定';
        const age = d.observationAgeMs !== undefined ? `${(d.observationAgeMs / 1000).toFixed(1)}s前` : '实时';
        const near = d.pose ? nearestRegion(d.pose.x, d.pose.y, swarmState.sceneRegions) : null;
        const poseStr = d.pose
          ? `坐标(${d.pose.x.toFixed(2)}, ${d.pose.y.toFixed(2)}) 朝向${formatYawDeg(d.pose.theta)}${near ? ` 靠近「${near.region.name}」` : ''}`
          : '坐标未上报';
        const contracts = d.capabilities
          .filter(c => !c.contract.startsWith('category:'))
          .map(c => c.contract)
          .join(', ');
        lines.push(`• ${d.id} [${d.status}] — ${bat} · ${post} · ${mapInfo} (${age})`);
        lines.push(`  ${poseStr}`);
        if (contracts) lines.push(`  能力合同: ${contracts}`);
        if (d.latestCaptureDigest) lines.push(`  最新抓拍产物: ${d.latestCaptureDigest.slice(0, 24)}…`);
      }
    }
  }

  const card: ChatAnswerCard = {
    id: `ans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: q,
    answerTitle: title,
    answerLines: lines,
    evidenceMeta: isDemo
      ? `数据源: [DEMO] 本地离线共享地图 (${DEMO_MAP_ID}) · 采样时间 ${new Date().toLocaleTimeString()}`
      : swarmState.controllerOnline
        ? `数据源: /v1/inventory + /v1/state/records · 采样时间 ${new Date().toLocaleTimeString()}`
        : `数据源: 未接通 (${new Date().toLocaleTimeString()})`,
    createdAtMs: Date.now()
  };
  swarmState.chatAnswers.unshift(card);
  swarmState.chatAnswers.splice(10);
  return card;
}

export function setTargetGoal(x: number, y: number, label = '目标点', assignedDeviceId?: string) {
  if (x === undefined || y === undefined || isNaN(x) || isNaN(y)) return;
  swarmState.activeGoal = { x, y, label, assignedDeviceId };
  syncSharedMapState();
}

export function clearTargetGoal() {
  swarmState.activeGoal = null;
  syncSharedMapState();
}

export function openFpvStream(deviceId: string) {
  swarmState.showDeviceDrawer = false;
  swarmState.fpvDeviceId = deviceId;
  swarmState.showFpvModal = true;
}

export function closeFpvModal() {
  swarmState.showFpvModal = false;
  swarmState.fpvDeviceId = null;
}

export function answerClarification(questionId: string, answer: string) {
  if (swarmState.activeClarification && swarmState.activeClarification.id === questionId) {
    swarmState.activeClarification.selectedOption = answer;
    setTimeout(() => {
      swarmState.activeClarification = null;
    }, 1000);
  }
}

export function triggerEmergencyStop() {
  swarmState.eStopTriggered = true;
  // Safety rule: In real mode, local phone cannot unilaterally claim physical torque cutoff on real dogs!
  if (swarmState.modeType === 'DEMO') {
    for (const d of swarmState.devices) {
      if (d.kind === 'legged_dog') {
        d.status = 'ESTOP';
        d.posture = 'braked';
        d.linearVelocity = 0.0;
        d.angularVelocity = 0.0;
        d.currentMode = 'estop_brake';
      }
    }
  }
}

export function resetEmergencyStop() {
  swarmState.eStopTriggered = false;
  if (swarmState.modeType === 'DEMO') {
    for (const d of swarmState.devices) {
      if (d.status === 'ESTOP') {
        const hasTask = demoActiveNavs.has(d.id);
        d.status = hasTask ? 'BUSY' : 'ONLINE';
        d.posture = hasTask ? 'trotting' : 'standing';
        d.currentMode = hasTask ? 'navigating (DEMO)' : 'stand';
      }
    }
  }
}

// ---------------------------------------------------------------------------
// DEMO Corridor Patrol & Navigation Stepper
// ---------------------------------------------------------------------------

const DOG1_PATROL_LOOP: Array<{ x: number; y: number }> = [
  { x: 0.85, y: -0.55 },
  { x: 4.30, y: -0.45 },
  { x: 7.55, y: -0.45 },
  { x: 7.55, y: -2.65 },
  { x: 7.55, y: -0.45 },
  { x: 11.25, y: 0.42 },
  { x: 13.90, y: 0.28 },
  { x: 11.25, y: 0.42 },
  { x: 7.55, y: -0.45 },
  { x: 4.30, y: -0.45 }
];

const DOG2_PATROL_LOOP: Array<{ x: number; y: number }> = [
  { x: 11.12, y: 0.36 },
  { x: 10.65, y: 1.98 },
  { x: 11.12, y: 0.36 },
  { x: 7.65, y: -0.45 },
  { x: 7.65, y: -5.95 },
  { x: 12.25, y: -6.45 },
  { x: 7.65, y: -5.95 },
  { x: 7.65, y: -0.45 }
];

let dog1PatrolIdx = 1;
let dog2PatrolIdx = 1;

function stepDeviceToward(
  dev: DeviceTelemetry,
  target: { x: number; y: number },
  speedMetersPerSec: number,
  dtSec: number
): boolean {
  if (!dev.pose) return false;
  const dx = target.x - dev.pose.x;
  const dy = target.y - dev.pose.y;
  const dist = Math.hypot(dx, dy);
  const stepDist = speedMetersPerSec * dtSec;

  if (dist <= Math.max(0.14, stepDist)) {
    dev.pose.x = target.x;
    dev.pose.y = target.y;
    return true;
  }

  const yaw = Math.atan2(dy, dx);
  dev.pose.x += (dx / dist) * stepDist;
  dev.pose.y += (dy / dist) * stepDist;
  dev.pose.theta = yaw;
  dev.linearVelocity = speedMetersPerSec;

  if (!dev.trajectory) dev.trajectory = [];
  const last = dev.trajectory[dev.trajectory.length - 1];
  if (!last || distanceMeters(last, dev.pose) >= 0.35) {
    dev.trajectory.push({ x: Number(dev.pose.x.toFixed(2)), y: Number(dev.pose.y.toFixed(2)) });
    if (dev.trajectory.length > 24) {
      dev.trajectory.shift();
    }
  }
  return false;
}

function stepDemoSimulation(dtSec: number) {
  const now = Date.now();
  if (swarmState.eStopTriggered) {
    for (const d of swarmState.devices) {
      d.receivedAtMs = now;
      d.observationAgeMs = 180;
    }
    syncSharedMapState();
    return;
  }

  for (const dev of swarmState.devices) {
    dev.receivedAtMs = now;
    dev.observationAgeMs = dev.id === 'lite3-dog1' ? 190 : 280;

    const activeNav = demoActiveNavs.get(dev.id);
    if (activeNav) {
      const targetPt = activeNav.waypoints[activeNav.waypointIndex];
      const mission = swarmState.trackedMissions.find(m => m.id === activeNav.missionId);
      if (mission && mission.lifecycle === 'DISPATCHED') {
        mission.lifecycle = 'RUNNING';
        if (Array.isArray(mission.tasks)) {
          mission.tasks = mission.tasks.map(t =>
            t.task_id === activeNav.taskId ? { ...t, status: 'Running' } : t
          );
        }
        if (Array.isArray(mission.attempts)) {
          mission.attempts = mission.attempts.map(a =>
            a.task_id === activeNav.taskId ? { ...a, status: 'Running', phase: 'NAVIGATING_TO_TARGET' } : a
          );
        }
        mission.lastRefreshedMs = now;
      }

      if (targetPt) {
        const reached = stepDeviceToward(dev, targetPt, 0.65, dtSec);
        dev.status = 'BUSY';
        dev.posture = 'trotting';
        if (reached) {
          if (activeNav.waypointIndex < activeNav.waypoints.length - 1) {
            activeNav.waypointIndex += 1;
          } else {
            // Arrived at mission target region
            demoActiveNavs.delete(dev.id);
            dev.status = 'ONLINE';
            dev.posture = 'standing';
            dev.linearVelocity = 0;
            dev.currentMode = `arrived: ${activeNav.targetRegionName} (DEMO)`;
            if (mission) {
              if (Array.isArray(mission.tasks)) {
                mission.tasks = mission.tasks.map(t =>
                  t.task_id === activeNav.taskId ? { ...t, status: 'Succeeded' } : t
                );
              }
              if (Array.isArray(mission.attempts)) {
                mission.attempts = mission.attempts.map(a =>
                  a.task_id === activeNav.taskId
                    ? { ...a, status: 'Succeeded', phase: 'ARRIVED_AT_TARGET' }
                    : a
                );
              }
              const allDone = !Array.from(demoActiveNavs.values()).some(n => n.missionId === mission.id);
              if (allDone) {
                mission.lifecycle = 'COMPLETED';
                if (swarmState.activeGoal?.label === activeNav.targetRegionName) {
                  swarmState.activeGoal = null;
                }
              }
              mission.lastRefreshedMs = now;
            }
          }
        }
      }
      continue;
    }

    // Idle corridor patrol in DEMO mode
    if (dev.id === 'lite3-dog1') {
      const wp = DOG1_PATROL_LOOP[dog1PatrolIdx % DOG1_PATROL_LOOP.length];
      dev.posture = 'trotting';
      dev.currentMode = 'patrol (DEMO)';
      if (stepDeviceToward(dev, wp, 0.45, dtSec)) {
        dog1PatrolIdx = (dog1PatrolIdx + 1) % DOG1_PATROL_LOOP.length;
      }
    } else if (dev.id === 'lite3-dog2') {
      const wp = DOG2_PATROL_LOOP[dog2PatrolIdx % DOG2_PATROL_LOOP.length];
      dev.posture = 'walking';
      dev.currentMode = 'co-patrol (DEMO)';
      if (stepDeviceToward(dev, wp, 0.28, dtSec)) {
        dog2PatrolIdx = (dog2PatrolIdx + 1) % DOG2_PATROL_LOOP.length;
      }
    }
  }

  syncSharedMapState();
}

export function openHumanTaskModal(executionId?: string) {
  const target = executionId
    ? swarmState.pendingHumanTasks.find(t => t.executionId === executionId)
    : swarmState.pendingHumanTasks[0];
  swarmState.activeHumanTaskId = target ? target.executionId : null;
}

export function dismissHumanTaskModal() {
  swarmState.activeHumanTaskId = null;
}

function removePendingHumanTask(executionId: string) {
  swarmState.pendingHumanTasks = swarmState.pendingHumanTasks.filter(t => t.executionId !== executionId);
  if (swarmState.activeHumanTaskId === executionId) {
    swarmState.activeHumanTaskId = swarmState.pendingHumanTasks[0]?.executionId || null;
  }
}

export function upsertClusterHumanTask(payload: HumanTaskPayload) {
  if (!payload || !payload.executionId) return;
  const item: HumanTaskItem = {
    executionId: payload.executionId,
    operation: payload.operation || 'human.assist@v1',
    kind: payload.kind || 'assist',
    title: payload.title || '人机协同现场任务',
    prompt: payload.prompt || '请现场协同处理后确认回传',
    predicate: payload.predicate,
    relatedNodeId: payload.relatedNodeId,
    relatedRegion: payload.relatedRegion,
    paramsJson: payload.paramsJson,
    createdAtMs: payload.createdAtMs || Date.now(),
    source: 'cluster'
  };
  const idx = swarmState.pendingHumanTasks.findIndex(t => t.executionId === item.executionId);
  if (idx >= 0) {
    swarmState.pendingHumanTasks.splice(idx, 1, item);
  } else {
    swarmState.pendingHumanTasks.unshift(item);
  }
  swarmState.activeHumanTaskId = item.executionId;
}

export function triggerDemoHumanTask(kind: HumanTaskKind = 'assist'): HumanTaskItem {
  const now = Date.now();
  const executionId = `demo-human-${kind}-${now}`;
  let item: HumanTaskItem;
  if (kind === 'capture') {
    item = {
      executionId,
      operation: 'observation.acquire@v1',
      kind: 'capture',
      title: '协同现场高精采图请求',
      prompt: '狗1在「茶水间门口」低视角未看清门牌文字，请用手机拍摄现场高清细节图并回传',
      relatedNodeId: 'lite3-dog1',
      relatedRegion: '茶水间门口',
      createdAtMs: now,
      source: 'demo'
    };
  } else if (kind === 'verify_arrival') {
    item = {
      executionId,
      operation: 'observation.patrol.verify-arrival@v1',
      kind: 'verify_arrival',
      title: '现场到场停稳人工核验',
      prompt: '请现场确认 lite3-dog1 已到达「茶水间门口」并停稳',
      predicate: 'onsite-arrival/v0.1 entity-lite3-dog1 arrived-and-stopped at 茶水间门口',
      relatedNodeId: 'lite3-dog1',
      relatedRegion: '茶水间门口',
      createdAtMs: now,
      source: 'demo'
    };
  } else {
    item = {
      executionId,
      operation: 'human.assist@v1',
      kind: 'assist',
      title: '人机协同现场协助',
      prompt: 'lite3-dog1 巡检至「茶水间门口」遇到门未开，请现场帮忙开门并确认放行',
      relatedNodeId: 'lite3-dog1',
      relatedRegion: '茶水间门口',
      createdAtMs: now,
      source: 'demo'
    };
  }
  swarmState.pendingHumanTasks.unshift(item);
  swarmState.activeHumanTaskId = item.executionId;
  return item;
}

export async function respondToHumanTask(
  executionId: string,
  decision: 'confirm' | 'reject',
  note = '',
  attachCapture = false
): Promise<{ ok: boolean; phase?: string; error?: string; digest?: string }> {
  const task = swarmState.pendingHumanTasks.find(t => t.executionId === executionId);
  if (!task) {
    return { ok: false, error: '未找到对应的协同任务' };
  }

  if (task.source === 'demo') {
    const cleanNote = note.trim();
    const isRejected = decision === 'reject';
    const syntheticDigest = attachCapture || task.kind === 'capture'
      ? `sha256:demo-human-${Date.now().toString(16)}`
      : undefined;
    removePendingHumanTask(executionId);

    const lines = [
      `任务类型：${task.title}（${task.operation}）`,
      `人工反馈：${isRejected ? '✖ 无法处理 / 未通过' : '✅ 已确认完成'}${cleanNote ? `（${cleanNote}）` : ''}`,
      ...(syntheticDigest ? [`现场附图存证：${syntheticDigest}（[DEMO] 已模拟上传至 :8090）`] : []),
      ...(task.predicate ? [`核验谓词：${task.predicate}`] : [])
    ];
    swarmState.chatAnswers.unshift({
      id: `human-rep-${Date.now()}`,
      question: `[手机协同回传] ${task.title}`,
      answerTitle: isRejected ? '⚠️ [DEMO] 手机节点已退回协同任务' : '🤝 [DEMO] 手机节点已提交人工协同回执',
      answerLines: lines,
      evidenceMeta: `execution-report · ${executionId} · ${new Date().toLocaleTimeString()}`,
      createdAtMs: Date.now()
    });
    return {
      ok: true,
      phase: isRejected ? 'FAILED' : 'COMPLETED',
      digest: syntheticDigest
    };
  }

  const res = await PhoneNode.respondHumanTask({
    executionId,
    decision,
    note: note.trim(),
    attachCapture
  });
  if (res.ok || res.phase === 'FAILED' || res.phase === 'COMPLETED') {
    removePendingHumanTask(executionId);
  }
  await refreshJournalRecords();
  return res;
}

function buildDemoReferenceSvgUri(label: string, digest: string): string {
  const safeLabel = label.replace(/[<>&"']/g, '').slice(0, 20) || '目标参考图';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="320" height="200" rx="14" fill="url(#g)"/><rect x="18" y="18" width="284" height="164" rx="10" fill="none" stroke="#38bdf8" stroke-dasharray="6 4" stroke-opacity="0.55"/><circle cx="160" cy="88" r="28" fill="#0ea5e9" fill-opacity="0.2" stroke="#38bdf8" stroke-width="2"/><text x="160" y="95" text-anchor="middle" fill="#e0f2fe" font-size="22">📷</text><text x="160" y="142" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="14" font-weight="bold">${safeLabel}</text><text x="160" y="164" text-anchor="middle" fill="#7dd3fc" font-family="monospace" font-size="11">${digest.slice(0, 26)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function setPendingReferencePhoto(attachment: ReferencePhotoAttachment | null) {
  swarmState.pendingReferencePhoto = attachment;
}

export async function captureAndAttachReferencePhoto(
  label = '目标参考图',
  options?: { attachImmediately?: boolean }
): Promise<{ ok: boolean; attachment?: ReferencePhotoAttachment; error?: string }> {
  const attachImmediately = options?.attachImmediately !== false;
  if (swarmState.modeType === 'DEMO') {
    const now = Date.now();
    const digest = `sha256:demo-ref-${now.toString(16)}`;
    const attachment: ReferencePhotoAttachment = {
      filePath: `demo://reference/${now}.svg`,
      dataUri: buildDemoReferenceSvgUri(label, digest),
      digest,
      sizeBytes: 24576,
      uploadedToCluster: true,
      label,
      capturedAtMs: now
    };
    if (attachImmediately) {
      swarmState.pendingReferencePhoto = attachment;
    }
    return { ok: true, attachment };
  }

  try {
    const perm = await PhoneNode.requestCameraPermission();
    if (!perm.granted) {
      return { ok: false, error: '未授予手机相机权限，无法拍摄参考图' };
    }
    const res = await PhoneNode.captureReferencePhoto({ label });
    if (!res.success || !res.filePath || !res.digest) {
      return { ok: false, error: res.error || '拍摄参考图失败' };
    }
    let dataUri = '';
    try {
      const preview = await PhoneNode.readArtifactPreview({ path: res.filePath });
      if (preview?.dataBase64) {
        dataUri = `data:${preview.mimeType || 'image/jpeg'};base64,${preview.dataBase64}`;
      }
    } catch {
      dataUri = '';
    }
    const attachment: ReferencePhotoAttachment = {
      filePath: res.filePath,
      dataUri,
      digest: res.digest,
      sizeBytes: res.sizeBytes || 0,
      uploadedToCluster: Boolean(res.uploadedToCluster),
      label,
      capturedAtMs: res.timestampMs || Date.now()
    };
    if (attachImmediately) {
      swarmState.pendingReferencePhoto = attachment;
    }
    return { ok: true, attachment };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

export async function pickReferencePhotoFromGallery(
  label = '相册参考图',
  options?: { attachImmediately?: boolean }
): Promise<{ ok: boolean; cancelled?: boolean; attachment?: ReferencePhotoAttachment; error?: string }> {
  const attachImmediately = options?.attachImmediately !== false;
  try {
    const res = await PhoneNode.pickReferencePhoto({ label });
    if (res.cancelled) {
      return { ok: false, cancelled: true };
    }
    if (!res.success || !res.filePath || !res.digest) {
      return { ok: false, error: res.error || '从相册导入图片失败' };
    }
    let dataUri = '';
    try {
      const preview = await PhoneNode.readArtifactPreview({ path: res.filePath });
      if (preview?.dataBase64) {
        dataUri = `data:${preview.mimeType || 'image/jpeg'};base64,${preview.dataBase64}`;
      }
    } catch {
      dataUri = '';
    }
    const attachment: ReferencePhotoAttachment = {
      filePath: res.filePath,
      dataUri,
      digest: res.digest,
      sizeBytes: res.sizeBytes || 0,
      uploadedToCluster: Boolean(res.uploadedToCluster),
      label,
      capturedAtMs: res.timestampMs || Date.now()
    };
    if (attachImmediately) {
      swarmState.pendingReferencePhoto = attachment;
    }
    return { ok: true, attachment };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

export async function buildReferencePhotoFromLocalFile(
  file: File,
  label = '相册参考图'
): Promise<{ ok: boolean; attachment?: ReferencePhotoAttachment; error?: string }> {
  if (!file) {
    return { ok: false, error: '未选择图片文件' };
  }
  try {
    const dataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('读取本地图片失败'));
      reader.readAsDataURL(file);
    });
    const now = Date.now();
    let digestHex = '';
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof file.arrayBuffer === 'function') {
        const buf = await file.arrayBuffer();
        const hashBuf = await crypto.subtle.digest('SHA-256', buf);
        digestHex = Array.from(new Uint8Array(hashBuf))
          .map(b => b.toString(16).padStart(2, '0'))
          .join('');
      }
    } catch {
      digestHex = '';
    }
    const digest = digestHex
      ? `sha256:${digestHex}`
      : `sha256:local-${now.toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
    const attachment: ReferencePhotoAttachment = {
      filePath: `local-file://${file.name || `${now}.jpg`}`,
      dataUri,
      digest,
      sizeBytes: file.size || 0,
      uploadedToCluster: swarmState.modeType === 'DEMO',
      label: file.name ? `${label}: ${file.name}` : label,
      capturedAtMs: now
    };
    return { ok: true, attachment };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

export function clearPendingReferencePhoto() {
  swarmState.pendingReferencePhoto = null;
}

let loopTimer: number | null = null;
let tickCounter = 0;

export function startTelemetryPolling() {
  if (loopTimer) return;

  // Initialize native node listeners
  PhoneNode.addListener('nodeStatusChanged', status => {
    Object.assign(swarmState.nodeStatus, status);
    if (status.nodeId) swarmState.phoneNodeId = status.nodeId;
  });

  PhoneNode.addListener('executionEvent', () => {
    refreshJournalRecords();
  });

  PhoneNode.addListener('humanTaskReceived', task => {
    upsertClusterHumanTask(task);
  });

  PhoneNode.addListener('humanTaskResolved', ev => {
    if (ev?.executionId) {
      removePendingHumanTask(ev.executionId);
    }
  });

  PhoneNode.getPendingHumanTasks()
    .then(res => {
      if (Array.isArray(res?.tasks)) {
        for (const t of res.tasks) {
          upsertClusterHumanTask(t);
        }
      }
    })
    .catch(() => {});

  refreshNodeStatus();
  refreshJournalRecords();

  PhoneNode.getConfig()
    .then(cfg => {
      if (!cfg) return;
      if (
        cfg.nodeId &&
        (!swarmState.phoneNodeId || swarmState.phoneNodeId === 'node-phone-initializing')
      ) {
        swarmState.phoneNodeId = cfg.nodeId;
      }
      if (typeof cfg.enableEdgeNode === 'boolean') {
        swarmState.enableEdgeNode = cfg.enableEdgeNode;
        localStorage.setItem('deaios_enable_edge_node', String(cfg.enableEdgeNode));
        if (swarmState.modeType === 'REAL' && cfg.enableEdgeNode) {
          connectNativeNode(cfg);
        }
      }
    })
    .catch(() => {});

  if (swarmState.modeType === 'REAL' && swarmState.enableEdgeNode) {
    connectNativeNode();
  }

  if (swarmState.modeType === 'REAL') {
    fetchControllerInventory();
  }

  let isRealPollCycleRunning = false;

  const loop = async () => {
    tickCounter += 1;
    if (swarmState.modeType === 'REAL') {
      // High-frequency lightweight pose refresh every 250ms (4 Hz)
      void pollFastRobotPoses();
      // Full inventory, mission requests & tracked missions every 2.5s (10 * 250ms)
      if (tickCounter % 10 === 1) {
        if (isRealPollCycleRunning) return;
        isRealPollCycleRunning = true;
        try {
          await fetchControllerInventory();
          await Promise.allSettled([
            refreshNodeStatus(),
            refreshTrackedMissions(),
            refreshMissionRequests()
          ]);
        } finally {
          isRealPollCycleRunning = false;
        }
      }
    } else {
      stepDemoSimulation(0.25);
    }
  };

  loopTimer = window.setInterval(loop, 250);
}
