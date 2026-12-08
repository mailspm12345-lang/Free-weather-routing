import type { AISTarget, BoatTelemetry, LatLon } from '../types/marine';

const EARTH_RADIUS_NM = 3440.065;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
export const NM_TO_METERS = 1852;

export function normalizeAngle(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function signedAngleDiff(targetDeg: number, referenceDeg: number): number {
  let diff = normalizeAngle(targetDeg) - normalizeAngle(referenceDeg);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function distanceNm(a: LatLon, b: LatLon): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(from: LatLon, to: LatLon): number {
  const lat1 = from.lat * DEG_TO_RAD;
  const lat2 = to.lat * DEG_TO_RAD;
  const dLon = (to.lon - from.lon) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return normalizeAngle(Math.atan2(y, x) * RAD_TO_DEG);
}

export function destinationPoint(
  origin: LatLon,
  bearing: number,
  distNm: number
): LatLon {
  const angDist = distNm / EARTH_RADIUS_NM;
  const brng = bearing * DEG_TO_RAD;
  const lat1 = origin.lat * DEG_TO_RAD;
  const lon1 = origin.lon * DEG_TO_RAD;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angDist) +
      Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
      Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: lat2 * RAD_TO_DEG,
    lon: ((lon2 * RAD_TO_DEG + 540) % 360) - 180,
  };
}

/**
 * Converts Apparent Wind (AWA signed -180..180, AWS kts) + boat heading & speed through water
 * into True Wind Angle, True Wind Speed, and True Wind Direction.
 */
export function apparentToTrueWind(params: {
  awaDeg: number;
  awsKts: number;
  bspKts: number;
  headingTrueDeg: number;
}): { twaDeg: number; twsKts: number; twdDeg: number } {
  const { awaDeg, awsKts, bspKts, headingTrueDeg } = params;
  const awaRad = awaDeg * DEG_TO_RAD;
  // Wind vector coming FROM relative to bow:
  // Longitudinal component along bow (+ forward), lateral (+ starboard)
  const awX = awsKts * Math.cos(awaRad);
  const awY = awsKts * Math.sin(awaRad);

  const twX = awX - bspKts;
  const twY = awY;

  const twsKts = Math.hypot(twX, twY);
  const twaDeg = Math.atan2(twY, twX) * RAD_TO_DEG;
  const twdDeg = normalizeAngle(headingTrueDeg + twaDeg);

  return { twaDeg, twsKts, twdDeg };
}

/**
 * Adds boat velocity vector (heading + bsp) and ocean current vector (set + drift)
 * to compute Course Over Ground (COG) and Speed Over Ground (SOG).
 */
export function applyCurrentVector(params: {
  headingTrueDeg: number;
  bspKts: number;
  currentSetDeg: number;
  currentDriftKts: number;
}): { cogDeg: number; sogKts: number } {
  const hdgRad = params.headingTrueDeg * DEG_TO_RAD;
  const setRad = params.currentSetDeg * DEG_TO_RAD;

  // North = cos, East = sin
  const vn =
    params.bspKts * Math.cos(hdgRad) +
    params.currentDriftKts * Math.cos(setRad);
  const ve =
    params.bspKts * Math.sin(hdgRad) +
    params.currentDriftKts * Math.sin(setRad);

  const sogKts = Math.hypot(vn, ve);
  const cogDeg = sogKts < 1e-6 ? params.headingTrueDeg : normalizeAngle(Math.atan2(ve, vn) * RAD_TO_DEG);
  return { cogDeg, sogKts };
}

/**
 * Ray-casting point-in-polygon check for land avoidance and restricted zones.
 */
export function isPointInPolygon(point: LatLon, polygon: LatLon[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lon;
    const yi = polygon[i].lat;
    const xj = polygon[j].lon;
    const yj = polygon[j].lat;

    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Calculates Closest Point of Approach (CPA in nm) and Time to CPA (TCPA in minutes)
 * between own vessel and an AIS target using flat-earth local tangent projection.
 */
export function calculateCpaTcpa(
  own: { position: LatLon; cog: number; sog: number },
  target: Pick<AISTarget, 'position' | 'cog' | 'sog'>
): { cpaNm: number; tcpaMin: number; currentRangeNm: number } {
  const meanLatRad = ((own.position.lat + target.position.lat) / 2) * DEG_TO_RAD;
  const dxNm = (target.position.lon - own.position.lon) * 60 * Math.cos(meanLatRad);
  const dyNm = (target.position.lat - own.position.lat) * 60;
  const currentRangeNm = Math.hypot(dxNm, dyNm);

  const ownCogRad = own.cog * DEG_TO_RAD;
  const tgtCogRad = target.cog * DEG_TO_RAD;

  // Relative velocity of target with respect to own boat (knots = nm/hr)
  const rvx = target.sog * Math.sin(tgtCogRad) - own.sog * Math.sin(ownCogRad);
  const rvy = target.sog * Math.cos(tgtCogRad) - own.sog * Math.cos(ownCogRad);
  const rvSq = rvx * rvx + rvy * rvy;

  if (rvSq < 1e-6) {
    return { cpaNm: currentRangeNm, tcpaMin: 0, currentRangeNm };
  }

  const tcpaHours = -(dxNm * rvx + dyNm * rvy) / rvSq;
  if (tcpaHours <= 0) {
    return { cpaNm: currentRangeNm, tcpaMin: tcpaHours * 60, currentRangeNm };
  }

  const cpaX = dxNm + rvx * tcpaHours;
  const cpaY = dyNm + rvy * tcpaHours;
  return {
    cpaNm: Math.hypot(cpaX, cpaY),
    tcpaMin: tcpaHours * 60,
    currentRangeNm,
  };
}

export function formatLatLon(pos: LatLon | null): string {
  if (!pos) return 'No GPS Fix';
  const latHemi = pos.lat >= 0 ? 'N' : 'S';
  const lonHemi = pos.lon >= 0 ? 'E' : 'W';
  const absLat = Math.abs(pos.lat);
  const absLon = Math.abs(pos.lon);
  const latDeg = Math.floor(absLat);
  const latMin = ((absLat - latDeg) * 60).toFixed(3).padStart(6, '0');
  const lonDeg = Math.floor(absLon);
  const lonMin = ((absLon - lonDeg) * 60).toFixed(3).padStart(6, '0');
  return `${String(latDeg).padStart(2, '0')}°${latMin}'${latHemi}  ${String(lonDeg).padStart(3, '0')}°${lonMin}'${lonHemi}`;
}
