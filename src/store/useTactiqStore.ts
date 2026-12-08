import { create } from 'zustand';
import type { ParsedCalibration } from '../engine/calibration';
import {
  processSpatialImportBatch,
  type PendingRasterImage,
  type SpatialFileInput,
  type SpatialImportOutcome,
} from '../engine/chartImporter';
import { parseGeoJson, parseKml } from '../engine/geojson';
import { parseGpxToReplayFrames } from '../engine/gpx';
import {
  apparentToTrueWind,
  calculateCpaTcpa,
} from '../engine/navigation';
import { parseNmeaSentence } from '../engine/nmea';
import { createEmptyPolar, interpolatePolarSpeed, parsePolarText } from '../engine/polar';
import type { GribDecodeSummary } from '../engine/grib';
import { calculateCandidateRoutesFromRecords } from '../engine/routing';
import { parseWeatherCsvOrJson } from '../engine/weather';
import type {
  AISTarget,
  AlarmRule,
  BoatTelemetry,
  ChartLayersState,
  ChartPolygon,
  DepthContour,
  InstrumentConnection,
  LatLon,
  ModuleId,
  PolarTable,
  RaceRecordingFrame,
  RasterChartLayer,
  RouteCandidate,
  StartLineState,
  TeamNote,
  Waypoint,
  WeatherModelId,
  WeatherRecord,
  WorkspacePresetId,
} from '../types/marine';

const EMPTY_BOAT: BoatTelemetry = {
  timestamp: null,
  dataAgeSeconds: null,
  source: 'none',
  gpsQuality: 'NO_FIX',
  hdop: null,
  position: null,
  headingTrue: null,
  cog: null,
  sog: null,
  bsp: null,
  awa: null,
  aws: null,
  twa: null,
  tws: null,
  twd: null,
  depthMeters: null,
  waterTempC: null,
  rudderAngleDeg: null,
  heelDeg: null,
  pitchDeg: null,
  leewayDeg: null,
  currentSetDeg: null,
  currentDriftKts: null,
};

const EMPTY_START_LINE: StartLineState = {
  committeeBoat: null,
  committeePingTime: null,
  committeeAccuracyM: null,
  pinEnd: null,
  pinPingTime: null,
  pinAccuracyM: null,
  countdownSeconds: 300,
  timerRunning: false,
  sequencePreset: '5-4-1-0',
  boatLengthM: 12.0,
};

const DEFAULT_ALARMS: AlarmRule[] = [
  {
    id: 'alm-depth',
    metric: 'depthMeters',
    label: 'Shallow Water Depth',
    operator: '<',
    threshold: 5.0,
    unit: 'm',
    enabled: true,
  },
  {
    id: 'alm-wind',
    metric: 'tws',
    label: 'High True Wind Speed',
    operator: '>',
    threshold: 25.0,
    unit: 'kts',
    enabled: true,
  },
  {
    id: 'alm-stale',
    metric: 'dataAgeSeconds',
    label: 'Stale Instrument Telemetry',
    operator: '>',
    threshold: 5.0,
    unit: 's',
    enabled: true,
  },
];

interface TactiqState {
  projectTitle: string;
  activeModule: ModuleId;
  workspacePreset: WorkspacePresetId;
  rightPanelOpen: boolean;
  bottomBarOpen: boolean;
  rightPanelWidth: number;
  bottomBarHeight: number;
  compactMode: boolean;
  fullscreenChart: boolean;
  plotMode: boolean;

  boat: BoatTelemetry;
  awaOffsetDeg: number;
  bspScaleFactor: number;

  chartCenter: LatLon;
  chartZoom: number;
  cursorPos: LatLon | null;
  chartLayers: ChartLayersState;

  polygons: ChartPolygon[];
  depthContours: DepthContour[];
  rasterCharts: RasterChartLayer[];
  pendingCalibrations: Array<{ filename: string; calibration: ParsedCalibration }>;
  pendingRasterImages: PendingRasterImage[];
  lastChartImportMessage: string | null;

  activeWeatherModel: WeatherModelId;
  weatherRecords: WeatherRecord[];
  lastGribSummary: GribDecodeSummary | null;
  forecastHourOffset: number;
  weatherPlayback: boolean;

  waypoints: Waypoint[];
  activeMarkId: string;

  polar: PolarTable | null;

  routes: RouteCandidate[];
  selectedRouteId: string;
  showIsochrones: boolean;
  tackPenaltyMin: number;
  windShiftOffsetDeg: number;
  polarScalePct: number;

  startLine: StartLineState;
  aisTargets: AISTarget[];
  selectedTargetMmsi: string | null;

  connections: InstrumentConnection[];
  alarms: AlarmRule[];
  nmeaLog: string[];

  isRecording: boolean;
  replayFrames: RaceRecordingFrame[];
  replayIndex: number;
  replayPlaying: boolean;
  replaySpeed: number;

  teamNotes: TeamNote[];
  lastCloudSyncIso: string | null;

  speedUnit: 'kts' | 'm/s';
  distUnit: 'nm' | 'km';
  tempUnit: 'C' | 'F';
  chartAdapter: 'Vector Overlay' | 'S-57 ENC' | 'S-63 Licensed' | 'S-101';

  // Actions
  setProjectTitle: (title: string) => void;
  setActiveModule: (m: ModuleId) => void;
  applyWorkspacePreset: (preset: WorkspacePresetId) => void;
  toggleRightPanel: () => void;
  toggleBottomBar: () => void;
  setRightPanelWidth: (w: number) => void;
  setBottomBarHeight: (h: number) => void;
  setCompactMode: (v: boolean) => void;
  setFullscreenChart: (v: boolean) => void;
  setPlotMode: (v: boolean) => void;
  setChartCenter: (pos: LatLon) => void;
  setChartZoom: (z: number) => void;
  setCursorPos: (pos: LatLon | null) => void;
  toggleChartLayer: (key: keyof Omit<ChartLayersState, 'opacity'>) => void;
  setChartLayerOpacity: (opacity: number) => void;

  setActiveWeatherModel: (m: WeatherModelId) => void;
  setForecastHourOffset: (h: number) => void;
  setWeatherPlayback: (v: boolean) => void;
  importWeatherText: (text: string, defaultModel?: WeatherModelId) => number;
  importWeatherGrib: (
    bytes: Uint8Array,
    filename: string,
    defaultModel?: WeatherModelId
  ) => Promise<GribDecodeSummary>;
  clearWeatherRecords: () => void;

  tickTimerAndAge: () => void;
  setManualTelemetry: (patch: {
    lat?: number;
    lon?: number;
    headingTrue?: number;
    cog?: number;
    sog?: number;
    bsp?: number;
    twd?: number;
    tws?: number;
    depthMeters?: number;
    currentSetDeg?: number;
    currentDriftKts?: number;
  }) => void;
  ingestNmeaLine: (line: string) => { ok: boolean; summary: string };
  ingestNmeaBatch: (text: string) => { count: number; errors: number };
  setCalibration: (awaOffsetDeg: number, bspScaleFactor: number) => void;

  addConnection: (conn: Omit<InstrumentConnection, 'id' | 'status' | 'hz' | 'lastPacketAgeSec' | 'qualityPct'>) => void;
  removeConnection: (id: string) => void;
  toggleConnectionStatus: (id: string) => void;
  toggleAlarm: (id: string) => void;

  addWaypoint: (wp: Omit<Waypoint, 'id'>) => void;
  removeWaypoint: (id: string) => void;
  replaceWaypointsFromGpx: (wps: Waypoint[]) => void;
  importSpatialFile: (text: string, filename: string) => { waypoints: number; polygons: number; contours: number };
  importChartFiles: (files: SpatialFileInput[]) => Promise<SpatialImportOutcome>;
  toggleRasterChartVisibility: (id: string) => void;
  removeRasterChart: (id: string) => void;
  focusRasterChart: (id: string) => void;
  clearSpatialOverlays: () => void;
  setActiveMarkId: (id: string) => void;

  recalculateRoutes: () => void;
  setSelectedRouteId: (id: string) => void;
  setShowIsochrones: (v: boolean) => void;
  setRoutingParams: (p: {
    tackPenaltyMin?: number;
    windShiftOffsetDeg?: number;
    polarScalePct?: number;
  }) => void;

  pingCommitteeBoat: () => void;
  pingPinEnd: () => void;
  setStartLineCoords: (end: 'pin' | 'committee', pos: LatLon) => void;
  setStartBoatLength: (m: number) => void;
  toggleStartTimer: () => void;
  resetStartTimer: () => void;
  setSequencePreset: (p: StartLineState['sequencePreset']) => void;
  adjustStartTimer: (deltaSec: number) => void;

  initBlankPolar: (meta?: { boatName?: string; boatClass?: string; sailConfig?: string }) => void;
  updatePolarCell: (twaIdx: number, twsIdx: number, speed: number) => void;
  updatePolarSettings: (patch: Partial<Pick<PolarTable, 'boatName' | 'boatClass' | 'sailConfig' | 'portAsymmetryPct' | 'seaStateFactor' | 'crewWeightFactor'>>) => void;
  importPolarCsv: (txt: string, name?: string) => void;

  addAisTarget: (target: Omit<AISTarget, 'trackHistory'>) => void;
  removeAisTarget: (mmsi: string) => void;
  setSelectedTargetMmsi: (mmsi: string | null) => void;

  toggleRecording: () => void;
  importReplayGpx: (xml: string) => number;
  setReplayIndex: (idx: number) => void;
  setReplayPlaying: (v: boolean) => void;
  setReplaySpeed: (s: number) => void;
  clearReplay: () => void;

  addTeamNote: (note: Omit<TeamNote, 'id' | 'createdAt'>) => void;
  syncWorkspaceToServer: () => Promise<void>;
  loadWorkspaceFromServer: () => Promise<boolean>;
  exportProjectBundleJson: () => string;
  importProjectBundleJson: (jsonText: string) => void;

  setUnits: (u: Partial<{ speedUnit: 'kts' | 'm/s'; distUnit: 'nm' | 'km'; tempUnit: 'C' | 'F'; chartAdapter: TactiqState['chartAdapter'] }>) => void;
  clearAllData: () => void;
}

function enrichAisTargets(targets: AISTarget[], boat: BoatTelemetry): AISTarget[] {
  if (!boat.position || boat.cog === null || boat.sog === null) {
    return targets.map((t) => ({ ...t, cpaNm: undefined, tcpaMin: undefined, riskLevel: 'Safe' }));
  }
  const own = { position: boat.position, cog: boat.cog, sog: boat.sog };
  return targets.map((t) => {
    const { cpaNm, tcpaMin } = calculateCpaTcpa(own, t);
    let riskLevel: AISTarget['riskLevel'] = 'Safe';
    if (tcpaMin > 0 && tcpaMin <= 20 && cpaNm < 0.25) riskLevel = 'Collision Risk';
    else if (tcpaMin > 0 && tcpaMin <= 30 && cpaNm < 0.6) riskLevel = 'Monitor';
    return {
      ...t,
      cpaNm: Number(cpaNm.toFixed(2)),
      tcpaMin: Number(tcpaMin.toFixed(1)),
      riskLevel,
    };
  });
}

const STORAGE_KEY = 'tactiq_marine_workspace_v2';

let persistedCache: Record<string, unknown> | null = null;
let persistTimer: number | null = null;

function loadPersistedSlice(): Partial<TactiqState> {
  if (typeof window === 'undefined') return {};
  if (persistedCache) return persistedCache as Partial<TactiqState>;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      persistedCache = {};
      return {};
    }
    const parsed = JSON.parse(raw);
    persistedCache = typeof parsed === 'object' && parsed ? parsed : {};
    return persistedCache as Partial<TactiqState>;
  } catch {
    persistedCache = {};
    return {};
  }
}

function flushPersist() {
  if (typeof window === 'undefined' || !persistedCache) return;
  try {
    // Guard against huge multi-MB GRIB datasets exceeding localStorage quota and blocking serialization
    const toStore = { ...persistedCache };
    if (Array.isArray(toStore.weatherRecords) && toStore.weatherRecords.length > 2500) {
      toStore.weatherRecords = [];
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // Ignore storage quota warnings
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPersist);
}

function persistSlice(partial: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  if (!persistedCache) {
    loadPersistedSlice();
  }
  persistedCache = { ...(persistedCache || {}), ...partial };
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
  }
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    flushPersist();
  }, 450);
}

const persisted = loadPersistedSlice();

export const useTactiqStore = create<TactiqState>((set, get) => ({
  projectTitle: persisted.projectTitle || 'Untitled Workspace',
  activeModule: 'dashboard',
  workspacePreset: persisted.workspacePreset || 'offshore_navigation',
  rightPanelOpen: true,
  bottomBarOpen: true,
  rightPanelWidth: 336,
  bottomBarHeight: 112,
  compactMode: false,
  fullscreenChart: false,
  plotMode: false,

  boat: persisted.boat || EMPTY_BOAT,
  awaOffsetDeg: 0,
  bspScaleFactor: 1.0,

  chartCenter: persisted.chartCenter || { lat: 0, lon: 0 },
  chartZoom: persisted.chartZoom || 40,
  cursorPos: null,
  chartLayers: {
    rasterCharts: true,
    windParticles: true,
    windVectors: true,
    currentVectors: true,
    waveHeatmap: false,
    depthContours: true,
    restrictedAreas: true,
    aisTargets: true,
    laylines: true,
    routeOverlay: true,
    satelliteTint: true,
    weatherFronts: true,
    opacity: 0.85,
  },

  polygons: persisted.polygons || [],
  depthContours: persisted.depthContours || [],
  rasterCharts: [],
  pendingCalibrations: [],
  pendingRasterImages: [],
  lastChartImportMessage: null,

  activeWeatherModel: 'ECMWF',
  weatherRecords: persisted.weatherRecords || [],
  lastGribSummary: null,
  forecastHourOffset: 0,
  weatherPlayback: false,

  waypoints: persisted.waypoints || [],
  activeMarkId: persisted.activeMarkId || '',

  polar: persisted.polar ?? null,

  routes: [],
  selectedRouteId: '',
  showIsochrones: true,
  tackPenaltyMin: 0.25,
  windShiftOffsetDeg: 0,
  polarScalePct: 100,

  startLine: persisted.startLine || EMPTY_START_LINE,
  aisTargets: persisted.aisTargets || [],
  selectedTargetMmsi: null,

  connections: persisted.connections || [],
  alarms: DEFAULT_ALARMS,
  nmeaLog: [],

  isRecording: false,
  replayFrames: persisted.replayFrames || [],
  replayIndex: 0,
  replayPlaying: false,
  replaySpeed: 2,

  teamNotes: persisted.teamNotes || [],
  lastCloudSyncIso: null,

  speedUnit: persisted.speedUnit || 'kts',
  distUnit: persisted.distUnit || 'nm',
  tempUnit: persisted.tempUnit || 'C',
  chartAdapter: 'Vector Overlay',

  setProjectTitle: (projectTitle) => {
    persistSlice({ projectTitle });
    set({ projectTitle });
  },

  setActiveModule: (m) => set({ activeModule: m, fullscreenChart: false }),

  applyWorkspacePreset: (preset) => {
    const map: Record<WorkspacePresetId, ModuleId> = {
      tactical_racing: 'tactics',
      weather_routing: 'routing',
      offshore_navigation: 'chartplotter',
      performance_analysis: 'performance',
      start_line: 'startline',
      coach_fleet: 'ais',
    };
    persistSlice({ workspacePreset: preset });
    set({
      workspacePreset: preset,
      activeModule: map[preset],
      rightPanelOpen: true,
      bottomBarOpen: true,
      fullscreenChart: false,
    });
  },

  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  toggleBottomBar: () => set((s) => ({ bottomBarOpen: !s.bottomBarOpen })),
  setRightPanelWidth: (w) => set({ rightPanelWidth: Math.max(260, Math.min(480, w)) }),
  setBottomBarHeight: (h) => set({ bottomBarHeight: Math.max(84, Math.min(200, h)) }),
  setCompactMode: (v) => set({ compactMode: v }),
  setFullscreenChart: (v) => set({ fullscreenChart: v }),
  setPlotMode: (v) => set({ plotMode: v }),
  setChartCenter: (pos) => {
    persistSlice({ chartCenter: pos });
    set({ chartCenter: pos });
  },
  setChartZoom: (z) => {
    const clamped = Math.max(4, Math.min(400, z));
    persistSlice({ chartZoom: clamped });
    set({ chartZoom: clamped });
  },
  setCursorPos: (pos) => set({ cursorPos: pos }),

  toggleChartLayer: (key) =>
    set((s) => ({
      chartLayers: { ...s.chartLayers, [key]: !s.chartLayers[key] },
    })),

  setChartLayerOpacity: (opacity) =>
    set((s) => ({ chartLayers: { ...s.chartLayers, opacity } })),

  setActiveWeatherModel: (m) => set({ activeWeatherModel: m }),
  setForecastHourOffset: (h) =>
    set((s) => {
      let maxH = 72;
      for (const r of s.weatherRecords) {
        if (r.hourOffset > maxH) maxH = r.hourOffset;
      }
      return { forecastHourOffset: Math.max(0, Math.min(maxH, h)) };
    }),
  setWeatherPlayback: (v) => set({ weatherPlayback: v }),

  importWeatherText: (text, defaultModel = 'ECMWF') => {
    const records = parseWeatherCsvOrJson(text, defaultModel);
    set((s) => {
      const merged = [...s.weatherRecords, ...records];
      persistSlice({ weatherRecords: merged });
      return { weatherRecords: merged };
    });
    return records.length;
  },

  importWeatherGrib: async (bytes, filename, defaultModel) => {
    const { decodeGribToWeatherRecords } = await import('../engine/grib');
    const fallbackModel = defaultModel || get().activeWeatherModel;
    const { records, summary } = decodeGribToWeatherRecords(bytes, filename, fallbackModel);
    set((s) => {
      const replacedModels = new Set(summary.modelsDetected);
      const kept = s.weatherRecords.filter((r) => !replacedModels.has(r.modelId));
      const merged = [...kept, ...records];
      persistSlice({ weatherRecords: merged });

      const nextModel = summary.modelsDetected[0] || s.activeWeatherModel;
      const nextHour = summary.forecastHours[0] ?? 0;

      let nextCenter = s.chartCenter;
      let nextZoom = s.chartZoom;
      if (!s.boat.position && summary.bounds) {
        const { minLat, maxLat, minLon, maxLon } = summary.bounds;
        nextCenter = {
          lat: Number(((minLat + maxLat) / 2).toFixed(4)),
          lon: Number(((minLon + maxLon) / 2).toFixed(4)),
        };
        const spanNm = Math.max(1, (maxLat - minLat) * 60, (maxLon - minLon) * 35);
        nextZoom = Math.max(4, Math.min(80, Math.round(380 / spanNm)));
        persistSlice({ chartCenter: nextCenter, chartZoom: nextZoom });
      }

      return {
        weatherRecords: merged,
        lastGribSummary: summary,
        activeWeatherModel: nextModel,
        forecastHourOffset: nextHour,
        routes: [],
        selectedRouteId: '',
        chartCenter: nextCenter,
        chartZoom: nextZoom,
      };
    });
    return summary;
  },

  clearWeatherRecords: () => {
    persistSlice({ weatherRecords: [] });
    set({
      weatherRecords: [],
      lastGribSummary: null,
      weatherPlayback: false,
      forecastHourOffset: 0,
      routes: [],
      selectedRouteId: '',
    });
  },

  tickTimerAndAge: () => {
    const s = get();
    const shouldTickStart = s.startLine.timerRunning && s.startLine.countdownSeconds > 0;
    const shouldTickReplay = s.replayPlaying && s.replayFrames.length > 0;
    const shouldTickWeather = s.weatherPlayback && s.weatherRecords.length > 0;
    const shouldTickAge = s.boat.dataAgeSeconds !== null && s.boat.source === 'nmea';

    if (!shouldTickStart && !shouldTickReplay && !shouldTickWeather && !shouldTickAge) {
      return;
    }

    set((st) => {
      const patch: Partial<TactiqState> = {};

      if (shouldTickStart) {
        patch.startLine = {
          ...st.startLine,
          countdownSeconds: Math.max(0, st.startLine.countdownSeconds - 1),
        };
      }

      if (shouldTickReplay) {
        const step = Math.max(1, Math.round(st.replaySpeed || 1));
        patch.replayIndex = (st.replayIndex + step) % st.replayFrames.length;
      }

      if (shouldTickWeather) {
        let maxHour = 48;
        let minHour = 0;
        if (st.weatherRecords.length > 0) {
          minHour = st.weatherRecords[0].hourOffset;
          maxHour = st.weatherRecords[0].hourOffset;
          for (const r of st.weatherRecords) {
            if (r.hourOffset < minHour) minHour = r.hourOffset;
            if (r.hourOffset > maxHour) maxHour = r.hourOffset;
          }
        }
        const span = Math.max(1, maxHour - minHour);
        const stepHr = span > 48 ? 3 : 1;
        const nextHr = st.forecastHourOffset + stepHr;
        patch.forecastHourOffset = nextHr > maxHour ? minHour : nextHr;
      }

      if (shouldTickAge && st.boat.dataAgeSeconds !== null) {
        patch.boat = {
          ...st.boat,
          dataAgeSeconds: Number((st.boat.dataAgeSeconds + 1).toFixed(1)),
        };
      }

      return patch;
    });
  },

  setManualTelemetry: (patch) => {
    set((s) => {
      const pos =
        patch.lat !== undefined && patch.lon !== undefined
          ? { lat: patch.lat, lon: patch.lon }
          : s.boat.position;
      const hdg = patch.headingTrue ?? s.boat.headingTrue;
      const twd = patch.twd ?? s.boat.twd;
      let twa = s.boat.twa;
      if (hdg !== null && twd !== null) {
        let diff = twd - hdg;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        twa = Number(diff.toFixed(1));
      }
      const nextBoat: BoatTelemetry = {
        ...s.boat,
        timestamp: new Date().toISOString(),
        dataAgeSeconds: 0,
        source: 'manual',
        gpsQuality: pos ? '3D_FIX' : s.boat.gpsQuality,
        position: pos,
        headingTrue: hdg,
        cog: patch.cog ?? s.boat.cog,
        sog: patch.sog ?? s.boat.sog,
        bsp: patch.bsp ?? s.boat.bsp,
        twd,
        tws: patch.tws ?? s.boat.tws,
        twa,
        depthMeters: patch.depthMeters ?? s.boat.depthMeters,
        currentSetDeg: patch.currentSetDeg ?? s.boat.currentSetDeg,
        currentDriftKts: patch.currentDriftKts ?? s.boat.currentDriftKts,
      };
      persistSlice({ boat: nextBoat });
      return {
        boat: nextBoat,
        chartCenter: pos && !s.boat.position ? pos : s.chartCenter,
        chartZoom: pos && !s.boat.position ? 80 : s.chartZoom,
        aisTargets: enrichAisTargets(s.aisTargets, nextBoat),
      };
    });
  },

  ingestNmeaLine: (line) => {
    const parsed = parseNmeaSentence(line);
    if (!parsed) {
      return { ok: false, summary: 'Unrecognized or invalid NMEA 0183 sentence.' };
    }
    const s = get();
    const b: BoatTelemetry = {
      ...s.boat,
      timestamp: new Date().toISOString(),
      dataAgeSeconds: 0,
      source: 'nmea',
    };
    let recentered = false;
    if (parsed.lat !== undefined && parsed.lon !== undefined) {
      if (!b.position) recentered = true;
      b.position = { lat: parsed.lat, lon: parsed.lon };
      b.gpsQuality = '3D_FIX';
      b.hdop = 1.0;
    }
    if (parsed.sogKts !== undefined) b.sog = parsed.sogKts;
    if (parsed.cogDeg !== undefined) b.cog = parsed.cogDeg;
    if (parsed.headingTrueDeg !== undefined) b.headingTrue = parsed.headingTrueDeg;
    if (parsed.bspKts !== undefined) b.bsp = Number((parsed.bspKts * s.bspScaleFactor).toFixed(2));
    if (parsed.depthMeters !== undefined) b.depthMeters = parsed.depthMeters;
    if (parsed.waterTempC !== undefined) b.waterTempC = parsed.waterTempC;
    if (parsed.awaDeg !== undefined && parsed.awsKts !== undefined) {
      b.awa = parsed.awaDeg + s.awaOffsetDeg;
      b.aws = parsed.awsKts;
      if (b.bsp !== null && b.headingTrue !== null) {
        const tw = apparentToTrueWind({
          awaDeg: b.awa,
          awsKts: b.aws,
          bspKts: b.bsp,
          headingTrueDeg: b.headingTrue,
        });
        b.twa = Number(tw.twaDeg.toFixed(1));
        b.tws = Number(tw.twsKts.toFixed(1));
        b.twd = Number(tw.twdDeg.toFixed(1));
      }
    }
    if (parsed.twaDeg !== undefined) b.twa = parsed.twaDeg;
    if (parsed.twsKts !== undefined) b.tws = parsed.twsKts;

    let nextReplay = s.replayFrames;
    if (s.isRecording && b.position) {
      const tgtBsp =
        s.polar && b.tws !== null && b.twa !== null
          ? interpolatePolarSpeed(s.polar, b.tws, b.twa)
          : (b.bsp ?? 0);
      const bspVal = b.bsp ?? b.sog ?? 0;
      const twaRad = ((b.twa ?? 0) * Math.PI) / 180;
      const frame: RaceRecordingFrame = {
        index: s.replayFrames.length,
        timestampIso: b.timestamp || new Date().toISOString(),
        elapsedSec: s.replayFrames.length * 5,
        position: b.position,
        headingTrue: b.headingTrue ?? 0,
        cog: b.cog ?? 0,
        sog: b.sog ?? 0,
        bsp: bspVal,
        targetBsp: Number(tgtBsp.toFixed(2)),
        twd: b.twd ?? 0,
        tws: b.tws ?? 0,
        twa: b.twa ?? 0,
        vmg: Number(Math.abs(bspVal * Math.cos(twaRad)).toFixed(2)),
        targetVmg: Number(Math.abs(tgtBsp * Math.cos(twaRad)).toFixed(2)),
        competitors: [],
      };
      nextReplay = [...s.replayFrames, frame];
    }

    persistSlice({ boat: b, replayFrames: nextReplay });
    set((st) => ({
      boat: b,
      chartCenter: recentered && b.position ? b.position : st.chartCenter,
      chartZoom: recentered ? 80 : st.chartZoom,
      aisTargets: enrichAisTargets(st.aisTargets, b),
      nmeaLog: [line.trim(), ...st.nmeaLog].slice(0, 50),
      replayFrames: nextReplay,
    }));

    return {
      ok: true,
      summary: `Parsed ${parsed.sentenceType} (checksum ${parsed.checksumValid ? 'valid' : 'mismatch'})`,
    };
  },

  ingestNmeaBatch: (text) => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const s = get();
    const b: BoatTelemetry = {
      ...s.boat,
      timestamp: new Date().toISOString(),
      dataAgeSeconds: 0,
      source: 'nmea',
    };
    let count = 0;
    let errors = 0;
    let recentered = false;
    const recentLogs: string[] = [];
    let nextReplay = s.replayFrames;

    for (const line of lines) {
      const parsed = parseNmeaSentence(line);
      if (!parsed) {
        errors += 1;
        continue;
      }
      count += 1;
      recentLogs.unshift(line);
      if (recentLogs.length > 50) recentLogs.length = 50;

      if (parsed.lat !== undefined && parsed.lon !== undefined) {
        if (!b.position) recentered = true;
        b.position = { lat: parsed.lat, lon: parsed.lon };
        b.gpsQuality = '3D_FIX';
        b.hdop = 1.0;
      }
      if (parsed.sogKts !== undefined) b.sog = parsed.sogKts;
      if (parsed.cogDeg !== undefined) b.cog = parsed.cogDeg;
      if (parsed.headingTrueDeg !== undefined) b.headingTrue = parsed.headingTrueDeg;
      if (parsed.bspKts !== undefined) b.bsp = Number((parsed.bspKts * s.bspScaleFactor).toFixed(2));
      if (parsed.depthMeters !== undefined) b.depthMeters = parsed.depthMeters;
      if (parsed.waterTempC !== undefined) b.waterTempC = parsed.waterTempC;
      if (parsed.awaDeg !== undefined && parsed.awsKts !== undefined) {
        b.awa = parsed.awaDeg + s.awaOffsetDeg;
        b.aws = parsed.awsKts;
        if (b.bsp !== null && b.headingTrue !== null) {
          const tw = apparentToTrueWind({
            awaDeg: b.awa,
            awsKts: b.aws,
            bspKts: b.bsp,
            headingTrueDeg: b.headingTrue,
          });
          b.twa = Number(tw.twaDeg.toFixed(1));
          b.tws = Number(tw.twsKts.toFixed(1));
          b.twd = Number(tw.twdDeg.toFixed(1));
        }
      }
      if (parsed.twaDeg !== undefined) b.twa = parsed.twaDeg;
      if (parsed.twsKts !== undefined) b.tws = parsed.twsKts;

      if (s.isRecording && b.position) {
        const tgtBsp =
          s.polar && b.tws !== null && b.twa !== null
            ? interpolatePolarSpeed(s.polar, b.tws, b.twa)
            : (b.bsp ?? 0);
        const bspVal = b.bsp ?? b.sog ?? 0;
        const twaRad = ((b.twa ?? 0) * Math.PI) / 180;
        if (nextReplay === s.replayFrames) nextReplay = [...s.replayFrames];
        nextReplay.push({
          index: nextReplay.length,
          timestampIso: b.timestamp || new Date().toISOString(),
          elapsedSec: nextReplay.length * 5,
          position: { ...b.position },
          headingTrue: b.headingTrue ?? 0,
          cog: b.cog ?? 0,
          sog: b.sog ?? 0,
          bsp: bspVal,
          targetBsp: Number(tgtBsp.toFixed(2)),
          twd: b.twd ?? 0,
          tws: b.tws ?? 0,
          twa: b.twa ?? 0,
          vmg: Number(Math.abs(bspVal * Math.cos(twaRad)).toFixed(2)),
          targetVmg: Number(Math.abs(tgtBsp * Math.cos(twaRad)).toFixed(2)),
          competitors: [],
        });
      }
    }

    if (count > 0) {
      persistSlice({ boat: b, replayFrames: nextReplay });
      set((st) => ({
        boat: b,
        chartCenter: recentered && b.position ? b.position : st.chartCenter,
        chartZoom: recentered ? 80 : st.chartZoom,
        aisTargets: enrichAisTargets(st.aisTargets, b),
        nmeaLog: [...recentLogs, ...st.nmeaLog].slice(0, 50),
        replayFrames: nextReplay,
      }));
    }
    return { count, errors };
  },

  setCalibration: (awaOffsetDeg, bspScaleFactor) =>
    set({ awaOffsetDeg, bspScaleFactor }),

  addConnection: (conn) =>
    set((s) => {
      const next: InstrumentConnection[] = [
        ...s.connections,
        {
          ...conn,
          id: `conn-${Date.now()}`,
          status: 'Disconnected',
          hz: 0,
          lastPacketAgeSec: null,
          qualityPct: 0,
        },
      ];
      persistSlice({ connections: next });
      return { connections: next };
    }),

  removeConnection: (id) =>
    set((s) => {
      const next = s.connections.filter((c) => c.id !== id);
      persistSlice({ connections: next });
      return { connections: next };
    }),

  toggleConnectionStatus: (id) =>
    set((s) => {
      const next = s.connections.map((c) => {
        if (c.id !== id) return c;
        const nextStatus: InstrumentConnection['status'] =
          c.status === 'Disconnected' ? 'Connected' : 'Disconnected';
        return {
          ...c,
          status: nextStatus,
          hz: nextStatus === 'Connected' ? 1 : 0,
          qualityPct: nextStatus === 'Connected' ? 100 : 0,
          lastPacketAgeSec: nextStatus === 'Connected' ? 0 : null,
        };
      });
      persistSlice({ connections: next });
      return { connections: next };
    }),

  toggleAlarm: (id) =>
    set((s) => ({
      alarms: s.alarms.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
    })),

  addWaypoint: (wp) =>
    set((s) => {
      const nextWp: Waypoint = { ...wp, id: `wp-${Date.now()}-${Math.floor(Math.random() * 1000)}` };
      const next = [...s.waypoints, nextWp];
      const nextActive = s.activeMarkId || nextWp.id;
      const shouldCenter = s.waypoints.length === 0 && !s.boat.position;
      persistSlice({ waypoints: next, activeMarkId: nextActive });
      return {
        waypoints: next,
        activeMarkId: nextActive,
        chartCenter: shouldCenter ? { lat: nextWp.lat, lon: nextWp.lon } : s.chartCenter,
        chartZoom: shouldCenter ? 80 : s.chartZoom,
      };
    }),

  removeWaypoint: (id) =>
    set((s) => {
      const next = s.waypoints.filter((w) => w.id !== id);
      const nextActive = s.activeMarkId === id ? next[0]?.id || '' : s.activeMarkId;
      persistSlice({ waypoints: next, activeMarkId: nextActive });
      return { waypoints: next, activeMarkId: nextActive };
    }),

  replaceWaypointsFromGpx: (wps) =>
    set((s) => {
      const first = wps[0];
      const shouldCenter = Boolean(first && !s.boat.position);
      persistSlice({ waypoints: wps, activeMarkId: first?.id || '' });
      return {
        waypoints: wps,
        activeMarkId: first?.id || '',
        chartCenter: shouldCenter && first ? { lat: first.lat, lon: first.lon } : s.chartCenter,
        chartZoom: shouldCenter ? 70 : s.chartZoom,
      };
    }),

  importSpatialFile: (text, filename) => {
    const lower = filename.toLowerCase();
    const parsed =
      lower.endsWith('.kml') ? parseKml(text) : parseGeoJson(text, filename);
    set((s) => {
      const nextWps = [...s.waypoints, ...parsed.waypoints];
      const nextPolys = [...s.polygons, ...parsed.polygons];
      const nextContours = [...s.depthContours, ...parsed.contours];
      const anchor = parsed.waypoints[0] || parsed.polygons[0]?.vertices[0] || parsed.contours[0]?.points[0];
      const shouldCenter = Boolean(anchor && !s.boat.position && s.waypoints.length === 0 && s.polygons.length === 0);
      persistSlice({
        waypoints: nextWps,
        polygons: nextPolys,
        depthContours: nextContours,
        activeMarkId: s.activeMarkId || nextWps[0]?.id || '',
      });
      return {
        waypoints: nextWps,
        polygons: nextPolys,
        depthContours: nextContours,
        activeMarkId: s.activeMarkId || nextWps[0]?.id || '',
        chartCenter: shouldCenter && anchor ? anchor : s.chartCenter,
        chartZoom: shouldCenter ? 70 : s.chartZoom,
      };
    });
    return {
      waypoints: parsed.waypoints.length,
      polygons: parsed.polygons.length,
      contours: parsed.contours.length,
    };
  },

  importChartFiles: async (files) => {
    const cur = get();
    const outcome = await processSpatialImportBatch(
      files,
      cur.pendingCalibrations,
      cur.pendingRasterImages
    );

    set((s) => {
      const nextWps = outcome.replaceWaypoints
        ? outcome.waypoints
        : [...s.waypoints, ...outcome.waypoints];
      const nextPolys = [...s.polygons, ...outcome.polygons];
      const nextContours = [...s.depthContours, ...outcome.contours];
      const nextRasters = [...s.rasterCharts, ...outcome.rasterCharts];

      let nextCenter = s.chartCenter;
      let nextZoom = s.chartZoom;

      const firstRaster = outcome.rasterCharts[0];
      if (firstRaster) {
        const b = firstRaster.bounds;
        nextCenter = {
          lat: (b.north + b.south) / 2,
          lon: (b.east + b.west) / 2,
        };
        const latSpanNm = Math.max(0.25, Math.abs(b.north - b.south) * 60);
        nextZoom = Math.min(240, Math.max(4, Math.round(480 / latSpanNm)));
      } else {
        const anchor =
          outcome.waypoints[0] ||
          outcome.polygons[0]?.vertices[0] ||
          outcome.contours[0]?.points[0];
        if (
          anchor &&
          !s.boat.position &&
          s.waypoints.length === 0 &&
          s.polygons.length === 0 &&
          s.rasterCharts.length === 0
        ) {
          nextCenter = anchor;
          nextZoom = 70;
        }
      }

      persistSlice({
        waypoints: nextWps,
        polygons: nextPolys,
        depthContours: nextContours,
        activeMarkId: s.activeMarkId || nextWps[0]?.id || '',
      });

      const statusText =
        outcome.notes.length > 0 && outcome.rasterCharts.length === 0 && outcome.waypoints.length === 0 && outcome.polygons.length === 0
          ? outcome.notes.join(' ')
          : outcome.notes.length > 0
            ? `${outcome.summary} ${outcome.notes.join(' ')}`
            : outcome.summary;

      return {
        waypoints: nextWps,
        polygons: nextPolys,
        depthContours: nextContours,
        rasterCharts: nextRasters,
        pendingCalibrations: outcome.pendingCalibrations,
        pendingRasterImages: outcome.pendingImages,
        lastChartImportMessage: statusText,
        activeMarkId: s.activeMarkId || nextWps[0]?.id || '',
        chartCenter: nextCenter,
        chartZoom: nextZoom,
      };
    });

    return outcome;
  },

  toggleRasterChartVisibility: (id) =>
    set((s) => ({
      rasterCharts: s.rasterCharts.map((r) =>
        r.id === id ? { ...r, visible: !r.visible } : r
      ),
    })),

  removeRasterChart: (id) =>
    set((s) => {
      const target = s.rasterCharts.find((r) => r.id === id);
      if (target && target.imageUrl.startsWith('blob:') && typeof URL !== 'undefined') {
        URL.revokeObjectURL(target.imageUrl);
      }
      return {
        rasterCharts: s.rasterCharts.filter((r) => r.id !== id),
      };
    }),

  focusRasterChart: (id) =>
    set((s) => {
      const target = s.rasterCharts.find((r) => r.id === id);
      if (!target) return s;
      const b = target.bounds;
      const latSpanNm = Math.max(0.25, Math.abs(b.north - b.south) * 60);
      return {
        chartCenter: {
          lat: (b.north + b.south) / 2,
          lon: (b.east + b.west) / 2,
        },
        chartZoom: Math.min(240, Math.max(4, Math.round(480 / latSpanNm))),
      };
    }),

  clearSpatialOverlays: () => {
    const s = get();
    if (typeof URL !== 'undefined') {
      s.rasterCharts.forEach((r) => {
        if (r.imageUrl.startsWith('blob:')) URL.revokeObjectURL(r.imageUrl);
      });
      s.pendingRasterImages.forEach((img) => {
        if (img.imageUrl.startsWith('blob:')) URL.revokeObjectURL(img.imageUrl);
      });
    }
    persistSlice({ polygons: [], depthContours: [] });
    set({
      polygons: [],
      depthContours: [],
      rasterCharts: [],
      pendingCalibrations: [],
      pendingRasterImages: [],
      lastChartImportMessage: null,
    });
  },

  setActiveMarkId: (id) => {
    persistSlice({ activeMarkId: id });
    set({ activeMarkId: id });
  },

  recalculateRoutes: () => {
    const s = get();
    const start = s.boat.position || s.waypoints[0];
    const selectedDest = s.waypoints.find((w) => w.id === s.activeMarkId);
    const isDistinctFromStart = (point: Waypoint) =>
      !start ||
      Math.abs(start.lat - point.lat) > 1e-7 ||
      Math.abs(start.lon - point.lon) > 1e-7;
    const dest =
      (selectedDest && isDistinctFromStart(selectedDest) ? selectedDest : null) ||
      [...s.waypoints].reverse().find(isDistinctFromStart);
    if (!start || !dest || !s.polar || s.weatherRecords.length === 0) {
      set({ routes: [], selectedRouteId: '' });
      return;
    }
    const computed = calculateCandidateRoutesFromRecords({
      start,
      destination: dest,
      polar: s.polar,
      weatherRecords: s.weatherRecords,
      avoidPolygons: s.polygons.filter((p) => p.kind === 'land' || p.kind === 'restricted'),
      startHourOffset: s.forecastHourOffset,
      tackPenaltyMin: s.tackPenaltyMin,
      windShiftOffsetDeg: s.windShiftOffsetDeg,
      polarScalePct: s.polarScalePct,
    });
    set({
      routes: computed,
      selectedRouteId: computed[0]?.id || '',
    });
  },

  setSelectedRouteId: (id) => set({ selectedRouteId: id }),
  setShowIsochrones: (v) => set({ showIsochrones: v }),
  setRoutingParams: (p) =>
    set((s) => ({
      tackPenaltyMin: p.tackPenaltyMin ?? s.tackPenaltyMin,
      windShiftOffsetDeg: p.windShiftOffsetDeg ?? s.windShiftOffsetDeg,
      polarScalePct: p.polarScalePct ?? s.polarScalePct,
    })),

  pingCommitteeBoat: () =>
    set((s) => {
      if (!s.boat.position) return s;
      const next: StartLineState = {
        ...s.startLine,
        committeeBoat: s.boat.position,
        committeePingTime: new Date().toISOString().slice(11, 19) + ' UTC',
        committeeAccuracyM: s.boat.hdop ? Number((s.boat.hdop * 1.5).toFixed(1)) : 2.0,
      };
      persistSlice({ startLine: next });
      return { startLine: next };
    }),

  pingPinEnd: () =>
    set((s) => {
      if (!s.boat.position) return s;
      const next: StartLineState = {
        ...s.startLine,
        pinEnd: s.boat.position,
        pinPingTime: new Date().toISOString().slice(11, 19) + ' UTC',
        pinAccuracyM: s.boat.hdop ? Number((s.boat.hdop * 1.5).toFixed(1)) : 2.0,
      };
      persistSlice({ startLine: next });
      return { startLine: next };
    }),

  setStartLineCoords: (end, pos) =>
    set((s) => {
      const now = new Date().toISOString().slice(11, 19) + ' UTC';
      const next: StartLineState =
        end === 'pin'
          ? { ...s.startLine, pinEnd: pos, pinPingTime: `${now} (Manual)`, pinAccuracyM: 0 }
          : { ...s.startLine, committeeBoat: pos, committeePingTime: `${now} (Manual)`, committeeAccuracyM: 0 };
      persistSlice({ startLine: next });
      return { startLine: next };
    }),

  setStartBoatLength: (m) =>
    set((s) => {
      const next = { ...s.startLine, boatLengthM: Math.max(2, m) };
      persistSlice({ startLine: next });
      return { startLine: next };
    }),

  toggleStartTimer: () =>
    set((s) => ({
      startLine: { ...s.startLine, timerRunning: !s.startLine.timerRunning },
    })),

  resetStartTimer: () =>
    set((s) => {
      const map: Record<StartLineState['sequencePreset'], number> = {
        '5-4-1-0': 300,
        '3-min-dinghy': 180,
        '10-min-offshore': 600,
      };
      return {
        startLine: {
          ...s.startLine,
          timerRunning: false,
          countdownSeconds: map[s.startLine.sequencePreset],
        },
      };
    }),

  setSequencePreset: (preset) => {
    const map: Record<StartLineState['sequencePreset'], number> = {
      '5-4-1-0': 300,
      '3-min-dinghy': 180,
      '10-min-offshore': 600,
    };
    set((s) => ({
      startLine: {
        ...s.startLine,
        sequencePreset: preset,
        timerRunning: false,
        countdownSeconds: map[preset],
      },
    }));
  },

  adjustStartTimer: (deltaSec) =>
    set((s) => ({
      startLine: {
        ...s.startLine,
        countdownSeconds: Math.max(0, s.startLine.countdownSeconds + deltaSec),
      },
    })),

  initBlankPolar: (meta) => {
    const p = createEmptyPolar(meta);
    persistSlice({ polar: p });
    set({ polar: p });
  },

  updatePolarCell: (twaIdx, twsIdx, speed) =>
    set((s) => {
      if (!s.polar) return s;
      const nextSpeeds = s.polar.speeds.map((row, r) =>
        r === twaIdx ? row.map((v, c) => (c === twsIdx ? speed : v)) : row
      );
      const nextPolar = { ...s.polar, speeds: nextSpeeds };
      persistSlice({ polar: nextPolar });
      return { polar: nextPolar };
    }),

  updatePolarSettings: (patch) =>
    set((s) => {
      if (!s.polar) return s;
      const nextPolar = { ...s.polar, ...patch };
      persistSlice({ polar: nextPolar });
      return { polar: nextPolar };
    }),

  importPolarCsv: (txt, name) => {
    const parsed = parsePolarText(txt, { boatName: name });
    persistSlice({ polar: parsed });
    set({ polar: parsed });
  },

  addAisTarget: (target) =>
    set((s) => {
      const next = enrichAisTargets(
        [...s.aisTargets, { ...target, trackHistory: [target.position] }],
        s.boat
      );
      persistSlice({ aisTargets: next });
      return { aisTargets: next };
    }),

  removeAisTarget: (mmsi) =>
    set((s) => {
      const next = s.aisTargets.filter((t) => t.mmsi !== mmsi);
      persistSlice({ aisTargets: next });
      return { aisTargets: next };
    }),

  setSelectedTargetMmsi: (mmsi) => set({ selectedTargetMmsi: mmsi }),

  toggleRecording: () => set((s) => ({ isRecording: !s.isRecording })),

  importReplayGpx: (xml) => {
    const frames = parseGpxToReplayFrames(xml);
    persistSlice({ replayFrames: frames });
    set({ replayFrames: frames, replayIndex: 0, replayPlaying: false });
    return frames.length;
  },

  setReplayIndex: (idx) =>
    set((s) => ({
      replayIndex: Math.max(0, Math.min(Math.max(0, s.replayFrames.length - 1), idx)),
    })),
  setReplayPlaying: (v) => set({ replayPlaying: v }),
  setReplaySpeed: (s) => set({ replaySpeed: s }),
  clearReplay: () => {
    persistSlice({ replayFrames: [] });
    set({ replayFrames: [], replayIndex: 0, replayPlaying: false });
  },

  addTeamNote: (note) =>
    set((s) => {
      const next = [
        {
          ...note,
          id: `note-${Date.now()}`,
          createdAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
        },
        ...s.teamNotes,
      ];
      persistSlice({ teamNotes: next });
      return { teamNotes: next };
    }),

  syncWorkspaceToServer: async () => {
    const s = get();
    const res = await fetch('/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectTitle: s.projectTitle,
        boat: s.boat,
        waypoints: s.waypoints,
        polygons: s.polygons,
        depthContours: s.depthContours,
        polar: s.polar,
        weatherRecords: s.weatherRecords,
        startLine: s.startLine,
        aisTargets: s.aisTargets,
        connections: s.connections,
        replayFrames: s.replayFrames,
        teamNotes: s.teamNotes,
        workspacePreset: s.workspacePreset,
      }),
    });
    if (!res.ok) throw new Error('Workspace sync failed');
    const json = await res.json();
    set({ lastCloudSyncIso: json.savedAt });
  },

  loadWorkspaceFromServer: async () => {
    const res = await fetch('/api/workspace');
    if (!res.ok) return false;
    const json = await res.json();
    if (!json.exists || !json.data) return false;
    const d = json.data;
    set({
      projectTitle: d.projectTitle || 'Untitled Workspace',
      boat: d.boat || EMPTY_BOAT,
      waypoints: d.waypoints || [],
      polygons: d.polygons || [],
      depthContours: d.depthContours || [],
      polar: d.polar ?? null,
      weatherRecords: d.weatherRecords || [],
      startLine: d.startLine || EMPTY_START_LINE,
      aisTargets: d.aisTargets || [],
      connections: d.connections || [],
      replayFrames: d.replayFrames || [],
      teamNotes: d.teamNotes || [],
      lastCloudSyncIso: d.savedAt || null,
    });
    return true;
  },

  exportProjectBundleJson: () => {
    const s = get();
    return JSON.stringify(
      {
        format: 'tactiq-marine-bundle-v1',
        exportedAt: new Date().toISOString(),
        projectTitle: s.projectTitle,
        boat: s.boat,
        waypoints: s.waypoints,
        polygons: s.polygons,
        depthContours: s.depthContours,
        polar: s.polar,
        weatherRecords: s.weatherRecords,
        startLine: s.startLine,
        aisTargets: s.aisTargets,
        connections: s.connections,
        replayFrames: s.replayFrames,
        teamNotes: s.teamNotes,
        speedUnit: s.speedUnit,
        distUnit: s.distUnit,
        tempUnit: s.tempUnit,
      },
      null,
      2
    );
  },

  importProjectBundleJson: (jsonText) => {
    const d = JSON.parse(jsonText);
    if (!d || typeof d !== 'object') {
      throw new Error('Invalid TACTIQ project bundle JSON.');
    }
    const nextBoat = d.boat || EMPTY_BOAT;
    const nextWps: Waypoint[] = Array.isArray(d.waypoints) ? d.waypoints : [];
    const anchor = nextBoat.position || nextWps[0] || { lat: 0, lon: 0 };
    persistSlice(d);
    set({
      projectTitle: d.projectTitle || 'Imported Project',
      boat: nextBoat,
      waypoints: nextWps,
      activeMarkId: nextWps[0]?.id || '',
      polygons: Array.isArray(d.polygons) ? d.polygons : [],
      depthContours: Array.isArray(d.depthContours) ? d.depthContours : [],
      polar: d.polar ?? null,
      weatherRecords: Array.isArray(d.weatherRecords) ? d.weatherRecords : [],
      startLine: d.startLine || EMPTY_START_LINE,
      aisTargets: Array.isArray(d.aisTargets) ? d.aisTargets : [],
      connections: Array.isArray(d.connections) ? d.connections : [],
      replayFrames: Array.isArray(d.replayFrames) ? d.replayFrames : [],
      teamNotes: Array.isArray(d.teamNotes) ? d.teamNotes : [],
      chartCenter: anchor,
      chartZoom: nextBoat.position || nextWps.length > 0 ? 75 : 40,
    });
  },

  setUnits: (u) =>
    set((s) => {
      const next = { ...s, ...u };
      persistSlice({
        speedUnit: next.speedUnit,
        distUnit: next.distUnit,
        tempUnit: next.tempUnit,
      });
      return u;
    }),

  clearAllData: () => {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    const cur = get();
    if (typeof URL !== 'undefined') {
      cur.rasterCharts.forEach((r) => {
        if (r.imageUrl.startsWith('blob:')) URL.revokeObjectURL(r.imageUrl);
      });
      cur.pendingRasterImages.forEach((img) => {
        if (img.imageUrl.startsWith('blob:')) URL.revokeObjectURL(img.imageUrl);
      });
    }
    persistedCache = {};
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    set({
      projectTitle: 'Untitled Workspace',
      boat: EMPTY_BOAT,
      polygons: [],
      depthContours: [],
      rasterCharts: [],
      pendingCalibrations: [],
      pendingRasterImages: [],
      lastChartImportMessage: null,
      waypoints: [],
      activeMarkId: '',
      polar: null,
      weatherRecords: [],
      lastGribSummary: null,
      routes: [],
      selectedRouteId: '',
      startLine: EMPTY_START_LINE,
      aisTargets: [],
      connections: [],
      nmeaLog: [],
      replayFrames: [],
      replayIndex: 0,
      replayPlaying: false,
      isRecording: false,
      teamNotes: [],
      chartCenter: { lat: 0, lon: 0 },
      chartZoom: 40,
      forecastHourOffset: 0,
    });
  },
}));
