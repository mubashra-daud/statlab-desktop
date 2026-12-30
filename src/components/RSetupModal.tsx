"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import type { RStatus } from "@shared/types";

interface RSetupModalProps {
  open: boolean;
  onClose: () => void;
  rStatus: RStatus | null;
  onRefresh: () => Promise<void>;
  onSelectPath: (path: string | null) => Promise<void>;
}

export function RSetupModal({
  open,
  onClose,
  rStatus,
  onRefresh,
  onSelectPath,
}: RSetupModalProps) {
  const [manualPath, setManualPath] = useState(rStatus?.rscriptPath ?? "");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleBrowse = async () => {
    if (!window.statlab) return;
    const picked = await window.statlab.browseRExecutable();
    if (picked) {
      setManualPath(picked);
      setBusy(true);
      try {
        await onSelectPath(picked);
      } finally {
        setBusy(false);
      }
    }
  };

  const handleApplyManual = async () => {
    setBusy(true);
    try {
      await onSelectPath(manualPath.trim() || null);
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="panel w-full max-w-xl shadow-2xl overflow-hidden">
        <div className="panel-header bg-obsidian-850">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              R Backend Runtime Configuration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-obsidian-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status Banner */}
          <div
            className={`rounded-xl border p-4 flex items-start gap-3 ${
              rStatus?.available
                ? "bg-emerald-500/10 border-emerald-500/30"
                : "bg-amber-500/10 border-amber-500/30"
            }`}
          >
            {rStatus?.available ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-100">
                {rStatus?.available
                  ? `Connected to Native R ${rStatus.version} Engine`
                  : "Rscript Executable Not Detected"}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {rStatus?.available
                  ? "All statistical tests, linear/logistic models, PCA, and R console queries execute directly in R with full double-precision IEEE 754 accuracy."
                  : rStatus?.error ||
                    "StatLab requires a local R installation to guarantee 100% R backend statistical precision. Zero extra CRAN packages are required — base R works out of the box."}
              </p>
              {rStatus?.available && (
                <div className="pt-2 flex flex-wrap gap-2 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-obsidian-950 border border-obsidian-700 text-slate-300 truncate max-w-full">
                    {rStatus.rscriptPath}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      rStatus.packages.dataTable
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                        : "bg-obsidian-950 border-obsidian-700 text-slate-400"
                    }`}
                  >
                    data.table: {rStatus.packages.dataTable ? "accelerated" : "base read.csv"}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      rStatus.packages.jsonlite
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                        : "bg-obsidian-950 border-obsidian-700 text-slate-400"
                    }`}
                  >
                    jsonlite: {rStatus.packages.jsonlite ? "accelerated" : "built-in codec"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Custom Rscript Path */}
          <div className="space-y-2">
            <label className="field-label">Custom Rscript Path (Optional)</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualPath}
                onChange={(e) => setManualPath(e.target.value)}
                placeholder="e.g. C:\Program Files\R\R-4.4.2\bin\x64\Rscript.exe"
                className="field-select font-mono flex-1"
              />
              <button
                type="button"
                onClick={handleBrowse}
                disabled={busy}
                className="btn-secondary shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Browse
              </button>
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={busy}
                className="btn-secondary"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
                Auto-Detect R
              </button>
              <button
                type="button"
                onClick={handleApplyManual}
                disabled={busy}
                className="btn-primary"
              >
                Save & Verify Path
              </button>
            </div>
          </div>

          {/* Quick Install Guide */}
          <div className="rounded-xl bg-obsidian-950 border border-obsidian-700/80 p-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Quick Install R Runtime
            </div>
            <div className="text-xs text-slate-300 space-y-1.5">
              <div>
                <span className="text-slate-400">Windows (winget):</span>{" "}
                <code className="px-1.5 py-0.5 rounded bg-obsidian-800 text-sky-300 font-mono">
                  winget install RProject.R
                </code>
              </div>
              <div>
                <span className="text-slate-400">macOS (Homebrew):</span>{" "}
                <code className="px-1.5 py-0.5 rounded bg-obsidian-800 text-sky-300 font-mono">
                  brew install r
                </code>
              </div>
              <div>
                <span className="text-slate-400">Optional speed boost for 500K+ rows:</span>{" "}
                <code className="px-1.5 py-0.5 rounded bg-obsidian-800 text-emerald-300 font-mono">
                  install.packages(c(&quot;data.table&quot;, &quot;jsonlite&quot;))
                </code>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
