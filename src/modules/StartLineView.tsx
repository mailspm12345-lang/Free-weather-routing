import React, { useState } from 'react';
import { Crosshair, Pause, Play, RotateCcw } from 'lucide-react';
import { analyzeStartLine } from '../engine/tactics';
import { useTactiqStore } from '../store/useTactiqStore';
import type { StartLineState } from '../types/marine';

function formatCountdown(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const StartLineView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const startLine = useTactiqStore((s) => s.startLine);
  const pingCommitteeBoat = useTactiqStore((s) => s.pingCommitteeBoat);
  const pingPinEnd = useTactiqStore((s) => s.pingPinEnd);
  const setStartLineCoords = useTactiqStore((s) => s.setStartLineCoords);
  const setStartBoatLength = useTactiqStore((s) => s.setStartBoatLength);
  const toggleStartTimer = useTactiqStore((s) => s.toggleStartTimer);
  const resetStartTimer = useTactiqStore((s) => s.resetStartTimer);
  const setSequencePreset = useTactiqStore((s) => s.setSequencePreset);
  const adjustStartTimer = useTactiqStore((s) => s.adjustStartTimer);

  const [pinLat, setPinLat] = useState(startLine.pinEnd?.lat.toString() ?? '');
  const [pinLon, setPinLon] = useState(startLine.pinEnd?.lon.toString() ?? '');
  const [rcLat, setRcLat] = useState(startLine.committeeBoat?.lat.toString() ?? '');
  const [rcLon, setRcLon] = useState(startLine.committeeBoat?.lon.toString() ?? '');

  const analysis = analyzeStartLine(startLine, boat);

  const handleSaveEnd = (end: 'pin' | 'committee', e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(end === 'pin' ? pinLat : rcLat);
    const lon = Number(end === 'pin' ? pinLon : rcLon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return;
    setStartLineCoords(end, { lat, lon });
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Start Line Management
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            GPS or manual line coordinates, bias geometry, current-adjusted time-to-burn, and starting sequence timer
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <label htmlFor="boat-len" className="text-xs text-slate-400">
              LOA (m)
            </label>
            <input
              id="boat-len"
              type="number"
              min={3}
              max={60}
              step={0.5}
              value={startLine.boatLengthM}
              onChange={(e) => setStartBoatLength(Number(e.target.value) || 12)}
              className="w-16 bg-[#111827] border border-[#263345] rounded-md px-2 py-1 font-mono text-xs text-slate-100"
            />
          </div>

          <label htmlFor="seq-preset" className="text-xs text-slate-400">
            Sequence
          </label>
          <select
            id="seq-preset"
            value={startLine.sequencePreset}
            onChange={(e) =>
              setSequencePreset(e.target.value as StartLineState['sequencePreset'])
            }
            className="bg-[#111827] border border-[#263345] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="5-4-1-0">5-4-1-0 Racing Rules</option>
            <option value="3-min-dinghy">3 Min Dinghy Sequence</option>
            <option value="10-min-offshore">10 Min Offshore</option>
          </select>
        </div>
      </div>

      {/* Countdown + Time to Burn Primary Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-400">Race Start Countdown</div>
          <div className="font-mono text-5xl font-bold tabular-nums text-white my-3">
            {formatCountdown(startLine.countdownSeconds)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleStartTimer}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
            >
              {startLine.timerRunning ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Start Timer</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => adjustStartTimer(-1)}
              className="px-2.5 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-mono text-slate-200 hover:border-[#38A9FF]"
            >
              -1s
            </button>
            <button
              type="button"
              onClick={() => adjustStartTimer(1)}
              className="px-2.5 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-mono text-slate-200 hover:border-[#38A9FF]"
            >
              +1s
            </button>
            <button
              type="button"
              onClick={resetStartTimer}
              className="p-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-slate-300 hover:border-[#38A9FF]"
              aria-label="Reset Start Timer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 grid grid-cols-2 gap-4">
          <div>
            <div className="text-xs text-slate-400">Distance to Line</div>
            <div className="font-mono text-3xl font-semibold text-white mt-1 tabular-nums">
              {analysis ? `${analysis.distanceToLineM.toFixed(0)} m` : '--'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              {analysis
                ? `${(analysis.distanceToLineM / startLine.boatLengthM).toFixed(1)} boat lengths`
                : 'Awaiting line & boat fix'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Time to Burn</div>
            <div
              className={`font-mono text-3xl font-semibold mt-1 tabular-nums whitespace-nowrap ${
                !analysis
                  ? 'text-slate-500'
                  : analysis.timeToBurnSec >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
              }`}
            >
              {analysis
                ? `${analysis.timeToBurnSec >= 0 ? '+' : ''}${analysis.timeToBurnSec.toFixed(0)} s`
                : '--'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              {analysis
                ? `Time to line: ${analysis.timeToLineSec.toFixed(0)} s @ ${analysis.approachSpeedKts.toFixed(1)} kt`
                : 'Set Pin, RC & TWD'}
            </div>
          </div>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 space-y-2">
          <div className="text-xs text-slate-400">Line Bias & Favored End</div>
          <div className="font-mono text-2xl font-semibold text-amber-400">
            {analysis ? analysis.favoredEnd : '--'}
          </div>
          <div className="text-xs font-mono text-slate-300 tabular-nums">
            {analysis
              ? `Bias: ${analysis.biasDeg.toFixed(1)}° (${analysis.biasMeters.toFixed(0)} m / ${analysis.biasBoatLengths.toFixed(1)} BL)`
              : 'Ping or enter both line ends'}
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            {analysis
              ? `Line Length: ${analysis.lineLengthM.toFixed(0)} m · Axis ${analysis.lineBearingDeg.toFixed(0)}°`
              : 'Line geometry pending'}
          </div>
        </div>
      </div>

      {/* Line End Pinging & Manual Coordinate Entry */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">Port End (Pin Buoy)</div>
              <div className="text-xs font-mono text-slate-300">
                {startLine.pinEnd
                  ? `${startLine.pinEnd.lat.toFixed(5)}°, ${startLine.pinEnd.lon.toFixed(5)}°`
                  : 'Not set'}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {startLine.pinPingTime
                  ? `Set ${startLine.pinPingTime} · ±${startLine.pinAccuracyM ?? 0}m`
                  : 'Ping boat position or enter coordinates'}
              </div>
            </div>
            <button
              type="button"
              disabled={!boat.position}
              onClick={pingPinEnd}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-medium text-slate-100 hover:border-[#38A9FF] shrink-0 disabled:opacity-40"
              title={boat.position ? 'Ping current GPS position' : 'Requires GPS / manual boat position'}
            >
              <Crosshair className="w-3.5 h-3.5 text-[#38A9FF]" />
              <span>Ping Pin</span>
            </button>
          </div>

          <form onSubmit={(e) => handleSaveEnd('pin', e)} className="flex items-center gap-2 text-xs">
            <input
              type="number"
              step="any"
              placeholder="Lat (e.g. 59.285)"
              aria-label="Pin Latitude"
              value={pinLat}
              onChange={(e) => setPinLat(e.target.value)}
              className="flex-1 bg-[#090D14] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <input
              type="number"
              step="any"
              placeholder="Lon (e.g. 18.912)"
              aria-label="Pin Longitude"
              value={pinLon}
              onChange={(e) => setPinLon(e.target.value)}
              className="flex-1 bg-[#090D14] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded bg-[#151E2B] border border-[#263345] text-slate-200 hover:border-[#38A9FF]"
            >
              Set
            </button>
          </form>
        </div>

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">Starboard End (Committee Boat)</div>
              <div className="text-xs font-mono text-slate-300">
                {startLine.committeeBoat
                  ? `${startLine.committeeBoat.lat.toFixed(5)}°, ${startLine.committeeBoat.lon.toFixed(5)}°`
                  : 'Not set'}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {startLine.committeePingTime
                  ? `Set ${startLine.committeePingTime} · ±${startLine.committeeAccuracyM ?? 0}m`
                  : 'Ping boat position or enter coordinates'}
              </div>
            </div>
            <button
              type="button"
              disabled={!boat.position}
              onClick={pingCommitteeBoat}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-medium text-slate-100 hover:border-[#38A9FF] shrink-0 disabled:opacity-40"
              title={boat.position ? 'Ping current GPS position' : 'Requires GPS / manual boat position'}
            >
              <Crosshair className="w-3.5 h-3.5 text-[#38A9FF]" />
              <span>Ping RC</span>
            </button>
          </div>

          <form onSubmit={(e) => handleSaveEnd('committee', e)} className="flex items-center gap-2 text-xs">
            <input
              type="number"
              step="any"
              placeholder="Lat (e.g. 59.286)"
              aria-label="Committee Boat Latitude"
              value={rcLat}
              onChange={(e) => setRcLat(e.target.value)}
              className="flex-1 bg-[#090D14] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <input
              type="number"
              step="any"
              placeholder="Lon (e.g. 18.918)"
              aria-label="Committee Boat Longitude"
              value={rcLon}
              onChange={(e) => setRcLon(e.target.value)}
              className="flex-1 bg-[#090D14] border border-[#263345] rounded px-2 py-1 font-mono text-slate-100"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded bg-[#151E2B] border border-[#263345] text-slate-200 hover:border-[#38A9FF]"
            >
              Set
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
