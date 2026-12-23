#!/usr/bin/env node
// node scripts/bwiki/import-s6-portraits.mjs <原图目录> [形态或技能 key ...]
// 官号原图 1–3 https://www.bilibili.com/opus/1284573180786114581
// 官号原图 4–12 https://www.bilibili.com/opus/1284583488714965024
// 官号原图 13–21 https://www.bilibili.com/opus/1284944265981460515
// 官号原图 22–30 https://www.bilibili.com/opus/1284951996949856265
// 官号原图 31–39 https://www.bilibili.com/opus/1284953285443190787
// 每个形态给出海报序号、裁区 [左, 上, 右, 下) 和相对裁区的取样点。
// seeds 也要覆盖独立悬浮部件，holes 仅标注被轮廓围住的背景。
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Jimp } from "jimp";

const root = path.resolve(import.meta.dirname, "../..");
const archive = path.join(root, "output/s6-portraits");
const publicDir = path.join(root, "public/assets/spirits");
// 奇遇系列首阶和进化图位置固定，毛线虫和弹珠猪的尾部需要更宽取景。
const firstStage = [275, 510, 1120, 1300];
const wideFirstStage = [275, 510, 1315, 1300];
const evolved = [1350, 120, 2570, 1160];
const skipNameplate = (_x, y, ink, low, range) => ink && !(y > 950 && low > 174 && range < 25);
// 只在发光件的外缘收掉海报上的浅色光晕。内部高光仍由封闭轮廓保留。
const skipGlow = (ink, low, range) => ink && (low < 140 || range > 101);
const forms = [
  { key: "redcrest", page: 1, rect: [320, 665, 845, 1230], seeds: [[288, 251]] },
  {
    key: "redwing", page: 1, rect: [1107, 422, 1802, 1094],
    seeds: [[215, 434], [386, 121], [30, 300], [70, 427], [115, 438], [95, 420]],
  },
  {
    key: "dragon", page: 1, rect: [1903, 345, 2980, 1282],
    seeds: [[365, 600]], holes: [[290, 467], [491, 401], [392, 491]],
    adjust(x, y, ink) {
      // 尾背上方的技能图标；高光打断左翼和触角的描边，只连通蒙版。
      if (x > 920 && y < Math.min(315, 294 + 0.51 * (x - 920))) return false;
      if (y > 308 && y < 341 && Math.abs(37 + (y - 320) * 0.3 - x) < 1.3) return true;
      if (x >= 324 && x <= 344 && y >= 273 && y <= 280) return true;
      return ink;
    },
  },
  {
    key: "pencil-hog", page: 2, rect: [370, 563, 1080, 1271],
    seeds: [[168, 280]], holes: [[266, 524]],
  },
  {
    key: "color-tip", page: 2, rect: [1600, 145, 2430, 1097], header: 47,
    seeds: [[400, 294]], holes: [[272, 610], [393, 477], [245, 464]],
  },
  { key: "little-eraser", page: 3, rect: [479, 533, 1030, 1281], seeds: [[188, 447]] },
  {
    key: "eraser", page: 3, rect: [1553, 132, 2468, 1097], header: 61,
    seeds: [[337, 441]],
    adjust: (_x, y, ink, low, range) => ink && !(y > 936 && low > 175 && range < 25),
  },
  {
    key: "yarn", page: 4, rect: wideFirstStage, seeds: [[261, 477]],
    holes: [[430, 204], [572, 178], [524, 232]],
  },
  {
    key: "knit", page: 4, rect: evolved, seeds: [[935, 233]],
    holes: [[949, 614]], adjust: skipNameplate,
  },
  {
    key: "weave", page: 5, rect: evolved, seeds: [[813, 536]],
    holes: [[442, 232], [520, 237], [451, 314], [734, 263], [986, 487], [804, 507], [689, 860]],
  },
  { key: "bean", page: 6, rect: firstStage, seeds: [[539, 365]] },
  {
    key: "skate", page: 6, rect: evolved, seeds: [[737, 530]],
    holes: [[665, 424]], adjust: skipNameplate,
  },
  { key: "foal", page: 7, rect: firstStage, seeds: [[590, 490]], holes: [[554, 609]] },
  {
    key: "rocker", page: 7, rect: evolved, seeds: [[416, 616]],
    holes: [[667, 680], [786, 839], [814, 667]], adjust: skipNameplate,
  },
  { key: "swallow", page: 8, rect: firstStage, seeds: [[597, 539]] },
  {
    key: "kite", page: 8, rect: evolved, seeds: [[727, 417]],
    adjust(x, y, ink, low, range, red, blue) {
      // 纸鸢儿的右侧红翅紧贴蓝色技能图标，尾尖伸入名牌。
      if (x > 1080 && y < 245 && (blue > red || low > 166)) return false;
      return skipNameplate(x, y, ink, low, range);
    },
  },
  { key: "letter", page: 9, rect: firstStage, seeds: [[310, 427], [593, 686], [757, 660]] },
  {
    key: "boat", page: 9, rect: evolved,
    seeds: [[796, 356], [1071, 835], [912, 793], [574, 766]],
  },
  { key: "rice", page: 10, rect: firstStage, seeds: [[484, 385]], holes: [[453, 589]] },
  { key: "popcorn", page: 10, rect: evolved, seeds: [[908, 561], [1085, 577]] },
  { key: "candy", page: 11, rect: firstStage, seeds: [[357, 378]] },
  { key: "honey", page: 11, rect: evolved, seeds: [[897, 463]] },
  { key: "marble", page: 12, rect: wideFirstStage, seeds: [[348, 526]] },
  {
    key: "prism", page: 12, rect: evolved, header: 68, adjust: skipNameplate,
    seeds: [[286, 543], [755, 180], [362, 368], [598, 108]],
  },
  { key: "violet-bud", page: 13, rect: [250, 582, 920, 1240], seeds: [[416, 380]] },
  {
    key: "vine-wing", page: 13, rect: [1030, 315, 2025, 1090], seeds: [[351, 503]],
    holes: [[602, 474], [392, 316], [373, 415], [612, 574], [200, 489], [201, 351], [275, 684]],
    // 发梢覆盖标题牌，保留紫色的描边和内部高光。
    adjust(x, y, ink, low, range, r, b) {
      if (x >= 260 || y >= 230) return ink;
      if (x >= 150 && y >= 198 && x < 165) return true;
      return y >= 119 && (x > 130 || y > 205) && b > r + 31 && low < 177;
    },
  },
  {
    key: "venoroc", page: 13, rect: [1970, 335, 2920, 1290],
    seeds: [[241, 243], [797, 466], [43, 549], [93, 609]], holes: [[395, 828], [192, 595], [375, 532], [138, 465]],
    // 技能框盖住了翼尖。沿两层羽毛分别内收，裁去框影，保留散落花瓣。
    adjust(x, y, ink, low, range, r, b) {
      if (x < 536 || y > 388) return ink;
      if (y < 55 && x > 643 + (y - 14) * 1.44 - 0.017 * (y - 14) ** 2) return false;
      if (y > 60 && y < 186 + (x - 733) ** 2 / 900 && x > 726 - 0.0053 * (y - 77) ** 2) return false;
      if (y < 286 && x > 802 - 0.0035 * (y - 213) ** 2) return false;
      return ink && b > r + 25;
    },
  },
  {
    key: "pine", page: 14, rect: [300, 570, 887, 1284], seeds: [[431, 156]],
    holes: [[276, 406], [291, 577], [283, 178]],
  },
  {
    key: "pine-sheep", page: 14, rect: [1080, 190, 1885, 1090], seeds: [[198, 491]],
    holes: [[471, 448], [327, 652], [612, 347]],
  },
  {
    key: "pine-ranger", page: 14, rect: [1910, 296, 2960, 1290], seeds: [[751, 229]],
    holes: [[646, 365], [743, 528], [532, 216], [551, 617], [667, 488], [425, 374]],
    // 花苞贴住技能框下沿。
    adjust: (x, y, ink, low, range) => ink && (x < 712 || y > 314 || (y >= 189 && (range > 30 || low < 140))),
  },
  { key: "water-snake", page: 15, rect: [286, 589, 838, 1253], seeds: [[468, 360]] },
  { key: "water-lock", page: 15, rect: [1130, 416, 1950, 1070], seeds: [[302, 413]] },
  {
    key: "water-mage", page: 15, rect: [2000, 285, 3055, 1308], seeds: [[372, 491]],
    holes: [[598, 415], [340, 980], [334, 563], [496, 457], [550, 557]],
    // 右侧尾尖被两张卡片遮住，沿尚可见的弧线内收。
    adjust(x, y, ink, low, range, r, b) {
      if (x < 740 || y > 560) return ink;
      return ink && y >= 366 && b > r + 20 && r > low + 4 && x <= 903 - 0.004 * (y - 390) ** 2;
    },
  },
  { key: "lion", page: 16, rect: [286, 590, 872, 1280], seeds: [[366, 483]] },
  {
    key: "flame-lion", page: 16, rect: [1140, 209, 1900, 1090], seeds: [[646, 624]],
    adjust: (x, y, ink, low, range, r, b) =>
      ink && (x > 161 || y > 346 || (x > 80 && y > 124 && r > low + 22 && r > b)),
  },
  {
    key: "brave-lion", page: 16, rect: [1950, 434, 2980, 1230], seeds: [[634, 452]],
    holes: [[480, 150]],
  },
  {
    key: "garden-sprite", page: 17, rect: [390, 535, 1090, 1285], seeds: [[184, 375]],
    holes: [[257, 493]],
  },
  {
    key: "garden-witch", page: 17, rect: [1550, 121, 2410, 1098], seeds: [[530, 579]],
    holes: [[120, 724]],
    header: 72,
  },
  { key: "forgotten-stone", page: 18, rect: [1420, 475, 2895, 1850], seeds: [[395, 893]] },
  { key: "flower-spider", page: 19, rect: [370, 570, 1175, 1260], seeds: [[191, 337]] },
  {
    key: "flower-ruby", page: 19, rect: [1500, 201, 2650, 1083], seeds: [[158, 481]],
    holes: [[730, 401], [675, 591], [679, 491], [349, 582], [739, 534]],
    adjust: (_x, y, ink, low) => ink && (y < 837 || low < 125),
  },
  {
    key: "coin-tita", page: 20, rect: [384, 592, 1155, 1260], seeds: [[587, 430]],
    holes: [[337, 147]],
  },
  {
    key: "coin-sonic", page: 20, rect: [1580, 190, 2430, 1087], seeds: [[399, 519]],
    holes: [[443, 167], [179, 197]],
  },
  {
    key: "rebel-green", page: 21, rect: [241, 680, 906, 1254], seeds: [[366, 323]],
    holes: [[464, 298]],
  },
  {
    key: "rebel-magic", page: 21, rect: [1136, 339, 1851, 1070], seeds: [[66, 424]],
    holes: [[211, 367]],
  },
  {
    key: "rebel-bird", page: 21, rect: [1850, 362, 2940, 1275], seeds: [[422, 628]],
    holes: [[511, 572]],
  },
  { key: "rose-bug", page: 22, rect: [424, 544, 1115, 1278], seeds: [[487, 427]] },
  {
    key: "secret-sword", page: 22, rect: [1355, 198, 2584, 1129], seeds: [[414, 529]],
    holes: [[543, 238]],
  },
  { key: "bubble-fox", page: 23, rect: [353, 551, 1193, 1285], seeds: [[631, 432]] },
  {
    key: "flash-fox", page: 23, rect: [1638, 191, 2400, 1129], seeds: [[506, 409]],
    adjust: (_x, y, ink, low, range) => ink && (y < 875 || low < 170 || range > 26),
  },
  {
    key: "grave-bird", page: 24, rect: [445, 515, 1115, 1341], header: 38, seeds: [[260, 434]],
    adjust: (_x, y, ink, low, range) => ink && (y < 765 || low < 170 || range > 26),
  },
  { key: "funeral-bird", page: 24, rect: [1560, 198, 2555, 1108], seeds: [[523, 507]] },
  { key: "ice-cub", page: 25, rect: [247, 699, 889, 1285], seeds: [[456, 196]] },
  { key: "ice-tiger", page: 25, rect: [1101, 431, 1920, 1080], seeds: [[227, 364]] },
  {
    key: "ancient-tiger", page: 25, rect: [1920, 289, 2795, 1292], seeds: [[782, 489]],
    // 冰晶和技能图标同为蓝色，按晶体斜边裁开。
    adjust(x, y, ink) {
      if (x < 555 || y > 154) return ink;
      const tip = 665 + 0.047 * (y - 30);
      return x <= tip && y >= 32 + (665 - x) * 0.55 && (ink || (x > tip - 3 && y < 67));
    },
  },
  {
    key: "radar", page: 26, rect: [332, 635, 854, 1285], seeds: [[178, 362]],
    adjust: (_x, y, ink, low, range) => y < 220 ? skipGlow(ink, low, range) : ink,
  },
  { key: "radar-cart", page: 26, rect: [1101, 431, 1849, 1031], seeds: [[381, 323]] },
  {
    key: "radar-robot", page: 26, rect: [1821, 282, 2972, 1292], seeds: [[225, 507]],
    // 沿机械臂外沿分离两格技能图标。
    adjust(x, y, ink, low, range) {
      if (x < 771 && y < 301) return skipGlow(ink, low, range);
      if (x < 814 || y > 456) return ink;
      const edge = x < 906 ? 151 + (x - 828) * 0.36 : 185 + (x - 906) * 1.24;
      return ink && y >= edge;
    },
  },
  { key: "algae-bone", page: 27, rect: [395, 572, 1115, 1285], seeds: [[669, 365]] },
  { key: "raft", page: 27, rect: [1348, 296, 2647, 1066], seeds: [[656, 515]] },
  {
    key: "sun-boat", page: 28, rect: [1398, 212, 2682, 1087], seeds: [[811, 617]],
    adjust: (x, y, ink, low, range, r, b) => ink && (x < 1070 || y > 350 || (r > b + 14 && low < 112)),
  },
  { key: "dream-scroll", page: 29, rect: [353, 558, 1115, 1306], seeds: [[494, 505]] },
  {
    key: "song-fish", page: 29, rect: [1461, 162, 2605, 1066], seeds: [[325, 546], [864, 694], [77, 415]],
  },
  { key: "song-bird", page: 30, rect: [1447, 268, 2633, 1129], seeds: [[419, 512]] },
  { key: "fly-bug", page: 31, rect: [459, 565, 1045, 1278], seeds: [[477, 316]] },
  { key: "fly-hawk", page: 31, rect: [1447, 198, 2633, 1158], seeds: [[347, 353]] },
  { key: "mantis", page: 32, rect: [268, 635, 904, 1278], seeds: [[376, 294]] },
  {
    key: "mantis-guard", page: 32, rect: [1031, 296, 1976, 1031], seeds: [[231, 436]],
    holes: [[359, 446], [188, 277]],
  },
  {
    key: "mantis-blade", page: 32, rect: [2005, 318, 2887, 1278], seeds: [[611, 264]],
    holes: [[620, 333], [422, 616]],
    // 前肢和背刃都与右上角技能图标重叠。
    adjust(x, y, ink) {
      if (x < 620 || y > 264) return ink;
      if (y < 177 && x >= 658 + 0.37 * (y - 119) && x <= 666 + 0.46 * (y - 119) && y >= 119) return ink;
      if (x >= 748 && y >= 244 && x < 760) return ink;
      return ink && y >= 103 + (840 - x) * 0.47 && x <= 844 - Math.max(0, y - 110) * 0.66;
    },
  },
  { key: "bone-bird", page: 33, rect: [424, 551, 1045, 1285], seeds: [[498, 340]] },
  {
    key: "flower-fin", page: 33, rect: [1518, 56, 2654, 1207], header: 156, seeds: [[525, 578]],
    adjust: (_x, y, ink, low, range) => ink && (y < 1016 || low < 175 || range > 27),
  },
  { key: "fire-seed", page: 34, rect: [353, 565, 1115, 1369], seeds: [[448, 345]] },
  {
    key: "red-fire", page: 34, rect: [1687, 148, 2513, 1151], header: 68, seeds: [[363, 537]],
    holes: [[208, 438]],
    adjust: (_x, y, ink, low, range) => ink && (y < 920 || low < 175 || range > 27),
  },
  { key: "drill-rat", page: 35, rect: [240, 642, 932, 1271], seeds: [[414, 355]] },
  {
    key: "drill-mouse", page: 35, rect: [1115, 431, 1779, 1087], seeds: [[613, 387]],
    holes: [[291, 343]],
  },
  {
    key: "drill-storm", page: 35, rect: [1772, 304, 2922, 1282], seeds: [[768, 444]],
    adjust: (x, y, ink, low, range) => ink && (x < 886 || (y >= 260 && y < 450) || low < 171 || range > 32),
  },
  { key: "mushroom", page: 36, rect: [275, 678, 896, 1285], seeds: [[295, 251]] },
  {
    key: "bamboo-cap", page: 36, rect: [1200, 311, 1821, 1038], seeds: [[207, 256]],
    holes: [[478, 200], [304, 456]],
  },
  {
    key: "ghost-mushroom", page: 36, rect: [1920, 325, 2958, 1285], seeds: [[454, 625]],
    holes: [
      [864, 552], [376, 533], [698, 459], [634, 414], [575, 433], [936, 549], [379, 485],
      [794, 480], [516, 408], [476, 456], [746, 431], [669, 519], [747, 537],
    ],
    // 尾尖被技能框遮住，保留框前的可见部分。
    adjust(x, y, ink) {
      if (x < 597 || y > 188) return ink;
      const tip = 709 - 0.0033 * (y - 104) ** 2;
      return x <= tip && (ink || (x > tip - 3 && y >= 30 && y < 54));
    },
  },
  {
    key: "red-cap", page: 37, rect: [1108, 282, 1786, 1009], seeds: [[147, 292]],
    holes: [[573, 166]],
  },
  {
    key: "lace-mushroom", page: 37, rect: [1878, 254, 2993, 1350], seeds: [[731, 551]],
    holes: [
      [616, 421], [580, 212], [646, 275], [489, 197], [411, 746], [345, 310], [754, 732],
      [675, 313], [552, 665], [776, 649], [638, 362], [281, 601],
    ],
    adjust: (_x, y, ink, low, range) => ink && (y < 1040 || low < 173 || range > 27),
  },
  {
    key: "monkey", page: 38, rect: [339, 544, 1151, 1292], seeds: [[696, 505]],
    holes: [[427, 190]],
    adjust: (_x, y, ink, low, range) => y < 335 ? skipGlow(ink, low, range) : ink,
  },
  {
    key: "light-master", page: 38, rect: [1666, 141, 2471, 1179], header: 61, seeds: [[467, 387]],
    holes: [[241, 543], [508, 800], [499, 798], [472, 669]],
    adjust: (_x, y, ink, low, range) => y > 728 ? skipGlow(ink, low, range) : ink,
  },
  {
    key: "frog-lamp", page: 39, rect: [254, 579, 1165, 1285], seeds: [[782, 415]],
    adjust: (x, y, ink, low, range) => x > 570 && y < 255 ? skipGlow(ink, low, range) : ink,
  },
  {
    key: "lantern-heron", page: 39, rect: [1405, 212, 2675, 1052], seeds: [[344, 505]],
    holes: [[507, 455]],
    adjust: (x, y, ink, low, range) => x < 486 && y < 593 ? skipGlow(ink, low, range) : ink,
  },
];

// 确认主体用八连通，排除外部背景时用四连通，避免漏过斜向的单像素轮廓。
function flood(mask, width, points, diagonal) {
  const seen = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  let end = 0;
  for (const [x, y] of points) {
    const i = y * width + x;
    if (!mask[i]) throw new Error(`取样点 (${x}, ${y}) 未命中，检查海报和裁区`);
    queue[end++] = i;
    seen[i] = 1;
  }
  for (let start = 0; start < end; start++) {
    const i = queue[start];
    for (let dx = -1; dx <= 1; dx++) {
      const x = i % width + dx;
      if (x < 0 || x >= width) continue;
      for (let dy = -1; dy <= 1; dy++) {
        if (!diagonal && dx && dy) continue;
        const next = i + dx + dy * width;
        if (!mask[next] || seen[next]) continue;
        seen[next] = 1;
        queue[end++] = next;
      }
    }
  }
  return seen;
}

function extract(image, { key, seeds, holes = [], header = 0, adjust }) {
  const { data, width, height } = image.bitmap;
  const contour = new Uint8Array(width * height);
  for (let i = 0; i < contour.length; i++) {
    const y = Math.floor(i / width);
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const low = Math.min(r, g, b);
    const range = Math.max(r, g, b) - low;
    // 海报上沿的蓝紫色条和浅色星形底纹不属于主体。
    if (y < header && ((low >= 176 && g > r - 5 && b > g - 5) || (b > r && g < r - 5 && r > 170))) continue;
    const ink = low < 210 || range > 24;
    contour[i] = adjust ? adjust(i % width, y, ink, low, range, r, b) : ink;
  }
  const selected = flood(contour, width, seeds, true);
  const clear = flood(selected.map(v => 1 - v), width, [[0, 0], ...holes], false);
  let left = width, top = height, right = 0, bottom = 0;
  for (let i = 0; i < clear.length; i++) {
    // 仅在紧邻背景的轮廓上内收白边，主体内部 (含高光) 完全不透明。
    let neighbors = 0;
    if (!clear[i]) {
      for (let j = i - width; j <= i + width; j += width) {
        neighbors += clear[j - 1] + clear[j] + clear[j + 1];
      }
    }
    const alpha = clear[i] ? 0 : Math.max(0, 255 - 69 * neighbors);
    if (!alpha) {
      data.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    data[i * 4 + 3] = alpha;
    const x = i % width, y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (left < 2 || top < 2 || right > width - 3 || bottom > height - 3 || right <= left || bottom <= top) {
    throw new Error(`${key} 主体为空或触及裁区边缘`);
  }
  return image.crop({ x: left - 1, y: top - 1, w: right - left + 3, h: bottom - top + 3 });
}

// 分两次沿单轴缩放并转置，用预乘 alpha 的 Lanczos3 采样避免透明区黑边。
function shrinkAxis(data, width, height, target) {
  const scale = width / target;
  const result = new Float32Array(target * height * 4);
  const sinc = x => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  for (let x = 0; x < target; x++) {
    const center = (x + 0.5) * scale - 0.5;
    const first = Math.max(0, Math.ceil(center - 3 * scale));
    const last = Math.min(width - 1, Math.floor(center + 3 * scale));
    const weights = [];
    let sum = 0;
    for (let k = first; k <= last; k++) {
      const distance = (k - center) / scale;
      const weight = sinc(distance) * sinc(distance / 3);
      sum += weight;
      weights.push(weight);
    }
    for (let y = 0; y < height; y++) {
      const dest = (x * height + y) * 4;
      for (let k = first; k <= last; k++) {
        const src = (y * width + k) * 4;
        const weight = weights[k - first] / sum;
        for (let c = 0; c < 4; c++) result[dest + c] += data[src + c] * weight;
      }
    }
  }
  return result;
}

function thumbnail(image, size) {
  const { width, height, data } = image.bitmap;
  const ratio = size / Math.max(width, height);
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  const pixels = new Float32Array(data);
  for (let i = 0; i < pixels.length; i += 4) {
    for (let c = 0; c < 3; c++) pixels[i + c] *= pixels[i + 3] / 255;
  }
  const reduced = shrinkAxis(shrinkAxis(pixels, width, height, w), height, w, h);
  const result = new Jimp({ width: w, height: h, color: 0 });
  const rgba = new Uint8ClampedArray(result.bitmap.data.buffer, result.bitmap.data.byteOffset, reduced.length);
  for (let i = 0; i < reduced.length; i += 4) {
    const alpha = reduced[i + 3];
    if (alpha < 1) continue;
    rgba[i + 3] = alpha;
    for (let c = 0; c < 3; c++) rgba[i + c] = reduced[i + c] * 255 / alpha;
  }
  return result;
}

// 独立新技能：以原图像素为单位依次标注中心、回正角度和去除白框后的边长。
const tiles = [
  [1, "short_rest", 2576.5, 273.5, 13.4, 110],
  [1, "dragon_legacy", 2724, 430.5, 15.5, 110],
  [2, "curl", 2522, 286, 14, 115],
  [2, "chalk_circle", 2607, 451, 14.3, 115],
  [3, "uncertainty", 2528, 299.5, 14, 115],
  [3, "field", 2627.5, 459.5, 14, 115],
  [4, "gather", 2490, 286, 14, 112],
  [5, "yarn_ball", 2522, 287, 14, 112],
  [6, "glycolysis", 2522, 295, 13, 112],
  [6, "wheel", 2607, 456, 14.5, 112],
  [7, "rock", 2607, 464, 14.5, 112],
  // 纸鸢儿的翅膀挡住了左下角，取完整的图内区域。
  [8, "fish", 2534, 291, 13.5, 86],
  [8, "wind", 2607, 455, 14.5, 112],
  [9, "unfinished", 2522, 294, 14, 112],
  [9, "grave", 2607, 472, 14.5, 112],
  [10, "tornado", 2522, 305, 13, 112],
  [10, "runaway", 2621, 461, 14, 112],
  [11, "scent", 2522, 298, 14, 112],
  [11, "web", 2607, 455, 14.5, 112],
  [12, "glass", 2522, 302, 12.5, 112],
  [12, "slap", 2612, 464, 14, 112],
  [13, "poison_cup", 2576.5, 269, 13.3, 110],
  [13, "flower_mist", 2784, 431, 14.4, 110],
  [22, "salute", 2522, 315.5, 14, 114],
  [22, "rose_slash", 2607, 492, 14, 114],
  [23, "bubblegum", 2545, 293, 14, 114],
  [23, "eager", 2639, 464, 14, 114],
  [24, "ulcer", 2522, 328, 14, 114],
  [24, "wind_chill", 2607, 486, 14, 114],
  // 冰晶、机械臂和背刃分别遮住雪迷、力场护盾、捕捉足的边角，向图内收窄取样。
  [25, "snow_trap", 2629, 275, 14, 101],
  [25, "ice_fog", 2733.5, 443.5, 14, 109],
  [26, "tracking_shot", 2576.5, 273.5, 14, 109],
  [26, "forcefield", 2729, 404, 15, 79],
  [27, "wraith", 2522, 305.5, 14, 114],
  [28, "self_spread", 2522, 306, 14, 114],
  [29, "astrology", 2521.5, 335.5, 13.7, 114],
  [30, "dragon_rush", 2531, 318.5, 14, 114],
  [31, "interest", 2522, 305.5, 14, 114],
  [31, "swarm", 2607, 467, 14, 114],
  [32, "chop", 2562.5, 273.5, 14, 109],
  [32, "catch_foot", 2730, 406, 13.5, 89],
  [33, "air_bullet", 2522, 280.5, 14, 114],
  [33, "necrosis", 2607, 448, 14, 114],
  [34, "rekindle", 2522, 305.5, 14, 114],
  [34, "debt", 2607, 477, 14, 114],
  [35, "throw_stone", 2662, 279.5, 15.5, 109],
  [35, "liquefy", 2760.5, 439, 14, 109],
  [36, "trap_leaf", 2576.5, 265.5, 14, 109],
  [37, "soul_scatter", 2657, 279.5, 15.2, 109],
  [38, "exposure", 2522, 315.5, 14, 114],
  [38, "induction", 2606, 501.5, 14, 114],
  [39, "pulse", 2521, 289.5, 14, 114],
  [39, "scan", 2644, 496, 14, 114],
].map(([page, key, cx, cy, degrees, side]) => ({ page, key, cx, cy, degrees, side }));

// 一次逆映射完成回正与取样。原图四边略鼓，蒙版按同一弧度向内裁去海报白框。
function tileIcon(poster, { cx, cy, degrees, side }) {
  const size = 104, half = size / 2;
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians) * side / size, sin = Math.sin(radians) * side / size;
  const icon = new Jimp({ width: size, height: size, color: 0 });
  const { width, data } = poster.bitmap;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - half, dy = y + 0.5 - half;
      const u = Math.abs(dx) + 3.25 * (dy / half) ** 2;
      const v = Math.abs(dy) + 3.25 * (dx / half) ** 2;
      const coverage = Math.min(1, 8.5 - Math.hypot(Math.max(0, u - half + 8), Math.max(0, v - half + 8)));
      if (coverage <= 0) continue;
      const px = cx + dx * cos + dy * sin - 0.5;
      const py = cy - dx * sin + dy * cos - 0.5;
      const dst = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        let value = 0;
        for (let j = Math.floor(py); j <= Math.floor(py) + 1; j++) {
          for (let i = Math.floor(px); i <= Math.floor(px) + 1; i++) {
            value += data[(j * width + i) * 4 + c] * (1 - Math.abs(i - px)) * (1 - Math.abs(j - py));
          }
        }
        icon.bitmap.data[dst + c] = Math.round(value);
      }
      icon.bitmap.data[dst + 3] = Math.round(255 * coverage);
    }
  }
  return icon;
}

async function saveReview(items, file, columns = items.length) {
  if (!items.length) return;
  const rows = Math.ceil(items.length / columns);
  const review = new Jimp({ width: 152 * columns, height: 408 * rows, color: 0xf8f9fcff });
  const dark = new Jimp({ width: review.width, height: 204, color: 0x162330ff });
  for (let row = 0; row < rows; row++) review.composite(dark, 0, 408 * row + 204);
  for (const [index, { icon, hd }] of items.entries()) {
    const small = thumbnail(icon, hd ? 48 : 32);
    const top = Math.floor(index / columns) * 408;
    for (const offset of [top, top + 204]) {
      const cx = (index % columns) * 152 + 76;
      review.composite(icon, cx - Math.floor(icon.width / 2), offset + 76 - Math.floor(icon.height / 2));
      review.composite(small, cx - Math.floor(small.width / 2), offset + 172 - Math.floor(small.height / 2));
    }
  }
  await review.write(path.join(archive, file));
}

const [source, ...keys] = process.argv.slice(2);
const entries = [...forms, ...tiles];
if (!source || keys.some(key => !entries.some(entry => entry.key === key))) {
  throw new Error("用法: node scripts/bwiki/import-s6-portraits.mjs <海报目录> [形态或技能 key ...]");
}
const posterFile = page => {
  const png = path.join(source, `atlas-${page}.png`);
  return existsSync(png) ? png : path.join(source, `atlas-${page}.jpg`);
};
// 每批保留独立的原图目录。按 key 导入时只需对应页，整批导入时仍检查每一页。
const firstPages = [1, 13, 22, 31];
const present = firstPages.filter(page => existsSync(posterFile(page)));
if (!keys.length && !present.length) throw new Error("未找到图鉴的首张原图");
const batch = entries.filter(({ key, page }) => keys.length
  ? keys.includes(key)
  : present.includes(firstPages.findLast(start => start <= page)));
const portraits = [], skills = [];
for (const page of new Set(batch.map(entry => entry.page))) {
  const file = posterFile(page);
  const poster = await Jimp.read(file);
  if (poster.width !== 3840 || poster.height !== 2160) throw new Error(`需要 3840×2160 原图 ${file}`);
  for (const entry of batch.filter(item => item.page === page)) {
    const { key, rect } = entry;
    if (!rect) {
      skills.push({ key, icon: tileIcon(poster, entry) });
      continue;
    }
    const [x, y, right, bottom] = rect;
    const hd = extract(poster.clone().crop({ x, y, w: right - x, h: bottom - y }), entry);
    const icon = thumbnail(hd, 128);
    const png = await icon.getBuffer("image/png");
    if (png.length > 200 * 1024 || png[25] !== 6) throw new Error(`${key} 头像规格不符`);
    portraits.push({ key, hd, png, icon });
  }
}

const skillDir = path.join(root, "public/assets/skills");
for (const dir of [publicDir, skillDir, path.join(archive, "hd"), path.join(archive, "silhouette")]) {
  await mkdir(dir, { recursive: true });
}
for (const { key, hd, png } of portraits) {
  await hd.write(path.join(archive, "hd", `${key}.png`));
  const data = hd.bitmap.data;
  for (let i = 0; i < data.length; i += 4) data.fill(0, i, i + 3);
  await hd.write(path.join(archive, "silhouette", `${key}.png`));
  await writeFile(path.join(publicDir, `s6-${key}.png`), png);
}
for (const { key, icon } of skills) {
  await icon.write(path.join(skillDir, `skill_preview_s6_${key}.png`));
}
await saveReview(portraits, keys.length ? "sample.png" : "review.png", Math.min(8, portraits.length));
await saveReview(skills, keys.length ? "sample-skills.png" : "skills.png", Math.min(10, skills.length));
console.log(`S6 原图导入完成，共 ${portraits.length} 个形态，${skills.length} 个技能。深浅底验收图保存在 ${archive}`);
