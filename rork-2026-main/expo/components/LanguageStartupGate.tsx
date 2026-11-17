import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text } from "@/components/LocalizedText";
import * as SplashScreen from "expo-splash-screen";
import { useLanguage } from "@/contexts/LanguageContext";
import { KurdLoveBrand } from "@/constants/brand";

export default function LanguageStartupGate({ children }: React.PropsWithChildren) {
  const { isReady } = useLanguage();
  const onReadyLayout = useCallback(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  return (
    <View key={isReady ? "ready" : "loading"} style={styles.root} onLayout={isReady ? onReadyLayout : undefined} testID={isReady ? "language-ready-state" : "language-startup-state"}>
      {isReady ? children : (
        <View style={styles.loading}>
          <Text style={styles.brand} translate={false}>KurdLove</Text>
          <ActivityIndicator color={KurdLoveBrand.greenDeep} accessibilityLabel="Loading KurdLove" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: KurdLoveBrand.canvas },
  brand: { fontSize: 22, fontWeight: "700", color: KurdLoveBrand.ink },
});
