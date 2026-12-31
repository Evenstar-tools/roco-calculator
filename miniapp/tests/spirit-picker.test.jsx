import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import CombatantCard from "../src/components/CombatantCard.jsx";
import DirectionSwitch from "../src/components/DirectionSwitch.jsx";
import SpiritPicker from "../src/components/SpiritPicker.jsx";
import { usePickerFocus } from "../src/components/usePickerFocus.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import {
  createSpiritSearchIndex,
  searchSpirits,
  searchSpiritsWithFavorites,
} from "../src/view-models/spirit-search.js";

const spirits = [
  {
    id: "spirit-sonic-dog",
    fullName: "音速犬",
    pinyin: "yinsuquan",
    initials: "ysq",
    raceStats: {
      hp: 120,
      magicalAttack: 95,
      magicalDefense: 100,
      physicalAttack: 125,
      physicalDefense: 105,
      speed: 110,
    },
    types: ["风", "火"],
  },
  {
    id: "spirit-water",
    fullName: "水灵",
    pinyin: "shuiling",
    initials: "sl",
    raceStats: {
      hp: 130,
      magicalAttack: 120,
      magicalDefense: 110,
      physicalAttack: 90,
      physicalDefense: 115,
      speed: 95,
    },
    types: ["水"],
  },
];

describe("SpiritPicker", () => {
  test("千岛清空后单独恢复焦点，关层、选中、手动聚焦都取消待处理请求", () => {
    vi.useFakeTimers();
    vi.stubGlobal("TARO_APP_TARGET", "qdmp");
    try {
      const { result, rerender, unmount } = renderHook(open => usePickerFocus(open, vi.fn()), { initialProps: true });
      const request = next => act(() => result.current[1](next));
      const settle = () => act(() => vi.runAllTimers());
      request(true);
      expect(result.current[0].focus).toBe(false);
      settle();
      expect(result.current[0].focus).toBe(true);
      request(true);
      expect(result.current[0].focus).toBe(false);
      act(() => result.current[0].onBlur());
      settle();
      expect(result.current[0].focus).toBe(true);
      request(true);
      request(false);
      settle();
      expect(result.current[0].focus).toBe(false);
      request(true);
      act(() => result.current[0].onFocus());
      settle();
      expect(result.current[0].focus).toBe(false);
      request(true);
      rerender(false);
      settle();
      expect(result.current[0].focus).toBe(false);
      rerender(true);
      request(true);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  test("连续输入保留相同候选，滑动列表后再搜会回到首项", () => {
    const onChange = vi.fn();
    render(<SpiritPicker side="attacker" spirits={spirits} onChange={onChange} />);
    const search = screen.getByLabelText("搜索攻击方宠物");
    const type = value => fireEvent.input(search, { target: { value } });
    const first = () => screen.getByRole("button", { name: "选择音速犬" });
    type("音");
    const original = first();
    type("音速");
    expect(first()).toBe(original);
    fireEvent.touchStart(original);
    fireEvent.touchMove(original);
    fireEvent.touchEnd(original);
    expect(onChange).not.toHaveBeenCalled();
    type("音速犬");
    expect(first()).not.toBe(original);
    fireEvent.click(first());
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test("失焦等候点击，漏报键盘收起时兜底，重新聚焦和卸载取消兜底", () => {
    vi.useFakeTimers();
    try {
      const height = vi.fn();
      const { result, unmount } = renderHook(() => usePickerFocus(true, height));
      const input = () => result.current[0];
      act(() => input().onFocus({ detail: { height: 305 } }));
      expect(height).toHaveBeenLastCalledWith(305);
      act(() => input().onKeyboardHeightChange({ detail: { height: 280 } }));
      expect(height).toHaveBeenLastCalledWith(280);
      height.mockClear();
      act(() => input().onBlur());
      expect(height).not.toHaveBeenCalled();
      act(() => vi.runAllTimers());
      expect(height).toHaveBeenCalledWith(0);
      act(() => input().onBlur());
      act(() => input().onKeyboardHeightChange({ detail: { height: 0 } }));
      act(() => vi.runAllTimers());
      expect(height).toHaveBeenCalledTimes(2);
      act(() => input().onBlur());
      act(() => input().onFocus());
      act(() => vi.runAllTimers());
      act(() => input().onBlur());
      unmount();
      act(() => vi.runAllTimers());
      expect(height).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("filters the requested side and returns the selected spirit id", () => {
    const onChange = vi.fn();
    render(
      <SpiritPicker
        side="attacker"
        spirits={spirits}
        value="spirit-water"
        onChange={onChange}
      />,
    );

    const search = screen.getByLabelText("搜索攻击方宠物");
    expect(screen.queryByRole("button", { name: "清空攻击方宠物搜索" }))
      .not.toBeInTheDocument();
    fireEvent.input(search, {
      target: { value: "音速" },
    });
    fireEvent.blur(search);
    fireEvent.click(screen.getByRole("button", { name: "清空攻击方宠物搜索" }));
    expect(search).toHaveValue("");
    expect(search).toHaveAttribute("autofocus");
    fireEvent.focus(search);
    expect(screen.queryByRole("button", { name: "清空攻击方宠物搜索" }))
      .not.toBeInTheDocument();
    expect(screen.queryByLabelText("攻击方宠物搜索结果"))
      .not.toBeInTheDocument();
    expect(screen.getByText("输入精灵名称搜索"))
      .toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.input(search, { target: { value: "音" } });
    expect(search).toHaveValue("音");
    fireEvent.click(screen.getByRole("button", { name: "选择音速犬" }));

    expect(onChange).toHaveBeenCalledWith("spirit-sonic-dog");
    expect(screen.queryByText("水灵")).not.toBeInTheDocument();
  });

  test("labels the defender search independently", () => {
    render(
      <SpiritPicker
        side="defender"
        spirits={spirits}
        value="spirit-water"
        onChange={() => {}}
      />,
    );

    expect(screen.getByLabelText("搜索防守方宠物")).toBeInTheDocument();
  });

  test("shows pet and element icons in search results", () => {
    render(
      <SpiritPicker
        imageUrls={{
          "spirit-sonic-dog": "cloud://env/spirits/sonic.webp",
        }}
        side="attacker"
        spirits={spirits}
        value={null}
        onChange={() => {}}
      />,
    );

    fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), {
      target: { value: "音速" },
    });

    const result = screen.getByRole("button", { name: "选择音速犬" });
    expect(within(result).getByAltText("音速犬头像")).toHaveAttribute(
      "src",
      "cloud://env/spirits/sonic.webp",
    );
    expect(within(result).getByAltText("火系图标")).toBeInTheDocument();
  });

  test("uses the spirit image fallback when no explicit image map entry exists", () => {
    const spiritsWithImages = spirits.map((spirit) => ({
      ...spirit,
      imageUrl: `https://images.example/${spirit.id}.png`,
    }));
    render(
      <SpiritPicker
        side="defender"
        spirits={spiritsWithImages}
        value={null}
        onChange={() => {}}
      />,
    );

    fireEvent.input(screen.getByLabelText("搜索防守方宠物"), {
      target: { value: "水灵" },
    });

    expect(screen.getByAltText("水灵头像")).toHaveAttribute(
      "src",
      "https://images.example/spirit-water.png",
    );
  });

  test("marks preview placeholders as pending race-stat confirmation", () => {
    const placeholder = {
      calculationStatus: "pending-race-stats",
      fullName: "量风碗",
      id: "spirit-preview",
      raceStats: null,
      types: ["翼", "机械"],
    };
    render(
      <SpiritPicker
        side="attacker"
        spirits={[placeholder]}
        value={null}
        onChange={() => {}}
      />,
    );

    fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), {
      target: { value: "量风碗" },
    });
    expect(screen.getByRole("button", { name: "选择量风碗" }))
      .toHaveTextContent("种族值待确认");
    expect(screen.queryByText(/9\.10/u)).not.toBeInTheDocument();
  });

  test("closes and clears the search after tapping outside the picker", () => {
    render(
      <SpiritPicker
        side="attacker"
        spirits={spirits}
        value={null}
        onChange={() => {}}
      />,
    );

    const search = screen.getByLabelText("搜索攻击方宠物");
    fireEvent.input(search, { target: { value: "音速" } });
    expect(screen.getByLabelText("攻击方宠物搜索结果"))
      .toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("关闭攻击方宠物搜索"));

    expect(search).toHaveValue("");
    expect(screen.queryByLabelText("攻击方宠物搜索结果"))
      .not.toBeInTheDocument();
  });
});

describe("DirectionSwitch", () => {
  test("uses a real exchange icon instead of wrapping text", () => {
    render(<DirectionSwitch onSwap={() => {}} />);

    const button = screen.getByRole("button", { name: "切换计算方向" });
    expect(within(button).getByRole("img", { name: "交换攻守" }))
      .toBeInTheDocument();
    expect(button).not.toHaveTextContent("切换攻守");
  });
});

describe("CombatantCard", () => {
  test("renders a real supplied image URL and stays intact without one", () => {
    const { rerender } = render(
      <CombatantCard
        side="attacker"
        spirit={spirits[0]}
        imageUrl="cloud://env/spirits/sonic.webp"
        spirits={spirits}
        onChange={() => {}}
      />,
    );

    expect(screen.getByRole("img", { name: "音速犬头像" })).toHaveAttribute(
      "src",
      "cloud://env/spirits/sonic.webp",
    );
    expect(screen.getByLabelText("攻击方配置")).toHaveTextContent("风 · 火");

    rerender(
      <CombatantCard
        side="attacker"
        spirit={spirits[0]}
        spirits={spirits}
        onChange={() => {}}
      />,
    );
    expect(screen.queryByRole("img", { name: "音速犬头像" }))
      .not.toBeInTheDocument();
    expect(screen.getByLabelText("攻击方配置")).toHaveTextContent("音速犬");
  });

  test("opens pet search from the whole combatant card without a redundant change button", () => {
    const onActivate = vi.fn();
    render(
      <CombatantCard
        identityOnly
        onActivate={onActivate}
        side="attacker"
        spirit={spirits[0]}
        spirits={spirits}
        onChange={() => {}}
      />,
    );

    expect(screen.queryByRole("button", {
      name: "更换攻击方宠物",
    })).not.toBeInTheDocument();
    const summary = screen.getByLabelText("攻击方宠物摘要");
    expect(summary).toHaveAttribute("data-hover-class", "pick-press");
    expect(summary).toHaveAttribute("data-hover-start-time", "0");
    expect(summary).toHaveAttribute("data-hover-stay-time", "60");
    fireEvent.click(summary);
    expect(summary).toHaveAttribute("data-hover-class", "none");
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("搜索攻击方宠物").closest(".spirit-picker"))
      .toHaveClass("spirit-picker--open");
  });
});

describe("BattleWorkspace combatants", () => {
  test("closes an open pet search when another workspace control is used", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [],
      learnsets: [],
    };
    const store = createCalculatorStore(snapshot);
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    const attacker = screen.getByLabelText("攻击方配置");
    fireEvent.click(within(attacker).getByLabelText("攻击方宠物摘要"));
    fireEvent.input(within(attacker).getByLabelText("搜索攻击方宠物"), {
      target: { value: "水灵" },
    });
    expect(within(attacker).getByLabelText("攻击方宠物搜索结果"))
      .toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "编辑战斗条件" }));

    expect(within(attacker).queryByLabelText("攻击方宠物搜索结果"))
      .not.toBeInTheDocument();
  });

  test("keeps one active overlay when switching from pet search to parameters", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [],
      learnsets: [],
    };
    const store = createCalculatorStore(snapshot);
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    fireEvent.click(screen.getByLabelText("攻击方宠物摘要"));
    expect(screen.getByLabelText("搜索攻击方宠物")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {
      name: "打开防守方详细参数",
    }));

    expect(screen.getByLabelText("搜索攻击方宠物").closest(".spirit-picker"))
      .not.toHaveClass("spirit-picker--open");
    expect(
      screen.getByRole("dialog", { name: "防守方参数设置" }),
    ).toBeInTheDocument();
  });

  test("keeps the attacking side while choosing a target and switches explicitly", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [],
      learnsets: [],
    };
    const store = createCalculatorStore(snapshot);
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    const attacker = screen.getByLabelText("攻击方配置");
    const defender = screen.getByLabelText("防守方配置");
    expect(attacker).toHaveClass("combatant-card--active");
    expect(defender).not.toHaveClass("combatant-card--active");

    fireEvent.click(screen.getByLabelText("防守方宠物摘要"));
    expect(attacker).toHaveClass("combatant-card--active");
    fireEvent.click(screen.getByText("取消"));
    fireEvent.click(screen.getByRole("button", { name: "切换计算方向" }));
    expect(attacker).not.toHaveClass("combatant-card--active");
    expect(defender).toHaveClass("combatant-card--active");
  });

  test("dispatches the selected spirit with its legal skills", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [
        { id: "skill-wind" },
        { id: "skill-water" },
      ],
      learnsets: [
        {
          spiritId: "spirit-sonic-dog",
          skillIds: ["skill-wind"],
        },
        {
          spiritId: "spirit-water",
          skillIds: ["skill-water"],
        },
      ],
    };
    const store = createCalculatorStore(snapshot);
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    const attacker = screen.getByLabelText("攻击方配置");
    fireEvent.input(within(attacker).getByLabelText("搜索攻击方宠物"), {
      target: { value: "水灵" },
    });
    fireEvent.click(
      within(attacker).getByRole("button", { name: "选择水灵" }),
    );

    expect(store.getState().sides.attacker).toMatchObject({
      spiritId: "spirit-water",
      skills: {
        single: "skill-water",
      },
    });
    expect(
      store.getState().sides.attacker.skills.four.filter(Boolean),
    ).toEqual(["skill-water"]);
  });

  test("switching spirits clears transient calculation state", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [
        { id: "skill-wind" },
        { id: "skill-water" },
      ],
      learnsets: [
        { spiritId: "spirit-sonic-dog", skillIds: ["skill-wind"] },
        { spiritId: "spirit-water", skillIds: ["skill-water"] },
      ],
    };
    const store = createCalculatorStore(snapshot);
    store.dispatch({
      direction: "forward",
      type: "direction/update",
      value: {
        context: { balanceTriggered: true },
        currentHp: 1,
        hitCount: 9,
        overrides: {
          attackLevelStage: 8,
          basePower: 999,
          defenseLevelStage: -6,
        },
      },
    });
    store.dispatch({
      direction: "reverse",
      type: "direction/update",
      value: {
        context: { rainTurns: 8 },
        currentHp: 2,
        overrides: { attackLevelStage: 5 },
      },
    });
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    const attacker = screen.getByLabelText("攻击方配置");
    fireEvent.input(within(attacker).getByLabelText("搜索攻击方宠物"), {
      target: { value: "水灵" },
    });
    fireEvent.click(
      within(attacker).getByRole("button", { name: "选择水灵" }),
    );

    expect(store.getState().directions.forward).toMatchObject({
      context: {},
      currentHp: null,
      hitCount: 1,
      overrides: {},
    });
    expect(store.getState().directions.reverse).toMatchObject({
      context: {},
      currentHp: null,
      hitCount: 1,
      overrides: {},
    });
  });

  test("applies an imported common preset when its spirit is selected", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [
        { id: "skill-wind" },
        { id: "skill-water" },
      ],
      learnsets: [],
    };
    const store = createCalculatorStore(snapshot);
    render(
      <BattleWorkspace
        configPresetsBySpirit={{
          "spirit-water": {
            displayIvs: {
              hp: 60,
              magicalAttack: 60,
              magicalDefense: 60,
              physicalAttack: 0,
              physicalDefense: 60,
              speed: 60,
            },
            natureId: "timid",
            skills: {
              four: ["skill-water", null, null, null],
              single: "skill-water",
            },
            spiritId: "spirit-water",
            traitValues: {},
          },
        }}
        snapshot={snapshot}
        store={store}
      />,
    );

    const attacker = screen.getByLabelText("攻击方配置");
    fireEvent.input(within(attacker).getByLabelText("搜索攻击方宠物"), {
      target: { value: "水灵" },
    });
    fireEvent.click(
      within(attacker).getByRole("button", { name: "选择水灵" }),
    );

    expect(store.getState().sides.attacker).toMatchObject({
      displayIvs: { physicalAttack: 0, speed: 60 },
      nature: "timid",
      spiritId: "spirit-water",
    });
  });

  test("switches calculation direction without swapping configurations", () => {
    const snapshot = {
      meta: { id: "data-v1", rulesVersion: "rules-v1" },
      spirits,
      skills: [],
      learnsets: [],
    };
    const store = createCalculatorStore(snapshot);
    store.dispatch({
      direction: "forward",
      type: "direction/update",
      value: {
        currentHp: 1,
        hitCount: 9,
        overrides: { attackLevelStage: 8, basePower: 999 },
      },
    });
    render(<BattleWorkspace snapshot={snapshot} store={store} />);

    fireEvent.click(screen.getByRole("button", { name: "切换计算方向" }));

    const attacker = screen.getByLabelText("目标方配置");
    const defender = screen.getByLabelText("出招方配置");
    expect(attacker).toHaveClass("combatant-card--attacker");
    expect(attacker).toHaveTextContent("音速犬");
    expect(defender).toHaveClass("combatant-card--defender");
    expect(defender).toHaveTextContent("水灵");
    expect(store.getState().directions.forward).toMatchObject({
      currentHp: 1,
      hitCount: 9,
      overrides: { attackLevelStage: 8, basePower: 999 },
    });
    expect(screen.getByLabelText("出招方宠物摘要"))
      .toHaveAttribute("aria-pressed", "true");
  });
});

describe("spirit search index", () => {
  function createSearchSnapshot() {
    return {
      spirits: [
        {
          aliases: ["狗哥", "uu"],
          id: "spirit-sonic-dog",
          fullName: "音速犬",
          pinyin: "yinsuquan",
          initials: "ysq",
          evolutionChainNames: ["风暴战犬"],
        },
        {
          id: "spirit-water",
          fullName: "水灵",
          pinyin: "shuiling",
          initials: "sl",
        },
      ],
    };
  }

  test.each(["音速犬", "音速", "yinsuquan", "ysq", "风暴战犬"])(
    "finds a spirit from precomputed name fields: %s",
    (query) => {
      const index = createSpiritSearchIndex(createSearchSnapshot());
      expect(searchSpirits(index, query).map((item) => item.id))
        .toContain("spirit-sonic-dog");
    },
  );

  test.each(["狗哥", "UU"])("finds a spirit from a community alias: %s", (query) => {
    const index = createSpiritSearchIndex(createSearchSnapshot());
    expect(searchSpirits(index, query).map((item) => item.id))
      .toContain("spirit-sonic-dog");
  });

  test("normalizes spaces and ASCII case without mutating the source", () => {
    const searchSnapshot = createSearchSnapshot();
    const index = createSpiritSearchIndex(searchSnapshot);

    expect(searchSpirits(index, " Yin Su Quan ")).toEqual([
      searchSnapshot.spirits[0],
    ]);
    expect(searchSnapshot.spirits[0]).not.toHaveProperty("searchText");
  });

  test("bounds empty and matching result sets", () => {
    const searchSnapshot = {
      spirits: Array.from({ length: 40 }, (_, index) => ({
        id: `spirit-${index}`,
        fullName: `测试宠物${index}`,
        pinyin: `ceshichongwu${index}`,
        initials: `cscw${index}`,
      })),
    };
    const index = createSpiritSearchIndex(searchSnapshot);

    expect(searchSpirits(index, "")).toHaveLength(30);
    expect(searchSpirits(index, "测试", 5)).toHaveLength(5);
  });
});

describe("精灵搜索排序", () => {
  const snapshot = {
    spirits: [
      { id: "small", fullName: "小冥龙", pinyin: "xiaominglong", evolutionChainNames: ["小冥龙", "冥古龙"] },
      { id: "abu", fullName: "阿布", pinyin: "abu", evolutionChainNames: ["阿布", "超能阿布"] },
      { id: "super-abu", fullName: "超能阿布", pinyin: "chaonengabu", evolutionChainNames: ["阿布", "超能阿布"] },
      { id: "ming", fullName: "冥古龙", pinyin: "minggulong", evolutionChainNames: ["小冥龙", "冥古龙"] },
    ],
  };

  test("完整名字排第一，同族只靠进化链命中的排后面", () => {
    const index = createSpiritSearchIndex(snapshot);
    expect(searchSpirits(index, "冥古龙").map((item) => item.id)).toEqual(["ming", "small"]);
    expect(searchSpirits(index, "超能阿布").map((item) => item.id)).toEqual(["super-abu", "abu"]);
    expect(searchSpirits(index, "阿布").map((item) => item.id)).toEqual(["abu", "super-abu"]);
  });

  test("完整名字排在收藏前，其余收藏仍优先", () => {
    const index = createSpiritSearchIndex(snapshot);
    expect(searchSpiritsWithFavorites(index, "冥古龙", ["small"]).map((item) => item.id)).toEqual(["ming", "small"]);
    expect(searchSpiritsWithFavorites(index, "阿", ["super-abu"]).map((item) => item.id)).toEqual(["super-abu", "abu"]);
  });
});
