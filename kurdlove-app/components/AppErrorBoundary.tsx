import React from "react";
import { StyleSheet, View } from "react-native";
import { LocalizedPressable as Pressable , LocalizedText as Text } from "@/components/LocalizedText";
import { captureAppError } from "@/lib/monitoring/sentry";
import { KurdLoveBrand } from "@/constants/brand";

type Props = { children: React.ReactNode };
type State = { failed: boolean };

export default class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    captureAppError(error, "app-root-boundary");
  }

  private retry = () => {
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <View testID="app-error-boundary" style={styles.container}>
        <Text style={styles.eyebrow}>KurdLove</Text>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.body}>The screen could not open safely. Try loading it again.</Text>
        <Pressable
          accessibilityRole="button"
          onPress={this.retry}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          testID="app-error-retry"
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KurdLoveBrand.canvas,
    paddingHorizontal: 28,
  },
  eyebrow: {
    color: KurdLoveBrand.redDeep,
    fontSize: 13,
    fontWeight: "700",
    marginBottom: 10,
  },
  title: {
    color: KurdLoveBrand.ink,
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
  },
  body: {
    color: KurdLoveBrand.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    maxWidth: 320,
    textAlign: "center",
  },
  button: {
    alignItems: "center",
    backgroundColor: KurdLoveBrand.greenDeep,
    borderRadius: 999,
    justifyContent: "center",
    marginTop: 22,
    minHeight: 48,
    minWidth: 144,
    paddingHorizontal: 20,
  },
  buttonPressed: {
    opacity: 0.82,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
});
