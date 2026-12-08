import React, { useState } from 'react';
import { Bot, Send, ShieldAlert } from 'lucide-react';
import { compareLoadedModels } from '../engine/weather';
import { useTactiqStore } from '../store/useTactiqStore';
import type { AIAnalysisResult } from '../types/marine';

interface ConversationEntry {
  id: string;
  question: string;
  result?: AIAnalysisResult;
  error?: string;
  model?: string;
  timestamp: string;
}

const EXAMPLE_COMMANDS = [
  'Assess our current tactical options based on loaded telemetry.',
  'Which side of the course looks favored given current wind and marks?',
  'Compare loaded forecast models and identify spread risks.',
  'Evaluate our current polar speed vs target performance.',
  'Summarize missing sensor or forecast inputs needed for routing.',
];

export const AiAssistantView: React.FC = () => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<ConversationEntry[]>([]);

  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);
  const weatherRecords = useTactiqStore((s) => s.weatherRecords);
  const routes = useTactiqStore((s) => s.routes);
  const waypoints = useTactiqStore((s) => s.waypoints);
  const forecastHourOffset = useTactiqStore((s) => s.forecastHourOffset);
  const activeWeatherModel = useTactiqStore((s) => s.activeWeatherModel);
  const connections = useTactiqStore((s) => s.connections);

  const buildAuthorizedContext = () => {
    const horizon = compareLoadedModels(
      weatherRecords,
      boat.position || { lat: 0, lon: 0 }
    ).slice(0, 8);
    return {
      provenanceNotice:
        'User-supplied telemetry and forecast data only; missing fields are marked null.',
      boatTelemetry: {
        source: boat.source,
        dataAgeSeconds: boat.dataAgeSeconds,
        gpsQuality: boat.gpsQuality,
        position: boat.position,
        headingTrue: boat.headingTrue,
        cog: boat.cog,
        sog: boat.sog,
        bsp: boat.bsp,
        twa: boat.twa,
        tws: boat.tws,
        twd: boat.twd,
        currentSetDeg: boat.currentSetDeg,
        currentDriftKts: boat.currentDriftKts,
      },
      polarProfile: polar
        ? {
            boatName: polar.boatName,
            sailConfig: polar.sailConfig,
            portAsymmetryPct: polar.portAsymmetryPct,
            seaStateFactor: polar.seaStateFactor,
          }
        : null,
      activeWeatherModel,
      forecastHourOffset,
      weatherComparison: horizon.map((h) => ({
        hourOffset: h.hourOffset,
        ecmwf: h.models.ECMWF
          ? { twd: h.models.ECMWF.twd, tws: h.models.ECMWF.tws, pressureHpa: h.models.ECMWF.pressureHpa }
          : null,
        gfs: h.models.GFS
          ? { twd: h.models.GFS.twd, tws: h.models.GFS.tws, pressureHpa: h.models.GFS.pressureHpa }
          : null,
        icon: h.models.ICON
          ? { twd: h.models.ICON.twd, tws: h.models.ICON.tws }
          : null,
        uncertainty: h.uncertaintyLabel,
      })),
      candidateRoutes: routes.map((r) => ({
        name: r.name,
        modelId: r.modelId,
        distanceNm: r.totalDistanceNm,
        durationHours: r.durationHours,
        avgVmgKts: r.avgVmgKts,
        tacks: r.tackCount,
        uncertainty: r.uncertaintyLevel,
      })),
      courseWaypoints: waypoints.map((w) => ({ name: w.name, lat: w.lat, lon: w.lon })),
      disconnectedSensors: connections
        .filter((c) => c.status === 'Disconnected')
        .map((c) => c.label),
    };
  };

  const submitQuestion = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setQuery('');

    const id = `ai-${Date.now()}`;
    try {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          mode: 'tactical',
          context: buildAuthorizedContext(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setHistory((prev) => [
          {
            id,
            question: trimmed,
            error: json.error || `Request failed (${res.status})`,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev,
        ]);
      } else {
        setHistory((prev) => [
          {
            id,
            question: trimmed,
            result: json.analysis,
            model: json.model,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setHistory((prev) => [
        {
          id,
          question: trimmed,
          error: err instanceof Error ? err.message : 'Network error reaching TACTIQ AI.',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#090D14] overflow-hidden">
      <div className="shrink-0 px-6 py-4 border-b border-[#263345] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-[#38A9FF]" />
            <span>TACTIQ AI Tactical Assistant</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Advisory intelligence grounded in your loaded telemetry, polars, and weather forecasts
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-400">
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Advisory Only · Never Executes Autopilot or Chart Changes</span>
        </div>
      </div>

      <div className="shrink-0 px-6 py-3 bg-[#0C121C] border-b border-[#263345] flex flex-wrap gap-2">
        {EXAMPLE_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(cmd)}
            className="px-2.5 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs text-slate-300 hover:border-[#38A9FF] hover:text-white transition-colors disabled:opacity-50"
          >
            {cmd}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {loading && (
          <div className="bg-[#111827] border border-[#38A9FF]/50 rounded-lg p-4 text-xs text-[#38A9FF] font-mono">
            Analyzing telemetry, model spread, and polar curves...
          </div>
        )}

        {history.length === 0 && !loading && (
          <div className="bg-[#111827] border border-[#263345] rounded-lg p-6 text-xs text-slate-300 space-y-2">
            <div className="font-semibold text-white text-sm">
              Ready for Tactical & Meteorological Analysis
            </div>
            <p className="text-slate-400 leading-relaxed">
              Ask TACTIQ AI a question below or pick a quick command above. Every response
              separates measured telemetry from forecast model predictions, reports confidence
              levels, and flags missing or uncalibrated inputs.
            </p>
          </div>
        )}

        {history.map((entry) => (
          <div
            key={entry.id}
            className="bg-[#111827] border border-[#263345] rounded-lg p-5 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#1E293B] pb-2">
              <div className="text-sm font-semibold text-white">{entry.question}</div>
              <span className="text-[11px] font-mono text-slate-500">{entry.timestamp}</span>
            </div>

            {entry.error && (
              <div className="bg-rose-950/40 border border-rose-500/40 rounded p-3 text-xs text-rose-200">
                {entry.error}
              </div>
            )}

            {entry.result && (
              <div className="space-y-3 text-xs">
                <p className="text-slate-100 leading-relaxed text-sm">{entry.result.summary}</p>

                <div className="bg-[#0C121C] border border-[#263345] rounded p-3 space-y-1">
                  <div className="font-semibold text-[#38A9FF]">Advisory Recommendation</div>
                  <p className="text-slate-300 leading-relaxed">{entry.result.recommendation}</p>
                </div>

                {entry.result.keyMetrics.length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {entry.result.keyMetrics.map((m, idx) => (
                      <div
                        key={idx}
                        className="bg-[#0C121C] border border-[#263345] rounded p-2.5 font-mono"
                      >
                        <div className="text-[10px] text-slate-400">{m.label}</div>
                        <div className="text-sm font-semibold text-white mt-0.5">{m.value}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{m.source}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-[#0C121C] border border-[#263345] rounded p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Confidence Assessment</span>
                      <span
                        className={`font-mono font-semibold ${
                          entry.result.confidence === 'High'
                            ? 'text-emerald-400'
                            : entry.result.confidence === 'Medium'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {entry.result.confidence}
                      </span>
                    </div>
                    <p className="text-slate-400">{entry.result.confidenceReason}</p>
                  </div>

                  <div className="bg-[#0C121C] border border-[#263345] rounded p-3 space-y-1">
                    <div className="font-semibold text-slate-200">Measured vs Forecast Data</div>
                    <p className="text-slate-400">{entry.result.measuredVsForecast}</p>
                  </div>
                </div>

                {entry.result.missingData.length > 0 && (
                  <div className="text-[11px] font-mono text-amber-300">
                    Missing / Limiting Inputs: {entry.result.missingData.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(query);
        }}
        className="shrink-0 p-4 bg-[#0C121C] border-t border-[#263345] flex items-center gap-2"
      >
        <input
          type="text"
          aria-label="Ask TACTIQ AI"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask TACTIQ AI about wind shifts, model differences, routing, or boat performance..."
          className="flex-1 bg-[#111827] border border-[#263345] rounded-md px-3 py-2 text-xs text-slate-100 focus:border-[#38A9FF] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF] disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Analyze</span>
        </button>
      </form>
    </div>
  );
};
