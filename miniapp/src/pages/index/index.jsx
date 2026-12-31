import "../../platform/runtime-compat.js";
import { useCallback, useEffect, useRef, useState } from "react";
import Taro, {
  useDidShow,
  useRouter,
  useShareAppMessage,
} from "@tarojs/taro";
import { View } from "@tarojs/components";
import { FormPreferenceProvider } from "../../state/form-preferences.jsx";
import AppHeader from "../../components/AppHeader.jsx";
import SeasonBackdrop from "../../components/SeasonBackdrop.jsx";
import BattleWorkspace from "../../components/BattleWorkspace.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import LoadingState from "../../components/LoadingState.jsx";
import SharedResultPage from "../../components/SharedResultPage.jsx";
import SharedSessionStrip from "../../components/SharedSessionStrip.jsx";
import commonSpiritConfig from "../../data/common-spirit-config.js";
import {
  LEGACY_COMMON_CONFIG_ENTRY_SIGNATURES,
} from "../../data/legacy-common-config-signatures.js";
import { BUNDLED_PET_IMAGE_OVERRIDES } from "../../data/bundled-pet-image-overrides.js";
import { S4_PREVIEW_PET_IMAGE_OVERRIDES } from "../../data/s4-preview-pet-image-overrides.js";
import previewSnapshot from "../../data/preview-runtime.json";
import { PREVIEW_PET_IMAGES } from "../../data/preview-pet-images.js";
import { openTool } from "../../services/tool-bridge.js";
import { openLibrary } from "../../services/library-bridge.js";
import { openSquad } from "../../services/squad-bridge.js";
import { createCloudAdapter } from "../../services/cloud-adapter.js";
import { createDataService } from "../../services/data-service.js";
import { createStorageAdapter } from "../../services/storage-adapter.js";
import { createRuntimeTaro } from "../../services/runtime-taro.js";
import {
  readClassicCalculatorColors,
  readSeasonTheme,
  writeClassicCalculatorColors,
  writeLastRandomSeasonTheme,
  writeSeasonTheme,
} from "../../state/season-theme.js";
import {
  createShareMessage,
  decodeSharePayloadResult,
} from "../../share/payload.js";
import { createCalculatorStore } from "../../state/calculator-store.js";
import { createAutosaveController } from "../../state/autosave.js";
import { createCalculationView } from "../../view-models/calculation.js";
import {
  configPresetsBySpirit,
  configLibraryBundleId,
  MINIAPP_CONFIG_LIBRARY_KEY,
  createConfigLibraryRepository,
  expandBundledConfigLibrary,
} from "../../state/config-library.js";
import { createFavoritesRepository, MINIAPP_FAVORITES_KEY } from "../../state/favorites.js";
import { createPersistence } from "../../state/persistence.js";
import bundledRuntime from "../../data/bundled-runtime.js";
import "./index.css";
import { openRanking } from "../../services/ranking-bridge.js";

const EXPANDED_COMMON_SPIRIT_CONFIG = expandBundledConfigLibrary(
  commonSpiritConfig,
);
const COMMON_SPIRIT_CONFIG_JSON = JSON.stringify(EXPANDED_COMMON_SPIRIT_CONFIG);
export const COMMON_SPIRIT_CONFIG_BUNDLE_ID = configLibraryBundleId(
  EXPANDED_COMMON_SPIRIT_CONFIG,
);
const EMPTY_CONFIG_LIBRARY = {
  commonConfig: { bundleId: null, entrySignatures: {} },
  entries: [],
  schemaVersion: 1,
};

function bundledPetImagesFor(snapshot) {
  return Object.fromEntries(
    (snapshot?.spirits ?? []).flatMap((spirit) => {
      const imageUrl = BUNDLED_PET_IMAGE_OVERRIDES[spirit.id]
        ?? S4_PREVIEW_PET_IMAGE_OVERRIDES[spirit.id]
        ?? PREVIEW_PET_IMAGES[spirit.id]
        ?? spirit.imageUrl;
      return typeof imageUrl === "string" && imageUrl.trim()
        ? [[spirit.id, imageUrl]]
        : [];
    }),
  );
}

export function createDefaultServices({
  bundledData = bundledRuntime,
  taro,
  config,
  previewData = previewSnapshot,
} = {}) {
  const platform = taro ?? createRuntimeTaro();
  const storage = createStorageAdapter(platform);
  const cloud = !config || config.preview
    ? null
    : createCloudAdapter(platform, {
        cloudEnv: config.cloudEnv,
        manifestFileId: config.manifestFileId,
      });
  const favoritesRepository = createFavoritesRepository({ storage });

  return {
    configLibraryRepository: createConfigLibraryRepository({
      favoritesRepository,
      storage,
    }),
    dataService: createDataService({
      bundledPetImages: bundledPetImagesFor(bundledData),
      bundledSnapshot: config ? null : bundledData,
      cloud,
      storage,
      previewPetImages: PREVIEW_PET_IMAGES,
      previewSnapshot: previewData,
      config,
    }),
    favoritesRepository,
    persistence: createPersistence({ storage }),
  };
}

async function retryWrite(keys) {
  const choice = await Taro.showModal({
    title: "保存未确认", content: "本场更改已保留。", confirmText: "重试", cancelText: "取消",
  });
  if (choice?.confirm) {
    const ok = await Taro.confirmStorageSave(keys, true);
    Taro.showToast({ icon: "none", title: ok ? "已保存" : "未保存，请检查本机存档" });
  }
}

export default function IndexPage({ services }) {
  const [resultBarHeight, setResultBarHeight] = useState(null);
  const [foldQuick, setFoldQuick] = useState(false);
  const measureResult = useCallback((height, top) => {
    setResultBarHeight(height);
    // 结算栏顶部已经扣除宿主导航、安全区和承伤入口。双卡、直调和两排技能共需约 580px。
    setFoldQuick(top > 0 && top < 600);
  }, []);
  const [seasonTheme, setSeasonTheme] = useState(() => readSeasonTheme(createStorageAdapter(createRuntimeTaro())));
  const [classicCalculatorColorsEnabled, setClassicCalculatorColorsEnabled] = useState(() => readClassicCalculatorColors(createStorageAdapter(createRuntimeTaro())));
  useEffect(() => {
    if (seasonTheme.preference === "random") writeLastRandomSeasonTheme(seasonTheme.id, createStorageAdapter(createRuntimeTaro()));
  }, [seasonTheme.id, seasonTheme.preference]);
  const initialSeasonShow = useRef(true);
  useDidShow(() => {
    if (initialSeasonShow.current) {
      initialSeasonShow.current = false;
      return;
    }
    if (seasonTheme.preference === "random") {
      setSeasonTheme(writeSeasonTheme("random", createStorageAdapter(createRuntimeTaro()), Math.random, seasonTheme.id));
    }
  });
  const autosave = useRef(null);
  const rankingFilters = useRef({ speed: {}, durability: {} });
  const loadId = useRef(0);
  const router = useRouter();
  const compactDemo = router?.params?.legacyLayout !== "1";
  const skillIconsEnabled = router?.params?.skillIcons !== "0";
  const sharePayload = router?.params?.share;
  const shareMessage = useRef({
    title: "洛克计算器 · S6",
    path: "/pages/index/index",
  });
  const [pageState, setPageState] = useState({
    status: "loading",
    error: null,
    petImages: {},
    snapshot: null,
    store: null,
    favoriteIds: [],
    configLibrary: EMPTY_CONFIG_LIBRARY,
    memoryEnabled: true,
    negativeStatusEnabled: false,
    quickUndoEnabled: false,
    quickUndoPosition: null,
    teamAnalysisEnabled: false,
    teamAnalysisMembers: [null, null, null, null, null, null],
    typeAnalysisEnabled: false,
    services: null,
    shareSession: null,
  });

  useShareAppMessage(() => shareMessage.current);

  const load = useCallback(async () => {
    const currentLoadId = loadId.current + 1;
    loadId.current = currentLoadId;
    setPageState({
      status: "loading",
      error: null,
      petImages: {},
      snapshot: null,
      store: null,
      favoriteIds: [],
      configLibrary: EMPTY_CONFIG_LIBRARY,
      memoryEnabled: true,
      negativeStatusEnabled: false,
      quickUndoEnabled: false,
      quickUndoPosition: null,
      teamAnalysisEnabled: false,
      teamAnalysisMembers: [null, null, null, null, null, null],
      typeAnalysisEnabled: false,
      services: null,
      shareSession: null,
    });

    try {
      const pageServices = services ?? createDefaultServices();
      const {
        petImages = {},
        snapshot,
      } = await pageServices.dataService.load();
      if (loadId.current !== currentLoadId) {
        return;
      }
      const memoryEnabled =
        pageServices.persistence?.getMemoryEnabled?.() ?? true;
      const typeAnalysisEnabled =
        pageServices.persistence?.getTypeAnalysisEnabled?.() ?? false;
      const negativeStatusEnabled =
        pageServices.persistence?.getNegativeStatusEnabled?.() ?? false;
      const quickUndoEnabled =
        pageServices.persistence?.getQuickUndoEnabled?.() ?? true;
      const quickUndoPosition =
        pageServices.persistence?.getQuickUndoPosition?.() ?? null;
      const teamAnalysisEnabled =
        pageServices.persistence?.getTeamAnalysisEnabled?.() ?? false;
      const damageComparisonEnabled =
        pageServices.persistence?.getDamageComparisonEnabled?.() ?? false;
      const teamAnalysisMembers =
        pageServices.persistence?.getTeamAnalysisMembers?.(snapshot)
        ?? [null, null, null, null, null, null];
      const localState = memoryEnabled
        ? pageServices.persistence?.load(snapshot)
        : null;
      const shareResult = sharePayload
        ? decodeSharePayloadResult(sharePayload, snapshot)
        : null;
      const hasSharedState = Boolean(shareResult?.state?.sides);
      const shareSession = sharePayload
        ? hasSharedState
          ? {
              completeness: shareResult.completeness,
              decodeStatus: shareResult.status,
              direction: shareResult.direction,
              localNegativeStatusEnabled: negativeStatusEnabled,
              localState,
              sharedState: { ...shareResult.state, activeDirection: shareResult.direction },
              status: "preview",
            }
          : {
              completeness: "minimal",
              decodeStatus: "invalid",
              localState,
              sharedState: null,
              status: "invalid",
            }
        : null;
      const favoriteIds =
        pageServices.favoritesRepository?.load(snapshot) ?? [];
      const configLibrary =
        pageServices.configLibraryRepository?.load(snapshot) ??
        EMPTY_CONFIG_LIBRARY;
      const calculatorStore = createCalculatorStore(
        snapshot,
        hasSharedState ? shareSession.sharedState : localState,
      );
      const effectiveNegativeStatusEnabled = hasSharedState
        ? shareResult.state.calculationOptions?.includeNegativeStatusSettlement === true
        : negativeStatusEnabled;
      calculatorStore.dispatch({
        type: "calculation-option/set-negative-status",
        value: effectiveNegativeStatusEnabled,
      });
      setPageState({
        status: "ready",
        error: null,
        petImages,
        snapshot,
        favoriteIds,
        configLibrary,
        memoryEnabled,
        negativeStatusEnabled: effectiveNegativeStatusEnabled,
        quickUndoEnabled,
        quickUndoPosition,
        teamAnalysisEnabled,
        damageComparisonEnabled,
        teamAnalysisMembers,
        typeAnalysisEnabled,
        services: pageServices,
        store: calculatorStore,
        shareSession,
      });
    } catch (error) {
      if (loadId.current !== currentLoadId) {
        return;
      }
      setPageState({
        status: "error",
        error,
        petImages: {},
        snapshot: null,
        store: null,
        favoriteIds: [],
        configLibrary: EMPTY_CONFIG_LIBRARY,
        memoryEnabled: true,
        negativeStatusEnabled: false,
        quickUndoEnabled: false,
        quickUndoPosition: null,
        teamAnalysisEnabled: false,
        teamAnalysisMembers: [null, null, null, null, null, null],
        typeAnalysisEnabled: false,
        services: null,
        shareSession: null,
      });
    }
  }, [services, sharePayload]);

  const updateShareMessage = useCallback((view, state, direction) => {
    shareMessage.current = createShareMessage(view, state, direction);
  }, []);

  useEffect(() => {
    load();
    return () => {
      loadId.current += 1;
    };
  }, [load]);

  useEffect(() => {
    autosave.current?.dispose();
    autosave.current = null;
    if (
      pageState.memoryEnabled &&
      pageState.store &&
      pageState.services?.persistence &&
      !["preview", "invalid"].includes(pageState.shareSession?.status)
    ) {
      autosave.current = createAutosaveController({
        persistence: pageState.services.persistence,
        store: pageState.store,
      });
    }
    const flush = () => autosave.current?.flush();
    Taro.onAppHide?.(flush);
    return () => {
      Taro.offAppHide?.(flush);
      autosave.current?.dispose();
      autosave.current = null;
    };
  }, [
    pageState.memoryEnabled,
    pageState.services,
    pageState.shareSession?.status,
    pageState.store,
  ]);

  useEffect(() => {
    if (
      pageState.status !== "ready" ||
      pageState.shareSession?.status !== "preview" ||
      !pageState.snapshot ||
      !pageState.store
    ) {
      return;
    }
    const state = pageState.store.getState();
    updateShareMessage(
      createCalculationView(
        pageState.snapshot,
        state,
        pageState.shareSession.direction,
      ),
      state,
      pageState.shareSession.direction,
    );
  }, [pageState, updateShareMessage]);

  const returnToLocalCalculation = useCallback(() => {
    const { shareSession: session, snapshot, services, memoryEnabled } = pageState;
    if (!snapshot || !session) return;
    autosave.current?.cancel();
    const enabled = session.localNegativeStatusEnabled ?? pageState.negativeStatusEnabled;
    const store = createCalculatorStore(snapshot, session.localState);
    store.dispatch({ type: "calculation-option/set-negative-status", value: enabled });
    if (session.status === "active") {
      try {
        services?.persistence?.setNegativeStatusEnabled?.(enabled);
        // Accepted edits may already have autosaved over the local snapshot.
        if (memoryEnabled && session.localState && session.start !== pageState.store.getState()) {
          services?.persistence?.save(store.getState());
        }
      } catch {
        Taro.showToast({ icon: "none", title: "本机配置未能保存" });
      }
    }
    setPageState({ ...pageState, shareSession: null, negativeStatusEnabled: enabled, store });
  }, [pageState]);

  const continueSharedCalculation = useCallback(() => {
    if (pageState.shareSession?.status !== "preview") return;
    pageState.services?.persistence?.setNegativeStatusEnabled?.(
      pageState.negativeStatusEnabled,
    );
    setPageState((current) => current.shareSession?.status === "preview"
      ? {
          ...current,
          shareSession: { ...current.shareSession, status: "active", start: current.store.getState(), revision: 0 },
        }
      : current);
  }, [pageState]);

  const restoreSharedSnapshot = useCallback(() => {
    if (
      pageState.shareSession?.status !== "active" ||
      !pageState.store ||
      !pageState.shareSession.sharedState
    ) return;
    const enabled = pageState.shareSession.sharedState.calculationOptions
      ?.includeNegativeStatusSettlement === true;
    try {
      pageState.services?.persistence?.setNegativeStatusEnabled?.(enabled);
      pageState.store.dispatch({
        type: "state/replace",
        value: pageState.shareSession.sharedState,
      });
      setPageState((current) => current.store === pageState.store
        ? {
            ...current, negativeStatusEnabled: enabled,
            shareSession: { ...current.shareSession, revision: current.shareSession.revision + 1 },
          }
        : current);
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "分享配置恢复失败，请重试",
      })).catch(() => {});
    }
  }, [pageState]);

  const favoriteTicket = useRef(0);
  const toggleFavorite = useCallback(async (spiritId, configuration) => {
    const ticket = ++favoriteTicket.current;
    const { services, snapshot, store } = pageState;
    const favorites = services?.favoritesRepository;
    const keys = [MINIAPP_FAVORITES_KEY];
    try {
      const favoriteIds = favorites.toggle(spiritId);
      const added = favoriteIds.includes(spiritId);
      let configLibrary = pageState.configLibrary;
      if (added && configuration?.spiritId === spiritId && !configuration.battleForm &&
          !configLibrary.entries.some(entry => entry.spiritId === spiritId)) {
        try {
          configLibrary = services.configLibraryRepository.saveAllocation(configuration, snapshot);
          keys.push(MINIAPP_CONFIG_LIBRARY_KEY);
        } catch (error) {
          favorites.toggle(spiritId);
          throw error;
        }
      }
      setPageState(current => current.store === store ? { ...current, favoriteIds, configLibrary } : current);
      const ok = await (Taro.confirmStorageSave?.(keys) ?? true);
      if (ticket !== favoriteTicket.current) return;
      if (!ok) return retryWrite(keys);
      Taro.showToast({ icon: "none", title: added ? "已收藏" : "已取消收藏" });
    } catch {
      Taro.showToast({ icon: "none", title: "收藏保存失败，请重试" });
    }
  }, [pageState]);

  const savePresetAllocation = useCallback((configuration) => {
    if (configuration.battleForm) return false;
    const { services, snapshot, store } = pageState;
    try {
      const configLibrary = services.configLibraryRepository.saveAllocation(configuration, snapshot);
      setPageState(current => current.store === store ? { ...current, configLibrary } : current);
      return Taro.confirmStorageSave?.(MINIAPP_CONFIG_LIBRARY_KEY) ?? true;
    } catch {
      return false;
    }
  }, [pageState]);

  const changeMemoryEnabled = useCallback((enabled) => {
    try {
      autosave.current?.cancel();
      pageState.services?.persistence?.setMemoryEnabled?.(enabled);
      if (enabled && pageState.store) {
        pageState.services?.persistence?.save(pageState.store.getState());
      }
      setPageState((current) => current.store === pageState.store
        ? { ...current, memoryEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "配置记忆设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const importCommonConfigLibrary = useCallback(async (alsoFavorite = false) => {
    try {
      if (
        pageState.configLibrary.commonConfig?.bundleId
        === COMMON_SPIRIT_CONFIG_BUNDLE_ID
      ) {
        return null;
      }
      const repository = pageState.services?.configLibraryRepository;
      if (!repository) {
        throw new TypeError("常用精灵配置仓库尚未就绪");
      }
      const parsed = repository.preview(
        COMMON_SPIRIT_CONFIG_JSON,
        pageState.snapshot,
      );
      const imported = repository.commit(parsed, pageState.snapshot, {
        alsoFavorite: alsoFavorite === true,
        legacyEntrySignatures: LEGACY_COMMON_CONFIG_ENTRY_SIGNATURES,
      });
      setPageState((current) => current.store === pageState.store
        ? {
            ...current,
            configLibrary: {
              commonConfig: imported.commonConfig,
              entries: imported.entries,
              schemaVersion: imported.schemaVersion,
            },
            favoriteIds: imported.favorites,
          }
        : current);
      const keys = [MINIAPP_CONFIG_LIBRARY_KEY];
      if (alsoFavorite === true) keys.push(MINIAPP_FAVORITES_KEY);
      if (Taro.confirmStorageSave && !await Taro.confirmStorageSave(keys)) {
        await retryWrite(keys);
        return null;
      }
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: pageState.configLibrary.entries.length > 0
          ? `更新 ${imported.preview.added + imported.preview.overwritten}，共 ${imported.entries.length}`
          : `已导入 ${imported.entries.length} 只精灵`,
      })).catch(() => {});
      return imported;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2800,
        icon: "none",
        title: "常用精灵配置导入失败，请重试",
      })).catch(() => {});
      return null;
    }
  }, [pageState]);

  const changeTypeAnalysisEnabled = useCallback((enabled) => {
    try {
      pageState.services?.persistence?.setTypeAnalysisEnabled?.(enabled);
      setPageState((current) => current.store === pageState.store
        ? { ...current, typeAnalysisEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "属性分析设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const changeNegativeStatusEnabled = useCallback((enabled) => {
    try {
      pageState.services?.persistence?.setNegativeStatusEnabled?.(enabled);
      pageState.store?.dispatch({
        type: "calculation-option/set-negative-status",
        value: enabled,
      });
      setPageState((current) => current.store === pageState.store
        ? { ...current, negativeStatusEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "负面状态结算设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const changeQuickUndoEnabled = useCallback((enabled) => {
    try {
      pageState.services?.persistence?.setQuickUndoEnabled?.(enabled);
      setPageState((current) => current.store === pageState.store
        ? { ...current, quickUndoEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "快捷撤回设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const changeQuickUndoPosition = useCallback((position) => {
    try {
      const saved = pageState.services?.persistence
        ?.setQuickUndoPosition?.(position) ?? position;
      setPageState((current) => current.store === pageState.store
        ? { ...current, quickUndoPosition: saved }
        : current);
      return saved;
    } catch {
      return null;
    }
  }, [pageState]);

  const changeTeamAnalysisEnabled = useCallback((enabled) => {
    try {
      pageState.services?.persistence?.setTeamAnalysisEnabled?.(enabled);
      setPageState((current) => current.store === pageState.store
        ? { ...current, teamAnalysisEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "队伍分析设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const changeDamageComparisonEnabled = useCallback((enabled) => {
    try {
      pageState.services?.persistence?.setDamageComparisonEnabled?.(enabled);
      setPageState((current) => current.store === pageState.store
        ? { ...current, damageComparisonEnabled: enabled }
        : current);
      return true;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "承伤对比设置失败，请重试",
      })).catch(() => {});
      return false;
    }
  }, [pageState]);

  const changeTeamAnalysisMembers = useCallback((members) => {
    try {
      const saved = pageState.services?.persistence
        ?.setTeamAnalysisMembers?.(members, pageState.snapshot)
        ?? members;
      setPageState((current) => current.store === pageState.store
        ? { ...current, teamAnalysisMembers: saved }
        : current);
      return saved;
    } catch {
      Promise.resolve(Taro.showToast({
        duration: 2400,
        icon: "none",
        title: "队伍成员保存失败，请重试",
      })).catch(() => {});
      return null;
    }
  }, [pageState]);

  const resetCurrentPage = useCallback(async () => {
    const confirmation = await Taro.showModal({
      title: "重置本页",
      content: "将恢复当前页面的默认计算参数，收藏不会删除。",
      confirmText: "确认重置",
      cancelText: "取消",
    });
    if (!confirmation?.confirm) {
      return false;
    }

    autosave.current?.cancel();
    pageState.store?.reset();
    autosave.current?.cancel();
    if (pageState.memoryEnabled && pageState.store) {
      pageState.services?.persistence?.save(pageState.store.getState());
    }
    Promise.resolve(Taro.showToast({
      duration: 1500,
      icon: "success",
      title: "已重置本页参数",
    })).catch(() => {});
    return true;
  }, [pageState]);

  if (pageState.status === "loading") {
    return <LoadingState />;
  }
  if (pageState.status === "error") {
    return <ErrorState message={pageState.error?.message} onRetry={load} />;
  }

  if (pageState.shareSession?.status === "invalid") {
    return (
      <View className="page">
        <SharedResultPage
          onOpenLocal={returnToLocalCalculation}
          status="invalid"
        />
      </View>
    );
  }

  if (pageState.shareSession?.status === "preview") {
    const sharedState = pageState.store.getState();
    return (
      <View className="page">
        <SharedResultPage
          completeness={pageState.shareSession.completeness}
          onContinue={continueSharedCalculation}
          onReturnLocal={returnToLocalCalculation}
          petImages={pageState.petImages}
          snapshot={pageState.snapshot}
          state={sharedState}
          status="preview"
          direction={pageState.shareSession.direction}
          view={createCalculationView(
            pageState.snapshot,
            sharedState,
            pageState.shareSession.direction,
          )}
        />
      </View>
    );
  }

  const calculator = (
    <View className={`page page--season-${seasonTheme.id}${classicCalculatorColorsEnabled ? " page--classic-calculator-colors" : ""}${compactDemo ? " page--compact-demo" : ""}${foldQuick ? " fold-quick" : ""}`}
      style={resultBarHeight ? { "--result-bar-space": `${resultBarHeight}px` } : undefined}>
      <SeasonBackdrop seasonId={seasonTheme.id} />
      <AppHeader
        classicCalculatorColorsEnabled={classicCalculatorColorsEnabled}
        onClassicCalculatorColorsChange={(value) => setClassicCalculatorColorsEnabled(writeClassicCalculatorColors(value, createStorageAdapter(createRuntimeTaro())))}
        seasonTheme={seasonTheme}
        onSeasonThemeChange={(value) => setSeasonTheme(writeSeasonTheme(value, createStorageAdapter(createRuntimeTaro()), Math.random, seasonTheme.id))}
        damageComparisonEnabled={pageState.damageComparisonEnabled === true}
        onDamageComparisonChange={changeDamageComparisonEnabled}
        commonConfigCount={pageState.configLibrary.entries.length}
        configLibrary={pageState.configLibrary}
        commonPresetCount={EXPANDED_COMMON_SPIRIT_CONFIG.entries.length}
        commonConfigStatus={
          pageState.configLibrary.commonConfig?.bundleId
            === COMMON_SPIRIT_CONFIG_BUNDLE_ID
            ? "current"
            : pageState.configLibrary.entries.length > 0
              ? "update"
              : "available"
        }
        dataVersion={[
          pageState.snapshot.meta?.seasonId ?? "S6",
          pageState.snapshot.meta?.catalogVersion
            ?? pageState.snapshot.meta?.bwikiRevision
            ?? pageState.snapshot.meta?.snapshotVersion,
        ].filter(Boolean).join(" · ") || pageState.snapshot.meta?.id}
        memoryEnabled={pageState.memoryEnabled}
        negativeStatusEnabled={pageState.negativeStatusEnabled}
        onImportCommonConfig={importCommonConfigLibrary}
        onMemoryChange={changeMemoryEnabled}
        onNegativeStatusChange={changeNegativeStatusEnabled}
        onQuickUndoChange={changeQuickUndoEnabled}
        onReset={resetCurrentPage}
        onOpenTool={async (key) => {
          if (key === "library") {
            const { snapshot, petImages, store, services, configLibrary, favoriteIds } = pageState;
            await openLibrary({
              snapshot, petImages, store, services, configLibrary, favoriteIds,
              onLibraryChange: ({ configLibrary, favoriteIds }) => {
                setPageState((current) => current.store === store ? { ...current, configLibrary, favoriteIds } : current);
              },
            });
            return;
          }
          if (key === "squad") {
            const { snapshot, petImages, store, services, configLibrary, teamAnalysisMembers } = pageState;
            await openSquad({ snapshot, petImages, store, services, configLibrary, teamAnalysisMembers,
              onTeamAnalysisMembersChange: changeTeamAnalysisMembers });
            return;
          }
          try {
            await openTool(key, pageState.store?.getState(), pageState.configLibrary);
          } catch {
            Taro.showToast({ icon: "none", title: "工具打开失败，请重试" });
          }
        }}
        onOpenRanking={(kind) => openRanking({
          kind, snapshot: pageState.snapshot, petImages: pageState.petImages,
          filters: rankingFilters.current[kind], season: seasonTheme.id, classicCalculatorColorsEnabled,
        })}
        onTeamAnalysisChange={changeTeamAnalysisEnabled}
        onTypeAnalysisChange={changeTypeAnalysisEnabled}
        quickUndoEnabled={pageState.quickUndoEnabled}
        teamAnalysisEnabled={pageState.teamAnalysisEnabled}
        typeAnalysisEnabled={pageState.typeAnalysisEnabled}
      />
      {pageState.shareSession?.status === "active" ? (
        <SharedSessionStrip
          onRestore={restoreSharedSnapshot}
          onReturnLocal={returnToLocalCalculation}
        />
      ) : null}
      <BattleWorkspace
        foldQuick={foldQuick}
        key={pageState.shareSession?.revision ?? "local"}
        initialDirection={pageState.shareSession?.direction ?? "forward"}
        onResultBarHeightChange={measureResult}
        damageComparisonEnabled={pageState.damageComparisonEnabled === true}
        compactDemo={compactDemo}
        configPresetsBySpirit={configPresetsBySpirit(
          pageState.configLibrary.entries,
        )}
        favoriteIds={pageState.favoriteIds}
        onFavoriteToggle={toggleFavorite}
        onPresetAllocationChange={savePresetAllocation}
        onQuickUndoPositionChange={changeQuickUndoPosition}
        onShareChange={updateShareMessage}
        negativeStatusEnabled={pageState.negativeStatusEnabled}
        petImages={pageState.petImages}
        quickUndoEnabled={pageState.quickUndoEnabled}
        quickUndoPosition={pageState.quickUndoPosition}
        showSkillIcons={skillIconsEnabled}
        showTypeAnalysis={pageState.typeAnalysisEnabled}
        snapshot={pageState.snapshot}
        store={pageState.store}
        teamAnalysisEnabled={pageState.teamAnalysisEnabled}
        teamAnalysisMembers={pageState.teamAnalysisMembers}
        onTeamAnalysisMembersChange={changeTeamAnalysisMembers}
      />
    </View>
  );
  return (
    <FormPreferenceProvider
      storage={createStorageAdapter(createRuntimeTaro())}
      onError={(title) => Taro.showToast({ icon: "none", title })}
    >
      {calculator}
    </FormPreferenceProvider>
  );
}
