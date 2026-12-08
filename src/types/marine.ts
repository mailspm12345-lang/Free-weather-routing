export type ModuleId =
  | 'dashboard'
  | 'chartplotter'
  | 'weather'
  | 'routing'
  | 'tactics'
  | 'startline'
  | 'polars'
  | 'instruments'
  | 'ais'
  | 'performance'
  | 'replay'
  | 'ai'
  | 'workspace'
  | 'settings';

export type WorkspacePresetId =
  | 'tactical_racing'
  | 'weather_routing'
  | 'offshore_navigation'
  | 'performance_analysis'
  | 'start_line'
  | 'coach_fleet';

export type WeatherModelId = 'ECMWF' | 'GFS' | 'ICON' | 'AIFS';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Waypoint extends LatLon {
  id: string;
  name: string;
  type: 'waypoint' | 'mark' | 'gate_left' | 'gate_right' | 'pin' | 'committee';
  rounding?: 'port' | 'starboard';
  notes?: string;
}

export interface ChartPolygon {
  id: string;
  name: string;
  kind: 'land' | 'restricted' | 'tss';
  vertices: LatLon[];
}

export interface DepthContour {
  id: string;
  depthMeters: number;
  points: LatLon[];
}

export interface RasterChartLayer {
  id: string;
  name: string;
  format: 'KAP' | 'PNG+CAL' | 'PNG+JPR' | 'KMZ' | 'IMAGE+MAP';
  width: number;
  height: number;
  imageUrl: string;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  rotationDeg?: number;
  visible: boolean;
  opacity: number;
}

export interface BoatTelemetry {
  timestamp: string | null;
  dataAgeSeconds: number | null;
  source: 'none' | 'nmea' | 'manual';
  gpsQuality: '3D_DGPS' | '3D_FIX' | 'DEGRADED' | 'NO_FIX';
  hdop: number | null;
  position: LatLon | null;
  headingTrue: number | null;
  cog: number | null;
  sog: number | null;
  bsp: number | null;
  awa: number | null;
  aws: number | null;
  twa: number | null;
  tws: number | null;
  twd: number | null;
  depthMeters: number | null;
  waterTempC: number | null;
  rudderAngleDeg: number | null;
  heelDeg: number | null;
  pitchDeg: number | null;
  leewayDeg: number | null;
  currentSetDeg: number | null;
  currentDriftKts: number | null;
}

export interface PolarTable {
  id: string;
  boatName: string;
  boatClass: string;
  sailConfig: string;
  twsColumns: number[];
  twaRows: number[];
  speeds: number[][];
  portAsymmetryPct: number;
  seaStateFactor: number;
  crewWeightFactor: number;
}

export interface WeatherSample {
  twd: number;
  tws: number;
  gusts: number;
  pressureHpa: number;
  tempC: number;
  precipitationMmHr: number;
  cloudCoverPct: number;
  waveHeightM: number;
  waveDirDeg: number;
  wavePeriodS: number;
  currentSetDeg: number;
  currentDriftKts: number;
  sstC: number;
}

export interface WeatherRecord extends WeatherSample {
  modelId: WeatherModelId;
  hourOffset: number;
  lat?: number;
  lon?: number;
}

export interface ModelForecastPoint {
  hourOffset: number;
  validTimeIso: string;
  models: Partial<Record<WeatherModelId, WeatherSample>>;
  spreadTwsKts: number;
  spreadTwdDeg: number;
  uncertaintyLabel: 'Low' | 'Moderate' | 'High' | 'Single Model';
}

export interface IsochroneWave {
  hourOffset: number;
  points: LatLon[];
}

export interface RouteWaypointNode extends LatLon {
  hourOffset: number;
  twd: number;
  tws: number;
  twa: number;
  bsp: number;
  sog: number;
  heading: number;
  tack: 'port' | 'starboard';
  isManeuver?: boolean;
}

export interface RouteCandidate {
  id: string;
  name: string;
  modelId: WeatherModelId | 'ENSEMBLE';
  strategy: string;
  totalDistanceNm: number;
  durationHours: number;
  etaIso: string;
  avgBoatSpeedKts: number;
  avgVmgKts: number;
  expectedWindRangeKts: [number, number];
  maxWaveHeightM: number;
  tackCount: number;
  gybeCount: number;
  uncertaintyLevel: 'Low' | 'Moderate' | 'High';
  uncertaintyScorePct: number;
  rationale: string;
  nodes: RouteWaypointNode[];
  isochrones: IsochroneWave[];
}

export interface StartLineState {
  committeeBoat: LatLon | null;
  committeePingTime: string | null;
  committeeAccuracyM: number | null;
  pinEnd: LatLon | null;
  pinPingTime: string | null;
  pinAccuracyM: number | null;
  countdownSeconds: number;
  timerRunning: boolean;
  sequencePreset: '5-4-1-0' | '3-min-dinghy' | '10-min-offshore';
  boatLengthM: number;
}

export interface StartLineAnalysis {
  lineLengthM: number;
  lineLengthNm: number;
  lineBearingDeg: number;
  favoredEnd: 'Pin (Port)' | 'Committee (Starboard)' | 'Square';
  biasDeg: number;
  biasMeters: number;
  biasBoatLengths: number;
  distanceToLineM: number;
  timeToLineSec: number;
  timeToBurnSec: number;
  approachSpeedKts: number;
}

export interface AISTarget {
  mmsi: string;
  name: string;
  vesselType: 'Racing Yacht' | 'Cargo' | 'Ferry' | 'Coast Guard' | 'Support RIB';
  position: LatLon;
  sog: number;
  cog: number;
  heading: number;
  lengthM: number;
  isCompetitor: boolean;
  teamColor?: string;
  trackHistory: LatLon[];
  cpaNm?: number;
  tcpaMin?: number;
  riskLevel?: 'Safe' | 'Monitor' | 'Collision Risk';
}

export interface InstrumentConnection {
  id: string;
  label: string;
  protocol:
    | 'NMEA 0183'
    | 'NMEA 2000'
    | 'TCP'
    | 'UDP'
    | 'Serial'
    | 'B&G H5000'
    | 'Garmin GNX'
    | 'Raymarine SeaTalkNG'
    | 'NKE'
    | 'Sailmon'
    | 'Actisense NGT-1';
  endpoint: string;
  status: 'Connected' | 'Disconnected' | 'Stale';
  hz: number;
  lastPacketAgeSec: number | null;
  qualityPct: number;
}

export interface AlarmRule {
  id: string;
  metric: 'depthMeters' | 'tws' | 'cpaNm' | 'dataAgeSeconds';
  label: string;
  operator: '<' | '>';
  threshold: number;
  unit: string;
  enabled: boolean;
}

export interface RaceRecordingFrame {
  index: number;
  timestampIso: string;
  elapsedSec: number;
  position: LatLon;
  headingTrue: number;
  cog: number;
  sog: number;
  bsp: number;
  targetBsp: number;
  twd: number;
  tws: number;
  twa: number;
  vmg: number;
  targetVmg: number;
  maneuverEvent?: 'Tack' | 'Gybe' | 'Mark Rounding';
  competitors: Array<{
    name: string;
    position: LatLon;
    sog: number;
    vmg: number;
  }>;
}

export interface ChartLayersState {
  rasterCharts: boolean;
  windParticles: boolean;
  windVectors: boolean;
  currentVectors: boolean;
  waveHeatmap: boolean;
  depthContours: boolean;
  restrictedAreas: boolean;
  aisTargets: boolean;
  laylines: boolean;
  routeOverlay: boolean;
  satelliteTint: boolean;
  weatherFronts: boolean;
  opacity: number;
}

export interface TeamNote {
  id: string;
  author: string;
  role: string;
  createdAt: string;
  category: 'Weather' | 'Tactics' | 'Polars' | 'Debrief';
  title: string;
  body: string;
}

export interface AIAnalysisResult {
  summary: string;
  recommendation: string;
  confidence: 'High' | 'Medium' | 'Low' | string;
  confidenceReason: string;
  measuredVsForecast: string;
  missingData: string[];
  keyMetrics: Array<{ label: string; value: string; source: string }>;
}
