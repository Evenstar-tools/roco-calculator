import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import babel from "@babel/core";

// Set native press timing only in the generated Qiandao source. Keep the
// original hover class, disabled state, gesture cancellation and tap handler.
export function adaptTouchFeedback(src) {
  for (const name of readdirSync(src, { recursive: true })) {
    if (!name.endsWith(".jsx")) continue;
    const file = path.join(src, name);
    const source = readFileSync(file, "utf8");
    if (!source.includes("Button") || !source.includes("@tarojs/components")) continue;
    const tree = babel.parseSync(source, {
      configFile: false, babelrc: false, parserOpts: { plugins: ["jsx"] },
    });
    const edits = [];
    babel.traverse(tree, {
      JSXOpeningElement({ node, scope }) {
        if (node.name.type !== "JSXIdentifier") return;
        const binding = scope.getBinding(node.name.name)?.path;
        if (binding?.node.imported?.name !== "Button" ||
            binding.parent.source?.value !== "@tarojs/components") return;
        const attrs = new Set(node.attributes.map(attr => attr.name?.name));
        const start = attrs.has("hoverStartTime") ? "" : " hoverStartTime={0}";
        const stay = attrs.has("hoverStayTime") ? "" : " hoverStayTime={60}";
        if (start || stay) edits.push([node.name.end, start + stay]);
      },
    });
    if (!edits.length) continue;
    let result = source;
    for (const [at, props] of edits.reverse()) result = result.slice(0, at) + props + result.slice(at);
    writeFileSync(file, result, "utf8");
  }
}
