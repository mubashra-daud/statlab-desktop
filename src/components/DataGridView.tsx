"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Database,
  FileSpreadsheet,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import type { DataRow, DatasetSummary, SampleDatasetId } from "@shared/types";
import { fmtBytes, fmtNum, SAMPLE_DATASETS } from "@/lib/formatters";

interface DataGridViewProps {
  dataset: DatasetSummary | null;
  loadingDataset: boolean;
  onImportCsv: () => void;
  onLoadSample: (id: SampleDatasetId) => void;
}

const PAGE_SIZE = 200;

export function DataGridView({
  dataset,
  loadingDataset,
  onImportCsv,
  onLoadSample,
}: DataGridViewProps) {
  const [rows, setRows] = useState<DataRow[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortCol, setSortCol] = useState<string | undefined>(undefined);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [loadingPage, setLoadingPage] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 180);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(0);
    setSortCol(undefined);
    setSearch("");
    setDebouncedSearch("");
  }, [dataset?.filePath]);

  const fetchPage = useCallback(async () => {
    if (!dataset || !window.statlab) return;
    setLoadingPage(true);
    try {
      const res = await window.statlab.getRowsPage({
        filePath: dataset.filePath,
        offset: page * PAGE_SIZE,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
        sortCol,
        sortDir,
      });
      setRows(res.rows);
      setTotalFiltered(res.totalFiltered);
    } finally {
      setLoadingPage(false);
    }
  }, [dataset, page, debouncedSearch, sortCol, sortDir]);

  useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  const handleSort = (colName: string) => {
    if (sortCol === colName) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(colName);
      setSortDir("asc");
    }
    setPage(0);
  };

  if (!dataset) {
    return (
      <div className="h-full overflow-y-auto p-8 flex flex-col items-center justify-center">
        <div className="max-w-4xl w-full space-y-8">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              100% Native R Statistical Backend + High-Density Interactive Canvas
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-100">
              Load a Dataset to Begin Statistical Modeling
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl mx-auto">
              Import any local CSV/TSV file or launch one of our built-in benchmark datasets
              (up to 50,000 rows) to explore virtualized grids, interactive ECharts plots,
              hypothesis tests, and R regression diagnostics.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onImportCsv}
                disabled={loadingDataset}
                className="btn-primary px-5 py-2.5 text-sm"
              >
                <Upload className="w-4 h-4" />
                Import Local CSV / TSV File
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {SAMPLE_DATASETS.map((ds) => (
              <button
                key={ds.id}
                type="button"
                disabled={loadingDataset}
                onClick={() => onLoadSample(ds.id)}
                className="panel p-5 text-left hover:border-sky-500/50 hover:bg-obsidian-850 transition-all group flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Database className="w-5 h-5 text-sky-400 group-hover:scale-105 transition-transform" />
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {ds.rows.toLocaleString()} × {ds.cols}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100 group-hover:text-sky-300 transition-colors">
                    {ds.title}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{ds.subtitle}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ds.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded bg-obsidian-950 border border-obsidian-700 text-[10px] font-medium text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));

  return (
    <div className="h-full flex flex-col p-4 gap-4 overflow-hidden">
      {/* Dataset Summary & Schema Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="panel px-4 py-3">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">Dataset</div>
          <div className="text-sm font-semibold text-slate-100 truncate mt-0.5 flex items-center gap-1.5">
            <FileSpreadsheet className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="truncate">{dataset.name}</span>
          </div>
        </div>
        <div className="panel px-4 py-3">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">
            Observations
          </div>
          <div className="text-lg font-bold text-slate-100 tabular-nums mt-0.5">
            {dataset.rowCount.toLocaleString()}
          </div>
        </div>
        <div className="panel px-4 py-3">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">
            Variables
          </div>
          <div className="text-lg font-bold text-slate-100 tabular-nums mt-0.5">
            {dataset.colCount}{" "}
            <span className="text-xs font-normal text-slate-400">
              ({dataset.columns.filter((c) => c.type === "numeric").length} numeric)
            </span>
          </div>
        </div>
        <div className="panel px-4 py-3">
          <div className="text-[11px] text-slate-400 uppercase tracking-wider">Disk Size</div>
          <div className="text-lg font-bold text-slate-100 tabular-nums mt-0.5">
            {fmtBytes(dataset.fileSizeBytes)}
          </div>
        </div>
      </div>

      {/* Column Schema Strip */}
      <div className="panel p-3 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {dataset.columns.map((col) => (
            <div
              key={col.name}
              className="min-w-[165px] max-w-[200px] shrink-0 rounded-lg bg-obsidian-950 border border-obsidian-700/80 px-3 py-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-xs font-semibold text-slate-100 truncate"
                  title={col.name}
                >
                  {col.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase shrink-0 ${
                    col.type === "numeric"
                      ? "bg-sky-500/15 text-sky-300"
                      : col.type === "boolean"
                      ? "bg-violet-500/15 text-violet-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {col.type === "numeric" ? "NUM" : col.type === "boolean" ? "BOOL" : "CAT"}
                </span>
              </div>
              {col.type === "numeric" ? (
                <div className="text-[10px] font-mono text-slate-400 tabular-nums flex justify-between">
                  <span>μ {fmtNum(col.mean, 2)}</span>
                  <span>σ {fmtNum(col.sd, 2)}</span>
                </div>
              ) : (
                <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                  {col.uniqueCount.toLocaleString()}
                  {col.uniqueCapped ? "+" : ""} unique
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Windowed Data Grid */}
      <div className="panel flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="panel-header bg-obsidian-850/60">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="relative w-72 max-w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter rows across all columns..."
                className="field-select pl-8"
              />
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              Showing{" "}
              <span className="text-slate-200 font-medium">
                {totalFiltered === 0 ? 0 : page * PAGE_SIZE + 1}–
                {Math.min(totalFiltered, (page + 1) * PAGE_SIZE)}
              </span>{" "}
              of{" "}
              <span className="text-slate-200 font-medium">
                {totalFiltered.toLocaleString()}
              </span>{" "}
              rows
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              Page {page + 1} / {totalPages.toLocaleString()}
            </span>
            <button
              type="button"
              disabled={page === 0 || loadingPage}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="btn-secondary p-1.5"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loadingPage}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="btn-secondary p-1.5"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-obsidian-850 border-b border-obsidian-700">
              <tr>
                <th className="px-3 py-2 text-right font-mono text-[10px] text-slate-500 border-r border-obsidian-800 w-14">
                  #
                </th>
                {dataset.columns.map((col) => (
                  <th
                    key={col.name}
                    onClick={() => handleSort(col.name)}
                    className="px-3 py-2 text-left font-semibold text-slate-300 border-r border-obsidian-800/70 cursor-pointer hover:bg-obsidian-800 select-none whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{col.name}</span>
                      {sortCol === col.name &&
                        (sortDir === "asc" ? (
                          <ArrowUp className="w-3 h-3 text-sky-400" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-sky-400" />
                        ))}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-obsidian-800/60">
              {rows.map((row, idx) => (
                <tr
                  key={`${row.__rowIndex ?? idx}`}
                  className="hover:bg-obsidian-800/40 transition-colors"
                >
                  <td className="px-3 py-1.5 text-right font-mono text-[11px] text-slate-500 border-r border-obsidian-800/70 tabular-nums">
                    {row.__rowIndex}
                  </td>
                  {dataset.columns.map((col) => {
                    const val = row[col.name];
                    const isNull = val === null || val === undefined;
                    return (
                      <td
                        key={col.name}
                        className={`px-3 py-1.5 border-r border-obsidian-800/50 whitespace-nowrap tabular-nums ${
                          isNull
                            ? "text-slate-600 italic"
                            : col.type === "numeric"
                            ? "text-right font-mono text-sky-100/90"
                            : "text-slate-200"
                        }`}
                      >
                        {isNull ? "NA" : String(val)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
