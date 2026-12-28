import { readFile, stat, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  protocol,
  shell,
} from "electron";
import {
  createWindowOpenHandler,
  handleWillNavigate,
  isSupportedExternalUrl,
} from "./external-navigation.mjs";
import {
  buildBundledAssetHeaders,
  resolveOfflineAssetPath,
} from "./offline-paths.mjs";

const APP_SCHEME = "app";
const APP_ORIGIN = "app://calculator/";
const APP_NAME = "洛克计算器";
const APP_TITLE = "洛克计算器 · S6「共绘祈愿」";
const APP_USER_MODEL_ID = "cn.rock.calculator";

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getClientRoot() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "client")
    : path.join(app.getAppPath(), "dist", "client");
}

function getAppIconPath() {
  return path.join(app.getAppPath(), "desktop", "icon.png");
}

function getMimeType(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return (
    {
      ".css": "text/css",
      ".html": "text/html",
      ".ico": "image/x-icon",
      ".jpeg": "image/jpeg",
      ".jpg": "image/jpeg",
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".json": "application/json",
      ".png": "image/png",
      ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json",
      ".webp": "image/webp",
      ".wasm": "application/wasm",
      ".woff": "font/woff",
      ".woff2": "font/woff2",
    }[extension] ?? "application/octet-stream"
  );
}

async function readBundledAsset(requestUrl) {
  const clientRoot = getClientRoot();
  let assetPath = resolveOfflineAssetPath(requestUrl, clientRoot);
  if (!assetPath) {
    return {
      data: Buffer.from("Not found"),
      mimeType: "text/plain",
      statusCode: 404,
    };
  }

  try {
    const fileStat = await stat(assetPath);
    if (fileStat.isDirectory()) {
      assetPath = path.join(assetPath, "index.html");
    }
    const body = await readFile(assetPath);
    const mimeType = getMimeType(assetPath);
    return {
      data: body,
      headers: buildBundledAssetHeaders(mimeType),
      mimeType,
      statusCode: 200,
    };
  } catch {
    try {
      const fallbackPath = path.join(clientRoot, "index.html");
      const body = await readFile(fallbackPath);
      const mimeType = getMimeType(fallbackPath);
      return {
        data: body,
        headers: buildBundledAssetHeaders(mimeType),
        mimeType,
        statusCode: 200,
      };
    } catch {
      return {
        data: Buffer.from("Offline app files are unavailable."),
        mimeType: "text/plain",
        statusCode: 500,
      };
    }
  }
}

function createMainWindow({ visible = true, entryPath = "/" } = {}) {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    show: false,
    title: APP_TITLE,
    icon: getAppIconPath(),
    backgroundColor: "#f4f6fb",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(app.getAppPath(), "desktop", "preload.cjs"),
      sandbox: true,
    },
  });

  window.setMenuBarVisibility(false);
  const updateWindowTitle = () => {
    const international = /^(?:\/global\/|\/jp\/|\/en\/)/u.test(new URL(window.webContents.getURL() || APP_ORIGIN).pathname);
    const clientTitle = international ? APP_NAME + " · 国际服" : APP_TITLE;
    window.setTitle(app.isPackaged ? clientTitle + " · Windows v" + app.getVersion() : clientTitle);
  };
  window.webContents.on("page-title-updated", (event) => {
    event.preventDefault();
    updateWindowTitle();
  });
  window.webContents.on("did-navigate", updateWindowTitle);
  const openExternal = (url) => shell.openExternal(url);
  window.webContents.setWindowOpenHandler(
    createWindowOpenHandler(openExternal),
  );
  window.webContents.on("will-navigate", (event, url) => {
    handleWillNavigate(event, url, openExternal);
  });
  if (visible) {
    window.once("ready-to-show", () => {
      window.show();
    });
  }
  window.loadURL(new URL(entryPath, APP_ORIGIN).href);
  return window;
}

function getSmokeReportPath() {
  const prefix = "--offline-smoke-report=";
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument ? path.resolve(argument.slice(prefix.length)) : null;
}

async function collectOfflineSmokeResult(window, entryPath = "/") {
  const runtimeUrl = `${entryPath}data/runtime.json`;
  const deadline = Date.now() + 15_000;
  let shell = null;
  while (Date.now() < deadline) {
    shell = await window.webContents.executeJavaScript(`
      (() => ({
        heading:
          document.querySelector("h1")?.getAttribute("aria-label") ??
          document.querySelector("h1")?.textContent ??
          "",
        attackerPicker: Boolean(
          document.querySelector('[aria-label="攻击方精灵"]')
        ),
        defenderPicker: Boolean(
          document.querySelector('[aria-label="防御方精灵"]')
        ),
        loading: document.body.textContent.includes("正在加载 S6"),
        siteFooterCount: document.querySelectorAll("footer.site-links").length,
      }))()
    `);
    if (shell.attackerPicker && shell.defenderPicker && !shell.loading) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  const data = await window.webContents.executeJavaScript(`
    fetch(${JSON.stringify(runtimeUrl)})
      .then((response) => {
        if (!response.ok) throw new Error("runtime data unavailable");
        return response.json();
      })
      .then((snapshot) => ({
        dataVersion: snapshot.meta?.catalogVersion ?? snapshot.meta?.id ?? "",
        seasonId: snapshot.meta?.seasonId,
        catalogVersion: snapshot.meta?.catalogVersion,
        declaredSkills: snapshot.meta?.counts?.skills ?? null,
        declaredSpirits: snapshot.meta?.counts?.spirits ?? null,
        learnsets: snapshot.learnsets.length,
        portraits: snapshot.spirits.filter(
          (spirit) => Boolean(spirit.asset?.localUrl)
        ).length,
        skills: snapshot.skills.length,
        spirits: snapshot.spirits.length,
      }))
  `);

  const skillIcons = await window.webContents.executeJavaScript(`
    (async () => {
      const { skills } = await fetch(${JSON.stringify(runtimeUrl)}).then((response) => response.json());
      const resourceBase = ${JSON.stringify(entryPath)};
      const failed = [];
      for (let start = 0; start < skills.length; start += 16) {
        await Promise.all(skills.slice(start, start + 16).map(async (skill) => {
          if (!skill.iconUrl?.startsWith("/assets/skills/")) { failed.push(skill.name); return; }
          const image = new Image();
          image.src = resourceBase + skill.iconUrl.slice(1);
          try { await image.decode(); } catch { failed.push(skill.name); }
        }));
      }
      return { total: skills.length, loaded: skills.length - failed.length, failed };
    })()
  `);

  const productAccess = await window.webContents.executeJavaScript(`
    (async () => {
      const waitFor = async (read) => {
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
          const element = read();
          if (element) return element;
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        throw new Error("application access unavailable");
      };
      const buttons = () => [...document.querySelectorAll("button")];
      buttons().find((button) => button.textContent.trim() === "跳过引导")?.click();
      (await waitFor(() => document.querySelector('[aria-label="打开菜单"]'))).click();
      (await waitFor(() => buttons().find((button) => button.textContent.trim() === "获取应用"))).click();
      const dialog = await waitFor(() => document.querySelector('[role="dialog"][aria-label="获取应用"]'));
      const urls = [...dialog.querySelectorAll("a")].map((link) => link.href);
      return {
        projectHomeLinkCount: dialog.querySelectorAll('[aria-label="GitHub 项目主页"]').length,
        repositoryLinkCount: urls.filter((url) => url.startsWith("https://github.com/") && !url.includes("/releases/")).length,
        windowsDownloadCount: urls.filter((url) => url === "https://github.com/Evenstar-tools/roco-calculator/releases/latest").length,
        miniappCode: Boolean(dialog.querySelector('img[alt="洛克计算器微信小程序码"]')),
      };
    })()
  `);

  // 数量期望来自打包内 runtime.json 自身声明的 meta.counts：
  // 只校验内部一致性，赛季增删精灵不需要改桌面代码。
  const ok =
    data.seasonId === "S6" &&
    !window.webContents.getURL().startsWith(`${APP_ORIGIN}pre/`) &&
    shell?.attackerPicker === true &&
    shell?.defenderPicker === true &&
    shell?.loading === false &&
    data.spirits > 0 &&
    data.skills > 0 &&
    data.spirits === data.declaredSpirits &&
    data.skills === data.declaredSkills &&
    data.learnsets === data.spirits &&
    data.portraits === data.spirits &&
    skillIcons.total === data.skills &&
    skillIcons.failed.length === 0 &&
    productAccess.projectHomeLinkCount === 0 &&
    productAccess.repositoryLinkCount === 0 &&
    productAccess.windowsDownloadCount === 1 &&
    productAccess.miniappCode === true;

  return {
    ok,
    mode: "offline",
    origin: window.webContents.getURL(),
    appVersion: app.getVersion(),
    seasonId: data.seasonId,
    catalogVersion: data.catalogVersion,
    heading: shell?.heading ?? "",
    attackerPicker: shell?.attackerPicker ?? false,
    defenderPicker: shell?.defenderPicker ?? false,
    siteFooterCount: shell?.siteFooterCount ?? null,
    productAccess,
    dataVersion: data.dataVersion,
    learnsets: data.learnsets,
    portraits: data.portraits,
    spirits: data.spirits,
    skills: data.skills,
    skillIcons,
  };
}

app.setName(APP_NAME);
app.setAppUserModelId(APP_USER_MODEL_ID);
app.commandLine.appendSwitch("disable-direct-composition");

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  ipcMain.handle("desktop:open-external", async (event, url) => {
    if (
      !event.senderFrame.url.startsWith(APP_ORIGIN) ||
      !isSupportedExternalUrl(url)
    ) {
      return false;
    }
    await shell.openExternal(url);
    return true;
  });
  protocol.registerBufferProtocol(APP_SCHEME, (request, callback) => {
    readBundledAsset(request.url).then(callback).catch(() =>
      callback({
        data: Buffer.from("Offline app files are unavailable."),
        mimeType: "text/plain",
        statusCode: 500,
      }),
    );
  });

  const smokeReportPath = getSmokeReportPath();
  const smokeEntry = smokeReportPath && process.argv.includes("--offline-smoke-entry=/pre/") ? "/pre/" : "/";
  const window = createMainWindow({ visible: !smokeReportPath, entryPath: smokeEntry });
  if (!smokeReportPath) return;

  try {
    const result = await collectOfflineSmokeResult(window, smokeEntry);
    await mkdir(path.dirname(smokeReportPath), { recursive: true });
    await writeFile(
      smokeReportPath,
      `${JSON.stringify(result, null, 2)}\n`,
      "utf8",
    );
    app.exit(result.ok ? 0 : 1);
  } catch (error) {
    await mkdir(path.dirname(smokeReportPath), { recursive: true });
    await writeFile(
      smokeReportPath,
      `${JSON.stringify(
        {
          ok: false,
          mode: "offline",
          error: error instanceof Error ? error.message : String(error),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    app.exit(1);
  }
});

app.on("window-all-closed", () => {
  app.quit();
});
