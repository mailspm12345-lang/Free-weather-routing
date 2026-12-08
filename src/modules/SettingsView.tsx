import React, { useRef, useState } from 'react';
import { Download, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';

export const SettingsView: React.FC = () => {
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const projectTitle = useTactiqStore((s) => s.projectTitle);
  const speedUnit = useTactiqStore((s) => s.speedUnit);
  const distUnit = useTactiqStore((s) => s.distUnit);
  const tempUnit = useTactiqStore((s) => s.tempUnit);
  const chartAdapter = useTactiqStore((s) => s.chartAdapter);

  const setUnits = useTactiqStore((s) => s.setUnits);
  const clearAllData = useTactiqStore((s) => s.clearAllData);
  const clearSpatialOverlays = useTactiqStore((s) => s.clearSpatialOverlays);
  const exportProjectBundleJson = useTactiqStore((s) => s.exportProjectBundleJson);
  const importProjectBundleJson = useTactiqStore((s) => s.importProjectBundleJson);

  const handleDownloadBundle = () => {
    const json = exportProjectBundleJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectTitle || 'tactiq-workspace').toLowerCase().replace(/\s+/g, '-')}.tactiq.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Downloaded complete .tactiq.json project bundle.');
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      importProjectBundleJson(txt);
      setStatusMsg(`Imported project bundle from ${file.name}.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to import project bundle.');
    }
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            System Settings & Data Management
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Measurement units, chart adapters, complete workspace bundle backup, and data reset
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={bundleInputRef}
            type="file"
            accept=".json,.tactiq.json"
            onChange={handleImportBundle}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => bundleInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Upload className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Import Bundle</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBundle}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Download Bundle</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearSpatialOverlays();
              setStatusMsg('Cleared imported chart polygons and depth contours.');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-amber-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Map Layers</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearAllData();
              setStatusMsg('Cleared all workspace data back to blank defaults.');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-rose-500"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear All Workspace Data</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-[#111827] border border-[#38A9FF]/40 rounded-md px-3.5 py-2 text-xs font-mono text-[#38A9FF]">
          {statusMsg}
        </div>
      )}

      {/* Units */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div>
          <label htmlFor="unit-speed" className="block text-slate-400 mb-1">
            Speed Unit
          </label>
          <select
            id="unit-speed"
            value={speedUnit}
            onChange={(e) => setUnits({ speedUnit: e.target.value as 'kts' | 'm/s' })}
            className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
          >
            <option value="kts">Knots (kts)</option>
            <option value="m/s">Meters / Second (m/s)</option>
          </select>
        </div>

        <div>
          <label htmlFor="unit-dist" className="block text-slate-400 mb-1">
            Distance Unit
          </label>
          <select
            id="unit-dist"
            value={distUnit}
            onChange={(e) => setUnits({ distUnit: e.target.value as 'nm' | 'km' })}
            className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
          >
            <option value="nm">Nautical Miles (nm)</option>
            <option value="km">Kilometers (km)</option>
          </select>
        </div>

        <div>
          <label htmlFor="unit-temp" className="block text-slate-400 mb-1">
            Temperature Unit
          </label>
          <select
            id="unit-temp"
            value={tempUnit}
            onChange={(e) => setUnits({ tempUnit: e.target.value as 'C' | 'F' })}
            className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-slate-100"
          >
            <option value="C">Celsius (°C)</option>
            <option value="F">Fahrenheit (°F)</option>
          </select>
        </div>
      </div>

      {/* Chart Provider Adapter */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 space-y-3 text-xs">
        <div className="text-sm font-semibold text-white">
          Electronic Nautical Chart (ENC) Provider Interface
        </div>
        <p className="text-slate-400">
          Select the active chart ingestion adapter. S-63 and commercial hydrographic layers
          require an authorized user permit / OEM license key and are never fabricated locally.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(['Vector Overlay', 'S-57 ENC', 'S-63 Licensed', 'S-101'] as const).map((adapter) => (
            <button
              key={adapter}
              type="button"
              onClick={() => setUnits({ chartAdapter: adapter })}
              className={`p-3 rounded-md border text-left transition-colors ${
                chartAdapter === adapter
                  ? 'bg-[#151E2B] border-[#38A9FF] text-white'
                  : 'bg-[#0C121C] border-[#263345] text-slate-300 hover:border-slate-500'
              }`}
            >
              <div className="font-semibold">{adapter}</div>
              <div className="text-[11px] font-mono text-slate-400 mt-1">
                {adapter === 'Vector Overlay'
                  ? 'KAP, KMZ, PNG+CAL/JPR, GPX, GeoJSON & KML'
                  : 'Provider Interface Ready (Permit Required)'}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Safety Notice */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-5 space-y-2 text-xs text-slate-300">
        <div className="flex items-center gap-2 font-semibold text-emerald-400 text-sm">
          <ShieldCheck className="w-4 h-4" />
          <span>Marine Safety & Certification Notice</span>
        </div>
        <p className="leading-relaxed">
          TACTIQ MARINE is a tactical planning and performance workstation. It does not replace
          type-approved ECDIS, radar, or certified primary marine navigation instruments. Always
          cross-check forecast routes against official hydrographic notices, depth soundings, and
          visual watchkeeping.
        </p>
      </div>
    </div>
  );
};
