import React, { memo, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { exportGeoJson } from '../engine/geojson';
import { exportGpx } from '../engine/gpx';
import { bearingDeg, distanceNm } from '../engine/navigation';
import { getOptimalVmg } from '../engine/polar';
import { analyzeStartLine } from '../engine/tactics';
import { useTactiqStore } from '../store/useTactiqStore';

export const RightContextPanel: React.FC = memo(() => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const projectTitle = useTactiqStore((s) => s.projectTitle);
  const rightPanelWidth = useTactiqStore((s) => s.rightPanelWidth);
  const setRightPanelWidth = useTactiqStore((s) => s.setRightPanelWidth);
  const boat = useTactiqStore((s) => s.boat);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const polygons = useTactiqStore((s) => s.polygons);
  const activeMarkId = useTactiqStore((s) => s.activeMarkId);
  const routes = useTactiqStore((s) => s.routes);
  const selectedRouteId = useTactiqStore((s) => s.selectedRouteId);
  const aisTargets = useTactiqStore((s) => s.aisTargets);
  const alarms = useTactiqStore((s) => s.alarms);
  const polar = useTactiqStore((s) => s.polar);
  const startLine = useTactiqStore((s) => s.startLine);

  const setActiveMarkId = useTactiqStore((s) => s.setActiveMarkId);
  const removeWaypoint = useTactiqStore((s) => s.removeWaypoint);
  const importChartFiles = useTactiqStore((s) => s.importChartFiles);
  const recalculateRoutes = useTactiqStore((s) => s.recalculateRoutes);
  const setSelectedRouteId = useTactiqStore((s) => s.setSelectedRouteId);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);

  const activeMark = useMemo(
    () => waypoints.find((w) => w.id === activeMarkId) || waypoints[0],
    [waypoints, activeMarkId]
  );
  const vmgTargets = useMemo(
    () => (polar && boat.tws !== null ? getOptimalVmg(polar, boat.tws) : null),
    [polar, boat.tws]
  );
  const lineSummary = useMemo(
    () => analyzeStartLine(startLine, boat),
    [startLine, boat]
  );

  const activeAlarms = useMemo(() => {
    let minCpa: number | null = null;
    for (let i = 0; i < aisTargets.length; i++) {
      const cpa = aisTargets[i].cpaNm;
      if (cpa !== undefined && (minCpa === null || cpa < minCpa)) {
        minCpa = cpa;
      }
    }
    return alarms.filter((a) => {
      if (!a.enabled) return false;
      let val: number | null = null;
      if (a.metric === 'depthMeters') val = boat.depthMeters;
      else if (a.metric === 'tws') val = boat.tws;
      else if (a.metric === 'dataAgeSeconds') val = boat.dataAgeSeconds;
      else val = minCpa;
      if (val === null) return false;
      return a.operator === '<' ? val < a.threshold : val > a.threshold;
    });
  }, [alarms, aisTargets, boat.depthMeters, boat.tws, boat.dataAgeSeconds]);

  const handleExportGpx = () => {
    const xml = exportGpx(waypoints, projectTitle || 'TACTIQ Course');
    const blob = new Blob([xml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tactiq-course.gpx';
    a.click();
    URL.revokeObjectURL(url);
    setImportStatus(`Exported ${waypoints.length} waypoints to GPX 1.1.`);
  };

  const handleExportGeoJson = () => {
    const text = exportGeoJson(waypoints, polygons);
    const blob = new Blob([text], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tactiq-chart-data.geojson';
    a.click();
    URL.revokeObjectURL(url);
    setImportStatus(`Exported ${waypoints.length} waypoints and ${polygons.length} polygons to GeoJSON.`);
  };

  const handleImportSpatial = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;
    try {
      const items = await Promise.all(
        fileList.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        }))
      );
      const outcome = await importChartFiles(items);
      setImportStatus(
        outcome.notes.length > 0
          ? `${outcome.summary} ${outcome.notes.join(' ')}`
          : outcome.summary
      );
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Spatial import failed.');
    }
  };

  const startResize = (e: React.MouseEvent) => {
    const startX = e.clientX;
    const startW = rightPanelWidth;
    const onMove = (ev: MouseEvent) => setRightPanelWidth(startW + (startX - ev.clientX));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <aside
      aria-label="Context Inspector"
      style={{ width: rightPanelWidth }}
      className="shrink-0 bg-[#0C121C] border-l border-[#263345] flex relative overflow-hidden"
    >
      <div
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Right Inspector"
        className="w-1.5 h-full cursor-ew-resize hover:bg-[#38A9FF]/40 transition-colors shrink-0"
      />

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {activeAlarms.length > 0 && (
          <div className="bg-rose-950/50 border border-rose-500/50 rounded-md p-2.5 text-xs text-rose-200 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Active Marine Alarm</span>
            </div>
            {activeAlarms.map((a) => (
              <div key={a.id} className="font-mono text-[11px]">
                {a.label}: threshold {a.operator} {a.threshold} {a.unit}
              </div>
            ))}
          </div>
        )}

        {/* Active Mark & Tactical Targets */}
        <section className="space-y-2 pb-3 border-b border-[#263345]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Active Mark & Targets</h2>
            <button
              type="button"
              onClick={() => setActiveModule('tactics')}
              className="text-[11px] text-[#38A9FF] hover:underline"
            >
              Open Tactics
            </button>
          </div>
          {activeMark ? (
            <div className="bg-[#111827] border border-[#263345] rounded-md p-2.5 space-y-1.5 text-xs">
              <div className="font-medium text-slate-100">{activeMark.name}</div>
              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px]">
                <div>
                  <span className="text-slate-400">BRG </span>
                  <span className="text-slate-100">
                    {boat.position ? `${bearingDeg(boat.position, activeMark).toFixed(0)}°` : '--'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">DIST </span>
                  <span className="text-slate-100">
                    {boat.position ? `${distanceNm(boat.position, activeMark).toFixed(2)} nm` : '--'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">UP TWA </span>
                  <span className="text-[#38A9FF]">
                    {vmgTargets ? `${vmgTargets.upwindTwa.toFixed(1)}°` : '--'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">TGT VMG </span>
                  <span className="text-emerald-400">
                    {vmgTargets ? `${vmgTargets.upwindVmg.toFixed(2)} kt` : '--'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              No waypoints plotted yet. Drop a mark on the chart or import GPX/GeoJSON.
            </div>
          )}
        </section>

        {/* Start Line Snapshot */}
        <section className="space-y-2 pb-3 border-b border-[#263345]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Start Line Snapshot</h2>
            <button
              type="button"
              onClick={() => setActiveModule('startline')}
              className="text-[11px] text-[#38A9FF] hover:underline"
            >
              Start Console
            </button>
          </div>
          {lineSummary ? (
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums bg-[#111827] border border-[#263345] rounded-md p-2.5">
              <div>
                <div className="text-slate-400">FAVORED</div>
                <div className="text-amber-400 font-semibold">{lineSummary.favoredEnd}</div>
              </div>
              <div>
                <div className="text-slate-400">BIAS</div>
                <div className="text-slate-100">
                  {lineSummary.biasDeg.toFixed(1)}° / {lineSummary.biasMeters.toFixed(0)}m
                </div>
              </div>
              <div>
                <div className="text-slate-400">DIST TO LINE</div>
                <div className="text-slate-100">{lineSummary.distanceToLineM.toFixed(0)} m</div>
              </div>
              <div>
                <div className="text-slate-400">TIME TO BURN</div>
                <div className={lineSummary.timeToBurnSec >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {lineSummary.timeToBurnSec >= 0 ? '+' : ''}
                  {lineSummary.timeToBurnSec.toFixed(0)} s
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Pin & Committee ends plus GPS/TWD required for start line calculations.
            </div>
          )}
        </section>

        {/* Weather Routing Candidates */}
        <section className="space-y-2 pb-3 border-b border-[#263345]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Routing Candidates</h2>
            <button
              type="button"
              onClick={recalculateRoutes}
              className="flex items-center gap-1 text-[11px] text-[#38A9FF] hover:underline"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Calculate</span>
            </button>
          </div>
          {routes.length === 0 ? (
            <div className="text-xs text-slate-400">
              No routes computed. Add polar, GRIB/CSV weather, and destination mark.
            </div>
          ) : (
            <div className="space-y-1.5">
              {routes.map((r) => {
                const sel = r.id === selectedRouteId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRouteId(r.id)}
                    className={`w-full text-left p-2 rounded-md border text-xs transition-colors ${
                      sel
                        ? 'bg-[#151E2B] border-[#38A9FF] text-slate-100'
                        : 'bg-[#111827] border-[#263345] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between font-medium">
                      <span className="truncate">{r.name}</span>
                      <span className="font-mono text-[#38A9FF] shrink-0">
                        {r.durationHours.toFixed(2)}h
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {r.totalDistanceNm} nm · {r.tackCount} tacks · {r.uncertaintyLevel} spread
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Course Waypoints, GPX & GeoJSON/KML */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">
              Course Waypoints ({waypoints.length})
            </h2>
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".kap,.nos,.kmz,.cal,.jpr,.map,.png,.jpg,.jpeg,.webp,.gif,.wci,.gpx,.xml,.geojson,.json,.kml"
                onChange={handleImportSpatial}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1 rounded bg-[#111827] border border-[#263345] text-slate-300 hover:border-[#38A9FF]"
                aria-label="Import Charts or Waypoints"
                title="Import KAP, KMZ, PNG+CAL/JPR, GPX, GeoJSON, or KML"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleExportGpx}
                disabled={waypoints.length === 0}
                className="p-1 rounded bg-[#111827] border border-[#263345] text-slate-300 hover:border-[#38A9FF] disabled:opacity-40"
                aria-label="Export GPX"
                title="Export GPX 1.1"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleExportGeoJson}
                disabled={waypoints.length === 0 && polygons.length === 0}
                className="px-1.5 py-0.5 rounded bg-[#111827] border border-[#263345] text-[10px] font-mono text-slate-300 hover:border-[#38A9FF] disabled:opacity-40"
                title="Export GeoJSON"
              >
                JSON
              </button>
            </div>
          </div>

          {importStatus && (
            <div className="text-[11px] text-[#38A9FF] font-mono">{importStatus}</div>
          )}

          {waypoints.length === 0 ? (
            <div className="text-xs text-slate-400">
              No waypoints loaded.
            </div>
          ) : (
            <div className="space-y-1">
              {waypoints.map((wp) => {
                const active = wp.id === activeMarkId;
                return (
                  <div
                    key={wp.id}
                    className={`flex items-center justify-between px-2 py-1.5 rounded border text-xs ${
                      active
                        ? 'bg-[#151E2B] border-[#38A9FF]/70 text-slate-100'
                        : 'bg-[#111827] border-[#263345] text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveMarkId(wp.id)}
                      className="text-left flex-1 min-w-0 truncate"
                    >
                      <div className="truncate font-medium">{wp.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {wp.lat.toFixed(4)}°, {wp.lon.toFixed(4)}°
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWaypoint(wp.id)}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      aria-label={`Delete waypoint ${wp.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
});
