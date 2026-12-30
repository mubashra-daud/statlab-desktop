"use client";

import React, { useState } from "react";
import { AlertCircle, Download, Play, Terminal } from "lucide-react";
import type { DatasetSummary, RAnalysisResponse } from "@shared/types";

interface RConsoleViewProps {
  dataset: DatasetSummary | null;
  rAvailable: boolean;
  onOpenRSetup: () => void;
}

interface CustomRData {
  stdout: string;
  lineCount: number;
  objects: Array<{ name: string; class: string; size: string }>;
}

const SNIPPETS: Array<{ label: string; code: string }> = [
  {
    label: "Dataset Summary",
    code: `# Active dataset is automatically loaded as 'df'
cat("Dimensions:", nrow(df), "rows x", ncol(df), "cols\\n\\n")
str(df)
summary(df)`,
  },
  {
    label: "Numeric Correlations",
    code: `# Compute exact Pearson correlation matrix on all numeric columns
num_cols <- sapply(df, is.numeric)
cor_mat <- cor(df[, num_cols, drop = FALSE], use = "pairwise.complete.obs")
round(cor_mat, 4)`,
  },
  {
    label: "Outlier Audit (IQR)",
    code: `# Detect Tukey 1.5*IQR outliers per numeric variable
num_cols <- names(df)[sapply(df, is.numeric)]
outlier_report <- sapply(num_cols, function(col) {
  x <- na.omit(df[[col]])
  qs <- quantile(x, c(0.25, 0.75))
  iqr <- qs[2] - qs[1]
  sum(x < qs[1] - 1.5 * iqr | x > qs[2] + 1.5 * iqr)
})
data.frame(variable = names(outlier_report), outliers = as.integer(outlier_report))`,
  },
];

export function RConsoleView({
  dataset,
  rAvailable,
  onOpenRSetup,
}: RConsoleViewProps) {
  const [code, setCode] = useState(SNIPPETS[0].code);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RAnalysisResponse<CustomRData> | null>(null);

  const handleExecute = async () => {
    if (!window.statlab || !code.trim()) return;
    setRunning(true);
    try {
      const res = await window.statlab.runRAnalysis<CustomRData>({
        analysis: "custom_r",
        filePath: dataset?.filePath ?? "",
        params: { code },
      });
      setResult(res);
    } finally {
      setRunning(false);
    }
  };

  const handleExport = async () => {
    if (!window.statlab) return;
    await window.statlab.saveTextFile({
      defaultName: "statlab_script.R",
      content: code,
      filters: [{ name: "R Script", extensions: ["R", "r"] }],
    });
  };

  return (
    <div className="h-full flex flex-col p-4 gap-4 overflow-hidden">
      {/* Toolbar */}
      <div className="panel px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5 mr-2">
            <Terminal className="w-4 h-4 text-sky-400" />
            Native R Script Console
          </span>
          <span
            title="Custom R code runs directly in your local Rscript process with your OS user permissions."
            className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono text-amber-300"
          >
            Local R Privileges
          </span>
          {SNIPPETS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => setCode(s.code)}
              className="btn-secondary py-1 px-2.5 text-[11px]"
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={handleExport} className="btn-secondary">
            <Download className="w-3.5 h-3.5" /> Save .R
          </button>
          {rAvailable ? (
            <button
              type="button"
              onClick={handleExecute}
              disabled={running}
              className="btn-primary"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Running..." : "Execute R (Ctrl+Enter)"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenRSetup}
              className="btn-secondary border-amber-500/40 text-amber-300"
            >
              Configure R Runtime
            </button>
          )}
        </div>
      </div>

      {/* Split Editor & Output */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        <div className="lg:col-span-6 panel flex flex-col overflow-hidden">
          <div className="panel-header bg-obsidian-850/70">
            <span className="text-xs font-semibold text-slate-300">R Editor</span>
            <span className="text-[11px] font-mono text-slate-400">
              {dataset
                ? `df ← ${dataset.name} (${dataset.rowCount.toLocaleString()} × ${dataset.colCount})`
                : "No dataset loaded (df is empty)"}
            </span>
          </div>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && rAvailable && !running) {
                e.preventDefault();
                handleExecute();
              }
            }}
            spellCheck={false}
            className="flex-1 w-full bg-obsidian-950 text-sky-100 font-mono text-xs p-4 leading-relaxed resize-none focus:outline-none"
          />
        </div>

        <div className="lg:col-span-6 flex flex-col gap-4 min-h-0">
          <div className="panel flex-1 flex flex-col overflow-hidden min-h-0">
            <div className="panel-header bg-obsidian-850/70">
              <span className="text-xs font-semibold text-slate-300">R Stdout Output</span>
              {result && (
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {result.rVersion ? `R ${result.rVersion} • ` : ""}
                  {result.durationMs} ms
                </span>
              )}
            </div>
            <div className="flex-1 overflow-auto bg-obsidian-950 p-4">
              {!result ? (
                <div className="text-xs font-mono text-slate-500">
                  Press Execute R or Ctrl+Enter to evaluate code natively in R...
                </div>
              ) : !result.ok ? (
                <div className="flex items-start gap-2 text-rose-300 text-xs font-mono">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <pre className="whitespace-pre-wrap">{result.error || result.stderr}</pre>
                </div>
              ) : (
                <pre className="text-xs font-mono text-emerald-200/90 whitespace-pre-wrap leading-relaxed">
                  {result.data?.stdout || "(No console output produced)"}
                </pre>
              )}
            </div>
          </div>

          {result?.ok && result.data && result.data.objects.length > 0 && (
            <div className="panel max-h-44 flex flex-col overflow-hidden shrink-0">
              <div className="panel-header text-xs font-semibold text-slate-300 py-2">
                Environment Objects Created ({result.data.objects.length})
              </div>
              <div className="overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
                    <tr>
                      <th className="px-3 py-1.5 text-left">Object</th>
                      <th className="px-3 py-1.5 text-left">Class</th>
                      <th className="px-3 py-1.5 text-right">Dimensions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-obsidian-800 font-mono">
                    {result.data.objects.map((o) => (
                      <tr key={o.name}>
                        <td className="px-3 py-1.5 text-sky-300">{o.name}</td>
                        <td className="px-3 py-1.5 text-slate-300">{o.class}</td>
                        <td className="px-3 py-1.5 text-right text-slate-400">{o.size}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
