const mode = Deno.env.get('B01_PROBE_MODE');

Deno.serve(async () => {
  if (mode === 'cpu') {
    // A synchronous WASM loop cannot be interrupted by the candidate's JavaScript clock checks.
    const bytes = new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,
      7,8,1,4,115,112,105,110,0,0,10,9,1,7,0,3,64,12,0,11,11]);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
    instance.exports.spin();
  } else if (mode === 'memory') {
    const held = [];
    for (let index = 0; index < 48; index++) {
      const bytes = new Uint8Array(8 * 1024 * 1024);
      bytes.fill(index + 1);
      held.push(bytes);
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    return Response.json({ unexpected: true, allocations: held.length });
  } else if (mode === 'wall') {
    await new Promise(() => {});
  }
  return Response.json({ unexpected: true });
});
