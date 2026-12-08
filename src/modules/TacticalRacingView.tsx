import React, { useMemo, useState } from 'react';
import { calculateLaylines, simulateTackDecision } from '../engine/tactics';
import { useTactiqStore } from '../store/useTactiqStore';

export const TacticalRacingView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const activeMarkId = useTactiqStore((s) => s.activeMarkId);
  const setActiveMarkId = useTactiqStore((s) => s.setActiveMarkId);

  const [courseType, setCourseType] = useState<'Windward/Leeward' | 'Triangle' | 'Custom'>('Windward/Leeward');
  const [windShiftDeg, setWindShiftDeg] = useState(8);
  const [currentDeltaKts, setCurrentDeltaKts] = useState(0.2);
  const [delayMinutes, setDelayMinutes] = useState(5);

  const activeMark = waypoints.find((w) => w.id === activeMarkId) || waypoints[0];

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

  const whatIf = useMemo(() => {
    if (!activeMark || !polar) return null;
    return simulateTackDecision({
      boat,
      mark: activeMark,
      polar,
      windShiftDeg,
      currentDeltaKts,
      delayMinutes,
    });
  }, [boat, activeMark, polar, windShiftDeg, currentDeltaKts, delayMinutes]);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Tactical Racing Engine
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Current-adjusted laylines, wind shift tracking, and what-if maneuver simulation
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="course-type" className="text-xs text-slate-400">
            Course Geometry
          </label>
          <select
            id="course-type"
            value={courseType}
            onChange={(e) => setCourseType(e.target.value as typeof courseType)}
            className="bg-[#111827] border border-[#263345] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option>Windward/Leeward</option>
            <option>Triangle</option>
            <option>Custom</option>
          </select>

          <label htmlFor="tactical-mark" className="text-xs text-slate-400 ml-2">
            Next Mark
          </label>
          <select
            id="tactical-mark"
            value={activeMarkId}
            disabled={waypoints.length === 0}
            onChange={(e) => setActiveMarkId(e.target.value)}
            className="bg-[#111827] border border-[#263345] rounded-md px-2.5 py-1.5 text-xs text-slate-100 disabled:opacity-50"
          >
            {waypoints.length === 0 ? (
              <option value="">No marks</option>
            ) : (
              waypoints.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Layline & Wind Shift Metrics */}
      {laylines ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
            <div className="text-xs text-slate-400">Port Layline Bearing (From Mark)</div>
            <div className="font-mono text-2xl font-semibold text-rose-400 mt-1 tabular-nums">
              {laylines.portLaylineBearingFromMark.toFixed(0)}°
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              Current ({boat.currentSetDeg ?? 0}° / {boat.currentDriftKts ?? 0}kt)
            </div>
          </div>

          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
            <div className="text-xs text-slate-400">Starboard Layline Bearing (From Mark)</div>
            <div className="font-mono text-2xl font-semibold text-emerald-400 mt-1 tabular-nums">
              {laylines.starboardLaylineBearingFromMark.toFixed(0)}°
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              Leg Mode: {laylines.isUpwind ? 'Upwind' : 'Downwind'}
            </div>
          </div>

          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
            <div className="text-xs text-slate-400">Optimal Target TWA / VMG</div>
            <div className="font-mono text-2xl font-semibold text-[#38A9FF] mt-1 tabular-nums">
              {laylines.targetTwa.toFixed(1)}° / {laylines.targetVmg.toFixed(2)} kt
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              Target BSP: {laylines.targetBsp.toFixed(2)} kt
            </div>
          </div>

          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
            <div className="text-xs text-slate-400">Mark Distance & Predicted ETA</div>
            <div className="font-mono text-2xl font-semibold text-white mt-1 tabular-nums">
              {laylines.distanceToMarkNm.toFixed(2)} nm
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              Est. {laylines.etaMinutes.toFixed(1)} min · BRG {laylines.bearingToMarkDeg.toFixed(0)}°
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-6 text-xs text-slate-400">
          Layline calculations require vessel position, true wind (TWD/TWS), a polar table, and at least one course waypoint.
        </div>
      )}

      {/* What-If Tactical Simulator */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-white">
            What-If Tactical Decision Simulator
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Compare tacking immediately versus holding your current tack under forecasted wind shifts and current changes.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#0C121C] border border-[#263345] rounded-md p-3">
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="sim-shift" className="text-slate-300">Expected Wind Shift</label>
              <span className="font-mono text-[#38A9FF]">
                {windShiftDeg >= 0 ? '+' : ''}{windShiftDeg}°
              </span>
            </div>
            <input
              id="sim-shift"
              type="range"
              min={-25}
              max={25}
              step={1}
              value={windShiftDeg}
              onChange={(e) => setWindShiftDeg(Number(e.target.value))}
              className="w-full accent-[#38A9FF]"
            />
          </div>

          <div className="bg-[#0C121C] border border-[#263345] rounded-md p-3">
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="sim-delay" className="text-slate-300">Hold Current Tack Duration</label>
              <span className="font-mono text-[#38A9FF]">{delayMinutes} min</span>
            </div>
            <input
              id="sim-delay"
              type="range"
              min={1}
              max={20}
              step={1}
              value={delayMinutes}
              onChange={(e) => setDelayMinutes(Number(e.target.value))}
              className="w-full accent-[#38A9FF]"
            />
          </div>

          <div className="bg-[#0C121C] border border-[#263345] rounded-md p-3">
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="sim-current" className="text-slate-300">Favorable Current Delta</label>
              <span className="font-mono text-[#38A9FF]">{currentDeltaKts.toFixed(1)} kt</span>
            </div>
            <input
              id="sim-current"
              type="range"
              min={-1.0}
              max={1.0}
              step={0.1}
              value={currentDeltaKts}
              onChange={(e) => setCurrentDeltaKts(Number(e.target.value))}
              className="w-full accent-[#38A9FF]"
            />
          </div>
        </div>

        {whatIf ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { key: 'A', data: whatIf.optionA },
                { key: 'B', data: whatIf.optionB },
              ].map((opt) => {
                const isRec = whatIf.recommended === opt.key;
                return (
                  <div
                    key={opt.key}
                    className={`p-4 rounded-lg border ${
                      isRec
                        ? 'bg-[#151E2B] border-[#38A9FF]'
                        : 'bg-[#0C121C] border-[#263345]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">
                        Option {opt.key}: {opt.data.label}
                      </span>
                      {isRec && (
                        <span className="text-xs font-mono text-emerald-400 font-semibold">
                          Favored
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-3 font-mono text-xs tabular-nums">
                      <div>
                        <div className="text-slate-400 text-[10px]">ETA MARK</div>
                        <div className="text-slate-100">{opt.data.etaMarkMin.toFixed(1)} min</div>
                      </div>
                      <div>
                        <div className="text-slate-400 text-[10px]">VMG</div>
                        <div className="text-slate-100">{opt.data.vmgKts.toFixed(2)} kt</div>
                      </div>
                      <div>
                        <div className="text-slate-400 text-[10px]">DELTA</div>
                        <div className={opt.data.projectedGainMeters >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {opt.data.projectedGainMeters >= 0 ? '+' : ''}
                          {opt.data.projectedGainMeters.toFixed(0)} m
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-xs text-slate-300 font-mono bg-[#0C121C] border border-[#263345] rounded px-3 py-2">
              {whatIf.summary}
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-400 font-mono">
            Waiting for vessel position, wind telemetry, polar table, and target mark.
          </div>
        )}
      </div>
    </div>
  );
};
