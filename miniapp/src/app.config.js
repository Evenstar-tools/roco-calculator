export default defineAppConfig({
  pages: ["pages/index/index"],
  subPackages: [
    { root: "ranking", pages: ["index"] },
    { root: "ability", pages: ["index"] },
    { root: "tools", pages: ["index/index"] },
    { root: "squad", pages: ["index"] },
    { root: "library", pages: ["index"] },
  ],
  darkmode: true,
  themeLocation: "theme.json",
  window: {
    navigationBarTitleText: "洛克计算器 · S6「共绘祈愿」",
    navigationBarBackgroundColor: "@navigationBackground",
    navigationBarTextStyle: "white",
    backgroundColor: "@pageBackground",
    backgroundTextStyle: "@backgroundTextStyle"
  }
});
