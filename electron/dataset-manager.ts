import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type {
  ColumnMeta,
  ColumnType,
  DataRow,
  DatasetSummary,
  PlotDataRequest,
  PlotDataResponse,
  RowsPageRequest,
  RowsPageResponse,
  SampleDatasetId,
} from "../src/shared/types";

interface CachedQuery {
  search: string;
  sortCol: string;
  sortDir: "asc" | "desc";
  indices: number[];
}

interface CachedDataset {
  summary: DatasetSummary;
  headers: string[];
  columnsData: Record<string, Array<string | number | null>>;
  rowCount: number;
  mtimeMs: number;
  fileSizeBytes: number;
  lastQuery?: CachedQuery;
}

// Deterministic PRNG (Mulberry32) for reproducible built-in datasets
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * RFC 4180 compliant delimited text parser that properly preserves
 * embedded newlines and escaped quotes ("") inside quoted fields.
 */
function detectDelimiter(content: string): string {
  let commas = 0;
  let tabs = 0;
  let inQuotes = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === "\n" || ch === "\r") break;
      if (ch === ",") commas++;
      else if (ch === "\t") tabs++;
    }
  }
  return tabs > commas ? "\t" : ",";
}

export function parseDelimitedRecords(content: string): string[][] {
  const clean = content.startsWith("\uFEFF") ? content.slice(1) : content;
  const delimiter = detectDelimiter(clean);
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const n = clean.length;

  for (let i = 0; i < n; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < n && clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < n && clean[i + 1] === "\n") {
        i++;
      }
      row.push(field.trim());
      field = "";
      if (row.length > 1 || (row.length === 1 && row[0] !== "")) {
        records.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field.trim());
    if (row.length > 1 || (row.length === 1 && row[0] !== "")) {
      records.push(row);
    }
  }
  return records;
}

export class DatasetManager {
  private cache = new Map<string, CachedDataset>();
  private samplesDir: string;

  constructor(userDataDir: string) {
    this.samplesDir = path.join(userDataDir, "samples");
    fs.mkdirSync(this.samplesDir, { recursive: true });
  }

  public async loadCsv(filePath: string): Promise<DatasetSummary> {
    const stat = await fs.promises.stat(filePath);
    const content = await fs.promises.readFile(filePath, "utf-8");
    const records = parseDelimitedRecords(content);
    if (records.length < 2) {
      throw new Error("CSV file must contain a header row and at least one data row.");
    }

    const seenHeaders = new Map<string, number>();
    const headers = records[0].map((h, i) => {
      const base = h ? h : `Column_${i + 1}`;
      const count = seenHeaders.get(base) ?? 0;
      seenHeaders.set(base, count + 1);
      return count === 0 ? base : `${base}_${count + 1}`;
    });

    const rowCount = records.length - 1;
    const rawCols: string[][] = headers.map(() => new Array<string>(rowCount));

    for (let r = 0; r < rowCount; r++) {
      const cells = records[r + 1];
      for (let c = 0; c < headers.length; c++) {
        rawCols[c][r] = c < cells.length ? cells[c] : "";
      }
    }

    const columnsData: Record<string, Array<string | number | null>> = {};
    const columnsMeta: ColumnMeta[] = [];

    for (let c = 0; c < headers.length; c++) {
      const name = headers[c];
      const values = rawCols[c];
      let missingCount = 0;
      let numericValid = 0;
      let nonEmptyCount = 0;
      let boolValid = 0;
      const uniqueSet = new Set<string>();
      let uniqueCapped = false;
      const samples: string[] = [];

      for (let r = 0; r < rowCount; r++) {
        const v = values[r];
        if (!v || v === "NA" || v === "NaN" || v === "null" || v === "NULL") {
          missingCount++;
          continue;
        }
        nonEmptyCount++;
        if (uniqueSet.size < 2000) {
          uniqueSet.add(v);
        } else if (!uniqueSet.has(v)) {
          uniqueCapped = true;
        }
        if (samples.length < 5 && !samples.includes(v)) samples.push(v);

        const lower = v.toLowerCase();
        if (lower === "true" || lower === "false") {
          boolValid++;
        }
        const num = Number(v);
        if (!Number.isNaN(num) && Number.isFinite(num)) {
          numericValid++;
        }
      }

      let colType: ColumnType = "categorical";
      if (nonEmptyCount > 0 && numericValid / nonEmptyCount >= 0.92) {
        colType = "numeric";
      } else if (nonEmptyCount > 0 && boolValid === nonEmptyCount) {
        colType = "boolean";
      }

      const typedArr = new Array<string | number | null>(rowCount);
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      let count = 0;

      if (colType === "numeric") {
        for (let r = 0; r < rowCount; r++) {
          const v = values[r];
          if (!v || v === "NA" || v === "NaN" || v === "null" || v === "NULL") {
            typedArr[r] = null;
            continue;
          }
          const num = Number(v);
          if (Number.isFinite(num)) {
            typedArr[r] = num;
            if (num < min) min = num;
            if (num > max) max = num;
            sum += num;
            count++;
          } else {
            typedArr[r] = null;
          }
        }
      } else {
        for (let r = 0; r < rowCount; r++) {
          const v = values[r];
          if (!v || v === "NA" || v === "NaN" || v === "null" || v === "NULL") {
            typedArr[r] = null;
          } else {
            typedArr[r] = v;
          }
        }
      }

      let mean: number | undefined;
      let sd: number | undefined;
      if (colType === "numeric" && count > 0) {
        mean = sum / count;
        if (count > 1) {
          let sq = 0;
          for (let r = 0; r < rowCount; r++) {
            const val = typedArr[r];
            if (typeof val === "number") {
              const d = val - mean;
              sq += d * d;
            }
          }
          sd = Math.sqrt(sq / (count - 1));
        }
      }

      const levels =
        !uniqueCapped && uniqueSet.size <= 50
          ? Array.from(uniqueSet).sort((a, b) => a.localeCompare(b))
          : undefined;

      columnsData[name] = typedArr;
      columnsMeta.push({
        name,
        type: colType,
        missingCount,
        uniqueCount: uniqueSet.size,
        uniqueCapped,
        min: colType === "numeric" && count > 0 ? min : undefined,
        max: colType === "numeric" && count > 0 ? max : undefined,
        mean,
        sd,
        sampleValues: samples,
        levels,
      });
    }

    const summary: DatasetSummary = {
      id: crypto.createHash("sha256").update(filePath).digest("hex").slice(0, 12),
      name: path.basename(filePath),
      filePath,
      rowCount,
      colCount: headers.length,
      fileSizeBytes: stat.size,
      columns: columnsMeta,
      loadedAt: new Date().toISOString(),
    };

    // Keep cache bounded to 3 active datasets to save RAM
    if (this.cache.size >= 3 && !this.cache.has(filePath)) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }

    this.cache.set(filePath, {
      summary,
      headers,
      columnsData,
      rowCount,
      mtimeMs: stat.mtimeMs,
      fileSizeBytes: stat.size,
    });

    return summary;
  }

  private async getOrLoad(filePath: string): Promise<CachedDataset> {
    const existing = this.cache.get(filePath);
    if (existing) {
      try {
        const st = await fs.promises.stat(filePath);
        if (st.mtimeMs === existing.mtimeMs && st.size === existing.fileSizeBytes) {
          return existing;
        }
      } catch {
        // file removed or inaccessible -> reload will throw clear error
      }
    }
    await this.loadCsv(filePath);
    return this.cache.get(filePath)!;
  }

  public async getRowsPage(req: RowsPageRequest): Promise<RowsPageResponse> {
    const ds = await this.getOrLoad(req.filePath);
    const { headers, columnsData, rowCount } = ds;
    const search = req.search ? req.search.trim().toLowerCase() : "";
    const sortCol = req.sortCol && columnsData[req.sortCol] ? req.sortCol : "";
    const sortDir = req.sortDir === "desc" ? "desc" : "asc";

    let indices: number[];
    if (
      ds.lastQuery &&
      ds.lastQuery.search === search &&
      ds.lastQuery.sortCol === sortCol &&
      ds.lastQuery.sortDir === sortDir
    ) {
      indices = ds.lastQuery.indices;
    } else {
      if (!search) {
        indices = new Array<number>(rowCount);
        for (let i = 0; i < rowCount; i++) indices[i] = i;
      } else {
        indices = [];
        for (let i = 0; i < rowCount; i++) {
          for (let c = 0; c < headers.length; c++) {
            const v = columnsData[headers[c]][i];
            if (v !== null && String(v).toLowerCase().includes(search)) {
              indices.push(i);
              break;
            }
          }
        }
      }

      if (sortCol) {
        const colArr = columnsData[sortCol];
        const dir = sortDir === "desc" ? -1 : 1;
        indices.sort((a, b) => {
          const va = colArr[a];
          const vb = colArr[b];
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
          if (typeof va === "number" && typeof vb === "number") {
            return (va - vb) * dir;
          }
          return String(va).localeCompare(String(vb)) * dir;
        });
      }

      ds.lastQuery = { search, sortCol, sortDir, indices };
    }

    const totalFiltered = indices.length;
    const start = Math.max(0, req.offset);
    const end = Math.min(totalFiltered, start + Math.max(1, Math.min(1000, req.limit)));
    const rows: DataRow[] = [];

    for (let idx = start; idx < end; idx++) {
      const r = indices[idx];
      const rowObj: DataRow = { __rowIndex: r + 1 };
      for (let c = 0; c < headers.length; c++) {
        const h = headers[c];
        rowObj[h] = columnsData[h][r];
      }
      rows.push(rowObj);
    }

    return {
      rows,
      totalFiltered,
      totalRows: rowCount,
    };
  }

  public async getPlotData(req: PlotDataRequest): Promise<PlotDataResponse> {
    const ds = await this.getOrLoad(req.filePath);
    const xArr = ds.columnsData[req.xCol];
    if (!xArr) throw new Error(`Column '${req.xCol}' not found.`);
    const yArr = req.yCol ? ds.columnsData[req.yCol] : undefined;
    const gArr = req.groupCol ? ds.columnsData[req.groupCol] : undefined;

    const maxPoints = Math.max(100, Math.min(200000, req.maxPoints ?? 50000));
    const validIdx: number[] = [];

    for (let i = 0; i < ds.rowCount; i++) {
      const xv = xArr[i];
      if (typeof xv !== "number" || !Number.isFinite(xv)) continue;
      if (yArr) {
        const yv = yArr[i];
        if (typeof yv !== "number" || !Number.isFinite(yv)) continue;
      }
      validIdx.push(i);
    }

    const sampled = validIdx.length > maxPoints;
    const chosen: number[] = [];
    if (sampled) {
      const step = validIdx.length / maxPoints;
      for (let k = 0; k < maxPoints; k++) {
        chosen.push(validIdx[Math.floor(k * step)]);
      }
    } else {
      for (let k = 0; k < validIdx.length; k++) chosen.push(validIdx[k]);
    }

    const xValues = new Array<number>(chosen.length);
    const yValues = yArr ? new Array<number>(chosen.length) : undefined;
    const groups = gArr ? new Array<string>(chosen.length) : undefined;
    const groupSet = new Set<string>();

    for (let k = 0; k < chosen.length; k++) {
      const i = chosen[k];
      xValues[k] = xArr[i] as number;
      if (yValues && yArr) yValues[k] = yArr[i] as number;
      if (groups && gArr) {
        const gv = gArr[i] === null ? "Missing" : String(gArr[i]);
        groups[k] = gv;
        groupSet.add(gv);
      }
    }

    return {
      xValues,
      yValues,
      groups,
      uniqueGroups: Array.from(groupSet).sort(),
      totalRows: validIdx.length,
      renderedRows: chosen.length,
      sampled,
    };
  }

  public async generateSampleDataset(id: SampleDatasetId): Promise<DatasetSummary> {
    const filePath = path.join(this.samplesDir, `${id}.csv`);
    if (!fs.existsSync(filePath)) {
      if (id === "clinical_trial") {
        await this.writeClinicalTrialCsv(filePath);
      } else if (id === "market_telemetry") {
        await this.writeMarketTelemetryCsv(filePath);
      } else {
        await this.writeEcologicalCsv(filePath);
      }
    }
    return this.loadCsv(filePath);
  }

  private async writeClinicalTrialCsv(filePath: string): Promise<void> {
    const rng = mulberry32(202601);
    const arms = ["Placebo", "Dose_10mg", "Dose_25mg"];
    const sites = ["Boston", "Zurich", "Toronto", "Munich"];
    const lines: string[] = [
      "patient_id,treatment_arm,site,age,bmi,baseline_sbp,followup_sbp,sbp_reduction,biomarker_crp,adherence_pct,responder",
    ];
    for (let i = 1; i <= 2500; i++) {
      const arm = arms[i % 3];
      const site = sites[Math.floor(rng() * sites.length)];
      const age = +(42 + rng() * 34 + randNormal(rng) * 3).toFixed(1);
      const bmi = +(25.5 + randNormal(rng) * 4.2).toFixed(1);
      const baseline = +(138 + (age - 55) * 0.35 + (bmi - 26) * 0.9 + randNormal(rng) * 8.5).toFixed(1);
      const effect = arm === "Placebo" ? 2.4 : arm === "Dose_10mg" ? 9.8 : 16.4;
      const adherence = Math.min(100, Math.max(55, +(88 + randNormal(rng) * 8).toFixed(1)));
      const crp = Math.max(0.2, +(3.8 - effect * 0.09 + (bmi - 25) * 0.14 + randNormal(rng) * 1.1).toFixed(2));
      const reduction = +(
        effect * (adherence / 90) +
        (baseline - 140) * 0.18 -
        (bmi - 26) * 0.25 +
        randNormal(rng) * 5.6
      ).toFixed(2);
      const followup = +(baseline - reduction).toFixed(2);
      const logit = -1.6 + 0.16 * reduction - 0.18 * crp + 0.02 * (adherence - 85);
      const prob = 1 / (1 + Math.exp(-logit));
      const responder = rng() < prob ? 1 : 0;
      lines.push(
        `PT${String(i).padStart(4, "0")},${arm},${site},${age},${bmi},${baseline},${followup},${reduction},${crp},${adherence},${responder}`
      );
    }
    await fs.promises.writeFile(filePath, lines.join("\n"), "utf-8");
  }

  private async writeMarketTelemetryCsv(filePath: string): Promise<void> {
    const rng = mulberry32(990042);
    const sectors = ["Technology", "Healthcare", "Energy", "Financials", "Industrials"];
    const regimes = ["LowVol", "Normal", "Stress"];
    const lines: string[] = [
      "obs_id,sector,regime,log_volume,volatility_ann,momentum_score,spread_bps,order_imbalance,alpha_bps,return_pct,outperformed",
    ];
    for (let i = 1; i <= 50000; i++) {
      const sector = sectors[i % sectors.length];
      const rPick = rng();
      const regime = rPick < 0.25 ? regimes[0] : rPick < 0.8 ? regimes[1] : regimes[2];
      const regVolBoost = regime === "LowVol" ? -4.5 : regime === "Stress" ? 11.2 : 0;
      const secAlpha =
        sector === "Technology"
          ? 2.8
          : sector === "Healthcare"
          ? 1.4
          : sector === "Energy"
          ? -0.8
          : sector === "Financials"
          ? 0.6
          : 0.2;
      const logVol = +(11.5 + randNormal(rng) * 1.15).toFixed(3);
      const vol = Math.max(4.5, +(18.5 + regVolBoost + randNormal(rng) * 3.8).toFixed(3));
      const momentum = +(randNormal(rng) * 1.25 + (sector === "Technology" ? 0.25 : 0)).toFixed(3);
      const imbalance = +(randNormal(rng) * 0.45).toFixed(3);
      const spread = Math.max(
        0.5,
        +(4.2 + vol * 0.24 - (logVol - 11.5) * 1.15 + randNormal(rng) * 1.2).toFixed(3)
      );
      const alpha = +(
        secAlpha +
        momentum * 3.4 +
        imbalance * 4.8 -
        spread * 0.35 +
        randNormal(rng) * 4.2
      ).toFixed(3);
      const ret = +(0.04 * alpha + randNormal(rng) * (vol / 16)).toFixed(4);
      const outperformed = ret > 0 ? 1 : 0;
      lines.push(
        `${i},${sector},${regime},${logVol},${vol},${momentum},${spread},${imbalance},${alpha},${ret},${outperformed}`
      );
    }
    await fs.promises.writeFile(filePath, lines.join("\n"), "utf-8");
  }

  private async writeEcologicalCsv(filePath: string): Promise<void> {
    const rng = mulberry32(44112);
    const specs = [
      { name: "Adelie", island: "Torgersen", bl: 38.8, bd: 18.3, fl: 190, bm: 3700 },
      { name: "Chinstrap", island: "Dream", bl: 48.8, bd: 18.4, fl: 196, bm: 3740 },
      { name: "Gentoo", island: "Biscoe", bl: 47.5, bd: 15.0, fl: 217, bm: 5080 },
    ];
    const lines: string[] = [
      "specimen_id,species,island,sex,bill_length_mm,bill_depth_mm,flipper_length_mm,body_mass_g,metabolic_rate_w",
    ];
    for (let i = 1; i <= 1200; i++) {
      const sp = specs[i % 3];
      const sex = rng() < 0.5 ? "Male" : "Female";
      const sexShift = sex === "Male" ? 1 : -1;
      const bl = +(sp.bl + sexShift * 1.8 + randNormal(rng) * 2.6).toFixed(2);
      const bd = +(sp.bd + sexShift * 0.7 + randNormal(rng) * 1.1).toFixed(2);
      const fl = +(sp.fl + sexShift * 3.5 + (bl - sp.bl) * 1.1 + randNormal(rng) * 6.2).toFixed(1);
      const bm = +(sp.bm + sexShift * 290 + (fl - sp.fl) * 32 + randNormal(rng) * 260).toFixed(0);
      const mr = +(12.5 + 0.0042 * bm + 0.08 * fl + randNormal(rng) * 1.35).toFixed(2);
      lines.push(
        `EC${String(i).padStart(4, "0")},${sp.name},${sp.island},${sex},${bl},${bd},${fl},${bm},${mr}`
      );
    }
    await fs.promises.writeFile(filePath, lines.join("\n"), "utf-8");
  }
}
