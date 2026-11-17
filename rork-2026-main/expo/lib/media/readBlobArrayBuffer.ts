export async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  // React Native's Blob uses FileReader instead of the browser-only method.
  if (typeof FileReader === "undefined") throw new Error("Could not read selected media");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const finish = (bytes?: ArrayBuffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
      if (bytes && bytes.byteLength === blob.size) resolve(bytes);
      else reject(new Error("Could not read selected media"));
    };
    const timeout = setTimeout(() => {
      finish();
      try { reader.abort(); } catch { /* The reader may already be closed. */ }
    }, 10_000);
    reader.onload = () => finish(reader.result instanceof ArrayBuffer ? reader.result : undefined);
    reader.onerror = () => finish();
    reader.onabort = () => finish();
    try { reader.readAsArrayBuffer(blob); } catch { finish(); }
  });
}
