const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

// Windows (任意 NTFS ACL 目录) 与 Linux (AppImage / Ubuntu userns 沙盒) 关闭 Chromium SUID/AppContainer 沙盒避免无法启动
if (process.platform === "win32" || process.platform === "linux") {
  app.commandLine.appendSwitch("no-sandbox");
}
// 限制 V8 老年代堆上限与本地协议磁盘缓存，促成 scene 切换后及时回收已淘汰 JSON/图块对象
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=384");
app.commandLine.appendSwitch("disk-cache-size", "1048576");

const WWW_ROOT = path.resolve(__dirname, "..", "www");
const DATA_ROOT = app.isPackaged
  ? path.join(process.resourcesPath, "game_data")
  : path.resolve(__dirname, "..", "web");

function getSavesDir() {
  const dir = path.join(app.getPath("userData"), "saves");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}

function readUtf8Safe(filePath) {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return fs.readFileSync(filePath, "utf8");
    }
  } catch {
    // 忽略损坏文件读入错误，由上层走默认/备份恢复
  }
  return null;
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: "uw2",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function safeJoin(base, rel) {
  const target = path.resolve(base, rel);
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  return null;
}

function resolveStaticPath(urlStr) {
  const u = new URL(urlStr);
  let rel = decodeURIComponent(u.pathname || "/").replace(/^\/+/, "");
  if (!rel) rel = "index.html";
  if (rel.startsWith("assets/") || rel.startsWith("bgm/")) {
    const dataHit = safeJoin(DATA_ROOT, rel);
    if (dataHit) return dataHit;
  }
  return safeJoin(WWW_ROOT, rel);
}

const ALLOWED_UPDATE_HOSTS = new Set([
  "github.com",
  "api.github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

function isAllowedUpdateUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    return u.protocol === "https:" && ALLOWED_UPDATE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function registerStorageIpc() {
  ipcMain.on("uw2:read-prefs-sync", (event) => {
    event.returnValue = readUtf8Safe(path.join(getSavesDir(), "uw2_prefs_v1.json"));
  });

  ipcMain.handle("uw2:write-prefs", (_event, json) => {
    writeFileAtomic(path.join(getSavesDir(), "uw2_prefs_v1.json"), String(json ?? "{}"));
    return true;
  });

  ipcMain.handle("uw2:read-saves", () => {
    return readUtf8Safe(path.join(getSavesDir(), "uw2_saves_v4.json"));
  });

  ipcMain.handle("uw2:write-saves", (_event, json) => {
    writeFileAtomic(path.join(getSavesDir(), "uw2_saves_v4.json"), String(json ?? "{}"));
    return true;
  });

  ipcMain.handle("uw2:get-save-dir", () => getSavesDir());

  ipcMain.handle("uw2:open-save-dir", async () => {
    const err = await shell.openPath(getSavesDir());
    return !err;
  });

  ipcMain.handle("uw2:export-file", async (event, defaultName, content) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    let docsDir;
    try { docsDir = app.getPath("documents"); } catch { docsDir = getSavesDir(); }
    const res = await dialog.showSaveDialog(win || undefined, {
      title: "导出存档备份",
      defaultPath: path.join(docsDir, defaultName || "uw2-saves-v4.json"),
      filters: [
        { name: "JSON 存档文件", extensions: ["json"] },
        { name: "所有文件", extensions: ["*"] },
      ],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    writeFileAtomic(res.filePath, String(content ?? ""));
    return { ok: true, path: res.filePath };
  });

  ipcMain.handle("uw2:get-runtime-info", () => ({
    platform: process.platform,
    arch: process.arch,
    appVersion: app.getVersion(),
  }));

  ipcMain.handle("uw2:open-external", async (_event, rawUrl) => {
    if (!isAllowedUpdateUrl(rawUrl)) return false;
    await shell.openExternal(String(rawUrl));
    return true;
  });

  ipcMain.handle("uw2:fetch-update-text", async (_event, rawUrl) => {
    if (!isAllowedUpdateUrl(rawUrl)) {
      return { ok: false, status: 403, text: "", error: "Disallowed URL" };
    }
    try {
      const res = await net.fetch(String(rawUrl), {
        headers: {
          Accept: "application/json",
          "User-Agent": `uw2-remake/${app.getVersion()}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.url && !isAllowedUpdateUrl(res.url)) {
        return { ok: false, status: 403, text: "", error: "Disallowed redirect host" };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 2 * 1024 * 1024) {
        return { ok: false, status: res.status || 413, text: "", error: "Response too large" };
      }
      return {
        ok: res.ok,
        status: res.status,
        text: buf.toString("utf8"),
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        text: "",
        error: err && err.message ? String(err.message) : "Network error",
      };
    }
  });
}

function setupAppMenu() {
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" },
      ]),
    );
  } else {
    Menu.setApplicationMenu(null);
  }
}

function getWindowIcon() {
  if (process.platform === "win32") return path.join(__dirname, "..", "desktop", "uw2.ico");
  if (process.platform === "linux") return path.join(__dirname, "..", "desktop", "icon.png");
  return undefined;
}

function showGameWindow() {
  const current = BrowserWindow.getAllWindows()[0];
  if (current) {
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
    return;
  }
  setupAppMenu();
  let winWidth = 1360;
  let winHeight = 820;
  try {
    const wa = screen.getPrimaryDisplay().workAreaSize;
    if (wa && wa.width >= 2400 && wa.height >= 1350) {
      const scale = Math.min(2, Math.max(1, Math.min(wa.width / 2048, wa.height / 1152)));
      winWidth = Math.min(Math.round(wa.width * 0.92), Math.round(1360 * scale));
      winHeight = Math.min(Math.round(wa.height * 0.92), Math.round(820 * scale));
    }
  } catch {
    // 回退默认窗口尺寸
  }
  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 960,
    minHeight: 540,
    title: "大航海时代 II",
    ...(getWindowIcon() ? { icon: getWindowIcon() } : {}),
    backgroundColor: "#040914",
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.loadURL("uw2://app/index.html");
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff2": "font/woff2",
  ".bin": "application/octet-stream",
  ".dat": "application/octet-stream",
};

app.whenReady().then(() => {
  registerStorageIpc();
  protocol.handle("uw2", async (request) => {
    const filePath = resolveStaticPath(request.url);
    if (!filePath) return new Response("Not Found", { status: 404 });
    if (request.headers.has("range")) {
      return net.fetch(pathToFileURL(filePath).toString(), { headers: request.headers });
    }
    const buf = await fs.promises.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    return new Response(buf, { status: 200, headers: { "Content-Type": contentType } });
  });

  showGameWindow();
  app.on("activate", showGameWindow);
});

app.on("second-instance", () => {
  void app.whenReady().then(showGameWindow);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
