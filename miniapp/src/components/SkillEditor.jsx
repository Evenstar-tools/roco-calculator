import { useEffect, useRef, useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import SkillPicker from "./SkillPicker.jsx";

export default function SkillEditor({
  choices, fallbackSkills, label, onChange, onSwap, rows, showSkillIcons, slotCount, values,
}) {
  const [source, setSource] = useState(-1);
  const [target, setTarget] = useState(-1);
  const drag = useRef();
  useEffect(() => () => { drag.current = null; }, []);
  const locked = i => !!values[i]?.fixedSlotSource;
  function finish(from, to) {
    setSource(-1);
    setTarget(-1);
    if (to >= 0 && from !== to && !locked(from) && !locked(to)) onSwap(from, to);
  }
  function cancel() {
    drag.current = { block: true };
    setSource(-1);
    setTarget(-1);
  }
  function point(d) {
    if (!d.moved || !d.boxes) return;
    const to = d.boxes.findIndex(b => b && d.x >= b.left && d.x < b.right && d.y >= b.top && d.y < b.bottom);
    if (d.end) finish(d.from, to);
    else setTarget(locked(to) ? -1 : to);
  }
  function start(e, from) {
    if (locked(from) || e.touches.length !== 1) return cancel();
    const d = { from, start: e.touches[0] };
    drag.current = d;
    const query = Taro.createSelectorQuery?.();
    if (!query) { d.boxes = []; return; }
    query.selectAll(".skill-edit-cell").boundingClientRect();
    query.exec(([boxes]) => {
      if (drag.current !== d) return;
      d.boxes = boxes || [];
      point(d);
    });
  }
  function move(e, end) {
    const d = drag.current;
    if (!d?.start || d.end) return;
    if (e.touches.length > 1) return cancel();
    const p = end ? e.changedTouches?.[0] : e.touches[0];
    if (!p || p.identifier !== d.start.identifier) return cancel();
    d.end = end;
    d.x = p.clientX;
    d.y = p.clientY;
    if (!d.moved && Math.max(Math.abs(d.x - d.start.clientX), Math.abs(d.y - d.start.clientY)) >= 8) {
      d.block = d.moved = true;
      setSource(d.from);
    }
    point(d);
  }
  function tap(i, open) {
    if (locked(i)) return;
    // Some hosts synthesize tap after a drag. A fresh touch starts a new gesture.
    if (drag.current?.block) { drag.current.block = false; return; }
    if (open) { setSource(-1); open(); }
    else if (source < 0) setSource(i);
    else finish(source, i);
  }

  return <View className="skill-editor" aria-label={`${label}四技能`}>
    {Array.from({ length: slotCount }, (_, i) =>
      <SkillPicker key={i} choices={choices} compact label={`${label}技能 ${i + 1}`}
        showSkillIcons={showSkillIcons} value={values[i]} fallbackSkill={values[i] && (fallbackSkills[i] ?? rows[i])}
        otherSlots={values.map((entry, n) => n === i ? null : entry)}
        onChange={value => onChange(i, value)}
        renderTrigger={(open, skill, icon) => {
          const fixed = locked(i);
          const name = skill?.name || "空位";
          const slot = `第${i + 1}格${name}`;
          return <View className={"skill-edit-cell" + (source === i ? " se-src" : target === i ? " se-to" : "")}
            catchMove onTouchStart={e => start(e, i)} onTouchMove={e => move(e, false)}
            onTouchEnd={e => move(e, true)} onTouchCancel={cancel}>
            <Button className="se-pick" aria-label={(fixed ? "固定" : "更换") + slot} disabled={fixed}
              hoverClass="button-hover" onClick={() => tap(i, open)}>
              {icon}<Text>{skill?.name || "＋ 选招"}</Text>
            </Button>
            <Button className="se-grip" aria-label={"换位" + slot} aria-pressed={source === i}
              disabled={fixed} hoverClass="button-hover" onClick={() => tap(i)}>
              {fixed ? "固定" : `${i + 1} ⇄`}
            </Button>
          </View>;
        }} />
    )}
  </View>;
}
