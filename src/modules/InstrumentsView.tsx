import React, { useRef, useState } from 'react';
import { Compass, Plus, Radio, Terminal, Trash2, Upload, Wrench } from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';
import type { InstrumentConnection } from '../types/marine';

const PROTOCOLS: InstrumentConnection['protocol'][] = [
  'NMEA 0183',
  'NMEA 2000',
  'TCP',
  'UDP',
  'Serial',
  'B&G H5000',
  'Garmin GNX',
  'Raymarine SeaTalkNG',
  'NKE',
  'Sailmon',
  'Actisense NGT-1',
];

export const InstrumentsView: React.FC = () => {
  const nmeaFileRef = useRef<HTMLInputElement | null>(null);
  const [nmeaInput, setNmeaInput] = useState('');
  const [nmeaFeedback, setNmeaFeedback] = useState<string | null>(null);

  const boat = useTactiqStore((s) => s.boat);
  const awaOffsetDeg = useTactiqStore((s) => s.awaOffsetDeg);
  const bspScaleFactor = useTactiqStore((s) => s.bspScaleFactor);
  const connections = useTactiqStore((s) => s.connections);
  const alarms = useTactiqStore((s) => s.alarms);
  const nmeaLog = useTactiqStore((s) => s.nmeaLog);

  const setManualTelemetry = useTactiqStore((s) => s.setManualTelemetry);
  const ingestNmeaLine = useTactiqStore((s) => s.ingestNmeaLine);
  const ingestNmeaBatch = useTactiqStore((s) => s.ingestNmeaBatch);
  const setCalibration = useTactiqStore((s) => s.setCalibration);
  const addConnection = useTactiqStore((s) => s.addConnection);
  const removeConnection = useTactiqStore((s) => s.removeConnection);
  const toggleConnectionStatus = useTactiqStore((s) => s.toggleConnectionStatus);
  const toggleAlarm = useTactiqStore((s) => s.toggleAlarm);

  // Manual entry form state
  const [mLat, setMLat] = useState(boat.position?.lat.toString() ?? '');
  const [mLon, setMLon] = useState(boat.position?.lon.toString() ?? '');
  const [mHdg, setMHdg] = useState(boat.headingTrue?.toString() ?? '');
  const [mSog, setMSog] = useState(boat.sog?.toString() ?? '');
  const [mBsp, setMBsp] = useState(boat.bsp?.toString() ?? '');
  const [mTwd, setMTwd] = useState(boat.twd?.toString() ?? '');
  const [mTws, setMTws] = useState(boat.tws?.toString() ?? '');
  const [mDepth, setMDepth] = useState(boat.depthMeters?.toString() ?? '');
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  // Gateway form state
  const [connLabel, setConnLabel] = useState('');
  const [connProto, setConnProto] = useState<InstrumentConnection['protocol']>('NMEA 0183');
  const [connEndpoint, setConnEndpoint] = useState('tcp://192.168.1.50:10110');

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
    setManualTelemetry({
      lat: num(mLat),
      lon: num(mLon),
      headingTrue: num(mHdg),
      cog: num(mHdg),
      sog: num(mSog),
      bsp: num(mBsp),
      twd: num(mTwd),
      tws: num(mTws),
      depthMeters: num(mDepth),
    });
    setManualFeedback('Manual vessel position & telemetry updated.');
  };

  const handleInject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nmeaInput.trim()) return;
    const res = ingestNmeaLine(nmeaInput);
    setNmeaFeedback(res.summary);
  };

  const handleNmeaBatchFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const res = ingestNmeaBatch(txt);
      setNmeaFeedback(`Ingested ${res.count} valid NMEA sentence(s) (${res.errors} skipped) from ${file.name}.`);
    } catch (err) {
      setNmeaFeedback(err instanceof Error ? err.message : 'Failed to parse NMEA log file.');
    }
    e.target.value = '';
  };

  const handleAddGateway = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connLabel.trim() || !connEndpoint.trim()) return;
    addConnection({
      label: connLabel.trim(),
      protocol: connProto,
      endpoint: connEndpoint.trim(),
    });
    setConnLabel('');
  };

  const fmt = (v: number | null, dec = 1, unit = '') =>
    v === null ? '--' : `${v.toFixed(dec)}${unit ? ` ${unit}` : ''}`;

  const tiles = [
    { label: 'AWA', value: fmt(boat.awa, 1, '°') },
    { label: 'AWS', value: fmt(boat.aws, 1, 'kt') },
    { label: 'TWA', value: fmt(boat.twa, 1, '°') },
    { label: 'TWS', value: fmt(boat.tws, 1, 'kt') },
    { label: 'Heading (True)', value: fmt(boat.headingTrue, 1, '°') },
    { label: 'COG', value: fmt(boat.cog, 1, '°') },
    { label: 'SOG', value: fmt(boat.sog, 2, 'kt') },
    { label: 'Boat Speed', value: fmt(boat.bsp, 2, 'kt') },
    { label: 'Depth', value: fmt(boat.depthMeters, 1, 'm') },
    { label: 'Water Temp', value: fmt(boat.waterTempC, 1, '°C') },
    { label: 'Rudder Angle', value: fmt(boat.rudderAngleDeg, 1, '°') },
    {
      label: 'Heel / Pitch',
      value:
        boat.heelDeg !== null && boat.pitchDeg !== null
          ? `${boat.heelDeg.toFixed(1)}° / ${boat.pitchDeg.toFixed(1)}°`
          : '--',
    },
    { label: 'Leeway', value: fmt(boat.leewayDeg, 1, '°') },
    {
      label: 'GPS Quality',
      value: boat.hdop !== null ? `${boat.gpsQuality} (${boat.hdop})` : boat.gpsQuality,
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Instrument Integration & Telemetry Input
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Manual vessel coordinates, NMEA 0183 log & sentence ingestion, gateways, calibration, and marine alarms
          </p>
        </div>

        <div className="text-xs font-mono text-slate-400">
          Source: <span className="text-[#38A9FF] uppercase">{boat.source}</span>
        </div>
      </div>

      {/* Live Instrument Tile Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="bg-[#111827] border border-[#263345] rounded-lg p-3">
            <div className="text-[11px] text-slate-400 truncate">{t.label}</div>
            <div className="font-mono text-base font-semibold tabular-nums text-white mt-1">
              {t.value}
            </div>
          </div>
        ))}
      </div>

      {/* Manual Vessel Position & Telemetry Quick Entry */}
      <form
        onSubmit={handleManualSubmit}
        className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Compass className="w-4 h-4 text-[#38A9FF]" />
            <span>Manual Vessel Position & Telemetry Entry</span>
          </div>
          {manualFeedback && (
            <span className="text-xs font-mono text-emerald-400">{manualFeedback}</span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
          {[
            { id: 'man-lat', label: 'Latitude (°)', val: mLat, set: setMLat, ph: '41.4901' },
            { id: 'man-lon', label: 'Longitude (°)', val: mLon, set: setMLon, ph: '-71.3128' },
            { id: 'man-hdg', label: 'Heading (°T)', val: mHdg, set: setMHdg, ph: '215' },
            { id: 'man-sog', label: 'SOG (kt)', val: mSog, set: setMSog, ph: '7.8' },
            { id: 'man-bsp', label: 'BSP (kt)', val: mBsp, set: setMBsp, ph: '7.6' },
            { id: 'man-twd', label: 'TWD (°T)', val: mTwd, set: setMTwd, ph: '235' },
            { id: 'man-tws', label: 'TWS (kt)', val: mTws, set: setMTws, ph: '14.5' },
            { id: 'man-depth', label: 'Depth (m)', val: mDepth, set: setMDepth, ph: '18.2' },
          ].map((f) => (
            <div key={f.id}>
              <label htmlFor={f.id} className="block text-[11px] text-slate-400 mb-1">
                {f.label}
              </label>
              <input
                id={f.id}
                type="number"
                step="any"
                placeholder={f.ph}
                value={f.val}
                onChange={(e) => f.set(e.target.value)}
                className="w-full bg-[#090D14] border border-[#263345] rounded px-2 py-1.5 font-mono text-slate-100 focus:border-[#38A9FF] focus:outline-none"
              />
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            Apply Manual Telemetry
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hardware & Protocol Gateways */}
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Radio className="w-4 h-4 text-[#38A9FF]" />
            <span>Marine Sensor Connections ({connections.length})</span>
          </div>

          <form onSubmit={handleAddGateway} className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input
              type="text"
              placeholder="Gateway name"
              aria-label="Gateway Name"
              value={connLabel}
              onChange={(e) => setConnLabel(e.target.value)}
              className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
            />
            <select
              aria-label="Gateway Protocol"
              value={connProto}
              onChange={(e) => setConnProto(e.target.value as InstrumentConnection['protocol'])}
              className="bg-[#090D14] border border-[#263345] rounded px-2 py-1.5 text-slate-100"
            >
              {PROTOCOLS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Endpoint / Port"
              aria-label="Gateway Endpoint"
              value={connEndpoint}
              onChange={(e) => setConnEndpoint(e.target.value)}
              className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
            />
            <button
              type="submit"
              className="flex items-center justify-center gap-1 px-3 py-1.5 rounded bg-[#151E2B] border border-[#263345] text-slate-100 hover:border-[#38A9FF]"
            >
              <Plus className="w-3.5 h-3.5 text-[#38A9FF]" />
              <span>Add Gateway</span>
            </button>
          </form>

          {connections.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">
              No instrument gateways configured. Add a TCP, UDP, Serial, NMEA 0183, or NMEA 2000 endpoint above.
            </div>
          ) : (
            <div className="space-y-2">
              {connections.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 bg-[#0C121C] border border-[#263345] rounded-md p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white truncate">{c.label}</div>
                    <div className="font-mono text-[11px] text-slate-400 truncate">
                      {c.protocol} · {c.endpoint}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono text-[11px]">
                      <div
                        className={
                          c.status === 'Disconnected' ? 'text-slate-500' : 'text-emerald-400'
                        }
                      >
                        {c.status}
                      </div>
                      <div className="text-slate-500">{c.hz} Hz</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleConnectionStatus(c.id)}
                      className="px-2.5 py-1 rounded bg-[#151E2B] border border-[#263345] text-slate-200 hover:border-[#38A9FF]"
                    >
                      {c.status === 'Disconnected' ? 'Connect' : 'Disconnect'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeConnection(c.id)}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      aria-label={`Remove ${c.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Calibration & Alarms */}
        <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Wrench className="w-4 h-4 text-[#38A9FF]" />
            <span>Sensor Calibration & Marine Alarms</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-[#0C121C] border border-[#263345] rounded p-3">
              <div className="flex justify-between mb-1">
                <label htmlFor="awa-offset" className="text-slate-300">MHU AWA Alignment Offset</label>
                <span className="font-mono text-[#38A9FF]">{awaOffsetDeg.toFixed(1)}°</span>
              </div>
              <input
                id="awa-offset"
                type="range"
                min={-10}
                max={10}
                step={0.5}
                value={awaOffsetDeg}
                onChange={(e) => setCalibration(Number(e.target.value), bspScaleFactor)}
                className="w-full accent-[#38A9FF]"
              />
            </div>

            <div className="bg-[#0C121C] border border-[#263345] rounded p-3">
              <div className="flex justify-between mb-1">
                <label htmlFor="bsp-scale" className="text-slate-300">Paddlewheel Speed Factor</label>
                <span className="font-mono text-[#38A9FF]">{bspScaleFactor.toFixed(2)}x</span>
              </div>
              <input
                id="bsp-scale"
                type="range"
                min={0.85}
                max={1.15}
                step={0.01}
                value={bspScaleFactor}
                onChange={(e) => setCalibration(awaOffsetDeg, Number(e.target.value))}
                className="w-full accent-[#38A9FF]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            {alarms.map((a) => (
              <label
                key={a.id}
                className="flex items-center justify-between bg-[#0C121C] border border-[#263345] rounded px-3 py-2 text-xs cursor-pointer"
              >
                <span className="text-slate-200">
                  {a.label}{' '}
                  <span className="font-mono text-slate-400">
                    ({a.operator} {a.threshold} {a.unit})
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={a.enabled}
                  onChange={() => toggleAlarm(a.id)}
                  className="accent-[#38A9FF]"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Live NMEA 0183 Parser & Batch File Ingestion */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="w-4 h-4 text-[#38A9FF]" />
            <span>NMEA 0183 Sentence Parser & Log Ingestion</span>
          </div>
          <div>
            <input
              ref={nmeaFileRef}
              type="file"
              accept=".nmea,.txt,.log"
              onChange={handleNmeaBatchFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => nmeaFileRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
            >
              <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
              <span>Upload NMEA Log (.nmea/.txt)</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleInject} className="flex flex-wrap gap-2">
          <input
            type="text"
            aria-label="NMEA 0183 Sentence Input"
            value={nmeaInput}
            onChange={(e) => setNmeaInput(e.target.value)}
            placeholder="Paste NMEA sentence e.g. $GPRMC,123519,A,4807.038,N,01131.000,E,7.5,215.0,230326,003.1,W*6A or $IIMWV,035.5,R,18.2,N,A"
            className="flex-1 min-w-[260px] bg-[#090D14] border border-[#263345] rounded-md px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-[#38A9FF] focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            Parse & Apply Sentence
          </button>
        </form>

        {nmeaFeedback && (
          <div className="text-xs font-mono text-[#38A9FF]">{nmeaFeedback}</div>
        )}

        <div className="bg-[#090D14] border border-[#263345] rounded p-3 font-mono text-[11px] text-slate-400 space-y-1 max-h-36 overflow-y-auto">
          {nmeaLog.length === 0 ? (
            <div>No NMEA sentences ingested yet.</div>
          ) : (
            nmeaLog.map((line, i) => <div key={i}>{line}</div>)
          )}
        </div>
      </div>
    </div>
  );
};
