import React, { createContext, useContext, useEffect, useState } from "react";
import { Keyboard, Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bottomNavigationHeight } from "@/lib/ui/mobileLayout";

const MobileLayoutContext = createContext({
  topInset: 0,
  bottomInset: 0,
  bottomNavHeight: bottomNavigationHeight(0),
  keyboardVisible: false,
});

export function MobileLayoutProvider({ children }: React.PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [keyboardVisible, setKeyboardVisible] = useState(() => Platform.OS !== "web" && Keyboard.isVisible());
  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const bottomInset = Platform.OS === "web" ? 0 : insets.bottom;
  return (
    <MobileLayoutContext.Provider value={{
      topInset: insets.top,
      bottomInset,
      bottomNavHeight: bottomNavigationHeight(bottomInset, keyboardVisible, fontScale),
      keyboardVisible,
    }}>
      {children}
    </MobileLayoutContext.Provider>
  );
}

export function useMobileLayout() {
  return useContext(MobileLayoutContext);
}
