import { useToolLocale as useLocale } from "../i18n/useToolLocale.js";
import {
  ArrowsLeftRight,
  Crosshair,
  MagicWand,
  Plus,
  Shield,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import {
  analyzeTeamMatchups,
  analyzeTeamTypes,
} from "../domain/team-type-analysis.js";
import TeamWeaknessSummary, { teamWeaknessRows } from "./TeamWeaknessSummary.jsx";
import TypeCandidates from "./TypeCandidates.jsx";
import { useMediaQuery } from "../hooks/useMediaQuery.js";
import { ElementIcon } from "./ElementIcon.jsx";
import { TeamMemberEditor } from "./TeamMemberEditor.jsx";
import { SpiritImage } from "./SpiritImage.jsx";

function formatMultiplier(value) {
  if (value === null) return "—";
  return `×${value}`;
}

function MultiplierText({ value }) {
  if (value === null) return <span aria-hidden="true">—</span>;
  return (
    <>
      <span aria-hidden="true" className="team-analysis__cell-symbol">×</span>
      <span aria-hidden="true">{value}</span>
    </>
  );
}

function toneForMultiplier(value, mode) {
  if (value === null) return "empty";
  if (mode === "defense") {
    if (value > 1) return "danger";
    if (value < 1) return "safe";
    return "neutral";
  }
  if (value > 1) return "safe";
  if (value < 1) return "danger";
  return "neutral";
}

function cellButton(t, member, cell, mode, onCellSelect) {
  return (
    <button
      aria-label={t("{v0} 对{v1}{v2}{v3}", { v0: member.name, v1: cell.type, v2: mode === "defense" ? "承伤" : "打击", v3: formatMultiplier(cell.multiplier) })}
      className={`team-analysis__cell is-${toneForMultiplier(cell.multiplier, mode)}`}
      onClick={() => onCellSelect({ ...cell, member, mode })}
      type="button"
    >
      <MultiplierText value={cell.multiplier} />
    </button>
  );
}

// 手机竖屏把矩阵转置：属性做行、成员做列，6 列在 390px 内放得下，不再左右滑。
function TransposedMatrix({ analysis, mode, onCellSelect }) {
  const { t, typeName } = useLocale();
  return (
    <table aria-label={t("队伍防守与打击面矩阵")} className="team-analysis__matrix is-transposed">
      <thead>
        <tr>
          <th scope="col">{t("属性")}</th>
          {analysis.members.map((member) => (
            <th key={member.slotIndex} scope="col" title={t(member.name)}>
              {member.assetUrl ? <SpiritImage name={member.name} alt="" src={member.assetUrl} /> : <span>{member.slotIndex + 1}</span>}
              <strong className="sr-only">{t(member.name)}</strong>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {analysis.types.map((type, typeIndex) => (
          <tr key={type}>
            <th scope="row"><ElementIcon size={18} type={type} />{typeName(type)}</th>
            {analysis.members.map((member) => (
              <td key={member.slotIndex}>{cellButton(t, member, member[mode][typeIndex], mode, onCellSelect)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MatrixTable({ analysis, mode, onCellSelect }) {
  const { t } = useLocale();
  return (
    <>
      <div
        aria-label={t("队伍属性矩阵横向滚动")}
        className="team-analysis__matrix-scroll"
        role="region"
        tabIndex={0}
      >
        <table aria-label={t("队伍防守与打击面矩阵")} className="team-analysis__matrix">
          <thead>
            <tr>
              <th scope="col">{t("成员")}</th>
              {analysis.types.map((type) => (
                <th aria-label={type} key={type} scope="col" title={type}>
                  <ElementIcon size={20} type={type} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {analysis.members.map((member) => (
              <tr key={member.slotIndex}>
                <th scope="row" title={t(member.name)}>
                  <span>{member.slotIndex + 1}</span>
                  {member.assetUrl ? <SpiritImage name={member.name} alt="" src={member.assetUrl} /> : null}
                  <strong>{t(member.name)}</strong>
                </th>
                {member[mode].map((cell) => (
                  <td key={cell.type}>{cellButton(t, member, cell, mode, onCellSelect)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="team-analysis__matrix-scroll-hint">{t("左右滑动查看全部属性")}</p>
    </>
  );
}

function cloneTeamMembers(members = []) {
  return Array.from({ length: 6 }, (_, index) => {
    const member = members[index];
    if (!member) return null;
    return {
      ...member,
      displayIvs: { ...member.displayIvs },
      skills: {
        ...member.skills,
        four: (member.skills?.four ?? []).map((entry) =>
          entry && typeof entry === "object" ? { ...entry } : entry,
        ),
      },
    };
  });
}

function ManualOpponentEditor({
  getSpiritConfiguration,
  importTeamId,
  members,
  onImport,
  onUndoImport,
  onImportTeamChange,
  onMemberChange,
  onSelect,
  selectedIndex,
  snapshot,
  spiritChoices,
  teams,
}) {
  const { t } = useLocale();
  const [memberEditorOpen, setMemberEditorOpen] = useState(false);
  const spiritById = new Map(
    (snapshot.spirits ?? []).map((spirit) => [spirit.id, spirit]),
  );
  return (
    <section aria-label={t("现场队伍编辑")} className="team-analysis__manual-editor">
      <h3 className="team-analysis__side-title">
        <span>{t("对手 · 现场队伍")}</span>
        <small>{t("只在本页使用，不改动已存队伍")}</small>
      </h3>
      <div className="team-analysis__manual-import">
        <select
          aria-label={t("导入现有队伍")}
          onChange={(event) => onImportTeamChange(event.target.value)}
          value={importTeamId}
        >
          {teams.length ? (
            teams.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))
          ) : (
            <option value="">{t("暂无可导入队伍")}</option>
          )}
        </select>
        <button disabled={!importTeamId} onClick={onImport} type="button">{t("导入为对手")}</button>
        {onUndoImport ? <small><button type="button" onClick={onUndoImport}>{t("撤回导入")}</button></small> : null}
      </div>
      <ol aria-label={t("现场队伍成员")} className="team-analysis__manual-roster">
        {members.map((member, index) => {
          const spirit = member ? spiritById.get(member.spiritId) : null;
          return (
            <li key={index}>
              <button
                aria-label={t("编辑现场{v0} {v1}", { v0: spirit?.fullName ?? "空位", v1: index + 1 })}
                aria-pressed={selectedIndex === index}
                onClick={() => {
                  onSelect(index);
                  setMemberEditorOpen(true);
                }}
                type="button"
              >
                <span>{index + 1}</span>
                {spirit?.asset?.localUrl ? (
                  <SpiritImage name={spirit.fullName} alt="" src={spirit.asset.localUrl} />
                ) : (
                  <Plus aria-hidden="true" size={20} />
                )}
                {spirit ? <strong>{t(spirit.fullName)}</strong> : null}
              </button>
            </li>
          );
        })}
      </ol>
      {memberEditorOpen ? (
        <div className="team-analysis__manual-member">
          <header>
            <strong>{t("现场编辑 ·")}{" "}{selectedIndex + 1}{t("号位")}</strong>
            <div>
              {members[selectedIndex] ? (
                <button onClick={() => onMemberChange(selectedIndex, null)} type="button">{t("清空")}</button>
              ) : null}
              <button
                aria-label={t("收起现场配置")}
                onClick={() => setMemberEditorOpen(false)}
                type="button"
              >{t("收起")}</button>
            </div>
          </header>
          <TeamMemberEditor
            getSpiritConfiguration={getSpiritConfiguration}
            index={selectedIndex}
            member={members[selectedIndex]}
            onChange={(member) => onMemberChange(selectedIndex, member)}
            snapshot={snapshot}
            spiritChoices={spiritChoices}
          />
        </div>
      ) : null}
    </section>
  );
}

function MatchupTable({ matchup, onCellSelect }) {
  const { t, locale } = useLocale();
  const axes = t("攻击方 \\ 防守方");
  return (
    <div className="team-analysis__matchup-scroll">
      <table aria-label={t("队伍六乘六对位")} className="team-analysis__matchup-table">
        <thead>
          <tr>
            <th scope="col" aria-label={axes}>{locale === "zh-CN" ? "行攻 · 列守" : axes}</th>
            {matchup.defenders.map((member) => (
              <th key={member.slotIndex} scope="col">
                {member.assetUrl ? <SpiritImage name={member.name} alt="" src={member.assetUrl} /> : null}
                <span>{t(member.name)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matchup.attackers.map((attacker, rowIndex) => (
            <tr key={attacker.slotIndex}>
              <th scope="row">
                {attacker.assetUrl ? <SpiritImage name={attacker.name} alt="" src={attacker.assetUrl} /> : null}
                <span>{t(attacker.name)}</span>
              </th>
              {matchup.cells[rowIndex].map((cell, columnIndex) => (
                <td key={cell.defenderSlotIndex}>
                  <button
                    aria-label={t("{v0} 对{v1}打击{v2}", { v0: attacker.name, v1: matchup.defenders[columnIndex]?.name ?? "目标", v2: formatMultiplier(cell.multiplier) })}
                    className={`team-analysis__cell is-${toneForMultiplier(cell.multiplier, "offense")}`}
                    onClick={() =>
                      onCellSelect({ ...cell, member: attacker, mode: "matchup" })
                    }
                    type="button"
                  >
                    <MultiplierText value={cell.multiplier} />
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TeamAnalysisPanel({
  onApplyCandidate,
  getSpiritConfiguration,
  mode = "analysis",
  snapshot,
  spiritChoices,
  team,
  teams,
}) {
  const { t, typeName } = useLocale();
  const transposed = useMediaQuery("(max-width: 719px)");
  const [candidate, setCandidate] = useState(null);
  const showCandidates = type => setCandidate({ mode, type });
  const [includeWishPower, setIncludeWishPower] = useState(false);
  const [isDirectionReversed, setIsDirectionReversed] = useState(false);
  const [matrixMode, setMatrixMode] = useState("defense");
  const [manualImportTeamId, setManualImportTeamId] = useState(
    (teams?.find((candidate) => candidate.id !== team?.id) ?? teams?.[0])?.id ?? "",
  );
  const [manualMembers, setManualMembers] = useState(() => Array(6).fill(null));
  const [manualSelectedIndex, setManualSelectedIndex] = useState(0);
  const [beforeImport, setBeforeImport] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);
  const view = mode;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 攻防矩阵模式切换后清掉高亮格，避免串到另一张表
    setSelectedCell(null);
  }, [mode]);
  const analysis = useMemo(
    () =>
      analyzeTeamTypes({
        includeWishPower,
        learnsets: snapshot.learnsets,
        members: team?.members ?? [],
        skills: snapshot.skills,
        spirits: snapshot.spirits,
        typeChart: snapshot.typeChart,
      }),
    [
      includeWishPower,
      snapshot.learnsets,
      snapshot.skills,
      snapshot.spirits,
      snapshot.typeChart,
      team?.members,
    ],
  );
  const matchupOpponent = {
    id: "manual-opponent",
    members: manualMembers,
    name: "现场队伍",
  };
  const matchup = useMemo(
    () =>
      analyzeTeamMatchups({
        attackers: isDirectionReversed
          ? matchupOpponent?.members ?? []
          : team?.members ?? [],
        defenders: isDirectionReversed
          ? team?.members ?? []
          : matchupOpponent?.members ?? [],
        includeWishPower,
        learnsets: snapshot.learnsets,
        skills: snapshot.skills,
        spirits: snapshot.spirits,
        typeChart: snapshot.typeChart,
      }),
    [
      includeWishPower,
      isDirectionReversed,
      matchupOpponent?.members,
      snapshot.learnsets,
      snapshot.skills,
      snapshot.spirits,
      snapshot.typeChart,
      team?.members,
    ],
  );
  const uncovered = view === "analysis" ? teamWeaknessRows(analysis).filter((row) => !row.resistant.length) : [];
  if (candidate?.mode === mode) return <TypeCandidates key={candidate.type} type={candidate.type} snapshot={snapshot} onClose={() => setCandidate(null)} onApply={onApplyCandidate} />;
  return (
    <section aria-label={t("队伍分析")} className={`team-analysis is-${view}${view === "analysis" && matrixMode === "defense" ? " is-defense-summary" : ""}`}>
      {view === "analysis" ? (
        <>
          <div className="team-analysis__toolbar">
            <div aria-label={t("矩阵类型")} className="team-analysis__mode-tabs">
              <button
                aria-pressed={matrixMode === "defense"}
                onClick={() => {
                  setMatrixMode("defense");
                  setSelectedCell(null);
                }}
                type="button"
              >
                <Shield aria-hidden="true" size={17} weight="fill" />{t("防守承伤")}</button>
              <button
                aria-pressed={matrixMode === "offense"}
                onClick={() => {
                  setMatrixMode("offense");
                  setSelectedCell(null);
                }}
                type="button"
              >
                <Crosshair aria-hidden="true" size={17} />{t("技能打击面")}</button>
            </div>
            <label className="team-analysis__wish-toggle">
              <MagicWand aria-hidden="true" size={17} />{t("愿力冲击")}<input
                aria-label={t("计入愿力冲击")}
                checked={includeWishPower}
                onChange={(event) => setIncludeWishPower(event.target.checked)}
                type="checkbox"
              />
            </label>
          </div>
          {analysis.members.length ? (
            <>
            {matrixMode === "defense" && uncovered.length ? (
              <p className="team-analysis__uncovered">
                <strong>{t("无人抵抗")}</strong>
                {uncovered.map(({ type }) => <button key={type} type="button" aria-label={t("查看{v0}属性抗性候选", { v0: type })}
                  onClick={() => showCandidates(type)}><ElementIcon size={16} type={type} />{typeName(type)} ›</button>)}
              </p>
            ) : null}
            <div className="team-analysis__matrix-layout">
              {transposed ? (
                <TransposedMatrix analysis={analysis} mode={matrixMode} onCellSelect={setSelectedCell} />
              ) : (
                <MatrixTable
                  analysis={analysis}
                  mode={matrixMode}
                  onCellSelect={setSelectedCell}
                />
              )}
            </div>
            {matrixMode === "defense" ? <TeamWeaknessSummary analysis={analysis} onCandidates={showCandidates} /> : null}
            </>
          ) : (
            <div className="team-analysis__empty">{t("添加精灵后查看分析")}</div>
          )}
        </>
      ) : (
        <>
          <section aria-label={t("我方")} className="team-analysis__own-side">
            <h3 className="team-analysis__side-title"><span>{t("我方 · {name}", { name: team?.name ?? "" })}</span></h3>
            <ol>
              {analysis.members.map((member) => (
                <li key={member.slotIndex} title={t(member.name)}>
                  {member.assetUrl ? <SpiritImage name={member.name} alt="" src={member.assetUrl} /> : <span>{member.slotIndex + 1}</span>}
                </li>
              ))}
            </ol>
          </section>
          <ManualOpponentEditor
            getSpiritConfiguration={getSpiritConfiguration}
            importTeamId={manualImportTeamId}
            members={manualMembers}
            onImport={() => {
              const source = (teams ?? []).find(
                (candidate) => candidate.id === manualImportTeamId,
              );
              if (!source) return;
              setSelectedCell(null);
              const next = cloneTeamMembers(source.members);
              if (JSON.stringify(next) === JSON.stringify(manualMembers)) return;
              setBeforeImport({ members: manualMembers, index: manualSelectedIndex });
              setManualMembers(next);
            }}
            onUndoImport={beforeImport ? () => {
              setManualMembers(beforeImport.members);
              setManualSelectedIndex(beforeImport.index);
              setBeforeImport(null);
              setSelectedCell(null);
            } : null}
            onImportTeamChange={setManualImportTeamId}
            onMemberChange={(index, member) => {
              setBeforeImport(null);
              setManualMembers((current) =>
                current.map((entry, memberIndex) =>
                  memberIndex === index ? member : entry,
                ),
              );
              setSelectedCell(null);
            }}
            onSelect={setManualSelectedIndex}
            selectedIndex={manualSelectedIndex}
            snapshot={snapshot}
            spiritChoices={spiritChoices}
            teams={teams ?? []}
          />
          {matchupOpponent?.members?.some(Boolean) ? (
            <>
              <div className="team-analysis__matchup-controls">
                <span>{team.name}</span>
                <button
                  aria-label={t("切换攻击方向")}
                  onClick={() => {
                    setIsDirectionReversed((current) => !current);
                    setSelectedCell(null);
                  }}
                  title={t("切换攻击方向")}
                  type="button"
                >
                  <ArrowsLeftRight aria-hidden="true" size={21} />
                </button>
                <span>{t("现场队伍")}</span>
              </div>
              <MatchupTable matchup={matchup} onCellSelect={setSelectedCell} />
            </>
          ) : (
            <div className="team-analysis__empty">{t("添加现场对手后查看对位")}</div>
          )}
        </>
      )}
      {selectedCell ? (
        <div aria-label={t("单元格详情")} className="team-analysis__source-strip">
          {selectedCell.member.assetUrl ? (
            <SpiritImage name={selectedCell.member.name} alt="" src={selectedCell.member.assetUrl} />
          ) : null}
          <strong>{t(selectedCell.member.name)}</strong>
          <span>→</span>
          {selectedCell.skillType ? (
            <ElementIcon label size={24} type={selectedCell.skillType} />
          ) : null}
          <span>{selectedCell.skillName ?? selectedCell.type}</span>
          <strong>{formatMultiplier(selectedCell.multiplier)}</strong>
          {selectedCell.type ? <button type="button" onClick={() => showCandidates(selectedCell.type)}>{t("查看抗性候选")}</button> : null}
        </div>
      ) : null}
    </section>
  );
}
