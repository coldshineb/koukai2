const { app, BrowserWindow, Menu, net, protocol } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

// 允许从任意 NTFS 目录 ACL（如用户桌面/非 ProgramFiles 盘）正常启动渲染进程，避免 AppContainer 沙盒报错退出
app.commandLine.appendSwitch("no-sandbox");

const WWW_ROOT = path.resolve(__dirname, "..", "www");
const DATA_ROOT = app.isPackaged
  ? path.join(process.resourcesPath, "game_data")
  : path.resolve(__dirname, "..", "web");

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

function createWindow() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1360,
    height: 820,
    minWidth: 1024,
    minHeight: 620,
    title: "大航海时代 II",
    icon: path.join(__dirname, "..", "desktop", "uw2.ico"),
    backgroundColor: "#040914",
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadURL("uw2://app/index.html");
}

app.whenReady().then(() => {
  protocol.handle("uw2", (request) => {
    const filePath = resolveStaticPath(request.url);
    if (!filePath) return new Response("Not Found", { status: 404 });
    return net.fetch(pathToFileURL(filePath).toString(), { headers: request.headers });
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
