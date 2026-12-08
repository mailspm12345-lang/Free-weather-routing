import type {
  ChartPolygon,
  DepthContour,
  RasterChartLayer,
  Waypoint,
} from '../types/marine';
import {
  parseCalCalibration,
  parseJprCalibration,
  parseOziMapCalibration,
  type ParsedCalibration,
} from './calibration';
import { parseGeoJson, parseKml } from './geojson';
import { parseGpx } from './gpx';
import { fitBoundsFromGcps, parseKapChart } from './kap';
import { parseKmzArchive } from './kmz';

export interface SpatialFileInput {
  name: string;
  bytes: Uint8Array;
}

export interface PendingRasterImage {
  name: string;
  imageUrl: string;
  width: number;
  height: number;
}

export interface SpatialImportOutcome {
  waypoints: Waypoint[];
  replaceWaypoints: boolean;
  polygons: ChartPolygon[];
  contours: DepthContour[];
  rasterCharts: RasterChartLayer[];
  pendingCalibrations: Array<{ filename: string; calibration: ParsedCalibration }>;
  pendingImages: PendingRasterImage[];
  consumedPendingCalFilenames: string[];
  consumedPendingImageNames: string[];
  notes: string[];
  summary: string;
}

function stemName(filename: string): string {
  return filename
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, '')
    .toLowerCase();
}

function baseName(filename: string): string {
  return filename.split(/[\\/]/).pop()!.toLowerCase();
}

function mimeFromImageName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

function isRasterImageFile(name: string): boolean {
  return /\.(png|jpe?g|webp|gif)$/i.test(name);
}

function isCalibrationFile(name: string): boolean {
  return /\.(cal|jpr|map)$/i.test(name);
}

function bytesToBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
  }
  // Fallback for Node unit tests
  let bin = '';
  const limit = Math.min(bytes.length, 4096);
  for (let i = 0; i < limit; i++) bin += String.fromCharCode(bytes[i]);
  return `data:${mimeType};base64,${typeof btoa === 'function' ? btoa(bin) : ''}`;
}

async function rgbaToUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<string> {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
      ctx.putImageData(imgData, 0, 0);
      if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blobUrl = await new Promise<string | null>((resolve) => {
          canvas.toBlob((blob) => {
            resolve(blob ? URL.createObjectURL(blob) : null);
          }, 'image/png');
        });
        if (blobUrl) return blobUrl;
      }
      return canvas.toDataURL('image/png');
    }
  }
  return `rgba://${width}x${height}`;
}

async function measureImageDimensions(
  imageUrl: string,
  fallbackW = 1000,
  fallbackH = 1000
): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined' || !imageUrl || imageUrl.startsWith('rgba://')) {
    return { width: fallbackW, height: fallbackH };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || fallbackW,
        height: img.naturalHeight || fallbackH,
      });
    };
    img.onerror = () => resolve({ width: fallbackW, height: fallbackH });
    img.src = imageUrl;
  });
}

function buildCalibratedLayer(
  cal: ParsedCalibration,
  img: PendingRasterImage,
  idx: number
): RasterChartLayer {
  const width = img.width || cal.width || 1000;
  const height = img.height || cal.height || 1000;
  const bounds =
    cal.refPoints.length >= 2
      ? fitBoundsFromGcps(width, height, cal.refPoints)
      : cal.bounds;

  return {
    id: `raster-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    name: cal.name || img.name,
    format: cal.format,
    width,
    height,
    imageUrl: img.imageUrl,
    bounds,
    visible: true,
    opacity: 0.9,
  };
}

export async function processSpatialImportBatch(
  files: SpatialFileInput[],
  existingPendingCalibrations: Array<{ filename: string; calibration: ParsedCalibration }> = [],
  existingPendingImages: PendingRasterImage[] = []
): Promise<SpatialImportOutcome> {
  const decoder = new TextDecoder('utf-8');
  const waypoints: Waypoint[] = [];
  let replaceWaypoints = false;
  const polygons: ChartPolygon[] = [];
  const contours: DepthContour[] = [];
  const rasterCharts: RasterChartLayer[] = [];
  const notes: string[] = [];

  const batchCalibrations: Array<{ filename: string; calibration: ParsedCalibration }> = [];
  const batchImages: PendingRasterImage[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const lower = file.name.toLowerCase();

    try {
      if (lower.endsWith('.kap') || lower.endsWith('.nos')) {
        const kap = parseKapChart(file.bytes, file.name);
        const imageUrl = await rgbaToUrl(kap.rgba, kap.width, kap.height);
        rasterCharts.push({
          id: `kap-${Date.now()}-${i}`,
          name: kap.name,
          format: 'KAP',
          width: kap.width,
          height: kap.height,
          imageUrl,
          bounds: kap.bounds,
          visible: true,
          opacity: 0.92,
        });
      } else if (lower.endsWith('.kmz')) {
        const kmz = await parseKmzArchive(file.bytes, file.name);
        waypoints.push(...kmz.waypoints);
        polygons.push(...kmz.polygons);
        contours.push(...kmz.contours);
        kmz.overlays.forEach((ov, oIdx) => {
          rasterCharts.push({
            id: `kmz-${Date.now()}-${i}-${oIdx}`,
            name: ov.name,
            format: 'KMZ',
            width: 0,
            height: 0,
            imageUrl: bytesToBlobUrl(ov.imageBytes, ov.mimeType),
            bounds: ov.bounds,
            rotationDeg: ov.rotationDeg,
            visible: true,
            opacity: 0.9,
          });
        });
      } else if (lower.endsWith('.wci')) {
        // Check if wrapped PNG or BSB text header; otherwise explain proprietary SeaClear WCI
        const isPng =
          file.bytes.length >= 8 &&
          file.bytes[0] === 0x89 &&
          file.bytes[1] === 0x50 &&
          file.bytes[2] === 0x4e &&
          file.bytes[3] === 0x47;
        const headAscii = decoder.decode(file.bytes.subarray(0, 64));
        if (!isPng && (headAscii.includes('BSB/') || headAscii.includes('VER/'))) {
          const kap = parseKapChart(file.bytes, file.name);
          const imageUrl = await rgbaToUrl(kap.rgba, kap.width, kap.height);
          rasterCharts.push({
            id: `wci-kap-${Date.now()}-${i}`,
            name: kap.name,
            format: 'KAP',
            width: kap.width,
            height: kap.height,
            imageUrl,
            bounds: kap.bounds,
            visible: true,
            opacity: 0.92,
          });
        } else {
          notes.push(
            `${file.name}: SeaClear .wci är ett stängt binärformat utan öppen specifikation. Ladda upp .kap, .kmz eller .png + .cal/.jpr i stället.`
          );
        }
      } else if (isCalibrationFile(file.name)) {
        const txt = decoder.decode(file.bytes);
        const cal = lower.endsWith('.jpr')
          ? parseJprCalibration(txt, file.name)
          : lower.endsWith('.map')
            ? parseOziMapCalibration(txt, file.name)
            : parseCalCalibration(txt, file.name);
        batchCalibrations.push({ filename: file.name, calibration: cal });
      } else if (isRasterImageFile(file.name)) {
        const url = bytesToBlobUrl(file.bytes, mimeFromImageName(file.name));
        const dims = await measureImageDimensions(url);
        batchImages.push({
          name: file.name,
          imageUrl: url,
          width: dims.width,
          height: dims.height,
        });
      } else if (lower.endsWith('.gpx') || lower.endsWith('.xml')) {
        const wps = parseGpx(decoder.decode(file.bytes));
        waypoints.push(...wps);
        replaceWaypoints = true;
      } else if (lower.endsWith('.kml')) {
        const parsed = parseKml(decoder.decode(file.bytes));
        waypoints.push(...parsed.waypoints);
        polygons.push(...parsed.polygons);
        contours.push(...parsed.contours);
      } else if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
        const parsed = parseGeoJson(decoder.decode(file.bytes), file.name);
        waypoints.push(...parsed.waypoints);
        polygons.push(...parsed.polygons);
        contours.push(...parsed.contours);
      } else {
        notes.push(`Unsupported chart format for ${file.name}.`);
      }
    } catch (err) {
      notes.push(`${file.name}: ${err instanceof Error ? err.message : 'Failed to parse file'}`);
    }
  }

  // Pair calibrations with images (across current batch + pending files from earlier single-file uploads)
  const allCals = [
    ...existingPendingCalibrations.map((c) => ({ ...c, fromPending: true })),
    ...batchCalibrations.map((c) => ({ ...c, fromPending: false })),
  ];
  const allImgs = [
    ...existingPendingImages.map((img) => ({ ...img, fromPending: true })),
    ...batchImages.map((img) => ({ ...img, fromPending: false })),
  ];

  const usedCals = new Set<number>();
  const usedImgs = new Set<number>();
  const consumedPendingCalFilenames: string[] = [];
  const consumedPendingImageNames: string[] = [];

  const pairItems = (cIdx: number, iIdx: number) => {
    usedCals.add(cIdx);
    usedImgs.add(iIdx);
    const c = allCals[cIdx];
    const img = allImgs[iIdx];
    if (c.fromPending) consumedPendingCalFilenames.push(c.filename);
    if (img.fromPending) consumedPendingImageNames.push(img.name);
    rasterCharts.push(buildCalibratedLayer(c.calibration, img, rasterCharts.length));
  };

  // Pass 1: Match by explicit imageFilename inside calibration
  allCals.forEach((c, cIdx) => {
    if (usedCals.has(cIdx) || !c.calibration.imageFilename) return;
    const targetBase = baseName(c.calibration.imageFilename);
    const iIdx = allImgs.findIndex((img, idx) => !usedImgs.has(idx) && baseName(img.name) === targetBase);
    if (iIdx !== -1) pairItems(cIdx, iIdx);
  });

  // Pass 2: Match by identical filename stem (e.g. chart01.png + chart01.cal)
  allCals.forEach((c, cIdx) => {
    if (usedCals.has(cIdx)) return;
    const cStem = stemName(c.filename);
    const iIdx = allImgs.findIndex((img, idx) => !usedImgs.has(idx) && stemName(img.name) === cStem);
    if (iIdx !== -1) pairItems(cIdx, iIdx);
  });

  // Pass 3: If exactly 1 unpaired calibration & 1 unpaired image remain, pair them automatically
  const remCals = allCals.map((_, idx) => idx).filter((idx) => !usedCals.has(idx));
  const remImgs = allImgs.map((_, idx) => idx).filter((idx) => !usedImgs.has(idx));
  if (remCals.length === 1 && remImgs.length === 1) {
    pairItems(remCals[0], remImgs[0]);
  }

  const pendingCalibrations = allCals
    .filter((_, idx) => !usedCals.has(idx))
    .map(({ filename, calibration }) => ({ filename, calibration }));
  const pendingImages = allImgs
    .filter((_, idx) => !usedImgs.has(idx))
    .map(({ name, imageUrl, width, height }) => ({ name, imageUrl, width, height }));

  if (batchCalibrations.length > 0 && pendingCalibrations.some((p) => batchCalibrations.some((b) => b.filename === p.filename))) {
    notes.push(
      `Calibration loaded (${pendingCalibrations.map((p) => p.calibration.imageFilename || p.filename).join(', ')}) — select the matching .png/.jpg image to render it.`
    );
  }
  if (batchImages.length > 0 && pendingImages.some((p) => batchImages.some((b) => b.name === p.name))) {
    notes.push(
      `Image loaded (${pendingImages.map((p) => p.name).join(', ')}) — select the matching .cal or .jpr calibration file to georeference it.`
    );
  }

  const parts: string[] = [];
  if (rasterCharts.length > 0) parts.push(`${rasterCharts.length} raster chart(s)`);
  if (waypoints.length > 0) parts.push(`${waypoints.length} waypoint(s)`);
  if (polygons.length > 0) parts.push(`${polygons.length} polygon(s)`);
  if (contours.length > 0) parts.push(`${contours.length} contour(s)`);

  const summary =
    parts.length > 0
      ? `Imported ${parts.join(', ')}.`
      : notes[0] || 'No georeferenced chart features imported.';

  return {
    waypoints,
    replaceWaypoints,
    polygons,
    contours,
    rasterCharts,
    pendingCalibrations,
    pendingImages,
    consumedPendingCalFilenames,
    consumedPendingImageNames,
    notes,
    summary,
  };
}
