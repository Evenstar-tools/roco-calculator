import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import SingleSkillResultRow from "../src/components/SingleSkillResultRow.jsx";

const skill = {
  basePower: 80,
  category: "magical",
  cost: 2,
  id: "skill-light",
  name: "光球",
  type: "光",
};

describe("single skill result row", () => {
  test("separates skill replacement from opening its damage details", () => {
    const onOpenResult = vi.fn();
    render(
      <SingleSkillResultRow
        choices={[skill]}
        fallbackSkill={skill}
        label="攻击方单技能"
        onChange={vi.fn()}
        onOpenResult={onOpenResult}
        row={{
          hpPercent: 18.5,
          skillName: "光球",
          status: "exact",
          totalDamage: 79,
        }}
        selected
        value="skill-light"
      />,
    );

    const replace = screen.getByRole("button", { name: "选择攻击方单技能" });
    expect(replace).not.toHaveTextContent("换招");
    expect(replace.querySelector(".skill-picker__a11y")).toHaveTextContent("更换攻击方单技能");
    fireEvent.click(replace.querySelector(".skill-icon"));
    expect(onOpenResult).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "攻击方单技能选项" }))
      .toBeInTheDocument();
    fireEvent.click(
      screen.getAllByLabelText("关闭攻击方单技能选项")[0],
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "查看光球伤害 79 18.5% HP",
      }),
    );
    expect(onOpenResult).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("光球"));
    expect(onOpenResult).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("only labels a resolved matrix counter with the inherited power", () => {
    const bridge = { ...skill, name: "听桥", category: "defense", basePower: null };
    const slot = (row) => (
      <SingleSkillResultRow
        choices={[bridge]}
        compact
        fallbackSkill={bridge}
        label="攻击方技能 3"
        onChange={vi.fn()}
        row={row}
        value={bridge.id}
      />
    );
    const { rerender } = render(slot({
      skillId: bridge.id,
      skillName: bridge.name,
      displayedPower: 93,
      reflectedPower: 150,
      hpPercent: 16.3,
      totalDamage: 94,
      status: "exact",
    }));
    const trigger = screen.getByRole("button", { name: "选择攻击方技能 3" }).closest(".slot-pair").querySelector(".slot-main");
    expect(trigger).toHaveTextContent("反击150");
    expect(screen.getByRole("button", { name: /^查看听桥伤害 94 16\.3% HP/u }))
      .toHaveTextContent("9416.3%");
    expect(trigger).not.toHaveClass("slot-extreme");
    rerender(slot({ skillId: bridge.id, skillName: bridge.name, reflectedPower: 9999,
      hpPercent: 28225.8, totalDamage: 131532, status: "exact" }));
    expect(trigger).toHaveClass("slot-extreme");
    expect(trigger).toHaveTextContent("28225.8%");
    rerender(slot(undefined));
    expect(trigger).toHaveTextContent("防御辅助");
  });

  test("uses compact centered metric styles for long damage results", () => {
    const { container } = render(
      <SingleSkillResultRow
        choices={[skill]}
        fallbackSkill={skill}
        label="攻击方单技能"
        onChange={vi.fn()}
        row={{
          hpPercent: 999.9,
          skillName: "光球",
          status: "exact",
          totalDamage: 1234567,
        }}
        value="skill-light"
      />,
    );

    expect(container.querySelector(".skill-result-row__result"))
      .toHaveClass("skill-result-row__result--long");
    expect(container.querySelector(".skill-result-row__damage"))
      .toHaveClass("skill-result-row__damage--tight");
    expect(container.querySelector(".skill-result-row__percent"))
      .toHaveClass("skill-result-row__percent--compact");
  });

  test("shows dynamically resolved power and energy over snapshot metadata", () => {
    const { rerender } = render(
      <SingleSkillResultRow
        choices={[{ ...skill, basePower: 90, cost: 3, name: "超导" }]}
        fallbackSkill={{ ...skill, basePower: 90, cost: 3, name: "超导" }}
        label="攻击方单技能"
        onChange={vi.fn()}
        row={{
          displayedPower: 135,
          hpPercent: 18.5,
          skillCost: 1,
          skillId: "skill-light",
          skillName: "超导",
          status: "exact",
          totalDamage: 79,
        }}
        value="skill-light"
      />,
    );

    let trigger = screen.getByRole("button", { name: "选择攻击方单技能" }).closest(".single-pair");
    expect(trigger).toHaveTextContent("威力 135");
    expect(trigger).toHaveTextContent("能量 1");

    rerender(
      <SingleSkillResultRow
        choices={[{ ...skill, basePower: 90, cost: 3, name: "超导" }]}
        fallbackSkill={{ ...skill, basePower: 90, cost: 3, name: "超导" }}
        label="攻击方单技能"
        onChange={vi.fn()}
        row={{
          displayedPower: 90,
          hpPercent: 18.5,
          skillCost: 3,
          skillId: "skill-light",
          skillName: "超导",
          status: "exact",
          totalDamage: 79,
        }}
        value="skill-light"
      />,
    );

    trigger = screen.getByRole("button", { name: "选择攻击方单技能" }).closest(".single-pair");
    expect(trigger).toHaveTextContent("能量 3");
  });

  test("does not merge a stale calculated row into a newly selected skill", () => {
    const nextSkill = {
      ...skill,
      basePower: 70,
      cost: 2,
      id: "skill-ice",
      name: "冰球",
      type: "冰",
    };

    render(
      <SingleSkillResultRow
        choices={[skill, nextSkill]}
        fallbackSkill={nextSkill}
        label="攻击方单技能"
        onChange={vi.fn()}
        row={{
          displayedPower: 135,
          hpPercent: 18.5,
          skillCost: 1,
          skillId: "skill-light",
          skillName: "光球",
          status: "exact",
          totalDamage: 79,
        }}
        value="skill-ice"
      />,
    );

    const trigger = screen.getByRole("button", { name: "选择攻击方单技能" }).closest(".single-pair");
    expect(trigger).toHaveTextContent("冰球");
    expect(trigger).toHaveTextContent("威力 70");
    expect(trigger).toHaveTextContent("能量 2");
    expect(trigger).not.toHaveTextContent("威力 135");
    expect(trigger).not.toHaveTextContent("能量 1");
  });

});
