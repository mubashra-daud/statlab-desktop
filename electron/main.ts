import { app, BrowserWindow, dialog, ipcMain, net, protocol, session } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { RBridge } from "./r-bridge";
import { DatasetManager } from "./dataset-manager";
import type {
  PlotDataRequest,
  RAnalysisRequest,
  RowsPageRequest,
  SampleDatasetId,
} from "../src/shared/types";

const isDev = process.env.NODE_ENV === "development";
const DEV_URL = process.env.STATLAB_DEV_URL || "http://localhost:3456";
const ALLOWED_SAMPLE_IDS = new Set<SampleDatasetId>([
  "clinical_trial",
  "market_telemetry",
  "ecological_morphometrics",
]);

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let rBridge: RBridge;
let datasetManager: DatasetManager;

// Strict allowlist of dataset paths explicitly authorized via OS Open Dialog or built-in sample loader
const authorizedDatasetPaths = new Set<string>();

function authorizeDatasetPath(filePath: string): string {
  const resolved = path.resolve(filePath);
  authorizedDatasetPaths.add(resolved);
  return resolved;
}

function assertAuthorizedDatasetPath(filePath: string): string {
  if (typeof filePath !== "string" || !filePath.trim() || filePath.includes("\0")) {
    throw new Error("Invalid dataset path.");
  }
  const resolved = path.resolve(filePath);
  if (!authorizedDatasetPaths.has(resolved)) {
    throw new Error(
      "Access denied: dataset path was not authorized through the file picker or built-in dataset loader."
    );
  }
  return resolved;
}

function resolveEngineDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "r-engine");
  }
  return path.join(app.getAppPath(), "r-engine");
}

function resolveOutDir(): string {
  return path.resolve(path.join(app.getAppPath(), "out"));
}

function resolveIconPath(): string | undefined {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, "build", "icon.ico"),
        path.join(process.resourcesPath, "build", "icon.png"),
      ]
    : [
        path.join(app.getAppPath(), "build", "icon.ico"),
        path.join(app.getAppPath(), "build", "icon.png"),
      ];
  return candidates.find((p) => fs.existsSync(p));
}

function registerStaticProtocol(): void {
  const outDir = resolveOutDir();
  const outPrefix = outDir.endsWith(path.sep) ? outDir : `${outDir}${path.sep}`;

  protocol.handle("app", (request) => {
    let reqUrl: URL;
    try {
      reqUrl = new URL(request.url);
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
    if (reqUrl.hostname !== "statlab") {
      return new Response("Forbidden", { status: 403 });
    }

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(reqUrl.pathname);
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    if (decodedPath.includes("\0")) {
      return new Response("Forbidden", { status: 403 });
    }

    const relPath =
      decodedPath === "/" || decodedPath === "" ? "/index.html" : decodedPath;
    // Strip leading slashes and resolve strictly inside outDir
    let candidate = path.resolve(outDir, relPath.replace(/^[/\\]+/, ""));

    if (candidate !== outDir && !candidate.startsWith(outPrefix)) {
      return new Response("Forbidden", { status: 403 });
    }

    if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      const htmlCandidate = path.resolve(candidate, "index.html");
      if (htmlCandidate.startsWith(outPrefix) && fs.existsSync(htmlCandidate)) {
        candidate = htmlCandidate;
      } else {
        candidate = path.join(outDir, "index.html");
      }
    }

    if (!candidate.startsWith(outPrefix)) {
      return new Response("Forbidden", { status: 403 });
    }

    return net.fetch(pathToFileURL(candidate).toString());
  });
}

function configureSecurityHeaders(): void {
  // Deny all browser hardware/media permissions by default
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  if (!isDev) {
    const csp = [
      "default-src 'self' app:",
      "script-src 'self' app: 'unsafe-inline'",
      "style-src 'self' app: 'unsafe-inline'",
      "img-src 'self' app: data: blob:",
      "font-src 'self' app: data:",
      "connect-src 'self' app:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; ");

    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [csp],
        },
      });
    });
  }
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: "StatLab R - Desktop Statistical Analysis & Visual Modeling",
    icon: resolveIconPath(),
    backgroundColor: "#070B12",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Block popups and external navigations
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const allowedOrigin = isDev ? new URL(DEV_URL).origin : "app://statlab";
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.origin !== allowedOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  if (isDev) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadURL("app://statlab/index.html");
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle("r:getStatus", async () => {
    return rBridge.detectR(true);
  });

  ipcMain.handle("r:setCustomPath", async (_evt, rscriptPath: string | null) => {
    try {
      rBridge.setCustomRPath(rscriptPath);
      return await rBridge.detectR(true);
    } catch (err) {
      return {
        available: false,
        rscriptPath,
        version: null,
        packages: { dataTable: false, jsonlite: false },
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle("r:browseExecutable", async () => {
    const filters =
      process.platform === "win32"
        ? [{ name: "Rscript Executable", extensions: ["exe"] }]
        : undefined;
    const res = await dialog.showOpenDialog({
      title: "Select Rscript Executable",
      properties: ["openFile"],
      filters,
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle("dataset:openDialog", async () => {
    const res = await dialog.showOpenDialog({
      title: "Import Dataset (CSV / TSV)",
      properties: ["openFile"],
      filters: [
        { name: "Tabular Data", extensions: ["csv", "tsv", "txt"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const authorized = authorizeDatasetPath(res.filePaths[0]);
    return datasetManager.loadCsv(authorized);
  });

  ipcMain.handle("dataset:loadSample", async (_evt, id: SampleDatasetId) => {
    if (!ALLOWED_SAMPLE_IDS.has(id)) {
      throw new Error(`Unknown sample dataset: '${String(id)}'`);
    }
    const summary = await datasetManager.generateSampleDataset(id);
    authorizeDatasetPath(summary.filePath);
    return summary;
  });

  ipcMain.handle("dataset:getRowsPage", async (_evt, req: RowsPageRequest) => {
    const authorized = assertAuthorizedDatasetPath(req.filePath);
    return datasetManager.getRowsPage({ ...req, filePath: authorized });
  });

  ipcMain.handle("dataset:getPlotData", async (_evt, req: PlotDataRequest) => {
    const authorized = assertAuthorizedDatasetPath(req.filePath);
    return datasetManager.getPlotData({ ...req, filePath: authorized });
  });

  ipcMain.handle("r:runAnalysis", async (_evt, req: RAnalysisRequest) => {
    let safePath = "";
    if (req.filePath && req.filePath.trim()) {
      safePath = assertAuthorizedDatasetPath(req.filePath);
    } else if (req.analysis !== "custom_r") {
      throw new Error("An active authorized dataset is required for this analysis.");
    }
    return rBridge.runAnalysis({ ...req, filePath: safePath });
  });

  ipcMain.handle(
    "fs:saveTextFile",
    async (
      _evt,
      options: {
        defaultName: string;
        content: string;
        filters?: Array<{ name: string; extensions: string[] }>;
      }
    ) => {
      const safeDefaultName = path.basename(options.defaultName || "export.txt");
      const res = await dialog.showSaveDialog({
        title: "Export File",
        defaultPath: safeDefaultName,
        filters: options.filters ?? [{ name: "All Files", extensions: ["*"] }],
      });
      if (res.canceled || !res.filePath) return null;
      await fs.promises.writeFile(res.filePath, String(options.content ?? ""), "utf-8");
      return res.filePath;
    }
  );
}

app.whenReady().then(() => {
  const userDataDir = app.getPath("userData");
  rBridge = new RBridge(userDataDir, resolveEngineDir());
  datasetManager = new DatasetManager(userDataDir);

  configureSecurityHeaders();
  if (!isDev) {
    registerStaticProtocol();
  }
  registerIpcHandlers();
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
