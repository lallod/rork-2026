const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const app = path.join(root, "rork-2026-main/expo");
const React = require(require.resolve("react", { paths: [app] }));
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [app] }));
let cases = 0;
function check(name, run) {
  run();
  cases++;
  console.log(`PASS ${name}`);
}
function load(file, resolve) {
  const filename = path.join(app, file);
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: resolve }, { filename });
  return exports;
}
const typography = load("lib/i18n/typography.ts", name => {
  assert.ok(name.endsWith(".ttf"));
  const font = path.resolve(app, "lib/i18n", name);
  assert.ok(fs.existsSync(font), font);
  return font;
});
const { localizedFontStyle, containsSoraniScript } = typography;
check("English typography is unchanged", () => assert.equal(localizedFontStyle("en", true, "700"), undefined));
check("Unloaded fonts preserve the system fallback", () => assert.equal(localizedFontStyle("ckb", false, "700"), undefined));
check("Sorani regular is the default", () => assert.equal(localizedFontStyle("ckb", true)?.fontFamily, "RudawRegular"));
check("Light and medium text use the regular face", () => {
  for (const weight of ["normal", "100", "400", "500", 500]) assert.equal(localizedFontStyle("ckb", true, weight).fontFamily, "RudawRegular");
});
check("Semibold and bold use the shaping-safe bold face", () => {
  for (const weight of ["bold", "600", "700", "800", "900", 700]) {
    const style = localizedFontStyle("ckb", true, weight);
    assert.equal(style.fontFamily, "SoraniBold");
    assert.equal(style.fontWeight, "normal");
    assert.equal(style.letterSpacing, 0);
  }
});
check("Sorani content also uses Rudaw in the English interface", () => {
  assert.equal(containsSoraniScript("\u06a9\u0648\u0631\u062f\u06cc"), true);
  assert.equal(containsSoraniScript("KurdLove"), false);
  assert.equal(containsSoraniScript(undefined), false);
  assert.equal(localizedFontStyle("en", true, "400", true).fontFamily, "RudawRegular");
});

const flatten = style => Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean).map(flatten)) : style || {};
let language = "ckb";
let fontsReady = true;
function Text({ style, children }) {
  const value = flatten(style);
  return React.createElement("span", { "data-font": value.fontFamily, "data-spacing": value.letterSpacing, "data-direction": value.writingDirection, "data-align": value.textAlign }, children);
}
const native = {
  Text,
  TextInput: React.forwardRef(function Input({ style, placeholder }, ref) {
    return React.createElement("input", { ref, placeholder, "data-font": flatten(style).fontFamily, "data-direction": flatten(style).writingDirection });
  }),
  StyleSheet: { flatten },
};
const components = load("components/LocalizedText.tsx", name => {
  if (name === "react") return React;
  if (name === "react-native") return native;
  if (name === "@/contexts/LanguageContext") return { useLanguage: () => ({ language, isRTL: language === "ckb", fontsReady, t: value => value }) };
  if (name === "@/contexts/ThemeContext") return { useTheme: () => ({ colors: {} }) };
  if (name === "@/lib/i18n") return { translateTextNode: value => value };
  if (name === "@/lib/i18n/typography") return typography;
  throw new Error(`Unexpected fixture import: ${name}`);
});
const render = (type, props, ...children) => renderToStaticMarkup(React.createElement(type, props, ...children));
check("RTL text uses content direction without moving the interface alignment", () => {
  const html = render(components.LocalizedText, { translate: false }, "Where do we meet?");
  assert.match(html, /data-direction="auto"/);
  assert.match(html, /data-align="right"/);
  assert.match(html, /Where do we meet\?/);
  assert.match(render(components.LocalizedTextInput, { value: "hello@example.com" }), /data-direction="auto"/);
});
check("Explicit directional overrides remain available for identifiers", () => {
  assert.match(render(components.LocalizedText, { style: { writingDirection: "ltr" } }, "AB-123"), /data-direction="ltr"/);
  assert.match(render(components.LocalizedTextInput, { style: { writingDirection: "ltr" } }), /data-direction="ltr"/);
});
check("Localized text applies Rudaw and removes spaced-out script", () => {
  const html = render(components.LocalizedText, { style: { letterSpacing: 3 } }, "Sorani interface");
  assert.match(html, /data-font="RudawRegular"/);
  assert.match(html, /data-spacing="0"/);
});
check("Nested text preserves inherited bold emphasis", () => {
  const child = React.createElement(components.LocalizedText, null, "nested");
  const html = render(components.LocalizedText, { style: { fontWeight: "700" } }, child);
  assert.equal((html.match(/data-font="SoraniBold"/g) || []).length, 2);
});
check("Text inputs and untranslated user content use Rudaw", () => {
  assert.match(render(components.LocalizedTextInput, { placeholder: "Search" }), /data-font="RudawRegular"/);
  language = "en";
  assert.match(render(components.LocalizedText, { translate: false }, "\u06a9\u0648\u0631\u062f\u06cc"), /data-font="RudawRegular"/);
  assert.match(render(components.LocalizedTextInput, { value: "\u06a9\u0648\u0631\u062f\u06cc" }), /data-font="RudawRegular"/);
});
check("Switching to English and font errors restore fallback typography", () => {
  assert.doesNotMatch(render(components.LocalizedText, null, "English"), /data-font=/);
  language = "ckb";
  fontsReady = false;
  assert.doesNotMatch(render(components.LocalizedText, null, "Sorani"), /data-font=/);
});

check("Expo and admin font assets match the recorded hashes", () => {
  const hashes = {
    "Rudaw-Regular.ttf": "987ea6a68f06631078e893d8cbe04cdf6230982391a4ee52c9544689ce401fd4",
    "Rudaw-Bold.ttf": "44bfd1f2a10f3cdcc04972b0a0094e1cffea186f6c314d921ee9f74a48066286",
    "NotoSansArabic-Bold.ttf": "4c6cc5ba3ffc975d2c80eb545fc1b5eb2267951d3cb2c0b3ea4d61c411ce655c",
  };
  for (const [name, expected] of Object.entries(hashes)) {
    for (const folder of [path.join(app, "assets/fonts"), path.join(root, "apps/web/public/fonts")]) {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(folder, name))).digest("hex");
      assert.equal(hash, expected, path.join(folder, name));
    }
  }
});
check("Admin faces are local and restricted to Arabic-script glyphs", () => {
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).devDependencies.postcss,
    "The workspace font check must declare its CSS parser directly");
  const postcss = require("postcss");
  const css = postcss.parse(fs.readFileSync(path.join(root, "apps/web/app/sorani-font.css"), "utf8"));
  let faces = 0;
  css.walkAtRules("font-face", face => {
    const values = Object.fromEntries(face.nodes.filter(node => node.type === "decl").map(node => [node.prop, node.value]));
    assert.match(values.src, /url\("\/fonts\/(Rudaw-Regular|NotoSansArabic-Bold)\.ttf"\)/);
    assert.equal(values["font-display"], "swap");
    assert.match(values["unicode-range"], /U\+0600-06FF/);
    assert.doesNotMatch(values["unicode-range"], /U\+0000/);
    faces++;
  });
  assert.equal(faces, 2);
});
console.log(JSON.stringify({ status: "ok", passed: cases }));
