import React, { memo } from 'react';
import {
  Activity,
  Bot,
  CloudSun,
  Compass,
  Flag,
  Gauge,
  LayoutDashboard,
  Map,
  Navigation,
  PlaySquare,
  Radio,
  Route,
  Settings,
  Users,
} from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';
import type { ModuleId } from '../types/marine';

const NAV_ITEMS: Array<{ id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chartplotter', label: 'Chartplotter', icon: Map },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'routing', label: 'Weather Routing', icon: Route },
  { id: 'tactics', label: 'Tactical Racing', icon: Compass },
  { id: 'startline', label: 'Start Line', icon: Flag },
  { id: 'polars', label: 'Polars', icon: Navigation },
  { id: 'instruments', label: 'Instruments', icon: Gauge },
  { id: 'ais', label: 'AIS & Fleet', icon: Radio },
  { id: 'performance', label: 'Performance', icon: Activity },
  { id: 'replay', label: 'Race Replay', icon: PlaySquare },
  { id: 'ai', label: 'TACTIQ AI', icon: Bot },
  { id: 'workspace', label: 'Team Workspace', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const SidebarNav: React.FC = memo(() => {
  const activeModule = useTactiqStore((s) => s.activeModule);
  const compactMode = useTactiqStore((s) => s.compactMode);
  const setActiveModule = useTactiqStore((s) => s.setActiveModule);

  return (
    <nav
      aria-label="Primary Modules"
      className={`shrink-0 bg-[#0C121C] border-r border-[#263345] flex flex-col py-2 overflow-y-auto ${
        compactMode ? 'w-14' : 'w-52'
      }`}
    >
      <div className="flex flex-col gap-0.5 px-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveModule(item.id)}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#151E2B] text-[#38A9FF] border border-[#263345]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#111827] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!compactMode && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </div>
    </nav>
  );
});
