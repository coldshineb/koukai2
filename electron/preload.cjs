const { clipboard, contextBridge, ipcRenderer, webFrame } = require("electron");

contextBridge.exposeInMainWorld("uw2Storage", {
  platform: "electron",
  getPlatform: () => "electron",
  readPrefsSync: () => ipcRenderer.sendSync("uw2:read-prefs-sync"),
  writePrefs: (json) => ipcRenderer.invoke("uw2:write-prefs", json),
  readSaves: () => ipcRenderer.invoke("uw2:read-saves"),
  writeSaves: (json) => ipcRenderer.invoke("uw2:write-saves", json),
  getSaveDir: () => ipcRenderer.invoke("uw2:get-save-dir"),
  openSaveDir: () => ipcRenderer.invoke("uw2:open-save-dir"),
  exportFile: (filename, content) => ipcRenderer.invoke("uw2:export-file", filename, content),
  trimMemory: () => {
    try { webFrame.clearCache(); } catch { /* ignore */ }
  },
});

contextBridge.exposeInMainWorld("uw2App", {
  platform: "electron",
  getRuntimeInfo: () => ipcRenderer.invoke("uw2:get-runtime-info"),
  openExternalUrl: (url) => ipcRenderer.invoke("uw2:open-external", url),
  fetchExternalText: (url) => ipcRenderer.invoke("uw2:fetch-update-text", url),
  getZoomFactor: () => {
    try { return webFrame.getZoomFactor() || 1; } catch { return 1; }
  },
  setZoomFactor: (factor) => {
    try {
      const f = Math.max(0.75, Math.min(2.5, Number(factor) || 1));
      webFrame.setZoomFactor(f);
      return webFrame.getZoomFactor() || f;
    } catch {
      return 1;
    }
  },
  readClipboardText: () => {
    try { return clipboard.readText() || ""; } catch { return ""; }
  },
  writeClipboardText: (text) => {
    try { clipboard.writeText(String(text ?? "")); return true; } catch { return false; }
  },
});
