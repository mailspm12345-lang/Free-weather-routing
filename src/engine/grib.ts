import { normalizeAngle } from './navigation';
import { decodeCcsdsAecGrid } from './aec';
import { decodeJpeg2000Grid } from './jpx16';
import type { WeatherModelId, WeatherRecord } from '../types/marine';

const MS_TO_KTS = 1.9438444924406;

export type GribFieldKey =
  | 'ugrd'
  | 'vgrd'
  | 'wdir'
  | 'wind'
  | 'gust'
  | 'prmsl'
  | 'tmp'
  | 'prate'
  | 'apcp'
  | 'tcdc'
  | 'htsgw'
  | 'wvdir'
  | 'wvper'
  | 'uogrd'
  | 'vogrd'
  | 'dirc'
  | 'spc'
  | 'wtmp';

export interface GribDecodeSummary {
  fileName: string;
  sizeBytes: number;
  editions: number[];
  modelsDetected: WeatherModelId[];
  messageCount: number;
  decodedFieldCount: number;
  skippedMessages: number;
  variables: string[];
  forecastHours: number[];
  gridDimensions: string;
  bounds: {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
  } | null;
  referenceTimeIso: string | null;
  recordCount: number;
  warnings: string[];
}

export interface GribDecodeOutput {
  records: WeatherRecord[];
  summary: GribDecodeSummary;
}

interface DecodedGridField {
  edition: 1 | 2;
  modelId: WeatherModelId;
  hourOffset: number;
  referenceTimeIso: string | null;
  field: GribFieldKey;
  rawName: string;
  levelPriority: number;
  ni: number;
  nj: number;
  lats: Float64Array;
  lons: Float64Array;
  values: Float64Array;
}

interface Grib2GridDef {
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  la2: number;
  lo2: number;
  di: number;
  dj: number;
  scanningMode: number;
}

function u16(b: Uint8Array, off: number): number {
  return ((b[off] << 8) | b[off + 1]) >>> 0;
}

function u24(b: Uint8Array, off: number): number {
  return ((b[off] << 16) | (b[off + 1] << 8) | b[off + 2]) >>> 0;
}

function u32(b: Uint8Array, off: number): number {
  return (
    ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>>
    0
  );
}

function i32(b: Uint8Array, off: number): number {
  return (b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3];
}

function u64(b: Uint8Array, off: number): number {
  return u32(b, off) * 4294967296 + u32(b, off + 4);
}

function f32BE(b: Uint8Array, off: number): number {
  const view = new DataView(b.buffer, b.byteOffset + off, 4);
  return view.getFloat32(0, false);
}

function f64BE(b: Uint8Array, off: number): number {
  const view = new DataView(b.buffer, b.byteOffset + off, 8);
  return view.getFloat64(0, false);
}

function readSignMag16(b: Uint8Array, off: number): number {
  const raw = u16(b, off);
  return raw & 0x8000 ? -(raw & 0x7fff) : raw;
}

function readSignMag24(b: Uint8Array, off: number): number {
  const raw = u24(b, off);
  return raw & 0x800000 ? -(raw & 0x7fffff) : raw;
}

function readSignMag32(b: Uint8Array, off: number): number {
  const raw = u32(b, off);
  return raw & 0x80000000 ? -(raw & 0x7fffffff) : raw;
}

/**
 * WMO GRIB2 Sec 3 uses bit-31 sign-magnitude for lat/lon microdegrees, while some
 * encoders emit 2's complement int32. Because |coord| <= 360_000_000, picking whichever
 * signed interpretation sits in range handles both unambiguously.
 */
function readGrib2CoordMicrodeg(b: Uint8Array, off: number): number {
  const sm = readSignMag32(b, off);
  if (Math.abs(sm) <= 360_000_000) return sm / 1_000_000;
  const tc = i32(b, off);
  return tc / 1_000_000;
}

/**
 * IBM System/360 32-bit floating point (used for GRIB1 Section 4 Reference Value R).
 */
export function readIbmFloat32(b: Uint8Array, off: number): number {
  const raw = u32(b, off);
  if (raw === 0) return 0;
  const sign = raw & 0x80000000 ? -1 : 1;
  const exp = (raw >>> 24) & 0x7f;
  const mantissa = raw & 0x00ffffff;
  if (mantissa === 0) return 0;
  return sign * (mantissa / 16777216) * Math.pow(16, exp - 64);
}

class BitReader {
  private bitPos = 0;
  private readonly totalBits: number;

  constructor(private readonly data: Uint8Array, byteOffset = 0, byteLength?: number) {
    this.bitPos = byteOffset * 8;
    const endByte = byteLength !== undefined ? byteOffset + byteLength : data.length;
    this.totalBits = Math.min(data.length, endByte) * 8;
  }

  readBits(n: number): number {
    if (n <= 0) return 0;
    let val = 0;
    for (let i = 0; i < n; i++) {
      if (this.bitPos >= this.totalBits) {
        val *= 2;
        this.bitPos++;
        continue;
      }
      const byteIdx = this.bitPos >>> 3;
      const bitIdx = 7 - (this.bitPos & 7);
      const bit = (this.data[byteIdx] >>> bitIdx) & 1;
      val = val * 2 + bit;
      this.bitPos++;
    }
    return val;
  }

  readSignMagBits(n: number): number {
    if (n <= 0) return 0;
    const raw = this.readBits(n);
    if (n === 1) return raw === 1 ? -0 : 0;
    const signMask = Math.pow(2, n - 1);
    if (raw >= signMask) {
      return -(raw - signMask);
    }
    return raw;
  }

  alignToByte(): void {
    const rem = this.bitPos & 7;
    if (rem !== 0) {
      this.bitPos += 8 - rem;
    }
  }
}

function centerToModelId(centerId: number, fallback: WeatherModelId): WeatherModelId {
  if (centerId === 98) return 'ECMWF';
  if (centerId === 7 || centerId === 8 || centerId === 9) return 'GFS';
  if (centerId === 78) return 'ICON';
  return fallback;
}

function forecastUnitMultiplierHours(unit: number): number {
  switch (unit) {
    case 0:
      return 1 / 60; // Minute
    case 1:
      return 1; // Hour
    case 2:
      return 24; // Day
    case 3:
      return 720; // Month
    case 10:
      return 3; // 3 Hours
    case 11:
      return 6; // 6 Hours
    case 12:
      return 12; // 12 Hours
    case 13:
      return 1 / 3600; // Second
    default:
      return 1;
  }
}

export function normalizeLon180(lon: number): number {
  let l = ((lon + 180) % 360 + 360) % 360 - 180;
  if (l === -180 && lon > 0) l = 180;
  return l;
}

function buildLatLonCoordinates(def: Grib2GridDef): {
  lats: Float64Array;
  lons: Float64Array;
} {
  const { ni, nj, la1, lo1, la2, lo2, scanningMode } = def;
  const total = ni * nj;
  const lats = new Float64Array(total);
  const lons = new Float64Array(total);

  const iNeg = (scanningMode & 0x80) !== 0;
  const jPos = (scanningMode & 0x40) !== 0;
  const jConsecutive = (scanningMode & 0x20) !== 0;
  const alternatingRows = (scanningMode & 0x10) !== 0;

  let di = def.di;
  let dj = def.dj;
  if (!Number.isFinite(di) || di <= 0) {
    const rawSpan = lo2 - lo1;
    const span = iNeg ? (rawSpan <= 0 ? Math.abs(rawSpan) : 360 - rawSpan) : (rawSpan >= 0 ? rawSpan : 360 + rawSpan);
    di = ni > 1 ? span / (ni - 1) : 0;
  }
  if (!Number.isFinite(dj) || dj <= 0) {
    dj = nj > 1 ? Math.abs(la2 - la1) / (nj - 1) : 0;
  }

  const dLon = iNeg ? -di : di;
  const dLat = jPos ? dj : -dj;

  for (let idx = 0; idx < total; idx++) {
    let i: number;
    let j: number;
    if (!jConsecutive) {
      j = Math.floor(idx / ni);
      i = idx % ni;
      if (alternatingRows && (j & 1) === 1) {
        i = ni - 1 - i;
      }
    } else {
      i = Math.floor(idx / nj);
      j = idx % nj;
    }
    lats[idx] = Math.max(-90, Math.min(90, la1 + j * dLat));
    lons[idx] = normalizeLon180(lo1 + i * dLon);
  }
  return { lats, lons };
}

function mapGrib1Param(
  paramCode: number,
  levelType: number,
  levelVal: number
): { field: GribFieldKey; rawName: string; levelPriority: number } | null {
  // Lower priority number = preferred surface/marine level
  const isWindSurface =
    (levelType === 105 && (levelVal === 10 || levelVal === 0)) ||
    levelType === 1 ||
    levelType === 102;
  const windPriority = isWindSurface ? 0 : levelType === 105 ? 1 : 3;

  switch (paramCode) {
    case 33:
      return { field: 'ugrd', rawName: 'UGRD', levelPriority: windPriority };
    case 34:
      return { field: 'vgrd', rawName: 'VGRD', levelPriority: windPriority };
    case 31:
      return { field: 'wdir', rawName: 'WDIR', levelPriority: windPriority };
    case 32:
      return { field: 'wind', rawName: 'WIND', levelPriority: windPriority };
    case 180:
      return { field: 'gust', rawName: 'GUST', levelPriority: 0 };
    case 2:
      return { field: 'prmsl', rawName: 'PRMSL', levelPriority: 0 };
    case 1:
      return { field: 'prmsl', rawName: 'PRES', levelPriority: levelType === 102 ? 0 : 2 };
    case 11:
      return { field: 'tmp', rawName: 'TMP', levelPriority: levelType === 105 ? 0 : 2 };
    case 59:
      return { field: 'prate', rawName: 'PRATE', levelPriority: 0 };
    case 71:
      return { field: 'tcdc', rawName: 'TCDC', levelPriority: 0 };
    case 100:
      return { field: 'htsgw', rawName: 'HTSGW', levelPriority: 0 };
    case 101:
      return { field: 'wvdir', rawName: 'WVDIR', levelPriority: 0 };
    case 102:
      return { field: 'wvper', rawName: 'WVPER', levelPriority: 0 };
    case 49:
      return { field: 'uogrd', rawName: 'UOGRD', levelPriority: 0 };
    case 50:
      return { field: 'vogrd', rawName: 'VOGRD', levelPriority: 0 };
    case 47:
      return { field: 'dirc', rawName: 'DIRC', levelPriority: 0 };
    case 48:
      return { field: 'spc', rawName: 'SPC', levelPriority: 0 };
    case 80:
      return { field: 'wtmp', rawName: 'WTMP', levelPriority: 0 };
    default:
      return null;
  }
}

function mapGrib2Param(
  discipline: number,
  category: number,
  param: number,
  surfaceType: number,
  surfaceVal: number
): { field: GribFieldKey; rawName: string; levelPriority: number } | null {
  const is10m = surfaceType === 103 && Math.abs(surfaceVal - 10) < 0.5;
  const windPriority = is10m ? 0 : surfaceType === 103 || surfaceType === 101 || surfaceType === 1 ? 1 : 3;

  if (discipline === 0) {
    if (category === 2) {
      if (param === 2) return { field: 'ugrd', rawName: 'UGRD', levelPriority: windPriority };
      if (param === 3) return { field: 'vgrd', rawName: 'VGRD', levelPriority: windPriority };
      if (param === 0) return { field: 'wdir', rawName: 'WDIR', levelPriority: windPriority };
      if (param === 1) return { field: 'wind', rawName: 'WIND', levelPriority: windPriority };
      if (param === 22) return { field: 'gust', rawName: 'GUST', levelPriority: 0 };
    }
    if (category === 3) {
      if (param === 1) return { field: 'prmsl', rawName: 'PRMSL', levelPriority: 0 };
      if (param === 0) return { field: 'prmsl', rawName: 'PRES', levelPriority: surfaceType === 101 ? 0 : 2 };
    }
    if (category === 0 && param === 0) {
      return {
        field: 'tmp',
        rawName: 'TMP',
        levelPriority: surfaceType === 103 && Math.abs(surfaceVal - 2) < 0.5 ? 0 : 2,
      };
    }
    if (category === 1 && param === 8) {
      return { field: 'apcp', rawName: 'APCP', levelPriority: 0 };
    }
    if (category === 1 && (param === 7 || param === 52)) {
      return { field: 'prate', rawName: 'PRATE', levelPriority: 0 };
    }
    if (category === 6 && param === 1) {
      return { field: 'tcdc', rawName: 'TCDC', levelPriority: 0 };
    }
  }

  if (discipline === 10) {
    if (category === 0) {
      if (param === 3) return { field: 'htsgw', rawName: 'HTSGW', levelPriority: 0 };
      if (param === 4 || param === 10) return { field: 'wvdir', rawName: 'WVDIR', levelPriority: param === 4 ? 0 : 1 };
      if (param === 5 || param === 11) return { field: 'wvper', rawName: 'WVPER', levelPriority: param === 5 ? 0 : 1 };
    }
    if (category === 1) {
      if (param === 2) return { field: 'uogrd', rawName: 'UOGRD', levelPriority: 0 };
      if (param === 3) return { field: 'vogrd', rawName: 'VOGRD', levelPriority: 0 };
      if (param === 0) return { field: 'dirc', rawName: 'DIRC', levelPriority: 0 };
      if (param === 1) return { field: 'spc', rawName: 'SPC', levelPriority: 0 };
    }
    if ((category === 3 && param === 0) || (category === 4 && param === 18)) {
      return { field: 'wtmp', rawName: 'WTMP', levelPriority: 0 };
    }
  }

  return null;
}

function decodeGrib1Message(
  buf: Uint8Array,
  msgStart: number,
  msgEnd: number,
  fallbackModel: WeatherModelId,
  warnings: string[]
): DecodedGridField | null {
  let pos = msgStart + 8; // Skip Sec 0 (8 bytes)
  if (pos + 28 > msgEnd) return null;

  // Section 1: PDS
  const sec1Len = u24(buf, pos);
  if (pos + sec1Len > msgEnd || sec1Len < 28) return null;
  const centerId = buf[pos + 4];
  const flags = buf[pos + 7];
  const hasGds = (flags & 0x80) !== 0;
  const hasBms = (flags & 0x40) !== 0;
  const paramCode = buf[pos + 8];
  const levelType = buf[pos + 9];
  const levelVal = u16(buf, pos + 10);

  const yy = buf[pos + 12];
  const mm = buf[pos + 13];
  const dd = buf[pos + 14];
  const hh = buf[pos + 15];
  const min = buf[pos + 16];
  const timeUnit = buf[pos + 17];
  const p1 = buf[pos + 18];
  const p2 = buf[pos + 19];
  const timeRange = buf[pos + 20];
  const century = buf[pos + 24] || 21;
  const year = (century - 1) * 100 + yy;
  const referenceTimeIso =
    mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31
      ? new Date(Date.UTC(year, mm - 1, dd, hh, min, 0)).toISOString()
      : null;

  const forecastStep = timeRange === 10 ? (p1 << 8) | p2 : Math.max(p1, p2);
  const hourOffset = Math.round(forecastStep * forecastUnitMultiplierHours(timeUnit));
  const decimalScaleD = readSignMag16(buf, pos + 26);

  pos += sec1Len;

  const paramInfo = mapGrib1Param(paramCode, levelType, levelVal);
  if (!paramInfo) return null;
  if (!hasGds) {
    warnings.push(`GRIB1 message param ${paramCode} omitted Grid Definition Section (GDS).`);
    return null;
  }

  // Section 2: GDS
  const sec2Len = u24(buf, pos);
  if (pos + sec2Len > msgEnd || sec2Len < 32) return null;
  const dataRepType = buf[pos + 5];
  if (dataRepType !== 0 && dataRepType !== 4) {
    warnings.push(`Unsupported GRIB1 grid representation type ${dataRepType}.`);
    return null;
  }

  const ni = u16(buf, pos + 6);
  const nj = u16(buf, pos + 8);
  const la1 = readSignMag24(buf, pos + 10) / 1000;
  const lo1 = readSignMag24(buf, pos + 13) / 1000;
  const la2 = readSignMag24(buf, pos + 17) / 1000;
  const lo2 = readSignMag24(buf, pos + 20) / 1000;
  const rawDi = u16(buf, pos + 23);
  const rawDj = u16(buf, pos + 25);
  const di = rawDi === 0xffff ? 0 : rawDi / 1000;
  const dj = dataRepType === 4 || rawDj === 0xffff ? 0 : rawDj / 1000;
  const scanningMode = buf[pos + 27];
  pos += sec2Len;

  const totalPoints = ni * nj;
  if (totalPoints <= 0 || totalPoints > 4_000_000) return null;

  // Section 3: Optional BMS
  let bitmap: Uint8Array | null = null;
  if (hasBms) {
    const sec3Len = u24(buf, pos);
    if (pos + sec3Len > msgEnd || sec3Len < 6) return null;
    const numericRef = u16(buf, pos + 4);
    if (numericRef === 0) {
      bitmap = buf.subarray(pos + 6, pos + sec3Len);
    }
    pos += sec3Len;
  }

  // Section 4: BDS
  const sec4Len = u24(buf, pos);
  if (pos + sec4Len > msgEnd || sec4Len < 11) return null;
  const bdsFlag = buf[pos + 3];
  const packingComplex = (bdsFlag & 0x40) !== 0;
  if (packingComplex) {
    warnings.push(`Unsupported GRIB1 complex/second-order BDS packing for ${paramInfo.rawName}.`);
    return null;
  }
  const binaryScaleE = readSignMag16(buf, pos + 4);
  const refValueR = readIbmFloat32(buf, pos + 6);
  const nbits = buf[pos + 10];

  const pow2E = Math.pow(2, binaryScaleE);
  const pow10D = Math.pow(10, decimalScaleD);
  const values = new Float64Array(totalPoints);
  const reader = new BitReader(buf, pos + 11, sec4Len - 11);

  for (let i = 0; i < totalPoints; i++) {
    if (bitmap) {
      const byteIdx = i >>> 3;
      const bitMask = 1 << (7 - (i & 7));
      if (byteIdx >= bitmap.length || (bitmap[byteIdx] & bitMask) === 0) {
        values[i] = Number.NaN;
        continue;
      }
    }
    const x = nbits > 0 ? reader.readBits(nbits) : 0;
    values[i] = (refValueR + x * pow2E) / pow10D;
  }

  const { lats, lons } = buildLatLonCoordinates({
    ni,
    nj,
    la1,
    lo1,
    la2,
    lo2,
    di,
    dj,
    scanningMode,
  });

  return {
    edition: 1,
    modelId: centerToModelId(centerId, fallbackModel),
    hourOffset,
    referenceTimeIso,
    field: paramInfo.field,
    rawName: paramInfo.rawName,
    levelPriority: paramInfo.levelPriority,
    ni,
    nj,
    lats,
    lons,
    values,
  };
}

function expandBitmapValues(
  unpacked: Float64Array,
  totalPoints: number,
  bitmap: Uint8Array | null
): Float64Array {
  if (!bitmap) {
    if (unpacked.length === totalPoints) return unpacked;
    const out = new Float64Array(totalPoints);
    out.fill(Number.NaN);
    out.set(unpacked.subarray(0, Math.min(unpacked.length, totalPoints)));
    return out;
  }
  const out = new Float64Array(totalPoints);
  let srcIdx = 0;
  for (let i = 0; i < totalPoints; i++) {
    const byteIdx = i >>> 3;
    const bitMask = 1 << (7 - (i & 7));
    if (byteIdx < bitmap.length && (bitmap[byteIdx] & bitMask) !== 0) {
      out[i] = srcIdx < unpacked.length ? unpacked[srcIdx++] : Number.NaN;
    } else {
      out[i] = Number.NaN;
    }
  }
  return out;
}

function decodeGrib2Template5_2or3(
  sec5: Uint8Array,
  sec7Payload: Uint8Array,
  numPackedPoints: number,
  templateNum: number
): Float64Array {
  const refValueR = f32BE(sec5, 11);
  const binaryScaleE = readSignMag16(sec5, 15);
  const decimalScaleD = readSignMag16(sec5, 17);
  const nbits = sec5[19];

  const missingMgmt = sec5[22];
  // Group packing parameters (1-based octets 32..47 -> 0-based indices 31..46)
  const ng = u32(sec5, 31);
  const refGroupWidth = sec5[35];
  const bitsGroupWidth = sec5[36];
  const refGroupLen = u32(sec5, 37);
  const lenInc = sec5[41];
  const trueLastGroupLen = u32(sec5, 42);
  const bitsScaledGroupLen = sec5[46];

  let sdOrder = 0;
  let sdOctets = 0;
  if (templateNum === 3) {
    sdOrder = sec5[47];
    sdOctets = sec5[48];
  }

  const pow2E = Math.pow(2, binaryScaleE);
  const pow10D = Math.pow(10, decimalScaleD);
  const out = new Float64Array(numPackedPoints);

  if (ng === 0 || numPackedPoints === 0) {
    out.fill((refValueR) / pow10D);
    return out;
  }

  const reader = new BitReader(sec7Payload, 0, sec7Payload.length);

  // Spatial differencing initial values (Template 5.3)
  let g1 = 0;
  let g2 = 0;
  let gMin = 0;
  if (templateNum === 3 && sdOctets > 0) {
    const sdBits = sdOctets * 8;
    g1 = reader.readSignMagBits(sdBits);
    if (sdOrder === 2) {
      g2 = reader.readSignMagBits(sdBits);
    }
    gMin = reader.readSignMagBits(sdBits);
  }

  // 1. Group reference values (NG * nbits, then byte-aligned)
  const groupRefs = new Float64Array(ng);
  if (nbits > 0) {
    for (let g = 0; g < ng; g++) {
      groupRefs[g] = reader.readBits(nbits);
    }
  }
  reader.alignToByte();

  // 2. Group bit widths (NG * bitsGroupWidth, then byte-aligned)
  const groupWidths = new Uint16Array(ng);
  for (let g = 0; g < ng; g++) {
    groupWidths[g] =
      refGroupWidth + (bitsGroupWidth > 0 ? reader.readBits(bitsGroupWidth) : 0);
  }
  reader.alignToByte();

  // 3. Group lengths (NG * bitsScaledGroupLen, then byte-aligned)
  const groupLengths = new Uint32Array(ng);
  for (let g = 0; g < ng; g++) {
    const scaled = bitsScaledGroupLen > 0 ? reader.readBits(bitsScaledGroupLen) : 0;
    groupLengths[g] = refGroupLen + scaled * lenInc;
  }
  groupLengths[ng - 1] = trueLastGroupLen;
  reader.alignToByte();

  // 4. Unpack group data values into integer array X
  const ints = new Float64Array(numPackedPoints);
  const missingMask = new Uint8Array(numPackedPoints);
  let idx = 0;
  const maxRefVal = nbits > 0 ? Math.pow(2, nbits) - 1 : 0;

  for (let g = 0; g < ng && idx < numPackedPoints; g++) {
    const width = groupWidths[g];
    const len = groupLengths[g];
    const gref = groupRefs[g];
    const maxLocal = width > 0 ? Math.pow(2, width) - 1 : 0;

    for (let k = 0; k < len && idx < numPackedPoints; k++) {
      if (width === 0) {
        if (missingMgmt === 1 && nbits > 0 && gref === maxRefVal) {
          missingMask[idx] = 1;
        } else if (missingMgmt === 2 && nbits > 0 && gref >= maxRefVal - 1) {
          missingMask[idx] = 1;
        } else {
          ints[idx] = gref;
        }
      } else {
        const local = reader.readBits(width);
        if (missingMgmt === 1 && local === maxLocal) {
          missingMask[idx] = 1;
        } else if (missingMgmt === 2 && local >= maxLocal - 1) {
          missingMask[idx] = 1;
        } else {
          ints[idx] = gref + local;
        }
      }
      idx++;
    }
  }

  // 5. Undo spatial differencing if Template 5.3
  if (templateNum === 3 && (sdOrder === 1 || sdOrder === 2)) {
    let prev1 = g1;
    let prev2 = g2;
    let nonMissingCount = 0;

    for (let i = 0; i < numPackedPoints; i++) {
      if (missingMask[i]) continue;
      if (nonMissingCount === 0) {
        ints[i] = g1;
        prev1 = g1;
      } else if (sdOrder === 2 && nonMissingCount === 1) {
        ints[i] = g2;
        prev2 = prev1;
        prev1 = g2;
      } else if (sdOrder === 1) {
        const val = ints[i] + gMin + prev1;
        ints[i] = val;
        prev1 = val;
      } else {
        const val = ints[i] + gMin + 2 * prev1 - prev2;
        ints[i] = val;
        prev2 = prev1;
        prev1 = val;
      }
      nonMissingCount++;
    }
  }

  for (let i = 0; i < numPackedPoints; i++) {
    out[i] = missingMask[i] ? Number.NaN : (refValueR + ints[i] * pow2E) / pow10D;
  }

  return out;
}

function decodeGrib2Message(
  buf: Uint8Array,
  msgStart: number,
  msgEnd: number,
  fallbackModel: WeatherModelId,
  warnings: string[]
): DecodedGridField[] {
  const discipline = buf[msgStart + 6];
  const fields: DecodedGridField[] = [];

  let pos = msgStart + 16; // Skip Sec 0 (16 bytes)
  let modelId: WeatherModelId = fallbackModel;
  let referenceTimeIso: string | null = null;
  let activeGrid: Grib2GridDef | null = null;
  let activeParam: { field: GribFieldKey; rawName: string; levelPriority: number } | null = null;
  let activeHourOffset = 0;
  let activeSec5: Uint8Array | null = null;
  let activeBitmap: Uint8Array | null = null;

  while (pos + 5 <= msgEnd) {
    // Check for '7777' trailer
    if (
      buf[pos] === 0x37 &&
      buf[pos + 1] === 0x37 &&
      buf[pos + 2] === 0x37 &&
      buf[pos + 3] === 0x37
    ) {
      break;
    }

    const secLen = u32(buf, pos);
    const secNum = buf[pos + 4];
    if (secLen < 5 || pos + secLen > msgEnd) break;
    const sec = buf.subarray(pos, pos + secLen);
    pos += secLen;

    if (secNum === 1 && secLen >= 21) {
      const centerId = u16(sec, 5);
      modelId = centerToModelId(centerId, fallbackModel);
      const year = u16(sec, 12);
      const month = sec[14];
      const day = sec[15];
      const hour = sec[16];
      const minute = sec[17];
      const second = sec[18];
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        referenceTimeIso = new Date(
          Date.UTC(year, month - 1, day, hour, minute, second)
        ).toISOString();
      }
    } else if (secNum === 3 && secLen >= 14) {
      const gridTemplate = u16(sec, 12);
      if ((gridTemplate === 0 || gridTemplate === 40) && secLen >= 72) {
        const ni = u32(sec, 30);
        const nj = u32(sec, 34);
        const basicAngle = u32(sec, 38);
        const subDiv = u32(sec, 42);
        const ratio =
          basicAngle === 0 || subDiv === 0 || subDiv === 0xffffffff
            ? 1_000_000
            : subDiv / basicAngle;
        const scaleCoord = (off: number) =>
          ratio === 1_000_000
            ? readGrib2CoordMicrodeg(sec, off)
            : readSignMag32(sec, off) / ratio;
        const la1 = scaleCoord(46);
        const lo1 = scaleCoord(50);
        const la2 = scaleCoord(55);
        const lo2 = scaleCoord(59);
        const rawDi = u32(sec, 63);
        const rawDj = u32(sec, 67);
        const di = rawDi === 0xffffffff ? 0 : rawDi / ratio;
        const dj = gridTemplate === 40 || rawDj === 0xffffffff ? 0 : rawDj / ratio;
        const scanningMode = sec[71];
        activeGrid = { ni, nj, la1, lo1, la2, lo2, di, dj, scanningMode };
      } else {
        activeGrid = null;
        warnings.push(`Unsupported GRIB2 Grid Definition Template 3.${gridTemplate}.`);
      }
    } else if (secNum === 4 && secLen >= 11) {
      const prodTemplate = u16(sec, 7);
      const category = sec[9];
      const param = sec[10];
      let timeUnit = 1;
      let forecastStep = 0;
      let surfaceType = 1;
      let surfaceVal = 0;

      if (
        (prodTemplate <= 2 ||
          prodTemplate === 8 ||
          prodTemplate === 9 ||
          prodTemplate === 10 ||
          prodTemplate === 11 ||
          prodTemplate === 12 ||
          prodTemplate === 15) &&
        secLen >= 28
      ) {
        timeUnit = sec[17];
        forecastStep = i32(sec, 18);
        surfaceType = sec[22];
        const scaleFactor = sec[23] & 0x80 ? -(sec[23] & 0x7f) : sec[23];
        const scaledVal = i32(sec, 24);
        surfaceVal = scaledVal * Math.pow(10, -scaleFactor);
      }

      activeHourOffset = Math.max(
        0,
        Math.round(forecastStep * forecastUnitMultiplierHours(timeUnit))
      );
      activeParam = mapGrib2Param(discipline, category, param, surfaceType, surfaceVal);
    } else if (secNum === 5 && secLen >= 11) {
      activeSec5 = sec;
    } else if (secNum === 6 && secLen >= 6) {
      const indicator = sec[5];
      if (indicator === 0) {
        activeBitmap = sec.subarray(6);
      } else if (indicator === 255) {
        activeBitmap = null;
      }
      // indicator === 254 reuses previous activeBitmap
    } else if (secNum === 7 && activeGrid && activeParam && activeSec5) {
      const totalPoints = activeGrid.ni * activeGrid.nj;
      if (totalPoints <= 0 || totalPoints > 4_000_000) continue;

      const numPackedPoints = u32(activeSec5, 5);
      const repTemplate = u16(activeSec5, 9);
      const payload = sec.subarray(5);
      let packedValues: Float64Array | null = null;

      try {
        if (repTemplate === 0 && activeSec5.length >= 20) {
          const refValueR = f32BE(activeSec5, 11);
          const binaryScaleE = readSignMag16(activeSec5, 15);
          const decimalScaleD = readSignMag16(activeSec5, 17);
          const nbits = activeSec5[19];
          const pow2E = Math.pow(2, binaryScaleE);
          const pow10D = Math.pow(10, decimalScaleD);
          packedValues = new Float64Array(numPackedPoints);
          const reader = new BitReader(payload, 0, payload.length);
          for (let i = 0; i < numPackedPoints; i++) {
            const x = nbits > 0 ? reader.readBits(nbits) : 0;
            packedValues[i] = (refValueR + x * pow2E) / pow10D;
          }
        } else if ((repTemplate === 2 || repTemplate === 3) && activeSec5.length >= 47) {
          packedValues = decodeGrib2Template5_2or3(
            activeSec5,
            payload,
            numPackedPoints,
            repTemplate
          );
        } else if (repTemplate === 40 && activeSec5.length >= 20) {
          const refValueR = f32BE(activeSec5, 11);
          const binaryScaleE = readSignMag16(activeSec5, 15);
          const decimalScaleD = readSignMag16(activeSec5, 17);
          const nbits = activeSec5[19];
          const pow2E = Math.pow(2, binaryScaleE);
          const pow10D = Math.pow(10, decimalScaleD);
          if (nbits === 0 || payload.length === 0) {
            packedValues = new Float64Array(numPackedPoints);
            packedValues.fill(refValueR / pow10D);
          } else {
            const decoded = decodeJpeg2000Grid(payload);
            const count = Math.min(numPackedPoints, decoded.values.length);
            packedValues = new Float64Array(numPackedPoints);
            for (let i = 0; i < count; i++) {
              packedValues[i] = (refValueR + decoded.values[i] * pow2E) / pow10D;
            }
          }
        } else if (repTemplate === 42 && activeSec5.length >= 25) {
          const refValueR = f32BE(activeSec5, 11);
          const binaryScaleE = readSignMag16(activeSec5, 15);
          const decimalScaleD = readSignMag16(activeSec5, 17);
          const bitsPerSample = activeSec5[19];
          const ccsdsFlags = activeSec5[21];
          const blockSize = activeSec5[22] || 32;
          const rsi = u16(activeSec5, 23) || 128;
          const pow2E = Math.pow(2, binaryScaleE);
          const pow10D = Math.pow(10, decimalScaleD);

          packedValues = new Float64Array(numPackedPoints);
          if (bitsPerSample === 0 || payload.length === 0 || numPackedPoints === 0) {
            packedValues.fill(refValueR / pow10D);
          } else {
            const unpacked = decodeCcsdsAecGrid({
              payload,
              numSamples: numPackedPoints,
              bitsPerSample,
              blockSize,
              rsi,
              flags: ccsdsFlags,
            });
            for (let i = 0; i < numPackedPoints; i++) {
              packedValues[i] = (refValueR + unpacked[i] * pow2E) / pow10D;
            }
          }
        } else if (repTemplate === 4 && activeSec5.length >= 12) {
          const precision = activeSec5[11];
          packedValues = new Float64Array(numPackedPoints);
          for (let i = 0; i < numPackedPoints; i++) {
            if (precision === 2 && i * 8 + 8 <= payload.length) {
              packedValues[i] = f64BE(payload, i * 8);
            } else if (i * 4 + 4 <= payload.length) {
              packedValues[i] = f32BE(payload, i * 4);
            }
          }
        } else {
          warnings.push(
            `Unsupported GRIB2 Data Representation Template 5.${repTemplate} for ${activeParam.rawName}.`
          );
        }
      } catch (err) {
        warnings.push(
          `Failed decoding ${activeParam.rawName} (5.${repTemplate}): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }

      if (packedValues) {
        const expanded = expandBitmapValues(packedValues, totalPoints, activeBitmap);
        const { lats, lons } = buildLatLonCoordinates(activeGrid);
        fields.push({
          edition: 2,
          modelId,
          hourOffset: activeHourOffset,
          referenceTimeIso,
          field: activeParam.field,
          rawName: activeParam.rawName,
          levelPriority: activeParam.levelPriority,
          ni: activeGrid.ni,
          nj: activeGrid.nj,
          lats,
          lons,
          values: expanded,
        });
      }
    }
  }

  return fields;
}

interface PointAccumulator {
  modelId: WeatherModelId;
  hourOffset: number;
  lat: number;
  lon: number;
  ugrd?: { v: number; prio: number };
  vgrd?: { v: number; prio: number };
  wdir?: { v: number; prio: number };
  wind?: { v: number; prio: number };
  gust?: { v: number; prio: number };
  prmsl?: { v: number; prio: number };
  tmp?: { v: number; prio: number };
  prate?: { v: number; prio: number };
  apcp?: { v: number; prio: number };
  tcdc?: { v: number; prio: number };
  htsgw?: { v: number; prio: number };
  wvdir?: { v: number; prio: number };
  wvper?: { v: number; prio: number };
  uogrd?: { v: number; prio: number };
  vogrd?: { v: number; prio: number };
  dirc?: { v: number; prio: number };
  spc?: { v: number; prio: number };
  wtmp?: { v: number; prio: number };
}

function setIfHigherPriority(
  acc: PointAccumulator,
  key: GribFieldKey,
  val: number,
  prio: number
) {
  if (!Number.isFinite(val)) return;
  const cur = acc[key];
  if (!cur || prio <= cur.prio) {
    acc[key] = { v: val, prio };
  }
}

/**
 * Decodes a binary GRIB1 / GRIB2 file into Tactiq Marine WeatherRecords + metadata summary.
 */
export function decodeGribToWeatherRecords(
  bytes: Uint8Array,
  fileName = 'forecast.grib2',
  defaultModel: WeatherModelId = 'ECMWF'
): GribDecodeOutput {
  const warnings: string[] = [];
  const editions = new Set<number>();
  const modelsDetected = new Set<WeatherModelId>();
  const variables = new Set<string>();
  const decodedFields: DecodedGridField[] = [];
  let messageCount = 0;
  let skippedMessages = 0;
  let referenceTimeIso: string | null = null;

  let cursor = 0;
  while (cursor + 8 <= bytes.length) {
    // Scan for "GRIB" magic bytes
    if (
      bytes[cursor] !== 0x47 ||
      bytes[cursor + 1] !== 0x52 ||
      bytes[cursor + 2] !== 0x49 ||
      bytes[cursor + 3] !== 0x42
    ) {
      cursor++;
      continue;
    }

    const edition = bytes[cursor + 7];
    if (edition !== 1 && edition !== 2) {
      cursor++;
      continue;
    }

    let msgLen = 0;
    if (edition === 1) {
      msgLen = u24(bytes, cursor + 4);
    } else {
      if (cursor + 16 > bytes.length) break;
      msgLen = u64(bytes, cursor + 8);
    }

    if (msgLen < 16 || cursor + msgLen > bytes.length) {
      // Fallback scan for '7777' trailer if length header is malformed
      let foundEnd = -1;
      for (let s = cursor + 16; s + 4 <= bytes.length; s++) {
        if (
          bytes[s] === 0x37 &&
          bytes[s + 1] === 0x37 &&
          bytes[s + 2] === 0x37 &&
          bytes[s + 3] === 0x37
        ) {
          foundEnd = s + 4;
          break;
        }
      }
      if (foundEnd === -1) {
        warnings.push(`Truncated GRIB${edition} message at byte offset ${cursor}.`);
        break;
      }
      msgLen = foundEnd - cursor;
    }

    messageCount++;
    editions.add(edition);
    const msgEnd = cursor + msgLen;

    if (edition === 1) {
      const f = decodeGrib1Message(bytes, cursor, msgEnd, defaultModel, warnings);
      if (f) {
        decodedFields.push(f);
        modelsDetected.add(f.modelId);
        variables.add(f.rawName);
        if (!referenceTimeIso && f.referenceTimeIso) referenceTimeIso = f.referenceTimeIso;
      } else {
        skippedMessages++;
      }
    } else {
      const fields = decodeGrib2Message(bytes, cursor, msgEnd, defaultModel, warnings);
      if (fields.length > 0) {
        for (const f of fields) {
          decodedFields.push(f);
          modelsDetected.add(f.modelId);
          variables.add(f.rawName);
          if (!referenceTimeIso && f.referenceTimeIso) referenceTimeIso = f.referenceTimeIso;
        }
      } else {
        skippedMessages++;
      }
    }

    cursor = msgEnd;
  }

  if (messageCount === 0) {
    throw new Error(
      `No valid GRIB1 or GRIB2 messages found in "${fileName}". Expected binary GRIB container starting with "GRIB".`
    );
  }

  // Combine fields per (modelId, hourOffset, lat, lon), striding ultra-dense grids cleanly
  const pointMap = new Map<string, PointAccumulator>();
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  let gridDimensions = '';

  for (const field of decodedFields) {
    const total = field.ni * field.nj;
    // Cap per-step grid density at ~900 spatial points so routing & 60fps canvas remain responsive
    const stride = total > 900 ? Math.max(1, Math.ceil(Math.sqrt(total / 900))) : 1;
    if (!gridDimensions) {
      gridDimensions =
        stride > 1
          ? `${field.ni}×${field.nj} (sampled stride ${stride})`
          : `${field.ni}×${field.nj}`;
    }

    for (let j = 0; j < field.nj; j += stride) {
      for (let i = 0; i < field.ni; i += stride) {
        const idx = j * field.ni + i;
        const val = field.values[idx];
        if (!Number.isFinite(val)) continue;
        const lat = Number(field.lats[idx].toFixed(4));
        const lon = Number(field.lons[idx].toFixed(4));
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;

        const key = `${field.modelId}|${field.hourOffset}|${lat}|${lon}`;
        let acc = pointMap.get(key);
        if (!acc) {
          acc = { modelId: field.modelId, hourOffset: field.hourOffset, lat, lon };
          pointMap.set(key, acc);
        }
        setIfHigherPriority(acc, field.field, val, field.levelPriority);
      }
    }
  }

  const records: WeatherRecord[] = [];
  const forecastHourSet = new Set<number>();

  for (const acc of pointMap.values()) {
    let tws = 0;
    let twd = 0;

    if (acc.ugrd !== undefined && acc.vgrd !== undefined) {
      const u = acc.ugrd.v;
      const v = acc.vgrd.v;
      tws = Math.hypot(u, v) * MS_TO_KTS;
      // Meteorological direction wind is blowing FROM: (+u = East, +v = North)
      twd = normalizeAngle((Math.atan2(-u, -v) * 180) / Math.PI);
    } else if (acc.wind !== undefined || acc.wdir !== undefined) {
      tws = (acc.wind?.v ?? 0) * MS_TO_KTS;
      twd = normalizeAngle(acc.wdir?.v ?? 0);
    }

    let currentDriftKts = 0;
    let currentSetDeg = 0;
    if (acc.uogrd !== undefined && acc.vogrd !== undefined) {
      const uc = acc.uogrd.v;
      const vc = acc.vogrd.v;
      currentDriftKts = Math.hypot(uc, vc) * MS_TO_KTS;
      // Oceanographic SET direction current flows TOWARD
      currentSetDeg = normalizeAngle((Math.atan2(uc, vc) * 180) / Math.PI);
    } else if (acc.spc !== undefined || acc.dirc !== undefined) {
      currentDriftKts = (acc.spc?.v ?? 0) * MS_TO_KTS;
      currentSetDeg = normalizeAngle(acc.dirc?.v ?? 0);
    }

    const gusts = acc.gust !== undefined ? acc.gust.v * MS_TO_KTS : tws * 1.15;
    const rawP = acc.prmsl?.v;
    const pressureHpa =
      rawP !== undefined ? (rawP > 2000 ? rawP / 100 : rawP) : 1013.2;
    const rawTmp = acc.tmp?.v;
    const tempC = rawTmp !== undefined ? (rawTmp > 150 ? rawTmp - 273.15 : rawTmp) : 15;
    const rawSst = acc.wtmp?.v;
    const sstC = rawSst !== undefined ? (rawSst > 150 ? rawSst - 273.15 : rawSst) : 14;
    const rawPrate = acc.prate?.v;
    const rawApcp = acc.apcp?.v;
    const precipitationMmHr =
      rawPrate !== undefined
        ? Math.max(0, rawPrate * 3600)
        : rawApcp !== undefined
          ? Math.max(0, rawApcp)
          : 0;
    const cloudCoverPct = acc.tcdc !== undefined ? Math.min(100, Math.max(0, Math.round(acc.tcdc.v))) : 0;
    const waveHeightM = acc.htsgw !== undefined ? Math.max(0, acc.htsgw.v) : 0;
    const waveDirDeg = acc.wvdir !== undefined ? normalizeAngle(acc.wvdir.v) : twd;
    const wavePeriodS = acc.wvper !== undefined ? Math.max(0, acc.wvper.v) : 5;

    forecastHourSet.add(acc.hourOffset);
    records.push({
      modelId: acc.modelId,
      hourOffset: acc.hourOffset,
      lat: acc.lat,
      lon: acc.lon,
      twd: Number(twd.toFixed(1)),
      tws: Number(tws.toFixed(1)),
      gusts: Number(gusts.toFixed(1)),
      pressureHpa: Number(pressureHpa.toFixed(1)),
      tempC: Number(tempC.toFixed(1)),
      precipitationMmHr: Number(precipitationMmHr.toFixed(2)),
      cloudCoverPct,
      waveHeightM: Number(waveHeightM.toFixed(2)),
      waveDirDeg: Number(waveDirDeg.toFixed(0)),
      wavePeriodS: Number(wavePeriodS.toFixed(1)),
      currentSetDeg: Number(currentSetDeg.toFixed(0)),
      currentDriftKts: Number(currentDriftKts.toFixed(2)),
      sstC: Number(sstC.toFixed(1)),
    });
  }

  records.sort((a, b) => a.hourOffset - b.hourOffset);
  const forecastHours = Array.from(forecastHourSet).sort((a, b) => a - b);

  return {
    records,
    summary: {
      fileName,
      sizeBytes: bytes.byteLength,
      editions: Array.from(editions).sort((a, b) => a - b),
      modelsDetected: Array.from(modelsDetected),
      messageCount,
      decodedFieldCount: decodedFields.length,
      skippedMessages,
      variables: Array.from(variables),
      forecastHours,
      gridDimensions: gridDimensions || 'Unknown',
      bounds:
        records.length > 0
          ? {
              minLat: Number(minLat.toFixed(3)),
              maxLat: Number(maxLat.toFixed(3)),
              minLon: Number(minLon.toFixed(3)),
              maxLon: Number(maxLon.toFixed(3)),
            }
          : null,
      referenceTimeIso,
      recordCount: records.length,
      warnings: Array.from(new Set(warnings)),
    },
  };
}
