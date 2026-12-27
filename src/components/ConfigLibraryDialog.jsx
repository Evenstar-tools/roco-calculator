import { localizeGlobalSpirit, localizeGlobalSkill } from "../runtime/global-entity-localization.js";
import { useLocale } from "../i18n/LocaleContext.jsx";
import { localizeToolText } from "../i18n/useToolLocale.js";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../hooks/useModalFocus.js";
import { getNature, NATURES } from "../domain/natures.js";
import { usePresetBrowseMode } from "./PresetBrowseMode.jsx";

import { POPULAR_CONFIG_COUNT } from "../data/preset-metadata.js";
import { SpiritImage } from "./SpiritImage.jsx";
const PRIMARY_PREVIEW_ROWS = [
  ["same", "相同"],
  ["different", "不同"],
  ["added", "新增"],
];
const ISSUE_PREVIEW_ROWS = [
  ["repairedEntries", "兼容修复"],
  ["missingSpirits", "缺失精灵"],
  ["missingSkills", "失效技能槽"],
  ["unknownTraitFields", "未知特性字段"],
  ["invalidEntries", "无效配置"],
  ["duplicateEntries", "文件内重复"],
];
const ISSUE_LABELS = Object.fromEntries(ISSUE_PREVIEW_ROWS);

// Only format parser-owned labels; imported IDs and configuration values stay intact.
function issueText(source, t, locale) {
  const patterns = [
    [/^无法识别性格 (.+)$/, "无法识别性格 {value}", ([value]) => ({ value: value === "空" ? t("空") : value })],
    [/^(.+)个体 (.+) 不在 0～60$/, "{stat}个体 {value} 不在 0～60", ([stat, value]) => ({ stat: t(stat), value: value === "空" ? t("空") : value })],
    [/^技能槽有 (\d+) 个，当前形态需要 (\d+) 个$/, "技能槽有 {count} 个，当前形态需要 {required} 个", ([count, required]) => ({ count, required })],
    [/^已保留原四技能，并补齐 (\d+) 个空技能槽$/, "已保留原四技能，并补齐 {count} 个空技能槽", ([count]) => ({ count })],
    [/^第 (\d+) 槽技能 (.+) 已失效$/, "第 {index} 槽技能 {id} 已失效", ([index, id]) => ({ index, id })],
    [/^无法识别特性字段：(.+)$/, "无法识别特性字段：{fields}", ([fields]) => ({ fields })],
  ];
  return String(source ?? "").split("；").map((part) => {
    for (const [pattern, key, values] of patterns) {
      const match = part.match(pattern);
      if (match) return t(key, values(match.slice(1)));
    }
    return t(part);
  }).join(locale === "en" ? "; " : "；");
}

function ConfigEntryList({ entries, emptyMessage, skillById, spiritById, stableHeight = false }) {
  const { serverId } = useRuntime();
  const { t } = useLocale();
  return (
    <ul
      className={`config-library-entry-list${stableHeight ? " config-library-entry-list--searchable" : ""}${entries.length === 0 ? " is-empty" : ""}`}
      id="config-library-entries"
    >
      {entries.length === 0 && emptyMessage ? (
        <li className="config-library-entry-empty">{emptyMessage}</li>
      ) : null}
      {entries.map((entry) => {
        const spirit = spiritById.get(entry.spiritId);
        const spiritName = spirit?.fullName ?? entry.spiritId;
        const nature = serverId === "cn" ? getNature(entry.natureId) : NATURES.find(({ id }) => id === entry.natureId);
        const natureName = nature ? t(nature.name) : entry.natureId ?? t("未设置");
        return (
          <li className="config-library-entry" key={entry.spiritId}>
            {spirit?.asset?.localUrl ? (
              <SpiritImage name={spiritName}
                alt={spiritName}
                loading="lazy"
                src={spirit.asset.localUrl}
              />
            ) : null}
            <div className="config-library-entry-main">
              <div className="config-library-entry-heading">
                <strong>{spiritName}</strong>
                <span>{t("性格 {nature}", { nature: natureName })}</span>
              </div>
              <ol className="config-library-entry-skills">
                {entry.skills.map((skillId, index) => (
                  <li key={`${entry.spiritId}:skill:${index}`}>
                    <span>{index + 1}</span>
                    <strong>{skillById.get(skillId)?.name ?? skillId ?? t("空")}</strong>
                  </li>
                ))}
              </ol>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ConfigLibraryDialog({
  error,
  exportSummary,
  popularConfigCount = POPULAR_CONFIG_COUNT,
  mode,
  onClose,
  onConfirmImport,
  onCopy,
  onExport,
  onFile,
  onStartImport,
  parsed,
  snapshot,
}) {
  const { t, locale, typeName } = useLocale();
  const { serverId } = useRuntime();
  const dialogRef = useRef(null);
  const presetBrowse = usePresetBrowseMode();
  const entrySearchRef = useRef(null);
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState("");
  const [entriesExpanded, setEntriesExpanded] = useState(false);
  const [entryQuery, setEntryQuery] = useState("");
  const [importIssuesExpanded, setImportIssuesExpanded] = useState(false);

  useModalFocus(Boolean(mode), dialogRef, onClose);

  useEffect(() => {
    // 切换导出摘要或对话框模式时收回折叠，避免沿用上一份列表的展开态。
    /* eslint-disable react-hooks/set-state-in-effect -- 重置局部 UI，改渲染期 setState 会打断当前预览 */
    setFileName("");
    setEntriesExpanded(false);
    setEntryQuery("");
    setImportIssuesExpanded(false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [exportSummary, mode]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- 新解析结果应重置对应的局部预览状态 */
    setEntryQuery("");
    setImportIssuesExpanded(false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [parsed]);

  useEffect(() => {
    if (mode === "popular" && entriesExpanded) entrySearchRef.current?.focus();
  }, [entriesExpanded, mode]);

  if (!mode) return null;
  const isExport = mode === "export";
  const isPopular = mode === "popular";
  const dialogTitle = isExport
    ? t("配置库导入导出")
    : isPopular
      ? t("常用精灵配置")
      : t("配置库导入");
  const sourceEntries = isExport
    ? exportSummary?.library?.entries ?? []
    : isPopular
      ? parsed?.entries ?? []
      : [];
  const spiritById = new Map(
    (snapshot?.spirits ?? []).map((spirit) => [spirit.id, serverId === "global" ? localizeGlobalSpirit(spirit, locale, (snapshot?.traits ?? []).filter((trait) => spirit.traitIds?.includes(trait.id))) : spirit]),
  );
  const skillById = new Map(
    (snapshot?.skills ?? []).map((skill) => [skill.id, serverId === "global" ? localizeGlobalSkill(skill, locale) : skill]),
  );
  function differenceField(field) {
    const skill = field.match(/^技能(\d+)$/);
    if (skill) return t("技能{index}", { index: skill[1] });
    const stat = field.match(/^(.+)个体$/);
    if (stat) return t("{label}个体", { label: t(stat[1]) });
    const trait = field.match(/^特性·(.+)$/);
    return trait ? t("特性·{label}", { label: localizeToolText(trait[1], locale) }) : t(field);
  }
  function differenceValue(field, value) {
    if (locale === "zh-CN") return value;
    if (/^技能\d+$/.test(field)) {
      const skill = snapshot?.skills?.find((entry) => `${entry.name}${entry.type ? `（${entry.type}）` : ""}` === value);
      if (skill) return `${skillById.get(skill.id).name}${skill.type ? locale === "ja" ? `（${typeName(skill.type)}）` : ` (${typeName(skill.type)})` : ""}`;
      return value === "空" ? t("空") : value;
    }
    return t(value);
  }
  const entryDexNo = (entry) => {
    const value = Number(spiritById.get(entry.spiritId)?.dexNo);
    return Number.isFinite(value) && value > 0 ? value : Infinity;
  };
  const listedEntries = isPopular
    ? [...sourceEntries].sort((left, right) => entryDexNo(left) - entryDexNo(right))
    : sourceEntries;
  const normalizedEntryQuery = entryQuery.trim().toLocaleLowerCase(locale);
  const visibleEntries = isPopular && normalizedEntryQuery
    ? listedEntries.filter((entry) => {
      const spirit = spiritById.get(entry.spiritId);
      return [spirit?.fullName ?? entry.spiritId, ...(spirit?.aliases ?? [])]
        .some((name) => name.toLocaleLowerCase(locale).includes(normalizedEntryQuery));
    })
    : listedEntries;
  const importIssues = parsed
    ? ISSUE_PREVIEW_ROWS.filter(([key]) => Number(parsed.preview[key]) > 0)
    : [];
  const importIssueCount = importIssues.reduce(
    (total, [key]) => total + Number(parsed.preview[key]),
    0,
  );
  const importIssueDetails = parsed?.issueDetails ?? [];
  const updateCount = (parsed?.preview.added ?? 0) + (parsed?.preview.updated ?? 0);
  const importOnly = updateCount > 0 && !(parsed?.preview.updated > 0) && !parsed?.preview.different;
  const exportedFavoriteCount = exportSummary?.library?.favoriteSpiritIds?.length ?? exportSummary?.library?.favorites?.length ?? 0;
  const canExport = (exportSummary?.exportedCount ?? 0) > 0 || exportedFavoriteCount > 0;
  const showCopy = isExport && canExport && Boolean(exportSummary?.downloadStatus);
  const canImport = Boolean(parsed) && (updateCount > 0 || parsed.preview.favoritesAdded > 0);
  const importChanges = [...(parsed?.changes ?? [])].sort((left, right) => entryDexNo(left) - entryDexNo(right));

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section
        aria-label={dialogTitle}
        aria-modal="true"
        className={`share-dialog config-library-dialog${isPopular && entriesExpanded ? " config-library-dialog--popular-expanded" : ""}`}
        data-popular={isPopular || undefined}
        ref={dialogRef}
        role="dialog"
      >
        <h2>{dialogTitle}</h2>
        {isExport ? (
          <>
            <div className="config-library-summary">
              <strong>{t(serverId === "global" || (exportedFavoriteCount && !exportSummary?.exportedCount) ? "可导出 {count} 份配置 · {favorites} 项收藏" : "可导出 {count} 只精灵", { count: exportSummary?.exportedCount ?? 0, favorites: exportedFavoriteCount })}</strong>
              <dl className="config-library-summary-details">
                {serverId === "global" ? <><div><dt>{t("配置")}</dt><dd>{exportSummary?.exportedCount ?? 0}</dd></div><div><dt>{t("手动收藏")}</dt><dd>{exportedFavoriteCount}</dd></div></> : <>
                <div>
                  <dt>{t("手动收藏")}</dt>
                  <dd>{exportSummary?.manualConfiguredCount ?? 0}</dd>
                </div>
                <div>
                  <dt>{t("自动识别")}</dt>
                  <dd>{exportSummary?.autoIncludedCount ?? 0}</dd>
                </div>
                <div>
                  <dt>{t(exportSummary?.library?.favoriteSpiritIds ? "仅收藏" : "跳过")}</dt>
                  <dd>{exportSummary?.skippedUnconfiguredCount ?? 0}</dd>
                </div>
                </>}
              </dl>
              {listedEntries.length > 0 ? (
                <button
                  aria-controls="config-library-entries"
                  aria-expanded={entriesExpanded}
                  aria-label={entriesExpanded ? t("收起精灵和技能") : t("查看精灵和技能")}
                  className="config-library-summary-toggle"
                  onClick={() => setEntriesExpanded((expanded) => !expanded)}
                  type="button"
                >
                  {entriesExpanded ? t("收起清单") : t("查看精灵和技能")}
                </button>
              ) : null}
            </div>
            {entriesExpanded ? (
              <ConfigEntryList
                entries={listedEntries}
                skillById={skillById}
                spiritById={spiritById}
              />
            ) : null}
            {showCopy ? (
              exportSummary.downloadStatus === "blocked"
                ? <p className="config-library-error" role="alert">{t("下载受限，可复制后另存为 .json 文件。")}</p>
                : <p>{t("没收到文件？可复制后另存为 .json 文件。")}</p>
            ) : (
              <p>{t(serverId === "cn" ? "包含手动收藏和绿色完整配置的性格、个体、四技能与特性。" : "导出包含性格、个体、技能和收藏。")}</p>
            )}
          </>
        ) : (
          <div className="config-library-import-body">
            {isPopular ? (
              <div className="popular-config-summary">
                <div>
                  <strong>{t("PVP 热门配置 · {count} 只", { count: serverId === "global" ? (parsed?.entries?.length ?? "—") : popularConfigCount })}</strong>
                  <span>{t("安装后可离线导入")}</span>
                </div>
                {listedEntries.length > 0 ? (
                  <button
                    aria-controls="config-library-entries"
                    aria-expanded={entriesExpanded}
                    aria-label={entriesExpanded ? t("收起精灵和技能") : t("查看精灵和技能")}
                    className="config-library-summary-toggle"
                    onClick={() => setEntriesExpanded((expanded) => !expanded)}
                    type="button"
                  >
                    {entriesExpanded ? t("收起清单") : t("查看精灵和技能")}
                  </button>
                ) : null}
              </div>
            ) : (
              <div>
                <button className="secondary-action" type="button" onClick={() => fileRef.current?.click()}>
                  {t("选择配置库 JSON（最大 5 MB）")}
                </button>
                <input
                  ref={fileRef}
                  hidden
                  accept="application/json,.json"
                  aria-label={t("选择配置库文件")}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setFileName(file.name);
                    onFile?.(file);
                  }}
                  type="file"
                />
                {fileName ? <p className="config-library-note" style={{ overflowWrap: "anywhere" }}>{fileName}</p> : null}
              </div>
            )}
            {isPopular && entriesExpanded ? (
              <div className="config-library-search">
                <label className="config-library-search-field">
                  <span>{t("精灵名")}</span>
                  <input
                    aria-label={t("搜索精灵名")}
                    onChange={(event) => setEntryQuery(event.target.value)}
                    placeholder={t("输入精灵名查找")}
                    ref={entrySearchRef}
                    type="search"
                    value={entryQuery}
                  />
                </label>
                <strong aria-live="polite" className="config-library-search-count">
                  {visibleEntries.length} / {listedEntries.length}
                </strong>
                <button
                  className="secondary-action config-library-search-clear"
                  disabled={!entryQuery.trim()}
                  onClick={() => {
                    setEntryQuery("");
                    entrySearchRef.current?.focus();
                  }}
                  type="button"
                >
                  {t("清除")}
                </button>
              </div>
            ) : null}
            {entriesExpanded ? (
              <ConfigEntryList
                emptyMessage={isPopular ? t("没有匹配的精灵") : undefined}
                entries={isPopular ? visibleEntries : listedEntries}
                skillById={skillById}
                spiritById={spiritById}
                stableHeight={isPopular}
              />
            ) : null}
            {parsed ? (
              <>
                <dl className="config-library-preview config-library-primary-preview">
                  {PRIMARY_PREVIEW_ROWS.map(([key, label]) => (
                    <div key={key}>
                      <dt>{t(label)}</dt>
                      <dd>{parsed.preview[key] ?? 0}</dd>
                    </div>
                  ))}
                </dl>
                {parsed.preview.favoritesAdded > 0 ? <p className="config-library-note">{t("新增收藏 {count} 只", { count: parsed.preview.favoritesAdded })}</p> : null}
                {importChanges.length > 0 ? (
                  <ul className="config-library-issue-details config-library-changes" aria-label={t("配置变动项目")}>
                    {importChanges.map((change) => (
                      <li key={change.spiritId}>
                        <div className="config-library-issue-heading">
                          <strong>{spiritById.get(change.spiritId)?.fullName ?? change.spiritName}</strong>
                          <span>{change.status === "added" ? t("新增 · 将导入") : change.canUpdate ? t("不同 · 将更新") : t("不同 · 保留手改")}</span>
                        </div>
                        {change.differences.map((difference) => (
                          <p key={difference.field}>{t("{field}：本地 {local}；导入 {incoming}", { field: differenceField(difference.field), local: differenceValue(difference.field, difference.local), incoming: differenceValue(difference.field, difference.incoming) })}</p>
                        ))}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {importIssueCount === 0 ? (
                  <p className="config-library-check-ok">
                    {t("检查通过，未发现兼容问题")}
                  </p>
                ) : (
                  <div className="config-library-issues">
                    <button
                      aria-controls="config-library-import-issues"
                      aria-expanded={importIssuesExpanded}
                      className="config-library-issues-toggle"
                      onClick={() => setImportIssuesExpanded((expanded) => !expanded)}
                      type="button"
                    >
                      {t("检查详情（{count} 项）", { count: importIssueCount })}
                    </button>
                    {importIssuesExpanded ? (
                      <div id="config-library-import-issues">
                        <dl className="config-library-preview config-library-issue-preview">
                          {importIssues.map(([key, label]) => (
                            <div key={key}>
                              <dt>{t(label)}</dt>
                              <dd>{parsed.preview[key]}</dd>
                            </div>
                          ))}
                        </dl>
                        {importIssueDetails.length > 0 ? (
                          <ul className="config-library-issue-details">
                            {importIssueDetails.map((detail, index) => (
                              <li key={`${detail.type}:${detail.entryIndex}:${detail.spiritId ?? index}`}>
                                <div className="config-library-issue-heading">
                                  <strong>{spiritById.get(detail.spiritId)?.fullName ?? (detail.spiritName === "无法识别的配置" ? t(detail.spiritName) : detail.spiritName)}</strong>
                                  <span>
                                    {t("文件第 {index} 条 · {type}", { index: detail.entryIndex, type: t(ISSUE_LABELS[detail.type] ?? "检查项") })}
                                  </span>
                                </div>
                                <p>{issueText(detail.reason, t, locale)}</p>
                                <small>{issueText(detail.action, t, locale)}</small>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {parsed.preview.duplicateEntries > 0 ? (
                          <p className="config-library-note">
                            {t("同一精灵在文件内出现多次，采用最后一条有效配置。")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
                <p className="config-library-note">
                  {parsed.preview.same > 0 && !parsed.preview.different && !parsed.preview.added
                    ? t("全部配置与本地一致，无需更新。")
                    : importOnly
                      ? t("将新增 {count} 份配置。", { count: parsed.preview.added })
                      : t("旧预设更新，手改配置保留，相同跳过。")}
                  {locale === "en" ? " " : ""}{t("队伍与当前页面不会改变。")}
                </p>
              </>
            ) : (
              <p>{isPopular ? t("正在检查内置配置…") : t("选择文件后先校验，不会立即写入。")}</p>
            )}
          </div>
        )}
        {error && !/permission denied/i.test(error) ? (
          <p className="config-library-error" role="alert">{error}</p>
        ) : null}
        <div className={isExport ? "dialog-actions config-library-export-actions" : "dialog-actions"}>
          {isPopular ? (
            <label className="config-library-preset-toggle" title={t("展开精灵列表时浏览预设与手动收藏；输入文字仍搜索全部精灵")}>
              <input
                type="checkbox"
                role="switch"
                checked={presetBrowse.enabled}
                onChange={(event) => presetBrowse.setEnabled(event.target.checked)}
              />
              <span>{t("仅预览配置项")}</span>
            </label>
          ) : null}
          {isExport ? (
            <>
              <button className={`secondary-action${showCopy || !canExport ? " secondary-panel-primary" : ""}`}
                onClick={showCopy ? onCopy : onStartImport} type="button">
                {showCopy ? t("一键复制") : t("导入")}
              </button>
              <button className={`secondary-action${showCopy ? "" : " secondary-panel-primary"}`}
                disabled={!canExport} onClick={onExport} type="button">
                {showCopy ? t("重新下载") : t("导出")}
              </button>
            </>
          ) : (
            <button className="secondary-action secondary-panel-primary"
              disabled={!canImport} onClick={onConfirmImport} type="button">
              {!parsed ? t("导入") : updateCount > 0 ? t(importOnly ? "导入配置（{count}）" : "更新配置（{count}）", { count: updateCount }) : parsed?.preview.favoritesAdded > 0 ? t("添加收藏（{count}）", { count: parsed.preview.favoritesAdded }) : parsed?.preview.different > 0 ? t("手改配置已保留") : t("已是最新")}
            </button>
          )}
          <button className="secondary-action" onClick={onClose} type="button">
            {showCopy ? t("完成") : t("取消")}
          </button>
        </div>
      </section>
    </div>
  );
}
