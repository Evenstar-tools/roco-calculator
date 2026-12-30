import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { AbilityWorkbench } from "../../src/components/AbilityWorkbench.jsx";

const snapshot = {
  meta: { id: "test-snapshot" },
  skills: [
    { id: "quick", name: "快速移动", category: "status", basePower: 0 },
  ],
  spirits: [
    {
      asset: { localUrl: "/assets/spirit-test/speed-dog.png" },
      fullName: "音速犬",
      id: "spirit_db5a2cb398dc0385",
      raceStats: {
        hp: 85,
        magicalAttack: 46,
        magicalDefense: 82,
        physicalAttack: 128,
        physicalDefense: 101,
        speed: 120,
      },
      stage: "三阶",
    },
    {
      asset: null,
      fullName: "首领象",
      id: "boss-elephant",
      raceStats: {
        hp: 100,
        magicalAttack: 80,
        magicalDefense: 100,
        physicalAttack: 100,
        physicalDefense: 100,
        speed: 90,
      },
      sourceCategory: "首领形态",
      stage: "首领",
    },
  ],
};

const specialSpeedSnapshot = {
  ...snapshot,
  learnsets: [
    {
      skillIds: ["quick"],
      spiritId: "spirit_b0b427cf3d5241fa",
    },
  ],
  spirits: [
    ...snapshot.spirits,
    {
      asset: null,
      fullName: "夜枭",
      id: "spirit_b0b427cf3d5241fa",
      raceStats: {
        hp: 117,
        magicalAttack: 61,
        magicalDefense: 106,
        physicalAttack: 10,
        physicalDefense: 90,
        speed: 80,
      },
      stage: "三阶",
    },
  ],
};

function member(displayIvs) {
  return {
    displayIvs,
    natureId: "neutral",
    skills: { four: [], single: null },
    spiritId: "spirit_db5a2cb398dc0385",
  };
}

function chooseSpeedTarget(name) {
  const input = screen.getByRole("combobox", { name: "速度目标精灵" });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: name } });
  const option = screen.getAllByRole("option", { name: new RegExp(name) })[0];
  if (!option) throw new Error(`未找到速度目标：${name}`);
  fireEvent.mouseDown(option);
  fireEvent.click(option);
  return input;
}

test("临时能力分析沿用当前战斗等级，等级变化同步面板与候选", () => {
  const configuration = { ...member({ hp: 60, physicalAttack: 60, speed: 60 }), level: 99 };
  const props = { configuration, snapshot, source: { kind: "side", side: "attacker" } };
  const { rerender } = render(<AbilityWorkbench {...props} />);
  fireEvent.click(screen.getByText("手动微调"));
  const speed = () => within(screen.getByRole("group", { name: "个体值分配" }))
    .getByRole("button", { name: /取消速度个体值/ });
  expect(within(speed()).getByLabelText("速度实际值")).toHaveTextContent("284");
  rerender(<AbilityWorkbench {...props} configuration={{ ...configuration, level: 89 }} />);
  expect(within(speed()).getByLabelText("速度实际值")).toHaveTextContent("268");
});

test("满三项后可点第四项并明确替换一个已选个体值", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(screen.getByText("手动微调"));
  const investments = screen.getByRole("group", { name: "个体值分配" });
  await user.click(within(investments).getByRole("button", { name: /选择物防/ }));
  const replacement = screen.getByRole("dialog", { name: "替换个体值" });
  expect(replacement).toHaveTextContent("要将物防设为 60，请选择替换一项");
  await user.click(within(replacement).getByRole("button", { name: "替换生命" }));

  expect(within(investments).getByRole("button", { name: /取消物防/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByText("已用 3 / 3")).toBeVisible();
});

test("个体值分配同时显示属性图标、实际面板值和个体值", () => {
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  fireEvent.click(screen.getByText("手动微调"));
  const speed = within(screen.getByRole("group", { name: "个体值分配" }))
    .getByRole("button", { name: /取消速度个体值/ });
  expect(within(speed).getByLabelText("速度实际值")).toHaveTextContent("225");
  expect(speed).toHaveTextContent("个体60");
  expect(speed.querySelector('img[src="/assets/stats/speed.png"]')).toBeInTheDocument();
});

test("生命物防魔防占满三项时按三种防御性格对比", () => {
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 60,
        physicalAttack: 0,
        physicalDefense: 60,
        speed: 0,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const builds = screen.getByRole("region", { name: "耐久方案对比" });
  const cards = within(builds).getAllByRole("article");
  expect(cards).toHaveLength(3);
  expect(within(builds).getAllByRole("heading", { level: 5 }).map((heading) => heading.textContent))
    .toEqual(["综合承伤", "物理承伤", "魔法承伤"]);
  expect(cards[0]).toHaveTextContent("性格：沉默（+生命 -物攻）");
  expect(cards[1]).toHaveTextContent("性格：稳重（+物防 -物攻）");
  expect(cards[2]).toHaveTextContent("性格：警惕（+魔防 -物攻）");
  expect(within(builds).queryByText(/为什么只有一个方案|共同最优方案|三种目标一致/))
    .not.toBeInTheDocument();

  const firstCard = cards[0];
  expect(
    within(firstCard).getAllByRole("term").map((term) => term.textContent),
  ).toEqual(["速度", "综合耐久", "物理耐久", "魔法耐久"]);
  expect(within(firstCard).getByRole("button", { name: "应用到成员" })).toBeEnabled();
});

test("速度排行榜横轴支持多选口径，默认包含常用口径和特殊口径", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  expect(screen.queryByRole("slider", { name: "速度目标轴" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "速度排行榜横轴" })).toHaveAttribute("tabindex", "0");
  expect(screen.getByLabelText("速度目标口径")).toHaveTextContent(
    "极速、满速、无修正·0个体、特殊口径",
  );
  expect(screen.getByRole("checkbox", { name: "极速" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "满速" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "无修正·0个体" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "仅速度性格" })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "减速·0个体" })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "特殊口径" })).toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "减速·0个体" }));
  expect(screen.getByLabelText("速度目标口径")).toHaveTextContent(
    "极速、满速、无修正·0个体、特殊口径、减速·0个体",
  );
});

test("关闭特殊口径后隐藏全部特殊速度档并保留普通速度档", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={specialSpeedSnapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const target = screen.getByRole("combobox", { name: "速度目标精灵" });
  await user.click(target);
  await user.type(target, "夜枭");
  expect(screen.getAllByRole("option", { name: /夜枭.*快速移动/ })).toHaveLength(2);

  await user.click(screen.getByRole("checkbox", { name: "特殊口径" }));
  await user.click(target);
  await user.clear(target);
  await user.type(target, "夜枭");
  expect(screen.queryByRole("option", { name: /快速移动/ })).not.toBeInTheDocument();
  expect(screen.getAllByRole("option", { name: /夜枭/ })).toHaveLength(3);
});

test("关闭普通口径不影响同基准的特殊速度档", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={specialSpeedSnapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(screen.getByRole("checkbox", { name: "极速" }));
  const target = screen.getByRole("combobox", { name: "速度目标精灵" });
  await user.click(target);
  await user.type(target, "夜枭");

  expect(screen.queryByRole("option", { name: /^选择夜枭 \d+ 极速$/ }))
    .not.toBeInTheDocument();
  expect(screen.getByRole("option", { name: /^选择夜枭 \d+ 极速 快速移动$/ }))
    .toBeInTheDocument();
});

test("特殊口径可以单独保留且不能取消最后一个口径", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={specialSpeedSnapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(screen.getByRole("checkbox", { name: "极速" }));
  await user.click(screen.getByRole("checkbox", { name: "满速" }));
  await user.click(screen.getByRole("checkbox", { name: "无修正·0个体" }));

  expect(screen.getByLabelText("速度目标口径")).toHaveTextContent("特殊口径");
  expect(screen.getByRole("checkbox", { name: "特殊口径" })).toBeDisabled();

  const target = screen.getByRole("combobox", { name: "速度目标精灵" });
  await user.click(target);
  await user.type(target, "夜枭");
  expect(screen.getAllByRole("option", { name: /夜枭.*快速移动/ })).toHaveLength(2);
  expect(screen.queryByRole("option", { name: /^选择夜枭 \d+ (极速|满速|无修正·0个体)$/ }))
    .not.toBeInTheDocument();
});

test("目标精灵支持输入搜索并从带头像和速度的候选项锁定", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const input = screen.getByRole("combobox", { name: "速度目标精灵" });
  await user.click(input);
  await user.clear(input);
  await user.type(input, "音速");
  const listbox = screen.getByRole("listbox", { name: "速度目标候选" });
  const option = within(listbox).getByRole("option", { name: /音速犬.*260.*极速/ });
  expect(option.querySelector("img")).toBeInTheDocument();
  await user.click(option);
  expect(input.value).toMatch(/^音速犬 · 260（极速）$/);
});

test("锁定目标时只平滑移动速度横轴并居中目标", async () => {
  const previousScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
  const scrollTo = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: scrollTo,
  });

  try {
    render(
      <AbilityWorkbench
        configuration={member({
          hp: 60,
          magicalAttack: 0,
          magicalDefense: 0,
          physicalAttack: 60,
          physicalDefense: 0,
          speed: 60,
        })}
        onApplyMember={vi.fn()}
        snapshot={snapshot}
        source={{ index: 0, kind: "member" }}
      />,
    );

    chooseSpeedTarget("首领象");
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({
      behavior: "smooth",
      left: expect.any(Number),
    })));
  } finally {
    if (previousScrollTo) {
      Object.defineProperty(HTMLElement.prototype, "scrollTo", previousScrollTo);
    } else {
      delete HTMLElement.prototype.scrollTo;
    }
  }
});

test("速度一览独占展示全部档位并可选择目标返回", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  expect(screen.queryByRole("region", { name: "速度一览" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /速度一览/ }));

  const overview = screen.getByRole("region", { name: "速度一览" });
  expect(screen.queryByRole("region", { name: "耐久方案对比" })).not.toBeInTheDocument();
  expect(within(overview).getByLabelText("速度目标口径")).toBeVisible();
  expect(within(overview).getByRole("combobox", { name: "速度目标精灵" })).toBeVisible();
  const table = within(overview).getByRole("table", { name: "速度档位表" });
  const speeds = within(table).getAllByRole("rowheader").map((cell) => Number(cell.querySelector(".ability-speed-overview__tier-value").textContent));
  expect([...table.querySelectorAll("tbody th")].every((cell) =>
    cell.textContent === `${cell.querySelector(".ability-speed-overview__tier-value").textContent}${cell.querySelector(".ability-speed-overview__tier-count")?.textContent ?? ""}`,
  )).toBe(true);
  // 速度一览和速度线排行一样默认头像版，眼睛按钮切回名字。
  expect(within(overview).getByRole("button", { name: "显示精灵文字" })).toHaveAttribute("aria-pressed", "true");
  expect(speeds).toEqual([...speeds].sort((left, right) => right - left));
  expect(within(table).getAllByRole("button", { name: /在速度表选择音速犬/ })).not.toHaveLength(0);
  expect(within(table).getAllByRole("button", { name: /在速度表选择首领象/ })).not.toHaveLength(0);

  await user.click(within(table).getAllByRole("button", { name: /在速度表选择音速犬/ })[0]);
  await user.click(within(overview).getByRole("button", { name: "返回能力分析" }));
  expect(screen.getByRole("combobox", { name: "速度目标精灵" }).value)
    .toMatch(/^音速犬 · \d+（/);
  expect(screen.queryByRole("region", { name: "速度一览" })).not.toBeInTheDocument();
});

test("速度一览自动定位目标并在返回后保留口径、目标、滚动和焦点", async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  const editor = document.createElement("div");
  editor.className = "team-drawer__editor-pane";
  document.body.append(editor);
  const rendered = render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
    { container: editor },
  );

  try {
    const targetValue = chooseSpeedTarget("首领象").value;
    editor.scrollTop = 320;

    await user.click(screen.getByRole("button", { name: /速度一览/ }));
    const overview = screen.getByRole("region", { name: "速度一览" });
    await waitFor(() => expect(editor.scrollTop).toBe(0));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" }));
    expect(within(overview).getByRole("button", { name: "返回能力分析" })).toHaveFocus();
    expect(within(within(overview).getByRole("table", { name: "速度档位表" })).getByRole("button", { pressed: true })).toHaveAccessibleName(
      /在速度表选择首领象/,
    );

    await user.click(within(overview).getByLabelText("速度目标口径"));
    await user.click(within(overview).getByRole("checkbox", { name: "特殊口径" }));
    expect(within(overview).getByLabelText("速度目标口径")).not.toHaveTextContent("特殊口径");

    await user.click(within(overview).getByRole("button", { name: "返回能力分析" }));
    await waitFor(() => expect(editor.scrollTop).toBe(320));
    expect(screen.getByRole("combobox", { name: "速度目标精灵" })).toHaveValue(targetValue);
    expect(screen.getByRole("checkbox", { name: "特殊口径" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: /速度一览/ })).toHaveFocus();
  } finally {
    rendered.unmount();
    editor.remove();
    Element.prototype.scrollIntoView = originalScrollIntoView;
  }
});

test("速度一览将 Tab 焦点限制在内页并用 Escape 返回", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(screen.getByRole("button", { name: /速度一览/ }));
  const overview = screen.getByRole("region", { name: "速度一览" });
  const back = within(overview).getByRole("button", { name: "返回能力分析" });
  const tableButtons = within(within(overview).getByRole("table", { name: "速度档位表" }))
    .getAllByRole("button");
  const lastTarget = tableButtons.at(-1);

  await waitFor(() => expect(back).toHaveFocus());
  await user.tab({ shift: true });
  expect(lastTarget).toHaveFocus();
  await user.tab();
  expect(back).toHaveFocus();

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "速度一览" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "能力分析" })).toBeVisible();
  await waitFor(() => expect(screen.getByRole("button", { name: /速度一览/ })).toHaveFocus());
});

test("速度一览搜索候选打开时第一次 Escape 只关闭候选", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(screen.getByRole("button", { name: /速度一览/ }));
  const overview = screen.getByRole("region", { name: "速度一览" });
  const search = within(overview).getByRole("combobox", { name: "速度目标精灵" });
  await user.click(search);
  await user.type(search, "音速");
  expect(within(overview).getByRole("listbox", { name: "速度目标候选" })).toBeVisible();

  await user.keyboard("{Escape}");
  expect(within(overview).queryByRole("listbox", { name: "速度目标候选" }))
    .not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "速度一览" })).toBeVisible();

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "速度一览" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "能力分析" })).toBeVisible();
});

test("携带速度状态技能时可勾选并用加速后的本体速度比较", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={{
        ...member({
          hp: 60,
          magicalAttack: 0,
          magicalDefense: 0,
          physicalAttack: 60,
          physicalDefense: 0,
          speed: 60,
        }),
        skills: { four: ["quick", null, null, null], single: null },
      }}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  expect(screen.getByText("当前 225")).toBeVisible();
  await user.click(screen.getByRole("checkbox", { name: "快速移动 +80" }));
  expect(screen.getByText("当前 305")).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "速度排行榜横轴" }))
      .getByText("当前配置")
      .closest("div"),
  ).toHaveTextContent("305");
});

test("层数型特性按所选层数累计本体速度", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={{
        ...snapshot,
        spirits: snapshot.spirits.map((spirit) => spirit.id === "spirit_db5a2cb398dc0385"
          ? { ...spirit, traitIds: ["swarm"] }
          : spirit),
        traits: [{ id: "swarm", name: "虫群突袭" }],
      }}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const stacks = screen.getByRole("combobox", { name: "虫群突袭层数" });
  await user.selectOptions(stacks, "trait:swarm:3");
  expect(stacks).toHaveValue("trait:swarm:3");
  expect(screen.getByText("本体额外速度").parentElement)
    .toHaveTextContent("当前 326");
  expect(screen.queryByText(/= 面板/)).not.toBeInTheDocument();
});

test("耐久目标结果不同时保留综合、物理、魔法三栏", () => {
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const builds = screen.getByRole("region", { name: "耐久方案对比" });
  expect(
    within(builds).getAllByRole("heading", { level: 5 }).map((heading) => heading.textContent),
  ).toEqual(["综合承伤", "物理承伤", "魔法承伤"]);
});

test("应用方案后给出明确成功反馈", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={() => true}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await user.click(
    within(screen.getByRole("region", { name: "耐久方案对比" })).getAllByRole(
      "button",
      { name: "应用到成员" },
    )[0],
  );
  expect(screen.getByRole("status")).toHaveTextContent("方案已应用到成员");
});

test("keeps historical unsupported values visible and pauses analysis until explicit repair", async () => {
  const user = userEvent.setup();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 54,
        magicalAttack: 48,
        magicalDefense: 60,
        physicalAttack: 60,
        physicalDefense: 60,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  expect(screen.getByRole("alert")).toHaveTextContent("历史配置不符合个体值分配规则");
  expect(screen.getByText("54")).toBeVisible();
  expect(screen.queryByRole("region", { name: "耐久方案对比" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "清空个体值并重选" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "耐久方案对比" })).toBeVisible();
});

test("applies an explicit recommendation to the member without mutating the source object", async () => {
  const user = userEvent.setup();
  const original = member({
    hp: 60,
    magicalAttack: 0,
    magicalDefense: 0,
    physicalAttack: 60,
    physicalDefense: 0,
    speed: 60,
  });
  const onApplyMember = vi.fn();
  render(
    <AbilityWorkbench
      configuration={original}
      onApplyMember={onApplyMember}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  const builds = screen.getByRole("region", { name: "耐久方案对比" });
  const buttons = within(builds).getAllByRole("button", { name: "应用到成员" });
  await user.click(buttons[1]);

  expect(onApplyMember).toHaveBeenCalledWith(
    expect.objectContaining({
      displayIvs: expect.objectContaining({
        hp: expect.any(Number),
        physicalDefense: expect.any(Number),
      }),
      spiritId: "spirit_db5a2cb398dc0385",
    }),
  );
  expect(original.displayIvs).toEqual({
    hp: 60,
    magicalAttack: 0,
    magicalDefense: 0,
    physicalAttack: 60,
    physicalDefense: 0,
    speed: 60,
  });
});

test("keeps analysis context and advances the local baseline after a successful apply", async () => {
  const user = userEvent.setup();

  function ApplyHarness() {
    const [configuration, setConfiguration] = useState(() =>
      member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      }),
    );
    return (
      <AbilityWorkbench
        configuration={configuration}
        onApplyMember={(next) => {
          setConfiguration(next);
          return true;
        }}
        snapshot={snapshot}
        source={{ index: 0, kind: "member", teamId: "team-1" }}
      />
    );
  }

  render(<ApplyHarness />);
  const targetPicker = chooseSpeedTarget("音速犬");
  const selectedTarget = targetPicker.value;
  await user.selectOptions(
    screen.getByRole("combobox", { name: "推荐速度约束" }),
    "unlocked",
  );
  await user.click(screen.getByRole("button", { name: "物攻已锁" }));

  const previousHp = screen.getByLabelText("已保存配置摘要").textContent;
  await user.click(
    within(screen.getByRole("region", { name: "耐久方案对比" })).getAllByRole(
      "button",
      { name: "应用到成员" },
    )[1],
  );

  expect(screen.getByRole("combobox", { name: "速度目标精灵" })).toHaveValue(selectedTarget);
  expect(screen.getByRole("combobox", { name: "推荐速度约束" })).toHaveValue(
    "unlocked",
  );
  expect(screen.getByRole("button", { name: "物攻未锁" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await waitFor(() =>
    expect(screen.getByLabelText("已保存配置摘要").textContent).not.toBe(
      previousHp,
    ),
  );
  expect(screen.queryByText(/分析草稿尚未应用/)).not.toBeInTheDocument();
});

test("advances a temporary side baseline even when its entry prop stays unchanged", async () => {
  const user = userEvent.setup();
  const onApplySide = vi.fn(() => true);
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplySide={onApplySide}
      snapshot={snapshot}
      source={{ kind: "side", side: "attacker" }}
    />,
  );

  const before = screen.getByLabelText("当前配置摘要").textContent;
  await user.click(
    within(screen.getByRole("region", { name: "耐久方案对比" })).getAllByRole(
      "button",
      { name: "应用回攻击方" },
    )[1],
  );

  expect(onApplySide).toHaveBeenCalledOnce();
  await waitFor(() =>
    expect(screen.getByLabelText("当前配置摘要").textContent).not.toBe(before),
  );
  expect(screen.queryByText(/分析草稿尚未应用/)).not.toBeInTheDocument();
});

test("rebuilds the draft when the same member receives an external configuration", async () => {
  const source = { index: 0, kind: "member", teamId: "team-1" };
  const first = member({
    hp: 60,
    magicalAttack: 0,
    magicalDefense: 0,
    physicalAttack: 60,
    physicalDefense: 0,
    speed: 60,
  });
  const second = member({
    hp: 0,
    magicalAttack: 0,
    magicalDefense: 60,
    physicalAttack: 0,
    physicalDefense: 60,
    speed: 60,
  });
  const rendered = render(
    <AbilityWorkbench
      configuration={first}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={source}
    />,
  );

  const selectedTarget = chooseSpeedTarget("首领象").value;
  rendered.rerender(
    <AbilityWorkbench
      configuration={second}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={source}
    />,
  );

  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "速度目标精灵" })).toHaveValue(selectedTarget),
  );
  fireEvent.click(screen.getByText("手动微调"));
  const investments = screen.getByRole("group", { name: "个体值分配" });
  expect(within(investments).getByRole("button", { name: /取消物防个体值/ })).toBeEnabled();
  expect(within(investments).getByRole("button", { name: /取消魔防个体值/ })).toBeEnabled();
  expect(within(investments).getByRole("button", { name: /取消速度个体值/ })).toBeEnabled();
  expect(screen.queryByText(/分析草稿尚未应用/)).not.toBeInTheDocument();
});

test("does not mark a normalized incoming configuration dirty on first render", async () => {
  const onDirtyChange = vi.fn();
  render(
    <AbilityWorkbench
      configuration={{
        displayIvs: { physicalAttack: 60 },
        skills: { four: [], single: null },
        spiritId: "spirit_db5a2cb398dc0385",
      }}
      onApplyMember={vi.fn()}
      onDirtyChange={onDirtyChange}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  expect(screen.queryByText(/分析草稿尚未应用/)).not.toBeInTheDocument();
});

test("does not mark analysis-only target and solver controls as an unapplied member draft", async () => {
  const user = userEvent.setup();
  const onDirtyChange = vi.fn();
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 0,
        physicalAttack: 60,
        physicalDefense: 0,
        speed: 60,
      })}
      onApplyMember={vi.fn()}
      onDirtyChange={onDirtyChange}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  onDirtyChange.mockClear();
  const targetPicker = screen.getByRole("combobox", {
    name: "速度目标精灵",
  });
  expect(targetPicker.value).toMatch(/^音速犬 · \d+（/);
  const original = targetPicker.value;
  fireEvent.focus(targetPicker);
  fireEvent.keyDown(targetPicker, { key: "Enter" });
  expect(targetPicker).toHaveValue(original);
  chooseSpeedTarget("首领象");
  expect(targetPicker.value).toMatch(/^首领象 · \d+（/);
  expect(onDirtyChange).not.toHaveBeenCalled();
  expect(screen.queryByText(/试算草稿/)).not.toBeInTheDocument();

  await user.selectOptions(
    screen.getByRole("combobox", { name: "推荐速度约束" }),
    "unlocked",
  );
  expect(onDirtyChange).not.toHaveBeenCalled();
  expect(screen.queryByText(/试算草稿/)).not.toBeInTheDocument();
});

test("shows the current spirit and nearby entries in each durability preview", () => {
  const nearbySnapshot = {
    ...snapshot,
    spirits: [
      ...[
        "spirit_d7a201531161488e",
        "spirit_537679016e3ec4bb",
        "spirit_4ec76429db5748d4",
        "spirit_6d78e04a6736155b",
        "spirit_39d8b867216c267d",
      ].map((id, index) => ({
        fullName: `耐久测试${index + 1}`,
        id,
        raceStats: {
          hp: 200 - index * 10,
          magicalAttack: 80,
          magicalDefense: 200 - index * 10,
          physicalAttack: 80,
          physicalDefense: 200 - index * 10,
          speed: 80,
        },
        stage: "三阶",
      })),
      ...snapshot.spirits,
    ],
  };
  render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 60,
        physicalAttack: 0,
        physicalDefense: 60,
        speed: 0,
      })}
      onApplyMember={vi.fn()}
      snapshot={nearbySnapshot}
      source={{ index: 0, kind: "member" }}
    />,
  );

  for (const metric of ["物理耐久", "魔法耐久", "综合耐久"]) {
    const preview = screen.getByRole("region", { name: `${metric}当前附近排名` });
    const current = within(preview).getByText("音速犬").closest("li");
    expect(current).toHaveAttribute("aria-current", "true");
    expect(within(preview).getAllByRole("listitem")).toHaveLength(4);
  }
});

test("scrolls to the current spirit in the full ranking and restores the editor position", async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  const editor = document.createElement("div");
  editor.className = "team-drawer__editor-pane";
  document.body.append(editor);
  const rendered = render(
    <AbilityWorkbench
      configuration={member({
        hp: 60,
        magicalAttack: 0,
        magicalDefense: 60,
        physicalAttack: 0,
        physicalDefense: 60,
        speed: 0,
      })}
      onApplyMember={vi.fn()}
      snapshot={snapshot}
      source={{ index: 0, kind: "member" }}
    />,
    { container: editor },
  );
  editor.scrollTop = 320;

  await user.click(screen.getByRole("button", { name: "查看完整耐久榜" }));
  await waitFor(() => expect(editor.scrollTop).toBe(0));
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" }));
  expect(screen.getByRole("button", { name: "返回能力分析" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "返回能力分析" }));
  await waitFor(() => expect(editor.scrollTop).toBe(320));
  expect(screen.getByRole("button", { name: "查看完整耐久榜" })).toHaveFocus();

  rendered.unmount();
  editor.remove();
  Element.prototype.scrollIntoView = originalScrollIntoView;
});
