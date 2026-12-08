import React, { useRef, useState } from 'react';
import { CloudUpload, Download, FileDown, Plus, RefreshCw, Upload } from 'lucide-react';
import { useTactiqStore } from '../store/useTactiqStore';
import type { TeamNote } from '../types/marine';

export const TeamWorkspaceView: React.FC = () => {
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<TeamNote['category']>('Tactics');
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const projectTitle = useTactiqStore((s) => s.projectTitle);
  const setProjectTitle = useTactiqStore((s) => s.setProjectTitle);
  const teamNotes = useTactiqStore((s) => s.teamNotes);
  const lastCloudSyncIso = useTactiqStore((s) => s.lastCloudSyncIso);
  const aisTargets = useTactiqStore((s) => s.aisTargets);
  const boat = useTactiqStore((s) => s.boat);
  const polar = useTactiqStore((s) => s.polar);

  const addTeamNote = useTactiqStore((s) => s.addTeamNote);
  const syncWorkspaceToServer = useTactiqStore((s) => s.syncWorkspaceToServer);
  const loadWorkspaceFromServer = useTactiqStore((s) => s.loadWorkspaceFromServer);
  const exportProjectBundleJson = useTactiqStore((s) => s.exportProjectBundleJson);
  const importProjectBundleJson = useTactiqStore((s) => s.importProjectBundleJson);

  const handleSync = async () => {
    try {
      await syncWorkspaceToServer();
      setSyncMsg('Workspace synchronized to local server storage.');
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync failed.');
    }
  };

  const handleLoad = async () => {
    try {
      const ok = await loadWorkspaceFromServer();
      setSyncMsg(ok ? 'Loaded saved workspace from server.' : 'No saved server workspace yet.');
    } catch {
      setSyncMsg('Failed to load workspace.');
    }
  };

  const handleDownloadBundle = () => {
    const json = exportProjectBundleJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectTitle || 'tactiq-workspace').toLowerCase().replace(/\s+/g, '-')}.tactiq.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncMsg('Exported full .tactiq.json project bundle.');
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      importProjectBundleJson(txt);
      setSyncMsg(`Imported workspace bundle from ${file.name}.`);
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Bundle import failed.');
    }
    e.target.value = '';
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    addTeamNote({
      author: 'Navigator',
      role: 'Afterguard',
      category,
      title: title.trim(),
      body: body.trim(),
    });
    setTitle('');
    setBody('');
  };

  const competitors = aisTargets.filter((t) => t.isCompetitor);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-[#090D14]">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#263345]">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold text-white">
            Team Workspace & Project Portability
          </h1>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <label htmlFor="project-title-input">Project Name:</label>
            <input
              id="project-title-input"
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              className="bg-[#111827] border border-[#263345] rounded px-2 py-0.5 text-slate-100 text-xs focus:border-[#38A9FF] focus:outline-none"
            />
          </div>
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
            <span>Import .tactiq.json</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBundle}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <FileDown className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Download .tactiq.json</span>
          </button>
          <button
            type="button"
            onClick={handleLoad}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111827] border border-[#263345] text-xs font-medium text-slate-200 hover:border-[#38A9FF]"
          >
            <Download className="w-3.5 h-3.5 text-[#38A9FF]" />
            <span>Load Server</span>
          </button>
          <button
            type="button"
            onClick={handleSync}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>Sync Server</span>
          </button>
        </div>
      </div>

      {(syncMsg || lastCloudSyncIso) && (
        <div className="bg-[#111827] border border-[#263345] rounded-md px-3 py-2 text-xs font-mono text-slate-300 flex items-center justify-between">
          <span>{syncMsg || 'Workspace synced'}</span>
          {lastCloudSyncIso && <span className="text-slate-400">Saved: {lastCloudSyncIso}</span>}
        </div>
      )}

      {/* Live Coach Mode Fleet Overview */}
      <div className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Coach Mode · Multi-Boat Telemetry Summary
          </h2>
          <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
            <RefreshCw className="w-3 h-3" />
            <span>Active Fleet ({competitors.length + (boat.position ? 1 : 0)} boats)</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0C121C] border border-[#38A9FF]/50 rounded p-3">
            <div className="font-semibold text-[#38A9FF]">
              Own Boat ({polar ? polar.boatName : 'Unconfigured'})
            </div>
            <div className="font-mono text-slate-200 mt-1">
              BSP {boat.bsp !== null ? `${boat.bsp.toFixed(2)} kt` : '--'} · HDG{' '}
              {boat.headingTrue !== null ? `${boat.headingTrue.toFixed(0)}°` : '--'}
            </div>
            <div className="font-mono text-slate-400 text-[11px] mt-0.5">
              TWA {boat.twa !== null ? `${boat.twa.toFixed(0)}°` : '--'} · Heel{' '}
              {boat.heelDeg !== null ? `${boat.heelDeg}°` : '--'}
            </div>
          </div>

          {competitors.map((t) => (
            <div key={t.mmsi} className="bg-[#0C121C] border border-[#263345] rounded p-3">
              <div className="font-semibold text-white">{t.name}</div>
              <div className="font-mono text-slate-200 mt-1">
                SOG {t.sog.toFixed(2)} kt · COG {t.cog.toFixed(0)}°
              </div>
              <div className="font-mono text-slate-400 text-[11px] mt-0.5">
                Delta vs Own:{' '}
                {boat.sog !== null
                  ? `${t.sog - boat.sog >= 0 ? '+' : ''}${(t.sog - boat.sog).toFixed(2)} kt`
                  : '--'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Shared Tactical Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddNote}
          className="lg:col-span-5 bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-3"
        >
          <div className="text-sm font-semibold text-white">Add Shared Tactical Note</div>

          <div>
            <label htmlFor="note-cat" className="block text-xs text-slate-400 mb-1">
              Category
            </label>
            <select
              id="note-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as TeamNote['category'])}
              className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option>Tactics</option>
              <option>Weather</option>
              <option>Polars</option>
              <option>Debrief</option>
            </select>
          </div>

          <div>
            <label htmlFor="note-title" className="block text-xs text-slate-400 mb-1">
              Title
            </label>
            <input
              id="note-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Beat 1 right-shift protection"
              className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="note-body" className="block text-xs text-slate-400 mb-1">
              Briefing / Note
            </label>
            <textarea
              id="note-body"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Share wind observations, sail crossover notes, or race plan..."
              className="w-full bg-[#090D14] border border-[#263345] rounded px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>

          <button
            type="submit"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38A9FF] text-[#090D14] text-xs font-semibold hover:bg-[#5BB8FF]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Post to Team Workspace</span>
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          {teamNotes.length === 0 ? (
            <div className="bg-[#111827] border border-[#263345] rounded-lg p-6 text-xs text-slate-400">
              No team tactical notes yet. Post a briefing or import a saved `.tactiq.json` project bundle.
            </div>
          ) : (
            teamNotes.map((n) => (
              <div key={n.id} className="bg-[#111827] border border-[#263345] rounded-lg p-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">{n.title}</span>
                  <span className="font-mono text-[11px] text-[#38A9FF]">{n.category}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{n.body}</p>
                <div className="text-[11px] font-mono text-slate-500">
                  {n.author} ({n.role}) · {n.createdAt}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
