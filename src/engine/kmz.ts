import type { ChartPolygon, DepthContour, Waypoint } from '../types/marine';
import { parseKml } from './geojson';

export interface KmzGroundOverlay {
  name: string;
  href: string;
  imageBytes: Uint8Array;
  mimeType: string;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  rotationDeg: number;
}

export interface ParsedKmzArchive {
  waypoints: Waypoint[];
  polygons: ChartPolygon[];
  contours: DepthContour[];
  overlays: KmzGroundOverlay[];
}

function mimeTypeFromFilename(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream API is required to decompress KMZ deflate entries.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const readPromise = new Response(ds.readable).arrayBuffer();
  await writer.write(new Uint8Array(compressed));
  await writer.close();
  const ab = await readPromise;
  return new Uint8Array(ab);
}

/**
 * Pure TypeScript ZIP reader supporting Stored (0) and Deflate (8) entries via Central Directory.
 */
export async function extractZipEntries(zipBytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, Uint8Array>();

  // Find End of Central Directory (PK\x05\x06 = 0x06054b50) scanning backwards from tail
  let eocdOff = -1;
  const minScan = Math.max(0, zipBytes.length - 65558);
  for (let i = zipBytes.length - 22; i >= minScan; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }

  if (eocdOff !== -1) {
    const totalEntries = view.getUint16(eocdOff + 10, true);
    let cdOff = view.getUint32(eocdOff + 16, true);

    for (let idx = 0; idx < totalEntries && cdOff + 46 <= zipBytes.length; idx++) {
      if (view.getUint32(cdOff, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOff + 10, true);
      const compSize = view.getUint32(cdOff + 20, true);
      const nameLen = view.getUint16(cdOff + 28, true);
      const extraLen = view.getUint16(cdOff + 30, true);
      const commentLen = view.getUint16(cdOff + 32, true);
      const localHeaderOff = view.getUint32(cdOff + 42, true);
      const entryName = decoder.decode(zipBytes.subarray(cdOff + 46, cdOff + 46 + nameLen));
      cdOff += 46 + nameLen + extraLen + commentLen;

      if (entryName.endsWith('/') || localHeaderOff + 30 > zipBytes.length) continue;
      if (view.getUint32(localHeaderOff, true) !== 0x04034b50) continue;

      const lfNameLen = view.getUint16(localHeaderOff + 26, true);
      const lfExtraLen = view.getUint16(localHeaderOff + 28, true);
      const dataStart = localHeaderOff + 30 + lfNameLen + lfExtraLen;
      const slice = zipBytes.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        entries.set(entryName, new Uint8Array(slice));
      } else if (method === 8) {
        entries.set(entryName, await inflateRawBytes(slice));
      }
    }
    if (entries.size > 0) return entries;
  }

  // Fallback linear scan of Local File Headers (when EOCD missing)
  let pos = 0;
  while (pos + 30 <= zipBytes.length) {
    if (view.getUint32(pos, true) !== 0x04034b50) break;
    const method = view.getUint16(pos + 8, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const entryName = decoder.decode(zipBytes.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    const slice = zipBytes.subarray(dataStart, dataStart + compSize);
    if (!entryName.endsWith('/')) {
      if (method === 0) entries.set(entryName, new Uint8Array(slice));
      else if (method === 8) entries.set(entryName, await inflateRawBytes(slice));
    }
    pos = dataStart + compSize;
  }

  return entries;
}

function findEntryCaseInsensitive(
  entries: Map<string, Uint8Array>,
  href: string
): Uint8Array | undefined {
  const normalized = href.replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
  for (const [k, v] of entries.entries()) {
    const kl = k.replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
    if (kl === normalized || kl.endsWith('/' + normalized)) {
      return v;
    }
  }
  return undefined;
}

export async function parseKmzArchive(
  zipBytes: Uint8Array,
  filename = 'chart.kmz'
): Promise<ParsedKmzArchive> {
  const entries = await extractZipEntries(zipBytes);
  const decoder = new TextDecoder('utf-8');

  let kmlEntryBytes: Uint8Array | undefined;
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === 'doc.kml') {
      kmlEntryBytes = v;
      break;
    }
  }
  if (!kmlEntryBytes) {
    for (const [k, v] of entries.entries()) {
      if (k.toLowerCase().endsWith('.kml')) {
        kmlEntryBytes = v;
        break;
      }
    }
  }
  if (!kmlEntryBytes) {
    throw new Error(`KMZ archive "${filename}" contains no .kml file.`);
  }

  const kmlText = decoder.decode(kmlEntryBytes);

  let waypoints: Waypoint[] = [];
  let polygons: ChartPolygon[] = [];
  let contours: DepthContour[] = [];
  if (/<Placemark\b/i.test(kmlText)) {
    const parsedVectors = parseKml(kmlText);
    waypoints = parsedVectors.waypoints;
    polygons = parsedVectors.polygons;
    contours = parsedVectors.contours;
  }

  const overlays: KmzGroundOverlay[] = [];
  const overlayRegex = /<GroundOverlay\b[^>]*>([\s\S]*?)<\/GroundOverlay>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = overlayRegex.exec(kmlText)) !== null) {
    const body = match[1];
    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(body);
    const hrefMatch = /<href>([\s\S]*?)<\/href>/i.exec(body);
    const northMatch = /<north>([^<]+)<\/north>/i.exec(body);
    const southMatch = /<south>([^<]+)<\/south>/i.exec(body);
    const eastMatch = /<east>([^<]+)<\/east>/i.exec(body);
    const westMatch = /<west>([^<]+)<\/west>/i.exec(body);
    const rotMatch = /<rotation>([^<]+)<\/rotation>/i.exec(body);

    if (!hrefMatch || !northMatch || !southMatch || !eastMatch || !westMatch) continue;
    const href = hrefMatch[1].trim();
    const north = Number(northMatch[1]);
    const south = Number(southMatch[1]);
    const east = Number(eastMatch[1]);
    const west = Number(westMatch[1]);
    const rotationDeg = rotMatch ? Number(rotMatch[1]) || 0 : 0;

    if (![north, south, east, west].every(Number.isFinite)) continue;
    const imageBytes = findEntryCaseInsensitive(entries, href);
    if (!imageBytes) continue;

    overlays.push({
      name: nameMatch ? nameMatch[1].trim() : `${filename.replace(/\.kmz$/i, '')} #${idx + 1}`,
      href,
      imageBytes,
      mimeType: mimeTypeFromFilename(href),
      bounds: { north, south, east, west },
      rotationDeg,
    });
    idx++;
  }

  if (
    waypoints.length === 0 &&
    polygons.length === 0 &&
    contours.length === 0 &&
    overlays.length === 0
  ) {
    throw new Error(`KMZ archive "${filename}" had no Placemarks or GroundOverlay images.`);
  }

  return { waypoints, polygons, contours, overlays };
}
