// Applies constants/design.ts rules to existing StyleSheet objects. Safe to run again.
const ts = require("typescript"), fs = require("fs"), path = require("path");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === "welcome" ? [] : walk(path.join(d, e.name))) : e.name.endsWith(".tsx") && e.name !== "welcome.tsx" ? [path.join(d, e.name)] : []);
let changed = 0;
for (const file of [...walk("app"), ...walk("components")]) {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const visit = node => {
    if (ts.isObjectLiteralExpression(node)) {
      const props = {};
      for (const p of node.properties) if (ts.isPropertyAssignment(p)) {
        let v = p.initializer; while (ts.isAsExpression(v)) v = v.expression;
        props[p.name.getText(sf)] = { v, num: ts.isNumericLiteral(v) ? Number(v.text) : undefined, str: ts.isStringLiteral(v) ? v.text : undefined };
      }
      const set = (k, text) => edits.push([props[k].v.getStart(sf), props[k].v.end, text]);
      const size = props.fontSize?.num;
      let next = size;
      if (size !== undefined) {
        if (size < 12) next = 12; else if (size === 19) next = 20; else if (size === 23 || size === 25) next = 24; else if (size >= 26 && size <= 32) next = 28;
        if (next !== size) set("fontSize", String(next));
        const lh = props.lineHeight?.num;
        if (lh !== undefined && next !== size && lh < next * 1.3) set("lineHeight", String(Math.ceil(next * 1.35)));
      }
      const weight = props.fontWeight?.str;
      if (weight === "900") set("fontWeight", (next ?? 16) >= 20 ? '"800"' : '"700"');
      if (weight === "800" && !((next ?? 16) >= 20)) set("fontWeight", '"700"');
      const r = props.borderRadius?.num;
      if (r !== undefined) {
        const w = props.width?.num, h = props.height?.num ?? props.minHeight?.num;
        const circle = (w !== undefined && r * 2 >= w - 1) || (h !== undefined && r * 2 >= h - 1);
        const key = ts.isPropertyAssignment(node.parent) ? node.parent.name.getText(sf) : "";
        let t = r;
        if (!circle) {
          if (/(button|btn|cta|action|submit)$/i.test(key) && h >= 44 && w === undefined) t = 999;
          else if (/(input|field)$/i.test(key) && r >= 4) t = 16;
          else if (/card$/i.test(key) && r >= 4 && r < 32) t = 20;
          else if (r >= 5 && r <= 9) t = 8;
          else if (r >= 10 && r <= 13) t = 12;
          else if (r >= 14 && r <= 18) t = 16;
          else if (r >= 19 && r <= 23) t = 20;
          else if (r >= 25 && r <= 32) t = 24;
        }
        if (t !== r) set("borderRadius", String(t));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (edits.length) {
    let out = src;
    for (const [a, b, t] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + t + out.slice(b);
    fs.writeFileSync(file, out); changed += edits.length;
  }
}
console.log(changed, "style values aligned");
