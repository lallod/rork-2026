import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from "react-native";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

export function useCommentComposerScroll(scrollTo: (offset: number, animated: boolean) => void) {
  const reducedMotion = useReducedMotion();
  const offset = useRef(0);
  const focusedInput = useRef<TextInputInstance | null>(null);
  const frame = useRef<number | null>(null);
  const active = useRef(true);
  const [keyboardInset, setKeyboardInset] = useState(0);

  const reveal = useCallback(() => {
    if (Platform.OS === "web" || !active.current) return;
    const keyboard = Keyboard.metrics();
    if (Platform.OS === "android" && focusedInput.current?.isFocused() && keyboard) {
      // A last item needs scrollable space when edge-to-edge Android overlays the keyboard.
      const height = keyboard.height;
      if (Number.isFinite(height) && height > 0) setKeyboardInset(height);
    }
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    // Wait for the native keyboard resize before measuring the inline composer.
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const input = focusedInput.current;
      if (!input?.isFocused() || !Keyboard.metrics()) return;
      input.measureInWindow((_x, y, _width, height) => {
        const keyboard = Keyboard.metrics();
        if (!active.current || focusedInput.current !== input || !input.isFocused() || !keyboard) return;
        const overlap = y + height + 16 - keyboard.screenY;
        if (Number.isFinite(overlap) && overlap > 0) {
          scrollTo(Math.max(0, offset.current) + overlap, !reducedMotion);
        }
      });
    });
  }, [reducedMotion, scrollTo]);

  useEffect(() => {
    active.current = true;
    if (Platform.OS === "web") return;
    const show = Keyboard.addListener("keyboardDidShow", reveal);
    const change = Platform.OS === "ios" ? Keyboard.addListener("keyboardDidChangeFrame", reveal) : null;
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardInset(0);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    });
    return () => {
      active.current = false;
      show.remove();
      change?.remove();
      hide.remove();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [reveal]);

  const onComposerFocus = useCallback((input: TextInputInstance | null) => {
    if (!input?.isFocused()) return;
    focusedInput.current = input;
    reveal();
  }, [reveal]);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
  }, []);

  return { onComposerFocus, onScroll, onContentSizeChange: reveal, keyboardInset };
}
