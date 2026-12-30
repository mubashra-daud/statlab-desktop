import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import type { RAnalysisRequest, RAnalysisResponse, RStatus } from "../src/shared/types";

interface SavedConfig {
  customRPath?: string | null;
}

export class RBridge {
  private customRPath: string | null = null;
  private configPath: string;
  private engineScriptPath: string;

  constructor(userDataDir: string, engineDir: string) {
    this.configPath = path.join(userDataDir, "statlab-config.json");
    this.engineScriptPath = path.join(engineDir, "statlab_engine.R");
    this.loadConfig();
  }

  private loadConfig(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, "utf-8");
        const parsed = JSON.parse(raw) as SavedConfig;
        if (parsed.customRPath && fs.existsSync(parsed.customRPath)) {
          this.customRPath = parsed.customRPath;
        }
      }
    } catch {
      // ignore corrupted config
    }
  }

  private saveConfig(): void {
    try {
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      fs.writeFileSync(
        this.configPath,
        JSON.stringify({ customRPath: this.customRPath }, null, 2),
        "utf-8"
      );
    } catch {
      // ignore write error
    }
  }

  public setCustomRPath(rscriptPath: string | null): void {
    this.customRPath = rscriptPath && rscriptPath.trim() ? rscriptPath.trim() : null;
    this.saveConfig();
  }

  private getCandidatePaths(): string[] {
    const candidates: string[] = [];
    if (this.customRPath) {
      candidates.push(this.customRPath);
    }
    if (process.env.RSCRIPT_PATH) {
      candidates.push(process.env.RSCRIPT_PATH);
    }

    if (process.platform === "win32") {
      const roots = [
        path.join(process.env.ProgramFiles || "C:\\Program Files", "R"),
        path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "R"),
        path.join(process.env.LOCALAPPDATA || "", "Programs", "R"),
      ];
      for (const root of roots) {
        try {
          if (root && fs.existsSync(root)) {
            const dirs = fs
              .readdirSync(root)
              .filter((d) => d.startsWith("R-"))
              .sort()
              .reverse();
            for (const d of dirs) {
              candidates.push(path.join(root, d, "bin", "x64", "Rscript.exe"));
              candidates.push(path.join(root, d, "bin", "Rscript.exe"));
            }
          }
        } catch {
          // ignore inaccessible paths
        }
      }
      candidates.push("Rscript.exe");
    } else if (process.platform === "darwin") {
      candidates.push(
        "/Library/Frameworks/R.framework/Resources/bin/Rscript",
        "/opt/homebrew/bin/Rscript",
        "/usr/local/bin/Rscript",
        "Rscript"
      );
    } else {
      candidates.push("/usr/bin/Rscript", "/usr/local/bin/Rscript", "Rscript");
    }

    candidates.push("Rscript");
    return Array.from(new Set(candidates));
  }

  private probeExecutable(execPath: string): Promise<RStatus | null> {
    return new Promise((resolve) => {
      const isBareCommand = !execPath.includes(path.sep) && !execPath.includes("/");
      if (!isBareCommand && !fs.existsSync(execPath)) {
        resolve(null);
        return;
      }

      const expr =
        "cat(paste(R.version$major, R.version$minor, sep='.'), '|', requireNamespace('data.table', quietly=TRUE), '|', requireNamespace('jsonlite', quietly=TRUE), sep='')";
      const proc = spawn(execPath, ["--vanilla", "-e", expr], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          proc.kill();
          resolve(null);
        }
      }, 6000);

      proc.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf-8");
      });

      proc.on("error", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });

      proc.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          resolve(null);
          return;
        }
        const parts = stdout.trim().split("|");
        if (parts.length < 3 || !parts[0]) {
          resolve(null);
          return;
        }
        resolve({
          available: true,
          rscriptPath: execPath,
          version: parts[0].trim(),
          packages: {
            dataTable: parts[1].trim().toUpperCase() === "TRUE",
            jsonlite: parts[2].trim().toUpperCase() === "TRUE",
          },
        });
      });
    });
  }

  public async detectR(): Promise<RStatus> {
    const candidates = this.getCandidatePaths();
    for (const candidate of candidates) {
      const status = await this.probeExecutable(candidate);
      if (status) {
        return status;
      }
    }
    return {
      available: false,
      rscriptPath: this.customRPath,
      version: null,
      packages: { dataTable: false, jsonlite: false },
      error:
        "Rscript runtime not found. Install R (CRAN) or point StatLab to your Rscript executable in Settings.",
    };
  }

  public async runAnalysis(req: RAnalysisRequest): Promise<RAnalysisResponse> {
    const t0 = Date.now();
    const status = await this.detectR();
    if (!status.available || !status.rscriptPath) {
      return {
        ok: false,
        analysis: req.analysis,
        durationMs: Date.now() - t0,
        rVersion: null,
        rScript: "",
        error:
          status.error ||
          "R runtime is required for 100% R-precision computation. Configure Rscript in Settings.",
      };
    }

    if (!fs.existsSync(this.engineScriptPath)) {
      return {
        ok: false,
        analysis: req.analysis,
        durationMs: Date.now() - t0,
        rVersion: status.version,
        rScript: "",
        error: `R statistical engine script not found at: ${this.engineScriptPath}`,
      };
    }

    const jobId = crypto.randomUUID();
    const reqFile = path.join(os.tmpdir(), `statlab-req-${jobId}.json`);
    const resFile = path.join(os.tmpdir(), `statlab-res-${jobId}.json`);

    try {
      fs.writeFileSync(reqFile, JSON.stringify(req), "utf-8");

      const execResult = await new Promise<{ code: number | null; stderr: string }>((resolve) => {
        const proc = spawn(
          status.rscriptPath!,
          ["--vanilla", this.engineScriptPath, reqFile, resFile],
          {
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
          }
        );

        let stderr = "";
        let done = false;
        const timeout = setTimeout(() => {
          if (!done) {
            done = true;
            proc.kill();
            resolve({ code: -1, stderr: "R analysis timed out after 120 seconds." });
          }
        }, 120000);

        proc.stderr.on("data", (d: Buffer) => {
          stderr += d.toString("utf-8");
        });

        proc.on("error", (err) => {
          if (!done) {
            done = true;
            clearTimeout(timeout);
            resolve({ code: -1, stderr: err.message });
          }
        });

        proc.on("close", (code) => {
          if (!done) {
            done = true;
            clearTimeout(timeout);
            resolve({ code, stderr });
          }
        });
      });

      if (fs.existsSync(resFile)) {
        const rawJson = fs.readFileSync(resFile, "utf-8");
        const parsed = JSON.parse(rawJson) as RAnalysisResponse;
        if (execResult.stderr.trim()) {
          parsed.stderr = execResult.stderr.trim();
        }
        return parsed;
      }

      return {
        ok: false,
        analysis: req.analysis,
        durationMs: Date.now() - t0,
        rVersion: status.version,
        rScript: "",
        error:
          execResult.stderr.trim() ||
          `Rscript exited with code ${execResult.code} without producing output.`,
        stderr: execResult.stderr.trim(),
      };
    } catch (err) {
      return {
        ok: false,
        analysis: req.analysis,
        durationMs: Date.now() - t0,
        rVersion: status.version,
        rScript: "",
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      try {
        if (fs.existsSync(reqFile)) fs.unlinkSync(reqFile);
      } catch {
        // ignore cleanup error
      }
      try {
        if (fs.existsSync(resFile)) fs.unlinkSync(resFile);
      } catch {
        // ignore cleanup error
      }
    }
  }
}
