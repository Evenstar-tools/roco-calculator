import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import snapshot from "../src/data/bundled-runtime.js";
import { FormPreferenceProvider } from "../src/state/form-preferences.jsx";
import AppHeader from "../src/components/AppHeader.jsx";
import SpiritPicker from "../src/components/SpiritPicker.jsx";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { createProductInitialState, selectSpirit, switchBattleForm } from "../src/shared/state/calculator-session.js";
import { createCombatantView } from "../src/view-models/combatant.js";
import { createDirectionTraitViews } from "../src/view-models/traits.js";
import { encodeSharePayload, decodeSharePayload } from "../src/share/payload.js";
import { createPersistence } from "../src/state/persistence.js";

const spirit = (name) => snapshot.spirits.find((entry) => entry.fullName === name);
function formState() {
  const initialState = createProductInitialState(snapshot);
  let state = selectSpirit(initialState, { initialState, side: "attacker", snapshot, spiritId: spirit("梦想三三").id }).state;
  state = selectSpirit(state, { initialState, side: "defender", snapshot, spiritId: spirit("迪莫").id }).state;
  return switchBattleForm(state, { side: "attacker", snapshot, spiritId: spirit("奇梦咪").id }).state;
}

test("小程序再次打开显示同族，切形态与普通搜索独立", () => {
  const onChange = vi.fn(), onFormChange = vi.fn();
  render(<SpiritPicker side="attacker" spirits={snapshot.spirits} value={spirit("梦想三三").id}
    formSide={{ spiritId: spirit("梦想三三").id }} onChange={onChange} onFormChange={onFormChange} open />);
  expect(screen.getByText("萌化保留配置")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "切换形态气球猫" }));
  expect(onFormChange).toHaveBeenCalledWith(spirit("气球猫").id);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "萌化保留配置" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByText("载入目标预设"));
  fireEvent.click(screen.getByRole("button", { name: "选择气球猫" }));
  expect(onChange).toHaveBeenCalledWith(spirit("气球猫").id);
  expect(onFormChange).toHaveBeenCalledTimes(1);
  fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), { target: { value: "迪莫" } });
  fireEvent.click(screen.getByRole("button", { name: "选择迪莫", exact: true }));
  expect(onChange).toHaveBeenCalledWith(spirit("迪莫").id);
});

test("小程序面板和特性取同一形态，分享往返保留形态覆盖", () => {
  const state = formState();
  expect(createCombatantView(snapshot, state.sides.attacker).spirit.fullName).toBe("奇梦咪");
  expect(createDirectionTraitViews(snapshot, state, "forward").attacker.name).toBe("三鼓作气");
  const restored = decodeSharePayload(encodeSharePayload(state), snapshot);
  expect(restored.sides.attacker.battleForm).toEqual(state.sides.attacker.battleForm);
});

test("小程序本场形态持久化恢复，不丢原配置身份", () => {
  const values = new Map();
  const persistence = createPersistence({ storage: { get: (key) => values.get(key), set: (key, value) => values.set(key, value), remove: (key) => values.delete(key) } });
  const state = formState();
  persistence.save(state);
  const stored = createCalculatorStore(snapshot, persistence.load(snapshot)).getState();
  persistence.save(stored);
  for (const restored of [stored, persistence.load(snapshot), decodeSharePayload(encodeSharePayload(stored), snapshot)]) {
    expect(restored.sides.attacker.battleForm).toEqual(state.sides.attacker.battleForm);
    expect(restored.sides.attacker.spiritId).toBe(spirit("梦想三三").id);
  }
});

test("真实工作区入口切形态保留状态且可撤回，不写预设", () => {
  const initial = formState();
  const store = createCalculatorStore(snapshot, initial);
  const onPresetAllocationChange = vi.fn();
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled onPresetAllocationChange={onPresetAllocationChange} />);
  fireEvent.click(screen.getByRole("button", { name: "攻击方宠物摘要" }));
  fireEvent.click(screen.getByRole("button", { name: "切换形态气球猫" }));
  const switched = store.getState();
  expect(createCombatantView(snapshot, switched.sides.attacker).spirit.fullName).toBe("气球猫");
  const restored = decodeSharePayload(encodeSharePayload(switched), snapshot);
  expect(createCombatantView(snapshot, restored.sides.attacker).spirit.fullName).toBe("气球猫");
  const values = new Map();
  const persistence = createPersistence({ storage: { get: key => values.get(key), set: (key, value) => values.set(key, value), remove: key => values.delete(key) } });
  persistence.save(switched);
  expect(createCombatantView(snapshot, persistence.load(snapshot).sides.attacker).spirit.fullName).toBe("气球猫");
  expect(store.getState().directions).toEqual(initial.directions);
  expect(onPresetAllocationChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /撤回上一步/ }));
  expect(store.getState().sides.attacker.battleForm).toEqual(initial.sides.attacker.battleForm);
  expect(createCombatantView(snapshot, store.getState().sides.attacker).spirit.fullName).toBe("奇梦咪");
});


test.each([
  ["迪莫", "圣火迪莫", "点燃", ["光", "火"]],
  ["阿布", "超能阿布", "圣龙的守护", ["龙"]],
])("升阶 %s → %s 载入目标配置和系别，萌化退阶才沿用", (low, high, traitName, types) => {
  const initialState = createProductInitialState(snapshot);
  const side = "attacker";
  const start = selectSpirit(initialState, { initialState, side, snapshot, spiritId: spirit(low).id }).state;
  const store = createCalculatorStore(snapshot, start);
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled />);
  const choose = name => {
    fireEvent.click(screen.getByRole("button", { name: "攻击方宠物摘要" }));
    fireEvent.click(screen.getByRole("button", { name: (name === high ? "选择" : "切换形态") + name }));
  };
  choose(high);
  const active = () => createCombatantView(snapshot, store.getState().sides.attacker).spirit;
  expect(active()).toMatchObject({ fullName: high, traitName, types });
  expect(screen.queryByText(/特性沿用/)).toBeNull();
  const own = selectSpirit(start, { initialState, side, snapshot, spiritId: spirit(high).id }).state.sides.attacker;
  const loaded = store.getState().sides.attacker;
  expect(loaded.spiritId).toBe(own.spiritId);
  expect(loaded.battleForm).toBeUndefined();
  expect(loaded.skills).toEqual(own.skills);
  expect(loaded.displayIvs).toEqual(own.displayIvs);
  expect(createDirectionTraitViews(snapshot, store.getState(), "forward").attacker.name).toBe(traitName);
  const shared = decodeSharePayload(encodeSharePayload(store.getState()), snapshot);
  expect(createCombatantView(snapshot, shared.sides.attacker).spirit).toMatchObject({ fullName: high, traitName, types });
  choose(low);
  expect(store.getState().sides.attacker.skills).toEqual(loaded.skills);
  expect(store.getState().sides.attacker.displayIvs).toEqual(loaded.displayIvs);
  expect(active()).toMatchObject({ fullName: low, traitName, types, battleFormTraitRetained: true });
  expect(screen.getByText("特性沿用：" + traitName)).toBeVisible();
  fireEvent.click(screen.getByLabelText("撤回上一步"));
  expect(active().fullName).toBe(high);
});

test("古齿帝牙退到冰晶古齿虎仍按骑士誓言行动，撤回后复原", () => {
  const initialState = createProductInitialState(snapshot);
  const side = "attacker";
  const start = selectSpirit(initialState, { initialState, side, snapshot, spiritId: spirit("古齿帝牙").id }).state;
  const store = createCalculatorStore(snapshot, start);
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled />);
  fireEvent.click(screen.getByRole("button", { name: "攻击方宠物摘要" }));
  fireEvent.click(screen.getByRole("button", { name: "切换形态冰晶古齿虎" }));
  const row = store.getState().sides.attacker;
  expect(row.s6Turn.moe).toBeGreaterThan(0);
  expect(createCombatantView(snapshot, row).spirit).toMatchObject({ fullName: "冰晶古齿虎", traitName: "骑士誓言" });
  expect(createDirectionTraitViews(snapshot, store.getState(), "forward").attacker.name).toBe("骑士誓言");
  fireEvent.click(screen.getByLabelText("撤回上一步"));
  expect(store.getState().sides.attacker).toEqual(start.sides.attacker);
});

test("旧档和分享码仍保留隐藏精灵，空搜收藏与手动搜索不提供该项", () => {
  const initialState = createProductInitialState(snapshot);
  const hidden = spirit("圣龙阿布");
  const old = selectSpirit(initialState, { initialState, snapshot, side: "attacker", spiritId: hidden.id }).state;
  const values = new Map();
  const persistence = createPersistence({ storage: { get: k => values.get(k), set: (k, v) => values.set(k, v), remove: k => values.delete(k) } });
  persistence.save(old);
  const restored = persistence.load(snapshot);
  expect(restored.sides.attacker.spiritId).toBe(hidden.id);
  expect(decodeSharePayload(encodeSharePayload(restored), snapshot).sides.attacker.spiritId).toBe(hidden.id);
  render(<SpiritPicker side="attacker" spirits={snapshot.spirits} value={hidden.id}
    favoriteIds={[hidden.id, spirit("阿布").id]} onChange={vi.fn()} open />);
  expect(screen.queryByText("圣龙阿布")).toBeNull();
  expect(screen.getByText("阿布")).toBeVisible();
  fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), { target: { value: "阿布" } });
  expect(screen.queryByText("圣龙阿布")).toBeNull();
  expect(screen.getByText("超能阿布")).toBeVisible();
  expect(screen.getByText("武斗酷猫（陪伴阿布的样子）")).toBeVisible();
});

test("形态记忆默认关闭，开启后区分攻守，关闭时清除，写入失败不误报", () => {
  const store = new Map();
  const storage = { get: (key) => store.get(key), set: (key, value) => store.set(key, value), remove: (key) => store.delete(key) };
  const onError = vi.fn();
  const renderView = (side) => (
    <FormPreferenceProvider storage={storage} onError={onError}>
      <AppHeader />
      <SpiritPicker key={side} side={side} spirits={snapshot.spirits} value={spirit("梦想三三").id}
        formSide={{ spiritId: spirit("梦想三三").id }} onChange={vi.fn()} onFormChange={vi.fn()} open />
    </FormPreferenceProvider>
  );
  const toggle = () => {
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const button = screen.getByRole("switch", { name: "记住切形态偏好" });
    fireEvent.click(button);
    fireEvent.click(document.querySelector(".settings-sheet__close"));
  };
  const expectPreset = (label) => expect(document.querySelector(".spirit-picker__preset.preset-on")).toHaveTextContent(label);
  let page = render(renderView("attacker"));
  const choosePreset = () => fireEvent.click(screen.getByText("载入目标预设"));
  choosePreset();
  expectPreset("载入目标预设");
  expect(store.size).toBe(0);
  page.unmount();
  page = render(renderView("attacker"));
  expectPreset("萌化保留配置");
  toggle();
  choosePreset();
  expect(store.size).toBe(1);
  page.unmount();
  page = render(renderView("attacker"));
  expectPreset("载入目标预设");
  page.rerender(renderView("defender"));
  expectPreset("萌化保留配置");
  toggle();
  expect(store.size).toBe(0);
  page.rerender(renderView("attacker"));
  expectPreset("萌化保留配置");
  storage.set = () => {};
  toggle();
  expect(onError).toHaveBeenCalledWith("切形态偏好保存失败");
  expect(store.size).toBe(0);
});
