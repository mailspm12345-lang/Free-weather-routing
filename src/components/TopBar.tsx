import React, { memo } from 'react';
import {
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelRight,
  SlidersHorizontal,
} from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';
import type { WorkspacePresetId } from '../types/marine';

const PRESET_OPTIONS: Array<{ id: WorkspacePresetId; label: string }> = [
  { id: 'tactical_racing', label: 'Tactical Racing' },
  { id: 'weather_routing', label: 'Weather Routing' },
  { id: 'offshore_navigation', label: 'Offshore Navigation' },
  { id: 'performance_analysis', label: 'Performance Analysis' },
  { id: 'start_line', label: 'Start Line' },
  { id: 'coach_fleet', label: 'Coach / Fleet' },
];

export const TopBar: React.FC = memo(() => {
  const projectTitle = useTactiqStore((s) => s.projectTitle);
  const workspacePreset = useTactiqStore((s) => s.workspacePreset);
  const boat = useTactiqStore((s) => s.boat);
  const rightPanelOpen = useTactiqStore((s) => s.rightPanelOpen);
  const bottomBarOpen = useTactiqStore((s) => s.bottomBarOpen);
  const compactMode = useTactiqStore((s) => s.compactMode);
  const fullscreenChart = useTactiqStore((s) => s.fullscreenChart);

  const applyWorkspacePreset = useTactiqStore((s) => s.applyWorkspacePreset);
  const toggleRightPanel = useTactiqStore((s) => s.toggleRightPanel);
  const toggleBottomBar = useTactiqStore((s) => s.toggleBottomBar);
  const setCompactMode = useTactiqStore((s) => s.setCompactMode);
  const setFullscreenChart = useTactiqStore((s) => s.setFullscreenChart);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);

  const isStale = boat.dataAgeSeconds !== null && boat.dataAgeSeconds > 5;
  const sourceLabel =
    boat.source === 'nmea'
      ? `NMEA Live · ${isStale ? 'Stale >5s' : 'Nominal'}`
      : boat.source === 'manual'
        ? 'Manual Telemetry'
        : 'No Signal';

  return (
    <header className="h-12 shrink-0 bg-[#090D14] border-b border-[#263345] px-4 flex items-center justify-between gap-4">
      {/* Zone 1: Brand & Active Project */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setActiveModule('dashboard')}
          className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-[#38A9FF] transition-colors"
        >
          TACTIQ MARINE
        </button>
        <span className="text-[#263345]" aria-hidden="true">/</span>
        <span className="text-xs text-slate-300 truncate">{projectTitle}</span>
        <span className="hidden lg:inline text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
          {sourceLabel}
        </span>
      </div>

      {/* Zone 2: Workspace Presets */}
      <div className="flex items-center gap-2 shrink-0">
        <label htmlFor="workspace-preset-select" className="text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
          Workspace
        </label>
        <select
          id="workspace-preset-select"
          aria-label="Workspace Preset"
          value={workspacePreset}
          onChange={(e) => applyWorkspacePreset(e.target.value as WorkspacePresetId)}
          className="bg-[#111827] border border-[#263345] rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-[#38A9FF]"
        >
          {PRESET_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setCompactMode(!compactMode)}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 ${
            compactMode
              ? 'bg-[#151E2B] text-[#38A9FF] border-[#38A9FF]/60'
              : 'bg-[#111827] text-slate-300 border-[#263345] hover:border-slate-500'
          }`}
          title="Toggle Compact vs Detailed Instrument Density"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{compactMode ? 'Compact' : 'Detailed'}</span>
        </button>

        <button
          type="button"
          onClick={toggleRightPanel}
          className={`p-1.5 rounded-md border transition-colors ${
            rightPanelOpen
              ? 'bg-[#151E2B] text-[#38A9FF] border-[#38A9FF]/50'
              : 'bg-[#111827] text-slate-400 border-[#263345] hover:text-slate-200'
          }`}
          aria-label="Toggle Right Inspector Panel"
          title="Toggle Right Inspector"
        >
          <PanelRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleBottomBar}
          className={`p-1.5 rounded-md border transition-colors ${
            bottomBarOpen
              ? 'bg-[#151E2B] text-[#38A9FF] border-[#38A9FF]/50'
              : 'bg-[#111827] text-slate-400 border-[#263345] hover:text-slate-200'
          }`}
          aria-label="Toggle Bottom Instrument Bar"
          title="Toggle Bottom Instrument Strip"
        >
          <PanelBottom className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setFullscreenChart(!fullscreenChart)}
          className={`p-1.5 rounded-md border transition-colors ${
            fullscreenChart
              ? 'bg-[#38A9FF] text-[#090D14] border-[#38A9FF]'
              : 'bg-[#111827] text-slate-300 border-[#263345] hover:border-slate-500'
          }`}
          aria-label="Toggle Fullscreen Chart"
          title="Full-Screen Navigation Mode"
        >
          {fullscreenChart ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
});
