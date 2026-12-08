import type { Waypoint } from '../types/marine';

export function exportGpx(waypoints: Waypoint[], routeName = 'TACTIQ Marine Route'): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const wptXml = waypoints
    .map(
      (w) =>
        `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">\n    <name>${esc(w.name)}</name>\n    <type>${esc(w.type)}</type>\n  </wpt>`
    )
    .join('\n');

  const rtePtsXml = waypoints
    .map(
      (w) =>
        `    <rtept lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">\n      <name>${esc(w.name)}</name>\n    </rtept>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TACTIQ MARINE" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(routeName)}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
${wptXml}
  <rte>
    <name>${esc(routeName)}</name>
${rtePtsXml}
  </rte>
</gpx>`;
}

export function parseGpx(xmlText: string): Waypoint[] {
  const results: Waypoint[] = [];
  const tagRegex = /<(wpt|rtept|trkpt)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  let idx = 1;

  while ((match = tagRegex.exec(xmlText)) !== null) {
    const attrs = match[2];
    const inner = match[3];
    const latMatch = /lat\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const lonMatch = /lon\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!latMatch || !lonMatch) continue;

    const lat = Number(latMatch[1]);
    const lon = Number(lonMatch[1]);
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;

    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(inner);
    const name = nameMatch ? nameMatch[1].trim() : `GPX-${idx}`;

    results.push({
      id: `gpx-${Date.now()}-${idx}`,
      name,
      lat,
      lon,
      type: 'waypoint',
    });
    idx += 1;
  }

  if (results.length === 0) {
    throw new Error('No <wpt>, <rtept>, or <trkpt> coordinates found in GPX file.');
  }

  return results;
}

import { bearingDeg, distanceNm } from './navigation';
import type { RaceRecordingFrame } from '../types/marine';

export function parseGpxToReplayFrames(xmlText: string): RaceRecordingFrame[] {
  const trkRegex = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/gi;
  const rawPts: Array<{ lat: number; lon: number; timeMs: number }> = [];
  let match: RegExpExecArray | null;
  let fallbackTime = Date.now();

  while ((match = trkRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const inner = match[2];
    const latMatch = /lat\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const lonMatch = /lon\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!latMatch || !lonMatch) continue;
    const lat = Number(latMatch[1]);
    const lon = Number(lonMatch[1]);
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
    const timeMatch = /<time>([\s\S]*?)<\/time>/i.exec(inner);
    const parsedTime = timeMatch ? Date.parse(timeMatch[1].trim()) : NaN;
    const timeMs = Number.isNaN(parsedTime) ? fallbackTime + rawPts.length * 10000 : parsedTime;
    rawPts.push({ lat, lon, timeMs });
  }

  if (rawPts.length < 2) {
    throw new Error('GPX replay import requires at least 2 <trkpt> trackpoints.');
  }

  const startMs = rawPts[0].timeMs;
  return rawPts.map((pt, i) => {
    const prev = i > 0 ? rawPts[i - 1] : pt;
    const dtHours = Math.max(1 / 3600, (pt.timeMs - prev.timeMs) / 3600_000);
    const dist = i > 0 ? distanceNm(prev, pt) : 0;
    const sog = i > 0 ? Number((dist / dtHours).toFixed(2)) : 0;
    const cog = i > 0 && dist > 0.0005 ? Number(bearingDeg(prev, pt).toFixed(1)) : 0;
    return {
      index: i,
      timestampIso: new Date(pt.timeMs).toISOString(),
      elapsedSec: Math.round((pt.timeMs - startMs) / 1000),
      position: { lat: pt.lat, lon: pt.lon },
      headingTrue: cog,
      cog,
      sog,
      bsp: sog,
      targetBsp: sog,
      twd: 0,
      tws: 0,
      twa: 0,
      vmg: sog,
      targetVmg: sog,
      competitors: [],
    };
  });
}

