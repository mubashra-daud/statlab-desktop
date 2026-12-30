"use client";

import React, { useEffect, useMemo, useState } from "react";
import type * as echarts from "echarts";
import { AlertCircle, Cpu, Play } from "lucide-react";
import type { DatasetSummary, RAnalysisResponse } from "@shared/types";
import { EChartPanel } from "./EChartPanel";
import { RScriptDrawer } from "./RScriptDrawer";
import {
  CHART_PALETTE,
  fmtFixed,
  fmtNum,
  fmtPValue,
  sigBadgeClass,
  sigStars,
} from "@/lib/formatters";

interface DataModelingViewProps {
  dataset: DatasetSummary | null;
  rAvailable: boolean;
  onOpenRSetup: () => void;
}

type ModelKind = "lm" | "glm_logistic" | "pca";

export function DataModelingView({
  dataset,
  rAvailable,
  onOpenRSetup,
}: DataModelingViewProps) {
  const numericCols = useMemo(
    () => dataset?.columns.filter((c) => c.type === "numeric") ?? [],
    [dataset]
  );
  const binaryCols = useMemo(
    () => dataset?.columns.filter((c) => c.uniqueCount === 2) ?? [],
    [dataset]
  );
  const groupCols = useMemo(
    () =>
      dataset?.columns.filter((c) => c.type !== "numeric" || c.uniqueCount <= 10) ?? [],
    [dataset]
  );
  const allPredictorCols = useMemo(
    () =>
      dataset?.columns.filter(
        (c) => c.type === "numeric" || (c.uniqueCount >= 2 && c.uniqueCount <= 12)
      ) ?? [],
    [dataset]
  );

  const [modelKind, setModelKind] = useState<ModelKind>("lm");
  const [responseCol, setResponseCol] = useState("");
  const [predictorCols, setPredictorCols] = useState<string[]>([]);
  const [pcaCols, setPcaCols] = useState<string[]>([]);
  const [pcaGroupCol, setPcaGroupCol] = useState("");
  const [pcaScale, setPcaScale] = useState(true);
  const [threshold, setThreshold] = useState(0.5);
  const [alpha, setAlpha] = useState(0.05);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RAnalysisResponse<Record<string, unknown>> | null>(null);

  useEffect(() => {
    if (!dataset) return;
    if (modelKind === "glm_logistic") {
      const target = binaryCols[0]?.name ?? "";
      setResponseCol(target);
      setPredictorCols(
        numericCols
          .map((c) => c.name)
          .filter((n) => n !== target)
          .slice(0, 4)
      );
    } else if (modelKind === "lm") {
      const target = numericCols[numericCols.length - 1]?.name ?? numericCols[0]?.name ?? "";
      setResponseCol(target);
      setPredictorCols(
        numericCols
          .map((c) => c.name)
          .filter((n) => n !== target)
          .slice(0, 4)
      );
    } else {
      setPcaCols(numericCols.map((c) => c.name).slice(0, 6));
      setPcaGroupCol(groupCols[0]?.name ?? "");
    }
    setResult(null);
  }, [dataset?.filePath, modelKind, numericCols, binaryCols, groupCols]);

  const handleRun = async () => {
    if (!dataset || !window.statlab) return;
    setRunning(true);
    try {
      let params: Record<string, unknown> = {};
      if (modelKind === "lm") {
        params = { responseCol, predictorCols, alpha };
      } else if (modelKind === "glm_logistic") {
        params = { responseCol, predictorCols, threshold, alpha };
      } else {
        params = { columns: pcaCols, groupCol: pcaGroupCol || null, scale: pcaScale };
      }
      const res = await window.statlab.runRAnalysis({
        analysis: modelKind,
        filePath: dataset.filePath,
        params,
      });
      setResult(res);
    } finally {
      setRunning(false);
    }
  };

  if (!dataset) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-slate-400">
        Load a dataset in the Data Grid first to fit R statistical models.
      </div>
    );
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left Model Builder */}
      <aside className="w-80 shrink-0 border-r border-obsidian-700/80 bg-obsidian-900/70 p-4 overflow-y-auto space-y-5">
        <div>
          <label className="field-label">Statistical Model Family</label>
          <div className="space-y-1">
            {[
              { id: "lm" as const, label: "Multiple Linear Regression", sub: "stats::lm() + 4-Panel Diagnostics" },
              { id: "glm_logistic" as const, label: "Binary Logistic Regression", sub: "stats::glm(binomial) + ROC/AUC" },
              { id: "pca" as const, label: "Principal Component Analysis", sub: "stats::prcomp() + Scree & Biplot" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModelKind(m.id)}
                className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                  modelKind === m.id
                    ? "bg-sky-500/15 border-sky-500/50 text-sky-200"
                    : "bg-obsidian-950/60 border-obsidian-800 text-slate-300 hover:border-obsidian-600"
                }`}
              >
                <div className="text-xs font-semibold">{m.label}</div>
                <div className="text-[10px] font-mono text-slate-400 mt-0.5">{m.sub}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-obsidian-700/70 pt-4 space-y-4">
          {modelKind !== "pca" ? (
            <>
              <div>
                <label className="field-label">
                  {modelKind === "lm" ? "Response Variable (Y)" : "Binary Outcome (Y, 2 classes)"}
                </label>
                <select
                  value={responseCol}
                  onChange={(e) => {
                    const next = e.target.value;
                    setResponseCol(next);
                    setPredictorCols((prev) => prev.filter((p) => p !== next));
                  }}
                  className="field-select"
                >
                  {(modelKind === "lm" ? numericCols : binaryCols).map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {modelKind === "glm_logistic" && binaryCols.length === 0 && (
                  <p className="text-[11px] text-amber-300 mt-1">
                    No 2-class binary columns detected in this dataset.
                  </p>
                )}
              </div>

              <div>
                <label className="field-label">
                  Predictors (X — {predictorCols.length} selected)
                </label>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {allPredictorCols
                    .filter((c) => c.name !== responseCol)
                    .map((c) => {
                      const checked = predictorCols.includes(c.name);
                      return (
                        <label
                          key={c.name}
                          className="flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer hover:text-slate-100"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setPredictorCols((prev) =>
                                  checked ? prev.filter((x) => x !== c.name) : [...prev, c.name]
                                )
                              }
                              className="rounded border-obsidian-600 bg-obsidian-950"
                            />
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="text-[9px] font-mono text-slate-500">
                            {c.type === "numeric" ? "NUM" : "FAC"}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              {modelKind === "glm_logistic" && (
                <div>
                  <label className="field-label">
                    Classification Threshold ({threshold.toFixed(2)})
                  </label>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.05}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </div>
              )}

              <div>
                <label className="field-label">Confidence Interval</label>
                <select
                  value={alpha}
                  onChange={(e) => setAlpha(Number(e.target.value))}
                  className="field-select"
                >
                  <option value={0.05}>95% CI (α = 0.05)</option>
                  <option value={0.01}>99% CI (α = 0.01)</option>
                  <option value={0.1}>90% CI (α = 0.10)</option>
                </select>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="field-label">
                  Numeric Features ({pcaCols.length} selected)
                </label>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {numericCols.map((c) => {
                    const checked = pcaCols.includes(c.name);
                    return (
                      <label
                        key={c.name}
                        className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer hover:text-slate-100"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setPcaCols((prev) =>
                              checked ? prev.filter((x) => x !== c.name) : [...prev, c.name]
                            )
                          }
                          className="rounded border-obsidian-600 bg-obsidian-950"
                        />
                        <span className="truncate">{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="field-label">Biplot Color Group (Optional)</label>
                <select
                  value={pcaGroupCol}
                  onChange={(e) => setPcaGroupCol(e.target.value)}
                  className="field-select"
                >
                  <option value="">None</option>
                  {groupCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pcaScale}
                  onChange={(e) => setPcaScale(e.target.checked)}
                  className="rounded border-obsidian-600 bg-obsidian-950"
                />
                <span>Standardize variables (scale. = TRUE)</span>
              </label>
            </>
          )}

          {rAvailable ? (
            <button
              type="button"
              onClick={handleRun}
              disabled={
                running ||
                (modelKind === "pca"
                  ? pcaCols.length < 2
                  : !responseCol || predictorCols.length < 1)
              }
              className="btn-primary w-full py-2.5"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Fitting Model in Native R..." : "Fit R Model & Diagnostics"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenRSetup}
              className="btn-secondary w-full border-amber-500/40 text-amber-300 py-2.5"
            >
              Configure Local R Runtime to Fit
            </button>
          )}
        </div>
      </aside>

      {/* Main Modeling Output */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {!result ? (
          <div className="panel p-10 text-center space-y-3">
            <Cpu className="w-9 h-9 text-sky-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-100">
              Statistical Data Modeling &amp; Visual Diagnostics
            </h3>
            <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
              Fit Ordinary Least Squares regressions with 4-panel residual &amp; Cook&apos;s
              distance diagnostics, Binary Logistic GLMs with ROC/AUC evaluation, or
              Principal Component Analysis — computed 100% natively in R.
            </p>
          </div>
        ) : !result.ok || !result.data ? (
          <div className="panel p-6 border-rose-500/40 bg-rose-500/5 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <pre className="text-xs font-mono text-rose-200 whitespace-pre-wrap">
              {result.error || result.stderr || "R modeling error."}
            </pre>
          </div>
        ) : (
          <>
            <ModelResultsRenderer
              modelKind={modelKind}
              data={result.data}
              rVersion={result.rVersion}
            />
            <RScriptDrawer
              rScript={result.rScript}
              rVersion={result.rVersion}
              durationMs={result.durationMs}
              warnings={result.warnings}
              defaultName={`${modelKind}_model.R`}
            />
          </>
        )}
      </div>
    </div>
  );
}

function ModelResultsRenderer({
  modelKind,
  data,
  rVersion,
}: {
  modelKind: ModelKind;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>;
  rVersion: string | null;
}) {
  if (modelKind === "lm") {
    const coefs = data.coefficients as Array<{
      term: string;
      estimate: number;
      stdError: number;
      tValue: number;
      pValue: number;
      ciLower: number;
      ciUpper: number;
      vif: number | null;
    }>;
    const diag = data.diagnostics;

    const avfOpt: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 56, right: 20, top: 20, bottom: 42 },
      xAxis: { type: "value", name: "Fitted", nameLocation: "middle", nameGap: 24, scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      yAxis: { type: "value", name: "Actual", scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      series: [
        {
          type: "scatter",
          large: true,
          symbolSize: 4,
          itemStyle: { color: "#38BDF8", opacity: 0.6 },
          data: (diag.actualVsFitted.fitted as number[]).map((f, i) => [
            f,
            diag.actualVsFitted.actual[i],
          ]),
        },
      ],
    };

    const rvfOpt: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 56, right: 20, top: 20, bottom: 42 },
      xAxis: { type: "value", name: "Fitted Values", nameLocation: "middle", nameGap: 24, scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      yAxis: { type: "value", name: "Residuals", scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      series: [
        {
          name: "Residuals",
          type: "scatter",
          large: true,
          symbolSize: 4,
          itemStyle: { color: "#A78BFA", opacity: 0.55 },
          data: (diag.residualsVsFitted.fitted as number[]).map((f, i) => [
            f,
            diag.residualsVsFitted.residuals[i],
          ]),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: "#64748B", type: "dashed" },
            data: [{ yAxis: 0 }],
          },
        },
        {
          name: "LOWESS Trend",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#F43F5E", width: 2.2 },
          data: (diag.residualsVsFitted.lowessX as number[]).map((x, i) => [
            x,
            diag.residualsVsFitted.lowessY[i],
          ]),
        },
      ],
    };

    const qqOpt: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 56, right: 20, top: 20, bottom: 42 },
      xAxis: { type: "value", name: "Theoretical Quantiles", nameLocation: "middle", nameGap: 24, scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      yAxis: { type: "value", name: "Std. Residuals", scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      series: [
        {
          type: "scatter",
          large: true,
          symbolSize: 4,
          itemStyle: { color: "#10B981", opacity: 0.7 },
          data: (diag.qqResiduals.theoretical as number[]).map((t, i) => [
            t,
            diag.qqResiduals.sample[i],
          ]),
        },
      ],
    };

    const slOpt: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 56, right: 20, top: 20, bottom: 42 },
      xAxis: { type: "value", name: "Fitted Values", nameLocation: "middle", nameGap: 24, scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      yAxis: { type: "value", name: "√|Std Resid|", scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
      series: [
        {
          type: "scatter",
          large: true,
          symbolSize: 4,
          itemStyle: { color: "#F59E0B", opacity: 0.55 },
          data: (diag.scaleLocation.fitted as number[]).map((f, i) => [
            f,
            diag.scaleLocation.sqrtStdResid[i],
          ]),
        },
        {
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#F43F5E", width: 2 },
          data: (diag.scaleLocation.lowessX as number[]).map((x, i) => [
            x,
            diag.scaleLocation.lowessY[i],
          ]),
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">R² / Adj. R²</div>
            <div className="text-lg font-bold font-mono text-sky-300 tabular-nums mt-0.5">
              {fmtFixed(data.rSquared, 4)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Adj: {fmtFixed(data.adjRSquared, 4)}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">F-Statistic</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {fmtFixed(data.fStatistic, 2)}
            </div>
            <div className="text-[11px] font-mono text-emerald-300">
              p {fmtPValue(data.fPValue)} {sigStars(data.fPValue)}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">Residual SE (σ)</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {fmtNum(data.sigma, 4)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              n = {Number(data.n).toLocaleString()}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">AIC</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {fmtFixed(data.aic, 1)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">Akaike Info Crit.</div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">BIC</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {fmtFixed(data.bic, 1)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">Bayesian Info Crit.</div>
          </div>
        </div>

        {/* Coefficient Table */}
        <div className="panel overflow-hidden">
          <div className="panel-header">
            <span className="text-xs font-semibold text-slate-100">
              OLS Parameter Estimates — <code className="text-sky-300">{data.formula}</code>
            </span>
            <span className="text-[10px] font-mono text-emerald-300">R {rVersion}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
                <tr>
                  <th className="px-3 py-2 text-left">Term</th>
                  <th className="px-3 py-2 text-right">Estimate</th>
                  <th className="px-3 py-2 text-right">Std. Error</th>
                  <th className="px-3 py-2 text-right">t-value</th>
                  <th className="px-3 py-2 text-right">Pr(&gt;|t|)</th>
                  <th className="px-3 py-2 text-right">
                    {Math.round((data.confLevel ?? 0.95) * 100)}% CI
                  </th>
                  <th className="px-3 py-2 text-right">VIF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
                {coefs.map((c) => (
                  <tr key={c.term} className="hover:bg-obsidian-800/40">
                    <td className="px-3 py-2 font-sans font-medium text-slate-200">{c.term}</td>
                    <td className="px-3 py-2 text-right text-sky-200">{fmtFixed(c.estimate, 4)}</td>
                    <td className="px-3 py-2 text-right text-slate-300">{fmtFixed(c.stdError, 4)}</td>
                    <td className="px-3 py-2 text-right">{fmtFixed(c.tValue, 3)}</td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] ${sigBadgeClass(
                          c.pValue
                        )}`}
                      >
                        {fmtPValue(c.pValue)} {sigStars(c.pValue)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-slate-400">
                      [{fmtFixed(c.ciLower, 3)}, {fmtFixed(c.ciUpper, 3)}]
                    </td>
                    <td className="px-3 py-2 text-right">
                      {c.vif !== null ? (
                        <span
                          className={
                            c.vif > 5 ? "text-amber-300 font-semibold" : "text-slate-400"
                          }
                        >
                          {fmtFixed(c.vif, 2)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4-Panel Diagnostic Suite */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <EChartPanel
            title="1. Actual vs Fitted Values"
            subtitle="Predictive alignment across full OLS fit"
            option={avfOpt}
            height={290}
          />
          <EChartPanel
            title="2. Residuals vs Fitted (+ R LOWESS)"
            subtitle="Linearity & homoscedasticity visual test"
            option={rvfOpt}
            height={290}
          />
          <EChartPanel
            title="3. Normal Q-Q of Standardized Residuals"
            subtitle="Normality assumption check via rstandard()"
            option={qqOpt}
            height={290}
          />
          <EChartPanel
            title="4. Scale-Location (+ R LOWESS)"
            subtitle="Variance stability check √|Std. Residual|"
            option={slOpt}
            height={290}
          />
        </div>
      </div>
    );
  }

  if (modelKind === "glm_logistic") {
    const coefs = data.coefficients as Array<{
      term: string;
      estimate: number;
      stdError: number;
      zValue: number;
      pValue: number;
      oddsRatio: number;
      orLower: number;
      orUpper: number;
    }>;
    const cm = data.confusionMatrix as { tp: number; tn: number; fp: number; fn: number };

    const rocOpt: echarts.EChartsOption = {
      tooltip: { trigger: "axis", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 56, right: 24, top: 24, bottom: 44 },
      xAxis: { type: "value", name: "False Positive Rate (1 - Spec)", min: 0, max: 1, nameLocation: "middle", nameGap: 26, splitLine: { lineStyle: { color: "#1E293B" } } },
      yAxis: { type: "value", name: "True Positive Rate (Sens)", min: 0, max: 1, splitLine: { lineStyle: { color: "#1E293B" } } },
      series: [
        {
          name: `ROC Curve (AUC = ${fmtFixed(data.auc, 4)})`,
          type: "line",
          showSymbol: false,
          lineStyle: { color: "#38BDF8", width: 2.5 },
          areaStyle: { color: "rgba(56, 189, 248, 0.16)" },
          data: (data.roc.fpr as number[]).map((f, i) => [f, data.roc.tpr[i]]),
        },
        {
          name: "Random Classifier",
          type: "line",
          showSymbol: false,
          lineStyle: { color: "#64748B", type: "dashed", width: 1.5 },
          data: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">ROC AUC</div>
            <div className="text-lg font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
              {fmtFixed(data.auc, 4)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              McFadden R²: {fmtFixed(data.mcfaddenR2, 3)}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">Accuracy</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {(data.accuracy * 100).toFixed(2)}%
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Threshold ≥ {fmtFixed(data.threshold, 2)}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">Sensitivity</div>
            <div className="text-lg font-bold font-mono text-sky-300 tabular-nums mt-0.5">
              {(data.sensitivity * 100).toFixed(2)}%
            </div>
            <div className="text-[11px] font-mono text-slate-400">Recall (TPR)</div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">Specificity</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {(data.specificity * 100).toFixed(2)}%
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              F1: {fmtFixed(data.f1, 3)}
            </div>
          </div>
          <div className="panel px-4 py-3">
            <div className="text-[10px] uppercase text-slate-400">AIC / Deviance</div>
            <div className="text-lg font-bold font-mono text-slate-100 tabular-nums mt-0.5">
              {fmtFixed(data.aic, 1)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Dev: {fmtFixed(data.residualDeviance, 1)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2">
            <EChartPanel
              title="Receiver Operating Characteristic (ROC Curve)"
              subtitle={`Positive class: '${data.positiveClass}' vs '${data.negativeClass}'`}
              badge={`AUC ${fmtFixed(data.auc, 4)}`}
              option={rocOpt}
              height={340}
            />
          </div>
          <div className="panel p-4 flex flex-col justify-between">
            <div>
              <h3 className="text-xs font-semibold text-slate-100">Confusion Matrix</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Predicted vs Actual at p ≥ {fmtFixed(data.threshold, 2)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 my-4 font-mono tabular-nums">
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-4 text-center">
                <div className="text-[10px] text-emerald-300 uppercase">True Positive</div>
                <div className="text-2xl font-bold text-emerald-200 mt-1">
                  {cm.tp.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-center">
                <div className="text-[10px] text-rose-300 uppercase">False Positive</div>
                <div className="text-2xl font-bold text-rose-200 mt-1">
                  {cm.fp.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-center">
                <div className="text-[10px] text-amber-300 uppercase">False Negative</div>
                <div className="text-2xl font-bold text-amber-200 mt-1">
                  {cm.fn.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-sky-500/15 border border-sky-500/30 p-4 text-center">
                <div className="text-[10px] text-sky-300 uppercase">True Negative</div>
                <div className="text-2xl font-bold text-sky-200 mt-1">
                  {cm.tn.toLocaleString()}
                </div>
              </div>
            </div>
            <div className="text-[11px] font-mono text-slate-400 flex justify-between border-t border-obsidian-800 pt-2">
              <span>Precision: {(data.precision * 100).toFixed(1)}%</span>
              <span>n = {Number(data.n).toLocaleString()}</span>
            </div>
          </div>
        </div>

        <div className="panel overflow-hidden">
          <div className="panel-header text-xs font-semibold text-slate-100">
            Logistic Log-Odds &amp; Odds Ratios Table
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
                <tr>
                  <th className="px-3 py-2 text-left">Term</th>
                  <th className="px-3 py-2 text-right">Log-Odds (β)</th>
                  <th className="px-3 py-2 text-right">Std. Err</th>
                  <th className="px-3 py-2 text-right">z-value</th>
                  <th className="px-3 py-2 text-right">p-value</th>
                  <th className="px-3 py-2 text-right">Odds Ratio (eᵝ)</th>
                  <th className="px-3 py-2 text-right">OR 95% CI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
                {coefs.map((c) => (
                  <tr key={c.term}>
                    <td className="px-3 py-2 font-sans font-medium text-slate-200">{c.term}</td>
                    <td className="px-3 py-2 text-right">{fmtFixed(c.estimate, 4)}</td>
                    <td className="px-3 py-2 text-right text-slate-400">{fmtFixed(c.stdError, 4)}</td>
                    <td className="px-3 py-2 text-right">{fmtFixed(c.zValue, 3)}</td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] ${sigBadgeClass(
                          c.pValue
                        )}`}
                      >
                        {fmtPValue(c.pValue)} {sigStars(c.pValue)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-sky-300 font-semibold">
                      {fmtFixed(c.oddsRatio, 4)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-400">
                      [{fmtFixed(c.orLower, 3)}, {fmtFixed(c.orUpper, 3)}]
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // PCA Results
  const scree = data.scree as Array<{
    component: string;
    eigenvalue: number;
    propVariance: number;
    cumVariance: number;
  }>;
  const loadings = data.loadings as Array<Record<string, string | number>>;
  const compCols = data.components as string[];
  const scores = data.scores as {
    pc1: number[];
    pc2: number[];
    groups: string[] | null;
    uniqueGroups: string[];
  };

  const screeOpt: echarts.EChartsOption = {
    tooltip: { trigger: "axis", backgroundColor: "#0F172A", borderColor: "#334155" },
    legend: { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } },
    grid: { left: 54, right: 54, top: 36, bottom: 38 },
    xAxis: { type: "category", data: scree.map((s) => s.component) },
    yAxis: [
      { type: "value", name: "Variance %", max: 100, splitLine: { lineStyle: { color: "#1E293B" } } },
      { type: "value", name: "Cumulative %", max: 100, splitLine: { show: false } },
    ],
    series: [
      {
        name: "Individual %",
        type: "bar",
        itemStyle: { color: "#38BDF8", borderRadius: [4, 4, 0, 0] },
        data: scree.map((s) => Number((s.propVariance * 100).toFixed(2))),
      },
      {
        name: "Cumulative %",
        type: "line",
        yAxisIndex: 1,
        lineStyle: { color: "#10B981", width: 2.5 },
        itemStyle: { color: "#10B981" },
        data: scree.map((s) => Number((s.cumVariance * 100).toFixed(2))),
      },
    ],
  };

  const biplotSeries: echarts.SeriesOption[] = [];
  if (scores.groups && scores.uniqueGroups.length > 0 && scores.uniqueGroups.length <= 12) {
    const map = new Map<string, Array<[number, number]>>();
    scores.uniqueGroups.forEach((g) => map.set(g, []));
    for (let i = 0; i < scores.pc1.length; i++) {
      map.get(scores.groups[i])?.push([scores.pc1[i], scores.pc2[i]]);
    }
    scores.uniqueGroups.forEach((g, idx) => {
      biplotSeries.push({
        name: g,
        type: "scatter",
        large: true,
        symbolSize: scores.pc1.length > 5000 ? 4 : 5.5,
        itemStyle: { color: CHART_PALETTE[idx % CHART_PALETTE.length], opacity: 0.72 },
        data: map.get(g) ?? [],
      });
    });
  } else {
    biplotSeries.push({
      name: "Observations",
      type: "scatter",
      large: true,
      symbolSize: 4.5,
      itemStyle: { color: "#38BDF8", opacity: 0.65 },
      data: scores.pc1.map((x, i) => [x, scores.pc2[i]]),
    });
  }

  const biplotOpt: echarts.EChartsOption = {
    tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
    legend: biplotSeries.length > 1 ? { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } } : undefined,
    grid: { left: 56, right: 20, top: biplotSeries.length > 1 ? 38 : 20, bottom: 42 },
    dataZoom: [
      { type: "inside", xAxisIndex: 0 },
      { type: "inside", yAxisIndex: 0 },
    ],
    xAxis: {
      type: "value",
      name: `PC1 (${((scree[0]?.propVariance ?? 0) * 100).toFixed(1)}%)`,
      nameLocation: "middle",
      nameGap: 24,
      scale: true,
      splitLine: { lineStyle: { color: "#1E293B" } },
    },
    yAxis: {
      type: "value",
      name: `PC2 (${((scree[1]?.propVariance ?? 0) * 100).toFixed(1)}%)`,
      scale: true,
      splitLine: { lineStyle: { color: "#1E293B" } },
    },
    series: biplotSeries,
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <EChartPanel
          title="Scree Plot (Explained Variance)"
          subtitle="Eigenvalue decomposition via R stats::prcomp()"
          badge={`R ${rVersion}`}
          option={screeOpt}
          height={340}
        />
        <EChartPanel
          title="PC1 vs PC2 Score Projection"
          subtitle={`Interactive large-canvas projection (${scores.pc1.length.toLocaleString()} points)`}
          option={biplotOpt}
          height={340}
        />
      </div>

      <div className="panel overflow-hidden">
        <div className="panel-header text-xs font-semibold text-slate-100">
          Principal Component Rotation Loadings
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
              <tr>
                <th className="px-3 py-2 text-left">Variable</th>
                {compCols.map((pc) => (
                  <th key={pc} className="px-3 py-2 text-right">
                    {pc}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
              {loadings.map((row) => (
                <tr key={String(row.variable)}>
                  <td className="px-3 py-2 font-sans font-medium text-slate-200">
                    {String(row.variable)}
                  </td>
                  {compCols.map((pc) => {
                    const v = Number(row[pc]);
                    return (
                      <td
                        key={pc}
                        className={`px-3 py-2 text-right ${
                          Math.abs(v) >= 0.4 ? "text-sky-300 font-semibold" : "text-slate-400"
                        }`}
                      >
                        {fmtFixed(v, 4)}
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
