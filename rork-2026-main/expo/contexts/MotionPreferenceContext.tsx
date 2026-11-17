import React, { createContext, useContext, useEffect, useState } from "react";
import { initialReducedMotion, subscribeReducedMotion } from "@/lib/ui/reducedMotion";

const MotionPreferenceContext = createContext(true);

export function MotionPreferenceProvider({ children }: { children: React.ReactNode }) {
  const [reduced, setReduced] = useState(initialReducedMotion);
  useEffect(() => subscribeReducedMotion(setReduced), []);
  return <MotionPreferenceContext.Provider value={reduced}>{children}</MotionPreferenceContext.Provider>;
}

export function useReducedMotion() {
  return useContext(MotionPreferenceContext);
}
