import { app, BrowserWindow, dialog, ipcMain, net, protocol } from "electron";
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
const DEV_URL = "http://localhost:3456";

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

function resolveEngineDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "r-engine");
  }
  return path.join(app.getAppPath(), "r-engine");
}

function resolveOutDir(): string {
  return path.join(app.getAppPath(), "out");
}

function registerStaticProtocol(): void {
  const outDir = resolveOutDir();
  protocol.handle("app", (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === "/" || relPath === "") {
      relPath = "/index.html";
    }
    let filePath = path.join(outDir, relPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      const htmlCandidate = path.join(filePath, "index.html");
      filePath = fs.existsSync(htmlCandidate)
        ? htmlCandidate
        : path.join(outDir, "index.html");
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: "StatLab R — Desktop Statistical Analysis & Visual Modeling",
    backgroundColor: "#070B12",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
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
    return rBridge.detectR();
  });

  ipcMain.handle("r:setCustomPath", async (_evt, rscriptPath: string | null) => {
    rBridge.setCustomRPath(rscriptPath);
    return rBridge.detectR();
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
    return datasetManager.loadCsv(res.filePaths[0]);
  });

  ipcMain.handle("dataset:loadPath", async (_evt, filePath: string) => {
    return datasetManager.loadCsv(filePath);
  });

  ipcMain.handle("dataset:loadSample", async (_evt, id: SampleDatasetId) => {
    return datasetManager.generateSampleDataset(id);
  });

  ipcMain.handle("dataset:getRowsPage", async (_evt, req: RowsPageRequest) => {
    return datasetManager.getRowsPage(req);
  });

  ipcMain.handle("dataset:getPlotData", async (_evt, req: PlotDataRequest) => {
    return datasetManager.getPlotData(req);
  });

  ipcMain.handle("r:runAnalysis", async (_evt, req: RAnalysisRequest) => {
    return rBridge.runAnalysis(req);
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
      const res = await dialog.showSaveDialog({
        title: "Export File",
        defaultPath: options.defaultName,
        filters: options.filters ?? [{ name: "All Files", extensions: ["*"] }],
      });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, options.content, "utf-8");
      return res.filePath;
    }
  );
}

app.whenReady().then(() => {
  const userDataDir = app.getPath("userData");
  rBridge = new RBridge(userDataDir, resolveEngineDir());
  datasetManager = new DatasetManager(userDataDir);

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
