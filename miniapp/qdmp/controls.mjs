import { copyFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";

// The EMP compiler emits .h5-button for a "button" selector. Dimina
// actually renders a span.dd-button. Preserve both host class names and
// the original cascade, including descendant rules such as ".sq button".
export function adaptControls(src) {
  for (const file of readdirSync(src, { recursive:true })) {
    if (!file.endsWith(".css")) continue;
    const css = path.join(src,file);
    const document = postcss.parse(readFileSync(css,"utf8"));
    let changed = false;
    document.walkRules((rule) => {
      const selectors = rule.selectors;
      const extra = selectors.map((selector) => selector.replace(
        /(^|[\s>+~])(button|input|textarea)(?=$|[\s>+~:.#\[])/g, "$1.dd-$2",
      )).filter((selector,index) => selector !== selectors[index]);
      if (!extra.length) return;
      rule.selectors = [...selectors, ...extra];
      changed = true;
    });
    if (file.split(path.sep).join("/") === "styles/tokens.css") {
      document.prepend(`
        .dd-button {
          box-sizing:border-box; margin:0; padding:0; border:0; background:transparent;
          font:inherit; color:inherit; line-height:inherit;
        }
        .dd-button::after { content:none; border:0; }
        /* Dimina wraps the input and sets the child width to 100%. Keep
           border and padding inside that width, beside the type picker. */
        .ranking-toolbar .dd-input-wrapper { flex:1; min-width:0; }
        .ranking-toolbar .dd-input,
        .ranking-toolbar .dd-input-placeholder { box-sizing:border-box; width:100%; }
        .ranking-toolbar .dd-input-placeholder { padding:0 9px; }
        .dd-input-placeholder, .dd-textarea-placeholder { color:#5c6876 !important; opacity:1; }
        @media (prefers-color-scheme:dark) {
          .dd-input-placeholder, .dd-textarea-placeholder { color:#b7c6d9 !important; opacity:1; }
        }
      `);
      changed = true;
    }
    if (changed) writeFileSync(css, document.toString());
  }
}

// Fail the build on template drift instead of silently dropping an entry
// point. Changes are scoped to the generated Qiandao frontend.
function once(source, anchor, value) {
  if (source.split(anchor).length !== 2) {
    throw new Error("请核对千岛分享模板 " + anchor);
  }
  return source.replace(anchor, value);
}

export function adaptShare(src) {
  const components = path.join(src, "components");
  copyFileSync(new URL("./ShareActions.jsx", import.meta.url), path.join(components,"QdShareActions.jsx"));
  copyFileSync(new URL("./share.js", import.meta.url), path.join(components,"qdmp-share.js"));
  const file = path.join(components,"SharePreviewSheet.jsx");
  const sheet = readFileSync(file,"utf8");
  const actions = '<View className="share-preview__actions">';
  const start = sheet.indexOf(actions);
  const end = sheet.indexOf("</View>",start);
  if (start < 0 || start !== sheet.lastIndexOf(actions) || end < start ||
      !sheet.slice(start,end).includes('openType="share"'))
    throw new Error("共享分享入口已有变化，请核对千岛分享适配");
  const body = sheet.slice(0,start) +
    "<QdShareActions native={native} view={view} presentation={presentation} />" +
    sheet.slice(end + "</View>".length);
  const header = 'import QdShareActions from "./QdShareActions.jsx";\n' +
    'import { supportsNativeShare } from "./qdmp-share.js";\n';
  const result = [
    ["if (!open) return null;", 'if (!open) return null;\n  const native = supportsNativeShare(typeof qd === "undefined" ? null : qd);'],
    ["分享给好友前确认", "分享战果"],
    [/<Text className="share-preview__subtitle">[^<]*<\/Text>/, ""],
    [/<Text className="share-preview__load-note">[^<]*<\/Text>/, ""],
    [/<Text className="share-preview__completeness">[^<]*<\/Text>/, "{native && $&}"],
    ['{completeness !== "full" ?', '{native && completeness !== "full" ?'],
    ["{requiresLatestClient ?", "{native && requiresLatestClient ?"],
  ].reduce((text, [key, value]) => once(text, key, value), body);
  writeFileSync(file, header + result);
}
