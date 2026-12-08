import {
  NM_TO_METERS,
  bearingDeg,
  destinationPoint,
  distanceNm,
  normalizeAngle,
  signedAngleDiff,
} from './navigation';
import { getOptimalVmg, interpolatePolarSpeed } from './polar';
import type {
  BoatTelemetry,
  LatLon,
  PolarTable,
  StartLineAnalysis,
  StartLineState,
} from '../types/marine';

export function analyzeStartLine(
  line: StartLineState,
  boat: BoatTelemetry
): StartLineAnalysis | null {
  if (!line.pinEnd || !line.committeeBoat || !boat.position || boat.twd === null) {
    return null;
  }

  const lineLengthNm = distanceNm(line.pinEnd, line.committeeBoat);
  const lineLengthM = lineLengthNm * NM_TO_METERS;
  const lineBearingDeg = bearingDeg(line.pinEnd, line.committeeBoat);

  const squareWindDeg = normalizeAngle(lineBearingDeg - 90);
  const windDelta = signedAngleDiff(boat.twd, squareWindDeg);

  const biasDeg = Math.abs(windDelta);
  const biasMeters = lineLengthM * Math.sin((biasDeg * Math.PI) / 180);
  const biasBoatLengths = line.boatLengthM > 0 ? biasMeters / line.boatLengthM : 0;

  let favoredEnd: StartLineAnalysis['favoredEnd'] = 'Square';
  if (biasDeg >= 2.0) {
    favoredEnd = windDelta > 0 ? 'Committee (Starboard)' : 'Pin (Port)';
  }

  const meanLatRad = ((line.pinEnd.lat + line.committeeBoat.lat) / 2) * (Math.PI / 180);
  const px = (line.committeeBoat.lon - line.pinEnd.lon) * 60 * NM_TO_METERS * Math.cos(meanLatRad);
  const py = (line.committeeBoat.lat - line.pinEnd.lat) * 60 * NM_TO_METERS;
  const bx = (boat.position.lon - line.pinEnd.lon) * 60 * NM_TO_METERS * Math.cos(meanLatRad);
  const by = (boat.position.lat - line.pinEnd.lat) * 60 * NM_TO_METERS;

  const lineLen = Math.hypot(px, py) || 1;
  const cross = (px * by - py * bx) / lineLen;
  const distanceToLineM = -cross;

  const sog = boat.sog ?? 0;
  const cog = boat.cog ?? boat.headingTrue ?? squareWindDeg;
  const cogRad = cog * (Math.PI / 180);
  const normalRad = squareWindDeg * (Math.PI / 180);
  const vPerpKts = Math.max(0.5, sog * Math.cos(cogRad - normalRad));
  const vPerpMs = (vPerpKts * NM_TO_METERS) / 3600;

  const timeToLineSec = distanceToLineM / vPerpMs;
  const timeToBurnSec = line.countdownSeconds - timeToLineSec;

  return {
    lineLengthM,
    lineLengthNm,
    lineBearingDeg,
    favoredEnd,
    biasDeg,
    biasMeters,
    biasBoatLengths,
    distanceToLineM,
    timeToLineSec,
    timeToBurnSec,
    approachSpeedKts: vPerpKts,
  };
}

export interface LaylineSolution {
  markName: string;
  markPosition: LatLon;
  portLaylineBearingFromMark: number;
  starboardLaylineBearingFromMark: number;
  portLaylineOrigin: LatLon;
  starboardLaylineOrigin: LatLon;
  targetTwa: number;
  targetBsp: number;
  targetVmg: number;
  distanceToMarkNm: number;
  bearingToMarkDeg: number;
  etaMinutes: number;
  isUpwind: boolean;
}

export function calculateLaylines(params: {
  boat: BoatTelemetry;
  markPosition: LatLon;
  markName: string;
  polar: PolarTable;
  currentAdjusted?: boolean;
}): LaylineSolution | null {
  const { boat, markPosition, markName, polar, currentAdjusted = true } = params;
  if (!boat.position || boat.twd === null || boat.tws === null) return null;

  const bearingToMarkDeg = bearingDeg(boat.position, markPosition);
  const distanceToMarkNm = distanceNm(boat.position, markPosition);
  const angleToWind = Math.abs(signedAngleDiff(bearingToMarkDeg, boat.twd));
  const isUpwind = angleToWind <= 90;

  const targets = getOptimalVmg(polar, boat.tws);
  const targetTwa = isUpwind ? targets.upwindTwa : targets.downwindTwa;
  const targetBsp = isUpwind ? targets.upwindBsp : targets.downwindBsp;
  const targetVmg = isUpwind ? targets.upwindVmg : targets.downwindVmg;

  const stbdHeadingToMark = isUpwind
    ? normalizeAngle(boat.twd - targetTwa)
    : normalizeAngle(boat.twd - (180 - targetTwa));
  const portHeadingToMark = isUpwind
    ? normalizeAngle(boat.twd + targetTwa)
    : normalizeAngle(boat.twd + (180 - targetTwa));

  let stbdFromMark = normalizeAngle(stbdHeadingToMark + 180);
  let portFromMark = normalizeAngle(portHeadingToMark + 180);

  const curDrift = boat.currentDriftKts ?? 0;
  const curSet = boat.currentSetDeg ?? 0;
  if (currentAdjusted && curDrift > 0.05) {
    const driftShiftDeg =
      (Math.atan2(curDrift, Math.max(2, targetBsp)) * 180) / Math.PI;
    const relSetStbd = signedAngleDiff(curSet, stbdHeadingToMark);
    const relSetPort = signedAngleDiff(curSet, portHeadingToMark);
    stbdFromMark = normalizeAngle(
      stbdFromMark + Math.sign(Math.sin((relSetStbd * Math.PI) / 180)) * driftShiftDeg
    );
    portFromMark = normalizeAngle(
      portFromMark + Math.sign(Math.sin((relSetPort * Math.PI) / 180)) * driftShiftDeg
    );
  }

  const rayLenNm = Math.max(1.5, distanceToMarkNm * 1.4);
  const starboardLaylineOrigin = destinationPoint(markPosition, stbdFromMark, rayLenNm);
  const portLaylineOrigin = destinationPoint(markPosition, portFromMark, rayLenNm);

  const etaMinutes =
    targetVmg > 0.2
      ? ((distanceToMarkNm * Math.max(0.25, Math.abs(Math.cos((angleToWind * Math.PI) / 180)))) /
          targetVmg) *
        60
      : 0;

  return {
    markName,
    markPosition,
    portLaylineBearingFromMark: portFromMark,
    starboardLaylineBearingFromMark: stbdFromMark,
    portLaylineOrigin,
    starboardLaylineOrigin,
    targetTwa,
    targetBsp,
    targetVmg,
    distanceToMarkNm,
    bearingToMarkDeg,
    etaMinutes,
    isUpwind,
  };
}

export interface WhatIfResult {
  optionA: {
    label: string;
    projectedGainMeters: number;
    etaMarkMin: number;
    finalDistanceNm: number;
    twaDeg: number;
    bspKts: number;
    vmgKts: number;
  };
  optionB: {
    label: string;
    projectedGainMeters: number;
    etaMarkMin: number;
    finalDistanceNm: number;
    twaDeg: number;
    bspKts: number;
    vmgKts: number;
  };
  recommended: 'A' | 'B';
  summary: string;
}

export function simulateTackDecision(params: {
  boat: BoatTelemetry;
  mark: LatLon;
  polar: PolarTable;
  windShiftDeg: number;
  currentDeltaKts: number;
  delayMinutes: number;
}): WhatIfResult | null {
  const { boat, mark, polar, windShiftDeg, currentDeltaKts, delayMinutes } = params;
  if (!boat.position || boat.twd === null || boat.tws === null) return null;

  const distToMark = distanceNm(boat.position, mark);
  const shiftedTwd = normalizeAngle(boat.twd + windShiftDeg);
  const targets = getOptimalVmg(polar, boat.tws);

  const currentTackSign = (boat.twa ?? 40) >= 0 ? 1 : -1;
  const oppositeTackSign = -currentTackSign;

  const bspA = interpolatePolarSpeed(polar, boat.tws, oppositeTackSign * targets.upwindTwa);
  const vmgA = Math.max(0.5, bspA * Math.cos((targets.upwindTwa * Math.PI) / 180) + currentDeltaKts * 0.4);
  const tackLossNm = (bspA / 3600) * 6;
  const etaA = ((distToMark + tackLossNm) / vmgA) * 60;

  const hdgB = normalizeAngle(boat.twd - currentTackSign * targets.upwindTwa);
  const bspB = interpolatePolarSpeed(polar, boat.tws, currentTackSign * targets.upwindTwa);
  const delayHr = delayMinutes / 60;
  const posAfterHold = destinationPoint(boat.position, hdgB, bspB * delayHr);
  const remDistB = distanceNm(posAfterHold, mark);
  const vmgBAfter = Math.max(0.5, bspA * Math.cos((targets.upwindTwa * Math.PI) / 180) + currentDeltaKts * 0.4);
  const etaB = delayMinutes + ((remDistB + tackLossNm) / vmgBAfter) * 60;

  const deltaMin = etaB - etaA;
  const avgSpeedMs = (vmgA * NM_TO_METERS) / 60;
  const gainMeters = Math.abs(deltaMin * avgSpeedMs);
  const recommended = deltaMin >= 0 ? 'A' : 'B';

  return {
    optionA: {
      label: 'Tack Immediately',
      projectedGainMeters: recommended === 'A' ? gainMeters : -gainMeters,
      etaMarkMin: etaA,
      finalDistanceNm: distToMark + tackLossNm,
      twaDeg: oppositeTackSign * targets.upwindTwa,
      bspKts: bspA,
      vmgKts: vmgA,
    },
    optionB: {
      label: `Hold ${delayMinutes} min, then Tack`,
      projectedGainMeters: recommended === 'B' ? gainMeters : -gainMeters,
      etaMarkMin: etaB,
      finalDistanceNm: remDistB + bspB * delayHr,
      twaDeg: currentTackSign * targets.upwindTwa,
      bspKts: bspB,
      vmgKts: vmgBAfter,
    },
    recommended,
    summary:
      recommended === 'A'
        ? `Tacking now gains ~${gainMeters.toFixed(0)} m (${Math.abs(deltaMin).toFixed(1)} min) under a ${windShiftDeg >= 0 ? '+' : ''}${windShiftDeg}° shift.`
        : `Holding ${delayMinutes} min gains ~${gainMeters.toFixed(0)} m (${Math.abs(deltaMin).toFixed(1)} min) before tacking.`,
  };
}
