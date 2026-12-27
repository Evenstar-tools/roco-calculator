import { getSkill, getSpirit } from "../domain/calculator-view-model.js";
import { getEffectiveTraits } from "../domain/effective-traits.js";
import { readS6Memory, whaleTurnControl } from "../domain/s6-card-traits.js";
import { fieldShieldPercent, firstActionTraits, flashChoices } from "../domain/s6-turn.js";
import { s6PoisonEffects } from "../domain/s6-poison.js";
import { burnDecayLayers } from "../domain/s6-burn-lifesteal.js";
import "./s6-turn-panel.css";

function field(value, max) {
  return value === "" ? null : Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
}

export function S6TurnPanel({ state, snapshot, onAction }) {
  const rows = ["attacker", "defender"].map(key => {
    const row = state.sides[key];
    const spirit = getSpirit(snapshot, row);
    const entries = state.mode === "single" ? [row.skills.single] : row.skills.four;
    const traits = getEffectiveTraits(snapshot, { ...row, spirit }).map(t => t.displayName ?? t.name);
    const direction = key === "attacker" ? "forward" : "reverse";
    const pendingMoe = traits.includes("诞生时的记忆") && readS6Memory("attacker", state.directions[direction].context).gained;
    return { key, spirit, turn: row.s6Turn ?? {}, label: key === "attacker" ? "攻击方" : "防御方",
      traits, pendingMoe, whale: traits.includes("鲸涛") && state.directions[direction].context?.[whaleTurnControl],
      skills: entries.map(entry => getSkill(snapshot, entry)?.name) };
  });
  const memory = rows.find(row => row.traits.includes("诞生时的记忆"));
  const timer = rows.some(({ turn, pendingMoe, whale }) => whale || pendingMoe || turn.future?.length || turn.ban || turn.flash || turn.grounded || turn.anger || turn.interrupted || turn.fieldShield);
  const energy = rows.some(({ traits, skills, turn }) =>
    traits.some(t => ["致：未来", "甜味信息素", "交叉步法"].includes(t)) ||
    skills.some(s => ["糖酵解", "合劲", "离魂术", "墓地鬼火", "未竟之念", "怨灵", "自体传播"].includes(s)) ||
    turn.future?.length || turn.deltaEnergy || Number.isInteger(turn.energy));
  const content = rows.map(({ key, label, turn, spirit, skills, traits, pendingMoe, whale }) => {
    const pig = traits.includes("弹溜溜");
    const sugar = traits.includes("甜味信息素");
    const burn = traits.includes("膨化");
    const icy = traits.includes("抓到你了");
    const opening = traits.find(t => firstActionTraits.includes(t));
    const venom = traits.includes("饮鸩止渴");
    const flower = traits.includes("花羽粉");
    const blood = traits.includes("血与火之诗");
    const decay = blood ? burnDecayLayers(state.directions[key === "attacker" ? "forward" : "reverse"].overrides) : 0;
    const cast = skills.includes("投毒");
    const fin = traits.includes("反折鳍");
    const flashes = traits.includes("灵光一闪") ? flashChoices.filter(s => skills.includes(s)) : [];
    const limit = traits.includes("伏击") ? 5 : 10;
    const showPoison = rows.some(row => row.key !== key && (row.traits.includes("花羽粉") || row.skills.some(name =>
      Object.hasOwn(s6PoisonEffects, name) || ["投毒", "鸩毒", "疫病吐息", "破溃", "以毒攻毒"].includes(name))));
    const mark = state.marks?.[key]?.negative;
    const restore = skills.includes("糖酵解");
    const yarn = traits.some(t => t === "理毛线" || t === "团毛球");
    const float = traits.includes("自由飘");
    const moe = (memory || pig || yarn || float || turn.moe > 0) && !turn.leave;
    const moeLabel = memory && !rows.every(row => row.traits.includes("诞生时的记忆"))
      ? (memory.key === key ? "自身" : "敌方") : label;
    const stacks = state.negativeStatuses?.[key]?.burn;
    const showBurn = stacks && rows.some(row => row.traits.includes("膨化") || row.skills.includes("热失控"));
    const grating = state.marks?.[key]?.positive;
    const statuses = state.negativeStatuses?.[key];
    const flags = [
      grating?.id === "grating" && "光栅 ×" + grating.stacks,
      turn.anger && "激怒 · 除" + getSkill(snapshot, { skillId: turn.anger.skillId })?.name + "外能耗+3 · " + turn.anger.turns + "回合",
      turn.grounded > 0 && "禁足 · " + turn.grounded + "回合",
      statuses?.parasitism && rows.some(row => row.skills.includes("自体传播")) && "寄生 ×" + statuses.parasitism,
      turn.costUp && "全技能能耗 +" + turn.costUp,
      mark?.id === "starfall" && mark.stacks > 0 && rows.some(row => row.traits.includes("乌龟塔理论")) && "星陨印记 ×" + mark.stacks,
      statuses?.freeze && rows.some(row => row.skills.includes("雪迷") || row.traits.includes("抓到你了")) && "冻结 ×" + statuses.freeze,
      statuses?.electrified && rows.some(row => row.skills.includes("感应起电")) && "引电 ×" + statuses.electrified,
      float && turn.moe > 0 && "自由飘 · 连击 +" + 3 * turn.moe,
      pendingMoe && !turn.egg && "回合末萌化 +1",
      whale && "鲸涛 · 本回合全技能能耗 −6",
      showBurn && "灼烧 ×" + stacks,
      (venom || showPoison) && mark?.id === "poison" && mark.stacks > 0 && "中毒印记 ×" + mark.stacks,
      venom && turn.poisonLoss >= 100 && "敌方魔力 −" + Math.floor(turn.poisonLoss / 100),
      turn.interrupted && "硬门 · 技能被打断",
      turn.fieldShield && `力场护盾 · 减伤 ${fieldShieldPercent}% · ${{
        current: "本回合", extend: "持续至下回合", next: "本回合防御技能冷却",
      }[turn.fieldShield]}`,
      turn.web && "结网 · 下次攻击无视抵抗",
      turn.quench && "淬火 · 下次攻击威力+100%",
      turn.ban && "画地为牢 · 仅本系 " + turn.ban + " 回合",
      turn.barrel && "木桶状态 · 行动或受击后解除",
      turn.tailwind && "纸鸢乘风 · 下次行动速度 +80",
      turn.discount && "全技能能耗 −" + turn.discount,
      turn.leave && "弹溜溜 · 已离场，请更换精灵",
      turn.donations && "随机奉献 ×" + turn.donations,
      turn.future?.length && "致：未来 · " + turn.future.map(n => n + " 回合后 +3").join("、"),
      traits.includes("交叉步法") && turn.steps?.length === 1 && "交叉步法 1/2",
      turn.deltaEnergy && "能量变化 " + (turn.deltaEnergy > 0 ? "+" : "") + turn.deltaEnergy,
    ].filter(Boolean);
    if (!(flashes.length || opening || icy || turn.nextExtra || fin || energy || moe || sugar || burn || cast || venom || showPoison || flower || blood || flags.length)) return null;
    return <div className={"s6-turn-side s6-turn-" + key} key={key}>
      <strong>{label}</strong>
      {opening && <label title="入场后首次行动，所选技能多使用一次，确认使用后清除。">
        <input type="checkbox" aria-label={label + "首次行动"} checked={Boolean(turn.firstAction)}
          onChange={e => onAction(key, "firstAction", e.target.checked)} />首次行动 · 使用次数 +1
      </label>}
      {turn.nextExtra > 0 && <button type="button" title="点击清除下次出招的追加次数"
        onClick={() => onAction(key, "clearExtra")}>下次出招 +{turn.nextExtra} 次 ×</button>}
      {burn && <button type="button" aria-label={label + "触发膨化"} onClick={() => onAction(key, "burnTrigger")}
        title="敌方使用非本系技能后手动触发">膨化 · 敌方灼烧 +8</button>}
      {icy && <button type="button" aria-label={label + "触发抓到你了"} onClick={() => onAction(key, "iceTrigger")}
        title="手动为敌方施加 1 层冻结，并使敌方全技能能耗 +1">抓到你了 · 敌方冻结 +1、能耗 +1</button>}
      {flashes.length > 0 && <label title="按游戏内的随机结果选择，只作用于光系攻击技能">首回合迸发
        <select aria-label={label + "灵光一闪"} value={turn.flash ?? ""} onChange={e => onAction(key, "flash", e.target.value)}>
          <option value="">未触发</option>
          {flashes.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>}
      {fin && <label title="双方能耗已知时按已选技能比较，也可手动确认">
        <input type="checkbox" checked={Boolean(turn.fin)} onChange={e => onAction(key, "fin", e.target.checked)} />反折鳍 · 本次能耗−3
      </label>}
      {energy && <label>能量<input type="number" inputMode="numeric" aria-label={label + "当前能量"} min="0" max={limit} placeholder={limit === 5 ? "≤5" : "—"}
        title="填写当前能量后按实际消耗扣除，留空可自由试算"
        value={turn.energy ?? ""} onChange={e => onAction(key, "energy", field(e.target.value, limit))} /></label>}
      {restore && <button type="button" onClick={() => onAction(key, "restore")}>回复 1 能量</button>}
      {cast && <label title="使敌方中毒至少两次后，投毒命中中毒目标时威力 +25。一次施加多层只计一次。">已施毒
        <input type="number" aria-label={label + "已施毒次数"} min="0" max="99" value={turn.poisonApplications ?? 0}
          onChange={e => onAction(key, "poisonApplications", field(e.target.value, 99) ?? 0)} />次</label>}
      {showPoison && <label>中毒<input type="number" aria-label={label + "中毒层数"} min="0" max="99"
        value={state.negativeStatuses?.[key]?.poison ?? 0} onChange={e => onAction(key, "poison", field(e.target.value, 99) ?? 0)} />层</label>}
      {flower && <>
        <label title="本次行动结束后获得附加中毒 1，后续攻击每段生效。">
          <input type="checkbox" aria-label={label + "花羽粉本次先手"} checked={Boolean(turn.flowerFirst)}
            onChange={e => onAction(key, "flowerFirst", e.target.checked)} />本次先手</label>
        <label>附加中毒<input type="number" aria-label={label + "附加中毒层数"} min="0" max="99"
          value={turn.flowerPoison ?? 0} onChange={e => onAction(key, "flowerPoison", field(e.target.value, 99) ?? 0)} />层</label>
      </>}
      {blood && <label title="填写实际衰减的灼烧层数，每层增加 20% 吸血。">灼烧已衰减
        <input type="number" aria-label={label + "灼烧已衰减层数"} min="0" max="99" value={decay}
          onChange={e => onAction(key, "burnDecay", field(e.target.value, 99) ?? 0)} />层
        <span>吸血 +{decay * 20}%</span></label>}
      {venom && <label title="手动记录在场期间敌方因中毒损失的生命，每累计 100% 扣除 1 点敌方魔力。">敌方累计毒伤
        <input type="number" aria-label={label + "饮鸩止渴累计毒伤"} min="0" max="9999" value={turn.poisonLoss ?? 0}
          onChange={e => onAction(key, "poisonLoss", field(e.target.value, 9999) ?? 0)} />%</label>}
      {venom && <button type="button" disabled={turn.venomExhausted}
        onClick={() => onAction(key, "venomExhausted")}>{turn.venomExhausted ? "已力竭" : "力竭 · 己方毒印 +5"}</button>}
      {moe && <label>萌化<input type="number" aria-label={moeLabel + "萌化层数"} min="0" max="99"
        value={turn.moe ?? (yarn ? "" : 0)} placeholder="—" onChange={e => onAction(key, "moe", field(e.target.value, 99) ?? 0)} /></label>}
      {moe && (memory || turn.egg) && <label title="初始形态面板 ×80%，使用攻击技能后破壳回到初始形态。取消勾选清空萌化。">
        <input type="checkbox" checked={Boolean(turn.egg)} aria-label={label + "变蛋"}
          onChange={e => onAction(key, "egg", e.target.checked)} />变蛋
      </label>}
      {spirit.moePending ? <span>{spirit.moePending}六维待确认</span>
        : turn.egg ? <span>初阶 ×80% · 攻击破壳</span> : null}
      {sugar && <label>已耗 {turn.spent ?? 0}/10<button type="button" aria-label={label + "额外记录1点耗能"}
        onClick={() => onAction(key, "spent", 1)}>补记 +1</button></label>}
      {flags.map(text => <span key={text}>{text}</span>)}
    </div>;
  });
  if (!content.some(Boolean)) return null;
  return <div className="s6-turn-panel" role="group" aria-label="回合联动">
    {content}
    {timer && <button type="button" title="结算双方的回合效果与冷却" onClick={() => onAction(null, "end")}>结束回合</button>}
  </div>;
}
