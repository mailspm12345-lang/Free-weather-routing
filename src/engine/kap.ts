import type { LatLon } from '../types/marine';

export interface KapRefPoint {
  px: number;
  py: number;
  lat: number;
  lon: number;
}

export interface ParsedKapChart {
  name: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  refPoints: KapRefPoint[];
  plyBounds: LatLon[];
  projection: string;
  scale?: number;
}

export function fitBoundsFromGcps(
  width: number,
  height: number,
  refs: KapRefPoint[],
  fallbackPoly: LatLon[] = []
): { north: number; south: number; east: number; west: number } {
  if (refs.length >= 2) {
    // Simple least-squares linear fit for lon(px, py) and lat(px, py)
    // When >= 3 non-collinear points exist, solve full 2D affine; with 2 points, solve axis-aligned scale+offset.
    const cornersPx = [
      { px: 0, py: 0 },
      { px: width, py: 0 },
      { px: width, py: height },
      { px: 0, py: height },
    ];

    let mapped: LatLon[] | null = null;
    if (refs.length >= 3) {
      mapped = solveAffineCorners(refs, cornersPx);
    }
    if (!mapped) {
      // 2-point or degenerate fallback: separable linear fit on px->lon and py->lat
      let minPx = Infinity,
        maxPx = -Infinity,
        minPy = Infinity,
        maxPy = -Infinity;
      let refMinLon = refs[0].lon,
        refMaxLon = refs[0].lon,
        refMinLat = refs[0].lat,
        refMaxLat = refs[0].lat;

      for (const r of refs) {
        if (r.px < minPx) {
          minPx = r.px;
          refMinLon = r.lon;
        }
        if (r.px > maxPx) {
          maxPx = r.px;
          refMaxLon = r.lon;
        }
        if (r.py < minPy) {
          minPy = r.py;
          refMaxLat = r.lat; // top py=0 is usually north (higher lat)
        }
        if (r.py > maxPy) {
          maxPy = r.py;
          refMinLat = r.lat;
        }
      }

      const dPx = maxPx - minPx;
      const dPy = maxPy - minPy;
      if (Math.abs(dPx) > 1e-6 && Math.abs(dPy) > 1e-6) {
        const dLonPerPx = (refMaxLon - refMinLon) / dPx;
        const dLatPerPy = (refMinLat - refMaxLat) / dPy;
        mapped = cornersPx.map((c) => ({
          lon: refMinLon + (c.px - minPx) * dLonPerPx,
          lat: refMaxLat + (c.py - minPy) * dLatPerPy,
        }));
      }
    }

    if (mapped && mapped.length === 4) {
      const lats = mapped.map((m) => m.lat);
      const lons = mapped.map((m) => m.lon);
      return {
        north: Math.max(...lats),
        south: Math.min(...lats),
        east: Math.max(...lons),
        west: Math.min(...lons),
      };
    }
  }

  if (fallbackPoly.length >= 2) {
    const lats = fallbackPoly.map((p) => p.lat);
    const lons = fallbackPoly.map((p) => p.lon);
    return {
      north: Math.max(...lats),
      south: Math.min(...lats),
      east: Math.max(...lons),
      west: Math.min(...lons),
    };
  }

  throw new Error('KAP chart header lacks valid REF or PLY geographic calibration points.');
}

function solveAffineCorners(
  refs: KapRefPoint[],
  corners: Array<{ px: number; py: number }>
): LatLon[] | null {
  // Normal equations A^T A x = A^T b where A row = [1, px, py]
  let s00 = 0,
    s01 = 0,
    s02 = 0,
    s11 = 0,
    s12 = 0,
    s22 = 0;
  let bLat0 = 0,
    bLat1 = 0,
    bLat2 = 0;
  let bLon0 = 0,
    bLon1 = 0,
    bLon2 = 0;

  for (const r of refs) {
    s00 += 1;
    s01 += r.px;
    s02 += r.py;
    s11 += r.px * r.px;
    s12 += r.px * r.py;
    s22 += r.py * r.py;

    bLat0 += r.lat;
    bLat1 += r.px * r.lat;
    bLat2 += r.py * r.lat;

    bLon0 += r.lon;
    bLon1 += r.px * r.lon;
    bLon2 += r.py * r.lon;
  }

  const m = [
    [s00, s01, s02],
    [s01, s11, s12],
    [s02, s12, s22],
  ];
  const latCoef = solve3x3(m, [bLat0, bLat1, bLat2]);
  const lonCoef = solve3x3(m, [bLon0, bLon1, bLon2]);
  if (!latCoef || !lonCoef) return null;

  return corners.map((c) => ({
    lat: latCoef[0] + latCoef[1] * c.px + latCoef[2] * c.py,
    lon: lonCoef[0] + lonCoef[1] * c.px + lonCoef[2] * c.py,
  }));
}

function solve3x3(mat: number[][], rhs: number[]): [number, number, number] | null {
  const a = mat.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = a[pivot];
      a[pivot] = tmp;
    }
    const div = a[col][col];
    for (let j = col; j < 4; j++) a[col][j] /= div;
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = col; j < 4; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return [a[0][3], a[1][3], a[2][3]];
}

export function parseKapChart(bytes: Uint8Array, filename = 'chart.kap'): ParsedKapChart {
  // Locate header terminator 0x1A
  let subIdx = -1;
  const searchLimit = Math.min(bytes.length, 262144);
  for (let i = 0; i < searchLimit; i++) {
    if (bytes[i] === 0x1a) {
      subIdx = i;
      break;
    }
  }
  if (subIdx === -1) {
    throw new Error(`Invalid BSB/KAP file "${filename}": missing 0x1A header terminator.`);
  }

  let headerText = '';
  for (let i = 0; i < subIdx; i++) {
    headerText += String.fromCharCode(bytes[i]);
  }

  // Unfold BSB continuation lines (lines starting with spaces/tab belong to previous token)
  const rawLines = headerText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines: string[] = [];
  for (const raw of rawLines) {
    if (!raw.trim()) continue;
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += ',' + raw.trim();
    } else {
      lines.push(raw.trim());
    }
  }

  let name = filename.replace(/\.(kap|nos)$/i, '');
  let width = 0;
  let height = 0;
  let headerIfm = 0;
  let projection = 'MERCATOR';
  let scale: number | undefined;
  const refPoints: KapRefPoint[] = [];
  const plyBounds: LatLon[] = [];
  const rgbPalette = new Map<number, [number, number, number]>();
  const dayPalette = new Map<number, [number, number, number]>();

  for (const line of lines) {
    if (line.startsWith('BSB/')) {
      const body = line.slice(4);
      const naMatch = /(?:^|,)NA=([^,]+)/i.exec(body);
      if (naMatch) name = naMatch[1].trim();
      const raMatch = /(?:^|,)RA=(\d+),(\d+)/i.exec(body);
      if (raMatch) {
        width = Number(raMatch[1]);
        height = Number(raMatch[2]);
      }
    } else if (line.startsWith('KNP/')) {
      const body = line.slice(4);
      const prMatch = /(?:^|,)PR=([^,]+)/i.exec(body);
      if (prMatch) projection = prMatch[1].trim();
      const scMatch = /(?:^|,)SC=(\d+)/i.exec(body);
      if (scMatch) scale = Number(scMatch[1]);
    } else if (line.startsWith('IFM/')) {
      const val = parseInt(line.slice(4), 10);
      if (val >= 1 && val <= 7) headerIfm = val;
    } else if (line.startsWith('REF/')) {
      const parts = line.slice(4).split(',');
      if (parts.length >= 5) {
        const px = Number(parts[1]);
        const py = Number(parts[2]);
        const lat = Number(parts[3]);
        const lon = Number(parts[4]);
        if ([px, py, lat, lon].every(Number.isFinite)) {
          refPoints.push({ px, py, lat, lon });
        }
      }
    } else if (line.startsWith('PLY/')) {
      const parts = line.slice(4).split(',');
      if (parts.length >= 3) {
        const lat = Number(parts[1]);
        const lon = Number(parts[2]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          plyBounds.push({ lat, lon });
        }
      }
    } else if (line.startsWith('RGB/')) {
      const parts = line.slice(4).split(',').map((s) => Number(s.trim()));
      if (parts.length >= 4 && parts.every(Number.isFinite)) {
        rgbPalette.set(parts[0], [parts[1], parts[2], parts[3]]);
      }
    } else if (line.startsWith('DAY/')) {
      const parts = line.slice(4).split(',').map((s) => Number(s.trim()));
      if (parts.length >= 4 && parts.every(Number.isFinite)) {
        dayPalette.set(parts[0], [parts[1], parts[2], parts[3]]);
      }
    }
  }

  if (width <= 0 || height <= 0) {
    throw new Error(`KAP header "${filename}" is missing valid RA=width,height dimensions.`);
  }
  if (width * height > 64_000_000) {
    throw new Error(`KAP chart "${filename}" (${width}x${height}) exceeds browser raster memory limit.`);
  }

  const palette = rgbPalette.size > 0 ? rgbPalette : dayPalette;
  const bounds = fitBoundsFromGcps(width, height, refPoints, plyBounds);

  // Advance past 0x1A and optional 0x00 byte
  let pos = subIdx + 1;
  if (pos < bytes.length && bytes[pos] === 0x00) {
    pos++;
  }
  if (pos >= bytes.length) {
    throw new Error(`KAP file "${filename}" contains no binary image payload.`);
  }

  let numBits = bytes[pos++];
  if (numBits < 1 || numBits > 7) {
    if (headerIfm >= 1 && headerIfm <= 7) {
      numBits = headerIfm;
    } else {
      throw new Error(`Unsupported BSB/KAP color depth (${numBits} bpp) in "${filename}".`);
    }
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  const multMask = (1 << (7 - numBits)) - 1;
  const shift = 7 - numBits;

  // Optional EOF row-offset index table occupies last 4 * (height + 1) bytes if valid
  let streamEnd = bytes.length;
  const indexTableBytes = (height + 1) * 4;
  if (bytes.length - pos > indexTableBytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const firstRowOff = view.getUint32(bytes.length - indexTableBytes, false);
    const lastRowOff = view.getUint32(bytes.length - 4, false);
    if (firstRowOff >= pos && lastRowOff > firstRowOff && lastRowOff <= bytes.length - indexTableBytes + 4) {
      streamEnd = bytes.length - indexTableBytes;
    }
  }

  let decodedRows = 0;
  while (pos < streamEnd && decodedRows < height) {
    // Read variable-length 1-based row number
    let rowNum = 0;
    let b = bytes[pos++];
    while ((b & 0x80) !== 0 && pos < streamEnd) {
      rowNum = (rowNum << 7) | (b & 0x7f);
      b = bytes[pos++];
    }
    rowNum = (rowNum << 7) | (b & 0x7f);

    if (rowNum === 0 || rowNum > height) {
      break;
    }

    const rowIdx = rowNum - 1;
    let col = 0;
    const rowOffset = rowIdx * width * 4;

    while (pos < streamEnd) {
      let pb = bytes[pos++];
      if (pb === 0x00) {
        break; // End of scanline sentinel
      }
      const colorIdx = (pb & 0x7f) >> shift;
      let mult = pb & multMask;
      while ((pb & 0x80) !== 0 && pos < streamEnd) {
        pb = bytes[pos++];
        mult = (mult << 7) | (pb & 0x7f);
      }
      const runLen = mult + 1;
      const rgb = palette.get(colorIdx);
      const r = rgb ? rgb[0] : (colorIdx * 23) & 0xff;
      const g = rgb ? rgb[1] : (colorIdx * 41) & 0xff;
      const bl = rgb ? rgb[2] : (colorIdx * 67) & 0xff;
      const a = colorIdx === 0 && !rgb ? 0 : 255;

      const endCol = Math.min(width, col + runLen);
      for (let c = col; c < endCol; c++) {
        const p = rowOffset + c * 4;
        rgba[p] = r;
        rgba[p + 1] = g;
        rgba[p + 2] = bl;
        rgba[p + 3] = a;
      }
      col = endCol;
    }

    decodedRows++;
  }

  return {
    name,
    width,
    height,
    rgba,
    bounds,
    refPoints,
    plyBounds,
    projection,
    scale,
  };
}
