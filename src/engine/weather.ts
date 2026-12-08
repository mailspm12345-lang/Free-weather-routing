import { normalizeAngle, signedAngleDiff } from './navigation';
import type {
  LatLon,
  ModelForecastPoint,
  WeatherModelId,
  WeatherRecord,
  WeatherSample,
} from '../types/marine';

export const WEATHER_MODEL_META: Record<
  WeatherModelId,
  { name: string; resolutionKm: number }
> = {
  ECMWF: { name: 'ECMWF IFS HRES', resolutionKm: 9 },
  GFS: { name: 'NOAA GFS 0.25°', resolutionKm: 25 },
  ICON: { name: 'DWD ICON-EU', resolutionKm: 6.5 },
  AIFS: { name: 'ECMWF AIFS ML', resolutionKm: 28 },
};

interface ModelWeatherIndex {
  hours: number[];
  byHour: Map<number, WeatherRecord[]>;
}

const indexCache = new WeakMap<WeatherRecord[], Map<WeatherModelId, ModelWeatherIndex>>();

function getModelIndex(
  records: WeatherRecord[],
  modelId: WeatherModelId
): ModelWeatherIndex | null {
  let byModel = indexCache.get(records);
  if (!byModel) {
    byModel = new Map();
    const grouped = new Map<WeatherModelId, Map<number, WeatherRecord[]>>();
    for (const r of records) {
      let m = grouped.get(r.modelId);
      if (!m) {
        m = new Map();
        grouped.set(r.modelId, m);
      }
      let arr = m.get(r.hourOffset);
      if (!arr) {
        arr = [];
        m.set(r.hourOffset, arr);
      }
      arr.push(r);
    }
    for (const [mId, byHour] of grouped.entries()) {
      const hours = Array.from(byHour.keys()).sort((a, b) => a - b);
      byModel.set(mId, { hours, byHour });
    }
    indexCache.set(records, byModel);
  }
  return byModel.get(modelId) || null;
}

function sampleSpatialAtHour(atHour: WeatherRecord[], pos: LatLon): WeatherSample {
  if (atHour.length === 1) return atHour[0];

  const cosLat = Math.max(0.15, Math.cos((pos.lat * Math.PI) / 180));
  const K = 8;
  const bestR: WeatherRecord[] = [];
  const bestD2: number[] = [];
  let maxD2Idx = 0;

  for (let i = 0; i < atHour.length; i++) {
    const r = atHour[i];
    if (r.lat === undefined || r.lon === undefined) continue;
    const dLat = r.lat - pos.lat;
    const dLon = (r.lon - pos.lon) * cosLat;
    const d2 = dLat * dLat + dLon * dLon;
    if (d2 < 1e-8) return r;

    if (bestR.length < K) {
      const idx = bestR.length;
      bestR.push(r);
      bestD2.push(d2);
      if (d2 > bestD2[maxD2Idx]) maxD2Idx = idx;
    } else if (d2 < bestD2[maxD2Idx]) {
      bestR[maxD2Idx] = r;
      bestD2[maxD2Idx] = d2;
      let nextMax = 0;
      for (let j = 1; j < K; j++) {
        if (bestD2[j] > bestD2[nextMax]) nextMax = j;
      }
      maxD2Idx = nextMax;
    }
  }

  if (bestR.length === 0) return atHour[0];

  let wSum = 0;
  let sinTwd = 0;
  let cosTwd = 0;
  let tws = 0;
  let gusts = 0;
  let pressureHpa = 0;
  let tempC = 0;
  let precipitationMmHr = 0;
  let cloudCoverPct = 0;
  let waveHeightM = 0;
  let sinWaveDir = 0;
  let cosWaveDir = 0;
  let wavePeriodS = 0;
  let sinCurSet = 0;
  let cosCurSet = 0;
  let currentDriftKts = 0;
  let sstC = 0;

  for (let i = 0; i < bestR.length; i++) {
    const r = bestR[i];
    const w = 1 / bestD2[i];
    wSum += w;
    sinTwd += w * Math.sin((r.twd * Math.PI) / 180);
    cosTwd += w * Math.cos((r.twd * Math.PI) / 180);
    tws += w * r.tws;
    gusts += w * r.gusts;
    pressureHpa += w * r.pressureHpa;
    tempC += w * r.tempC;
    precipitationMmHr += w * r.precipitationMmHr;
    cloudCoverPct += w * r.cloudCoverPct;
    waveHeightM += w * r.waveHeightM;
    sinWaveDir += w * Math.sin((r.waveDirDeg * Math.PI) / 180);
    cosWaveDir += w * Math.cos((r.waveDirDeg * Math.PI) / 180);
    wavePeriodS += w * r.wavePeriodS;
    sinCurSet += w * Math.sin((r.currentSetDeg * Math.PI) / 180);
    cosCurSet += w * Math.cos((r.currentSetDeg * Math.PI) / 180);
    currentDriftKts += w * r.currentDriftKts;
    sstC += w * r.sstC;
  }

  return {
    twd: Number(normalizeAngle((Math.atan2(sinTwd, cosTwd) * 180) / Math.PI).toFixed(1)),
    tws: Number((tws / wSum).toFixed(1)),
    gusts: Number((gusts / wSum).toFixed(1)),
    pressureHpa: Number((pressureHpa / wSum).toFixed(1)),
    tempC: Number((tempC / wSum).toFixed(1)),
    precipitationMmHr: Number((precipitationMmHr / wSum).toFixed(1)),
    cloudCoverPct: Math.round(cloudCoverPct / wSum),
    waveHeightM: Number((waveHeightM / wSum).toFixed(2)),
    waveDirDeg: Number(normalizeAngle((Math.atan2(sinWaveDir, cosWaveDir) * 180) / Math.PI).toFixed(0)),
    wavePeriodS: Number((wavePeriodS / wSum).toFixed(1)),
    currentSetDeg: Number(normalizeAngle((Math.atan2(sinCurSet, cosCurSet) * 180) / Math.PI).toFixed(0)),
    currentDriftKts: Number((currentDriftKts / wSum).toFixed(2)),
    sstC: Number((sstC / wSum).toFixed(1)),
  };
}

function lerpSample(a: WeatherSample, b: WeatherSample, t: number): WeatherSample {
  const lerp = (x: number, y: number) => x + (y - x) * t;
  const lerpAngle = (degA: number, degB: number) => {
    const radA = (degA * Math.PI) / 180;
    const radB = (degB * Math.PI) / 180;
    const s = Math.sin(radA) * (1 - t) + Math.sin(radB) * t;
    const c = Math.cos(radA) * (1 - t) + Math.cos(radB) * t;
    return normalizeAngle((Math.atan2(s, c) * 180) / Math.PI);
  };

  return {
    twd: Number(lerpAngle(a.twd, b.twd).toFixed(1)),
    tws: Number(lerp(a.tws, b.tws).toFixed(1)),
    gusts: Number(lerp(a.gusts, b.gusts).toFixed(1)),
    pressureHpa: Number(lerp(a.pressureHpa, b.pressureHpa).toFixed(1)),
    tempC: Number(lerp(a.tempC, b.tempC).toFixed(1)),
    precipitationMmHr: Number(lerp(a.precipitationMmHr, b.precipitationMmHr).toFixed(1)),
    cloudCoverPct: Math.round(lerp(a.cloudCoverPct, b.cloudCoverPct)),
    waveHeightM: Number(lerp(a.waveHeightM, b.waveHeightM).toFixed(2)),
    waveDirDeg: Number(lerpAngle(a.waveDirDeg, b.waveDirDeg).toFixed(0)),
    wavePeriodS: Number(lerp(a.wavePeriodS, b.wavePeriodS).toFixed(1)),
    currentSetDeg: Number(lerpAngle(a.currentSetDeg, b.currentSetDeg).toFixed(0)),
    currentDriftKts: Number(lerp(a.currentDriftKts, b.currentDriftKts).toFixed(2)),
    sstC: Number(lerp(a.sstC, b.sstC).toFixed(1)),
  };
}

/**
 * Samples user-loaded WeatherRecords for a given model, position, and hour offset
 * using nearest-neighbor inverse-distance + temporal linear interpolation.
 * Returns null if the user has not loaded any weather records for that model.
 */
export function sampleLoadedWeather(
  records: WeatherRecord[],
  modelId: WeatherModelId,
  pos: LatLon,
  hourOffset: number
): WeatherSample | null {
  if (records.length === 0) return null;
  const idx = getModelIndex(records, modelId);
  if (!idx || idx.hours.length === 0) return null;

  const { hours, byHour } = idx;
  if (hourOffset <= hours[0]) {
    return sampleSpatialAtHour(byHour.get(hours[0])!, pos);
  }
  if (hourOffset >= hours[hours.length - 1]) {
    return sampleSpatialAtHour(byHour.get(hours[hours.length - 1])!, pos);
  }

  let loIdx = 0;
  for (let i = 0; i < hours.length - 1; i++) {
    if (hours[i] <= hourOffset && hours[i + 1] >= hourOffset) {
      loIdx = i;
      break;
    }
  }
  const h0 = hours[loIdx];
  const h1 = hours[loIdx + 1];
  const s0 = sampleSpatialAtHour(byHour.get(h0)!, pos);
  if (h0 === h1 || hourOffset === h0) return s0;
  if (hourOffset === h1) return sampleSpatialAtHour(byHour.get(h1)!, pos);
  const s1 = sampleSpatialAtHour(byHour.get(h1)!, pos);
  return lerpSample(s0, s1, (hourOffset - h0) / (h1 - h0));
}

export function sampleLoadedEnsembleMean(
  records: WeatherRecord[],
  pos: LatLon,
  hourOffset: number
): WeatherSample | null {
  const ids: WeatherModelId[] = ['ECMWF', 'GFS', 'ICON', 'AIFS'];
  const samples = ids
    .map((id) => sampleLoadedWeather(records, id, pos, hourOffset))
    .filter((s): s is WeatherSample => s !== null);

  if (samples.length === 0) return null;

  let sinSum = 0;
  let cosSum = 0;
  for (const s of samples) {
    sinSum += Math.sin((s.twd * Math.PI) / 180);
    cosSum += Math.cos((s.twd * Math.PI) / 180);
  }
  const meanTwd = normalizeAngle((Math.atan2(sinSum, cosSum) * 180) / Math.PI);
  const avg = (fn: (s: WeatherSample) => number) =>
    samples.reduce((acc, s) => acc + fn(s), 0) / samples.length;

  return {
    twd: Number(meanTwd.toFixed(1)),
    tws: Number(avg((s) => s.tws).toFixed(1)),
    gusts: Number(avg((s) => s.gusts).toFixed(1)),
    pressureHpa: Number(avg((s) => s.pressureHpa).toFixed(1)),
    tempC: Number(avg((s) => s.tempC).toFixed(1)),
    precipitationMmHr: Number(avg((s) => s.precipitationMmHr).toFixed(1)),
    cloudCoverPct: Math.round(avg((s) => s.cloudCoverPct)),
    waveHeightM: Number(avg((s) => s.waveHeightM).toFixed(2)),
    waveDirDeg: Number(avg((s) => s.waveDirDeg).toFixed(0)),
    wavePeriodS: Number(avg((s) => s.wavePeriodS).toFixed(1)),
    currentSetDeg: Number(avg((s) => s.currentSetDeg).toFixed(0)),
    currentDriftKts: Number(avg((s) => s.currentDriftKts).toFixed(2)),
    sstC: Number(avg((s) => s.sstC).toFixed(1)),
  };
}

export function compareLoadedModels(
  records: WeatherRecord[],
  pos: LatLon
): ModelForecastPoint[] {
  if (records.length === 0) return [];
  const hours = Array.from(new Set(records.map((r) => r.hourOffset))).sort((a, b) => a - b);
  const ids: WeatherModelId[] = ['ECMWF', 'GFS', 'ICON', 'AIFS'];
  const baseMs = Date.now();

  return hours.map((h) => {
    const models: Partial<Record<WeatherModelId, WeatherSample>> = {};
    for (const id of ids) {
      const s = sampleLoadedWeather(records, id, pos, h);
      if (s) models[id] = s;
    }

    const activeSamples = Object.values(models);
    if (activeSamples.length <= 1) {
      return {
        hourOffset: h,
        validTimeIso: new Date(baseMs + h * 3600_000).toISOString(),
        models,
        spreadTwsKts: 0,
        spreadTwdDeg: 0,
        uncertaintyLabel: 'Single Model' as const,
      };
    }

    const twsValues = activeSamples.map((s) => s.tws);
    const spreadTwsKts = Number((Math.max(...twsValues) - Math.min(...twsValues)).toFixed(1));
    const refTwd = activeSamples[0].twd;
    const twdDiffs = activeSamples.map((s) => Math.abs(signedAngleDiff(s.twd, refTwd)));
    const spreadTwdDeg = Number(Math.max(...twdDiffs).toFixed(1));

    let uncertaintyLabel: ModelForecastPoint['uncertaintyLabel'] = 'Low';
    if (spreadTwsKts >= 3.0 || spreadTwdDeg >= 16) uncertaintyLabel = 'High';
    else if (spreadTwsKts >= 1.6 || spreadTwdDeg >= 8) uncertaintyLabel = 'Moderate';

    return {
      hourOffset: h,
      validTimeIso: new Date(baseMs + h * 3600_000).toISOString(),
      models,
      spreadTwsKts,
      spreadTwdDeg,
      uncertaintyLabel,
    };
  });
}

export function parseWeatherCsvOrJson(
  text: string,
  defaultModel: WeatherModelId = 'ECMWF'
): WeatherRecord[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed) ? parsed : parsed.records || [];
    return arr.map((r: any) => ({
      modelId: (r.modelId || defaultModel) as WeatherModelId,
      hourOffset: Number(r.hourOffset ?? 0),
      lat: r.lat !== undefined ? Number(r.lat) : undefined,
      lon: r.lon !== undefined ? Number(r.lon) : undefined,
      twd: Number(r.twd ?? 0),
      tws: Number(r.tws ?? 0),
      gusts: Number(r.gusts ?? r.tws ?? 0),
      pressureHpa: Number(r.pressureHpa ?? 1013.2),
      tempC: Number(r.tempC ?? 15),
      precipitationMmHr: Number(r.precipitationMmHr ?? 0),
      cloudCoverPct: Number(r.cloudCoverPct ?? 0),
      waveHeightM: Number(r.waveHeightM ?? 0),
      waveDirDeg: Number(r.waveDirDeg ?? r.twd ?? 0),
      wavePeriodS: Number(r.wavePeriodS ?? 5),
      currentSetDeg: Number(r.currentSetDeg ?? 0),
      currentDriftKts: Number(r.currentDriftKts ?? 0),
      sstC: Number(r.sstC ?? 14),
    }));
  }

  // CSV format: modelId,hourOffset,lat,lon,twd,tws,gusts,pressureHpa,waveHeightM,currentSetDeg,currentDriftKts
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lines.length < 2) {
    throw new Error('Weather CSV must include a header row and at least one forecast row.');
  }

  const headers = lines[0].split(/[,;\t]+/).map((h) => h.trim().toLowerCase());
  const records: WeatherRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(/[,;\t]+/).map((c) => c.trim());
    const get = (key: string, fallback: number) => {
      const idx = headers.indexOf(key.toLowerCase());
      if (idx === -1 || !cols[idx]) return fallback;
      const n = Number(cols[idx]);
      return Number.isNaN(n) ? fallback : n;
    };
    const modelIdx = headers.indexOf('modelid');
    const rawModel = modelIdx !== -1 ? cols[modelIdx]?.toUpperCase() : defaultModel;
    const modelId = (['ECMWF', 'GFS', 'ICON', 'AIFS'].includes(rawModel)
      ? rawModel
      : defaultModel) as WeatherModelId;

    const twd = get('twd', 0);
    const tws = get('tws', 0);
    records.push({
      modelId,
      hourOffset: get('houroffset', 0),
      lat: headers.includes('lat') && cols[headers.indexOf('lat')] ? get('lat', 0) : undefined,
      lon: headers.includes('lon') && cols[headers.indexOf('lon')] ? get('lon', 0) : undefined,
      twd,
      tws,
      gusts: get('gusts', tws * 1.15),
      pressureHpa: get('pressurehpa', 1013.2),
      tempC: get('tempc', 15),
      precipitationMmHr: get('precipitationmmhr', 0),
      cloudCoverPct: get('cloudcoverpct', 0),
      waveHeightM: get('waveheightm', 0.5),
      waveDirDeg: get('wavedirdeg', twd),
      wavePeriodS: get('waveperiods', 5.0),
      currentSetDeg: get('currentsetdeg', 0),
      currentDriftKts: get('currentdriftkts', 0),
      sstC: get('sstc', 14),
    });
  }

  if (records.length === 0) {
    throw new Error('No valid weather rows parsed.');
  }
  return records;
}

export function exportWeatherTemplateCsv(): string {
  return [
    'modelId,hourOffset,lat,lon,twd,tws,gusts,pressureHpa,waveHeightM,currentSetDeg,currentDriftKts',
    'ECMWF,0,,,220,14.0,16.5,1014.2,0.8,180,0.3',
    'ECMWF,3,,,235,16.0,19.0,1012.8,1.1,190,0.4',
    'GFS,0,,,215,13.5,15.8,1014.0,0.8,180,0.3',
    'GFS,3,,,228,15.0,18.0,1012.5,1.0,190,0.4',
  ].join('\n');
}

export interface GribInspectionResult {
  fileName: string;
  sizeBytes: number;
  detectedFormat: 'GRIB1' | 'GRIB2' | 'NetCDF' | 'Unknown';
  validMagicHeader: boolean;
  note: string;
}

export function inspectWeatherFileHeader(
  fileName: string,
  bytes: Uint8Array
): GribInspectionResult {
  const headerAscii = String.fromCharCode(...Array.from(bytes.slice(0, 4)));
  let detectedFormat: GribInspectionResult['detectedFormat'] = 'Unknown';
  let validMagicHeader = false;

  if (headerAscii === 'GRIB') {
    const edition = bytes[7];
    detectedFormat = edition === 2 ? 'GRIB2' : 'GRIB1';
    validMagicHeader = true;
  } else if (headerAscii.startsWith('CDF') || (bytes[0] === 0x89 && headerAscii.slice(1) === 'HDF')) {
    detectedFormat = 'NetCDF';
    validMagicHeader = true;
  }

  return {
    fileName,
    sizeBytes: bytes.byteLength,
    detectedFormat,
    validMagicHeader,
    note: validMagicHeader
      ? `Verified ${detectedFormat} container header (${bytes.byteLength.toLocaleString()} bytes).`
      : 'Unrecognized binary header; expected GRIB1/GRIB2 ("GRIB") or NetCDF ("CDF"/HDF5) magic bytes.',
  };
}
