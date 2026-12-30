"use client";

import React, { useEffect, useMemo, useState } from "react";
import type * as echarts from "echarts";
import { AlertCircle, FlaskConical, Play } from "lucide-react";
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

interface StatisticalTestsViewProps {
  dataset: DatasetSummary | null;
  rAvailable: boolean;
  onOpenRSetup: () => void;
}

type TestKind = "descriptive" | "ttest" | "wilcoxon" | "anova" | "chisq" | "normality";

const TEST_OPTIONS: Array<{ id: TestKind; label: string; rFunc: string }> = [
  { id: "descriptive", label: "Descriptive & Distribution", rFunc: "summary() + density()" },
  { id: "ttest", label: "Two-Sample t-Test", rFunc: "stats::t.test()" },
  { id: "wilcoxon", label: "Wilcoxon / Mann-Whitney U", rFunc: "stats::wilcox.test()" },
  { id: "anova", label: "One-Way ANOVA + Tukey HSD", rFunc: "stats::aov() + TukeyHSD()" },
  { id: "chisq", label: "Chi-Square Independence", rFunc: "stats::chisq.test()" },
  { id: "normality", label: "Normality & Q-Q Diagnostics", rFunc: "shapiro.test() + qqnorm()" },
];

export function StatisticalTestsView({
  dataset,
  rAvailable,
  onOpenRSetup,
}: StatisticalTestsViewProps) {
  const numericCols = useMemo(
    () => dataset?.columns.filter((c) => c.type === "numeric") ?? [],
    [dataset]
  );
  const groupCols = useMemo(
    () =>
      dataset?.columns.filter((c) => c.type !== "numeric" || c.uniqueCount <= 50) ?? [],
    [dataset]
  );

  const [testKind, setTestKind] = useState<TestKind>("anova");
  const [numericCol, setNumericCol] = useState("");
  const [groupCol, setGroupCol] = useState("");
  const [groupCol2, setGroupCol2] = useState("");
  const [groupA, setGroupA] = useState("");
  const [groupB, setGroupB] = useState("");
  const [varEqual, setVarEqual] = useState(false);
  const [alternative, setAlternative] = useState<"two.sided" | "less" | "greater">("two.sided");
  const [alpha, setAlpha] = useState(0.05);
  const [bins, setBins] = useState(30);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RAnalysisResponse<Record<string, unknown>> | null>(null);

  useEffect(() => {
    setNumericCol(numericCols[0]?.name ?? "");
    const g0 = groupCols[0]?.name ?? "";
    const g1 = groupCols[1]?.name ?? g0;
    setGroupCol(g0);
    setGroupCol2(g1);
    setResult(null);
  }, [dataset?.filePath, numericCols, groupCols]);

  const activeGroupSamples = useMemo(() => {
    const meta = dataset?.columns.find((c) => c.name === groupCol);
    return meta?.levels ?? meta?.sampleValues ?? [];
  }, [dataset, groupCol]);

  useEffect(() => {
    if (activeGroupSamples.length >= 2) {
      setGroupA(activeGroupSamples[0]);
      setGroupB(activeGroupSamples[1]);
    } else if (activeGroupSamples.length === 1) {
      setGroupA(activeGroupSamples[0]);
      setGroupB(activeGroupSamples[0]);
    } else {
      setGroupA("");
      setGroupB("");
    }
  }, [activeGroupSamples]);

  const handleRun = async () => {
    if (!dataset || !window.statlab) return;
    setRunning(true);
    try {
      let params: Record<string, unknown> = {};
      if (testKind === "descriptive") {
        params = { column: numericCol, bins };
      } else if (testKind === "ttest") {
        params = { numericCol, groupCol, groupA, groupB, varEqual, alternative, alpha };
      } else if (testKind === "wilcoxon") {
        params = { numericCol, groupCol, groupA, groupB, alternative, alpha };
      } else if (testKind === "anova") {
        params = { numericCol, groupCol, alpha };
      } else if (testKind === "chisq") {
        params = { rowCol: groupCol, colCol: groupCol2, correct: true };
      } else if (testKind === "normality") {
        params = { column: numericCol };
      }

      const res = await window.statlab.runRAnalysis({
        analysis: testKind,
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
        Load a dataset in the Data Grid first to run R statistical tests.
      </div>
    );
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left Configurator */}
      <aside className="w-80 shrink-0 border-r border-obsidian-700/80 bg-obsidian-900/70 p-4 overflow-y-auto space-y-5">
        <div>
          <label className="field-label">Statistical Procedure (R Engine)</label>
          <div className="space-y-1">
            {TEST_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTestKind(t.id);
                  setResult(null);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                  testKind === t.id
                    ? "bg-sky-500/15 border-sky-500/50 text-sky-200"
                    : "bg-obsidian-950/60 border-obsidian-800 text-slate-300 hover:border-obsidian-600"
                }`}
              >
                <div className="text-xs font-semibold">{t.label}</div>
                <div className="text-[10px] font-mono text-slate-400 mt-0.5">{t.rFunc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-obsidian-700/70 pt-4 space-y-3.5">
          {testKind !== "chisq" && (
            <div>
              <label className="field-label">Numeric Target Variable</label>
              <select
                value={numericCol}
                onChange={(e) => setNumericCol(e.target.value)}
                className="field-select"
              >
                {numericCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {testKind === "descriptive" && (
            <div>
              <label className="field-label">Histogram Bins ({bins})</label>
              <input
                type="range"
                min={10}
                max={80}
                value={bins}
                onChange={(e) => setBins(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
            </div>
          )}

          {(testKind === "ttest" ||
            testKind === "wilcoxon" ||
            testKind === "anova" ||
            testKind === "chisq") && (
            <div>
              <label className="field-label">
                {testKind === "chisq" ? "Row Categorical Variable" : "Grouping Factor"}
              </label>
              <select
                value={groupCol}
                onChange={(e) => setGroupCol(e.target.value)}
                className="field-select"
              >
                {groupCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.uniqueCount} levels)
                  </option>
                ))}
              </select>
            </div>
          )}

          {testKind === "chisq" && (
            <div>
              <label className="field-label">Column Categorical Variable</label>
              <select
                value={groupCol2}
                onChange={(e) => setGroupCol2(e.target.value)}
                className="field-select"
              >
                {groupCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.uniqueCount} levels)
                  </option>
                ))}
              </select>
            </div>
          )}

          {(testKind === "ttest" || testKind === "wilcoxon") && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="field-label">Group A</label>
                <select
                  value={groupA}
                  onChange={(e) => setGroupA(e.target.value)}
                  className="field-select"
                >
                  {activeGroupSamples.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">Group B</label>
                <select
                  value={groupB}
                  onChange={(e) => setGroupB(e.target.value)}
                  className="field-select"
                >
                  {activeGroupSamples.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {(testKind === "ttest" || testKind === "wilcoxon") && (
            <div>
              <label className="field-label">Alternative Hypothesis</label>
              <select
                value={alternative}
                onChange={(e) =>
                  setAlternative(e.target.value as "two.sided" | "less" | "greater")
                }
                className="field-select"
              >
                <option value="two.sided">Two-sided (μA ≠ μB)</option>
                <option value="greater">Greater (μA &gt; μB)</option>
                <option value="less">Less (μA &lt; μB)</option>
              </select>
            </div>
          )}

          {testKind === "ttest" && (
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={varEqual}
                onChange={(e) => setVarEqual(e.target.checked)}
                className="rounded border-obsidian-600 bg-obsidian-950"
              />
              <span>Assume equal variances (Student&apos;s t-test)</span>
            </label>
          )}

          {(testKind === "ttest" || testKind === "wilcoxon" || testKind === "anova") && (
            <div>
              <label className="field-label">Significance Level (α)</label>
              <select
                value={alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
                className="field-select"
              >
                <option value={0.01}>α = 0.01 (99% CI)</option>
                <option value={0.05}>α = 0.05 (95% CI)</option>
                <option value={0.1}>α = 0.10 (90% CI)</option>
              </select>
            </div>
          )}

          {rAvailable ? (
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className="btn-primary w-full py-2.5"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Executing in Native R..." : "Run R Statistical Test"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenRSetup}
              className="btn-secondary w-full border-amber-500/40 text-amber-300 py-2.5"
            >
              Configure Local R Runtime to Execute
            </button>
          )}
        </div>
      </aside>

      {/* Main Results Workspace */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {!result ? (
          <div className="panel p-10 text-center space-y-3">
            <FlaskConical className="w-9 h-9 text-sky-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-100">
              Ready for Native R Statistical Hypothesis Testing
            </h3>
            <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
              Configure your variables and hypothesis parameters on the left, then execute
              directly inside the local R runtime for 100% double-precision test statistics,
              effect sizes, and interactive diagnostic plots.
            </p>
          </div>
        ) : !result.ok || !result.data ? (
          <div className="panel p-6 border-rose-500/40 bg-rose-500/5 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-rose-300">R Execution Error</div>
              <pre className="text-xs font-mono text-rose-200/90 whitespace-pre-wrap">
                {result.error || result.stderr || "Unknown R engine error."}
              </pre>
            </div>
          </div>
        ) : (
          <>
            <TestResultsRenderer testKind={testKind} data={result.data} rVersion={result.rVersion} />
            <RScriptDrawer
              rScript={result.rScript}
              rVersion={result.rVersion}
              durationMs={result.durationMs}
              warnings={result.warnings}
              defaultName={`${testKind}_analysis.R`}
            />
          </>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  badge,
  badgeClass,
}: {
  label: string;
  value: string;
  sub?: string;
  badge?: string;
  badgeClass?: string;
}) {
  return (
    <div className="panel px-4 py-3 space-y-1">
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
        {label}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-lg font-bold text-slate-100 font-mono tabular-nums">
          {value}
        </span>
        {badge && (
          <span
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
              badgeClass ?? "bg-sky-500/15 text-sky-300 border-sky-500/30"
            }`}
          >
            {badge}
          </span>
        )}
      </div>
      {sub && <div className="text-[11px] text-slate-400 font-mono tabular-nums">{sub}</div>}
    </div>
  );
}

function TestResultsRenderer({
  testKind,
  data,
  rVersion,
}: {
  testKind: TestKind;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>;
  rVersion: string | null;
}) {
  if (testKind === "descriptive") {
    const histOpt: echarts.EChartsOption = {
      tooltip: { trigger: "axis", backgroundColor: "#0F172A", borderColor: "#334155" },
      legend: { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 56, right: 24, top: 36, bottom: 42 },
      xAxis: {
        type: "value",
        name: data.column,
        nameLocation: "middle",
        nameGap: 26,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      yAxis: {
        type: "value",
        name: "Density",
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Histogram Density",
          type: "bar",
          barWidth: "85%",
          itemStyle: { color: "rgba(56, 189, 248, 0.35)", borderColor: "#38BDF8" },
          data: (data.histogram.mids as number[]).map((m, i) => [m, data.histogram.density[i]]),
        },
        {
          name: "R Kernel Density (KDE)",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#10B981", width: 2.5 },
          data: (data.kde.x as number[]).map((xv, i) => [xv, data.kde.y[i]]),
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <KpiCard
            label="Mean ± SD"
            value={fmtNum(data.mean, 3)}
            sub={`SD ${fmtNum(data.sd, 3)} | n = ${data.n.toLocaleString()}`}
          />
          <KpiCard
            label="Median (IQR)"
            value={fmtNum(data.median, 3)}
            sub={`IQR ${fmtNum(data.iqr, 3)} | MAD ${fmtNum(data.mad, 3)}`}
          />
          <KpiCard
            label="95% CI of Mean"
            value={`[${fmtNum(data.ci95Lower, 2)}, ${fmtNum(data.ci95Upper, 2)}]`}
            sub={`SEM = ${fmtNum(data.se, 4)}`}
          />
          <KpiCard
            label="Skew / Kurtosis"
            value={fmtFixed(data.skewness, 3)}
            sub={`Excess Kurtosis: ${fmtFixed(data.kurtosis, 3)}`}
          />
          <KpiCard
            label="Shapiro-Wilk p"
            value={fmtPValue(data.shapiro?.pValue)}
            badge={sigStars(data.shapiro?.pValue)}
            badgeClass={sigBadgeClass(data.shapiro?.pValue)}
            sub={data.shapiro ? `W = ${fmtFixed(data.shapiro.statistic, 4)}` : "N/A"}
          />
        </div>

        <EChartPanel
          title={`Distribution & Kernel Density — ${data.column}`}
          subtitle={data.shapiro?.note ?? "Computed with R graphics::hist() and stats::density()"}
          badge={`R ${rVersion}`}
          option={histOpt}
          height={380}
        />

        <div className="panel overflow-hidden">
          <div className="panel-header text-xs font-semibold text-slate-200">
            Exact Quantile Profile
          </div>
          <div className="grid grid-cols-7 divide-x divide-obsidian-800 text-center py-3 text-xs font-mono tabular-nums">
            {[
              ["Min", data.min],
              ["5%", data.p05],
              ["Q1 (25%)", data.q1],
              ["Median", data.median],
              ["Q3 (75%)", data.q3],
              ["95%", data.p95],
              ["Max", data.max],
            ].map(([lbl, val]) => (
              <div key={lbl as string} className="px-2">
                <div className="text-[10px] text-slate-400 mb-1">{lbl as string}</div>
                <div className="text-slate-100 font-semibold">{fmtNum(val as number, 3)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (testKind === "ttest" || testKind === "wilcoxon") {
    const groups = data.groups as Array<{
      name: string;
      boxplot: { n: number; stats: number[]; mean: number; sd: number; iqr: number };
      kde: { x: number[]; y: number[] };
    }>;

    const kdeOption: echarts.EChartsOption = {
      tooltip: { trigger: "axis", backgroundColor: "#0F172A", borderColor: "#334155" },
      legend: { top: 4, textStyle: { color: "#CBD5E1", fontSize: 11 } },
      grid: { left: 56, right: 24, top: 38, bottom: 42 },
      xAxis: {
        type: "value",
        name: data.numericCol,
        nameLocation: "middle",
        nameGap: 26,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      yAxis: {
        type: "value",
        name: "Density",
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: groups.map((g, idx) => ({
        name: `${g.name} (n=${g.boxplot.n})`,
        type: "line",
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2.2, color: CHART_PALETTE[idx] },
        areaStyle: { color: CHART_PALETTE[idx], opacity: 0.16 },
        data: g.kde.x.map((xv, i) => [xv, g.kde.y[i]]),
      })),
    };

    const boxOption: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 60, right: 24, top: 24, bottom: 40 },
      xAxis: {
        type: "category",
        data: groups.map((g) => g.name),
        axisLabel: { color: "#CBD5E1" },
      },
      yAxis: {
        type: "value",
        name: data.numericCol,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Boxplot",
          type: "boxplot",
          itemStyle: {
            color: "rgba(56, 189, 248, 0.22)",
            borderColor: "#38BDF8",
            borderWidth: 1.5,
          },
          data: groups.map((g) => g.boxplot.stats),
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            label={testKind === "ttest" ? "t-Statistic" : "Wilcoxon W"}
            value={fmtFixed(data.statistic, 4)}
            sub={
              testKind === "ttest"
                ? `df = ${fmtFixed(data.df, 2)} | ${data.method}`
                : data.method
            }
          />
          <KpiCard
            label="Exact p-Value"
            value={fmtPValue(data.pValue)}
            badge={sigStars(data.pValue)}
            badgeClass={sigBadgeClass(data.pValue)}
            sub={data.pValue < 0.05 ? "Statistically significant" : "Not significant"}
          />
          <KpiCard
            label={testKind === "ttest" ? "Mean Difference" : "Location Shift"}
            value={fmtFixed(
              testKind === "ttest" ? data.meanDiff : data.locationShift,
              4
            )}
            sub={`${Math.round((data.confLevel ?? 0.95) * 100)}% CI: [${fmtFixed(
              data.confInt?.[0],
              3
            )}, ${fmtFixed(data.confInt?.[1], 3)}]`}
          />
          <KpiCard
            label={testKind === "ttest" ? "Cohen's d (Effect)" : "Rank-Biserial r"}
            value={fmtFixed(
              testKind === "ttest" ? data.cohensD : data.rankBiserial,
              4
            )}
            sub={
              testKind === "ttest"
                ? `Hedges' g = ${fmtFixed(data.hedgesG, 4)}`
                : `Median Δ = ${fmtFixed(data.medianDiff, 4)}`
            }
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <EChartPanel
            title="Group Kernel Density Overlay"
            subtitle="Non-parametric R density() comparison"
            badge={`R ${rVersion}`}
            option={kdeOption}
            height={340}
          />
          <EChartPanel
            title="Five-Number Distribution Boxplot"
            subtitle="Tukey whiskers & quartiles via R boxplot.stats()"
            option={boxOption}
            height={340}
          />
        </div>
      </div>
    );
  }

  if (testKind === "anova") {
    const groups = data.groups as Array<{
      name: string;
      n: number;
      mean: number;
      sd: number;
      ciLower: number;
      ciUpper: number;
      boxplot: { stats: number[] };
    }>;
    const anovaRows = data.anovaTable as Array<{
      source: string;
      df: number;
      sumSq: number;
      meanSq: number;
      fValue: number | null;
      pValue: number | null;
    }>;
    const tukeyRows = data.tukey as Array<{
      comparison: string;
      diff: number;
      lwr: number;
      upr: number;
      pAdj: number;
    }>;

    const boxOpt: echarts.EChartsOption = {
      tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 62, right: 24, top: 24, bottom: 44 },
      xAxis: { type: "category", data: groups.map((g) => g.name), axisLabel: { color: "#CBD5E1" } },
      yAxis: {
        type: "value",
        name: data.numericCol,
        scale: true,
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Distribution",
          type: "boxplot",
          itemStyle: { color: "rgba(16, 185, 129, 0.22)", borderColor: "#10B981" },
          data: groups.map((g) => g.boxplot.stats),
        },
        {
          name: "Group Mean",
          type: "scatter",
          symbol: "diamond",
          symbolSize: 10,
          itemStyle: { color: "#F59E0B" },
          data: groups.map((g) => g.mean),
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label="F-Statistic" value={fmtFixed(data.fStatistic, 4)} sub={`Factor: ${data.groupCol}`} />
          <KpiCard
            label="ANOVA p-Value"
            value={fmtPValue(data.pValue)}
            badge={sigStars(data.pValue)}
            badgeClass={sigBadgeClass(data.pValue)}
          />
          <KpiCard
            label="Effect Size (η²)"
            value={fmtFixed(data.etaSquared, 4)}
            sub={`Omega² (ω²) = ${fmtFixed(data.omegaSquared, 4)}`}
          />
          <KpiCard
            label="Bartlett Homogeneity p"
            value={fmtPValue(data.bartlett?.pValue)}
            sub={data.bartlett ? `K² = ${fmtFixed(data.bartlett.statistic, 3)}` : "N/A"}
          />
        </div>

        <EChartPanel
          title={`Group Distributions & Means — ${data.numericCol} ~ ${data.groupCol}`}
          subtitle="R boxplot.stats() with diamond group mean markers"
          badge={`R ${rVersion}`}
          option={boxOpt}
          height={330}
        />

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* ANOVA Table */}
          <div className="panel overflow-hidden">
            <div className="panel-header text-xs font-semibold text-slate-200">
              ANOVA Decomposition Table
            </div>
            <table className="w-full text-xs">
              <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
                <tr>
                  <th className="px-3 py-2 text-left">Source</th>
                  <th className="px-3 py-2 text-right">df</th>
                  <th className="px-3 py-2 text-right">Sum Sq</th>
                  <th className="px-3 py-2 text-right">Mean Sq</th>
                  <th className="px-3 py-2 text-right">F</th>
                  <th className="px-3 py-2 text-right">Pr(&gt;F)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
                {anovaRows.map((r) => (
                  <tr key={r.source}>
                    <td className="px-3 py-2 font-sans font-medium text-slate-200">{r.source}</td>
                    <td className="px-3 py-2 text-right">{r.df}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(r.sumSq, 3)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(r.meanSq, 3)}</td>
                    <td className="px-3 py-2 text-right">{fmtFixed(r.fValue, 3)}</td>
                    <td className="px-3 py-2 text-right text-sky-300">{fmtPValue(r.pValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tukey HSD Post-Hoc */}
          <div className="panel overflow-hidden">
            <div className="panel-header text-xs font-semibold text-slate-200">
              Tukey HSD Pairwise Post-Hoc Comparisons
            </div>
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 text-left">Pair</th>
                    <th className="px-3 py-2 text-right">Diff</th>
                    <th className="px-3 py-2 text-right">95% CI</th>
                    <th className="px-3 py-2 text-right">p adj</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
                  {tukeyRows.map((t) => (
                    <tr key={t.comparison}>
                      <td className="px-3 py-2 font-sans text-slate-200">{t.comparison}</td>
                      <td className="px-3 py-2 text-right">{fmtFixed(t.diff, 3)}</td>
                      <td className="px-3 py-2 text-right text-slate-400">
                        [{fmtFixed(t.lwr, 2)}, {fmtFixed(t.upr, 2)}]
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] ${sigBadgeClass(
                            t.pAdj
                          )}`}
                        >
                          {fmtPValue(t.pAdj)} {sigStars(t.pAdj)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (testKind === "chisq") {
    const rowLabels = data.rowLabels as string[];
    const colLabels = data.colLabels as string[];
    const stdRes = data.stdResiduals as number[][];
    const observed = data.observed as number[][];

    const heatCells: Array<[number, number, number]> = [];
    let maxAbs = 2;
    for (let i = 0; i < rowLabels.length; i++) {
      for (let j = 0; j < colLabels.length; j++) {
        const v = Number((stdRes[i]?.[j] ?? 0).toFixed(2));
        maxAbs = Math.max(maxAbs, Math.abs(v));
        heatCells.push([j, i, v]);
      }
    }

    const heatOpt: echarts.EChartsOption = {
      tooltip: { position: "top", backgroundColor: "#0F172A", borderColor: "#334155" },
      grid: { left: 110, right: 60, top: 20, bottom: 55 },
      xAxis: { type: "category", data: colLabels, axisLabel: { color: "#CBD5E1" } },
      yAxis: { type: "category", data: rowLabels, axisLabel: { color: "#CBD5E1" } },
      visualMap: {
        min: -maxAbs,
        max: maxAbs,
        orient: "vertical",
        right: 8,
        top: "center",
        inRange: { color: ["#F43F5E", "#1E293B", "#10B981"] },
        textStyle: { color: "#94A3B8", fontSize: 10 },
      },
      series: [
        {
          name: "Std Residual",
          type: "heatmap",
          data: heatCells,
          label: { show: true, color: "#F8FAFC", fontSize: 11 },
        },
      ],
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label="Chi-Square (χ²)" value={fmtFixed(data.statistic, 4)} sub={`df = ${data.df}`} />
          <KpiCard
            label="p-Value"
            value={fmtPValue(data.pValue)}
            badge={sigStars(data.pValue)}
            badgeClass={sigBadgeClass(data.pValue)}
          />
          <KpiCard label="Cramér's V" value={fmtFixed(data.cramersV, 4)} sub="Association strength" />
          <KpiCard label="Total N" value={Number(data.n).toLocaleString()} sub={`${data.rowCol} × ${data.colCol}`} />
        </div>

        <EChartPanel
          title="Standardized Pearson Residuals Heatmap"
          subtitle="Values |z| > 1.96 highlight cells driving significant dependence"
          badge={`R ${rVersion}`}
          option={heatOpt}
          height={340}
        />

        <div className="panel overflow-hidden">
          <div className="panel-header text-xs font-semibold text-slate-200">
            Observed Contingency Table ({data.rowCol} × {data.colCol})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-obsidian-850 text-slate-400 border-b border-obsidian-700">
                <tr>
                  <th className="px-3 py-2 text-left">{data.rowCol}</th>
                  {colLabels.map((c) => (
                    <th key={c} className="px-3 py-2 text-right">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800 font-mono tabular-nums">
                {rowLabels.map((r, i) => (
                  <tr key={r}>
                    <td className="px-3 py-2 font-sans font-medium text-slate-200">{r}</td>
                    {colLabels.map((c, j) => (
                      <td key={c} className="px-3 py-2 text-right">
                        {observed[i]?.[j]?.toLocaleString() ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Normality & Q-Q Diagnostics
  const qq = data.qq as {
    theoretical: number[];
    sample: number[];
    line: number[];
    lower95: number[];
    upper95: number[];
  };
  const qqOpt: echarts.EChartsOption = {
    tooltip: { trigger: "item", backgroundColor: "#0F172A", borderColor: "#334155" },
    legend: { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } },
    grid: { left: 60, right: 24, top: 36, bottom: 44 },
    xAxis: {
      type: "value",
      name: "Theoretical Normal Quantiles",
      nameLocation: "middle",
      nameGap: 26,
      scale: true,
      splitLine: { lineStyle: { color: "#1E293B" } },
    },
    yAxis: {
      type: "value",
      name: `Sample Quantiles (${data.column})`,
      scale: true,
      splitLine: { lineStyle: { color: "#1E293B" } },
    },
    series: [
      {
        name: "Sample Quantiles",
        type: "scatter",
        large: true,
        symbolSize: 4.5,
        itemStyle: { color: "#38BDF8", opacity: 0.72 },
        data: qq.theoretical.map((t, i) => [t, qq.sample[i]]),
      },
      {
        name: "Reference Q-Q Line",
        type: "line",
        showSymbol: false,
        lineStyle: { color: "#F43F5E", width: 2 },
        data: qq.theoretical.map((t, i) => [t, qq.line[i]]),
      },
      {
        name: "95% Upper Band",
        type: "line",
        showSymbol: false,
        lineStyle: { color: "#94A3B8", width: 1, type: "dashed" },
        data: qq.theoretical.map((t, i) => [t, qq.upper95[i]]),
      },
      {
        name: "95% Lower Band",
        type: "line",
        showSymbol: false,
        lineStyle: { color: "#94A3B8", width: 1, type: "dashed" },
        data: qq.theoretical.map((t, i) => [t, qq.lower95[i]]),
      },
    ],
  };

  const fitOpt: echarts.EChartsOption = {
    tooltip: { trigger: "axis", backgroundColor: "#0F172A", borderColor: "#334155" },
    legend: { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } },
    grid: { left: 56, right: 24, top: 36, bottom: 44 },
    xAxis: { type: "value", name: data.column, scale: true, splitLine: { lineStyle: { color: "#1E293B" } } },
    yAxis: { type: "value", name: "Density", splitLine: { lineStyle: { color: "#1E293B" } } },
    series: [
      {
        name: "Empirical KDE",
        type: "line",
        smooth: true,
        showSymbol: false,
        lineStyle: { color: "#38BDF8", width: 2.2 },
        areaStyle: { color: "#38BDF8", opacity: 0.14 },
        data: (data.kde.x as number[]).map((x, i) => [x, data.kde.y[i]]),
      },
      {
        name: "Theoretical Normal PDF",
        type: "line",
        smooth: true,
        showSymbol: false,
        lineStyle: { color: "#F59E0B", width: 2, type: "dashed" },
        data: (data.normalCurve.x as number[]).map((x, i) => [x, data.normalCurve.y[i]]),
      },
    ],
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Shapiro-Wilk W"
          value={fmtFixed(data.shapiro?.statistic, 4)}
          badge={sigStars(data.shapiro?.pValue)}
          badgeClass={sigBadgeClass(data.shapiro?.pValue)}
          sub={`p = ${fmtPValue(data.shapiro?.pValue)}`}
        />
        <KpiCard
          label="Anderson-Darling A²"
          value={fmtFixed(data.andersonDarling?.statistic, 4)}
          badge={sigStars(data.andersonDarling?.pValue)}
          badgeClass={sigBadgeClass(data.andersonDarling?.pValue)}
          sub={`p = ${fmtPValue(data.andersonDarling?.pValue)} (Stephens)`}
        />
        <KpiCard label="Skewness (G1)" value={fmtFixed(data.skewness, 4)} sub="Normal = 0.0000" />
        <KpiCard label="Excess Kurtosis (G2)" value={fmtFixed(data.kurtosis, 4)} sub="Normal = 0.0000" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <EChartPanel
          title="Normal Q-Q Plot with 95% Confidence Envelope"
          subtitle={data.shapiro?.note ?? "Exact R stats::qqnorm() theoretical quantiles"}
          badge={`R ${rVersion}`}
          option={qqOpt}
          height={360}
        />
        <EChartPanel
          title="Empirical Density vs Theoretical Gaussian"
          subtitle="Kernel density vs N(μ, σ²) reference curve"
          option={fitOpt}
          height={360}
        />
      </div>
    </div>
  );
}
