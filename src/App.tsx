import React, { Suspense, lazy, useEffect } from 'react';
import { BottomInstrumentStrip } from './components/BottomInstrumentStrip';
import { NauticalChartCanvas } from './components/NauticalChartCanvas';
import { RightContextPanel } from './components/RightContextPanel';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import { DashboardView } from './modules/DashboardView';
import { useTactiqStore } from './store/useTactiqStore';

const AiAssistantView = lazy(() =>
  import('./modules/AiAssistantView').then((m) => ({ default: m.AiAssistantView }))
);
const AisFleetView = lazy(() =>
  import('./modules/AisFleetView').then((m) => ({ default: m.AisFleetView }))
);
const InstrumentsView = lazy(() =>
  import('./modules/InstrumentsView').then((m) => ({ default: m.InstrumentsView }))
);
const PerformanceView = lazy(() =>
  import('./modules/PerformanceView').then((m) => ({ default: m.PerformanceView }))
);
const PolarsView = lazy(() =>
  import('./modules/PolarsView').then((m) => ({ default: m.PolarsView }))
);
const RaceReplayView = lazy(() =>
  import('./modules/RaceReplayView').then((m) => ({ default: m.RaceReplayView }))
);
const SettingsView = lazy(() =>
  import('./modules/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const StartLineView = lazy(() =>
  import('./modules/StartLineView').then((m) => ({ default: m.StartLineView }))
);
const TacticalRacingView = lazy(() =>
  import('./modules/TacticalRacingView').then((m) => ({ default: m.TacticalRacingView }))
);
const TeamWorkspaceView = lazy(() =>
  import('./modules/TeamWorkspaceView').then((m) => ({ default: m.TeamWorkspaceView }))
);
const WeatherRoutingView = lazy(() =>
  import('./modules/WeatherRoutingView').then((m) => ({ default: m.WeatherRoutingView }))
);
const WeatherView = lazy(() =>
  import('./modules/WeatherView').then((m) => ({ default: m.WeatherView }))
);

const ModuleFallback: React.FC = () => (
  <div className="h-full w-full flex items-center justify-center bg-[#090D14] text-xs font-mono text-slate-400">
    Loading workstation module...
  </div>
);

export default function App() {
  const activeModule = useTactiqStore((s) => s.activeModule);
  const rightPanelOpen = useTactiqStore((s) => s.rightPanelOpen);
  const bottomBarOpen = useTactiqStore((s) => s.bottomBarOpen);
  const fullscreenChart = useTactiqStore((s) => s.fullscreenChart);
  const tickTimerAndAge = useTactiqStore((s) => s.tickTimerAndAge);

  useEffect(() => {
    const id = window.setInterval(() => {
      tickTimerAndAge();
    }, 1000);
    return () => window.clearInterval(id);
  }, [tickTimerAndAge]);

  const renderMainContent = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView />;
      case 'chartplotter':
        return <NauticalChartCanvas />;
      case 'weather':
        return <WeatherView />;
      case 'routing':
        return <WeatherRoutingView />;
      case 'tactics':
        return <TacticalRacingView />;
      case 'startline':
        return <StartLineView />;
      case 'polars':
        return <PolarsView />;
      case 'instruments':
        return <InstrumentsView />;
      case 'ais':
        return <AisFleetView />;
      case 'performance':
        return <PerformanceView />;
      case 'replay':
        return <RaceReplayView />;
      case 'ai':
        return <AiAssistantView />;
      case 'workspace':
        return <TeamWorkspaceView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <NauticalChartCanvas />;
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090D14] text-slate-100 overflow-hidden">
      <TopBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!fullscreenChart && <SidebarNav />}

        <main className="flex-1 min-w-0 min-h-0 overflow-hidden relative">
          <Suspense fallback={<ModuleFallback />}>{renderMainContent()}</Suspense>
        </main>

        {!fullscreenChart && rightPanelOpen && <RightContextPanel />}
      </div>

      {!fullscreenChart && bottomBarOpen && <BottomInstrumentStrip />}
    </div>
  );
}
