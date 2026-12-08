import React from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { NauticalChartCanvas } from '../components/NauticalChartCanvas';
import { useTactiqStore } from '../store/useTactiqStore';

export const WeatherRoutingView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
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

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];
  const hasStart = Boolean(boat.position || waypoints.length > 0);
  const hasDest = waypoints.length > 0;
  const canRoute = hasStart && hasDest && Boolean(polar) && weatherRecords.length > 0;

  return (
    <div className="h-full flex flex-col bg-[#090D14] overflow-hidden">
      {/* Top Controls Bar */}
      <div className="shrink-0 px-4 py-2.5 bg-[#0C121C] border-b border-[#263345] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <label htmlFor="routing-dest" className="text-slate-400">
              Destination:
            </label>
            <select
              id="routing-dest"
              value={activeMarkId}
              onChange={(e) => setActiveMarkId(e.target.value)}
              disabled={waypoints.length === 0}
              className="bg-[#111827] border border-[#263345] rounded px-2 py-1 text-slate-100 disabled:opacity-50"
            >
              {waypoints.length === 0 ? (
                <option value="">No waypoints plotted</option>
              ) : (
                waypoints.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="tack-penalty" className="text-slate-400">
              Tack Penalty:
            </label>
            <input
              id="tack-penalty"
              type="number"
              min={0}
              max={5}
              step={0.1}
              value={tackPenaltyMin}
              onChange={(e) => setRoutingParams({ tackPenaltyMin: Number(e.target.value) })}
              className="w-16 bg-[#111827] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <span className="text-slate-500">min</span>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="polar-scale" className="text-slate-400">
              Polar %:
            </label>
            <input
              id="polar-scale"
              type="number"
              min={70}
              max={115}
              step={1}
              value={polarScalePct}
              onChange={(e) => setRoutingParams({ polarScalePct: Number(e.target.value) })}
              className="w-16 bg-[#111827] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="wind-shift-sens" className="text-slate-400">
              Shift Sensitivity:
            </label>
            <input
              id="wind-shift-sens"
              type="number"
              min={-30}
              max={30}
              step={2}
              value={windShiftOffsetDeg}
              onChange={(e) => setRoutingParams({ windShiftOffsetDeg: Number(e.target.value) })}
              className="w-16 bg-[#111827] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <span className="text-slate-500">°</span>
          </div>

          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showIsochrones}
              onChange={(e) => setShowIsochrones(e.target.checked)}
              className="accent-[#38A9FF]"
            />
            <span>Isochrones</span>
          </label>
        </div>

        <button
          type="button"
          disabled={!canRoute}
          onClick={recalculateRoutes}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Calculate Optimal Routes</span>
        </button>
      </div>

      {/* Chart Area */}
      <div className="flex-1 min-h-[240px] relative">
        <NauticalChartCanvas />
      </div>

      {/* Candidate Route Comparison Table */}
      <div className="h-56 shrink-0 bg-[#0C121C] border-t border-[#263345] overflow-y-auto p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-white">
            Candidate Route Comparison (Forecast-Based Estimates)
          </h2>
          {selectedRoute ? (
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <RefreshCw className="w-3 h-3 text-[#38A9FF]" />
              <span>{selectedRoute.rationale}</span>
            </div>
          ) : (
            <div className="text-[11px] font-mono text-slate-400">
              Prerequisites: {hasStart ? 'Start OK' : 'Need Boat/Wpt'} ·{' '}
              {polar ? 'Polar OK' : 'Need Polar'} ·{' '}
              {weatherRecords.length > 0 ? 'Weather OK' : 'Need Weather'} ·{' '}
              {hasDest ? 'Dest OK' : 'Need Mark'}
            </div>
          )}
        </div>

        {routes.length === 0 ? (
          <div className="bg-[#111827] border border-[#263345] rounded-md p-4 text-xs text-slate-400">
            No routes computed. Ensure a boat position (or starting waypoint), destination mark, polar table, and weather forecast records are loaded, then click Calculate Optimal Routes.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[11px] font-mono text-slate-400 border-b border-[#263345]">
                <tr>
                  <th className="py-1.5 px-2">Route</th>
                  <th className="py-1.5 px-2">Dist</th>
                  <th className="py-1.5 px-2">Duration</th>
                  <th className="py-1.5 px-2">Avg BSP</th>
                  <th className="py-1.5 px-2">VMG</th>
                  <th className="py-1.5 px-2">Wind Range</th>
                  <th className="py-1.5 px-2">Max Wave</th>
                  <th className="py-1.5 px-2">Tacks / Gybes</th>
                  <th className="py-1.5 px-2">Uncertainty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
                {routes.map((r) => {
                  const active = r.id === selectedRouteId;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedRouteId(r.id)}
                      className={`cursor-pointer ${
                        active ? 'bg-[#151E2B] text-white' : 'hover:bg-[#111827] text-slate-300'
                      }`}
                    >
                      <td className="py-2 px-2 font-sans font-medium text-[#38A9FF]">{r.name}</td>
                      <td className="py-2 px-2">{r.totalDistanceNm} nm</td>
                      <td className="py-2 px-2 font-semibold">{r.durationHours.toFixed(2)} h</td>
                      <td className="py-2 px-2">{r.avgBoatSpeedKts} kt</td>
                      <td className="py-2 px-2">{r.avgVmgKts} kt</td>
                      <td className="py-2 px-2">
                        {r.expectedWindRangeKts[0]}–{r.expectedWindRangeKts[1]} kt
                      </td>
                      <td className="py-2 px-2">{r.maxWaveHeightM} m</td>
                      <td className="py-2 px-2">
                        {r.tackCount} / {r.gybeCount}
                      </td>
                      <td
                        className={`py-2 px-2 font-semibold ${
                          r.uncertaintyLevel === 'Low'
                            ? 'text-emerald-400'
                            : r.uncertaintyLevel === 'Moderate'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {r.uncertaintyLevel} ({r.uncertaintyScorePct}%)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
