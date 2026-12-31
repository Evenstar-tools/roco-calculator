import { useEffect, useRef, useState } from "react";
import { Button, Picker, Text, View } from "@tarojs/components";
import { defaultLineupMagicId, lineupUrl, usesAutomaticLineupMagic } from "../lineup.js";
import { writeCode } from "../model.js";
import { clipboard } from "./host.js";
import { lineupChoices } from "./options.js";

function Setting({ label, values, labels, current, onChange }) {
  const index = values.indexOf(current);
  return <View className="sq-fit">
    <Text className="sq-ex-label">{label}</Text>
    {values.length === 1 ? <View className="sq-choice">{labels[0]}</View> :
    <Picker mode="selector" aria-label={label} range={labels} value={index}
      onChange={e => onChange(values[Number(e.detail.value)])}>
      <View className="sq-choice"><Text className="sq-fit">{labels[index]}</Text>⌄</View>
    </Picker>}
  </View>;
}

export default function Share({ team, snapshot, setError, onUpdateTeam }) {
  const automaticId = defaultLineupMagicId(team, snapshot);
  const { modes, modeLabels, magic, magicLabels } = lineupChoices(team.lineup, automaticId);
  const [choice, setChoice] = useState(null);
  const [output, setOutput] = useState(null);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);
  const mode = choice ? choice.mode : modes[0];
  const spell = choice ? choice.spell : usesAutomaticLineupMagic(team) ? "auto" : team.lineup.magicId;
  const count = team.members.filter(Boolean).length;

  function select(next) {
    request.current++;
    setChoice(next);
    setOutput(null);
    setError("");
  }

  async function copy(link) {
    const current = ++request.current;
    const label = link ? "官方链接" : "阵容码";
    setError("");
    setOutput(null);
    let data;
    try {
      const next = choice ? { ...team, lineup: { ...team.lineup, mode,
        magicSelection: spell === "auto" ? "auto" : "manual",
        magicId: spell === "auto" ? automaticId : spell } } : team;
      // 先过队伍的四招、个体上限和 ID 校验，失败时不写设置和剪贴板。
      const code = writeCode(next, snapshot);
      data = link ? lineupUrl(code, next.name) : code;
      if (choice) {
        if (onUpdateTeam?.(next) !== true) throw new Error("分享设置未保存，请重试");
        setChoice(null);
      }
    } catch (e) {
      setError(e.message || "阵容导出失败，请核对队伍");
      return;
    }
    setOutput({ busy: true, label });
    try {
      await clipboard(data);
      if (request.current === current) setOutput({ label, data, copied: true });
    } catch {
      if (request.current === current) setOutput({ label, data, copied: false });
    }
  }

  return <>
    <View className="sq-row">
      <Text className="sq-strong sq-fit sq-cut">分享 · {team.name}</Text>
      <Text className="sq-secondary">{count}/6</Text>
    </View>
    {!count ? <Text className="sq-secondary">添加精灵后可复制阵容码或官方链接</Text> : <>
      <View className="sq-row sq-ex-settings">
        <Setting label="编队模式" values={modes} labels={modeLabels} current={mode}
          onChange={value => select({ mode: value, spell })} />
        <Setting label="共鸣魔法" values={magic} labels={magicLabels} current={spell}
          onChange={value => select({ mode, spell: value })} />
      </View>
      <Text className="sq-secondary">个体只记所选属性，不含具体数值和对局参数</Text>
      <View className="sq-row">
        <Button className="sq-btn sq-fit" disabled={!!output?.busy} onClick={() => copy(false)}>复制阵容码</Button>
        <Button className="sq-btn sq-fit" disabled={!!output?.busy} onClick={() => copy(true)}>复制官方链接</Button>
      </View>
      {choice && <Text className="sq-secondary">复制时保存到当前队伍</Text>}
      {output && <View className="sq-details">
        <Text role="status" className={output.copied ? "sq-good" : ""}>
          {output.busy ? "正在复制…" : output.copied ? output.label + "已复制" : "未能自动复制，请长按下方" + output.label}</Text>
        {output.data && <Text className="sq-code" selectable userSelect>{output.data}</Text>}
      </View>}
    </>}
  </>;
}
