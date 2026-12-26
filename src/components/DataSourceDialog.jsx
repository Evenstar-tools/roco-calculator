import { useLocale } from "../i18n/LocaleContext.jsx";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { useEffect, useRef, useState } from "react";
import { GLOBAL_RELEASE_SUMMARY } from "../data/global-release-summary.js";
import { FEATURED_USER_RELEASE } from "../data/user-release-notes.js";
import { getCachedUserReleaseHistory, loadUserReleaseHistory } from "../data/load-user-release-history.js";

const BWIKI_URL = "https://wiki.biligame.com/nrc/";
const BWIKI_LICENSE_URL =
  "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans";
export const FEEDBACK_QQ = "1215583051";
const FEEDBACK_EMAIL = "1215583051@qq.com";
const FEEDBACK_BILIBILI_URL =
  "https://space.bilibili.com/9281359?spm_id_from=333.1007.0.0";
const ACKNOWLEDGED_CREATORS = [
  { name: "夜降__", url: "https://space.bilibili.com/80872" },
  { name: "Dr_卡特拉", url: "https://space.bilibili.com/24389699" },
  { name: "筠与玲珑", url: "https://space.bilibili.com/3494365733325294" },
  { name: "魔侠陈浪", url: "https://space.bilibili.com/3546852433594934" },
];
const REFERENCE_SITES = [
  { name: "Roco Showdown", url: "https://rocopvp.tzrain.wiki/" },
  { name: "洛克王国 PVP 伤害计算器", url: "https://lovepvp.top/" },
];
const FEATURED_RELEASE_SUMMARY = {
  ...FEATURED_USER_RELEASE,
  highlights:
    FEATURED_USER_RELEASE.summaryHighlights ??
    FEATURED_USER_RELEASE.highlights.slice(0, 3),
  sections: FEATURED_USER_RELEASE.summarySections,
};

function ReleaseItem({ release, current = false }) {
  const { t } = useLocale();
  const { serverId } = useRuntime();
  if (serverId === "global") return <article className="data-source-release"><h3>{t(GLOBAL_RELEASE_SUMMARY.title)}</h3><span>{GLOBAL_RELEASE_SUMMARY.date}</span><p>{t(GLOBAL_RELEASE_SUMMARY.description)}</p><ul>{GLOBAL_RELEASE_SUMMARY.items.map((item) => <li key={item.id}><strong>{t(item.title)}</strong> · {t(item.description)}</li>)}</ul></article>;
  return (
    <article
      className={current
        ? "data-source-release data-source-release--current"
        : "data-source-release"}
    >
      <div className="data-source-release__heading">
        <div>
          <h3>{release.title}</h3>
          {release.date ? <span>{release.date}</span> : null}
        </div>
        <b>{release.version}</b>
      </div>
      {release.sections?.length ? (
        <div className="data-source-release__sections">
          {release.sections.map((section) => (
            <section
              className={`data-source-release__section data-source-release__section--${section.kind}`}
              key={`${section.kind}-${section.label}`}
            >
              <h4>{section.label}</h4>
              <ul>
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul>
          {release.highlights.map((highlight) => (
            <li key={highlight}>{highlight}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

function ReleaseNotesView({ onBack, onClose }) {
  const { t } = useLocale();
  const { serverId } = useRuntime();
  const [releases, setReleases] = useState(getCachedUserReleaseHistory);
  const [loadState, setLoadState] = useState(releases ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (serverId === "global") return undefined;
    let active = true;
    loadUserReleaseHistory().then(history => {
      if (active) { setReleases(history); setLoadState("ready"); }
    }).catch(() => { if (active) setLoadState("error"); });
    return () => { active = false; };
  }, [serverId, attempt]);
  return (
    <section
      aria-label={t("完整版本记录")}
      aria-modal="true"
      className="share-dialog release-notes-dialog"
      role="dialog"
    >
      <header className="release-notes-dialog__header">
        <button
          aria-label={t("返回关于与来源")}
          className="release-notes-dialog__back"
          onClick={onBack}
          type="button"
        >
          ←
        </button>
        <div>
          <h2>{t("完整版本记录")}</h2>
          {serverId === "cn" && <span>v1.0.0 — {FEATURED_USER_RELEASE.version}</span>}
        </div>
      </header>
      <div className="release-notes-dialog__list">
        {serverId === "global" ? <ReleaseItem release={FEATURED_RELEASE_SUMMARY} current /> : (releases ?? [FEATURED_USER_RELEASE]).map((release, index) => (
          <ReleaseItem
            current={index === 0}
            key={release.version}
            release={release}
          />
        ))}
        {serverId !== "global" && loadState === "loading" && <p role="status">{t("正在加载版本记录…")}</p>}
        {serverId !== "global" && loadState === "error" && <p role="alert">{t("版本记录加载失败")}{" "}
          <button className="secondary-action" onClick={() => { setLoadState("loading"); setAttempt(value => value + 1); }} type="button">{t("重试")}</button>
        </p>}
      </div>
      <div className="dialog-actions">
        <button
          aria-label={t("关闭完整版本记录")}
          className="secondary-action"
          onClick={onClose}
          type="button"
        >{t("关闭")}</button>
      </div>
    </section>
  );
}

function DetailView({ feedback, license, onBack, onClose }) {
  const { t } = useLocale();
  const title = t(license ? "署名与许可" : feedback ? "问题反馈" : "免责声明");
  return (
    <section
      aria-label={title}
      aria-modal="true"
      className="share-dialog release-notes-dialog legal-notice-dialog"
      role="dialog"
    >
      <header className="release-notes-dialog__header">
        <button
          aria-label={t("返回关于与来源")}
          className="release-notes-dialog__back"
          onClick={onBack}
          type="button"
        >
          ←
        </button>
        <h2>{title}</h2>
      </header>
      {license ? (
        <div className="legal-notice-dialog__content">
          <a href={BWIKI_URL} rel="noreferrer" target="_blank">{t("洛克王国：世界 BWIKI")}</a>
          <p><strong>{t("BWIKI 署名与许可")}</strong></p>
          <p>{t("BWIKI 来源数据经结构化、校验及补充；其中受许可覆盖的数据与改编按")}<a href={BWIKI_LICENSE_URL} rel="noreferrer" target="_blank">
              CC BY-NC-SA 4.0
            </a>{t("共享。")}</p>
          <p>{t("代码适用 MIT；游戏素材与商标权利归原权利人。本项目非官方、非商业，不代表相关方背书。")}</p>
        </div>
      ) : feedback ? (
        <div className="feedback-detail-list">
          <div>
            <strong>{t("B站私信")}</strong>
            <a href={FEEDBACK_BILIBILI_URL} rel="noreferrer" target="_blank">{t("诛仙剑下伤心花")}</a>
          </div>
          <div>
            <strong>{t("邮箱")}</strong>
            <a href={`mailto:${FEEDBACK_EMAIL}`}>{FEEDBACK_EMAIL}</a>
          </div>
        </div>
      ) : (
        <div className="legal-notice-dialog__content">
          <p>{t("本项目是玩家自建工具，非官方产品。")}</p>
          <p>{t("数据和计算仅供参考，请以游戏内结果为准。")}</p>
          <p>{t("游戏名称、角色与素材权利归原权利人所有。")}</p>
        </div>
      )}
      <div className="dialog-actions">
        <button
          aria-label={t("关闭{title}", { title })}
          className="secondary-action"
          onClick={onClose}
          type="button"
        >{t("关闭")}</button>
      </div>
    </section>
  );
}

function AcknowledgementsView({ onBack, onClose }) {
  const { t } = useLocale();
  return (
    <section
      aria-label={t("鸣谢")}
      aria-modal="true"
      className="share-dialog release-notes-dialog acknowledgements-dialog"
      role="dialog"
    >
      <header className="release-notes-dialog__header">
        <button
          aria-label={t("返回关于与来源")}
          className="release-notes-dialog__back"
          onClick={onBack}
          type="button"
        >
          ←
        </button>
        <h2>{t("鸣谢")}</h2>
      </header>
      <div className="acknowledgements-dialog__content">
        <p>{t("感谢以下四位 UP 主在本站开发期间给予的支持与友情推荐。点击名字可前往其 B 站主页，也欢迎关注。")}</p>
        <div
          aria-label={t("鸣谢名单")}
          className="acknowledgements-dialog__links"
          role="group"
        >
          {ACKNOWLEDGED_CREATORS.map((creator) => (
            <a
              href={creator.url}
              key={creator.url}
              rel="noreferrer"
              target="_blank"
            >
              {creator.name}
            </a>
          ))}
        </div>
        <section className="acknowledgements-dialog__references">
          <h3>{t("数据参考")}</h3>
          <p>{t("部分精灵、技能及对战数据整理时参考了以下网站：")}</p>
          <div
            aria-label={t("数据参考网站")}
            className="acknowledgements-dialog__links acknowledgements-dialog__links--references"
            role="group"
          >
            {REFERENCE_SITES.map((site) => (
              <a
                href={site.url}
                key={site.url}
                rel="noreferrer"
                target="_blank"
              >
                {site.name}
              </a>
            ))}
          </div>
        </section>
      </div>
      <div className="dialog-actions">
        <button
          aria-label={t("关闭鸣谢")}
          className="secondary-action"
          onClick={onClose}
          type="button"
        >{t("关闭")}</button>
      </div>
    </section>
  );
}

export function DataSourceDialog({ dataVersion, previewPatch, onClose, onCopyFeedback, open, initialView = "" }) {
  const { t } = useLocale();
  const { serverId } = useRuntime();
  const dialogRef = useRef(null);
  const [view, setView] = useState(initialView);

  useEffect(() => {
    if (!open) return undefined;
    const trigger = document.activeElement;
    dialogRef.current?.querySelector("a, button")?.focus();
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (view) setView("");
      else onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [onClose, open, view]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 按入口打开指定子视图，关闭后重置
    setView(open ? initialView : "");
  }, [open, initialView]);

  if (!open) return null;
  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      ref={dialogRef}
    >
      {view === "release" ? (
        <ReleaseNotesView
          onBack={() => setView("")}
          onClose={onClose}
        />
      ) : view === "acknowledgements" ? (
        <AcknowledgementsView
          onBack={() => setView("")}
          onClose={onClose}
        />
      ) : view ? (
        <DetailView
          feedback={view === "feedback"}
          license={view === "license"}
          onBack={() => setView("")}
          onClose={onClose}
        />
      ) : (
        <section
          aria-label={t("关于与来源")}
          aria-modal="true"
          className="share-dialog data-source-dialog"
          role="dialog"
        >
          <h2>{t("关于与来源")}</h2>
          <p className="data-source-dialog__summary">{t(serverId === "global" ? "非官方工具。数值与规则采用 S3 季中，译名来自国际客户端。" : "非官方工具。资料来自公开页面和实机校验。")}</p>
          {dataVersion ? (
            <p
              className="data-source-dialog__data-version"
              title={previewPatch ? "按官方公告整理，正式数据待更新" : serverId === "global" ? t("采用 S3 季中数值与规则。")
                : dataVersion.startsWith("S6") ? dataVersion : t("数字为 BWIKI 页面修订号")}
            >{t("数据快照：")}{dataVersion}
            </p>
          ) : null}
          <section aria-label={t("版本记录")} className="data-source-history">
            <div className="data-source-history__header">
              <strong>{t("版本记录")}</strong>
              <button
                aria-label={t("查看完整版本记录")}
                className="data-source-history__toggle"
                onClick={() => setView("release")}
                type="button"
              >{t("完整记录")}</button>
            </div>
            <ReleaseItem current release={FEATURED_RELEASE_SUMMARY} />
          </section>
          {previewPatch?.sourceUrl && <a href={previewPatch.sourceUrl} rel="noreferrer" target="_blank">
            <strong>S6「共绘祈愿」官方公告</strong>
            <span>{previewPatch.date} 公布 · {previewPatch.displayDate} 预计生效</span>
          </a>}
          <a href={BWIKI_URL} rel="noreferrer" target="_blank">
            <strong>{t("洛克王国：世界 BWIKI")}</strong>
            <span>{t("精灵、技能、属性与美术资料")}</span>
          </a>
          <section
            aria-label={t("BWIKI 署名与许可")}
            className="data-source-dialog__license"
          >
            <div>
              <strong>{t("资料授权")}</strong>
              <a href={BWIKI_LICENSE_URL} rel="noreferrer" target="_blank">
                CC BY-NC-SA 4.0
              </a>
            </div>
            <button
              aria-label={t("查看完整许可")}
              className="secondary-action"
              onClick={() => setView("license")}
              type="button"
            >{t("查看许可")}</button>
          </section>
          <div className="data-source-dialog__feedback">
            <button
              aria-label={t("查看问题反馈")}
              className="data-source-dialog__feedback-open"
              onClick={() => setView("feedback")}
              type="button"
            >
              <strong>{t("问题反馈")}</strong>
              {serverId === "cn" && <span>QQ {FEEDBACK_QQ}</span>}
            </button>
            {serverId === "cn" && <button
              aria-label={t("复制反馈 QQ")}
              className="secondary-action"
              onClick={onCopyFeedback}
              type="button"
            >{t("复制")}</button>}
          </div>
          <div className="dialog-actions">
            <button
              aria-label={t("查看鸣谢")}
              className="secondary-action data-source-dialog__acknowledgements-action"
              onClick={() => setView("acknowledgements")}
              type="button"
            >{t("鸣谢")}</button>
            <button
              aria-label={t("查看免责声明")}
              className="secondary-action"
              onClick={() => setView("disclaimer")}
              type="button"
            >{t("免责声明")}</button>
            <button
              aria-label={t("关闭关于与来源")}
              className="secondary-action"
              onClick={onClose}
              type="button"
            >{t("关闭")}</button>
          </div>
        </section>
      )}
    </div>
  );
}
