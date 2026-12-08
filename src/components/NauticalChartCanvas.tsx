import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Eye,
  EyeOff,
  Layers,
  LocateFixed,
  MapPinPlus,
  Minus,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatLatLon } from '../engine/navigation';
import { calculateLaylines } from '../engine/tactics';
import { sampleLoadedWeather } from '../engine/weather';
import { useTactiqStore } from '../store/useTactiqStore';
import type { ChartLayersState, LatLon, WeatherSample } from '../types/marine';

interface WindParticle {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

const FIELD_COLS = 28;
const FIELD_ROWS = 18;

export const NauticalChartCanvas: React.FC = () => {
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const spatialInputRef = useRef<HTMLInputElement | null>(null);
  const particlesRef = useRef<WindParticle[]>([]);

  // Precomputed screen-space wind field: [vx0, vy0, vx1, vy1, ...]
  const windFieldRef = useRef<Float32Array>(new Float32Array(FIELD_COLS * FIELD_ROWS * 2));
  const hasWindFieldRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    moved: boolean;
    pendingCenter: LatLon | null;
    rafId: number | null;
  }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
    pendingCenter: null,
    rafId: null,
  });

  const cursorTimerRef = useRef<number | null>(null);
  const cursorRafRef = useRef<number | null>(null);
  const pendingMouseRef = useRef<{ x: number; y: number } | null>(null);

  const [size, setSize] = useState({ width: 960, height: 600 });
  const [layerDrawerOpen, setLayerDrawerOpen] = useState(false);
  const [localCursor, setLocalCursor] = useState<LatLon | null>(null);
  const [rasterLoadTick, setRasterLoadTick] = useState(0);
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  const rasterImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const boat = useTactiqStore((s) => s.boat);
  const chartCenter = useTactiqStore((s) => s.chartCenter);
  const chartZoom = useTactiqStore((s) => s.chartZoom);
  const chartLayers = useTactiqStore((s) => s.chartLayers);
  const polygons = useTactiqStore((s) => s.polygons);
  const depthContours = useTactiqStore((s) => s.depthContours);
  const rasterCharts = useTactiqStore((s) => s.rasterCharts);
  const pendingCalibrations = useTactiqStore((s) => s.pendingCalibrations);
  const pendingRasterImages = useTactiqStore((s) => s.pendingRasterImages);
  const lastChartImportMessage = useTactiqStore((s) => s.lastChartImportMessage);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const activeWeatherModel = useTactiqStore((s) => s.activeWeatherModel);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const activeMarkId = useTactiqStore((s) => s.activeMarkId);
  const polar = useTactiqStore((s) => s.polar);
  const routes = useTactiqStore((s) => s.routes);
  const selectedRouteId = useTactiqStore((s) => s.selectedRouteId);
  const showIsochrones = useTactiqStore((s) => s.showIsochrones);
  const startLine = useTactiqStore((s) => s.startLine);
  const aisTargets = useTactiqStore((s) => s.aisTargets);
  const plotMode = useTactiqStore((s) => s.plotMode);
  const chartAdapter = useTactiqStore((s) => s.chartAdapter);

  const setChartCenter = useTactiqStore((s) => s.setChartCenter);
  const setChartZoom = useTactiqStore((s) => s.setChartZoom);
  const setCursorPos = useTactiqStore((s) => s.setCursorPos);
  const setPlotMode = useTactiqStore((s) => s.setPlotMode);
  const addWaypoint = useTactiqStore((s) => s.addWaypoint);
  const importChartFiles = useTactiqStore((s) => s.importChartFiles);
  const toggleRasterChartVisibility = useTactiqStore((s) => s.toggleRasterChartVisibility);
  const removeRasterChart = useTactiqStore((s) => s.removeRasterChart);
  const focusRasterChart = useTactiqStore((s) => s.focusRasterChart);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);
  const toggleChartLayer = useTactiqStore((s) => s.toggleChartLayer);
  const setChartLayerOpacity = useTactiqStore((s) => s.setChartLayerOpacity);

  // Preload raster chart HTMLImageElements into cache
  useEffect(() => {
    const cache = rasterImageCacheRef.current;
    const activeUrls = new Set(rasterCharts.map((r) => r.imageUrl));
    for (const key of cache.keys()) {
      if (!activeUrls.has(key)) cache.delete(key);
    }
    rasterCharts.forEach((layer) => {
      if (!layer.imageUrl || layer.imageUrl.startsWith('rgba://') || cache.has(layer.imageUrl)) {
        return;
      }
      const img = new Image();
      img.onload = () => setRasterLoadTick((t) => t + 1);
      img.src = layer.imageUrl;
      cache.set(layer.imageUrl, img);
    });
  }, [rasterCharts]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let frameId = 0;
    const obs = new ResizeObserver((entries) => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        for (const entry of entries) {
          const w = Math.max(320, Math.floor(entry.contentRect.width));
          const h = Math.max(260, Math.floor(entry.contentRect.height));
          setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
        }
      });
    });
    obs.observe(el);
    return () => {
      cancelAnimationFrame(frameId);
      obs.disconnect();
    };
  }, []);

  const cosCenterLat = useMemo(
    () => Math.max(0.15, Math.cos((chartCenter.lat * Math.PI) / 180)),
    [chartCenter.lat]
  );

  const screenToLatLon = useCallback(
    (x: number, y: number): LatLon => {
      const dxNm = (x - size.width / 2) / chartZoom;
      const dyNm = (size.height / 2 - y) / chartZoom;
      return {
        lat: chartCenter.lat + dyNm / 60,
        lon: chartCenter.lon + dxNm / (60 * cosCenterLat),
      };
    },
    [size.width, size.height, chartZoom, chartCenter.lat, chartCenter.lon, cosCenterLat]
  );

  const activeMark = useMemo(
    () => waypoints.find((w) => w.id === activeMarkId) || waypoints[0],
    [waypoints, activeMarkId]
  );

  const laylines = useMemo(() => {
    if (!activeMark || !polar) return null;
    return calculateLaylines({
      boat,
      markPosition: activeMark,
      markName: activeMark.name,
      polar,
      currentAdjusted: true,
    });
  }, [boat, activeMark, polar]);

  const cursorWeather: WeatherSample | null = useMemo(() => {
    if (weatherRecords.length === 0) return null;
    const probe = localCursor || boat.position || chartCenter;
    return sampleLoadedWeather(weatherRecords, activeWeatherModel, probe, forecastHourOffset);
  }, [weatherRecords, localCursor, boat.position, chartCenter, activeWeatherModel, forecastHourOffset]);

  useEffect(() => {
    particlesRef.current = Array.from({ length: 140 }, () => ({
      x: Math.random() * size.width,
      y: Math.random() * size.height,
      age: Math.random() * 60,
      maxAge: 45 + Math.random() * 45,
    }));
  }, [size.width, size.height]);

  // LAYER 1: Static / Vector Chart + Precomputed Wind Velocity Field
  useEffect(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const latLonToScreen = (pos: LatLon) => {
      const dxNm = (pos.lon - chartCenter.lon) * 60 * cosCenterLat;
      const dyNm = (pos.lat - chartCenter.lat) * 60;
      return {
        x: size.width / 2 + dxNm * chartZoom,
        y: size.height / 2 - dyNm * chartZoom,
      };
    };

    const hasWeather = weatherRecords.length > 0;

    // 1. Deep Sea Background
    if (chartLayers.satelliteTint) {
      const bgGrad = ctx.createRadialGradient(
        size.width * 0.45,
        size.height * 0.45,
        40,
        size.width * 0.5,
        size.height * 0.5,
        Math.max(size.width, size.height) * 0.75
      );
      bgGrad.addColorStop(0, '#0C1726');
      bgGrad.addColorStop(1, '#070C14');
      ctx.fillStyle = bgGrad;
    } else {
      ctx.fillStyle = '#090F19';
    }
    ctx.fillRect(0, 0, size.width, size.height);

    // 1b. Georeferenced Raster Nautical Charts (KAP, KMZ GroundOverlay, PNG+CAL/JPR)
    if (chartLayers.rasterCharts && rasterCharts.length > 0) {
      const cache = rasterImageCacheRef.current;
      ctx.save();
      for (const layer of rasterCharts) {
        if (!layer.visible) continue;
        const img = cache.get(layer.imageUrl);
        if (!img || !img.complete || img.naturalWidth === 0) continue;

        const nw = latLonToScreen({ lat: layer.bounds.north, lon: layer.bounds.west });
        const se = latLonToScreen({ lat: layer.bounds.south, lon: layer.bounds.east });
        const w = se.x - nw.x;
        const h = se.y - nw.y;
        if (w < 1 || h < 1) continue;
        if (nw.x + w < 0 || nw.y + h < 0 || nw.x > size.width || nw.y > size.height) {
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, layer.opacity * chartLayers.opacity));
        if (layer.rotationDeg) {
          ctx.translate(nw.x + w / 2, nw.y + h / 2);
          ctx.rotate((-layer.rotationDeg * Math.PI) / 180);
          ctx.drawImage(img, -w / 2, -h / 2, w, h);
        } else {
          ctx.drawImage(img, nw.x, nw.y, w, h);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // Precompute O(1) screen-space wind field for particle animator
    if (hasWeather && chartLayers.windParticles) {
      const field = windFieldRef.current;
      let anySample = false;
      for (let r = 0; r < FIELD_ROWS; r++) {
        const py = ((r + 0.5) / FIELD_ROWS) * size.height;
        for (let c = 0; c < FIELD_COLS; c++) {
          const px = ((c + 0.5) / FIELD_COLS) * size.width;
          const geo = screenToLatLon(px, py);
          const w = sampleLoadedWeather(weatherRecords, activeWeatherModel, geo, forecastHourOffset);
          const off = (r * FIELD_COLS + c) * 2;
          if (w) {
            anySample = true;
            const blowRad = (((w.twd + 180) % 360) * Math.PI) / 180;
            const speedPx = 1.1 + w.tws * 0.12;
            field[off] = Math.sin(blowRad) * speedPx;
            field[off + 1] = -Math.cos(blowRad) * speedPx;
          } else {
            field[off] = 0;
            field[off + 1] = 0;
          }
        }
      }
      hasWindFieldRef.current = anySample;
    } else {
      hasWindFieldRef.current = false;
    }

    // 2. Wave height heatmap (only when user weather loaded)
    if (chartLayers.waveHeatmap && hasWeather) {
      ctx.save();
      ctx.globalAlpha = 0.28 * chartLayers.opacity;
      const step = dragRef.current.active ? 84 : 52;
      for (let x = 0; x < size.width; x += step) {
        for (let y = 0; y < size.height; y += step) {
          const p = screenToLatLon(x + step / 2, y + step / 2);
          const w = sampleLoadedWeather(weatherRecords, activeWeatherModel, p, forecastHourOffset);
          if (!w) continue;
          const ratio = Math.min(1, Math.max(0, (w.waveHeightM - 0.4) / 2.2));
          const r = Math.round(24 + ratio * 195);
          const g = Math.round(92 + (1 - Math.abs(ratio - 0.5)) * 75);
          const b = Math.round(180 - ratio * 120);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x, y, step, step);
        }
      }
      ctx.restore();
    }

    // 3. Coordinate Graticule Grid
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 169, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = '10px "JetBrains Mono", monospace';
    const topLeft = screenToLatLon(0, 0);
    const bottomRight = screenToLatLon(size.width, size.height);
    const stepDeg =
      chartZoom > 140
        ? 0.01
        : chartZoom > 55
          ? 0.02
          : chartZoom > 18
            ? 0.1
            : chartZoom > 7
              ? 0.5
              : 2.0;
    const startLat = Math.floor(bottomRight.lat / stepDeg) * stepDeg;
    const startLon = Math.floor(topLeft.lon / stepDeg) * stepDeg;

    ctx.beginPath();
    for (let lat = startLat; lat <= topLeft.lat; lat += stepDeg) {
      const pt = latLonToScreen({ lat, lon: chartCenter.lon });
      ctx.moveTo(0, pt.y);
      ctx.lineTo(size.width, pt.y);
      if (pt.y > 76 && pt.y < size.height - 46) {
        const hemi = lat >= 0 ? 'N' : 'S';
        ctx.fillText(`${Math.abs(lat).toFixed(2)}°${hemi}`, 8, pt.y - 4);
      }
    }
    for (let lon = startLon; lon <= bottomRight.lon; lon += stepDeg) {
      const pt = latLonToScreen({ lat: chartCenter.lat, lon });
      ctx.moveTo(pt.x, 0);
      ctx.lineTo(pt.x, size.height);
      if (pt.x > 420 && pt.x < size.width - 40) {
        const hemi = lon >= 0 ? 'E' : 'W';
        ctx.fillText(`${Math.abs(lon).toFixed(2)}°${hemi}`, pt.x + 4, size.height - 10);
      }
    }
    ctx.stroke();
    ctx.restore();

    // 4. User-Loaded Depth Contours
    if (chartLayers.depthContours && depthContours.length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.65 * chartLayers.opacity;
      for (const contour of depthContours) {
        if (contour.points.length === 0) continue;
        ctx.beginPath();
        contour.points.forEach((pt, idx) => {
          const s = latLonToScreen(pt);
          if (idx === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.strokeStyle =
          contour.depthMeters <= 10
            ? 'rgba(56, 169, 255, 0.45)'
            : 'rgba(56, 169, 255, 0.22)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
        const labelPt = latLonToScreen(contour.points[1] || contour.points[0]);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.7)';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`${contour.depthMeters}m`, labelPt.x + 4, labelPt.y - 4);
      }
      ctx.restore();
    }

    // 5. User-Loaded Land & Restricted Zones
    if (polygons.length > 0) {
      ctx.save();
      for (const poly of polygons) {
        if (poly.kind !== 'land' && !chartLayers.restrictedAreas) continue;
        if (poly.vertices.length < 3) continue;
        ctx.beginPath();
        poly.vertices.forEach((v, idx) => {
          const s = latLonToScreen(v);
          if (idx === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.closePath();

        if (poly.kind === 'land') {
          ctx.fillStyle = '#1B2534';
          ctx.strokeStyle = '#3B4F6B';
          ctx.lineWidth = 1.4;
          ctx.fill();
          ctx.stroke();
        } else if (poly.kind === 'restricted') {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.2;
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
          ctx.strokeStyle = 'rgba(192, 132, 252, 0.4)';
          ctx.setLineDash([6, 6]);
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const cLat = poly.vertices.reduce((a, v) => a + v.lat, 0) / poly.vertices.length;
        const cLon = poly.vertices.reduce((a, v) => a + v.lon, 0) / poly.vertices.length;
        const labelS = latLonToScreen({ lat: cLat, lon: cLon });
        ctx.fillStyle =
          poly.kind === 'land'
            ? '#94A3B8'
            : poly.kind === 'restricted'
              ? '#FCA5A5'
              : '#D8B4FE';
        ctx.font = '600 10px "Manrope", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(poly.name, labelS.x, labelS.y);
      }
      ctx.restore();
    }

    // 6. Wind & Current Vectors (only when user weather loaded)
    if (hasWeather && (chartLayers.windVectors || chartLayers.currentVectors)) {
      ctx.save();
      ctx.globalAlpha = 0.8 * chartLayers.opacity;
      const gridStep = 110;
      for (let x = 55; x < size.width - 30; x += gridStep) {
        for (let y = 55; y < size.height - 30; y += gridStep) {
          const p = screenToLatLon(x, y);
          const w = sampleLoadedWeather(weatherRecords, activeWeatherModel, p, forecastHourOffset);
          if (!w) continue;

          if (chartLayers.windVectors) {
            const blowRad = (((w.twd + 180) % 360) * Math.PI) / 180;
            const len = Math.min(26, 10 + w.tws * 0.65);
            const ex = x + Math.sin(blowRad) * len;
            const ey = y - Math.cos(blowRad) * len;
            ctx.strokeStyle =
              w.tws >= 18 ? '#F59E0B' : w.tws >= 14 ? '#38A9FF' : '#7DD3FC';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(ex, ey);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(ex, ey, 2, 0, Math.PI * 2);
            ctx.fillStyle = ctx.strokeStyle;
            ctx.fill();
          }

          if (chartLayers.currentVectors && w.currentDriftKts > 0) {
            const curRad = (w.currentSetDeg * Math.PI) / 180;
            const cLen = 8 + w.currentDriftKts * 18;
            const cx = x + 12;
            const cy = y + 12;
            const ex = cx + Math.sin(curRad) * cLen;
            const ey = cy - Math.cos(curRad) * cLen;
            ctx.strokeStyle = '#2DD4BF';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(ex, ey);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    // 7. Isochrones & Candidate Routes
    if (chartLayers.routeOverlay && routes.length > 0) {
      const selectedRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];

      if (showIsochrones && selectedRoute) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 169, 255, 0.22)';
        ctx.lineWidth = 1;
        for (const wave of selectedRoute.isochrones) {
          if (wave.points.length < 2) continue;
          ctx.beginPath();
          wave.points.forEach((p, idx) => {
            const s = latLonToScreen(p);
            if (idx === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const route of routes) {
        const isSel = route.id === selectedRoute?.id;
        ctx.save();
        ctx.strokeStyle = isSel
          ? '#38A9FF'
          : route.modelId === 'ENSEMBLE'
            ? 'rgba(34, 197, 94, 0.55)'
            : 'rgba(245, 158, 11, 0.5)';
        ctx.lineWidth = isSel ? 2.6 : 1.4;
        if (!isSel) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        route.nodes.forEach((n, idx) => {
          const s = latLonToScreen(n);
          if (idx === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8. Waypoints & Course Rhumb Lines
    if (waypoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      waypoints.forEach((wp, idx) => {
        const s = latLonToScreen(wp);
        if (idx === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      for (const wp of waypoints) {
        const s = latLonToScreen(wp);
        const isActive = wp.id === activeMarkId;
        ctx.beginPath();
        ctx.arc(s.x, s.y, isActive ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = isActive ? '#F59E0B' : '#E2E8F0';
        ctx.fill();
        ctx.strokeStyle = '#090D14';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = isActive ? '#FCD34D' : '#CBD5E1';
        ctx.font = '600 11px "Manrope", sans-serif';
        ctx.fillText(wp.name, s.x + 9, s.y + 4);
      }
      ctx.restore();
    }

    // 9. Current-Adjusted Laylines
    if (chartLayers.laylines && laylines) {
      const mS = latLonToScreen(laylines.markPosition);
      const pS = latLonToScreen(laylines.portLaylineOrigin);
      const stS = latLonToScreen(laylines.starboardLaylineOrigin);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
      ctx.beginPath();
      ctx.moveTo(mS.x, mS.y);
      ctx.lineTo(pS.x, pS.y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.78)';
      ctx.beginPath();
      ctx.moveTo(mS.x, mS.y);
      ctx.lineTo(stS.x, stS.y);
      ctx.stroke();
      ctx.restore();
    }

    // 10. Start Line
    if (startLine.committeeBoat && startLine.pinEnd) {
      const rcS = latLonToScreen(startLine.committeeBoat);
      const pinS = latLonToScreen(startLine.pinEnd);
      ctx.save();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pinS.x, pinS.y);
      ctx.lineTo(rcS.x, rcS.y);
      ctx.stroke();

      ctx.fillStyle = '#FACC15';
      ctx.fillRect(rcS.x - 4, rcS.y - 4, 8, 8);
      ctx.beginPath();
      ctx.arc(pinS.x, pinS.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText('RC', rcS.x + 7, rcS.y + 3);
      ctx.fillText('PIN', pinS.x - 24, pinS.y + 3);
      ctx.restore();
    }

    // 11. AIS & Fleet Targets
    if (chartLayers.aisTargets && aisTargets.length > 0) {
      ctx.save();
      for (const t of aisTargets) {
        const s = latLonToScreen(t.position);
        if (t.trackHistory.length > 1) {
          ctx.strokeStyle = t.teamColor || 'rgba(148, 163, 184, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          t.trackHistory.forEach((pt, idx) => {
            const hs = latLonToScreen(pt);
            if (idx === 0) ctx.moveTo(hs.x, hs.y);
            else ctx.lineTo(hs.x, hs.y);
          });
          ctx.stroke();
        }

        const cogRad = (t.cog * Math.PI) / 180;
        const vecLen = t.sog * 2.2;
        ctx.strokeStyle =
          t.riskLevel === 'Collision Risk'
            ? '#EF4444'
            : t.isCompetitor
              ? t.teamColor || '#F59E0B'
              : '#94A3B8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + Math.sin(cogRad) * vecLen, s.y - Math.cos(cogRad) * vecLen);
        ctx.stroke();

        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(cogRad);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 5);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fillStyle =
          t.riskLevel === 'Collision Risk'
            ? '#EF4444'
            : t.isCompetitor
              ? t.teamColor || '#F59E0B'
              : '#64748B';
        ctx.fill();
        ctx.restore();

        if (t.riskLevel === 'Collision Risk') {
          ctx.beginPath();
          ctx.arc(s.x, s.y, 13, 0, Math.PI * 2);
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        ctx.fillStyle = '#E2E8F0';
        ctx.font = '10px "Manrope", sans-serif';
        ctx.fillText(t.name, s.x + 8, s.y - 4);
      }
      ctx.restore();
    }

    // 12. Own Vessel Icon
    if (boat.position) {
      const bs = latLonToScreen(boat.position);
      const hdgRad = ((boat.headingTrue ?? 0) * Math.PI) / 180;
      const cogRad = ((boat.cog ?? boat.headingTrue ?? 0) * Math.PI) / 180;

      ctx.save();
      if (boat.headingTrue !== null) {
        ctx.strokeStyle = '#38A9FF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bs.x, bs.y);
        ctx.lineTo(bs.x + Math.sin(hdgRad) * 44, bs.y - Math.cos(hdgRad) * 44);
        ctx.stroke();
      }

      if (boat.cog !== null) {
        ctx.strokeStyle = '#F59E0B';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(bs.x, bs.y);
        ctx.lineTo(bs.x + Math.sin(cogRad) * 44, bs.y - Math.cos(cogRad) * 44);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.translate(bs.x, bs.y);
      ctx.rotate(hdgRad);
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.quadraticCurveTo(6.5, 0, 5, 10);
      ctx.lineTo(-5, 10);
      ctx.quadraticCurveTo(-6.5, 0, 0, -11);
      ctx.closePath();
      ctx.fillStyle = '#38A9FF';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }, [
    size,
    boat,
    chartCenter,
    chartZoom,
    cosCenterLat,
    screenToLatLon,
    chartLayers,
    polygons,
    depthContours,
    rasterCharts,
    rasterLoadTick,
    weatherRecords,
    activeWeatherModel,
    forecastHourOffset,
    waypoints,
    activeMarkId,
    laylines,
    routes,
    selectedRouteId,
    showIsochrones,
    startLine,
    aisTargets,
  ]);

  // LAYER 2: Lightweight Wind Particle Animator (O(1) velocity grid lookup, zero static redraws)
  useEffect(() => {
    const canvas = particleCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!chartLayers.windParticles || weatherRecords.length === 0 || prefersReducedMotion) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      return;
    }

    let rafId = 0;
    let lastDraw = 0;

    const tick = (now: number) => {
      if (now - lastDraw >= 33) {
        lastDraw = now;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.width, size.height);

        if (hasWindFieldRef.current) {
          const field = windFieldRef.current;
          ctx.globalAlpha = 0.55 * chartLayers.opacity;
          ctx.strokeStyle = '#7DD3FC';
          ctx.lineWidth = 1.25;
          ctx.beginPath();

          const particles = particlesRef.current;
          for (let i = 0; i < particles.length; i++) {
            const pt = particles[i];
            const col = Math.min(
              FIELD_COLS - 1,
              Math.max(0, Math.floor((pt.x / size.width) * FIELD_COLS))
            );
            const row = Math.min(
              FIELD_ROWS - 1,
              Math.max(0, Math.floor((pt.y / size.height) * FIELD_ROWS))
            );
            const off = (row * FIELD_COLS + col) * 2;
            const vx = field[off];
            const vy = field[off + 1];
            if (vx === 0 && vy === 0) continue;

            const nx = pt.x + vx;
            const ny = pt.y + vy;
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(nx + vx * 2.2, ny + vy * 2.2);

            pt.x = nx;
            pt.y = ny;
            pt.age += 1;
            if (
              pt.age > pt.maxAge ||
              pt.x < 0 ||
              pt.x > size.width ||
              pt.y < 0 ||
              pt.y > size.height
            ) {
              pt.x = Math.random() * size.width;
              pt.y = Math.random() * size.height;
              pt.age = 0;
            }
          }
          ctx.stroke();
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [size.width, size.height, chartLayers.windParticles, chartLayers.opacity, weatherRecords.length]);

  useEffect(() => {
    return () => {
      if (dragRef.current.rafId !== null) cancelAnimationFrame(dragRef.current.rafId);
      if (cursorRafRef.current !== null) cancelAnimationFrame(cursorRafRef.current);
      if (cursorTimerRef.current !== null) window.clearTimeout(cursorTimerRef.current);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current.active = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    dragRef.current.moved = false;
    dragRef.current.pendingCenter = { ...chartCenter };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Throttle cursor coordinate readout via rAF, and sync global store only when idle
    pendingMouseRef.current = { x, y };
    if (cursorRafRef.current === null) {
      cursorRafRef.current = requestAnimationFrame(() => {
        cursorRafRef.current = null;
        if (pendingMouseRef.current) {
          const geo = screenToLatLon(pendingMouseRef.current.x, pendingMouseRef.current.y);
          setLocalCursor(geo);
          if (cursorTimerRef.current !== null) window.clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = window.setTimeout(() => {
            setCursorPos(geo);
          }, 150);
        }
      });
    }

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.hypot(dx, dy) > 2) dragRef.current.moved = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    const base = dragRef.current.pendingCenter || chartCenter;
    const cLat = Math.max(0.15, Math.cos((base.lat * Math.PI) / 180));
    dragRef.current.pendingCenter = {
      lat: Math.max(-85, Math.min(85, base.lat + dy / (60 * chartZoom))),
      lon: base.lon - dx / (60 * cLat * chartZoom),
    };

    if (dragRef.current.rafId === null) {
      dragRef.current.rafId = requestAnimationFrame(() => {
        dragRef.current.rafId = null;
        if (dragRef.current.pendingCenter) {
          setChartCenter(dragRef.current.pendingCenter);
        }
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasClick = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;
    if (dragRef.current.pendingCenter) {
      setChartCenter(dragRef.current.pendingCenter);
      dragRef.current.pendingCenter = null;
    }
    if (wasClick && plotMode) {
      const rect = e.currentTarget.getBoundingClientRect();
      const pos = screenToLatLon(e.clientX - rect.left, e.clientY - rect.top);
      addWaypoint({
        name: `WPT ${waypoints.length + 1}`,
        lat: Number(pos.lat.toFixed(5)),
        lon: Number(pos.lon.toFixed(5)),
        type: 'waypoint',
      });
      setPlotMode(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setChartZoom(chartZoom * factor);
  };

  const handleIncomingFileList = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const items = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
      }))
    );
    setDismissedNotice(null);
    await importChartFiles(items);
  };

  const handleSpatialUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    await handleIncomingFileList(files);
  };

  const handleChartDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files?.length) {
      await handleIncomingFileList(e.dataTransfer.files);
    }
  };

  const isBlankChart =
    !boat.position &&
    waypoints.length === 0 &&
    polygons.length === 0 &&
    aisTargets.length === 0 &&
    rasterCharts.length === 0 &&
    pendingCalibrations.length === 0 &&
    pendingRasterImages.length === 0;

  const layerItems: Array<{ key: keyof Omit<ChartLayersState, 'opacity'>; label: string }> = [
    { key: 'rasterCharts', label: 'Raster Charts (KAP/KMZ/PNG)' },
    { key: 'windParticles', label: 'Wind Particles' },
    { key: 'windVectors', label: 'Wind Vectors' },
    { key: 'currentVectors', label: 'Current Vectors' },
    { key: 'waveHeatmap', label: 'Wave Heatmap' },
    { key: 'depthContours', label: 'Depth Contours' },
    { key: 'restrictedAreas', label: 'Restricted & TSS' },
    { key: 'aisTargets', label: 'AIS & Fleet' },
    { key: 'laylines', label: 'Laylines' },
    { key: 'routeOverlay', label: 'Weather Routes' },
  ];

  const showNotice =
    lastChartImportMessage && lastChartImportMessage !== dismissedNotice;

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleChartDrop}
      className="relative w-full h-full overflow-hidden bg-[#090D14] select-none"
      data-testid="nautical-chart-container"
    >
      <canvas
        ref={staticCanvasRef}
        data-testid="nautical-chart-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          if (!dragRef.current.active) {
            setLocalCursor(null);
            setCursorPos(null);
          }
        }}
        onWheel={handleWheel}
        className={`w-full h-full block ${plotMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
      />

      <canvas
        ref={particleCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full block"
      />

      {/* Top-Left Chart Provenance Notice */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1 bg-[#090D14]/92 border border-[#263345] rounded-md px-3 py-2 text-[11px] text-slate-300">
        <div className="flex items-center gap-2 font-mono">
          <span className="text-[#38A9FF] font-semibold">{chartAdapter}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>
            {rasterCharts.length > 0 && polygons.length > 0
              ? `${rasterCharts.length} Raster + ${polygons.length} Polygons`
              : rasterCharts.length > 0
                ? `${rasterCharts.length} Raster Chart${rasterCharts.length > 1 ? 's' : ''}`
                : polygons.length > 0
                  ? `${polygons.length} User Polygons`
                  : 'Blank Vector Canvas'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-slate-400 font-mono">
          <span>
            Weather: {weatherRecords.length > 0 ? `${activeWeatherModel} (+${String(forecastHourOffset).padStart(2, '0')}h)` : 'None Loaded'}
          </span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>
            GPS {boat.gpsQuality}
            {boat.hdop !== null ? ` (HDOP ${boat.hdop})` : ''}
          </span>
        </div>
      </div>

      {/* Chart Import Status Banner */}
      {showNotice && (
        <div
          role="status"
          data-testid="chart-import-status"
          className="absolute bottom-12 left-3 z-20 max-w-md flex items-start gap-2 bg-[#111827]/95 border border-[#38A9FF]/50 rounded-md px-3 py-2 text-xs text-slate-200 shadow-lg"
        >
          <span className="flex-1 leading-snug">{lastChartImportMessage}</span>
          <button
            type="button"
            onClick={() => setDismissedNotice(lastChartImportMessage)}
            aria-label="Dismiss chart import message"
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Empty Chart Onboarding Overlay */}
      {isBlankChart && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-md bg-[#111827]/95 border border-[#263345] rounded-lg p-5 text-center space-y-3 shadow-2xl">
            <div className="font-display text-base font-semibold text-white">
              Blank Nautical Workspace Ready
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Import or drop <span className="text-slate-200">.kap</span>,{' '}
              <span className="text-slate-200">.kmz</span>,{' '}
              <span className="text-slate-200">.png + .cal / .jpr</span>,{' '}
              <span className="text-slate-200">.gpx</span>,{' '}
              <span className="text-slate-200">.geojson</span>, or{' '}
              <span className="text-slate-200">.kml</span> charts, set vessel position, or plot waypoints directly on the grid.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => spatialInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Charts / Maps</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('instruments')}
                className="px-3 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs text-slate-200 hover:border-[#38A9FF]"
              >
                Set Boat Position / NMEA
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top-Right Chart Toolbar */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5">
        <input
          ref={spatialInputRef}
          data-testid="spatial-file-input"
          type="file"
          multiple
          accept=".kap,.nos,.kmz,.cal,.jpr,.map,.png,.jpg,.jpeg,.webp,.gif,.wci,.gpx,.xml,.geojson,.json,.kml"
          onChange={handleSpatialUpload}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => spatialInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#111827]/95 border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]/60 whitespace-nowrap shrink-0"
          title="Import KAP, KMZ, PNG+CAL/JPR, GPX, GeoJSON, or KML"
        >
          <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
          <span className="hidden md:inline">Import Map</span>
        </button>

        <button
          type="button"
          onClick={() => setPlotMode(!plotMode)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            plotMode
              ? 'bg-[#38A9FF] text-[#090D14] border-[#38A9FF]'
              : 'bg-[#111827]/95 text-slate-200 border-[#263345] hover:border-[#38A9FF]/60'
          }`}
          aria-label="Plot Waypoint on Chart"
        >
          <MapPinPlus className="w-3.5 h-3.5" />
          <span>{plotMode ? 'Click Chart to Drop' : 'Plot Waypoint'}</span>
        </button>

        <button
          type="button"
          disabled={!boat.position}
          onClick={() => boat.position && setChartCenter(boat.position)}
          className="p-1.5 rounded-md bg-[#111827]/95 text-slate-200 border border-[#263345] hover:border-[#38A9FF]/60 disabled:opacity-40"
          aria-label="Center on Boat"
          title={boat.position ? 'Center on Boat' : 'No boat position set'}
        >
          <LocateFixed className="w-4 h-4" />
        </button>

        <div className="flex items-center bg-[#111827]/95 border border-[#263345] rounded-md overflow-hidden">
          <button
            type="button"
            onClick={() => setChartZoom(chartZoom * 1.25)}
            className="p-1.5 text-slate-200 hover:bg-[#151E2B]"
            aria-label="Zoom In"
          >
            <Plus className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-[#263345]" />
          <button
            type="button"
            onClick={() => setChartZoom(chartZoom * 0.8)}
            className="p-1.5 text-slate-200 hover:bg-[#151E2B]"
            aria-label="Zoom Out"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setLayerDrawerOpen((v) => !v)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            layerDrawerOpen
              ? 'bg-[#151E2B] text-[#38A9FF] border-[#38A9FF]/60'
              : 'bg-[#111827]/95 text-slate-200 border-[#263345] hover:border-[#38A9FF]/60'
          }`}
          aria-label="Toggle Chart Layers"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Layers</span>
        </button>
      </div>

      {/* Layer Drawer */}
      {layerDrawerOpen && (
        <div className="absolute top-13 right-3 w-64 bg-[#111827]/98 border border-[#263345] rounded-md p-3 shadow-xl z-20">
          <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-[#263345]">
            <span className="text-xs font-semibold text-slate-100">Chart & Weather Overlays</span>
            <span className="text-[11px] font-mono text-slate-400">
              {Math.round(chartLayers.opacity * 100)}%
            </span>
          </div>
          <div className="mb-2.5">
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="overlay-opacity">
              Overlay Opacity
            </label>
            <input
              id="overlay-opacity"
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={chartLayers.opacity}
              onChange={(e) => setChartLayerOpacity(Number(e.target.value))}
              className="w-full accent-[#38A9FF]"
            />
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {layerItems.map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between text-xs text-slate-300 cursor-pointer py-0.5 hover:text-white"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={chartLayers[item.key]}
                  onChange={() => toggleChartLayer(item.key)}
                  className="accent-[#38A9FF]"
                />
              </label>
            ))}
          </div>

          {rasterCharts.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-[#263345] space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">
                Loaded Raster Charts ({rasterCharts.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {rasterCharts.map((rc) => (
                  <div
                    key={rc.id}
                    className="flex items-center justify-between gap-1.5 text-[11px] bg-[#0C121C] border border-[#263345] rounded px-2 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => focusRasterChart(rc.id)}
                      className="truncate text-left text-slate-200 hover:text-[#38A9FF] flex-1"
                      title={`Center on ${rc.name} (${rc.format})`}
                    >
                      {rc.name}
                    </button>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">{rc.format}</span>
                    <button
                      type="button"
                      onClick={() => toggleRasterChartVisibility(rc.id)}
                      aria-label={`${rc.visible ? 'Hide' : 'Show'} ${rc.name}`}
                      className="text-slate-400 hover:text-white shrink-0"
                    >
                      {rc.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRasterChart(rc.id)}
                      aria-label={`Remove ${rc.name}`}
                      className="text-slate-400 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Cursor Probe & Weather Readout */}
      <div className="pointer-events-none absolute bottom-3 left-3 bg-[#090D14]/92 border border-[#263345] rounded-md px-3 py-1.5 text-[11px] font-mono text-slate-300 flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-slate-400">
          <Compass className="w-3.5 h-3.5 text-[#38A9FF]" />
          {formatLatLon(localCursor || boat.position)}
        </span>
        {cursorWeather && (
          <>
            <span className="text-slate-600">|</span>
            <span>
              TWD {cursorWeather.twd.toFixed(0)}° / {cursorWeather.tws.toFixed(1)} kt
            </span>
            <span className="text-slate-600">|</span>
            <span>Wave {cursorWeather.waveHeightM.toFixed(2)}m</span>
            <span className="text-slate-600">|</span>
            <span>
              Cur {cursorWeather.currentSetDeg.toFixed(0)}° / {cursorWeather.currentDriftKts.toFixed(2)} kt
            </span>
          </>
        )}
      </div>
    </div>
  );
};
