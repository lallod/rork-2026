import { create } from "zustand";
import type {
  createJSONStorage as createJSONStorageType,
  persist as persistType
} from "zustand/middleware";

const middleware = require("zustand/middleware") as {
  createJSONStorage: typeof createJSONStorageType;
  persist: typeof persistType;
};

export { create };
export const { createJSONStorage, persist } = middleware;
