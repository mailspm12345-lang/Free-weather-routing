import type { PolarTable } from '../types/marine';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function findBracket(arr: number[], value: number): [number, number, number] {
  if (arr.length === 0) return [0, 0, 0];
  if (value <= arr[0]) return [0, 0, 0];
  if (value >= arr[arr.length - 1]) {
    const last = arr.length - 1;
    return [last, last, 0];
  }
  for (let i = 0; i < arr.length - 1; i++) {
    if (value >= arr[i] && value <= arr[i + 1]) {
      const span = arr[i + 1] - arr[i];
      const t = span > 0 ? (value - arr[i]) / span : 0;
      return [i, i + 1, t];
    }
  }
  return [0, 0, 0];
}

/**
 * Bilinear interpolation of boat speed (knots) from a polar table for any TWS and signed TWA.
 * Applies port/starboard asymmetry, sea state degradation, and crew weight factor.
 */
export function interpolatePolarSpeed(
  polar: PolarTable,
  twsKts: number,
  twaDegSigned: number
): number {
  const absTwa = Math.min(180, Math.abs(twaDegSigned));
  const clampedTws = Math.max(0, twsKts);

  const [r0, r1, tr] = findBracket(polar.twaRows, absTwa);
  const [c0, c1, tc] = findBracket(polar.twsColumns, clampedTws);

  const v00 = polar.speeds[r0]?.[c0] ?? 0;
  const v01 = polar.speeds[r0]?.[c1] ?? v00;
  const v10 = polar.speeds[r1]?.[c0] ?? v00;
  const v11 = polar.speeds[r1]?.[c1] ?? v00;

  const top = lerp(v00, v01, tc);
  const bottom = lerp(v10, v11, tc);
  let baseSpeed = lerp(top, bottom, tr);

  // Scale linearly down below minimum TWS band
  if (clampedTws < (polar.twsColumns[0] ?? 4) && (polar.twsColumns[0] ?? 4) > 0) {
    baseSpeed *= clampedTws / polar.twsColumns[0];
  }

  // No-go zone roll-off below minimum polar TWA (head-to-wind stalling)
  const minTwa = polar.twaRows[0] ?? 36;
  if (absTwa < minTwa) {
    const deadZone = Math.min(22, minTwa * 0.6);
    if (absTwa <= deadZone) {
      baseSpeed = 0;
    } else {
      baseSpeed *= (absTwa - deadZone) / (minTwa - deadZone);
    }
  }

  // Port tack asymmetry adjustment (negative TWA = port tack)
  if (twaDegSigned < 0 && polar.portAsymmetryPct !== 0) {
    baseSpeed *= 1 + polar.portAsymmetryPct / 100;
  }

  baseSpeed *= polar.seaStateFactor * polar.crewWeightFactor;
  return Math.max(0, baseSpeed);
}

export interface OptimalVmgTargets {
  upwindTwa: number;
  upwindBsp: number;
  upwindVmg: number;
  downwindTwa: number;
  downwindBsp: number;
  downwindVmg: number;
}

/**
 * Scans 25°..85° upwind and 100°..180° downwind in 0.5° steps to determine
 * maximum VMG angles and target boat speeds for a given TWS.
 */
export function getOptimalVmg(polar: PolarTable, twsKts: number): OptimalVmgTargets {
  let bestUpTwa = 42;
  let bestUpBsp = 0;
  let bestUpVmg = -1;

  for (let twa = 28; twa <= 80; twa += 0.5) {
    const bsp = interpolatePolarSpeed(polar, twsKts, twa);
    const vmg = bsp * Math.cos((twa * Math.PI) / 180);
    if (vmg > bestUpVmg) {
      bestUpVmg = vmg;
      bestUpTwa = twa;
      bestUpBsp = bsp;
    }
  }

  let bestDownTwa = 150;
  let bestDownBsp = 0;
  let bestDownVmg = -1;

  for (let twa = 105; twa <= 180; twa += 0.5) {
    const bsp = interpolatePolarSpeed(polar, twsKts, twa);
    const vmg = Math.abs(bsp * Math.cos((twa * Math.PI) / 180));
    if (vmg > bestDownVmg) {
      bestDownVmg = vmg;
      bestDownTwa = twa;
      bestDownBsp = bsp;
    }
  }

  return {
    upwindTwa: bestUpTwa,
    upwindBsp: bestUpBsp,
    upwindVmg: bestUpVmg,
    downwindTwa: bestDownTwa,
    downwindBsp: bestDownBsp,
    downwindVmg: bestDownVmg,
  };
}

/**
 * Parses standard Expedition / ORC CSV polar text (`twa/tws;6;8;10...` or tab/comma separated).
 */
export function parsePolarText(
  text: string,
  meta: { boatName?: string; boatClass?: string; sailConfig?: string } = {}
): PolarTable {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('!') && !l.startsWith('#'));

  if (lines.length < 2) {
    throw new Error('Polar file must contain a TWS header row and at least one TWA row.');
  }

  const splitRow = (line: string) =>
    line
      .split(/[;\t,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

  const headerParts = splitRow(lines[0]);
  const twsColumns = headerParts.slice(1).map((v) => Number(v));
  if (twsColumns.length === 0 || twsColumns.some((n) => Number.isNaN(n))) {
    throw new Error('Invalid TWS column headers in polar file.');
  }

  const twaRows: number[] = [];
  const speeds: number[][] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;
    const twa = Number(cols[0]);
    if (Number.isNaN(twa)) continue;
    const rowSpeeds = twsColumns.map((_, idx) => {
      const val = Number(cols[idx + 1] ?? 0);
      return Number.isNaN(val) ? 0 : val;
    });
    twaRows.push(twa);
    speeds.push(rowSpeeds);
  }

  if (twaRows.length === 0) {
    throw new Error('No valid TWA speed rows found in polar file.');
  }

  return {
    id: `polar-${Date.now()}`,
    boatName: meta.boatName || 'Imported Yacht',
    boatClass: meta.boatClass || 'Custom Polar',
    sailConfig: meta.sailConfig || 'Standard Inventory',
    twsColumns,
    twaRows,
    speeds,
    portAsymmetryPct: 0,
    seaStateFactor: 1.0,
    crewWeightFactor: 1.0,
  };
}

export function serializePolarText(polar: PolarTable): string {
  const header = ['twa\\tws', ...polar.twsColumns.map((c) => c.toString())].join(';');
  const rows = polar.twaRows.map((twa, rIdx) => {
    const vals = polar.speeds[rIdx].map((s) => s.toFixed(2));
    return [twa.toString(), ...vals].join(';');
  });
  return [header, ...rows].join('\n');
}

export function createEmptyPolar(meta: {
  boatName?: string;
  boatClass?: string;
  sailConfig?: string;
} = {}): PolarTable {
  const twsColumns = [6, 8, 10, 12, 14, 16, 20, 24];
  const twaRows = [36, 42, 52, 60, 75, 90, 110, 120, 135, 150, 165, 180];
  return {
    id: `polar-${Date.now()}`,
    boatName: meta.boatName || 'My Vessel',
    boatClass: meta.boatClass || 'Custom',
    sailConfig: meta.sailConfig || 'Default Sail Plan',
    twsColumns,
    twaRows,
    speeds: twaRows.map(() => twsColumns.map(() => 0)),
    portAsymmetryPct: 0,
    seaStateFactor: 1.0,
    crewWeightFactor: 1.0,
  };
}

