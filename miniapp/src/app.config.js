export default defineAppConfig({
  pages: ["pages/index/index"],
  subPackages: [{ root: "encounter", pages: ["pages/index/index"] }],
  darkmode: true,
  themeLocation: "theme.json",
  window: {
    navigationBarTitleText: "洛克计算器 · S5「圣龙宝藏」",
    navigationBarBackgroundColor: "@navigationBackground",
    navigationBarTextStyle: "white",
    backgroundColor: "@pageBackground",
    backgroundTextStyle: "@backgroundTextStyle"
  }
});
