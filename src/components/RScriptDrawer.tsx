"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight, Code2, Copy, Download } from "lucide-react";

interface RScriptDrawerProps {
  rScript: string;
  rVersion?: string | null;
  durationMs?: number;
  warnings?: string[];
  defaultName?: string;
}

export function RScriptDrawer({
  rScript,
  rVersion,
  durationMs,
  warnings,
  defaultName = "analysis.R",
}: RScriptDrawerProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!rScript) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rScript);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExport = async () => {
    if (window.statlab) {
      await window.statlab.saveTextFile({
        defaultName,
        content: rScript,
        filters: [{ name: "R Script", extensions: ["R", "r"] }],
      });
    } else {
      const blob = new Blob([rScript], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="panel overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-obsidian-800/50 transition-colors"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
          {open ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
          <Code2 className="w-3.5 h-3.5 text-sky-400" />
          <span>Reproducible R Script Executed</span>
          {rVersion && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
              R {rVersion}
            </span>
          )}
          {typeof durationMs === "number" && (
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {durationMs} ms
            </span>
          )}
        </div>
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={handleCopy}
            className="btn-secondary py-1 px-2 text-[11px]"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" /> Copied
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" /> Copy
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="btn-secondary py-1 px-2 text-[11px]"
          >
            <Download className="w-3 h-3" /> Export .R
          </button>
        </div>
      </button>

      {open && (
        <div className="border-t border-obsidian-700/70 bg-obsidian-950 p-4 space-y-3">
          <pre className="text-xs font-mono text-sky-200/90 overflow-x-auto leading-relaxed">
            {rScript}
          </pre>
          {warnings && warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
              <div className="text-[11px] font-semibold text-amber-300 mb-1">
                R Engine Warnings ({warnings.length})
              </div>
              <ul className="list-disc list-inside text-[11px] text-amber-200/90 space-y-0.5 font-mono">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
