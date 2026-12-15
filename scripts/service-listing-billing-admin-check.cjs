const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { evaluate, ts } = require("./lib/isolated-source-test.cjs");

const file = path.resolve(__dirname, "../apps/web/app/admin/ServiceListingBilling.tsx");
const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  fileName: file,
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));
async function fixture({ role = "super_admin", confirm = true, mismatch = false, stale = false, malformed = false } = {}) {
  const calls = [], state = [];
  let index, effect;
  const react = {
    useCallback: fn => fn,
    useEffect: fn => { effect = fn; },
    useState: initial => {
      const i = index++;
      if (state.length <= i) state.push(initial);
      return [state[i], value => { state[i] = value; }];
    },
  };
  const element = (type, props) => ({ type, props });
  const Component = evaluate(code, "listing-admin.js", {
    globals: { window: { confirm: () => confirm } },
    imports: { react, "react/jsx-runtime": { jsx: element, jsxs: element } },
  }).default;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: mismatch ? "other" : "current" } } }) },
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "service_listing_policy") return { data: malformed ? {} : { requires_payment: false, revision: 1 } };
      assert.equal(name, "set_service_listing_payment");
      return stale ? { error: true } : { data: { requires_payment: args.p_required, revision: args.p_revision + 1 } };
    },
  };
  function buttons() {
    index = 0;
    const tree = Component({ client, adminRole: role, adminUserId: "current" });
    const flatten = value => !value?.props ? [] : [value, ...[value.props.children].flat().flatMap(flatten)];
    return flatten(tree).filter(n => n.type === "button").map(n => n.props);
  }
  buttons(); effect(); await tick();
  return { buttons, calls, change: async () => { buttons()[1].onClick(); await tick(); } };
}
async function main() {
  const f = await fixture();
  assert.equal(f.buttons()[1].children, "Require payment");
  await f.change();
  assert.equal(f.buttons()[1].children, "Make listings free");
  await f.change();
  assert.equal(f.buttons()[1].children, "Require payment");
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.slice(1).map(c => c.args))), [
    { p_required: true, p_revision: 1 }, { p_required: false, p_revision: 2 },
  ]);
  for (const options of [{ role: "admin" }, { malformed: true }]) assert.equal((await fixture(options)).buttons().length, 1);
  for (const options of [{ confirm: false }, { mismatch: true }]) {
    const blocked = await fixture(options);
    await blocked.change();
    assert.equal(blocked.calls.length, 1);
  }
  const stale = await fixture({ stale: true });
  await stale.change();
  assert.equal(stale.buttons().length, 1);
  console.log("PASS: listing policy read, both switches, role, invalid policy, cancellation, account mismatch and stale response");
}
main().catch(e => { console.error(e); process.exitCode = 1; });
