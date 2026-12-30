export type ColumnType = "numeric" | "categorical" | "boolean";

export interface ColumnMeta {
  name: string;
  type: ColumnType;
  missingCount: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  mean?: number;
  sd?: number;
  sampleValues: string[];
}

export type DataRow = Record<string, string | number | null>;

export interface DatasetSummary {
  id: string;
  name: string;
  filePath: string;
  rowCount: number;
  colCount: number;
  fileSizeBytes: number;
  columns: ColumnMeta[];
  loadedAt: string;
}

export interface RowsPageRequest {
  filePath: string;
  offset: number;
  limit: number;
  search?: string;
  sortCol?: string;
  sortDir?: "asc" | "desc";
}

export interface RowsPageResponse {
  rows: DataRow[];
  totalFiltered: number;
  totalRows: number;
}

export interface PlotDataRequest {
  filePath: string;
  xCol: string;
  yCol?: string;
  groupCol?: string;
  maxPoints?: number;
}

export interface PlotDataResponse {
  xValues: number[];
  yValues?: number[];
  groups?: string[];
  uniqueGroups: string[];
  totalRows: number;
  renderedRows: number;
  sampled: boolean;
}

export interface RStatus {
  available: boolean;
  rscriptPath: string | null;
  version: string | null;
  packages: {
    dataTable: boolean;
    jsonlite: boolean;
  };
  error?: string;
}

export type RAnalysisType =
  | "descriptive"
  | "ttest"
  | "wilcoxon"
  | "anova"
  | "chisq"
  | "normality"
  | "correlation"
  | "lm"
  | "glm_logistic"
  | "pca"
  | "custom_r";

export interface RAnalysisRequest {
  analysis: RAnalysisType;
  filePath: string;
  params: Record<string, unknown>;
}

export interface RAnalysisResponse<T = Record<string, unknown>> {
  ok: boolean;
  analysis: RAnalysisType;
  durationMs: number;
  rVersion: string | null;
  rScript: string;
  data?: T;
  warnings?: string[];
  error?: string;
  stderr?: string;
}

export type SampleDatasetId =
  | "clinical_trial"
  | "market_telemetry"
  | "ecological_morphometrics";

export interface SampleDatasetInfo {
  id: SampleDatasetId;
  title: string;
  subtitle: string;
  rows: number;
  cols: number;
  tags: string[];
}

export interface StatLabAPI {
  getRStatus: () => Promise<RStatus>;
  setCustomRPath: (rscriptPath: string | null) => Promise<RStatus>;
  browseRExecutable: () => Promise<string | null>;
  openCsvDialog: () => Promise<DatasetSummary | null>;
  loadCsvPath: (filePath: string) => Promise<DatasetSummary>;
  loadSampleDataset: (id: SampleDatasetId) => Promise<DatasetSummary>;
  getRowsPage: (req: RowsPageRequest) => Promise<RowsPageResponse>;
  getPlotData: (req: PlotDataRequest) => Promise<PlotDataResponse>;
  runRAnalysis: <T = Record<string, unknown>>(
    req: RAnalysisRequest
  ) => Promise<RAnalysisResponse<T>>;
  saveTextFile: (options: {
    defaultName: string;
    content: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<string | null>;
}

declare global {
  interface Window {
    statlab?: StatLabAPI;
  }
}
