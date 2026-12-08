import type { ChartPolygon, DepthContour, LatLon, Waypoint } from '../types/marine';

export interface ParsedSpatialImport {
  waypoints: Waypoint[];
  polygons: ChartPolygon[];
  contours: DepthContour[];
}

export function parseGeoJson(text: string, sourceName = 'GeoJSON'): ParsedSpatialImport {
  const data = JSON.parse(text);
  const features =
    data.type === 'FeatureCollection' && Array.isArray(data.features)
      ? data.features
      : data.type === 'Feature'
        ? [data]
        : [{ type: 'Feature', properties: { name: sourceName }, geometry: data }];

  const waypoints: Waypoint[] = [];
  const polygons: ChartPolygon[] = [];
  const contours: DepthContour[] = [];

  features.forEach((f: any, idx: number) => {
    const geom = f?.geometry;
    if (!geom) return;
    const props = f?.properties || {};
    const name = String(props.name || props.title || `${sourceName} ${idx + 1}`);

    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      const [lon, lat] = geom.coordinates;
      if (typeof lat === 'number' && typeof lon === 'number') {
        waypoints.push({
          id: `wp-${Date.now()}-${idx}`,
          name,
          lat,
          lon,
          type: props.markType || 'waypoint',
          notes: props.notes ? String(props.notes) : undefined,
        });
      }
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      const vertices: LatLon[] = geom.coordinates[0]
        .filter((c: any) => Array.isArray(c) && c.length >= 2)
        .map((c: number[]) => ({ lat: Number(c[1]), lon: Number(c[0]) }));
      if (vertices.length >= 3) {
        const kind: ChartPolygon['kind'] =
          props.kind === 'restricted' || props.kind === 'tss' ? props.kind : 'land';
        polygons.push({
          id: `poly-${Date.now()}-${idx}`,
          name,
          kind,
          vertices,
        });
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      geom.coordinates.forEach((polyCoords: any, pIdx: number) => {
        const ring = polyCoords?.[0];
        if (!Array.isArray(ring)) return;
        const vertices: LatLon[] = ring
          .filter((c: any) => Array.isArray(c) && c.length >= 2)
          .map((c: number[]) => ({ lat: Number(c[1]), lon: Number(c[0]) }));
        if (vertices.length >= 3) {
          const kind: ChartPolygon['kind'] =
            props.kind === 'restricted' || props.kind === 'tss' ? props.kind : 'land';
          polygons.push({
            id: `poly-${Date.now()}-${idx}-${pIdx}`,
            name: `${name} (${pIdx + 1})`,
            kind,
            vertices,
          });
        }
      });
    } else if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
      const pts: LatLon[] = geom.coordinates
        .filter((c: any) => Array.isArray(c) && c.length >= 2)
        .map((c: number[]) => ({ lat: Number(c[1]), lon: Number(c[0]) }));
      if (pts.length >= 2) {
        if (typeof props.depthMeters === 'number') {
          contours.push({
            id: `cnt-${Date.now()}-${idx}`,
            depthMeters: props.depthMeters,
            points: pts,
          });
        } else {
          pts.forEach((p, pIdx) => {
            waypoints.push({
              id: `wp-${Date.now()}-${idx}-${pIdx}`,
              name: `${name} #${pIdx + 1}`,
              lat: p.lat,
              lon: p.lon,
              type: 'waypoint',
            });
          });
        }
      }
    }
  });

  return { waypoints, polygons, contours };
}

export function parseKml(xmlText: string): ParsedSpatialImport {
  const waypoints: Waypoint[] = [];
  const polygons: ChartPolygon[] = [];
  const contours: DepthContour[] = [];

  const placemarkRegex = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = placemarkRegex.exec(xmlText)) !== null) {
    const body = match[1];
    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(body);
    const name = nameMatch ? nameMatch[1].trim() : `KML Feature ${idx + 1}`;
    const coordMatch = /<coordinates>([\s\S]*?)<\/coordinates>/i.exec(body);
    if (!coordMatch) continue;

    const coords = coordMatch[1]
      .trim()
      .split(/\s+/)
      .map((tuple) => {
        const [lonStr, latStr] = tuple.split(',');
        return { lat: Number(latStr), lon: Number(lonStr) };
      })
      .filter((c) => !Number.isNaN(c.lat) && !Number.isNaN(c.lon));

    if (/<Polygon/i.test(body) && coords.length >= 3) {
      polygons.push({
        id: `kml-poly-${Date.now()}-${idx}`,
        name,
        kind: /restricted|exclusion|shoal/i.test(name) ? 'restricted' : 'land',
        vertices: coords,
      });
    } else if (coords.length === 1) {
      waypoints.push({
        id: `kml-wp-${Date.now()}-${idx}`,
        name,
        lat: coords[0].lat,
        lon: coords[0].lon,
        type: 'waypoint',
      });
    } else if (coords.length > 1) {
      coords.forEach((c, cIdx) => {
        waypoints.push({
          id: `kml-wp-${Date.now()}-${idx}-${cIdx}`,
          name: `${name} #${cIdx + 1}`,
          lat: c.lat,
          lon: c.lon,
          type: 'waypoint',
        });
      });
    }
    idx += 1;
  }

  if (waypoints.length === 0 && polygons.length === 0 && contours.length === 0) {
    throw new Error('No valid Placemark geometries found in KML file.');
  }

  return { waypoints, polygons, contours };
}

export function exportGeoJson(waypoints: Waypoint[], polygons: ChartPolygon[]): string {
  const features = [
    ...waypoints.map((w) => ({
      type: 'Feature',
      properties: { name: w.name, markType: w.type, notes: w.notes },
      geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
    })),
    ...polygons.map((p) => ({
      type: 'Feature',
      properties: { name: p.name, kind: p.kind },
      geometry: {
        type: 'Polygon',
        coordinates: [[...p.vertices.map((v) => [v.lon, v.lat]), [p.vertices[0].lon, p.vertices[0].lat]]],
      },
    })),
  ];
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}
