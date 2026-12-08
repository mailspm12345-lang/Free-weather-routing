import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { bearingDeg, distanceNm } from '../engine/navigation';
import { useTactiqStore } from '../store/useTactiqStore';
import type { AISTarget } from '../types/marine';

export const AisFleetView: React.FC = () => {
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const aisTargets = useTactiqStore((s) => s.aisTargets);
  const selectedTargetMmsi = useTactiqStore((s) => s.selectedTargetMmsi);

  const setSelectedTargetMmsi = useTactiqStore((s) => s.setSelectedTargetMmsi);
  const addAisTarget = useTactiqStore((s) => s.addAisTarget);
  const removeAisTarget = useTactiqStore((s) => s.removeAisTarget);
  const setChartCenter = useTactiqStore((s) => s.setChartCenter);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);

  const [name, setName] = useState('');
  const [mmsi, setMmsi] = useState('');
  const [vesselType, setVesselType] = useState<AISTarget['vesselType']>('Racing Yacht');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [sog, setSog] = useState('7.5');
  const [cog, setCog] = useState('180');
  const [isCompetitor, setIsCompetitor] = useState(true);

  const handleAddTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const latNum = Number(lat);
    const lonNum = Number(lon);
    if (!name.trim() || Number.isNaN(latNum) || Number.isNaN(lonNum)) return;
    const cogNum = Number(cog) || 0;
    addAisTarget({
      mmsi: mmsi.trim() || String(Math.floor(200000000 + Math.random() * 700000000)),
      name: name.trim(),
      vesselType,
      position: { lat: latNum, lon: lonNum },
      sog: Number(sog) || 0,
      cog: cogNum,
      heading: cogNum,
      lengthM: 12,
      isCompetitor,
      teamColor: isCompetitor ? '#F59E0B' : undefined,
    });
    setName('');
    setMmsi('');
  };

  const competitors = aisTargets.filter((t) => t.isCompetitor);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            AIS Traffic & Fleet Intelligence
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            CPA/TCPA collision risk analysis, competitor tracking, and relative fleet speed comparison
          </p>
        </div>
      </div>

      {/* Add AIS / Competitor Target */}
      <form
        onSubmit={handleAddTarget}
        className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3"
      >
        <div className="text-xs font-semibold text-white">Add AIS Vessel or Fleet Competitor</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
          <input
            type="text"
            placeholder="Vessel Name"
            aria-label="AIS Vessel Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
          />
          <input
            type="text"
            placeholder="MMSI (optional)"
            aria-label="MMSI"
            value={mmsi}
            onChange={(e) => setMmsi(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
          />
          <select
            aria-label="Vessel Type"
            value={vesselType}
            onChange={(e) => setVesselType(e.target.value as AISTarget['vesselType'])}
            className="bg-[#090D14] border border-[#263345] rounded px-2 py-1.5 text-slate-100"
          >
            <option>Racing Yacht</option>
            <option>Cargo</option>
            <option>Ferry</option>
            <option>Coast Guard</option>
            <option>Support RIB</option>
          </select>
          <input
            type="number"
            step="any"
            placeholder="Lat"
            aria-label="Target Latitude"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            type="number"
            step="any"
            placeholder="Lon"
            aria-label="Target Longitude"
            value={lon}
            onChange={(e) => setLon(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            type="number"
            step="any"
            placeholder="SOG (kt)"
            aria-label="Target SOG"
            value={sog}
            onChange={(e) => setSog(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
          />
          <input
            type="number"
            step="any"
            placeholder="COG (°)"
            aria-label="Target COG"
            value={cog}
            onChange={(e) => setCog(e.target.value)}
            className="bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 font-mono text-slate-100"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1 px-3 py-1.5 rounded bg-[#38A9FF] text-[#090D14] font-semibold hover:bg-[#5BB8FF]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={isCompetitor}
            onChange={(e) => setIsCompetitor(e.target.checked)}
            className="accent-[#38A9FF]"
          />
          <span>Track as Race Competitor</span>
        </label>
      </form>

      {/* Competitor Fleet Leaderboard */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263345] text-xs font-semibold text-white">
          Race Fleet Relative Comparison (Own Vessel vs Competitors)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0C121C] text-slate-400 font-mono text-[11px] border-b border-[#263345]">
              <tr>
                <th className="py-2 px-3">Vessel</th>
                <th className="py-2 px-3">SOG</th>
                <th className="py-2 px-3">COG</th>
                <th className="py-2 px-3">SOG Delta</th>
                <th className="py-2 px-3">Range</th>
                <th className="py-2 px-3">Bearing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
              <tr className="bg-[#151E2B] text-white">
                <td className="py-2 px-3 font-sans font-semibold text-[#38A9FF]">
                  Own Vessel ({polar ? polar.boatName : 'Unset'})
                </td>
                <td className="py-2 px-3">{boat.sog !== null ? `${boat.sog.toFixed(2)} kt` : '--'}</td>
                <td className="py-2 px-3">{boat.cog !== null ? `${boat.cog.toFixed(0)}°` : '--'}</td>
                <td className="py-2 px-3">0.00 kt</td>
                <td className="py-2 px-3">0.00 nm</td>
                <td className="py-2 px-3">--</td>
              </tr>
              {competitors.map((c) => {
                const delta = boat.sog !== null ? c.sog - boat.sog : null;
                const rng = boat.position ? distanceNm(boat.position, c.position) : null;
                const brg = boat.position ? bearingDeg(boat.position, c.position) : null;
                return (
                  <tr key={c.mmsi} className="hover:bg-[#151E2B]/50 text-slate-200">
                    <td className="py-2 px-3 font-sans font-medium">{c.name}</td>
                    <td className="py-2 px-3">{c.sog.toFixed(2)} kt</td>
                    <td className="py-2 px-3">{c.cog.toFixed(0)}°</td>
                    <td
                      className={`py-2 px-3 ${
                        delta === null
                          ? 'text-slate-400'
                          : delta > 0
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {delta === null ? '--' : `${delta > 0 ? '+' : ''}${delta.toFixed(2)} kt`}
                    </td>
                    <td className="py-2 px-3">{rng !== null ? `${rng.toFixed(2)} nm` : '--'}</td>
                    <td className="py-2 px-3">{brg !== null ? `${brg.toFixed(0)}°` : '--'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Full AIS Targets Table */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263345] text-xs font-semibold text-white">
          All AIS Targets ({aisTargets.length})
        </div>
        {aisTargets.length === 0 ? (
          <div className="p-6 text-xs text-slate-400">
            No AIS targets loaded. Add vessels manually above or import a project bundle.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0C121C] text-slate-400 font-mono text-[11px] border-b border-[#263345]">
                <tr>
                  <th className="py-2 px-3">Vessel</th>
                  <th className="py-2 px-3">MMSI</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">SOG / COG</th>
                  <th className="py-2 px-3">CPA</th>
                  <th className="py-2 px-3">TCPA</th>
                  <th className="py-2 px-3">Risk</th>
                  <th className="py-2 px-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
                {aisTargets.map((t) => {
                  const selected = t.mmsi === selectedTargetMmsi;
                  return (
                    <tr
                      key={t.mmsi}
                      onClick={() => setSelectedTargetMmsi(t.mmsi)}
                      className={`cursor-pointer ${
                        selected ? 'bg-[#151E2B]' : 'hover:bg-[#151E2B]/50'
                      }`}
                    >
                      <td className="py-2 px-3 font-sans font-medium text-white">{t.name}</td>
                      <td className="py-2 px-3 text-slate-400">{t.mmsi}</td>
                      <td className="py-2 px-3 font-sans text-slate-300">{t.vesselType}</td>
                      <td className="py-2 px-3 text-slate-200">
                        {t.sog.toFixed(1)} kt / {t.cog.toFixed(0)}°
                      </td>
                      <td className="py-2 px-3 text-slate-200">
                        {t.cpaNm !== undefined ? `${t.cpaNm.toFixed(2)} nm` : '--'}
                      </td>
                      <td className="py-2 px-3 text-slate-200">
                        {t.tcpaMin !== undefined ? `${t.tcpaMin.toFixed(1)} min` : '--'}
                      </td>
                      <td
                        className={`py-2 px-3 font-sans font-semibold ${
                          t.riskLevel === 'Collision Risk'
                            ? 'text-rose-400'
                            : t.riskLevel === 'Monitor'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {t.riskLevel || 'Safe'}
                      </td>
                      <td className="py-2 px-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setChartCenter(t.position);
                            setActiveModule('chartplotter');
                          }}
                          className="text-[#38A9FF] hover:underline font-sans"
                        >
                          Locate
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeAisTarget(t.mmsi);
                          }}
                          className="text-slate-500 hover:text-rose-400"
                          aria-label={`Remove ${t.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
