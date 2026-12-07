declare module "@echogarden/fasttext-wasm/fasttext_wasm.cjs" {
  type Predictions = { size(): number; get(index: number): [number, string]; delete(): void };
  type Model = { loadModel(path: string): void; predict(text: string, count: number, threshold: number): Predictions; delete(): void };
  export default function createFastText(options: {
    wasmBinary: Uint8Array;
    wasmMemory: WebAssembly.Memory;
    locateFile: () => string;
    print: () => void;
    printErr: () => void;
  }): Promise<{ FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void }; FastText: new () => Model }>;
}

declare module "@echogarden/fasttext-wasm/lid.176.ftz" {
  const bytes: Uint8Array;
  export default bytes;
}
declare module "@echogarden/fasttext-wasm/fasttext_wasm.wasm" {
  const bytes: Uint8Array;
  export default bytes;
}
