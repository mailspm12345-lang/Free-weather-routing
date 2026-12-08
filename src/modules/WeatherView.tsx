import React, { useMemo, useRef, useState } from 'react';
import { Download, FileUp, Trash2, Upload } from 'lucide-react';
import {
  WEATHER_MODEL_META,
  compareLoadedModels,
  exportWeatherTemplateCsv,
  inspectWeatherFileHeader,
  type GribInspectionResult,
} from '../engine/weather';
import { useTactiqStore } from '../store/useTactiqStore';
import type { WeatherModelId } from '../types/marine';

const MODEL_COLORS: Record<WeatherModelId, string> = {
  ECMWF: '#38A9FF',
  GFS: '#F59E0B',
  ICON: '#22C55E',
  AIFS: '#C084FC',
};

export const WeatherView: React.FC = () => {
  const gribInputRef = useRef<HTMLInputElement | null>(null);
  const dataInputRef = useRef<HTMLInputElement | null>(null);
  const [headerNote, setHeaderNote] = useState<GribInspectionResult | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [selectedMetric, setSelectedMetric] = useState<
    'tws' | 'twd' | 'pressureHpa' | 'waveHeightM' | 'currentDriftKts'
  >('tws');

  const boat = useTactiqStore((s) => s.boat);
  const chartCenter = useTactiqStore((s) => s.chartCenter);
  const cursorPos = useTactiqStore((s) => s.cursorPos);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const lastGribSummary = useTactiqStore((s) => s.lastGribSummary);
  const activeWeatherModel = useTactiqStore((s) => s.activeWeatherModel);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);

  const setActiveWeatherModel = useTactiqStore((s) => s.setActiveWeatherModel);
  const setForecastHourOffset = useTactiqStore((s) => s.setForecastHourOffset);
  const importWeatherText = useTactiqStore((s) => s.importWeatherText);
  const importWeatherGrib = useTactiqStore((s) => s.importWeatherGrib);
  const clearWeatherRecords = useTactiqStore((s) => s.clearWeatherRecords);

  const probePos = cursorPos || boat.position || chartCenter;
  const horizon = useMemo(
    () => compareLoadedModels(weatherRecords, probePos),
    [weatherRecords, probePos]
  );
  const activePoint =
    horizon.find((p) => p.hourOffset >= forecastHourOffset) || horizon[0] || null;

  const handleGribUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setHeaderNote(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const header = inspectWeatherFileHeader(file.name, bytes.slice(0, 64));

      if (header.detectedFormat === 'NetCDF') {
        setHeaderNote({ ...header, sizeBytes: file.size });
        setUploadError(
          'NetCDF (.nc) container verified, but browser binary decoding currently supports GRIB1 (.grb/.grib), GRIB2 (.grb2/.grib2), CSV, and JSON.'
        );
        e.target.value = '';
        return;
      }

      const summary = await importWeatherGrib(bytes, file.name, activeWeatherModel);
      setUploadStatus(
        `Decoded ${summary.decodedFieldCount} GRIB${summary.editions.join('/')} field(s) -> ${summary.recordCount} weather grid points across ${summary.forecastHours.length} time step(s) (${summary.variables.join(', ') || 'surface fields'}).`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to decode GRIB file.');
    }
    e.target.value = '';
  };

  const handleWeatherDataUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const lower = file.name.toLowerCase();
      if (
        lower.endsWith('.grb') ||
        lower.endsWith('.grb2') ||
        lower.endsWith('.grib') ||
        lower.endsWith('.grib2')
      ) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const summary = await importWeatherGrib(bytes, file.name, activeWeatherModel);
        setUploadStatus(
          `Decoded ${summary.decodedFieldCount} GRIB field(s) -> ${summary.recordCount} records from ${file.name}.`
        );
      } else {
        const txt = await file.text();
        const count = importWeatherText(txt, activeWeatherModel);
        setUploadStatus(`Loaded ${count} forecast records from ${file.name}.`);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Weather file import failed.');
    }
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const csv = exportWeatherTemplateCsv();
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tactiq-weather-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const svgWidth = 720;
  const svgHeight = 200;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = svgWidth - padL - padR;
  const plotH = svgHeight - padT - padB;

  const modelIds: WeatherModelId[] = ['ECMWF', 'GFS', 'ICON', 'AIFS'];
  const maxHour = horizon.length > 0 ? Math.max(1, ...horizon.map((h) => h.hourOffset)) : 18;
  const allVals = horizon.flatMap((pt) =>
    modelIds
      .map((m) => pt.models[m]?.[selectedMetric])
      .filter((v): v is number => v !== undefined)
  );
  const minVal = allVals.length > 0 ? Math.min(...allVals) : 0;
  const maxVal = allVals.length > 0 ? Math.max(...allVals) : 20;
  const span = Math.max(0.5, maxVal - minVal);

  const toX = (h: number) => padL + (h / maxHour) * plotW;
  const toY = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Weather Intelligence Engine
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Probe: {probePos.lat.toFixed(4)}°, {probePos.lon.toFixed(4)}° ·{' '}
            {weatherRecords.length} loaded forecast record(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={gribInputRef}
            type="file"
            accept=".grb,.grb2,.grib,.grib2,.nc,.cdf"
            onChange={handleGribUpload}
            data-testid="grib-file-input"
            className="hidden"
          />
          <input
            ref={dataInputRef}
            type="file"
            accept=".csv,.json,.txt,.grb,.grb2,.grib,.grib2"
            onChange={handleWeatherDataUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => gribInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>Load GRIB1 / GRIB2</span>
          </button>
          <button
            type="button"
            onClick={() => dataInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Upload CSV / JSON</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>CSV Template</span>
          </button>
          {weatherRecords.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearWeatherRecords();
                setUploadStatus(null);
                setUploadError(null);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {uploadStatus && (
        <div className="bg-[#111827] border border-[#38A9FF]/40 rounded-lg px-3.5 py-2 text-xs font-mono text-[#38A9FF]">
          {uploadStatus}
        </div>
      )}

      {uploadError && (
        <div className="bg-rose-950/40 border border-rose-500/40 rounded-lg px-3.5 py-2 text-xs font-mono text-rose-300">
          {uploadError}
        </div>
      )}

      {headerNote && (
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-white">{headerNote.fileName}</span>{' '}
            <span className="font-mono text-slate-400">({headerNote.detectedFormat})</span>
            <p className="text-slate-300 mt-0.5">{headerNote.note}</p>
          </div>
        </div>
      )}

      {lastGribSummary && (
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white">{lastGribSummary.fileName}</span>
              <span className="font-mono text-[#38A9FF]">
                GRIB{lastGribSummary.editions.join('/')} · {lastGribSummary.modelsDetected.join(', ')}
              </span>
            </div>
            <span className="font-mono text-slate-400 tabular-nums">
              {lastGribSummary.gridDimensions} · {(lastGribSummary.sizeBytes / 1024).toFixed(1)} KB
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 font-mono text-[11px] text-slate-300">
            <div>
              <span className="text-slate-500">Parameters:</span>{' '}
              {lastGribSummary.variables.join(', ') || 'None'}
            </div>
            <div>
              <span className="text-slate-500">Forecast Steps:</span>{' '}
              {lastGribSummary.forecastHours.map((h) => `+${h}h`).join(', ')}
            </div>
            <div>
              <span className="text-slate-500">Bounds:</span>{' '}
              {lastGribSummary.bounds
                ? `${lastGribSummary.bounds.minLat}°..${lastGribSummary.bounds.maxLat}°N, ${lastGribSummary.bounds.minLon}°..${lastGribSummary.bounds.maxLon}°E`
                : 'N/A'}
            </div>
          </div>
          {lastGribSummary.warnings.length > 0 && (
            <div className="text-[11px] font-mono text-amber-300">
              Notes: {lastGribSummary.warnings.join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* Active Model Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {modelIds.map((id) => {
          const prov = WEATHER_MODEL_META[id];
          const sample = activePoint?.models[id];
          const active = activeWeatherModel === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveWeatherModel(id)}
              className={`text-left p-3.5 rounded-lg border transition-colors ${
                active
                  ? 'bg-[#151E2B] border-[#38A9FF]'
                  : 'bg-[#111827] border-[#263345] hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">{prov.name}</span>
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: MODEL_COLORS[id] }}
                />
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-400">
                {prov.resolutionKm} km grid
              </div>
              <div className="mt-2 font-mono text-base font-semibold tabular-nums text-slate-100">
                {sample ? `${sample.twd.toFixed(0)}° / ${sample.tws.toFixed(1)} kt` : 'No data loaded'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {sample
                  ? `Gusts ${sample.gusts} kt · ${sample.pressureHpa} hPa · ${sample.waveHeightM}m`
                  : 'Load GRIB or CSV/JSON forecast'}
              </div>
            </button>
          );
        })}
      </div>

      {horizon.length === 0 ? (
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-white">
            No Weather Forecast Data Loaded
          </div>
          <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
            Upload a binary GRIB1 / GRIB2 file (.grb, .grb2, .grib, .grib2) from Saildocs, NOAA NOMADS, ECMWF, or DWD ICON to decode wind vectors, gusts, pressure, waves, ocean currents, temperature, clouds, and rain directly onto your chart and weather router—or upload CSV / JSON grids.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => gribInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
            >
              Load GRIB1 / GRIB2 File
            </button>
            <button
              type="button"
              onClick={() => dataInputRef.current?.click()}
              className="px-3 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs text-slate-200 hover:border-[#38A9FF]"
            >
              Upload CSV / JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="px-3 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs text-slate-200 hover:border-[#38A9FF]"
            >
              Download CSV Template
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Multi-Model Comparison Chart */}
          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Loaded Model Comparison (0h to +{maxHour}h)
                </h2>
                <p className="text-xs text-slate-400">
                  {activePoint
                    ? `Spread at +${activePoint.hourOffset}h: ±${activePoint.spreadTwsKts} kt · ±${activePoint.spreadTwdDeg}° · Uncertainty: ${activePoint.uncertaintyLabel}`
                    : ''}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#090D14] border border-[#263345] rounded-md">
                {(
                  [
                    { id: 'tws', label: 'Wind Speed' },
                    { id: 'twd', label: 'Wind Dir' },
                    { id: 'pressureHpa', label: 'Pressure' },
                    { id: 'waveHeightM', label: 'Wave Ht' },
                    { id: 'currentDriftKts', label: 'Current' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedMetric(tab.id)}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                      selectedMetric === tab.id
                        ? 'bg-[#151E2B] text-[#38A9FF]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-52 overflow-visible">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const val = minVal + span * frac;
                const y = toY(val);
                return (
                  <g key={frac}>
                    <line x1={padL} y1={y} x2={svgWidth - padR} y2={y} stroke="#1E293B" strokeWidth="1" />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val.toFixed(
                        selectedMetric === 'waveHeightM' || selectedMetric === 'currentDriftKts' ? 1 : 0
                      )}
                    </text>
                  </g>
                );
              })}

              <line
                x1={toX(Math.min(maxHour, forecastHourOffset))}
                y1={padT}
                x2={toX(Math.min(maxHour, forecastHourOffset))}
                y2={svgHeight - padB}
                stroke="#38A9FF"
                strokeDasharray="4 3"
                strokeWidth="1.2"
              />

              {modelIds.map((id) => {
                const pts = horizon
                  .filter((h) => h.models[id] !== undefined)
                  .map((h) => `${toX(h.hourOffset)},${toY(h.models[id]![selectedMetric])}`)
                  .join(' ');
                if (!pts) return null;
                return (
                  <polyline
                    key={id}
                    fill="none"
                    stroke={MODEL_COLORS[id]}
                    strokeWidth={activeWeatherModel === id ? 2.4 : 1.5}
                    strokeOpacity={activeWeatherModel === id ? 1 : 0.75}
                    points={pts}
                  />
                );
              })}

              {horizon
                .filter(
                  (_, idx) =>
                    horizon.length <= 12 ||
                    idx === horizon.length - 1 ||
                    idx % Math.ceil(horizon.length / 10) === 0
                )
                .map((h) => (
                  <text
                    key={h.hourOffset}
                    x={toX(h.hourOffset)}
                    y={svgHeight - 6}
                    textAnchor="middle"
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    +{h.hourOffset}h
                  </text>
                ))}
            </svg>
          </div>

          {/* Hourly Model Comparison Table */}
          <div className="bg-[#111827] border border-[#263345] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#263345] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">
                Loaded Forecast Matrix at Probe (Click row to scrub timeline)
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {horizon.length} time steps
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0C121C] text-slate-400 font-mono text-[11px] border-b border-[#263345]">
                  <tr>
                    <th className="py-2 px-3">Offset</th>
                    <th className="py-2 px-3">ECMWF</th>
                    <th className="py-2 px-3">GFS</th>
                    <th className="py-2 px-3">ICON</th>
                    <th className="py-2 px-3">AIFS</th>
                    <th className="py-2 px-3">Gust / Press</th>
                    <th className="py-2 px-3">Wave / Cur</th>
                    <th className="py-2 px-3">Temp / Cloud</th>
                    <th className="py-2 px-3">Uncertainty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
                  {horizon.map((p) => {
                    const sel = p.hourOffset === forecastHourOffset;
                    const ref =
                      p.models[activeWeatherModel] ||
                      p.models.ECMWF ||
                      p.models.GFS ||
                      p.models.ICON ||
                      p.models.AIFS;
                    return (
                      <tr
                        key={p.hourOffset}
                        onClick={() => setForecastHourOffset(p.hourOffset)}
                        className={`cursor-pointer transition-colors ${
                          sel ? 'bg-[#151E2B] text-white' : 'hover:bg-[#151E2B]/60 text-slate-300'
                        }`}
                      >
                        <td className="py-2 px-3 font-semibold text-[#38A9FF]">+{p.hourOffset}h</td>
                        <td className="py-2 px-3">
                          {p.models.ECMWF ? `${p.models.ECMWF.twd.toFixed(0)}° / ${p.models.ECMWF.tws.toFixed(1)}kt` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {p.models.GFS ? `${p.models.GFS.twd.toFixed(0)}° / ${p.models.GFS.tws.toFixed(1)}kt` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {p.models.ICON ? `${p.models.ICON.twd.toFixed(0)}° / ${p.models.ICON.tws.toFixed(1)}kt` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {p.models.AIFS ? `${p.models.AIFS.twd.toFixed(0)}° / ${p.models.AIFS.tws.toFixed(1)}kt` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {ref ? `${ref.gusts.toFixed(1)}kt · ${ref.pressureHpa}hPa` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {ref ? `${ref.waveHeightM}m · ${ref.currentDriftKts}kt@${ref.currentSetDeg}°` : '--'}
                        </td>
                        <td className="py-2 px-3">
                          {ref ? `${ref.tempC}°C · ${ref.cloudCoverPct}%` : '--'}
                        </td>
                        <td
                          className={`py-2 px-3 font-semibold ${
                            p.uncertaintyLabel === 'Low'
                              ? 'text-emerald-400'
                              : p.uncertaintyLabel === 'Moderate'
                                ? 'text-amber-400'
                                : p.uncertaintyLabel === 'High'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                          }`}
                        >
                          {p.uncertaintyLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
