import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { createSpiritSearchIndex } from "../../src/data/search-index.js";
import BidirectionalQuery from "../../src/features/skill-query/BidirectionalQuery.jsx";

vi.mock("../../src/data/search-index.js", () => ({
  createSpiritSearchIndex: vi.fn(() => ({ search: () => [] })),
}));

const skill = { id: "s", name: "测试技能", type: "普通", category: "physical", description: "效果" };
const season = {
  skills: [skill],
  spirits: [{ id: "p", fullName: "测试精灵", familyId: "p", stage: "一阶" }],
  learnsets: [{ spiritId: "p", skillIds: ["s"], acquisitions: { s: ["默认学习"] } }],
};

test("抢先版区分学习资料未收录与筛选无匹配", () => {
  const preview = { ...season, id: "S6", seasonAnnouncement: {}, learnsets: [] };
  const { rerender } = render(<BidirectionalQuery season={preview} initialSpiritId="p" />);
  expect(screen.getByText("该形态的可学技能暂未收录。")).toBeVisible();
  expect(screen.queryByLabelText("筛选精灵技能")).not.toBeInTheDocument();
  rerender(<BidirectionalQuery season={{ ...preview, learnsets: season.learnsets }} initialSpiritId="p" />);
  expect(screen.getByText("已收录 1 个技能")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "技能石" }));
  expect(screen.getByText(/没有符合筛选条件的技能/)).toBeVisible();
});

test("没有查询条件时不建立家族索引，选中技能后才开始匹配", () => {
  vi.mocked(createSpiritSearchIndex).mockClear();
  render(<BidirectionalQuery season={season} skills={[skill]} spirits={[]} />);
  expect(screen.getByText("添加技能，查找全部可学的精灵。")).toBeInTheDocument();
  expect(createSpiritSearchIndex).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "添加测试技能" }));
  expect(createSpiritSearchIndex).toHaveBeenCalledTimes(1);
});
