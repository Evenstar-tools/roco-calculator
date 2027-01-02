import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Taro from "@tarojs/taro";
import SkillSlots from "../src/components/SkillSlots.jsx";

const choices = ["抓挠", "过充电", "防御", "愿力冲击", "音爆"].map((name, i) => ({
  id: "s" + i, name, category: "physical", basePower: 50, type: "普通",
}));
const slots = ["s0", { skillId: "s1", power: 95 }, null, "s3"];
const point = i => ({ clientX: 65 + (i % 2) * 150, clientY: 46 + Math.floor(i / 2) * 60, identifier: 3 });
const boxes = Array.from({ length: 7 }, (_, i) => {
  const { clientX: x, clientY: y } = point(i);
  return { left: x - 60, right: x + 60, top: y - 24, bottom: y + 24 };
});
const cells = () => [...document.querySelectorAll(".skill-edit-cell")];
const pick = i => cells()[i].querySelector(".se-pick");
const grip = i => cells()[i].querySelector(".se-grip");
const start = i => fireEvent.touchStart(pick(i), { touches: [point(i)] });
const move = (from, to) => fireEvent.touchMove(pick(from), { touches: [point(to)] });
const end = (from, p) => fireEvent.touchEnd(pick(from), { touches: [], changedTouches: [p] });

function mount(initial = slots, delay = false) {
  const swap = vi.fn(), change = vi.fn(), select = vi.fn();
  const pending = [];
  Taro.createSelectorQuery = () => ({
    selectAll: () => ({ boundingClientRect() {} }),
    exec: cb => delay ? pending.push(() => cb([boxes])) : cb([boxes]),
  });
  function Host() {
    const [values, setValues] = useState(initial);
    return <SkillSlots choices={choices} values={values} label="出招方" selectedIndex={0}
      onSelect={select} onSwap={(i, j) => {
        swap(i, j);
        const next = values.slice();
        [next[i], next[j]] = [next[j], next[i]];
        setValues(next);
      }}
      onChange={(index, value) => {
        change(index, value);
        setValues(values.map((entry, i) => index === i ? value : entry));
      }} />;
  }
  const view = render(<Host />);
  return { swap, change, select, pending, ...view };
}
afterEach(() => { delete Taro.createSelectorQuery; });

test("轻点整格和空格直达选择器，换招只改本格，不改变技能选中状态", () => {
  const { change, select, swap } = mount();
  expect(pick(0)).toHaveAccessibleName("更换第1格抓挠");
  expect(pick(2)).toHaveAccessibleName("更换第3格空位");
  start(2);
  end(2, { ...point(2), clientX: point(2).clientX + 6 });
  fireEvent.click(pick(2));
  fireEvent.click(within(screen.getByRole("dialog")).getByText("音爆"));
  expect(pick(2)).toHaveTextContent("音爆");
  expect(change.mock.calls).toEqual([[2, "s4"]]);
  fireEvent.click(pick(1));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(select).not.toHaveBeenCalled();
  expect(swap).not.toHaveBeenCalled();
});

test("拖到另一格后转向、连续换位、释放后合成 tap 都不误弹选择器", () => {
  const { swap, change } = mount();
  expect(cells()[0]).toHaveAttribute("data-catch-move", "true");
  start(0);
  move(0, 1);
  expect(cells()[0]).toHaveClass("se-src");
  expect(cells()[1]).toHaveClass("se-to");
  move(0, 3);
  expect(cells()[1]).not.toHaveClass("se-to");
  expect(cells()[3]).toHaveClass("se-to");
  end(0, point(3));
  fireEvent.click(pick(0));
  expect(pick(3)).toHaveTextContent("抓挠");
  start(3);
  end(3, point(2));
  expect(pick(2)).toHaveTextContent("抓挠");
  expect(swap.mock.calls).toEqual([[0, 3], [3, 2]]);
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("七槽、固定格禁换、出界及取消，不影响无拖动的把手续换", () => {
  const { swap } = mount([...slots, null, { skillId: "s2", fixedSlotSource: "trait" }, "s4"]);
  expect(cells()).toHaveLength(7);
  expect(pick(5)).toBeDisabled();
  expect(grip(5)).toBeDisabled();
  start(1);
  move(1, 5);
  expect(cells()[5]).not.toHaveClass("se-to");
  end(1, point(5));
  start(3);
  move(3, 0);
  end(3, { ...point(0), clientY: -1 });
  start(0);
  move(0, 3);
  fireEvent.touchCancel(pick(0));
  fireEvent.click(pick(0));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(swap).not.toHaveBeenCalled();
  fireEvent.click(grip(6));
  expect(grip(6)).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(grip(2));
  expect(pick(2)).toHaveTextContent("音爆");
  expect(swap.mock.calls).toEqual([[6, 2]]);
});

test("快速释放等待本次原生测量，旧测量和退出后的回调无效", () => {
  const { pending, swap, unmount } = mount(slots, true);
  start(0);
  end(0, point(1));
  start(2);
  end(2, point(3));
  act(() => pending.forEach(cb => cb()));
  expect(swap.mock.calls).toEqual([[2, 3]]);
  start(0);
  end(0, point(1));
  unmount();
  act(() => pending.at(-1)());
  expect(swap.mock.calls).toEqual([[2, 3]]);
});
