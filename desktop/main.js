// Dead Perimeter desktop app (Electron). One codebase, two editions chosen at build time (edition.json):
//   "steam" — standalone: plays the bundled game from resources/game. No account needed.
//   "plus"  — ActivePulse Plus launcher: loads the game from activepulseapp.com (the page checks Plus membership)
//             and serves the bundled high-res textures locally, so the download carries the big files.
// Both editions add the "LastOutpostDesktop" user-agent tag, which turns on the farther-render HQ mode.
const { app, BrowserWindow, shell, session, protocol, net } = require("electron");
const path = require("path"), fs = require("fs"), { pathToFileURL } = require("url");
const EDITION = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "edition.json"), "utf8")).edition; } catch { return "plus"; } })();
const LIVE = "https://activepulseapp.com", WEB_GAME = LIVE + "/bonus/outpost.html";
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
const GAME_DIR = path.join(RES, "game"), TEX_DIR = path.join(GAME_DIR, "tex");
const START = EDITION === "steam" ? "outpost://game/index.html" : WEB_GAME;
const allowed = (u) => u.startsWith("outpost://") || u.startsWith("data:") || u.startsWith(LIVE + "/") || /^https:\/\/[a-z0-9]+\.supabase\.co\//.test(u);

protocol.registerSchemesAsPrivileged([
  { scheme: "outpost", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: "outposttex", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("force_high_performance_gpu");
if (!app.requestSingleInstanceLock()) app.quit();

const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".txt": "text/plain" };
function serveFrom(dir, rel) {
  const file = path.normalize(path.join(dir, rel));
  if (!file.startsWith(dir) || !fs.existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { "content-type": MIME[path.extname(file)] || "application/octet-stream", "access-control-allow-origin": "*", "cache-control": "no-cache" } });
}

let win;
function create() {
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1024, minHeight: 600, backgroundColor: "#000", title: "Dead Perimeter",
    autoHideMenuBar: true, show: true,
    icon: path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + " LastOutpostDesktop/1.1" + (EDITION === "steam" ? " LastOutpostSteam/1.1" : ""));
  // Show a loading screen right away so the window always appears, then load the game.
  win.loadURL("data:text/html," + encodeURIComponent('<body style="margin:0;background:#0b0c09;color:#e2c36b;font:600 22px system-ui;display:grid;place-items:center;height:100vh;letter-spacing:.2em">DEAD PERIMETER<br><span style="font-size:13px;color:#9a937f;letter-spacing:.1em">Loading…</span></body>'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!allowed(url)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  win.webContents.on("did-fail-load", (_e, _c, _d, _u, isMain) => {
    if (isMain && EDITION !== "steam") win.loadURL("data:text/html," + encodeURIComponent('<body style="background:#000;color:#ddd;font:16px system-ui;display:grid;place-items:center;height:100vh;text-align:center"><div><h2>Dead Perimeter needs an internet connection</h2><p>It checks your ActivePulse Plus membership each time it starts.</p><p>Reconnect and press F5.</p></div>'));
  });
  win.webContents.on("render-process-gone", () => win.loadURL(START));
  win.webContents.on("before-input-event", (_e, i) => {
    if (i.type !== "keyDown") return;
    if (i.key === "F11" || (i.key === "Enter" && i.alt)) win.setFullScreen(!win.isFullScreen());
    if (i.key === "F5") win.loadURL(START);
  });
  setTimeout(() => win.loadURL(START), 50);
}

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "fullscreen" || perm === "pointerLock"));
  protocol.handle("outpost", (req) => serveFrom(GAME_DIR, decodeURIComponent(new URL(req.url).pathname) || "/index.html"));
  // Bundled high-res textures for the Plus edition, read by the game from outposttex://local/…
  protocol.handle("outposttex", (req) => serveFrom(TEX_DIR, decodeURIComponent(new URL(req.url).pathname)));
  create();
});
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());
