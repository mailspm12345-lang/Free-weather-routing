import { fitBoundsFromGcps, type KapRefPoint } from './kap';

export interface ParsedCalibration {
  name: string;
  format: 'PNG+CAL' | 'PNG+JPR' | 'IMAGE+MAP';
  imageFilename?: string;
  width?: number;
  height?: number;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  refPoints: KapRefPoint[];
}

function parseDmsOrDecimal(val: string, hemiHint?: string): number {
  const clean = val.trim();
  const num = Number(clean);
  if (Number.isFinite(num)) {
    const h = hemiHint?.trim().toUpperCase();
    return h === 'S' || h === 'W' ? -Math.abs(num) : num;
  }
  const m = /^([+-]?\d+(?:\.\d+)?)\s*[°d\s]\s*(\d+(?:\.\d+)?)(?:\s*['m\s]\s*(\d+(?:\.\d+)?))?\s*([NSEW])?$/i.exec(
    clean
  );
  if (!m) return NaN;
  const deg = Math.abs(Number(m[1]));
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  const sign = m[1].startsWith('-') || m[4]?.toUpperCase() === 'S' || m[4]?.toUpperCase() === 'W' ? -1 : 1;
  return sign * (deg + min / 60 + sec / 3600);
}

/**
 * Parses Fugawi .jpr calibration files:
 * Supports both:
 *  - MOBAC/Nordic style: nm=, pr=, rp1=lat,lon,px,py, rp2=...
 *  - Key=Value style: RefLat1=, RefLon1=, RefX1=, RefY1=, North=, South=, East=, West=
 */
export function parseJprCalibration(text: string, filename = 'chart.jpr'): ParsedCalibration {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let name = filename.replace(/\.jpr$/i, '');
  let imageFilename: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  const refPoints: KapRefPoint[] = [];
  let north: number | undefined;
  let south: number | undefined;
  let east: number | undefined;
  let west: number | undefined;

  const indexed = new Map<string, Partial<KapRefPoint>>();

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#') || line.startsWith('[')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const keyLower = key.toLowerCase();
    const val = line.slice(eqIdx + 1).trim();

    if (keyLower === 'nm' || keyLower === 'image' || keyLower === 'bitmap' || keyLower === 'file') {
      imageFilename = val.split(/[\\/]/).pop();
      if (!name || name === filename.replace(/\.jpr$/i, '')) {
        name = (imageFilename || name).replace(/\.[^.]+$/, '');
      }
    } else if (keyLower === 'name' || keyLower === 'title') {
      name = val;
    } else if (keyLower === 'width' || keyLower === 'imagewidth') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) width = n;
    } else if (keyLower === 'height' || keyLower === 'imageheight') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) height = n;
    } else if (keyLower === 'north' || keyLower === 'maxlat') {
      north = parseDmsOrDecimal(val);
    } else if (keyLower === 'south' || keyLower === 'minlat') {
      south = parseDmsOrDecimal(val);
    } else if (keyLower === 'east' || keyLower === 'maxlon') {
      east = parseDmsOrDecimal(val);
    } else if (keyLower === 'west' || keyLower === 'minlon') {
      west = parseDmsOrDecimal(val);
    } else if (/^(rp|refpoint|point)\d+$/i.test(keyLower)) {
      const parts = val.split(',').map((s) => s.trim());
      if (parts.length >= 4) {
        const lat = parseDmsOrDecimal(parts[0]);
        const lon = parseDmsOrDecimal(parts[1]);
        const px = Number(parts[2]);
        const py = Number(parts[3]);
        if ([lat, lon, px, py].every(Number.isFinite)) {
          refPoints.push({ px, py, lat, lon });
        }
      }
    } else if (/^ref(lat|lon|x|y)(\d*)$/i.test(keyLower)) {
      const m = /^ref(lat|lon|x|y)(\d*)$/i.exec(keyLower)!;
      const field = m[1];
      const idx = m[2] || '1';
      const entry = indexed.get(idx) || {};
      const num = field === 'lat' || field === 'lon' ? parseDmsOrDecimal(val) : Number(val);
      if (Number.isFinite(num)) {
        if (field === 'lat') entry.lat = num;
        if (field === 'lon') entry.lon = num;
        if (field === 'x') entry.px = num;
        if (field === 'y') entry.py = num;
        indexed.set(idx, entry);
      }
    }
  }

  for (const entry of indexed.values()) {
    if (
      typeof entry.lat === 'number' &&
      typeof entry.lon === 'number' &&
      typeof entry.px === 'number' &&
      typeof entry.py === 'number'
    ) {
      refPoints.push({
        lat: entry.lat,
        lon: entry.lon,
        px: entry.px,
        py: entry.py,
      });
    }
  }

  const inferredW = width || Math.max(...refPoints.map((r) => r.px), 1);
  const inferredH = height || Math.max(...refPoints.map((r) => r.py), 1);

  let bounds: { north: number; south: number; east: number; west: number };
  if (refPoints.length >= 2) {
    bounds = fitBoundsFromGcps(inferredW, inferredH, refPoints);
  } else if (
    north !== undefined &&
    south !== undefined &&
    east !== undefined &&
    west !== undefined
  ) {
    bounds = { north, south, east, west };
  } else {
    throw new Error(`JPR calibration "${filename}" lacks valid rp1/rp2 or North/South/East/West bounds.`);
  }

  return {
    name,
    format: 'PNG+JPR',
    imageFilename,
    width: width || (inferredW > 1 ? inferredW : undefined),
    height: height || (inferredH > 1 ? inferredH : undefined),
    bounds,
    refPoints,
  };
}

/**
 * Parses .cal calibration files:
 * Supports:
 *  - Touratech QV / MOBAC .cal (`c1_x = 7 = ...`, `c1_lat = 7 = ...`, `nord = 6 = ...`, `fname = 10 = ...`)
 *  - MapCal / SeaClear / generic INI `.cal` (`POINT1=px,py,lat,lon`, `North=`, `South=`, `East=`, `West=`, `Lat1=`, etc.)
 */
export function parseCalCalibration(text: string, filename = 'chart.cal'): ParsedCalibration {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let name = filename.replace(/\.cal$/i, '');
  let imageFilename: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let nord: number | undefined;
  let sued: number | undefined;
  let ost: number | undefined;
  let west: number | undefined;

  const tqvPoints = new Map<string, Partial<KapRefPoint>>();
  const directRefs: KapRefPoint[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#') || line.startsWith('[')) continue;

    // Touratech QV format: key = typeCode = value
    const eqParts = line.split('=');
    if (eqParts.length >= 2) {
      const key = eqParts[0].trim().toLowerCase();
      // If format is `key = 10 = value`, take value after 2nd '='; otherwise everything after 1st '='
      const val =
        eqParts.length >= 3 && /^\d+$/.test(eqParts[1].trim())
          ? eqParts.slice(2).join('=').trim()
          : eqParts.slice(1).join('=').trim();

      if (key === 'name' || key === 'title' || key === 'chartname') {
        if (val) name = val;
      } else if (key === 'fname' || key === 'image' || key === 'file' || key === 'bitmap' || key === 'img') {
        if (val) imageFilename = val.split(/[\\/]/).pop();
      } else if (key === 'width' || key === 'imagewidth' || key === 'imgwidth') {
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) width = n;
      } else if (key === 'height' || key === 'imageheight' || key === 'imgheight') {
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) height = n;
      } else if (key === 'nord' || key === 'north' || key === 'maxlat' || key === 'top') {
        const n = parseDmsOrDecimal(val);
        if (Number.isFinite(n)) nord = n;
      } else if (key === 'sued' || key === 'south' || key === 'minlat' || key === 'bottom') {
        const n = parseDmsOrDecimal(val);
        if (Number.isFinite(n)) sued = n;
      } else if (key === 'ost' || key === 'east' || key === 'maxlon' || key === 'right') {
        const n = parseDmsOrDecimal(val);
        if (Number.isFinite(n)) ost = n;
      } else if (key === 'west' || key === 'minlon' || key === 'left') {
        const n = parseDmsOrDecimal(val);
        if (Number.isFinite(n)) west = n;
      } else if (/^c(\d+)_(x|y|lat|lon)$/i.test(key)) {
        const m = /^c(\d+)_(x|y|lat|lon)$/i.exec(key)!;
        const idx = m[1];
        const field = m[2];
        const entry = tqvPoints.get(idx) || {};
        const n = field === 'lat' || field === 'lon' ? parseDmsOrDecimal(val) : Number(val);
        if (Number.isFinite(n)) {
          if (field === 'x') entry.px = n;
          if (field === 'y') entry.py = n;
          if (field === 'lat') entry.lat = n;
          if (field === 'lon') entry.lon = n;
          tqvPoints.set(idx, entry);
        }
      } else if (/^(x|y|lat|lon)(\d+)$/i.test(key)) {
        const m = /^(x|y|lat|lon)(\d+)$/i.exec(key)!;
        const field = m[1];
        const idx = m[2];
        const entry = tqvPoints.get(idx) || {};
        const n = field === 'lat' || field === 'lon' ? parseDmsOrDecimal(val) : Number(val);
        if (Number.isFinite(n)) {
          if (field === 'x') entry.px = n;
          if (field === 'y') entry.py = n;
          if (field === 'lat') entry.lat = n;
          if (field === 'lon') entry.lon = n;
          tqvPoints.set(idx, entry);
        }
      } else if (/^(point|p|rp|ref)\d+$/i.test(key)) {
        const parts = val.split(',').map((s) => s.trim());
        if (parts.length >= 4) {
          // Detect whether px,py comes first or lat,lon comes first:
          // Pixel coords are normally non-negative integers > 90 or explicitly integer with decimals in lat/lon
          const a = parseDmsOrDecimal(parts[0]);
          const b = parseDmsOrDecimal(parts[1]);
          const c = parseDmsOrDecimal(parts[2]);
          const d = parseDmsOrDecimal(parts[3]);
          if ([a, b, c, d].every(Number.isFinite)) {
            const firstPairLooksLikePx =
              (Number.isInteger(a) && Number.isInteger(b) && (Math.abs(a) > 90 || Math.abs(b) > 90 || !Number.isInteger(c)));
            if (firstPairLooksLikePx) {
              directRefs.push({ px: a, py: b, lat: c, lon: d });
            } else {
              directRefs.push({ lat: a, lon: b, px: c, py: d });
            }
          }
        }
      }
    }
  }

  for (const entry of tqvPoints.values()) {
    if (
      typeof entry.px === 'number' &&
      typeof entry.py === 'number' &&
      typeof entry.lat === 'number' &&
      typeof entry.lon === 'number'
    ) {
      directRefs.push({
        px: entry.px,
        py: entry.py,
        lat: entry.lat,
        lon: entry.lon,
      });
    }
  }

  const inferredW = width || Math.max(...directRefs.map((r) => r.px), 1);
  const inferredH = height || Math.max(...directRefs.map((r) => r.py), 1);

  let bounds: { north: number; south: number; east: number; west: number };
  if (directRefs.length >= 2) {
    bounds = fitBoundsFromGcps(inferredW, inferredH, directRefs);
  } else if (
    nord !== undefined &&
    sued !== undefined &&
    ost !== undefined &&
    west !== undefined
  ) {
    bounds = { north: nord, south: sued, east: ost, west };
  } else {
    throw new Error(`CAL calibration "${filename}" lacks valid calibration points or N/S/E/W bounds.`);
  }

  return {
    name,
    format: 'PNG+CAL',
    imageFilename,
    width: width || (inferredW > 1 ? inferredW : undefined),
    height: height || (inferredH > 1 ? inferredH : undefined),
    bounds,
    refPoints: directRefs,
  };
}

/**
 * Parses OziExplorer .map calibration files:
 * Line 2 = title, Line 3 = image filename, `Point01,xy, px, py, in, deg, latD, latM, N/S, lonD, lonM, E/W`
 */
export function parseOziMapCalibration(text: string, filename = 'chart.map'): ParsedCalibration {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').map((l) => l.trim());
  if (!lines[0]?.toLowerCase().includes('oziexplorer')) {
    throw new Error(`Unsupported .map file "${filename}": expected OziExplorer Map Data File.`);
  }
  const name = lines[1] || filename.replace(/\.map$/i, '');
  const imageFilename = lines[2] ? lines[2].split(/[\\/]/).pop() : undefined;
  const refPoints: KapRefPoint[] = [];

  for (const line of lines) {
    if (!/^Point\d+,/i.test(line)) continue;
    const p = line.split(',').map((s) => s.trim());
    // Point01,xy, px, py, in, deg, latD, latM, N/S, lonD, lonM, E/W
    if (p.length >= 12) {
      const px = Number(p[2]);
      const py = Number(p[3]);
      const latD = Number(p[6]);
      const latM = Number(p[7]);
      const latH = (p[8] || 'N').toUpperCase();
      const lonD = Number(p[9]);
      const lonM = Number(p[10]);
      const lonH = (p[11] || 'E').toUpperCase();
      if ([px, py, latD, latM, lonD, lonM].every(Number.isFinite)) {
        const lat = (latH === 'S' ? -1 : 1) * (Math.abs(latD) + latM / 60);
        const lon = (lonH === 'W' ? -1 : 1) * (Math.abs(lonD) + lonM / 60);
        refPoints.push({ px, py, lat, lon });
      }
    }
  }

  const inferredW = Math.max(...refPoints.map((r) => r.px), 1);
  const inferredH = Math.max(...refPoints.map((r) => r.py), 1);
  const bounds = fitBoundsFromGcps(inferredW, inferredH, refPoints);

  return {
    name,
    format: 'IMAGE+MAP',
    imageFilename,
    width: inferredW > 1 ? inferredW : undefined,
    height: inferredH > 1 ? inferredH : undefined,
    bounds,
    refPoints,
  };
}
