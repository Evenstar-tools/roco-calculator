import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import snapshot from "../src/data/bundled-runtime.js";
import Types from "../src/tools/index/Types.jsx";

test("属性清空与退出分开，单、双、空选择均保留方向和同一切换入口", () => {
  const { container } = render(<Types snapshot={snapshot} />);
  const grid = within(container.querySelector(".rt-elements"));
  const clear = screen.getByRole("button", { name: "清空属性" });
  const tabs = screen.getByLabelText("方向");
  expect(clear).toHaveTextContent("清空");
  expect(screen.getByText("火", { selector: ".rt-title" })).toBeVisible();
  fireEvent.click(grid.getByText("水"));
  expect(screen.getByText("双属性承伤相乘")).toBeVisible();
  fireEvent.click(screen.getByText("进攻克制"));
  expect(screen.getByText("取两种攻击中倍率较高的一个")).toBeVisible();
  fireEvent.click(grid.getByText("草"));
  expect(screen.getByText("草系替换哪一项？")).toBeVisible();
  fireEvent.click(clear);
  expect(clear).toBeDisabled();
  expect(screen.getByText("选一到两种属性，查看克制倍率")).toBeVisible();
  expect(screen.queryByText("草系替换哪一项？")).toBeNull();
  expect(screen.getByLabelText("方向")).toBe(tabs);
  expect(screen.getByRole("button", { name: "进攻克制" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(grid.getByText("火"));
  expect(clear).toBeEnabled();
});
