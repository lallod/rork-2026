import React, { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View, type KeyboardAvoidingViewProps, type HostInstance } from "react-native";

export default function KeyboardAvoidingFrame({ onLayout, style, behavior, ...props }: KeyboardAvoidingViewProps) {
  const frame = useRef<HostInstance | null>(null);
  const [offset, setOffset] = useState(0);
  return (
    <View
      ref={frame}
      collapsable={false}
      style={style}
      onLayout={(event) => {
        onLayout?.(event);
        if (Platform.OS !== "ios" && !behavior) return;
        // Native stack headers and modal sheets do not have a fixed height.
        frame.current?.measureInWindow((_x, windowY) => setOffset(Math.max(0, windowY)));
      }}
    >
      <KeyboardAvoidingView {...props} style={{ flex: 1 }} behavior={behavior ?? (Platform.OS === "ios" ? "padding" : undefined)} keyboardVerticalOffset={offset} />
    </View>
  );
}
