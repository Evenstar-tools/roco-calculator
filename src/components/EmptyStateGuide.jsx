import { useLocale } from "../i18n/LocaleContext.jsx";
const STEPS = [
  {
    detail: "支持名称模糊搜索",
    title: "选择攻守双方精灵",
  },
  {
    detail: "自动带出技能、特性与种族值",
    title: "挑选技能与条件",
  },
  {
    detail: "实时查看伤害与剩余 HP",
    title: "查看伤害结果",
  },
];

export function EmptyStateGuide({ message = null, title = null, prompt = null }) {
  const { t } = useLocale();
  if (prompt && !message) {
    return <section className="empty-guide" aria-label={t("使用引导")}>
      <strong>{prompt}</strong>
    </section>;
  }
  const heading = title ?? t(message ? "种族值待确认" : "三步完成一次伤害计算");
  return (
    <section aria-label={t("使用引导")} className="empty-guide">
      <h2 className="empty-guide__title">
        {heading}
      </h2>
      {message ? (
        message !== heading ? <p className="empty-guide__footnote">{message}</p> : null
      ) : (
        <ol className="empty-guide__steps">
          {STEPS.map((step, index) => (
            <li className="empty-guide__step" key={step.title}>
              <span aria-hidden="true" className="empty-guide__step-index">
                {index + 1}
              </span>
              <span className="empty-guide__step-title">{t(step.title)}</span>
              <span className="empty-guide__step-detail">{t(step.detail)}</span>
            </li>
          ))}
        </ol>
      )}
      {!message ? (
      <p className="empty-guide__footnote">{t("顶部「队伍」可管理六人配置 · 菜单内可一键导入常用精灵配置")}</p>
      ) : null}
    </section>
  );
}
