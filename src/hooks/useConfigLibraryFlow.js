import { useState } from "react";
import { publicResourceUrl } from "../runtime/public-resource-url.js";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { useLocale } from "../i18n/LocaleContext.jsx";
import { configLibraryImportMessage, storageIssueSource } from "../i18n/storage-errors.js";
import { storageError } from "../state/server-storage.js";
import { version as appVersion } from "../../package.json";

export { POPULAR_CONFIG_COUNT } from "../data/preset-metadata.js";

async function loadPresetHistory({ signal } = {}) {
  const history = await fetch(publicResourceUrl("/data/presets/pvp-preset-history.json"), { signal })
    .then((result) => result.ok ? result.json() : null).catch(() => null);
  return Array.isArray(history?.entries) ? history.entries : [];
}

function configLibraryFileName(serverId, locale, date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  const name = locale === "zh-CN" ? "洛克计算器-收藏配置" : locale === "ja" ? "ロコ計算機-お気に入り設定" : "roco-calculator-setups";
  return `${name}-${serverId}-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
}

function saveConfigLibraryFile(json, { serverId, locale }) {
  // Keep the download in the click event. A Web Share handler may accept JSON
  // in canShare() but then reject the file or open a system share sheet.
  const blob = new Blob([json], { type: "application/json" });
  const anchor = document.createElement("a");
  anchor.download = configLibraryFileName(serverId, locale);
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Some browsers consume the URL after the click handler returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export function useConfigLibraryFlow({
  initialState,
  onToast,
  snapshot,
  storedData,
}) {
  const { serverId } = useRuntime();
  const { t, locale } = useLocale();
  const [configLibraryError, setConfigLibraryError] = useState("");
  const [configLibraryMode, setConfigLibraryMode] = useState(null);
  const [configLibraryParsed, setConfigLibraryParsed] = useState(null);
  const [configLibrarySummary, setConfigLibrarySummary] = useState(null);

  function describeError(error, fallback) {
    const knownSources = ["配置库文件不能超过 5 MB", "配置库 JSON 无法解析", "不是洛克计算器配置库文件", "不支持此配置库结构版本", "配置库最多包含 2000 条配置"];
    return t(storageIssueSource(error, knownSources.includes(error?.message) ? error.message : fallback));
  }

  function closeConfigLibrary() {
    setConfigLibraryError("");
    setConfigLibraryMode(null);
    setConfigLibraryParsed(null);
    setConfigLibrarySummary(null);
  }

  function openConfigLibraryExport() {
    setConfigLibraryError("");
    setConfigLibraryParsed(null);
    const summary = storedData.buildFavoriteConfigLibrary({
      appVersion: appVersion,
      versions: initialState.versions,
    });
    setConfigLibrarySummary({ ...summary, json: JSON.stringify(summary.library, null, 2) + "\n" });
    setConfigLibraryMode("export");
  }

  function openConfigLibraryImport() {
    setConfigLibraryError("");
    setConfigLibraryParsed(null);
    setConfigLibrarySummary(null);
    setConfigLibraryMode("import");
  }

  async function loadPopularConfigLibrary({ signal } = {}) {
    if (serverId !== "cn") throw storageError("SERVER_DATA_UNVERIFIED", "国际服预设资料待核验");
    const response = await fetch(publicResourceUrl("/data/presets/pvp-popular-configs.json"), { signal });
    if (!response.ok) {
      throw new Error(`内置配置读取失败：${response.status}`);
    }
    const history = await loadPresetHistory({ signal });
    return storedData.previewFavoriteConfigLibrary(
      await response.text(),
      initialState.versions,
      history,
    );
  }

  async function openPopularConfigLibrary() {
    setConfigLibraryError("");
    setConfigLibraryParsed(null);
    setConfigLibrarySummary(null);
    setConfigLibraryMode("popular");
    try {
      setConfigLibraryParsed(await loadPopularConfigLibrary());
    } catch (error) {
      setConfigLibraryError(
        describeError(error, "内置配置无法读取"),
      );
    }
  }

  async function previewConfigLibraryFile(file) {
    setConfigLibraryError("");
    setConfigLibraryParsed(null);
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) {
        throw new TypeError("配置库文件不能超过 5 MB");
      }
      const parsed = storedData.previewFavoriteConfigLibrary(
        await file.text(),
        initialState.versions,
        serverId === "cn" ? await loadPresetHistory() : [],
      );
      setConfigLibraryParsed(parsed);
    } catch (error) {
      setConfigLibraryError(
        describeError(error, "配置库文件无法读取"),
      );
    }
  }

  const overlayProps = {
    error: configLibraryError,
    exportSummary: configLibrarySummary,
    mode: configLibraryMode,
    onClose: closeConfigLibrary,
    onConfirmImport: () => {
      try {
        const result = storedData.importFavoriteConfigLibrary(
          configLibraryParsed,
        );
        closeConfigLibrary();
        onToast(configLibraryImportMessage(t, result.preview));
      } catch (error) {
        setConfigLibraryError(
          describeError(error, "配置库导入失败"),
        );
      }
    },
    onExport: () => {
      // An anchor click cannot tell us whether the browser saved the file.
      try {
        saveConfigLibraryFile(configLibrarySummary.json, { serverId, locale });
      } catch {
        setConfigLibrarySummary({ ...configLibrarySummary, downloadStatus: "blocked" });
        return;
      }
      setConfigLibrarySummary({ ...configLibrarySummary, downloadStatus: "requested" });
      onToast(t("已请求下载配置库，请查看浏览器下载记录。"));
    },
    onCopy: async () => {
      try {
        await navigator.clipboard.writeText(configLibrarySummary.json);
      } catch {
        onToast(t("复制失败，请允许访问剪贴板后重试。"));
        return;
      }
      onToast(t("复制成功"));
    },
    onFile: previewConfigLibraryFile,
    onStartImport: openConfigLibraryImport,
    parsed: configLibraryParsed,
    snapshot,
  };

  return {
    loadPopularConfigLibrary,
    openConfigLibraryExport,
    openConfigLibraryImport,
    openPopularConfigLibrary,
    overlayProps,
  };
}
