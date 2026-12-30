import { contextBridge, ipcRenderer } from "electron";
import type {
  PlotDataRequest,
  RAnalysisRequest,
  RowsPageRequest,
  SampleDatasetId,
  StatLabAPI,
} from "../src/shared/types";

const api: StatLabAPI = {
  getRStatus: () => ipcRenderer.invoke("r:getStatus"),
  setCustomRPath: (rscriptPath: string | null) =>
    ipcRenderer.invoke("r:setCustomPath", rscriptPath),
  browseRExecutable: () => ipcRenderer.invoke("r:browseExecutable"),
  openCsvDialog: () => ipcRenderer.invoke("dataset:openDialog"),
  loadCsvPath: (filePath: string) => ipcRenderer.invoke("dataset:loadPath", filePath),
  loadSampleDataset: (id: SampleDatasetId) =>
    ipcRenderer.invoke("dataset:loadSample", id),
  getRowsPage: (req: RowsPageRequest) => ipcRenderer.invoke("dataset:getRowsPage", req),
  getPlotData: (req: PlotDataRequest) => ipcRenderer.invoke("dataset:getPlotData", req),
  runRAnalysis: (req: RAnalysisRequest) => ipcRenderer.invoke("r:runAnalysis", req),
  saveTextFile: (options) => ipcRenderer.invoke("fs:saveTextFile", options),
};

contextBridge.exposeInMainWorld("statlab", api);
