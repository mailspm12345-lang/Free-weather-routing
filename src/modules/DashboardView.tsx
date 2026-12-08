import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CloudSun,
  Compass,
  Download,
  Flag,
  Map,
  Navigation,
  Route,
  Sailboat,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { bearingDeg, distanceNm, formatLatLon } from '../engine/navigation';
import { getOptimalVmg, interpolatePolarSpeed } from '../engine/polar';
import { compareLoadedModels } from '../engine/weather';
import { useTactiqStore } from '../store/useTactiqStore';

export const DashboardView: React.FC = () => {
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const [bundleMsg, setBundleMsg] = useState<string | null>(null);

  const projectTitle = useTactiqStore((s) => s.projectTitle);
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const polygons = useTactiqStore((s) => s.polygons);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const activeMarkId = useTactiqStore((s) => s.activeMarkId);
  const routes = useTactiqStore((s) => s.routes);
  const aisTargets = useTactiqStore((s) => s.aisTargets);
  const connections = useTactiqStore((s) => s.connections);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);
  const exportProjectBundleJson = useTactiqStore((s) => s.exportProjectBundleJson);
  const importProjectBundleJson = useTactiqStore((s) => s.importProjectBundleJson);

  const activeMark = useMemo(
    () => waypoints.find((w) => w.id === activeMarkId) || waypoints[0],
    [waypoints, activeMarkId]
  );
  const targetBsp = useMemo(
    () =>
      polar && boat.tws !== null && boat.twa !== null
        ? interpolatePolarSpeed(polar, boat.tws, boat.twa)
        : null,
    [polar, boat.tws, boat.twa]
  );
  const perfPct =
    targetBsp !== null && targetBsp > 0.1 && boat.bsp !== null
      ? (boat.bsp / targetBsp) * 100
      : null;
  const vmgTargets = useMemo(
    () => (polar && boat.tws !== null ? getOptimalVmg(polar, boat.tws) : null),
    [polar, boat.tws]
  );

  const horizon = useMemo(
    () => compareLoadedModels(weatherRecords, boat.position || { lat: 0, lon: 0 }),
    [weatherRecords, boat.position]
  );
  const currentPoint = useMemo(
    () => horizon.find((p) => p.hourOffset >= forecastHourOffset) || horizon[0] || null,
    [horizon, forecastHourOffset]
  );
  const fastestRoute = useMemo(() => {
    if (routes.length === 0) return undefined;
    let best = routes[0];
    for (let i = 1; i < routes.length; i++) {
      if (routes[i].durationHours < best.durationHours) best = routes[i];
    }
    return best;
  }, [routes]);
  const riskyAis = useMemo(
    () => aisTargets.filter((t) => t.riskLevel && t.riskLevel !== 'Safe'),
    [aisTargets]
  );

  const handleDownloadBundle = () => {
    const json = exportProjectBundleJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectTitle || 'tactiq-workspace').toLowerCase().replace(/\s+/g, '-')}.tactiq.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBundleMsg('Downloaded complete project bundle (.tactiq.json).');
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      importProjectBundleJson(txt);
      setBundleMsg(`Loaded workspace bundle from ${file.name}.`);
    } catch (err) {
      setBundleMsg(err instanceof Error ? err.message : 'Failed to parse project bundle.');
    }
    e.target.value = '';
  };

  const setupItems = [
    {
      label: 'Vessel Telemetry / Position',
      ready: Boolean(boat.position),
      detail: boat.position ? formatLatLon(boat.position) : 'No GPS or manual position set',
      actionLabel: 'Instruments',
      module: 'instruments' as const,
      icon: Navigation,
    },
    {
      label: 'Polar Performance Matrix',
      ready: Boolean(polar),
      detail: polar ? `${polar.boatName} (${polar.twaRows.length}×${polar.twsColumns.length})` : 'No polar table loaded',
      actionLabel: 'Setup Polars',
      module: 'polars' as const,
      icon: Sailboat,
    },
    {
      label: 'Weather Forecast Fields',
      ready: weatherRecords.length > 0,
      detail: weatherRecords.length > 0 ? `${weatherRecords.length} forecast records loaded` : 'No GRIB / CSV / JSON weather uploaded',
      actionLabel: 'Load Weather',
      module: 'weather' as const,
      icon: CloudSun,
    },
    {
      label: 'Course & Chart Overlays',
      ready: waypoints.length > 0 || polygons.length > 0,
      detail: `${waypoints.length} waypoints · ${polygons.length} polygons`,
      actionLabel: 'Open Chart',
      module: 'chartplotter' as const,
      icon: Map,
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
            {projectTitle || 'Untitled Workspace'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {polar ? polar.boatName : 'No Vessel Profile'} · {formatLatLon(boat.position)} ·{' '}
            <span className="text-slate-300">
              {boat.source === 'nmea'
                ? 'Live NMEA Telemetry'
                : boat.source === 'manual'
                  ? 'Manual Telemetry'
                  : 'Blank Production Workspace'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={bundleInputRef}
            type="file"
            accept=".json,.tactiq.json"
            onChange={handleImportBundle}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => bundleInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-slate-200 text-xs font-medium hover:border-[#38A9FF] transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Import Bundle</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBundle}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-slate-200 text-xs font-medium hover:border-[#38A9FF] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Download Bundle</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('chartplotter')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF] transition-colors whitespace-nowrap"
          >
            <Map className="w-3.5 h-3.5" />
            <span>Open Chartplotter</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('ai')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-slate-200 text-xs font-medium hover:border-[#38A9FF] transition-colors whitespace-nowrap"
          >
            <Bot className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Ask TACTIQ AI</span>
          </button>
        </div>
      </div>

      {bundleMsg && (
        <div className="bg-[#111827] border border-[#38A9FF]/40 rounded-md px-3.5 py-2 text-xs font-mono text-[#38A9FF]">
          {bundleMsg}
        </div>
      )}

      {/* Data Ingestion & Workspace Readiness Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {setupItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="bg-[#111827] border border-[#263345] rounded-lg p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-[#38A9FF]" />
                    <span>{item.label}</span>
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold ${
                      item.ready ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {item.ready ? 'READY' : 'EMPTY'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  {item.detail}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule(item.module)}
                className="w-full py-1.5 rounded bg-[#151E2B] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF] transition-colors"
              >
                {item.actionLabel}
              </button>
            </div>
          );
        })}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Boat Speed vs Target</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-[#38A9FF]">
              {boat.bsp !== null ? boat.bsp.toFixed(2) : '--'}
            </span>
            <span className="text-xs font-mono text-slate-400">kt</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-400">
            {perfPct !== null && targetBsp !== null
              ? `Polar ${perfPct.toFixed(1)}% · Tgt ${targetBsp.toFixed(2)} kt`
              : 'Requires polar & live wind/speed'}
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">True Wind</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-white">
              {boat.twd !== null && boat.tws !== null
                ? `${Math.round(boat.twd)}° / ${boat.tws.toFixed(1)}`
                : '-- / --'}
            </span>
            <span className="text-xs font-mono text-slate-400">kt</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-400">
            {vmgTargets
              ? `Opt Upwind ${vmgTargets.upwindTwa.toFixed(0)}° · VMG ${vmgTargets.upwindVmg.toFixed(2)} kt`
              : 'No wind or polar target'}
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Active Mark Bearing & Range</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-amber-400">
              {activeMark && boat.position
                ? `${bearingDeg(boat.position, activeMark).toFixed(0)}°`
                : '--'}
            </span>
            <span className="text-xs font-mono text-slate-400">
              {activeMark && boat.position
                ? `${distanceNm(boat.position, activeMark).toFixed(2)} nm`
                : '--'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-400 truncate">
            {activeMark ? activeMark.name : 'No mark selected'}
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Model Agreement (+{forecastHourOffset}h)</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold ${
                !currentPoint
                  ? 'text-slate-500'
                  : currentPoint.uncertaintyLabel === 'Low'
                    ? 'text-emerald-400'
                    : currentPoint.uncertaintyLabel === 'Moderate'
                      ? 'text-amber-400'
                      : 'text-rose-400'
              }`}
            >
              {currentPoint ? currentPoint.uncertaintyLabel : '--'}
            </span>
            <span className="text-xs font-mono text-slate-400">Spread</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-400">
            {currentPoint
              ? `±${currentPoint.spreadTwdDeg}° dir · ±${currentPoint.spreadTwsKts} kt`
              : 'Upload forecast data in Weather'}
          </div>
        </div>
      </div>

      {/* Operational Modules Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <CloudSun className="w-4 h-4 text-[#38A9FF]" />
                <span>Meteorological Status</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('weather')}
                className="text-xs text-[#38A9FF] hover:underline"
              >
                Open Weather
              </button>
            </div>
            {currentPoint ? (
              <p className="text-xs text-slate-300 leading-relaxed">
                Loaded {Object.keys(currentPoint.models).length} model(s) at +{currentPoint.hourOffset}h.
                Uncertainty rated {currentPoint.uncertaintyLabel} (±{currentPoint.spreadTwsKts} kt).
              </p>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                No weather forecast records loaded. Upload GRIB1/GRIB2, CSV, or JSON weather files in the Weather module.
              </p>
            )}
          </div>
          {currentPoint && (
            <div className="pt-2 border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>ECMWF {currentPoint.models.ECMWF ? `${currentPoint.models.ECMWF.twd}°` : '--'}</span>
              <span>GFS {currentPoint.models.GFS ? `${currentPoint.models.GFS.twd}°` : '--'}</span>
              <span>ICON {currentPoint.models.ICON ? `${currentPoint.models.ICON.twd}°` : '--'}</span>
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Route className="w-4 h-4 text-[#38A9FF]" />
                <span>Isochrone Weather Routing</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('routing')}
                className="text-xs text-[#38A9FF] hover:underline"
              >
                Open Router
              </button>
            </div>
            {fastestRoute ? (
              <div className="text-xs text-slate-300 space-y-1">
                <div className="font-medium text-white">{fastestRoute.name}</div>
                <p className="text-slate-400">{fastestRoute.rationale}</p>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No routes computed yet. Configure start/destination, polars, and weather data to run isochrone routing.
              </p>
            )}
          </div>
          {fastestRoute && (
            <div className="pt-2 border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>{fastestRoute.totalDistanceNm} nm</span>
              <span>{fastestRoute.durationHours.toFixed(2)} h</span>
              <span>VMG {fastestRoute.avgVmgKts.toFixed(2)} kt</span>
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Safety & Sensor Integrity</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('instruments')}
                className="text-xs text-[#38A9FF] hover:underline"
              >
                Diagnostics
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {connections.length === 0 ? (
                <div className="text-slate-400">No NMEA/instrument gateways configured.</div>
              ) : (
                connections.map((c) => (
                  <div key={c.id} className="flex items-center justify-between">
                    <span className="text-slate-300 truncate">{c.label}</span>
                    <span
                      className={`font-mono text-[11px] ${
                        c.status === 'Disconnected'
                          ? 'text-slate-500'
                          : c.status === 'Stale'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                ))
              )}
              {riskyAis.length > 0 && (
                <div className="flex items-center gap-1.5 text-amber-400 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {riskyAis.length} AIS target(s) within monitor CPA range
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="pt-2 border-t border-[#1E293B] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveModule('startline')}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#151E2B] border border-[#263345] text-xs text-slate-200 hover:border-[#38A9FF]"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Start Line</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModule('tactics')}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#151E2B] border border-[#263345] text-xs text-slate-200 hover:border-[#38A9FF]"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Tactics</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
