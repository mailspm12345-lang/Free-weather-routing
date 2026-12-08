import {
  applyCurrentVector,
  bearingDeg,
  destinationPoint,
  distanceNm,
  isPointInPolygon,
  normalizeAngle,
  signedAngleDiff,
} from './navigation';
import { interpolatePolarSpeed } from './polar';
import { sampleLoadedEnsembleMean, sampleLoadedWeather } from './weather';
import type {
  ChartPolygon,
  IsochroneWave,
  LatLon,
  PolarTable,
  RouteCandidate,
  RouteWaypointNode,
  WeatherModelId,
  WeatherRecord,
  WeatherSample,
} from '../types/marine';

interface IsochroneFrontierNode {
  pos: LatLon;
  hourOffset: number;
  parentIndex: number;
  lastHeading: number;
  tack: 'port' | 'starboard';
  twd: number;
  tws: number;
  twa: number;
  bsp: number;
  sog: number;
  isManeuver: boolean;
  distRemaining: number;
}

interface PolygonWithBBox {
  poly: ChartPolygon;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

function buildPolygonBBoxes(polygons: ChartPolygon[]): PolygonWithBBox[] {
  const out: PolygonWithBBox[] = [];
  for (const poly of polygons) {
    if (poly.vertices.length === 0) continue;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const v of poly.vertices) {
      if (v.lat < minLat) minLat = v.lat;
      if (v.lat > maxLat) maxLat = v.lat;
      if (v.lon < minLon) minLon = v.lon;
      if (v.lon > maxLon) maxLon = v.lon;
    }
    out.push({ poly, minLat, maxLat, minLon, maxLon });
  }
  return out;
}

function orientation(a: LatLon, b: LatLon, c: LatLon): number {
  return (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon);
}

function onSegment(a: LatLon, b: LatLon, p: LatLon): boolean {
  const epsilon = 1e-10;
  return (
    p.lon >= Math.min(a.lon, b.lon) - epsilon &&
    p.lon <= Math.max(a.lon, b.lon) + epsilon &&
    p.lat >= Math.min(a.lat, b.lat) - epsilon &&
    p.lat <= Math.max(a.lat, b.lat) + epsilon
  );
}

function segmentsIntersect(a: LatLon, b: LatLon, c: LatLon, d: LatLon): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const eps = 1e-10;

  if (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  ) return true;

  return (
    (Math.abs(o1) <= eps && onSegment(a, b, c)) ||
    (Math.abs(o2) <= eps && onSegment(a, b, d)) ||
    (Math.abs(o3) <= eps && onSegment(c, d, a)) ||
    (Math.abs(o4) <= eps && onSegment(c, d, b))
  );
}

function segmentHitsPolygons(
  a: LatLon,
  b: LatLon,
  polygons: PolygonWithBBox[],
  _samples = 4
): boolean {
  if (polygons.length === 0) return false;

  for (const entry of polygons) {
    const { poly } = entry;
    if (
      Math.max(a.lat, b.lat) < entry.minLat ||
      Math.min(a.lat, b.lat) > entry.maxLat ||
      Math.max(a.lon, b.lon) < entry.minLon ||
      Math.min(a.lon, b.lon) > entry.maxLon
    ) continue;

    // Reject a segment if either endpoint is inside the exclusion polygon.
    if (isPointInPolygon(a, poly.vertices) || isPointInPolygon(b, poly.vertices)) {
      return true;
    }

    // Exact edge intersection avoids the old fixed-sample gap through narrow hazards.
    const vertices = poly.vertices;
    for (let i = 0; i < vertices.length; i++) {
      const c = vertices[i];
      const d = vertices[(i + 1) % vertices.length];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

export function runSingleModelIsochrone(params: {
  id: string;
  name: string;
  strategy: string;
  start: LatLon;
  destination: LatLon;
  polar: PolarTable;
  modelId: WeatherModelId | 'ENSEMBLE';
  sampleWeather: (pos: LatLon, hourOffset: number) => WeatherSample | null;
  avoidPolygons: ChartPolygon[];
  startHourOffset: number;
  tackPenaltyMin: number;
  windShiftOffsetDeg?: number;
  polarScalePct?: number;
  maxSteps?: number;
}): RouteCandidate | null {
  const {
    id,
    name,
    strategy,
    start,
    destination,
    polar,
    modelId,
    sampleWeather,
    avoidPolygons,
    startHourOffset,
    tackPenaltyMin,
    windShiftOffsetDeg = 0,
    polarScalePct = 100,
    maxSteps: explicitMaxSteps,
  } = params;

  const initWeather = sampleWeather(start, startHourOffset);
  if (!initWeather) return null;

  const totalDirectNm = distanceNm(start, destination);
  const dtHours =
    totalDirectNm > 150
      ? 2.0
      : totalDirectNm > 50
        ? 0.8
        : totalDirectNm > 18
          ? 0.35
          : 0.2;
  const maxSteps =
    explicitMaxSteps ??
    (totalDirectNm > 150 ? 34 : totalDirectNm > 50 ? 32 : totalDirectNm > 18 ? 28 : 26);
  const polygonBoxes = buildPolygonBBoxes(avoidPolygons);
  const sectorCount = 36;
  const baseBearing = bearingDeg(start, destination);

  const rootNode: IsochroneFrontierNode = {
    pos: start,
    hourOffset: startHourOffset,
    parentIndex: -1,
    lastHeading: baseBearing,
    tack: signedAngleDiff(baseBearing, initWeather.twd) >= 0 ? 'port' : 'starboard',
    twd: normalizeAngle(initWeather.twd + windShiftOffsetDeg),
    tws: initWeather.tws,
    twa: signedAngleDiff(baseBearing, initWeather.twd),
    bsp: 0,
    sog: 0,
    isManeuver: false,
    distRemaining: totalDirectNm,
  };

  const allNodes: IsochroneFrontierNode[] = [rootNode];
  let frontierIndices: number[] = [0];
  const isochrones: IsochroneWave[] = [];
  let arrivedNodeIndex: number | null = null;

  const candidateHeadings = [-75, -60, -48, -36, -24, -14, -6, 0, 6, 14, 24, 36, 48, 60, 75];

  for (let step = 0; step < maxSteps; step++) {
    const sectorBest = new Map<number, IsochroneFrontierNode>();

    for (const parentIdx of frontierIndices) {
      const parent = allNodes[parentIdx];
      const targetBrg = bearingDeg(parent.pos, destination);
      const weather = sampleWeather(parent.pos, parent.hourOffset) || initWeather;
      const twd = normalizeAngle(weather.twd + windShiftOffsetDeg);

      for (const offset of candidateHeadings) {
        const heading = normalizeAngle(targetBrg + offset);
        const twa = signedAngleDiff(heading, twd);
        if (Math.abs(twa) < 32) continue;

        const tack: 'port' | 'starboard' = twa >= 0 ? 'port' : 'starboard';
        const isManeuver = step > 0 && tack !== parent.tack;
        const bsp =
          interpolatePolarSpeed(polar, weather.tws, twa) * (polarScalePct / 100);
        const { cogDeg, sogKts } = applyCurrentVector({
          headingTrueDeg: heading,
          bspKts: bsp,
          currentSetDeg: weather.currentSetDeg,
          currentDriftKts: weather.currentDriftKts,
        });

        const penaltyHr = isManeuver ? tackPenaltyMin / 60 : 0;
        const effectiveHours = Math.max(0.05, dtHours - penaltyHr);
        const stepDistNm = sogKts * effectiveHours;
        const nextPos = destinationPoint(parent.pos, cogDeg, stepDistNm);

        if (segmentHitsPolygons(parent.pos, nextPos, polygonBoxes, 4)) {
          continue;
        }

        const remDist = distanceNm(nextPos, destination);
        const child: IsochroneFrontierNode = {
          pos: nextPos,
          hourOffset: parent.hourOffset + dtHours,
          parentIndex: parentIdx,
          lastHeading: heading,
          tack,
          twd,
          tws: weather.tws,
          twa,
          bsp,
          sog: sogKts,
          isManeuver,
          distRemaining: remDist,
        };

        if (remDist <= Math.max(0.45, stepDistNm * 1.15)) {
          if (
            arrivedNodeIndex === null ||
            child.hourOffset < allNodes[arrivedNodeIndex].hourOffset
          ) {
            const idx = allNodes.push(child) - 1;
            arrivedNodeIndex = idx;
          }
          continue;
        }

        const brgFromDest = bearingDeg(destination, nextPos);
        const sector = Math.floor(normalizeAngle(brgFromDest) / (360 / sectorCount));
        const existing = sectorBest.get(sector);
        if (!existing || remDist < existing.distRemaining) {
          sectorBest.set(sector, child);
        }
      }
    }

    if (arrivedNodeIndex !== null) break;

    const nextFrontier: number[] = [];
    const wavePoints: LatLon[] = [];
    const sorted = Array.from(sectorBest.values())
      .sort((a, b) => a.distRemaining - b.distRemaining)
      .slice(0, 18);

    for (const node of sorted) {
      const idx = allNodes.push(node) - 1;
      nextFrontier.push(idx);
      wavePoints.push(node.pos);
    }

    if (wavePoints.length > 0) {
      isochrones.push({
        hourOffset: Number((startHourOffset + (step + 1) * dtHours).toFixed(2)),
        points: wavePoints,
      });
    }

    if (nextFrontier.length === 0) break;
    frontierIndices = nextFrontier;
  }

  // Never draw a straight-line "completion" when the search did not reach
  // the destination. That can falsely route through land or restricted water.
  if (arrivedNodeIndex === null) return null;

  const terminalIdx = arrivedNodeIndex;
  const chain: IsochroneFrontierNode[] = [];
  let cursor = terminalIdx;
  while (cursor !== -1) {
    chain.push(allNodes[cursor]);
    cursor = allNodes[cursor].parentIndex;
  }
  chain.reverse();

  let totalDistanceNm = 0;
  let tackCount = 0;
  let gybeCount = 0;
  let minTws = Infinity;
  let maxTws = 0;
  let maxWaveHeightM = 0;

  const nodes: RouteWaypointNode[] = chain.map((n, idx) => {
    if (idx > 0) {
      totalDistanceNm += distanceNm(chain[idx - 1].pos, n.pos);
    }
    if (n.isManeuver) {
      if (Math.abs(n.twa) < 95) tackCount += 1;
      else gybeCount += 1;
    }
    minTws = Math.min(minTws, n.tws);
    maxTws = Math.max(maxTws, n.tws);
    const w = sampleWeather(n.pos, n.hourOffset) || initWeather;
    maxWaveHeightM = Math.max(maxWaveHeightM, w.waveHeightM);

    return {
      lat: n.pos.lat,
      lon: n.pos.lon,
      hourOffset: Number(n.hourOffset.toFixed(2)),
      twd: n.twd,
      tws: n.tws,
      twa: Number(n.twa.toFixed(1)),
      bsp: Number(n.bsp.toFixed(2)),
      sog: Number(n.sog.toFixed(2)),
      heading: Number(n.lastHeading.toFixed(1)),
      tack: n.tack,
      isManeuver: n.isManeuver,
    };
  });

  const durationHours = Math.max(
    0.1,
    (nodes[nodes.length - 1]?.hourOffset ?? startHourOffset) - startHourOffset
  );
  const avgBoatSpeedKts = totalDistanceNm / durationHours;
  const avgVmgKts = totalDirectNm / durationHours;
  const etaMs = Date.now() + durationHours * 3600_000;

  const uncertaintyScorePct =
    modelId === 'ENSEMBLE' ? 14 : modelId === 'ECMWF' ? 19 : modelId === 'ICON' ? 24 : 31;

  return {
    id,
    name,
    modelId,
    strategy,
    totalDistanceNm: Number(totalDistanceNm.toFixed(2)),
    durationHours: Number(durationHours.toFixed(2)),
    etaIso: new Date(etaMs).toISOString(),
    avgBoatSpeedKts: Number(avgBoatSpeedKts.toFixed(2)),
    avgVmgKts: Number(avgVmgKts.toFixed(2)),
    expectedWindRangeKts: [
      Number((minTws === Infinity ? initWeather.tws : minTws).toFixed(1)),
      Number((maxTws === 0 ? initWeather.tws : maxTws).toFixed(1)),
    ],
    maxWaveHeightM: Number(maxWaveHeightM.toFixed(2)),
    tackCount,
    gybeCount,
    uncertaintyLevel:
      uncertaintyScorePct <= 16 ? 'Low' : uncertaintyScorePct <= 25 ? 'Moderate' : 'High',
    uncertaintyScorePct,
    rationale: '',
    nodes,
    isochrones,
  };
}

export function calculateCandidateRoutesFromRecords(params: {
  start: LatLon;
  destination: LatLon;
  polar: PolarTable;
  weatherRecords: WeatherRecord[];
  avoidPolygons: ChartPolygon[];
  startHourOffset: number;
  tackPenaltyMin?: number;
  windShiftOffsetDeg?: number;
  polarScalePct?: number;
}): RouteCandidate[] {
  const {
    start,
    destination,
    polar,
    weatherRecords,
    avoidPolygons,
    startHourOffset,
    tackPenaltyMin = 0.25,
    windShiftOffsetDeg = 0,
    polarScalePct = 100,
  } = params;

  if (weatherRecords.length === 0) return [];

  const availableModels = Array.from(
    new Set(weatherRecords.map((r) => r.modelId))
  ) as WeatherModelId[];

  const candidates: RouteCandidate[] = [];

  for (const modelId of availableModels) {
    const r = runSingleModelIsochrone({
      id: `route-${modelId.toLowerCase()}`,
      name: `${modelId} Isochrone`,
      strategy: `Time-optimal polar routing using uploaded ${modelId} weather field`,
      start,
      destination,
      polar,
      modelId,
      sampleWeather: (pos, hr) => sampleLoadedWeather(weatherRecords, modelId, pos, hr),
      avoidPolygons,
      startHourOffset,
      tackPenaltyMin,
      windShiftOffsetDeg,
      polarScalePct,
    });
    if (r) candidates.push(r);
  }

  if (availableModels.length > 1) {
    const ens = runSingleModelIsochrone({
      id: 'route-ensemble',
      name: 'Ensemble Consensus',
      strategy: `Multi-model consensus (${availableModels.join('+')})`,
      start,
      destination,
      polar,
      modelId: 'ENSEMBLE',
      sampleWeather: (pos, hr) => sampleLoadedEnsembleMean(weatherRecords, pos, hr),
      avoidPolygons,
      startHourOffset,
      tackPenaltyMin,
      windShiftOffsetDeg,
      polarScalePct,
    });
    if (ens) candidates.push(ens);
  }

  if (candidates.length === 0) return [];

  const fastest = Math.min(...candidates.map((c) => c.durationHours));
  return candidates.map((r) => {
    const deltaMin = Math.round((r.durationHours - fastest) * 60);
    r.rationale =
      deltaMin === 0
        ? `Fastest forecast passage (${r.durationHours.toFixed(2)} h) with ${r.tackCount} tacks.`
        : `+${deltaMin} min vs fastest candidate; ${r.strategy}.`;
    return r;
  });
}
