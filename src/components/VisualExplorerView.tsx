"use client";

import React, { useEffect, useMemo, useState } from "react";
import type * as echarts from "echarts";
import { Activity, Grid3X3, Play, ScatterChart } from "lucide-react";
import type { DatasetSummary, PlotDataResponse, RAnalysisResponse } from "@shared/types";
import { EChartPanel } from "./EChartPanel";
import { RScriptDrawer } from "./RScriptDrawer";
import { CHART_PALETTE, escapeHtml, fmtFixed, fmtPValue } from "@/lib/formatters";

interface VisualExplorerViewProps {
  dataset: DatasetSummary | null;
  rAvailable: boolean;
  onOpenRSetup: () => void;
}

type ExplorerMode = "scatter" | "correlation";

interface CorrelationData {
  method: string;
  columns: string[];
  matrix: number[][];
  pValues: number[][];
  sampleSizes: number[][];
}

export function VisualExplorerView({
  dataset,
  rAvailable,
  onOpenRSetup,
}: VisualExplorerViewProps) {
  const numericCols = useMemo(
    () => dataset?.columns.filter((c) => c.type === "numeric").map((c) => c.name) ?? [],
    [dataset]
  );
  const categoricalCols = useMemo(
    () =>
      dataset?.columns
        .filter((c) => c.type !== "numeric" || c.uniqueCount <= 10)
        .map((c) => c.name) ?? [],
    [dataset]
  );

  const [mode, setMode] = useState<ExplorerMode>("scatter");
  const [xCol, setXCol] = useState("");
  const [yCol, setYCol] = useState("");
  const [groupCol, setGroupCol] = useState("");
  const [maxPoints, setMaxPoints] = useState(50000);
  const [plotData, setPlotData] = useState<PlotDataResponse | null>(null);
  const [loadingPlot, setLoadingPlot] = useState(false);

  // Correlation matrix state (100% R backend)
  const [corCols, setCorCols] = useState<string[]>([]);
  const [corMethod, setCorMethod] = useState<"pearson" | "spearman" | "kendall">("pearson");
  const [corResp, setCorResp] = useState<RAnalysisResponse<CorrelationData> | null>(null);
  const [runningCor, setRunningCor] = useState(false);

  useEffect(() => {
    if (numericCols.length >= 2) {
      setXCol(numericCols[0]);
      setYCol(numericCols[1]);
      setCorCols(numericCols.slice(0, Math.min(7, numericCols.length)));
    } else if (numericCols.length === 1) {
      setXCol(numericCols[0]);
      setYCol(numericCols[0]);
      setCorCols(numericCols);
    }
    setGroupCol(categoricalCols[0] ?? "");
    setCorResp(null);
  }, [dataset?.filePath, numericCols, categoricalCols]);

  useEffect(() => {
    if (mode !== "scatter" || !dataset || !xCol || !yCol || !window.statlab) return;
    let active = true;
    setLoadingPlot(true);
    window.statlab
      .getPlotData({
        filePath: dataset.filePath,
        xCol,
        yCol,
        groupCol: groupCol || undefined,
        maxPoints,
      })
      .then((res) => {
        if (active) setPlotData(res);
      })
      .finally(() => {
        if (active) setLoadingPlot(false);
      });
    return () => {
      active = false;
    };
  }, [mode, dataset, xCol, yCol, groupCol, maxPoints]);

  const scatterOption = useMemo<echarts.EChartsOption>(() => {
    if (!plotData || !plotData.yValues) return {};
    const { xValues, yValues, groups, uniqueGroups } = plotData;
    const series: echarts.SeriesOption[] = [];

    if (groups && uniqueGroups.length > 0 && uniqueGroups.length <= 12) {
      const buckets = new Map<string, Array<[number, number]>>();
      for (const g of uniqueGroups) buckets.set(g, []);
      for (let i = 0; i < xValues.length; i++) {
        buckets.get(groups[i])?.push([xValues[i], yValues[i]]);
      }
      uniqueGroups.forEach((g, idx) => {
        series.push({
          name: g,
          type: "scatter",
          large: true,
          largeThreshold: 2000,
          progressive: 4000,
          symbolSize: xValues.length > 10000 ? 3.5 : 5.5,
          itemStyle: {
            color: CHART_PALETTE[idx % CHART_PALETTE.length],
            opacity: xValues.length > 10000 ? 0.55 : 0.78,
          },
          data: buckets.get(g) ?? [],
        });
      });
    } else {
      const pts: Array<[number, number]> = new Array(xValues.length);
      for (let i = 0; i < xValues.length; i++) {
        pts[i] = [xValues[i], yValues[i]];
      }
      series.push({
        name: `${yCol} vs ${xCol}`,
        type: "scatter",
        large: true,
        largeThreshold: 2000,
        progressive: 4000,
        symbolSize: xValues.length > 10000 ? 3.5 : 5.5,
        itemStyle: {
          color: "#38BDF8",
          opacity: xValues.length > 10000 ? 0.5 : 0.75,
        },
        data: pts,
      });
    }

    return {
      tooltip: {
        trigger: "item",
        backgroundColor: "#0F172A",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 11 },
      },
      legend:
        series.length > 1
          ? {
              top: 6,
              textStyle: { color: "#94A3B8", fontSize: 11 },
            }
          : undefined,
      grid: { left: 62, right: 26, top: series.length > 1 ? 40 : 20, bottom: 56 },
      dataZoom: [
        { type: "inside", xAxisIndex: 0 },
        { type: "inside", yAxisIndex: 0 },
        {
          type: "slider",
          xAxisIndex: 0,
          height: 16,
          bottom: 8,
          borderColor: "#1E2C45",
          fillerColor: "rgba(56, 189, 248, 0.2)",
        },
      ],
      xAxis: {
        type: "value",
        name: xCol,
        nameLocation: "middle",
        nameGap: 26,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
        axisLine: { lineStyle: { color: "#334155" } },
      },
      yAxis: {
        type: "value",
        name: yCol,
        nameLocation: "middle",
        nameGap: 44,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
        axisLine: { lineStyle: { color: "#334155" } },
      },
      series,
    };
  }, [plotData, xCol, yCol]);

  const handleRunCorrelation = async () => {
    if (!dataset || !window.statlab || corCols.length < 2) return;
    setRunningCor(true);
    try {
      const res = await window.statlab.runRAnalysis<CorrelationData>({
        analysis: "correlation",
        filePath: dataset.filePath,
        params: { columns: corCols, method: corMethod },
      });
      setCorResp(res);
    } finally {
      setRunningCor(false);
    }
  };

  const heatmapOption = useMemo<echarts.EChartsOption>(() => {
    const d = corResp?.data;
    if (!d) return {};
    const cells: Array<[number, number, number | "-"]> = [];
    for (let i = 0; i < d.columns.length; i++) {
      for (let j = 0; j < d.columns.length; j++) {
        const val = d.matrix[i]?.[j];
        cells.push([
          j,
          i,
          typeof val === "number" && Number.isFinite(val) ? Number(val.toFixed(3)) : "-",
        ]);
      }
    }
    return {
      tooltip: {
        position: "top",
        backgroundColor: "#0F172A",
        borderColor: "#334155",
        formatter: (params: unknown) => {
          const p = params as { data: [number, number, number | "-"] };
          const [j, i, r] = p.data;
          const pv = d.pValues[i]?.[j];
          const n = d.sampleSizes[i]?.[j];
          const colA = escapeHtml(d.columns[i]);
          const colB = escapeHtml(d.columns[j]);
          const method = escapeHtml(d.method);
          const rText = typeof r === "number" ? fmtFixed(r, 4) : "NA (undefined)";
          return `<div style="font-size:11px;line-height:1.5">
            <b>${colA}</b> × <b>${colB}</b><br/>
            r (${method}) = <b>${rText}</b><br/>
            p-value = <b>${fmtPValue(pv)}</b><br/>
            n = ${n?.toLocaleString() ?? "-"}
          </div>`;
        },
      },
      grid: { left: 130, right: 60, top: 20, bottom: 90 },
      xAxis: {
        type: "category",
        data: d.columns,
        axisLabel: { rotate: 30, color: "#CBD5E1", fontSize: 11 },
      },
      yAxis: {
        type: "category",
        data: d.columns,
        axisLabel: { color: "#CBD5E1", fontSize: 11 },
      },
      visualMap: {
        min: -1,
        max: 1,
        calculable: true,
        orient: "vertical",
        right: 8,
        top: "center",
        inRange: {
          color: ["#F43F5E", "#1E293B", "#38BDF8"],
        },
        textStyle: { color: "#94A3B8", fontSize: 10 },
      },
      series: [
        {
          type: "heatmap",
          data: cells,
          label: {
            show: d.columns.length <= 10,
            color: "#F8FAFC",
            fontSize: 10,
            formatter: (params: unknown) => {
              const p = params as { data: [number, number, number | "-"] };
              return typeof p.data[2] === "number" ? p.data[2].toFixed(2) : "-";
            },
          },
          emphasis: {
            itemStyle: { borderColor: "#F8FAFC", borderWidth: 1.5 },
          },
        },
      ],
    };
  }, [corResp]);

  if (!dataset) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-slate-400">
        Load a dataset in the Data Grid first to launch Visual Explorer.
      </div>
    );
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left Configuration Sidebar */}
      <aside className="w-72 shrink-0 border-r border-obsidian-700/80 bg-obsidian-900/70 p-4 overflow-y-auto space-y-5">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-obsidian-950 border border-obsidian-700">
          <button
            type="button"
            onClick={() => setMode("scatter")}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === "scatter"
                ? "bg-sky-500 text-slate-950"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <ScatterChart className="w-3.5 h-3.5" /> Scatter
          </button>
          <button
            type="button"
            onClick={() => setMode("correlation")}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === "correlation"
                ? "bg-sky-500 text-slate-950"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" /> Correlation
          </button>
        </div>

        {mode === "scatter" ? (
          <div className="space-y-4">
            <div>
              <label className="field-label">X Axis (Numeric)</label>
              <select
                value={xCol}
                onChange={(e) => setXCol(e.target.value)}
                className="field-select"
              >
                {numericCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Y Axis (Numeric)</label>
              <select
                value={yCol}
                onChange={(e) => setYCol(e.target.value)}
                className="field-select"
              >
                {numericCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Color Group (Optional)</label>
              <select
                value={groupCol}
                onChange={(e) => setGroupCol(e.target.value)}
                className="field-select"
              >
                <option value="">None (Single Series)</option>
                {categoricalCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">
                Max Rendered Points ({maxPoints.toLocaleString()})
              </label>
              <select
                value={maxPoints}
                onChange={(e) => setMaxPoints(Number(e.target.value))}
                className="field-select"
              >
                <option value={5000}>5,000 points</option>
                <option value={25000}>25,000 points</option>
                <option value={50000}>50,000 points (Large Canvas)</option>
                <option value={100000}>100,000 points (Max Progressive)</option>
              </select>
            </div>

            {plotData && (
              <div className="rounded-lg bg-obsidian-950 border border-obsidian-700/70 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Valid pairs</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {plotData.totalRows.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Canvas points</span>
                  <span className="font-mono text-sky-300 tabular-nums">
                    {plotData.renderedRows.toLocaleString()}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 pt-1">
                  Use mouse wheel to zoom & drag to pan interactively.
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="field-label">Correlation Method (R stats::cor)</label>
              <select
                value={corMethod}
                onChange={(e) =>
                  setCorMethod(e.target.value as "pearson" | "spearman" | "kendall")
                }
                className="field-select"
              >
                <option value="pearson">Pearson (Linear)</option>
                <option value="spearman">Spearman (Rank)</option>
                <option value="kendall">Kendall (Tau-b)</option>
              </select>
            </div>

            <div>
              <label className="field-label">Variables ({corCols.length} selected)</label>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {numericCols.map((c) => {
                  const checked = corCols.includes(c);
                  return (
                    <label
                      key={c}
                      className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer hover:text-slate-100"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setCorCols((prev) =>
                            checked ? prev.filter((x) => x !== c) : [...prev, c]
                          )
                        }
                        className="rounded border-obsidian-600 bg-obsidian-950 text-sky-500"
                      />
                      <span className="truncate">{c}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {rAvailable ? (
              <button
                type="button"
                onClick={handleRunCorrelation}
                disabled={runningCor || corCols.length < 2}
                className="btn-primary w-full"
              >
                <Play className="w-3.5 h-3.5" />
                {runningCor ? "Computing in R..." : "Compute R Correlation Matrix"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenRSetup}
                className="btn-secondary w-full border-amber-500/40 text-amber-300"
              >
                Configure R Runtime Required
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Main Plot Canvas */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {mode === "scatter" ? (
          <EChartPanel
            title={`${yCol} vs ${xCol}`}
            subtitle={
              loadingPlot
                ? "Streaming coordinates from dataset..."
                : `Interactive ECharts Canvas (${plotData?.renderedRows.toLocaleString() ?? 0} points${
                    plotData?.sampled ? " (stratified sample)" : " (100% lossless)"
                  })`
            }
            badge="LARGE CANVAS"
            option={scatterOption}
            height={560}
          />
        ) : corResp?.ok && corResp.data ? (
          <>
            <EChartPanel
              title={`${corResp.data.method.toUpperCase()} Correlation Matrix Heatmap`}
              subtitle="Exact pairwise coefficients & exact R cor.test() p-values on hover"
              badge={`R ${corResp.rVersion}`}
              option={heatmapOption}
              height={500}
            />
            <RScriptDrawer
              rScript={corResp.rScript}
              rVersion={corResp.rVersion}
              durationMs={corResp.durationMs}
              warnings={corResp.warnings}
              defaultName="correlation_matrix.R"
            />
          </>
        ) : (
          <div className="panel p-10 text-center space-y-3">
            <Activity className="w-8 h-8 text-sky-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-200">
              R-Precision Correlation & Significance Matrix
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Select two or more numeric columns on the left and run{" "}
              <code className="text-sky-300">stats::cor()</code> &amp;{" "}
              <code className="text-sky-300">stats::cor.test()</code> in native R to render
              an interactive correlation heatmap with exact p-values.
            </p>
            {corResp?.error && (
              <div className="text-xs text-rose-400 font-mono bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 max-w-lg mx-auto">
                {corResp.error}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
