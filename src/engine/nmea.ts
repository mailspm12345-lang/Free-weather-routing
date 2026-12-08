export interface ParsedNmeaData {
  sentenceType: string;
  checksumValid: boolean;
  lat?: number;
  lon?: number;
  sogKts?: number;
  cogDeg?: number;
  headingTrueDeg?: number;
  bspKts?: number;
  awaDeg?: number;
  awsKts?: number;
  twaDeg?: number;
  twsKts?: number;
  depthMeters?: number;
  waterTempC?: number;
}

export function verifyNmeaChecksum(sentence: string): boolean {
  const trimmed = sentence.trim();
  const starIdx = trimmed.indexOf('*');
  if (starIdx === -1) return true; // Checksum optional in some streams
  const startIdx = trimmed.startsWith('$') || trimmed.startsWith('!') ? 1 : 0;
  const body = trimmed.slice(startIdx, starIdx);
  const expectedHex = trimmed.slice(starIdx + 1, starIdx + 3).toUpperCase();
  let xor = 0;
  for (let i = 0; i < body.length; i++) {
    xor ^= body.charCodeAt(i);
  }
  const actualHex = xor.toString(16).toUpperCase().padStart(2, '0');
  return actualHex === expectedHex;
}

function parseNmeaCoord(coordStr: string, hemi: string): number | undefined {
  if (!coordStr || !hemi) return undefined;
  const val = Number(coordStr);
  if (Number.isNaN(val)) return undefined;
  const degrees = Math.floor(val / 100);
  const minutes = val - degrees * 100;
  let decimal = degrees + minutes / 60;
  if (hemi === 'S' || hemi === 'W') decimal = -decimal;
  return decimal;
}

/**
 * Parses common marine NMEA 0183 sentences:
 * - MWV: Wind Speed and Angle (Relative or Theoretical)
 * - VHW: Water speed and heading
 * - RMC: Recommended Minimum Navigation Information (GPS lat/lon/SOG/COG)
 * - DBT / DPT: Depth below transducer
 * - HDT: Heading True
 * - MTW: Mean Temperature of Water
 */
export function parseNmeaSentence(raw: string): ParsedNmeaData | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('$') && !trimmed.startsWith('!')) return null;

  const checksumValid = verifyNmeaChecksum(trimmed);
  const body = trimmed.includes('*') ? trimmed.slice(1, trimmed.indexOf('*')) : trimmed.slice(1);
  const fields = body.split(',');
  const talkerFormatter = fields[0] ?? '';
  const sentenceType = talkerFormatter.slice(2);

  if (sentenceType === 'MWV') {
    const angle = Number(fields[1]);
    const ref = fields[2]; // R = relative (apparent), T = theoretical (true)
    const speedRaw = Number(fields[3]);
    const unit = fields[4]; // N = knots, M = m/s, K = km/h
    const status = fields[5];
    if (status === 'V' || Number.isNaN(angle) || Number.isNaN(speedRaw)) return null;

    let speedKts = speedRaw;
    if (unit === 'M') speedKts = speedRaw * 1.94384;
    else if (unit === 'K') speedKts = speedRaw * 0.539957;

    const signedAngle = angle > 180 ? angle - 360 : angle;
    return {
      sentenceType: 'MWV',
      checksumValid,
      ...(ref === 'R'
        ? { awaDeg: signedAngle, awsKts: speedKts }
        : { twaDeg: signedAngle, twsKts: speedKts }),
    };
  }

  if (sentenceType === 'VHW') {
    const headingTrue = Number(fields[1]);
    const bspKts = Number(fields[5]);
    return {
      sentenceType: 'VHW',
      checksumValid,
      headingTrueDeg: Number.isNaN(headingTrue) ? undefined : headingTrue,
      bspKts: Number.isNaN(bspKts) ? undefined : bspKts,
    };
  }

  if (sentenceType === 'RMC') {
    const status = fields[2];
    if (status !== 'A') return { sentenceType: 'RMC', checksumValid };
    const lat = parseNmeaCoord(fields[3], fields[4]);
    const lon = parseNmeaCoord(fields[5], fields[6]);
    const sogKts = Number(fields[7]);
    const cogDeg = Number(fields[8]);
    return {
      sentenceType: 'RMC',
      checksumValid,
      lat,
      lon,
      sogKts: Number.isNaN(sogKts) ? undefined : sogKts,
      cogDeg: Number.isNaN(cogDeg) ? undefined : cogDeg,
    };
  }

  if (sentenceType === 'DBT') {
    const depthMeters = Number(fields[3]);
    return {
      sentenceType: 'DBT',
      checksumValid,
      depthMeters: Number.isNaN(depthMeters) ? undefined : depthMeters,
    };
  }

  if (sentenceType === 'DPT') {
    const depth = Number(fields[1]);
    const offset = Number(fields[2] || 0);
    return {
      sentenceType: 'DPT',
      checksumValid,
      depthMeters: Number.isNaN(depth) ? undefined : depth + (Number.isNaN(offset) ? 0 : offset),
    };
  }

  if (sentenceType === 'HDT') {
    const heading = Number(fields[1]);
    return {
      sentenceType: 'HDT',
      checksumValid,
      headingTrueDeg: Number.isNaN(heading) ? undefined : heading,
    };
  }

  if (sentenceType === 'MTW') {
    const temp = Number(fields[1]);
    return {
      sentenceType: 'MTW',
      checksumValid,
      waterTempC: Number.isNaN(temp) ? undefined : temp,
    };
  }

  return { sentenceType: sentenceType || 'UNKNOWN', checksumValid };
}
