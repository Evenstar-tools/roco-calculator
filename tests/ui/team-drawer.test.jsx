import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { expect, test, vi } from "vitest";
import { TeamDrawer } from "../../src/components/TeamDrawer.jsx";
import { teamPresetsRepository } from "../../src/state/team-presets.js";

const snapshot = {
  learnsets: [
    {
      skillIds: ["fire-a", "fire-b", "fire-c", "fire-d"],
      spiritId: "sonic-dog",
    },
    {
      skillIds: ["water-a"],
      spiritId: "water-spirit",
    },
  ],
  skills: [
    {
      basePower: 80,
      category: "physical",
      cost: 1,
      id: "fire-a",
      name: "风力冲击",
      type: "火",
    },
    {
      basePower: 60,
      category: "magical",
      cost: 1,
      id: "fire-b",
      name: "火焰喷发",
      description: "对敌方精灵造成魔法伤害。",
      type: "火",
    },
    {
      basePower: null,
      category: "status",
      cost: 2,
      id: "fire-c",
      name: "热身",
      type: "火",
    },
    {
      basePower: null,
      category: "defense",
      cost: 2,
      id: "fire-d",
      name: "火盾",
      type: "火",
    },
    {
      basePower: 60,
      category: "magical",
      cost: 1,
      id: "water-a",
      name: "水之波纹",
      type: "水",
    },
  ],
  spirits: [
    {
      asset: null,
      fullName: "音速犬",
      id: "sonic-dog",
      raceStats: {
        hp: 85,
        magicalAttack: 46,
        magicalDefense: 82,
        physicalAttack: 128,
        physicalDefense: 101,
        speed: 120,
      },
      stage: "三阶",
      traitName: "专注力",
      types: ["火"],
    },
    {
      asset: null,
      fullName: "水灵",
      id: "water-spirit",
      raceStats: {
        hp: 125,
        magicalAttack: 127,
        magicalDefense: 132,
        physicalAttack: 58,
        physicalDefense: 94,
        speed: 85,
      },
      stage: "三阶",
      traitName: "浸润",
      types: ["水"],
    },
  ],
};

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

function DrawerHarness({
  analysisEntry,
  getSpiritConfiguration = () => null,
  onApply = vi.fn(),
  onApplyAnalysisSide = vi.fn(),
  onCaptureSide = vi.fn(),
  onDeleteTeamOverride,
  onMemberChange = () => {},
  spiritChoices,
  snapshotOverride = snapshot,
}) {
  const triggerRef = useRef(null);
  const [store] = useState(() => {
    let id = 0;
    return teamPresetsRepository({
      idFactory: () => `team-${(id += 1)}`,
      now: () => "2026-07-24T00:00:00.000Z",
      storage: memoryStorage(),
    });
  });
  const [open, setOpen] = useState(true);
  const [teamsState, setTeamsState] = useState(() => store.load(snapshotOverride));

  return (
    <>
      <button onClick={() => setOpen(true)} ref={triggerRef} type="button">
        打开队伍
      </button>
      <TeamDrawer
        analysisEntry={analysisEntry}
        getSpiritConfiguration={getSpiritConfiguration}
        onActiveTeamChange={(id) =>
          setTeamsState((state) => store.setActive(state, id))
        }
        onApply={onApply}
        onApplyAnalysisSide={onApplyAnalysisSide}
        onCaptureSide={onCaptureSide}
        onClose={() => setOpen(false)}
        onCreateTeam={(name) =>
          setTeamsState((state) => store.create(state, name))
        }
        onDeleteTeam={
          onDeleteTeamOverride ??
          ((id) => setTeamsState((state) => store.remove(state, id)))
        }
        onDuplicateTeam={(id) =>
          setTeamsState((state) => store.duplicate(state, id))
        }
        onMemberChange={(teamId, index, member) => {
          onMemberChange(teamId, index, member);
          setTeamsState((state) =>
            store.updateMember(state, teamId, index, member),
          );
        }}
        onRenameTeam={(id, name) =>
          setTeamsState((state) => store.rename(state, id, name))
        }
        onAnalysisEntryClear={() => {}}
        open={open}
        returnFocusRef={triggerRef}
        snapshot={snapshotOverride}
        spiritChoices={spiritChoices}
        teamsState={teamsState}
      />
    </>
  );
}

test("队伍图鉴支持双属性、跳页、连续添加跳过已有队员，浏览不会直接替换", () => {
  const [fire, water] = snapshot.spirits;
  const choices = [fire, { ...water, types: ["水", "龙"] },
    ...Array.from({ length: 24 }, (_, i) => ({ ...fire, id: "dex-" + i, fullName: "火系" + i })),
    { ...water, id: "hidden", fullName: "隐藏", catalogAvailable: false },
    { ...water, id: "pending", fullName: "待定", calculationStatus: "pending-race-stats" }];
  const changed = vi.fn();
  render(<DrawerHarness spiritChoices={choices} onMemberChange={changed} />);
  const click = name => fireEvent.click(screen.getByRole("button", { name }));
  click("新建六人队伍");
  click("下一页");
  expect(screen.getByRole("button", { name: "选入1号位 · 火系23" })).toBeVisible();
  click("水");
  expect(screen.getByLabelText("图鉴页码")).toHaveValue("1");
  expect(screen.queryByText("隐藏")).not.toBeInTheDocument();
  expect(screen.queryByText("待定")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("第二属性"), {target:{value:"龙"}});
  expect(screen.getByRole("button", { name: "选入1号位 · 水灵" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("第二属性"), {target:{value:"火"}});
  expect(screen.getByText("没有符合筛选的精灵")).toBeVisible();
  click("龙");
  click("编辑空位 2");
  click("选入2号位 · 水灵");
  click("图鉴选宠");
  click("返回配置");
  expect(changed).toHaveBeenCalledTimes(1);
  click("编辑空位 1");
  click("火");
  fireEvent.click(screen.getByLabelText("连续添加"));
  click("选入1号位 · 音速犬");
  expect(screen.getByRole("button", { name: "编辑空位 3" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "编辑水灵" })).toBeVisible();
});

test("图鉴按实配面板排序，预览与候选不改队伍，选入后防重复", async () => {
  const changed = vi.fn();
  const input = {...snapshot, meta:{seasonId:"S6"}, spirits:snapshot.spirits.map((s,i) =>
    i ? s : {...s, rankedBannedSkillIds:["fire-b"]})};
  render(<DrawerHarness spiritChoices={input.spirits} onMemberChange={changed} snapshotOverride={input} />);
  const click = name => fireEvent.click(screen.getByRole("button", { name }));
  const search = value => fireEvent.change(screen.getByLabelText("搜索图鉴"), {target:{value}});
  click("新建六人队伍");
  search("火焰喷发");
  expect(screen.getByText("没有符合筛选的精灵")).toBeVisible();
  search("专注力 风力冲击");
  expect(screen.getByRole("button", {name:"选入1号位 · 音速犬"})).toBeVisible();
  search("");
  fireEvent.change(screen.getByLabelText("图鉴排序"), {target:{value:"hp"}});
  expect(screen.getAllByRole("button", {name:/^选入1号位/})[0]).toHaveAccessibleName("选入1号位 · 水灵");
  click("查看音速犬详情");
  expect(screen.getByRole("region",{name:"音速犬的配置预览"})).toHaveTextContent(/专注力.*60 级面板.*风力冲击/);
  await waitFor(() => expect(screen.getByRole("region",{name:"音速犬的配置预览"})).toHaveFocus());
  expect(screen.queryByLabelText(/的候选设置/)).toBeNull();
  click("加入候选");
  expect(screen.getByRole("button", {name:"移出候选 · 音速犬"})).toHaveAttribute("aria-pressed","true");
  click("移出候选");
  click("关闭预览");
  await waitFor(() => expect(screen.getByRole("button",{name:"查看音速犬详情"})).toHaveFocus());
  click("加入候选 · 音速犬");
  click("我的候选");
  expect(screen.queryByRole("button", {name:"选入1号位 · 水灵"})).toBeNull();
  expect(changed).not.toHaveBeenCalled();
  click("移出候选 · 音速犬");
  click("清除筛选");
  fireEvent.click(screen.getByLabelText("连续添加"));
  click("选入1号位 · 音速犬");
  expect(screen.getByRole("button", {name:"选入2号位 · 音速犬"})).toBeDisabled();
  expect(changed).toHaveBeenCalledTimes(1);
});

test("S6 组队只开三项个体，取消一项后可以换选", () => {
  const preset = {
    natureId: "silent",
    displayIvs: { hp: 60, physicalDefense: 60, magicalDefense: 60, physicalAttack: 0, magicalAttack: 0, speed: 0 },
    skills: ["fire-a", "fire-b", "fire-c", "fire-d"],
  };
  const input = { ...snapshot, meta: { seasonId: "S6" }, pvpPresets: { "sonic-dog": preset } };
  render(<DrawerHarness snapshotOverride={input} />);
  fireEvent.click(screen.getByRole("button", { name: "新建六人队伍" }));
  fireEvent.click(screen.getByRole("button", { name: "选入1号位 · 音速犬" }));
  const speed = screen.getByLabelText("成员速度个体加点");
  const defense = screen.getByLabelText("成员魔防个体加点");
  expect(speed).toBeDisabled();
  fireEvent.click(defense);
  expect(speed).toBeEnabled();
  fireEvent.click(speed);
  expect(defense).toBeDisabled();
  expect(speed).toBeChecked();
  expect(preset.displayIvs.speed).toBe(0);
});

test("统一身份头可展开精灵选择框，也能从能力分析返回更换", async () => {
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    render(<DrawerHarness />);
    fireEvent.click(screen.getByRole("button", { name: "新建六人队伍" }));
    for (const fromAnalysis of [false, true]) {
      if (fromAnalysis) fireEvent.click(screen.getByRole("button", { name: "能力分析", exact: true }));
      fireEvent.click(screen.getByRole("button", { name: fromAnalysis ? "更换精灵" : "展开成员精灵列表" }));
      await waitFor(() => expect(screen.getByRole("combobox", { name: "成员精灵" })).toHaveFocus());
      expect(screen.getByRole("combobox", { name: "成员精灵" })).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(screen.getByRole("option", { name: /音速犬/ }));
      expect(screen.getByRole("combobox", { name: "成员精灵" })).toHaveValue("音速犬");
      expect(screen.getByRole("button", { name: "编辑音速犬" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getAllByRole("combobox", { name: "成员精灵" })).toHaveLength(1);
      expect(screen.queryByRole("button", { name: "进入能力分析", exact: true })).not.toBeInTheDocument();
    }
  } finally {
    if (scrollIntoView) HTMLElement.prototype.scrollIntoView = scrollIntoView;
    else delete HTMLElement.prototype.scrollIntoView;
  }
});

test("空队伍导入入口复用阵容导入，返回后仍可新建队伍", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ spirits: {}, skills: {}, magic: {} }) }));
  const { unmount } = render(<DrawerHarness />);
  try {
    const dialog = screen.getByRole("dialog", { name: "队伍" });
    expect(dialog).toHaveAttribute("data-empty", "true");
    fireEvent.click(screen.getByRole("button", { name: "导入已有阵容" }));
    expect(await screen.findByRole("region", { name: "阵容导入" })).toBeVisible();
    expect(screen.getByRole("button", { name: "解析阵容" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "返回队伍" }));
    expect(screen.getByRole("button", { name: "导入已有阵容" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "新建六人队伍" }));
    expect(dialog).toHaveAttribute("data-empty", "false");
    expect(screen.getByRole("button", { name: "复制队伍" })).toBeEnabled();
  } finally { unmount(); vi.unstubAllGlobals(); }
});

test("opens a temporary calculator-side analysis without creating a team slot", async () => {
  const onApplyAnalysisSide = vi.fn();
  const user = userEvent.setup();
  render(
    <DrawerHarness
      analysisEntry={{
        configuration: {
          displayIvs: {
            hp: 60,
            magicalAttack: 0,
            magicalDefense: 0,
            physicalAttack: 60,
            physicalDefense: 0,
            speed: 60,
          },
          natureId: "neutral",
          skills: { four: [], single: null },
          spiritId: "sonic-dog",
        },
        side: "attacker",
      }}
      onApplyAnalysisSide={onApplyAnalysisSide}
    />,
  );

  expect(screen.getByText("临时分析 · 不占队伍位置")).toBeVisible();
  expect(screen.queryByRole("list", { name: "队伍成员" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "能力分析" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const builds = screen.getByRole("region", { name: "耐久方案对比" });
  await user.click(within(builds).getAllByRole("button", { name: "应用回攻击方" })[0]);
  expect(onApplyAnalysisSide).toHaveBeenCalledWith(
    "attacker",
    expect.objectContaining({ spiritId: "sonic-dog" }),
  );
});

test("成员配置与能力分析保持完整成员栏、攻防操作和切页焦点", async () => {
  const user = userEvent.setup();
  const onApply = vi.fn();
  render(<DrawerHarness onApply={onApply} />);
  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  fireEvent.change(screen.getByRole("combobox", { name: "成员精灵" }), {
    target: { value: "音速犬" },
  });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  const roster = screen.getByRole("list", { name: "队伍成员" });
  const configuredRoster = roster.innerHTML;

  screen.getByRole("button", { name: "能力分析", exact: true }).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.getByRole("button", { name: "能力分析", exact: true })).toHaveFocus());
  expect(screen.getByRole("dialog", { name: "队伍" }))
    .not.toHaveAttribute("data-compact-roster", "true");
  expect(roster).not.toHaveClass("team-roster--compact");
  expect(roster.innerHTML).toBe(configuredRoster);
  expect(screen.queryByText("当前成员操作")).not.toBeInTheDocument();
  // 能力分析页沿用成员配置页的头部操作，切页时不再整块跳动。
  await user.click(screen.getByRole("button", { name: "设为防御方", exact: true }));
  expect(onApply).toHaveBeenCalledWith("defender", expect.objectContaining({ spiritId: "sonic-dog" }));
  onApply.mockClear();
  await user.click(within(roster).getByRole("button", { name: "音速犬设为攻击方" }));
  await user.click(within(roster).getByRole("button", { name: "音速犬设为防御方" }));
  expect(onApply).toHaveBeenNthCalledWith(1, "attacker", expect.objectContaining({ spiritId: "sonic-dog" }));
  expect(onApply).toHaveBeenNthCalledWith(2, "defender", expect.objectContaining({ spiritId: "sonic-dog" }));
  await user.click(screen.getByRole("button", { name: "成员配置", exact: true }));
  await waitFor(() => expect(screen.getByRole("button", { name: "成员配置", exact: true })).toHaveFocus());
  expect(roster.innerHTML).toBe(configuredRoster);
});

test("asks before discarding an unapplied ability draft", async () => {
  const confirmDiscard = vi.fn(() => false);
  vi.stubGlobal("confirm", confirmDiscard);
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "能力分析" }));
  const investment = screen.getByRole("button", { name: /选择物攻个体值/ });
  await user.click(screen.getByText("手动微调"));
  await user.click(investment);
  expect(investment).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "能力分析" }));
  expect(confirmDiscard).not.toHaveBeenCalled();

  await user.click(
    screen.getByRole("button", { name: "属性覆盖" }),
  );
  expect(confirmDiscard).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "能力分析" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await user.click(screen.getByRole("button", { name: "关闭队伍" }));

  expect(confirmDiscard).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("dialog", { name: "队伍" })).toBeVisible();

  confirmDiscard.mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: "关闭队伍" }));
  expect(screen.queryByRole("dialog", { name: "队伍" })).not.toBeInTheDocument();
  vi.unstubAllGlobals();
});

test("leaves ability analysis without confirmation after changing analysis-only controls", async () => {
  const confirmDiscard = vi.fn(() => false);
  vi.stubGlobal("confirm", confirmDiscard);
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "能力分析", exact: true }));
  await user.selectOptions(
    screen.getByRole("combobox", { name: "推荐速度约束" }),
    "unlocked",
  );
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  expect(confirmDiscard).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "属性覆盖" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  vi.unstubAllGlobals();
});

test("keeps a dirty draft guarded when a confirmed navigation action fails", async () => {
  const confirmDiscard = vi.fn(() => true);
  const onDeleteTeamOverride = vi.fn(() => false);
  vi.stubGlobal("confirm", confirmDiscard);
  const user = userEvent.setup();
  render(<DrawerHarness onDeleteTeamOverride={onDeleteTeamOverride} />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "能力分析" }));
  await user.click(screen.getByText("手动微调"));
  await user.click(screen.getByRole("button", { name: /选择物攻个体值/ }));

  await user.click(screen.getByRole("button", { name: "删除队伍" }));
  await user.click(screen.getByRole("button", { name: "确认删除" }));
  expect(onDeleteTeamOverride).toHaveBeenCalledOnce();
  confirmDiscard.mockReturnValue(false);
  await user.click(screen.getByRole("button", { name: "关闭队伍" }));

  expect(confirmDiscard).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("dialog", { name: "队伍" })).toBeVisible();
  vi.unstubAllGlobals();
});

test("uses the calculator spirit choices in the team member picker", async () => {
  const user = userEvent.setup();
  const spiritChoices = snapshot.spirits.map((spirit) => ({
    ...spirit,
    assetUrl: spirit.asset?.localUrl ?? null,
    favoriteState: spirit.id === "water-spirit" ? "manual" : null,
  }));
  render(<DrawerHarness spiritChoices={spiritChoices} />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("combobox", { name: "成员精灵" }));

  const options = within(screen.getByRole("listbox")).getAllByRole("option");
  expect(options[0]).toHaveTextContent("水灵");
  expect(
    within(screen.getByRole("listbox")).queryByRole("option", {
      name: /音速犬/,
    }),
  ).not.toBeInTheDocument();
});

test("成员重排保留顶部操作，个体与配招修改在切换成员后仍保留", async () => {
  const user = userEvent.setup();
  const onMemberChange = vi.fn();
  render(<DrawerHarness onMemberChange={onMemberChange} />);

  expect(screen.getByRole("dialog", { name: "队伍" })).toBeVisible();
  expect(screen.getByRole("button", { name: "关闭队伍" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "新建队伍" }));

  const toolbar = within(screen.getByRole("dialog", { name: "队伍" }).querySelector(".team-drawer__toolbar"));
  expect(toolbar.getByRole("combobox", { name: "选择队伍" })).toBeVisible();
  for (const name of ["新建队伍", "导入阵容", "导出阵容"]) {
    expect(toolbar.getByRole("button", { name })).toBeVisible();
  }
  for (const name of ["复制队伍", "删除队伍"]) {
    const action = toolbar.getByRole("button", { name });
    expect(action).toBeVisible();
    expect(action).toHaveAttribute("title", name);
    expect(action).toHaveTextContent(/^$/);
  }
  expect(toolbar.queryByTitle("更多队伍操作")).not.toBeInTheDocument();
  await user.click(toolbar.getByRole("button", { name: "重命名队伍" }));
  const nameInput = screen.getByRole("textbox", { name: "队伍名称" });
  expect(nameInput).toHaveFocus();
  await user.clear(nameInput);
  await user.type(nameInput, "雨天队{Enter}");
  expect(toolbar.getByRole("combobox", { name: "选择队伍" })).toHaveDisplayValue("雨天队");

  const roster = screen.getByRole("list", { name: "队伍成员" });
  expect(within(roster).getAllByRole("listitem")).toHaveLength(6);
  expect(
    screen.queryByRole("button", { name: /收藏/ }),
  ).not.toBeInTheDocument();
  await user.click(
    within(roster).getByRole("button", { name: "编辑空位 1" }),
  );

  const spiritPicker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(spiritPicker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));

  await waitFor(() =>
    expect(
      within(roster).getByRole("button", { name: "编辑音速犬" }),
    ).toBeVisible(),
  );

  await user.click(screen.getByRole("combobox", { name: "成员性格" }));
  await user.click(screen.getByRole("treeitem", { name: "物攻增益 +20%" }));
  await user.click(screen.getByRole("treeitem", { name: "固执（+物攻 -魔攻）" }));
  await user.click(screen.getByRole("checkbox", { name: "成员物攻个体加点" }));

  await waitFor(() => {
    expect(screen.getByText("+20% ↑")).toBeVisible();
    expect(screen.getByRole("combobox", { name: "成员技能1" })).toHaveValue(
      "风力冲击",
    );
    expect(screen.getAllByRole("combobox", { name: /成员技能/ })).toHaveLength(
      4,
    );
  });

  const physicalAttackIv = screen.getByRole("checkbox", { name: "成员物攻个体加点" }).checked;
  fireEvent.change(screen.getByRole("combobox", { name: "成员技能1" }), {
    target: { value: "火焰喷发" },
  });
  await user.click(screen.getByRole("option", { name: /火焰喷发/ }));
  expect(screen.getByRole("combobox", { name: "成员技能1" })).toHaveValue("火焰喷发");
  expect(screen.getAllByText("对敌方精灵造成魔法伤害。").length).toBeGreaterThan(0);
  const changeCount = onMemberChange.mock.calls.length;
  await user.click(screen.getByRole("button", { name: "隐藏效果说明" }));
  expect(screen.getByRole("button", { name: "显示效果说明" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("对敌方精灵造成魔法伤害。")).not.toBeInTheDocument();
  const firstSkill = within(screen.getByRole("combobox", { name: "成员技能1" }).closest(".team-member-editor__skill"));
  expect(firstSkill.getByText("火 · 魔法")).toBeVisible();
  expect(firstSkill.getByText("能耗 1")).toBeVisible();
  expect(firstSkill.getByText("威力 60")).toBeVisible();
  await user.click(within(roster).getByRole("button", { name: "编辑空位 2" }));
  await user.click(within(roster).getByRole("button", { name: "编辑音速犬" }));
  expect(screen.getByRole("combobox", { name: "成员性格" })).toHaveValue("adamant");
  expect(screen.getByRole("checkbox", { name: "成员物攻个体加点" }).checked).toBe(physicalAttackIv);
  expect(screen.getByRole("combobox", { name: "成员技能1" })).toHaveValue("火焰喷发");
  for (const navigation of ["analysis", "reopen"]) {
    if (navigation === "analysis") {
      await user.click(screen.getByRole("button", { name: "能力分析", exact: true }));
      await user.click(screen.getByRole("button", { name: "成员配置", exact: true }));
    } else {
      await user.click(screen.getByRole("button", { name: "关闭队伍" }));
      await user.click(screen.getByRole("button", { name: "打开队伍" }));
    }
    expect(screen.getByRole("button", { name: "显示效果说明" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("对敌方精灵造成魔法伤害。")).not.toBeInTheDocument();
  }
  await user.click(screen.getByRole("button", { name: "显示效果说明" }));
  expect(screen.getByRole("button", { name: "隐藏效果说明" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getAllByText("对敌方精灵造成魔法伤害。").length).toBeGreaterThan(0);
  expect(screen.getByRole("combobox", { name: "成员技能1" })).toHaveValue("火焰喷发");
  expect(onMemberChange).toHaveBeenCalledTimes(changeCount);
});

test("成员血脉完整列出 18 系、首领和奇异，切换成员后保留选择", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const spiritPicker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(spiritPicker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));

  const bloodline = screen.getByRole("combobox", { name: "血脉" });
  const expected = {
    normal: "普通", grass: "草", fire: "火", water: "水", light: "光", ground: "地",
    ice: "冰", dragon: "龙", electric: "电", poison: "毒", bug: "虫", martial: "武",
    wing: "翼", moe: "萌", ghost: "幽", evil: "恶", machine: "机械", phantom: "幻",
    boss: "首领", exotic: "奇异",
  };
  const options = within(bloodline).getAllByRole("option");
  expect(options).toHaveLength(Object.keys(expected).length);
  expect(Object.fromEntries(options.map((option) => [option.value, option.textContent]))).toEqual(expected);
  await user.selectOptions(bloodline, "exotic");
  expect(bloodline).toHaveValue("exotic");
  await user.selectOptions(bloodline, "boss");
  expect(bloodline).toHaveValue("boss");
  await user.selectOptions(bloodline, "fire");
  expect(bloodline).toHaveValue("fire");

  await user.click(screen.getByRole("button", { name: "编辑空位 2" }));
  await user.click(screen.getByRole("button", { name: "编辑音速犬" }));
  expect(screen.getByRole("combobox", { name: "血脉" })).toHaveValue("fire");
});

test("copies a personal configuration when selecting a member and never inherits the previous spirit", async () => {
  const personalConfig = {
    displayIvs: {
      hp: 1,
      speed: 2,
      physicalAttack: 60,
      magicalAttack: 3,
      physicalDefense: 4,
      magicalDefense: 5,
    },
    natureId: "adamant",
    skills: {
      four: ["fire-a", "fire-b", null, null],
      single: "fire-a",
    },
    spiritId: "sonic-dog",
  };
  const user = userEvent.setup();
  render(
    <DrawerHarness
      getSpiritConfiguration={(spiritId) =>
        spiritId === "sonic-dog" ? personalConfig : null
      }
    />,
  );

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("button", { name: "编辑空位 1" }));
  const editor = screen.getByRole("region", { name: "成员 1 配置" });
  const picker = within(editor).getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(within(editor).getByRole("option", { name: /音速犬/ }));

  expect(within(editor).getByRole("combobox", { name: "成员性格" })).toHaveValue(
    "adamant",
  );
  expect(within(editor).getByRole("checkbox", { name: "成员物攻个体加点" })).toBeChecked();
  expect(within(editor).getByRole("combobox", { name: "成员技能1" })).toHaveValue(
    "风力冲击",
  );

  fireEvent.change(picker, { target: { value: "水灵" } });
  await user.click(within(editor).getByRole("option", { name: /水灵/ }));

  expect(within(editor).getByRole("combobox", { name: "成员性格" })).toHaveValue(
    "neutral",
  );
  expect(within(editor).getByRole("checkbox", { name: "成员物攻个体加点" })).not.toBeChecked();
  expect(within(editor).getByRole("combobox", { name: "成员技能1" })).toHaveValue(
    "水之波纹",
  );
  expect(personalConfig).toMatchObject({
    natureId: "adamant",
    skills: { four: ["fire-a", "fire-b", null, null] },
  });
});

test("applies a member as attack or defense and confirms deletion inline", async () => {
  const onApply = vi.fn();
  const user = userEvent.setup();
  render(<DrawerHarness onApply={onApply} />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("button", { name: "编辑空位 1" }));
  const spiritPicker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(spiritPicker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));

  const roster = within(screen.getByRole("list", { name: "队伍成员" }));
  const applyAttack = roster.getByRole("button", {
    name: "音速犬设为攻击方",
  });
  const applyDefense = roster.getByRole("button", {
    name: "音速犬设为防御方",
  });
  expect(applyAttack).toHaveAttribute("title", "设为攻击方");
  expect(applyDefense).toHaveAttribute("title", "设为防御方");
  await user.click(applyAttack);
  await user.click(
    applyDefense,
  );
  expect(onApply).toHaveBeenNthCalledWith(
    1,
    "attacker",
    expect.objectContaining({ spiritId: "sonic-dog" }),
  );
  expect(onApply).toHaveBeenNthCalledWith(
    2,
    "defender",
    expect.objectContaining({ spiritId: "sonic-dog" }),
  );

  const deleteButton = screen.getByRole("button", { name: "删除队伍" });
  await user.click(deleteButton);
  expect(screen.getByText("删除当前队伍？")).toBeVisible();
  expect(screen.getByRole("list", { name: "队伍成员" })).toBeVisible();
  const cancel = screen.getByRole("button", { name: "取消", exact: true });
  expect(cancel).toHaveFocus();
  await user.click(cancel);
  expect(screen.queryByRole("button", { name: "确认删除" })).not.toBeInTheDocument();
  expect(deleteButton).toHaveFocus();
  expect(screen.getByRole("list", { name: "队伍成员" })).toBeVisible();
  await user.click(deleteButton);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("button", { name: "确认删除" })).not.toBeInTheDocument();
  expect(deleteButton).toHaveFocus();
  await user.click(deleteButton);
  await user.click(screen.getByRole("button", { name: "确认删除" }));
  expect(
    screen.queryByRole("list", { name: "队伍成员" }),
  ).not.toBeInTheDocument();
});

test("captures the current attack or defense configuration into the selected slot", async () => {
  const onCaptureSide = vi.fn();
  const user = userEvent.setup();
  render(<DrawerHarness onCaptureSide={onCaptureSide} />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));

  await user.click(
    screen.getByRole("button", { name: "用当前攻击方填入1号位" }),
  );
  await user.click(
    screen.getByRole("button", { name: "用当前防御方填入1号位" }),
  );

  expect(onCaptureSide).toHaveBeenNthCalledWith(
    1,
    "attacker",
    "team-1",
    0,
  );
  expect(onCaptureSide).toHaveBeenNthCalledWith(
    2,
    "defender",
    "team-1",
    0,
  );
});

test("顶部设为与复制按相反方向操作当前选中成员，空位禁止设为", async () => {
  const user = userEvent.setup();
  const onApply = vi.fn();
  const onCaptureSide = vi.fn();
  render(<DrawerHarness onApply={onApply} onCaptureSide={onCaptureSide} />);
  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  expect(screen.getByRole("button", { name: "设为攻击方", exact: true })).toBeDisabled();
  expect(screen.getByRole("button", { name: "设为防御方", exact: true })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "编辑空位 2" }));
  fireEvent.change(screen.getByRole("combobox", { name: "成员精灵" }), { target: { value: "水灵" } });
  await user.click(screen.getByRole("option", { name: /水灵/ }));
  await user.click(screen.getByRole("button", { name: "设为攻击方", exact: true }));
  await user.click(screen.getByRole("button", { name: "设为防御方", exact: true }));
  expect(onApply).toHaveBeenNthCalledWith(1, "attacker", expect.objectContaining({ spiritId: "water-spirit" }));
  expect(onApply).toHaveBeenNthCalledWith(2, "defender", expect.objectContaining({ spiritId: "water-spirit" }));
  expect(onCaptureSide).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "用当前攻击方填入2号位" }));
  await user.click(screen.getByRole("button", { name: "用当前防御方填入2号位" }));
  expect(onCaptureSide).toHaveBeenNthCalledWith(1, "attacker", "team-1", 1);
  expect(onCaptureSide).toHaveBeenNthCalledWith(2, "defender", "team-1", 1);
  expect(within(screen.getByRole("list", { name: "队伍成员" })).getByRole("button", { name: "水灵设为攻击方" })).toBeEnabled();
});

test("switches the right pane between member editing and team defense analysis", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("button", { name: "编辑空位 1" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));

  expect(screen.getByRole("region", { name: "成员 1 配置" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  expect(screen.getByRole("region", { name: "队伍分析" })).toBeVisible();
  expect(screen.getByRole("list", { name: "队伍成员" }).closest(".team-drawer__content")).toHaveAttribute("data-pane", "team");
  expect(screen.getByRole("table", { name: "队伍防守与打击面矩阵" })).toBeVisible();
  expect(screen.getByRole("region", { name: "队伍属性矩阵横向滚动" }))
    .toHaveAttribute("tabindex", "0");
  expect(screen.queryByRole("region", { name: "成员 1 配置" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "成员配置", exact: true }));
  expect(screen.getByRole("region", { name: "成员 1 配置" })).toBeVisible();
});

test("one tab row splits member pages from whole-team pages and labels the matchup sides", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));

  const paneTabs = screen.getByLabelText("队伍面板");
  expect(within(paneTabs).getAllByRole("button").map((button) => button.textContent))
    .toEqual(["成员配置", "能力分析", "属性覆盖", "对位", "队伍体检"]);
  expect(screen.queryByLabelText("成员页面")).not.toBeInTheDocument();
  expect(paneTabs).toHaveTextContent("当前成员 · 1号位 音速犬");
  const content = screen.getByRole("list", { name: "队伍成员" }).closest(".team-drawer__content");
  expect(content).toHaveAttribute("data-pane", "member");

  await user.click(within(paneTabs).getByRole("button", { name: "属性覆盖" }));
  expect(content).toHaveAttribute("data-pane", "team");
  expect(paneTabs).toHaveTextContent("整队 · 队伍 1 副本");
  expect(screen.queryByRole("list", { name: "分析队伍成员" })).not.toBeInTheDocument();
  expect(screen.getByRole("table", { name: "队伍防守与打击面矩阵" })).toBeVisible();
  await user.click(screen.getAllByRole("button", { name: /查看.+属性抗性候选/ })[0]);
  expect(screen.getByLabelText("搜索抗性候选")).toBeVisible();

  await user.click(within(paneTabs).getByRole("button", { name: "对位" }));
  expect(content).toHaveAttribute("data-pane", "team");
  expect(screen.getByRole("region", { name: "我方" })).toHaveTextContent("我方 · 队伍 1 副本");
  expect(screen.getByText("对手 · 现场队伍")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "导入现有队伍" })).toHaveDisplayValue("队伍 1");
  await user.click(screen.getByRole("button", { name: "导入为对手" }));
  expect(screen.getByRole("table", { name: "队伍六乘六对位" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "撤回导入" }));
  expect(screen.queryByRole("table", { name: "队伍六乘六对位" })).toBeNull();
  expect(screen.queryByRole("button", { name: "撤回导入" })).toBeNull();
  await user.click(within(paneTabs).getByRole("button", { name: "队伍体检" }));
  expect(content).toHaveAttribute("data-pane", "team");
  const health = screen.getByRole("region", { name: "队伍体检" });
  await user.click(within(health).getByRole("button", { name: /编辑2号位/ }));
  expect(screen.getByRole("button", { name: "编辑空位 2" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("region", { name: "精灵图鉴" })).toBeVisible();
});

test("opens the icon-led analysis matrix without changing the member editor layout", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  expect(
    within(panel).getByRole("table", { name: "队伍防守与打击面矩阵" }),
  ).toBeVisible();
  expect(within(panel).queryByRole("complementary")).not.toBeInTheDocument();
  expect(within(panel).getByRole("checkbox", { name: "计入愿力冲击" })).toBeVisible();
});

test("uses the game's real defense multipliers without an abstract count summary", async () => {
  const user = userEvent.setup();
  render(
    <DrawerHarness
      snapshotOverride={{
        ...snapshot,
        typeChart: {
          matrix: [
            [1, 0.5],
            [2, 1],
          ],
          types: ["草", "火"],
        },
      }}
    />,
  );

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  expect(within(panel).getByRole("button", { name: "音速犬 对草承伤×0.5" }))
    .toBeVisible();
  expect(within(panel).queryByRole("complementary")).not.toBeInTheDocument();
  expect(within(panel).queryByText("免疫")).not.toBeInTheDocument();
});

test("switches to skill coverage and traces a matrix cell to its source skill", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(within(panel).getByRole("button", { name: "技能打击面" }));
  expect(within(panel).queryByRole("complementary")).not.toBeInTheDocument();
  await user.click(
    within(panel).getByRole("button", { name: "音速犬 对草打击×2" }),
  );

  const detail = within(panel).getByLabelText("单元格详情");
  expect(within(detail).getByText("音速犬")).toBeVisible();
  expect(within(detail).getByText("风力冲击")).toBeVisible();
  expect(within(detail).getByText("×2")).toBeVisible();
});

test("clears a selected matrix cell when switching matrix modes", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(
    within(panel).getByRole("button", { name: "音速犬 对草承伤×0.5" }),
  );
  expect(within(panel).getByLabelText("单元格详情")).toBeVisible();
  expect(within(panel).getByRole("button", { name: "查看抗性候选", exact: true })).toBeVisible();

  await user.click(within(panel).getByRole("button", { name: "技能打击面" }));
  expect(within(panel).queryByLabelText("单元格详情")).not.toBeInTheDocument();
});

test("does not restore a stale cell detail after changing analysis views", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(
    within(panel).getByRole("button", { name: "音速犬 对草承伤×0.5" }),
  );
  const paneTabs = screen.getByLabelText("队伍面板");
  await user.click(within(paneTabs).getByRole("button", { name: "对位" }));
  await user.click(within(paneTabs).getByRole("button", { name: "属性覆盖" }));

  expect(within(panel).queryByLabelText("单元格详情")).not.toBeInTheDocument();
});

test("opens matchup as one import-and-edit workflow without redundant source tabs", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });

  expect(within(panel).queryByRole("button", { name: "已保存队伍" })).not.toBeInTheDocument();
  expect(within(panel).queryByRole("button", { name: "现场编辑" })).not.toBeInTheDocument();
  expect(within(panel).getByRole("region", { name: "现场队伍编辑" })).toBeVisible();
  expect(within(panel).getByRole("combobox", { name: "导入现有队伍" })).toBeVisible();
  expect(within(panel).getByText("添加现场对手后查看对位")).toBeVisible();
});

test("opens an isolated现场 opponent editor directly from the matchup page", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));
  const panel = screen.getByRole("region", { name: "队伍分析" });

  expect(within(panel).getByRole("region", { name: "现场队伍编辑" })).toBeVisible();
  expect(within(panel).getByRole("list", { name: "现场队伍成员" })).toBeVisible();
  expect(within(panel).getByRole("combobox", { name: "导入现有队伍" })).toBeVisible();
  expect(within(panel).getByRole("button", { name: "导入为对手" })).toBeVisible();
  expect(
    within(panel).queryByRole("region", { name: "成员 1 配置" }),
  ).not.toBeInTheDocument();
});

test("imports a saved opponent into an editable现场 copy without changing the saved team", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const mainPicker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(mainPicker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(within(panel).getByRole("button", { name: "导入为对手" }));
  expect(within(panel).getByRole("button", { name: "编辑现场音速犬 1" })).toBeVisible();
  await user.click(within(panel).getByRole("button", { name: "编辑现场音速犬 1" }));

  const editor = within(panel).getByRole("region", { name: "成员 1 配置" });
  const draftPicker = within(editor).getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(draftPicker, { target: { value: "水灵" } });
  await user.click(within(editor).getByRole("option", { name: /水灵/ }));
  await waitFor(() =>
    expect(
      within(panel).getByRole("table", { name: "队伍六乘六对位" }),
    ).toHaveTextContent("水灵"),
  );

  await user.click(within(panel).getByRole("button", { name: "导入为对手" }));
  expect(
    within(panel).getByRole("table", { name: "队伍六乘六对位" }),
  ).toHaveTextContent("音速犬");
  expect(
    within(panel).getByRole("table", { name: "队伍六乘六对位" }),
  ).not.toHaveTextContent("水灵");
});

test("allows现场 editing when there is no other saved team", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));
  const panel = screen.getByRole("region", { name: "队伍分析" });

  expect(within(panel).getByRole("region", { name: "现场队伍编辑" })).toBeVisible();
  expect(within(panel).getByText("添加现场对手后查看对位")).toBeVisible();

  await user.click(within(panel).getByRole("button", { name: "编辑现场空位 1" }));
  const editor = within(panel).getByRole("region", { name: "成员 1 配置" });
  const picker = within(editor).getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "水灵" } });
  await user.click(within(editor).getByRole("option", { name: /水灵/ }));
  expect(
    within(panel).getByRole("table", { name: "队伍六乘六对位" }),
  ).toHaveTextContent("水灵");
});

test("clears matchup detail when the attack direction changes", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(within(panel).getByRole("button", { name: "导入为对手" }));
  const table = within(panel).getByRole("table", { name: "队伍六乘六对位" });
  await user.click(within(table).getAllByRole("button")[0]);
  expect(within(panel).getByLabelText("单元格详情")).toBeVisible();

  await user.click(within(panel).getByRole("button", { name: "切换攻击方向" }));
  expect(within(panel).queryByLabelText("单元格详情")).not.toBeInTheDocument();
});

test("clears matchup detail when another saved team is imported", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "复制队伍" }));
  await user.click(screen.getByRole("button", { name: "对位" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  await user.click(within(panel).getByRole("button", { name: "导入为对手" }));
  const table = within(panel).getByRole("table", { name: "队伍六乘六对位" });
  await user.click(within(table).getAllByRole("button")[0]);
  expect(within(panel).getByLabelText("单元格详情")).toBeVisible();

  const opponentPicker = within(panel).getByRole("combobox", { name: "导入现有队伍" });
  await user.selectOptions(opponentPicker, within(opponentPicker).getAllByRole("option")[1]);
  await user.click(within(panel).getByRole("button", { name: "导入为对手" }));
  expect(within(panel).queryByLabelText("单元格详情")).not.toBeInTheDocument();
});

test("opens the matrix directly without a separate overview home", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.click(screen.getByRole("button", { name: "新建队伍" }));
  const picker = screen.getByRole("combobox", { name: "成员精灵" });
  fireEvent.change(picker, { target: { value: "音速犬" } });
  await user.click(screen.getByRole("option", { name: /音速犬/ }));
  await user.click(screen.getByRole("button", { name: "属性覆盖" }));

  const panel = screen.getByRole("region", { name: "队伍分析" });
  expect(within(panel).getByRole("table", { name: "队伍防守与打击面矩阵" })).toBeVisible();
  expect(within(panel).queryByRole("button", { name: "概览视图" })).not.toBeInTheDocument();
});

test("closes with Escape and restores focus to the trigger", async () => {
  const user = userEvent.setup();
  render(<DrawerHarness />);

  await user.keyboard("{Escape}");

  expect(
    screen.queryByRole("dialog", { name: "队伍" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "打开队伍" })).toHaveFocus();
});


test("更换精灵清空搜索词但不清除已存成员，取消和连续更换安全", async () => {
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    const user = userEvent.setup();
    render(<DrawerHarness />);
    await user.click(screen.getByRole("button", { name: "新建六人队伍" }));
    const input = () => screen.getByRole("combobox", { name: "成员精灵" });
    await user.click(input());
    await user.click(screen.getByRole("option", { name: /音速犬/ }));
    await user.click(screen.getByLabelText("成员性格"));
    await user.click(screen.getByRole("treeitem", { name: "物攻增益 +20%" }));
    await user.click(screen.getByRole("treeitem", { name: "固执（+物攻 -魔攻）" }));
    for (const fromAnalysis of [false, true]) {
      if (fromAnalysis) await user.click(screen.getByRole("button", { name: "能力分析", exact: true }));
      await user.click(screen.getByRole("button", { name: fromAnalysis ? "更换精灵" : "展开成员精灵列表" }));
      await waitFor(() => expect(input()).toHaveFocus());
      expect(input()).toHaveValue("");
      expect(input()).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("button", { name: "编辑音速犬" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByLabelText("成员性格")).toHaveValue("adamant");
      expect(screen.getByRole("option", { name: /水灵/ })).toBeVisible();
      await user.keyboard("{Escape}");
      expect(input()).toHaveValue("音速犬");
      expect(screen.getByRole("dialog", { name: "队伍", exact: true })).toBeVisible();
    }
    await user.click(screen.getByRole("button", { name: "展开成员精灵列表" }));
    await waitFor(() => expect(input()).toHaveValue(""));
    await user.click(screen.getByRole("option", { name: /水灵/ }));
    expect(input()).toHaveValue("水灵");
    expect(screen.getByRole("button", { name: "编辑水灵" })).toHaveAttribute("aria-pressed", "true");
  } finally {
    if (original) HTMLElement.prototype.scrollIntoView = original;
    else delete HTMLElement.prototype.scrollIntoView;
  }
});

test("phone width keeps duplicate and delete visible and transposes the coverage matrix", async () => {
  const original = window.matchMedia;
  window.matchMedia = (query) => ({ matches: query.includes("max-width: 719px"), media: query, addEventListener() {}, removeEventListener() {} });
  try {
    const user = userEvent.setup();
    render(<DrawerHarness />);
    fireEvent.click(screen.getByRole("button", { name: "新建六人队伍" }));
    fireEvent.change(screen.getByRole("combobox", { name: "成员精灵" }), { target: { value: "音速犬" } });
    await user.click(screen.getByRole("option", { name: /音速犬/ }));
    const toolbar = within(screen.getByRole("dialog", { name: "队伍" }).querySelector(".team-drawer__toolbar"));
    expect(toolbar.getByRole("button", { name: "新建队伍" })).not.toBeVisible();
    expect(toolbar.getByRole("button", { name: "复制队伍" })).toBeVisible();
    expect(toolbar.getByRole("button", { name: "删除队伍" })).toBeVisible();
    await user.click(toolbar.getByTitle("更多队伍操作"));
    for (const name of ["新建队伍", "导入阵容", "导出阵容"]) expect(toolbar.getByRole("button", { name })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "属性覆盖" }));
    const matrix = screen.getByRole("table", { name: "队伍防守与打击面矩阵" });
    expect(matrix).toHaveClass("is-transposed");
    expect(within(matrix).getAllByRole("columnheader")[0]).toHaveTextContent("属性");
    expect(within(matrix).getByRole("rowheader", { name: /水/ })).toBeVisible();
    expect(within(matrix).getByRole("button", { name: "音速犬 对水承伤×2" })).toBeVisible();
    expect(screen.queryByText("左右滑动查看全部属性")).not.toBeInTheDocument();
  } finally {
    window.matchMedia = original;
  }
});
