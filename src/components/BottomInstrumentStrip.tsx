import React, { memo, useMemo } from 'react';
import { Pause, Play } from 'lucide-react';
import { interpolatePolarSpeed } from '../engine/polar';
import { useTactiqStore } from '../store/useTactiqStore';

export const BottomInstrumentStrip: React.FC = memo(() => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const speedUnit = useTactiqStore((s) => s.speedUnit);
  const compactMode = useTactiqStore((s) => s.compactMode);
  const bottomBarHeight = useTactiqStore((s) => s.bottomBarHeight);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);
  const weatherPlayback = useTactiqStore((s) => s.weatherPlayback);

  const setBottomBarHeight = useTactiqStore((s) => s.setBottomBarHeight);
  const setForecastHourOffset = useTactiqStore((s) => s.setForecastHourOffset);
  const setWeatherPlayback = useTactiqStore((s) => s.setWeatherPlayback);

  const maxForecastHour = useMemo(() => {
    let maxH = 48;
    for (let i = 0; i < weatherRecords.length; i++) {
      if (weatherRecords[i].hourOffset > maxH) {
        maxH = weatherRecords[i].hourOffset;
      }
    }
    return maxH;
  }, [weatherRecords]);

  const metrics = useMemo(() => {
    const targetBsp =
      polar && boat.tws !== null && boat.twa !== null
        ? interpolatePolarSpeed(polar, boat.tws, boat.twa)
        : null;
    const perfPct =
      targetBsp !== null && targetBsp > 0.1 && boat.bsp !== null
        ? (boat.bsp / targetBsp) * 100
        : null;

    const fmtSpd = (kts: number | null) =>
      kts === null ? '--' : speedUnit === 'kts' ? kts.toFixed(2) : (kts * 0.514444).toFixed(2);
    const fmtDeg = (deg: number | null) =>
      deg === null ? '--' : String(Math.round(deg)).padStart(3, '0') + '°';
    const spdLabel = speedUnit === 'kts' ? 'kt' : 'm/s';

    return [
      { label: 'BSP', value: fmtSpd(boat.bsp), unit: spdLabel, accent: 'text-[#38A9FF]' },
      { label: 'SOG', value: fmtSpd(boat.sog), unit: spdLabel, accent: 'text-slate-100' },
      { label: 'HDG', value: fmtDeg(boat.headingTrue), unit: 'T', accent: 'text-slate-100' },
      { label: 'COG', value: fmtDeg(boat.cog), unit: 'T', accent: 'text-amber-400' },
      { label: 'TWS', value: fmtSpd(boat.tws), unit: spdLabel, accent: 'text-sky-300' },
      { label: 'TWD', value: fmtDeg(boat.twd), unit: 'T', accent: 'text-sky-300' },
      {
        label: 'TWA',
        value: boat.twa === null ? '--' : `${boat.twa > 0 ? '+' : ''}${boat.twa.toFixed(0)}°`,
        unit: boat.twa === null ? '--' : boat.twa >= 0 ? 'STBD' : 'PORT',
        accent: boat.twa === null ? 'text-slate-400' : boat.twa >= 0 ? 'text-emerald-400' : 'text-rose-400',
      },
      {
        label: 'DEPTH',
        value: boat.depthMeters === null ? '--' : boat.depthMeters.toFixed(1),
        unit: 'm',
        accent: boat.depthMeters !== null && boat.depthMeters < 6 ? 'text-rose-400' : 'text-slate-100',
      },
      {
        label: 'POLAR %',
        value: perfPct === null ? '--' : `${perfPct.toFixed(1)}%`,
        unit: targetBsp === null ? 'No Polar' : `Tgt ${fmtSpd(targetBsp)}`,
        accent:
          perfPct === null
            ? 'text-slate-400'
            : perfPct >= 98
              ? 'text-emerald-400'
              : 'text-amber-400',
      },
    ];
  }, [boat, polar, speedUnit]);

  const startDragResize = (e: React.MouseEvent) => {
    const startY = e.clientY;
    const startH = bottomBarHeight;
    const onMove = (ev: MouseEvent) => {
      setBottomBarHeight(startH + (startY - ev.clientY));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <section
      aria-label="Live Instrument Strip"
      style={{ height: compactMode ? 84 : bottomBarHeight }}
      className="shrink-0 bg-[#0C121C] border-t border-[#263345] flex flex-col justify-between relative"
    >
      <div
        onMouseDown={startDragResize}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize Instrument Strip"
        className="h-1.5 w-full cursor-ns-resize hover:bg-[#38A9FF]/40 transition-colors"
      />

      <div className="px-4 flex items-center justify-between gap-2 overflow-x-auto flex-1">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="min-w-[92px] flex-1 bg-[#111827] border border-[#263345] rounded-md px-2.5 py-1.5"
          >
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-medium tracking-wide">
              <span>{m.label}</span>
              <span className="font-mono text-slate-500">{m.unit}</span>
            </div>
            <div className={`font-mono font-semibold tabular-nums ${compactMode ? 'text-base' : 'text-lg'} ${m.accent}`}>
              {m.value}
            </div>
          </div>
        ))}
      </div>

      <div className="px-4 pb-1.5 pt-1 flex items-center gap-3 border-t border-[#1E293B] text-xs">
        <button
          type="button"
          onClick={() => setWeatherPlayback(!weatherPlayback)}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#151E2B] border border-[#263345] text-slate-200 hover:border-[#38A9FF] text-[11px] whitespace-nowrap shrink-0"
          aria-label={weatherPlayback ? 'Pause Forecast Playback' : 'Play Forecast Playback'}
        >
          {weatherPlayback ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          <span>{weatherPlayback ? 'Pause' : 'Play Weather'}</span>
        </button>
        <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
          Forecast Timeline: +{String(forecastHourOffset).padStart(2, '0')}h
        </span>
        <input
          type="range"
          min={0}
          max={maxForecastHour}
          step={1}
          value={Math.min(forecastHourOffset, maxForecastHour)}
          onChange={(e) => setForecastHourOffset(Number(e.target.value))}
          aria-label="Forecast Time Scrubber"
          className="flex-1 accent-[#38A9FF]"
        />
        <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap hidden sm:inline">
          Data Age: {boat.dataAgeSeconds === null ? '--' : `${boat.dataAgeSeconds.toFixed(1)}s`}
        </span>
      </div>
    </section>
  );
});
