import React, { useMemo, useRef, useState } from 'react';
import { CircleDot, Download, Pause, Play, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';

export const RaceReplayView: React.FC = () => {
  const gpxInputRef = useRef<HTMLInputElement | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const isRecording = useTactiqStore((s) => s.isRecording);
  const replayFrames = useTactiqStore((s) => s.replayFrames);
  const replayIndex = useTactiqStore((s) => s.replayIndex);
  const replayPlaying = useTactiqStore((s) => s.replayPlaying);
  const replaySpeed = useTactiqStore((s) => s.replaySpeed);

  const toggleRecording = useTactiqStore((s) => s.toggleRecording);
  const importReplayGpx = useTactiqStore((s) => s.importReplayGpx);
  const clearReplay = useTactiqStore((s) => s.clearReplay);
  const setReplayIndex = useTactiqStore((s) => s.setReplayIndex);
  const setReplayPlaying = useTactiqStore((s) => s.setReplayPlaying);
  const setReplaySpeed = useTactiqStore((s) => s.setReplaySpeed);

  const frame = replayFrames[replayIndex] || replayFrames[0] || null;

  const handleImportGpx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const xml = await file.text();
      const count = importReplayGpx(xml);
      setImportMsg(`Imported ${count} trackpoint frames from ${file.name}.`);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Failed to import GPX track.');
    }
    e.target.value = '';
  };

  const handleDownloadReport = () => {
    if (replayFrames.length === 0) return;
    let tacks = 0;
    let sumBsp = 0;
    let sumVmg = 0;
    for (let i = 0; i < replayFrames.length; i++) {
      const f = replayFrames[i];
      if (f.maneuverEvent === 'Tack') tacks++;
      sumBsp += f.bsp;
      sumVmg += f.vmg;
    }
    const avgBsp = sumBsp / replayFrames.length;
    const avgVmg = sumVmg / replayFrames.length;

    const report = [
      'TACTIQ MARINE — POST-RACE TELEMETRY SUMMARY',
      `Timestamp: ${replayFrames[0].timestampIso} to ${replayFrames[replayFrames.length - 1].timestampIso}`,
      `Recorded Frames: ${replayFrames.length}`,
      `Average Boat Speed: ${avgBsp.toFixed(2)} kt`,
      `Average VMG: ${avgVmg.toFixed(2)} kt`,
      `Total Tacks Recorded: ${tacks}`,
    ].join('\n');

    const blob = new Blob([report], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tactiq-race-report.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const { minLat, minLon, spanLat, spanLon, svgPointStrings, maneuverPts } = useMemo(() => {
    if (replayFrames.length === 0) {
      return {
        minLat: 0,
        minLon: 0,
        spanLat: 1,
        spanLon: 1,
        svgPointStrings: [] as string[],
        maneuverPts: [] as Array<{ index: number; x: number; y: number }>,
      };
    }
    let loLat = Infinity;
    let hiLat = -Infinity;
    let loLon = Infinity;
    let hiLon = -Infinity;
    for (let i = 0; i < replayFrames.length; i++) {
      const { lat, lon } = replayFrames[i].position;
      if (lat < loLat) loLat = lat;
      if (lat > hiLat) hiLat = lat;
      if (lon < loLon) loLon = lon;
      if (lon > hiLon) hiLon = lon;
    }
    const mLat = loLat - 0.002;
    const xLat = hiLat + 0.002;
    const mLon = loLon - 0.003;
    const xLon = hiLon + 0.003;
    const sLat = Math.max(0.001, xLat - mLat);
    const sLon = Math.max(0.001, xLon - mLon);

    const pts: string[] = new Array(replayFrames.length);
    const maneuvers: Array<{ index: number; x: number; y: number }> = [];
    for (let i = 0; i < replayFrames.length; i++) {
      const f = replayFrames[i];
      const x = 20 + ((f.position.lon - mLon) / sLon) * 460;
      const y = 260 - ((f.position.lat - mLat) / sLat) * 240;
      pts[i] = `${x.toFixed(1)},${y.toFixed(1)}`;
      if (f.maneuverEvent) maneuvers.push({ index: f.index, x, y });
    }
    return {
      minLat: mLat,
      minLon: mLon,
      spanLat: sLat,
      spanLon: sLon,
      svgPointStrings: pts,
      maneuverPts: maneuvers,
    };
  }, [replayFrames]);

  const toSvg = (lat: number, lon: number) => ({
    x: 20 + ((lon - minLon) / spanLon) * 460,
    y: 260 - ((lat - minLat) / spanLat) * 240,
  });

  const activeTrackPoints = useMemo(
    () => svgPointStrings.slice(0, replayIndex + 1).join(' '),
    [svgPointStrings, replayIndex]
  );

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Race Replay & Post-Race Analysis
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Record live NMEA telemetry or import GPX track files for synchronized playback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={gpxInputRef}
            type="file"
            accept=".gpx,.xml"
            onChange={handleImportGpx}
            className="hidden"
          />
          <button
            type="button"
            onClick={toggleRecording}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-semibold transition-colors ${
              isRecording
                ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                : 'bg-[#111827] border-[#263345] text-slate-200 hover:border-[#38A9FF]'
            }`}
          >
            <CircleDot className="w-3.5 h-3.5" />
            <span>{isRecording ? 'Stop Recording' : 'Record NMEA Track'}</span>
          </button>
          <button
            type="button"
            onClick={() => gpxInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import GPX Track</span>
          </button>
          <button
            type="button"
            disabled={replayFrames.length === 0}
            onClick={handleDownloadReport}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Export Report</span>
          </button>
          {replayFrames.length > 0 && (
            <button
              type="button"
              onClick={clearReplay}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {importMsg && (
        <div className="bg-[#111827] border border-[#38A9FF]/40 rounded px-3 py-2 text-xs font-mono text-[#38A9FF]">
          {importMsg}
        </div>
      )}

      {!frame ? (
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-white">No Recorded Track Loaded</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
            Import a GPX file containing `&lt;trkpt&gt;` trackpoints or click Record NMEA Track and feed live GPS/wind NMEA sentences in the Instruments module.
          </p>
          <button
            type="button"
            onClick={() => gpxInputRef.current?.click()}
            className="px-3.5 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            Import GPX Track File
          </button>
        </div>
      ) : (
        <>
          {/* Replay Controls */}
          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReplayPlaying(!replayPlaying)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
                >
                  {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{replayPlaying ? 'Pause' : 'Play Replay'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplayPlaying(false);
                    setReplayIndex(0);
                  }}
                  className="p-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-slate-300 hover:border-[#38A9FF]"
                  aria-label="Reset Replay"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center gap-1 ml-2">
                  {[1, 2, 4, 8].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setReplaySpeed(spd)}
                      className={`px-2 py-1 rounded text-xs font-mono ${
                        replaySpeed === spd
                          ? 'bg-[#151E2B] text-[#38A9FF] border border-[#38A9FF]/60'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="font-mono text-xs text-slate-300 tabular-nums">
                Frame {frame.index + 1}/{replayFrames.length} · T+
                {Math.floor(frame.elapsedSec / 60)}m{String(frame.elapsedSec % 60).padStart(2, '0')}s
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, replayFrames.length - 1)}
              value={replayIndex}
              onChange={(e) => setReplayIndex(Number(e.target.value))}
              aria-label="Race Replay Timeline"
              className="w-full accent-[#38A9FF]"
            />
          </div>

          {/* Track Plot + Frame Telemetry */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[#111827] border border-[#263345] rounded-lg p-4">
              <div className="text-xs font-semibold text-white mb-2">
                GPS Track & Maneuvers
              </div>
              <svg viewBox="0 0 500 280" className="w-full h-64 bg-[#090D14] rounded border border-[#1E293B]">
                <polyline
                  fill="none"
                  stroke="#38A9FF"
                  strokeWidth="2"
                  points={activeTrackPoints}
                />
                {maneuverPts.map((m) => (
                  <circle key={m.index} cx={m.x} cy={m.y} r="4" fill="#F59E0B" />
                ))}
                {(() => {
                  const head = toSvg(frame.position.lat, frame.position.lon);
                  return (
                    <circle
                      cx={head.x}
                      cy={head.y}
                      r="6"
                      fill="#38A9FF"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  );
                })()}
                {frame.competitors.map((c, idx) => {
                  const cp = toSvg(c.position.lat, c.position.lon);
                  return (
                    <circle
                      key={c.name}
                      cx={cp.x}
                      cy={cp.y}
                      r="4.5"
                      fill={idx === 0 ? '#F59E0B' : '#10B981'}
                    />
                  );
                })}
              </svg>
            </div>

            <div className="lg:col-span-5 bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
              <div className="text-xs font-semibold text-white">Synchronized Frame Telemetry</div>
              <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
                <div className="bg-[#0C121C] border border-[#263345] rounded p-2.5">
                  <div className="text-slate-400 text-[10px]">BSP / TARGET</div>
                  <div className="text-white text-base font-semibold">
                    {frame.bsp.toFixed(2)} / {frame.targetBsp.toFixed(2)} kt
                  </div>
                </div>
                <div className="bg-[#0C121C] border border-[#263345] rounded p-2.5">
                  <div className="text-slate-400 text-[10px]">VMG / TARGET</div>
                  <div className="text-emerald-400 text-base font-semibold">
                    {frame.vmg.toFixed(2)} / {frame.targetVmg.toFixed(2)} kt
                  </div>
                </div>
                <div className="bg-[#0C121C] border border-[#263345] rounded p-2.5">
                  <div className="text-slate-400 text-[10px]">TWD / TWS</div>
                  <div className="text-[#38A9FF] text-base font-semibold">
                    {frame.twd.toFixed(0)}° / {frame.tws.toFixed(1)} kt
                  </div>
                </div>
                <div className="bg-[#0C121C] border border-[#263345] rounded p-2.5">
                  <div className="text-slate-400 text-[10px]">TWA / HDG</div>
                  <div className="text-white text-base font-semibold">
                    {frame.twa}° / {frame.headingTrue.toFixed(0)}°
                  </div>
                </div>
              </div>

              {frame.maneuverEvent && (
                <div className="bg-amber-950/40 border border-amber-500/40 rounded px-3 py-2 text-xs text-amber-300 font-mono">
                  Maneuver Event: {frame.maneuverEvent}
                </div>
              )}

              {frame.competitors.length > 0 && (
                <div className="pt-2 border-t border-[#263345] space-y-1.5 text-xs">
                  <div className="text-slate-400">Competitors at T+{Math.floor(frame.elapsedSec / 60)}m:</div>
                  {frame.competitors.map((c) => (
                    <div key={c.name} className="flex justify-between font-mono text-slate-200">
                      <span className="font-sans">{c.name}</span>
                      <span>
                        SOG {c.sog.toFixed(2)} kt · VMG {c.vmg.toFixed(2)} kt
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
