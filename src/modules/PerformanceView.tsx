import React, { useMemo } from 'react';
import { getOptimalVmg, interpolatePolarSpeed } from '../engine/polar';
import { useTactiqStore } from '../store/useTactiqStore';

export const PerformanceView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const replayFrames = useTactiqStore((s) => s.replayFrames);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);

  const stats = useMemo(() => {
    const portFrames = replayFrames.filter((f) => f.twa < 0 && Math.abs(f.twa) < 90 && f.targetBsp > 0.1);
    const stbdFrames = replayFrames.filter((f) => f.twa > 0 && Math.abs(f.twa) < 90 && f.targetBsp > 0.1);
    const validVmgFrames = replayFrames.filter((f) => f.targetVmg > 0.1);
    const avg = (arr: typeof replayFrames, fn: (f: (typeof replayFrames)[0]) => number) =>
      arr.length > 0 ? arr.reduce((a, b) => a + fn(b), 0) / arr.length : null;

    const portPerf = avg(portFrames, (f) => (f.bsp / f.targetBsp) * 100);
    const stbdPerf = avg(stbdFrames, (f) => (f.bsp / f.targetBsp) * 100);
    const avgVmgEff = avg(validVmgFrames, (f) => (f.vmg / f.targetVmg) * 100);
    const tacks = replayFrames.filter((f) => f.maneuverEvent === 'Tack').length;
    return { portPerf, stbdPerf, avgVmgEff, tacks };
  }, [replayFrames]);

  const twinTargetBsp =
    polar && boat.tws !== null && boat.twa !== null
      ? interpolatePolarSpeed(polar, boat.tws, boat.twa)
      : null;
  const vmgTargets =
    polar && boat.tws !== null ? getOptimalVmg(polar, boat.tws) : null;
  const currentVmg =
    boat.bsp !== null && boat.twa !== null
      ? Math.abs(boat.bsp * Math.cos((boat.twa * Math.PI) / 180))
      : null;

  const { minPlotSpd, spanSpd, targetPoints, actualPoints } = useMemo(() => {
    let maxSpd = 12;
    let minSpd = 4;
    for (let i = 0; i < replayFrames.length; i++) {
      const f = replayFrames[i];
      if (f.bsp > maxSpd) maxSpd = f.bsp;
      if (f.targetBsp > maxSpd) maxSpd = f.targetBsp;
      if (f.bsp < minSpd) minSpd = f.bsp;
    }
    const lo = Math.max(0, minSpd);
    const span = Math.max(2, maxSpd - lo);
    if (replayFrames.length < 2) {
      return { minPlotSpd: lo, spanSpd: span, targetPoints: '', actualPoints: '' };
    }
    const tgt: string[] = new Array(replayFrames.length);
    const act: string[] = new Array(replayFrames.length);
    const denom = replayFrames.length - 1;
    for (let i = 0; i < replayFrames.length; i++) {
      const f = replayFrames[i];
      const x = (36 + (i / denom) * 664).toFixed(1);
      tgt[i] = `${x},${(155 - ((f.targetBsp - lo) / span) * 135).toFixed(1)}`;
      act[i] = `${x},${(155 - ((f.bsp - lo) / span) * 135).toFixed(1)}`;
    }
    return {
      minPlotSpd: lo,
      spanSpd: span,
      targetPoints: tgt.join(' '),
      actualPoints: act.join(' '),
    };
  }, [replayFrames]);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Performance Analytics & Boat Digital Twin
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Tack asymmetry diagnostics, VMG efficiency, and real-time Digital Twin baseline comparison
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveModule('ai')}
          className="px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
        >
          Ask AI Tactical Coach
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Digital Twin Target vs Actual</div>
          <div className="font-mono text-2xl font-semibold text-[#38A9FF] mt-1 tabular-nums">
            {boat.bsp !== null ? boat.bsp.toFixed(2) : '--'} /{' '}
            {twinTargetBsp !== null ? twinTargetBsp.toFixed(2) : '--'} kt
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            {boat.bsp !== null && twinTargetBsp !== null && twinTargetBsp > 0.1
              ? `Efficiency: ${((boat.bsp / twinTargetBsp) * 100).toFixed(1)}%`
              : 'Requires polar & live speed/wind'}
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Upwind Port vs Starboard Tack</div>
          <div className="font-mono text-2xl font-semibold text-white mt-1 tabular-nums">
            {stats.portPerf !== null ? `${stats.portPerf.toFixed(1)}%` : '--'} /{' '}
            {stats.stbdPerf !== null ? `${stats.stbdPerf.toFixed(1)}%` : '--'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            {stats.portPerf !== null && stats.stbdPerf !== null
              ? `Asymmetry: ${(stats.portPerf - stats.stbdPerf).toFixed(1)}%`
              : 'Requires recorded tack frames'}
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Session VMG Efficiency</div>
          <div className="font-mono text-2xl font-semibold text-emerald-400 mt-1 tabular-nums">
            {stats.avgVmgEff !== null ? `${stats.avgVmgEff.toFixed(1)}%` : '--'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            Live VMG: {currentVmg !== null ? currentVmg.toFixed(2) : '--'} /{' '}
            {vmgTargets ? vmgTargets.upwindVmg.toFixed(2) : '--'} kt
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4">
          <div className="text-xs text-slate-400">Recorded Maneuvers</div>
          <div className="font-mono text-2xl font-semibold text-white mt-1 tabular-nums">
            {stats.tacks} Tacks
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            {replayFrames.length} telemetry frame(s) recorded
          </div>
        </div>
      </div>

      {/* SVG Performance Timeline */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Session Boat Speed vs Digital Twin Target
          </h2>
          <span className="text-xs font-mono text-slate-400">
            Solid: Actual BSP · Dashed: Target Polar
          </span>
        </div>

        {replayFrames.length < 2 ? (
          <div className="py-12 text-center text-xs text-slate-400 space-y-2">
            <div>No recorded track telemetry yet.</div>
            <div>
              Record live NMEA sentences or import a GPX track in Race Replay to visualize polar performance over time.
            </div>
            <button
              type="button"
              onClick={() => setActiveModule('replay')}
              className="mt-2 px-3 py-1.5 rounded bg-[#151E2B] border border-[#263345] text-slate-200 hover:border-[#38A9FF]"
            >
              Open Race Replay & Track Import
            </button>
          </div>
        ) : (
          <svg viewBox="0 0 720 180" className="w-full h-44">
            {[0, 0.33, 0.66, 1].map((frac) => {
              const v = minPlotSpd + spanSpd * frac;
              const y = 155 - frac * 135;
              return (
                <g key={frac}>
                  <line x1="36" y1={y} x2="700" y2={y} stroke="#1E293B" strokeWidth="1" />
                  <text
                    x="30"
                    y={y + 3}
                    textAnchor="end"
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {v.toFixed(0)}kt
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke="#64748B"
              strokeDasharray="4 3"
              strokeWidth="1.5"
              points={targetPoints}
            />
            <polyline
              fill="none"
              stroke="#38A9FF"
              strokeWidth="2"
              points={actualPoints}
            />
          </svg>
        )}
      </div>
    </div>
  );
};
