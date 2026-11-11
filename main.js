const { app, BrowserWindow, clipboard, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("node:url");
const productName = "EZ Prompt Viewer";

app.setName(productName);
app.setAppUserModelId("local.ez-prompt-viewer");

function getViewerPath() {
  const packagedPath = path.join(process.resourcesPath, "avif_prompt_viewer.html");
  if (app.isPackaged && fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  return path.join(__dirname, "avif_prompt_viewer.html");
}

function getIconPath() {
  const packagedIconPath = path.join(process.resourcesPath, "assets", "icon.ico");
  if (app.isPackaged && fs.existsSync(packagedIconPath)) {
    return packagedIconPath;
  }
  return path.join(__dirname, "assets", "icon.ico");
}

function createWindow({ show = true, viewerPath = getViewerPath() } = {}) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: "#0f1110",
    title: productName,
    show,
    icon: getIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.loadFile(viewerPath);

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const protocol = new URL(url).protocol;
      if (protocol === "https:" || protocol === "http:") {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed or unsupported external URLs.
    }
    return { action: "deny" };
  });
  return win;
}

function registerClipboard(viewerPath = getViewerPath()) {
  const viewerUrl = pathToFileURL(viewerPath).href;
  ipcMain.handle("viewer:write-clipboard-text", (event, text) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== viewerUrl ||
        typeof text !== "string" || text.length > 32 * 1024 * 1024) throw new Error("Invalid clipboard request");
    return clipboard.writeText(text);
  });
}

if (require.main === module) {
  app.whenReady().then(() => {
    registerClipboard();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

module.exports = { createWindow, registerClipboard };
