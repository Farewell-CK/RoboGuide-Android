export type DeviceKind = 'legged_dog' | 'wheeled_agv' | 'manipulator' | 'fixed_camera' | 'human_terminal';

export type DeviceStatus = 'ONLINE' | 'BUSY' | 'IDLE' | 'OFFLINE' | 'ESTOP';

export type EnvProfileType = 'real_swarm' | 'isaac_sim' | 'standalone_thor2' | 'custom';

export interface EnvProfileConfig {
  id: EnvProfileType;
  name: string;
  badge: string;
  description: string;
  controllerEndpoint: string;
  videoStreamBaseUrl: string;
  artifactPort?: number;
  isSimulated: boolean;
}

export interface CapabilitySummary {
  kind: 'Mobility' | 'Transport' | 'Compute' | 'Observation' | 'HumanInteraction' | 'Manipulation';
  contract: string;
  detail: string;
  available: boolean;
}

export interface SceneTargetRegion {
  annotationId: string;
  name: string;
  mapId: string;
  sourceNodeId: string;
  /** Polygon vertices in world meters ([x, y][]). */
  points: Array<[number, number]>;
  /** Geometric centroid in world meters. */
  center: { x: number; y: number };
  kind?: string;
  stale?: boolean;
  staleReason?: string;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface MapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface MapSegment {
  id?: string;
  label?: string;
  points: Array<[number, number]>;
  closed?: boolean;
  kind?: 'corridor' | 'wall' | 'waypoint' | 'obstacle';
}

export interface SharedMapInfo {
  mapId: string;
  frame: string;
  regions: SceneTargetRegion[];
  originPose: { x: number; y: number; theta: number };
  bounds: MapBounds;
  lastUpdatedMs: number;
  localizationVerified: boolean;
  corridors?: MapSegment[];
  waypoints?: Array<{ name: string; x: number; y: number }>;
}

export interface MapViewState {
  mapId: string;
  frame: string;
  regions: SceneTargetRegion[];
  originPose: { x: number; y: number; theta: number };
  bounds: MapBounds;
  lastUpdatedMs: number;
  localizationVerified: boolean;
  selectedRegionId?: string | null;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
}

export type AppTab = 'map' | 'chat';

export interface DeviceSlotLock {
  missionId: string;
  groupId: string;
  lifecycle: string;
  resourceIds: string[];
  taskId?: string;
  roleId?: string;
}

export interface DeviceTelemetry {
  id: string;
  name: string;
  physicalEntityId?: string;
  roleTag?: string;
  kind: DeviceKind;
  status: DeviceStatus;
  ip: string;
  tailscaleIp?: string;
  batteryPercent?: number;
  batteryVoltage?: number;
  batteryCharging?: boolean;
  temperatureC?: number;
  posture?: string;
  mapId?: string;
  mapMode?: string;
  receivedAtMs?: number;
  observationAgeMs?: number;
  /** Local client timestamp (Date.now()) when observationAgeMs was computed from server clock. */
  observationSyncedAtMs?: number;
  latestCaptureDigest?: string;
  latestCaptureBytes?: number;
  slotLock?: DeviceSlotLock;
  connectivity?: { transport: string; rssiDbm?: number; linkSpeedMbps?: number };
  pose?: {
    x: number;
    y: number;
    theta: number;
  };
  trajectory?: Array<{ x: number; y: number }>;
  linearVelocity?: number;
  angularVelocity?: number;
  currentMode: string;
  hasActiveMap: boolean;
  cameraStreamUrl?: string;
  capabilities: CapabilitySummary[];
  hardwareDetails?: {
    platform: string;
    temperature?: number;
    cpuLoad?: number;
  };
}

export interface MapData {
  has_map: boolean;
  mode: string;
  width: number;
  height: number;
  resolution: number;
  origin_x: number;
  origin_y: number;
  pose?: { x: number; y: number; theta: number };
  grid_base64?: string;
}

export interface TargetGoal {
  x: number;
  y: number;
  label?: string;
  assignedDeviceId?: string;
}

export interface ClusterSecurityConfig {
  clusterId: string;
  nodeId: string;
  nodeGrpcHost: string;
  nodeGrpcPort: number;
  operatorHttpsUrl: string;
  missionServiceUrl?: string;
  artifactHttpsUrl: string;
  tlsServerName?: string;
  operatorTlsServerName?: string;
  useMtls: boolean;
  enableEdgeNode?: boolean;

  serverCaCertPem?: string;
  operatorCaCertPem?: string;
  nodeCertPem?: string;
  nodeKeyPem?: string;
  operatorCertPem?: string;
  operatorKeyPem?: string;
  artifactCertPem?: string;
  artifactKeyPem?: string;
  operatorRole?: string;
  tenantId?: string;

  nodeCertFingerprint?: string;
  operatorCertFingerprint?: string;
  hasNodeKey?: boolean;
  hasOperatorKey?: boolean;
  hasArtifactKey?: boolean;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  options: string[];
  selectedOption?: string;
}

export interface MissionTaskDAGItem {
  id: string;
  title: string;
  assignedDeviceId: string;
  assignedDeviceName: string;
  requiredCapability: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progressPercent: number;
}

export interface PreflightCheckResult {
  checkedAtMs: number;
  draftRevision: number;
  draftDigest: string;
  planValid: boolean;
  supportOk: boolean;
  summary: string;
  rawValidate?: any;
  rawSupport?: any;
}

export interface PendingCommandFence {
  method: 'POST';
  path: string;
  idempotencyKey: string;
  createdAtMs: number;
  description: string;
  status: 'in_flight' | 'pending' | 'complete' | 'failed';
  errorDetail?: string;
  lastObservation?: any;
}

export interface ChatAnswerCard {
  id: string;
  question: string;
  answerTitle: string;
  answerLines: string[];
  evidenceMeta: string;
  createdAtMs: number;
}

export interface MissionRequestDialogueTurn {
  turn_id: string;
  speaker: 'User' | 'MissionIntelligence' | string;
  kind: 'Instruction' | 'ClarificationQuestion' | 'ClarificationAnswer' | string;
  content: string;
  created_at_ms: number;
  in_reply_to?: string | null;
}

export interface MissionRequestItem {
  request_id: string;
  mission_id: string;
  lifecycle: 'Received' | 'Interpreting' | 'NeedsClarification' | 'Drafted' | 'Reviewing' | 'Repairing' | 'AwaitingExecution' | 'AwaitingApproval' | 'Submitting' | 'Accepted' | 'Blocked' | 'Failed' | 'Cancelled' | string;
  dialogue: MissionRequestDialogueTurn[];
  assessment?: {
    objective: string;
    constraints: string[];
    assumptions: string[];
    open_questions: string[];
  } | null;
  plan?: any;
  draft_revision: number;
  draft_digest?: string | null;
  submission_intent?: { mode: 'draft_only' | 'submit_when_ready' | string; draft_revision: number | null; draft_digest: string | null } | null;
  approval_required: boolean;
  approval_reasons: string[];
  issues: string[];
  created_at_ms: number;
  updated_at_ms: number;
  preflightCheck?: PreflightCheckResult;
}

export interface TrackedMission {
  id: string;
  objective: string;
  contract: string;
  submittedAtMs: number;
  lifecycle?: string;
  tasks?: Array<{ task_id: string; status: string }>;
  attempts?: Array<{ attempt_id?: string; execution_id: string; node_id: string; status: string; phase?: string; task_id: string }>;
  waitingTasks?: Record<string, number>;
  isolationSource?: string;
  lastError?: string;
  lastRefreshedMs?: number;
}

export type ClusterMapSyncStatus =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'empty'
  | 'mismatch'
  | 'error';

export interface ActiveMission {
  id: string;
  title: string;
  rawPrompt: string;
  createdAt: string;
  status: 'SUBMITTING' | 'MATCHING' | 'EXECUTING' | 'COMPLETED' | 'CANCELLED';
  clarifications?: ClarificationQuestion[];
  tasks: MissionTaskDAGItem[];
}

export type HumanTaskKind = 'capture' | 'verify_arrival' | 'assist';

export interface HumanTaskItem {
  executionId: string;
  operation: string;
  kind: HumanTaskKind;
  title: string;
  prompt: string;
  predicate?: string;
  relatedNodeId?: string;
  relatedRegion?: string;
  paramsJson?: string;
  createdAtMs: number;
  source: 'cluster' | 'demo';
}

export interface ReferencePhotoAttachment {
  filePath: string;
  dataUri: string;
  digest: string;
  sizeBytes: number;
  uploadedToCluster: boolean;
  label: string;
  capturedAtMs: number;
}
