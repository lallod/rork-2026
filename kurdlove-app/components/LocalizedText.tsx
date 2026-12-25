import React from "react";
import {
  ActivityIndicator as NativeActivityIndicator,
  Alert as NativeAlert,
  Image as NativeImage,
  Pressable as NativePressable,
  Switch as NativeSwitch,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  TouchableOpacity as NativeTouchableOpacity,
  TouchableWithoutFeedback as NativeTouchableWithoutFeedback,
  type AlertButton,
  type ColorValue,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { translateTextNode, type AppLanguage } from "@/lib/i18n";
import { containsSoraniScript, localizedFontStyle } from "@/lib/i18n/typography";

function localizeChildren(children: React.ReactNode, language: AppLanguage): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === "string") return translateTextNode(child, language, true);
    if (Array.isArray(child)) return localizeChildren(child, language);
    return child;
  });
}

export function LocalizedHeaderTitle({ children, tintColor }: { children: string; tintColor?: ColorValue }) {
  const { colors } = useTheme();
  return (
    <LocalizedText style={{ color: tintColor ?? colors.foreground, fontSize: 17, fontWeight: "700" }} numberOfLines={1}>
      {children}
    </LocalizedText>
  );
}

type LocalizedTextProps = TextProps & {
  /** Disable for member-authored text, including its explicit accessible name. */
  translate?: boolean;
};
const InheritedFontWeight = React.createContext<TextStyle["fontWeight"]>(undefined);

export function LocalizedText({ children, style, translate = true, ...props }: LocalizedTextProps) {
  const { language, isRTL, fontsReady, t } = useLanguage();
  const inheritedWeight = React.useContext(InheritedFontWeight);
  const weight = StyleSheet.flatten(style)?.fontWeight ?? inheritedWeight;
  const content = translate ? localizeChildren(children, language) : children;
  const fontStyle = localizedFontStyle(language, fontsReady, weight,
    React.Children.toArray(content).some(containsSoraniScript));
  return (
    <NativeText
      {...props}
      accessibilityLabel={props.accessibilityLabel && translate ? t(props.accessibilityLabel) : props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint && translate ? t(props.accessibilityHint) : props.accessibilityHint}
      style={[isRTL && { writingDirection: "auto", textAlign: "right" }, style, fontStyle]}
    >
      <InheritedFontWeight.Provider value={weight}>{content}</InheritedFontWeight.Provider>
    </NativeText>
  );
}

export const LocalizedTextInput = React.forwardRef<React.ElementRef<typeof NativeTextInput>, TextInputProps>(function LocalizedTextInput({ style, ...props }, ref) {
  const { language, isRTL, fontsReady, t } = useLanguage();
  const placeholder = props.placeholder ? t(props.placeholder) : undefined;
  const fontStyle = localizedFontStyle(language, fontsReady, StyleSheet.flatten(style)?.fontWeight,
    [props.value, props.defaultValue, placeholder].some(containsSoraniScript));
  return (
    <NativeTextInput
      ref={ref}
      {...props}
      placeholder={placeholder}
      accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
      accessibilityHint={props.accessibilityHint ? t(props.accessibilityHint) : undefined}
      style={[isRTL && { writingDirection: "auto", textAlign: "right" }, style, fontStyle]}
    />
  );
});

function useLocalizedAccessibility<T extends { accessibilityLabel?: string; accessibilityHint?: string; "aria-label"?: string }>(props: T) {
  const { t } = useLanguage();
  return {
    ...props,
    accessibilityLabel: props.accessibilityLabel ? t(props.accessibilityLabel) : undefined,
    accessibilityHint: props.accessibilityHint ? t(props.accessibilityHint) : undefined,
    "aria-label": props["aria-label"] ? t(props["aria-label"]) : undefined,
  };
}

export const LocalizedTouchableOpacity = React.forwardRef<
  React.ElementRef<typeof NativeTouchableOpacity>,
  React.ComponentProps<typeof NativeTouchableOpacity>
>(function LocalizedTouchableOpacity(props, ref) {
  return <NativeTouchableOpacity ref={ref} {...useLocalizedAccessibility(props)} />;
});

// TouchableWithoutFeedback supports no refs (RN 0.88 types enforce it), so this
// wrapper forwards none either; no caller passes one.
export function LocalizedTouchableWithoutFeedback(
  props: React.ComponentProps<typeof NativeTouchableWithoutFeedback>,
) {
  return <NativeTouchableWithoutFeedback {...useLocalizedAccessibility(props)} />;
}

export const LocalizedPressable = React.forwardRef<
  React.ElementRef<typeof NativePressable>,
  React.ComponentProps<typeof NativePressable>
>(function LocalizedPressable(props, ref) {
  return <NativePressable ref={ref} {...useLocalizedAccessibility(props)} />;
});

export const LocalizedSwitch = React.forwardRef<
  React.ElementRef<typeof NativeSwitch>,
  React.ComponentProps<typeof NativeSwitch>
>(function LocalizedSwitch(props, ref) {
  return <NativeSwitch ref={ref} {...useLocalizedAccessibility(props)} />;
});

export const LocalizedActivityIndicator = React.forwardRef<
  React.ElementRef<typeof NativeActivityIndicator>,
  React.ComponentProps<typeof NativeActivityIndicator>
>(function LocalizedActivityIndicator(props, ref) {
  return <NativeActivityIndicator ref={ref} {...useLocalizedAccessibility(props)} />;
});

export const LocalizedImage = React.forwardRef<
  React.ElementRef<typeof NativeImage>,
  React.ComponentProps<typeof NativeImage>
>(function LocalizedImage(props, ref) {
  return <NativeImage ref={ref} {...useLocalizedAccessibility(props)} />;
});

export const LocalizedAlert = {
  alert(
    title: string,
    message?: string,
    buttons?: AlertButton[],
    options?: Parameters<typeof NativeAlert.alert>[3],
  ) {
    const localizedButtons = buttons?.map((button) => ({
      ...button,
      text: button.text ? translateTextNode(button.text) : button.text,
    }));
    NativeAlert.alert(
      translateTextNode(title),
      message ? translateTextNode(message) : undefined,
      localizedButtons,
      options,
    );
  },
};
