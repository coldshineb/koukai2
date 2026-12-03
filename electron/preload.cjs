const { contextBridge, ipcRenderer, webFrame } = require("electron");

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
});
