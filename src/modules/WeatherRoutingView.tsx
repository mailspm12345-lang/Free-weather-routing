import React, { useMemo, useState } from 'react';
import { Activity, Anchor, ArrowDownUp, Check, ChevronDown, Clock3, Compass, Gauge, Layers3, Play, RefreshCw, ShieldAlert, SlidersHorizontal, Waves, Wind } from 'lucide-react';
import { NauticalChartCanvas } from '../components/NauticalChartCanvas';
import { useTactiqStore } from '../store/useTactiqStore';

const fieldClass = 'rounded-xl border border-white/10 bg-[#0B1421] px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/10 disabled:cursor-not-allowed disabled:opacity-40';
const labelClass = 'mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500';

export const WeatherRoutingView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const activeWeatherModel = useTactiqStore((s) => s.activeWeatherModel);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const activeMarkId = useTactiqStore((s) => s.activeMarkId);
  const routes = useTactiqStore((s) => s.routes);
  const selectedRouteId = useTactiqStore((s) => s.selectedRouteId);
  const showIsochrones = useTactiqStore((s) => s.showIsochrones);
  const tackPenaltyMin = useTactiqStore((s) => s.tackPenaltyMin);
  const windShiftOffsetDeg = useTactiqStore((s) => s.windShiftOffsetDeg);
  const polarScalePct = useTactiqStore((s) => s.polarScalePct);

  const setActiveMarkId = useTactiqStore((s) => s.setActiveMarkId);
  const setSelectedRouteId = useTactiqStore((s) => s.setSelectedRouteId);
  const setShowIsochrones = useTactiqStore((s) => s.setShowIsochrones);
  const setRoutingParams = useTactiqStore((s) => s.setRoutingParams);
  const recalculateRoutes = useTactiqStore((s) => s.recalculateRoutes);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const start = boat.position || waypoints[0] || null;
  const destination = useMemo(() => {
    const isDistinctFromStart = (point: (typeof waypoints)[number]) =>
      !start ||
      Math.abs(start.lat - point.lat) > 1e-7 ||
      Math.abs(start.lon - point.lon) > 1e-7;
    const selected = waypoints.find((w) => w.id === activeMarkId);
    if (selected && isDistinctFromStart(selected)) return selected;
    return [...waypoints].reverse().find(isDistinctFromStart) || null;
  }, [waypoints, activeMarkId, start?.lat, start?.lon]);
  const hasDistinctDestination = Boolean(
    start && destination &&
    (Math.abs(start.lat - destination.lat) > 1e-7 || Math.abs(start.lon - destination.lon) > 1e-7)
  );
  const hasWeather = weatherRecords.length > 0;
  const canRoute = hasDistinctDestination && Boolean(polar) && hasWeather;
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];

  const readiness = [
    { label: 'Start position', ready: Boolean(start) },
    { label: 'Destination', ready: hasDistinctDestination },
    { label: 'Boat polar', ready: Boolean(polar) },
    { label: 'Weather data', ready: hasWeather },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#070D16] text-slate-100">
      <header className="z-10 shrink-0 border-b border-white/[0.07] bg-[#0B1421]/95 px-4 py-3 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-300">
              <Compass className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold tracking-wide text-white">Weather routing</h1>
                <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-sky-300">Passage planner</span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">Polar-aware route optimization · forecast-driven planning</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-[11px]">
              <Wind className="h-3.5 w-3.5 text-sky-300" />
              <span className="text-slate-400">{hasWeather ? activeWeatherModel : 'No forecast'}</span>
              {hasWeather && <span className="font-mono text-slate-200">+{forecastHourOffset}h</span>}
            </div>
            <button type="button" onClick={() => setSettingsOpen((v) => !v)} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-medium transition ${settingsOpen ? 'border-sky-400/40 bg-sky-400/10 text-sky-200' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'}`}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Routing settings <ChevronDown className={`h-3 w-3 transition ${settingsOpen ? 'rotate-180' : ''}`} />
            </button>
            <button type="button" disabled={!canRoute} onClick={recalculateRoutes} className="flex items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-[11px] font-bold text-slate-950 shadow-lg shadow-sky-950/30 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-40">
              <Play className="h-3.5 w-3.5 fill-current" /> Calculate routes
            </button>
          </div>
        </div>

        {settingsOpen && (
          <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-white/[0.07] bg-[#08111D] p-3 md:grid-cols-4">
            <label><span className={labelClass}>Destination</span><select id="routing-dest" value={activeMarkId} onChange={(e) => setActiveMarkId(e.target.value)} disabled={waypoints.length === 0} className={`${fieldClass} w-full`}>{waypoints.length === 0 ? <option value="">No waypoints</option> : waypoints.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            <label><span className={labelClass}>Tack penalty · min</span><input aria-label="Tack penalty minutes" type="number" min={0} max={5} step={0.1} value={tackPenaltyMin} onChange={(e) => setRoutingParams({ tackPenaltyMin: Number(e.target.value) })} className={`${fieldClass} w-full`} /></label>
            <label><span className={labelClass}>Polar performance · %</span><input aria-label="Polar performance percentage" type="number" min={70} max={115} step={1} value={polarScalePct} onChange={(e) => setRoutingParams({ polarScalePct: Number(e.target.value) })} className={`${fieldClass} w-full`} /></label>
            <label><span className={labelClass}>Wind shift · °</span><input aria-label="Wind shift sensitivity degrees" type="number" min={-30} max={30} step={2} value={windShiftOffsetDeg} onChange={(e) => setRoutingParams({ windShiftOffsetDeg: Number(e.target.value) })} className={`${fieldClass} w-full`} /></label>
            <label className="col-span-2 flex items-center gap-2 text-xs text-slate-300 md:col-span-4"><input type="checkbox" checked={showIsochrones} onChange={(e) => setShowIsochrones(e.target.checked)} className="h-4 w-4 accent-sky-400" /> Show isochrones on chart <span className="text-slate-500">— progression of reachable positions over time</span></label>
          </div>
        )}
      </header>

      <section className="grid shrink-0 grid-cols-2 gap-px border-b border-white/[0.07] bg-white/[0.06] md:grid-cols-4">
        {readiness.map((item) => (
          <div key={item.label} className="flex items-center gap-2 bg-[#0B1421] px-4 py-2.5">
            <span className={`flex h-5 w-5 items-center justify-center rounded-full ${item.ready ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'}`}>{item.ready ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}</span>
            <span className="text-[11px] text-slate-400">{item.label}</span>
            <span className={`ml-auto text-[9px] font-semibold uppercase tracking-wider ${item.ready ? 'text-emerald-300' : 'text-amber-300'}`}>{item.ready ? 'Ready' : 'Needed'}</span>
          </div>
        ))}
      </section>

      <main className="relative min-h-[220px] flex-1 overflow-hidden">
        <NauticalChartCanvas />
      </main>

      <section className="max-h-[260px] shrink-0 overflow-y-auto border-t border-white/[0.08] bg-[#0B1421]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3">
          <div className="flex items-center gap-2">
            <Layers3 className="h-4 w-4 text-sky-300" />
            <h2 className="text-xs font-semibold text-white">Route candidates</h2>
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-mono text-slate-400">{routes.length}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-slate-500"><RefreshCw className="h-3 w-3" /> Forecast-based estimates · verify before departure</div>
        </div>

        {routes.length === 0 ? (
          <div className="mx-4 mb-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-sky-400/10 p-2 text-sky-300"><Anchor className="h-4 w-4" /></div>
              <div><p className="text-xs font-medium text-slate-200">Your passage plan is not calculated yet</p><p className="mt-1 text-[11px] leading-relaxed text-slate-500">{canRoute ? 'All inputs are ready. Calculate routes to compare model-specific passages and the ensemble result.' : 'Add a distinct start and destination, load a boat polar, and import forecast data to enable routing.'}</p></div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 px-4 pb-4 md:grid-cols-2 xl:grid-cols-3">
            {routes.map((route) => {
              const active = route.id === (selectedRoute?.id || selectedRouteId);
              return (
                <button key={route.id} type="button" onClick={() => setSelectedRouteId(route.id)} className={`rounded-xl border p-3 text-left transition ${active ? 'border-sky-400/40 bg-sky-400/[0.07] shadow-lg shadow-sky-950/10' : 'border-white/[0.07] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]'}`}>
                  <div className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold text-slate-100">{route.name}</span><span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${route.uncertaintyLevel === 'Low' ? 'bg-emerald-400/10 text-emerald-300' : route.uncertaintyLevel === 'Moderate' ? 'bg-amber-400/10 text-amber-300' : 'bg-rose-400/10 text-rose-300'}`}>{route.uncertaintyLevel} uncertainty</span></div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div><p className={labelClass}>ETA duration</p><p className="font-mono text-base font-semibold text-white">{route.durationHours.toFixed(1)}<span className="ml-1 text-[10px] font-normal text-slate-500">h</span></p></div>
                    <div><p className={labelClass}>Distance</p><p className="font-mono text-sm text-slate-200">{route.totalDistanceNm.toFixed(1)}<span className="ml-1 text-[10px] text-slate-500">nm</span></p></div>
                    <div><p className={labelClass}>Avg. speed</p><p className="font-mono text-sm text-slate-200">{route.avgBoatSpeedKts.toFixed(1)}<span className="ml-1 text-[10px] text-slate-500">kt</span></p></div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.07] pt-2 text-[10px] text-slate-400">
                    <span className="flex items-center gap-1"><Wind className="h-3 w-3 text-sky-300" /> {route.expectedWindRangeKts[0]}–{route.expectedWindRangeKts[1]} kt</span>
                    <span className="flex items-center gap-1"><Waves className="h-3 w-3 text-cyan-300" /> {route.maxWaveHeightM.toFixed(1)} m max</span>
                    <span className="flex items-center gap-1"><ArrowDownUp className="h-3 w-3" /> {route.tackCount} tacks · {route.gybeCount} gybes</span>
                  </div>
                  {active && <p className="mt-2 text-[10px] leading-relaxed text-sky-200/80">{route.rationale}</p>}
                </button>
              );
            })}
          </div>
        )}
        {selectedRoute && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.06] px-4 py-2 text-[10px] text-slate-500">
            <span className="flex items-center gap-1"><Clock3 className="h-3 w-3" /> ETA {new Date(selectedRoute.etaIso).toLocaleString()}</span>
            <span className="flex items-center gap-1"><Gauge className="h-3 w-3" /> VMG {selectedRoute.avgVmgKts.toFixed(2)} kt</span>
            <span className="flex items-center gap-1"><Activity className="h-3 w-3" /> Forecast spread {selectedRoute.uncertaintyScorePct}%</span>
            <span className="flex items-center gap-1"><ShieldAlert className="h-3 w-3" /> Not a substitute for official charts or skipper judgment</span>
          </div>
        )}
      </section>
    </div>
  );
};
