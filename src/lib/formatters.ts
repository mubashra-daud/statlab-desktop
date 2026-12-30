import type { SampleDatasetInfo } from "@shared/types";

export const CHART_PALETTE = [
  "#38BDF8", // Sky cyan
  "#10B981", // Emerald
  "#F59E0B", // Amber
  "#A78BFA", // Violet
  "#F43F5E", // Rose
  "#2DD4BF", // Teal
  "#FB923C", // Orange
  "#818CF8", // Indigo
];

export const SAMPLE_DATASETS: SampleDatasetInfo[] = [
  {
    id: "clinical_trial",
    title: "Phase III Clinical Trial",
    subtitle: "Randomized 3-arm systolic BP trial with CRP biomarkers & binary responder outcome",
    rows: 2500,
    cols: 11,
    tags: ["ANOVA", "t-Test", "Logistic GLM", "Linear OLS"],
  },
  {
    id: "market_telemetry",
    title: "Quantitative Market Telemetry (50K)",
    subtitle: "50,000-row high-density equity factor telemetry across 5 sectors & volatility regimes",
    rows: 50000,
    cols: 11,
    tags: ["Large Dataset", "50K Points", "PCA", "OLS"],
  },
  {
    id: "ecological_morphometrics",
    title: "Ecological Morphometrics",
    subtitle: "Multivariate species morphology measurements across 3 islands & metabolic rates",
    rows: 1200,
    cols: 9,
    tags: ["PCA Biplot", "Correlation", "Normality Q-Q"],
  },
];

export function fmtNum(val: number | null | undefined, digits = 4): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "-";
  const abs = Math.abs(val);
  if (abs !== 0 && (abs < 0.0001 || abs >= 1e7)) {
    return val.toExponential(digits > 3 ? 3 : digits);
  }
  return val.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

export function fmtFixed(val: number | null | undefined, digits = 4): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "-";
  return val.toFixed(digits);
}

export function fmtPValue(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return "-";
  if (p < 0.0001) return "< 0.0001";
  return p.toFixed(4);
}

export function sigStars(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return "";
  if (p < 0.001) return "***";
  if (p < 0.01) return "**";
  if (p < 0.05) return "*";
  if (p < 0.1) return ".";
  return "ns";
}

export function sigBadgeClass(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) {
    return "bg-slate-800 text-slate-400 border-slate-700";
  }
  if (p < 0.001) return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  if (p < 0.01) return "bg-sky-500/15 text-sky-300 border-sky-500/40";
  if (p < 0.05) return "bg-amber-500/15 text-amber-300 border-amber-500/40";
  return "bg-slate-800/80 text-slate-400 border-slate-700";
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function escapeHtml(input: string | number | null | undefined): string {
  const s = String(input ?? "");
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
