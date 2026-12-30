"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ChevronDown,
  Cpu,
  Database,
  FlaskConical,
  Settings,
  Table2,
  Terminal,
  Upload,
} from "lucide-react";
import type { DatasetSummary, RStatus, SampleDatasetId } from "@shared/types";
import { SAMPLE_DATASETS } from "@/lib/formatters";
import { DataGridView } from "./DataGridView";
import { VisualExplorerView } from "./VisualExplorerView";
import { StatisticalTestsView } from "./StatisticalTestsView";
import { DataModelingView } from "./DataModelingView";
import { RConsoleView } from "./RConsoleView";
import { RSetupModal } from "./RSetupModal";

type NavSection = "data" | "explore" | "tests" | "modeling" | "console";

export function StatLabApp() {
  const [nav, setNav] = useState<NavSection>("data");
  const [isElectron, setIsElectron] = useState(true);
  const [rStatus, setRStatus] = useState<RStatus | null>(null);
  const [dataset, setDataset] = useState<DatasetSummary | null>(null);
  const [loadingDataset, setLoadingDataset] = useState(false);
  const [showRModal, setShowRModal] = useState(false);
  const [showDatasetMenu, setShowDatasetMenu] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const refreshRStatus = useCallback(async () => {
    if (!window.statlab) return;
    const status = await window.statlab.getRStatus();
    setRStatus(status);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.statlab) {
      setIsElectron(false);
      return;
    }
    setIsElectron(true);
    refreshRStatus();
  }, [refreshRStatus]);

  const handleSetCustomRPath = async (rscriptPath: string | null) => {
    if (!window.statlab) return;
    const updated = await window.statlab.setCustomRPath(rscriptPath);
    setRStatus(updated);
  };

  const handleImportCsv = async () => {
    if (!window.statlab) return;
    setErrorBanner(null);
    setShowDatasetMenu(false);
    setLoadingDataset(true);
    try {
      const ds = await window.statlab.openCsvDialog();
      if (ds) setDataset(ds);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDataset(false);
    }
  };

  const handleLoadSample = async (id: SampleDatasetId) => {
    if (!window.statlab) return;
    setErrorBanner(null);
    setShowDatasetMenu(false);
    setLoadingDataset(true);
    try {
      const ds = await window.statlab.loadSampleDataset(id);
      setDataset(ds);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDataset(false);
    }
  };

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "data", label: "Data Grid", icon: Table2 },
    { id: "explore", label: "Visual Explorer", icon: Activity },
    { id: "tests", label: "Statistical Tests", icon: FlaskConical },
    { id: "modeling", label: "Data Modeling", icon: Cpu },
    { id: "console", label: "R Console", icon: Terminal },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-obsidian-950 text-slate-100 overflow-hidden">
      {/* Top Desktop Application Bar */}
      <header className="h-12 shrink-0 border-b border-obsidian-700/80 bg-obsidian-900 px-4 flex items-center justify-between gap-4 z-30">
        <div className="flex items-center gap-4 min-w-0">
          {/* Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 font-black text-sm shadow-md shadow-sky-500/20">
              R
            </div>
            <div className="leading-tight">
              <div className="text-xs font-bold tracking-wide text-slate-100">
                StatLab <span className="text-sky-400">R</span>
              </div>
              <div className="text-[10px] text-slate-400">
                Desktop Statistical Computing
              </div>
            </div>
          </div>

          <div className="h-5 w-px bg-obsidian-700" />

          {/* Active Dataset Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDatasetMenu((s) => !s)}
              disabled={!isElectron || loadingDataset}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-obsidian-950 border border-obsidian-700 hover:border-obsidian-500 text-xs transition-colors"
            >
              <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="font-medium text-slate-200 max-w-[220px] truncate">
                {loadingDataset
                  ? "Loading dataset..."
                  : dataset
                  ? `${dataset.name} (${dataset.rowCount.toLocaleString()} × ${dataset.colCount})`
                  : "Select or Import Dataset"}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {showDatasetMenu && (
              <div className="absolute left-0 mt-1.5 w-80 panel shadow-2xl p-2 z-50 space-y-1">
                <button
                  type="button"
                  onClick={handleImportCsv}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-sky-300 hover:bg-obsidian-800 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Local CSV / TSV...
                </button>
                <div className="border-t border-obsidian-800 my-1" />
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                  Built-in Benchmark Datasets
                </div>
                {SAMPLE_DATASETS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleLoadSample(s.id)}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-obsidian-800 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                      <span>{s.title}</span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {s.rows.toLocaleString()} rows
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {s.subtitle}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right R Status Pill & Settings */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowRModal(true)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              rStatus?.available
                ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15"
                : "bg-amber-500/10 border-amber-500/35 text-amber-300 hover:bg-amber-500/15"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                rStatus?.available ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            <span className="font-mono text-[11px]">
              {!isElectron
                ? "Browser Preview"
                : rStatus === null
                ? "Detecting R..."
                : rStatus.available
                ? `R ${rStatus.version} Connected`
                : "R Not Configured"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowRModal(true)}
            title="R Backend Settings"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-obsidian-800 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Optional Error / Browser-mode Banner */}
      {!isElectron && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-200 flex items-center justify-between">
          <span>
            Running in standard web browser mode. Launch via Electron (
            <code className="font-mono">npm run dev</code> or{" "}
            <code className="font-mono">npm run start:electron</code>) to enable native file
            dialogs and 100% R backend execution.
          </span>
        </div>
      )}
      {errorBanner && (
        <div className="bg-rose-500/15 border-b border-rose-500/30 px-4 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-300 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Body: Left Rail + Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <nav className="w-48 shrink-0 border-r border-obsidian-700/80 bg-obsidian-900/90 p-2.5 flex flex-col justify-between">
          <div className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                    active
                      ? "bg-sky-500/15 text-sky-300 border border-sky-500/40 shadow-sm"
                      : "text-slate-400 hover:text-slate-100 hover:bg-obsidian-800/70 border border-transparent"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-obsidian-950/90 border border-obsidian-800 p-3 space-y-1.5 text-[11px]">
            <div className="font-semibold text-slate-300">Engine Architecture</div>
            <div className="text-slate-400 leading-relaxed">
              Next.js UI + Vite Electron IPC + Native{" "}
              <span className="text-sky-300 font-mono">Rscript</span> statistical engine.
            </div>
          </div>
        </nav>

        <main
          className="flex-1 min-w-0 overflow-hidden"
          onClick={() => showDatasetMenu && setShowDatasetMenu(false)}
        >
          {nav === "data" && (
            <DataGridView
              dataset={dataset}
              loadingDataset={loadingDataset}
              onImportCsv={handleImportCsv}
              onLoadSample={handleLoadSample}
            />
          )}
          {nav === "explore" && (
            <VisualExplorerView
              dataset={dataset}
              rAvailable={Boolean(rStatus?.available)}
              onOpenRSetup={() => setShowRModal(true)}
            />
          )}
          {nav === "tests" && (
            <StatisticalTestsView
              dataset={dataset}
              rAvailable={Boolean(rStatus?.available)}
              onOpenRSetup={() => setShowRModal(true)}
            />
          )}
          {nav === "modeling" && (
            <DataModelingView
              dataset={dataset}
              rAvailable={Boolean(rStatus?.available)}
              onOpenRSetup={() => setShowRModal(true)}
            />
          )}
          {nav === "console" && (
            <RConsoleView
              dataset={dataset}
              rAvailable={Boolean(rStatus?.available)}
              onOpenRSetup={() => setShowRModal(true)}
            />
          )}
        </main>
      </div>

      <RSetupModal
        open={showRModal}
        onClose={() => setShowRModal(false)}
        rStatus={rStatus}
        onRefresh={refreshRStatus}
        onSelectPath={handleSetCustomRPath}
      />
    </div>
  );
}
