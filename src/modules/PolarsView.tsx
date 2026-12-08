import React, { useRef, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import {
  getOptimalVmg,
  interpolatePolarSpeed,
  serializePolarText,
} from '../engine/polar';
import { useTactiqStore } from '../store/useTactiqStore';

export const PolarsView: React.FC = () => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const initBlankPolar = useTactiqStore((s) => s.initBlankPolar);
  const updatePolarCell = useTactiqStore((s) => s.updatePolarCell);
  const updatePolarSettings = useTactiqStore((s) => s.updatePolarSettings);
  const importPolarCsv = useTactiqStore((s) => s.importPolarCsv);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      importPolarCsv(txt, file.name.replace(/\.(csv|pol|txt)$/i, ''));
      setImportMsg(`Imported polar table from ${file.name}.`);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Polar import failed.');
    }
    e.target.value = '';
  };

  const handleExport = () => {
    if (!polar) return;
    const txt = serializePolarText(polar);
    const blob = new Blob([txt], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${polar.boatName.toLowerCase().replace(/\s+/g, '-')}-polar.pol`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!polar) {
    return (
      <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">
              Polars & Boat Performance
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              No polar table loaded. Import an Expedition / ORC polar file or create an editable blank matrix.
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".pol,.csv,.txt"
            onChange={handleImport}
            className="hidden"
          />
        </div>

        {importMsg && (
          <div className="text-xs font-mono text-[#38A9FF] bg-[#111827] border border-[#263345] rounded px-3 py-2">
            {importMsg}
          </div>
        )}

        <div className="bg-[#111827] border border-[#263345] rounded-lg p-8 text-center space-y-4 max-w-xl mx-auto mt-8">
          <div className="text-base font-semibold text-white">Create or Import Your Polar Table</div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Polars drive optimal VMG laylines, Digital Twin target speed percentages, and isochrone weather routing. Start from a clean 12×8 matrix or load a semicolon/comma-separated `.pol` or `.csv` file.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => initBlankPolar()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Blank Polar Table</span>
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#151E2B] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
            >
              <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
              <span>Import Polar (.pol/.csv)</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const vmgTargets =
    boat.tws !== null ? getOptimalVmg(polar, boat.tws) : getOptimalVmg(polar, 12);
  const liveTargetBsp =
    boat.tws !== null && boat.twa !== null
      ? interpolatePolarSpeed(polar, boat.tws, boat.twa)
      : null;
  const perfPct =
    liveTargetBsp !== null && liveTargetBsp > 0.1 && boat.bsp !== null
      ? (boat.bsp / liveTargetBsp) * 100
      : null;

  const cx = 190;
  const cy = 190;
  const maxR = 160;
  const maxSpeedRef = Math.max(12, ...polar.speeds.flat());
  const rScale = maxR / maxSpeedRef;

  const displayTwsBands = [6, 10, 14, 20];
  const bandColors = ['#64748B', '#38A9FF', '#22C55E', '#F59E0B'];

  const buildCurvePath = (tws: number, side: 1 | -1) => {
    const pts: string[] = [];
    for (let twa = 30; twa <= 180; twa += 5) {
      const spd = interpolatePolarSpeed(polar, tws, side * twa);
      const r = spd * rScale;
      const rad = (twa * Math.PI) / 180;
      const x = cx + side * r * Math.sin(rad);
      const y = cy - r * Math.cos(rad);
      pts.push(`${pts.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const hasLivePoint = boat.twa !== null && boat.bsp !== null;
  const liveRad = ((Math.abs(boat.twa ?? 0)) * Math.PI) / 180;
  const liveSign = (boat.twa ?? 0) >= 0 ? 1 : -1;
  const liveX = cx + liveSign * (boat.bsp ?? 0) * rScale * Math.sin(liveRad);
  const liveY = cy - (boat.bsp ?? 0) * rScale * Math.cos(liveRad);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Polars & Boat Performance
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {polar.boatName} · {polar.boatClass} · {polar.sailConfig}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".pol,.csv,.txt"
            onChange={handleImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Import Polar (.pol/.csv)</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {importMsg && (
        <div className="text-xs font-mono text-[#38A9FF] bg-[#111827] border border-[#263345] rounded px-3 py-2">
          {importMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Interactive Polar Diagram */}
        <div className="lg:col-span-5 bg-[#111827] border border-[#263345] rounded-lg p-4 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-white">Radial Polar Diagram</h2>
            <span className="font-mono text-xs text-[#38A9FF] whitespace-nowrap">
              {perfPct !== null && boat.bsp !== null && liveTargetBsp !== null
                ? `Live: ${perfPct.toFixed(1)}% (${boat.bsp.toFixed(2)} / ${liveTargetBsp.toFixed(2)} kt)`
                : boat.bsp !== null
                  ? `Live: ${boat.bsp.toFixed(2)} kt (Enter polar speeds)`
                  : 'No live wind/speed'}
            </span>
          </div>

          <svg viewBox="0 0 380 380" className="w-full max-w-[320px]">
            {[4, 8, 12, 16].map((spd) => (
              <g key={spd}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={spd * rScale}
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="1"
                />
                <text
                  x={cx + 4}
                  y={cy - spd * rScale + 10}
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {spd}kt
                </text>
              </g>
            ))}

            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <line
                  key={deg}
                  x1={cx}
                  y1={cy}
                  x2={cx + maxR * Math.sin(rad)}
                  y2={cy - maxR * Math.cos(rad)}
                  stroke="#1E293B"
                  strokeWidth="1"
                />
              );
            })}

            {displayTwsBands.map((tws, i) => (
              <g key={tws}>
                <path
                  d={buildCurvePath(tws, 1)}
                  fill="none"
                  stroke={bandColors[i]}
                  strokeWidth="1.6"
                />
                <path
                  d={buildCurvePath(tws, -1)}
                  fill="none"
                  stroke={bandColors[i]}
                  strokeWidth="1.4"
                  strokeDasharray="3 2"
                />
              </g>
            ))}

            {hasLivePoint && (
              <>
                <line
                  x1={cx}
                  y1={cy}
                  x2={liveX}
                  y2={liveY}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <circle cx={liveX} cy={liveY} r="5" fill="#38A9FF" stroke="#FFFFFF" strokeWidth="1.5" />
              </>
            )}
          </svg>

          <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-mono text-slate-300 mt-2">
            {displayTwsBands.map((tws, i) => (
              <span key={tws} className="flex items-center gap-1">
                <span
                  className="w-2.5 h-0.5 inline-block"
                  style={{ backgroundColor: bandColors[i] }}
                />
                <span>{tws} kt</span>
              </span>
            ))}
          </div>
        </div>

        {/* Configuration & VMG Targets */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-4">
          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-4 text-xs">
            <h2 className="text-sm font-semibold text-white">Vessel & Hydrodynamic Factors</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="polar-boat-name" className="block text-slate-400 mb-1">
                  Boat Name
                </label>
                <input
                  id="polar-boat-name"
                  type="text"
                  value={polar.boatName}
                  onChange={(e) => updatePolarSettings({ boatName: e.target.value })}
                  className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="polar-boat-class" className="block text-slate-400 mb-1">
                  Boat Class
                </label>
                <input
                  id="polar-boat-class"
                  type="text"
                  value={polar.boatClass}
                  onChange={(e) => updatePolarSettings({ boatClass: e.target.value })}
                  className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sail-cfg" className="block text-slate-400 mb-1">
                Sail Configuration
              </label>
              <select
                id="sail-cfg"
                value={polar.sailConfig}
                onChange={(e) => updatePolarSettings({ sailConfig: e.target.value })}
                className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
              >
                <option>Default Sail Plan</option>
                <option>J2 + Full Main (Race)</option>
                <option>J1 Light + Full Main</option>
                <option>J3 Heavy + 1 Reef</option>
                <option>A2 Runner + Main</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <label htmlFor="port-asym">Port Asymmetry</label>
                  <span className="font-mono text-[#38A9FF]">{polar.portAsymmetryPct}%</span>
                </div>
                <input
                  id="port-asym"
                  type="range"
                  min={-5}
                  max={5}
                  step={0.2}
                  value={polar.portAsymmetryPct}
                  onChange={(e) =>
                    updatePolarSettings({ portAsymmetryPct: Number(e.target.value) })
                  }
                  className="w-full accent-[#38A9FF]"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <label htmlFor="sea-state">Sea State Factor</label>
                  <span className="font-mono text-[#38A9FF]">
                    {(polar.seaStateFactor * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  id="sea-state"
                  type="range"
                  min={0.8}
                  max={1.05}
                  step={0.01}
                  value={polar.seaStateFactor}
                  onChange={(e) =>
                    updatePolarSettings({ seaStateFactor: Number(e.target.value) })
                  }
                  className="w-full accent-[#38A9FF]"
                />
              </div>
            </div>
          </div>

          <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 grid grid-cols-2 gap-4 font-mono text-xs tabular-nums">
            <div>
              <div className="text-slate-400 text-[10px]">
                OPT UPWIND TWA ({boat.tws !== null ? `${boat.tws.toFixed(1)}kt` : '12kt ref'})
              </div>
              <div className="text-white text-lg font-semibold mt-0.5">{vmgTargets.upwindTwa.toFixed(1)}°</div>
            </div>
            <div>
              <div className="text-slate-400 text-[10px]">UPWIND VMG TGT</div>
              <div className="text-emerald-400 text-lg font-semibold mt-0.5">{vmgTargets.upwindVmg.toFixed(2)} kt</div>
            </div>
            <div>
              <div className="text-slate-400 text-[10px]">OPT DOWNWIND TWA</div>
              <div className="text-white text-lg font-semibold mt-0.5">{vmgTargets.downwindTwa.toFixed(1)}°</div>
            </div>
            <div>
              <div className="text-slate-400 text-[10px]">DOWNWIND VMG TGT</div>
              <div className="text-[#38A9FF] text-lg font-semibold mt-0.5">{vmgTargets.downwindVmg.toFixed(2)} kt</div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Width Editable Polar Matrix */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263345] text-xs font-semibold text-white">
          Editable Polar Table (Knots · TWA Rows × TWS Columns)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right font-mono tabular-nums">
            <thead className="bg-[#0C121C] text-slate-400 border-b border-[#263345]">
              <tr>
                <th className="py-2 px-3 text-left whitespace-nowrap">TWA \ TWS</th>
                {polar.twsColumns.map((tws) => (
                  <th key={tws} className="py-2 px-2 whitespace-nowrap">
                    {tws}kt
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {polar.twaRows.map((twa, rIdx) => (
                <tr key={twa} className="hover:bg-[#151E2B]/50">
                  <td className="py-1.5 px-3 text-left font-semibold text-slate-300 whitespace-nowrap">
                    {twa}°
                  </td>
                  {polar.speeds[rIdx].map((spd, cIdx) => (
                    <td key={cIdx} className="py-1 px-1.5">
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="35"
                        aria-label={`Polar speed at TWA ${twa} TWS ${polar.twsColumns[cIdx]}`}
                        value={spd}
                        onChange={(e) =>
                          updatePolarCell(rIdx, cIdx, Number(e.target.value) || 0)
                        }
                        className="w-16 bg-[#090D14] border border-[#263345] rounded px-1.5 py-0.5 text-right text-slate-100 focus:border-[#38A9FF] focus:outline-none"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
