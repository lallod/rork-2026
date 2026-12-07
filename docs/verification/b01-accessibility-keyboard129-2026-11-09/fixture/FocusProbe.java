package com.kurdlove.qa.accessibilityobserve;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONArray;
import org.json.JSONObject;

public class FocusProbe extends Instrumentation {
  private Bundle arguments;
  private UiAutomation automation;
  private final JSONArray events = new JSONArray();

  @Override public void onCreate(Bundle value) { super.onCreate(value); arguments = value; start(); }
  private String text(CharSequence value) { return value == null ? "" : value.toString(); }
  private JSONObject node(AccessibilityNodeInfo value) throws Exception {
    JSONObject result = new JSONObject();
    if (value == null) return result.put("present", false);
    Rect bounds = new Rect(); value.getBoundsInScreen(bounds);
    return result.put("present", true).put("package", text(value.getPackageName()))
      .put("id", value.getViewIdResourceName()).put("class", text(value.getClassName()))
      .put("text", value.isPassword() ? "[redacted]" : text(value.getText()))
      .put("label", text(value.getContentDescription())).put("bounds", bounds.toShortString())
      .put("accessibilityFocused", value.isAccessibilityFocused()).put("inputFocused", value.isFocused())
      .put("enabled", value.isEnabled()).put("clickable", value.isClickable()).put("visible", value.isVisibleToUser());
  }
  private boolean allowed(AccessibilityNodeInfo root) {
    String pkg = text(root.getPackageName());
    return pkg.equals("com.kurdlove.app") || pkg.equals("com.google.android.marvin.talkback");
  }
  private void walk(AccessibilityNodeInfo value, JSONArray result) throws Exception {
    if (value == null || result.length() >= 300) return;
    if (value.isVisibleToUser()) result.put(node(value));
    for (int i = 0; i < value.getChildCount() && result.length() < 300; i++) {
      AccessibilityNodeInfo child = value.getChild(i);
      if (child != null) { walk(child, result); child.recycle(); }
    }
  }
  private JSONObject snapshot() throws Exception {
    AccessibilityNodeInfo root = automation.getRootInActiveWindow();
    JSONObject result = new JSONObject().put("uptimeMs", SystemClock.uptimeMillis()).put("rootPresent", root != null);
    if (root == null) return result;
    if (!allowed(root)) return result.put("unexpectedPackage", text(root.getPackageName()));
    JSONArray nodes = new JSONArray(); walk(root, nodes);
    AccessibilityNodeInfo focus = root.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY);
    result.put("focus", node(focus)).put("nodes", nodes);
    if (focus != null) focus.recycle(); root.recycle(); return result;
  }
  private void motion(long down, int action, float x, float y) {
    MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
    event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
    try { if (!automation.injectInputEvent(event, true)) throw new IllegalStateException("Input rejected"); }
    finally { event.recycle(); }
  }
  private void swipe(boolean forward) {
    long down = SystemClock.uptimeMillis();
    float from = forward ? 360 : 720, to = forward ? 720 : 360;
    motion(down, MotionEvent.ACTION_DOWN, from, 1200);
    for (int i = 1; i <= 12; i++) { SystemClock.sleep(20); motion(down, MotionEvent.ACTION_MOVE, from + (to-from)*i/12, 1200); }
    motion(down, MotionEvent.ACTION_UP, to, 1200);
  }
  private void key(long down, int action, int code, int meta) {
    KeyEvent event = new KeyEvent(down, SystemClock.uptimeMillis(), action, code, 0,
      meta, -1, 0, KeyEvent.FLAG_FROM_SYSTEM, InputDevice.SOURCE_KEYBOARD);
    if (!automation.injectInputEvent(event, true)) throw new IllegalStateException("Key rejected");
  }
  private void shortcut(int code) {
    long down = SystemClock.uptimeMillis();
    int alt = KeyEvent.META_ALT_ON | KeyEvent.META_ALT_LEFT_ON;
    key(down, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ALT_LEFT, alt);
    try {
      key(down, KeyEvent.ACTION_DOWN, code, alt);
      key(down, KeyEvent.ACTION_UP, code, alt);
    } finally { key(down, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ALT_LEFT, 0); }
  }
  @Override public void onStart() {
    JSONObject result = new JSONObject();
    try {
      String mode = arguments.getString("mode", "snapshot");
      if (!mode.equals("snapshot") && !mode.equals("keyboard") && !mode.equals("activate")) throw new IllegalArgumentException("Unsupported mode");
      automation = getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
      AccessibilityServiceInfo info = automation.getServiceInfo();
      info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS | AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
      automation.setServiceInfo(info);
      automation.setOnAccessibilityEventListener(event -> {
        if (event.getEventType() != AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED) return;
        String pkg = text(event.getPackageName());
        if (!pkg.equals("com.kurdlove.app") && !pkg.equals("com.google.android.marvin.talkback")) return;
        synchronized(events) {
          if (events.length() >= 100) return;
          try { events.put(new JSONObject().put("time", event.getEventTime()).put("type", event.getEventType())
            .put("package", pkg).put("class", text(event.getClassName())).put("label", text(event.getContentDescription()))
            .put("text", event.isPassword() ? "[redacted]" : event.getText().toString())); }
          catch (Exception ignored) { }
        }
      });
      result.put("doNotSuppressServices", true).put("mode", mode)
        .put("enabledServices", Settings.Secure.getString(getContext().getContentResolver(), "enabled_accessibility_services"))
        .put("touchExploration", Settings.Secure.getString(getContext().getContentResolver(), "touch_exploration_enabled"));
      JSONObject before = snapshot(); result.put("before", before);
      if (mode.equals("keyboard")) {
        if (!before.optBoolean("rootPresent") || before.has("unexpectedPackage")) throw new IllegalStateException("Unexpected initial screen");
        if (!result.optString("enabledServices").contains("com.google.android.marvin.talkback")) throw new IllegalStateException("TalkBack not enabled");
        int count = Integer.parseInt(arguments.getString("count", "6"));
        if (count < 1 || count > 24) throw new IllegalArgumentException("Bounded key sequence required");
        String target = arguments.getString("target", "");
        if (!target.isEmpty() && !target.equals("auth-forgot-password") && !target.equals("auth-recovery-back")) throw new IllegalArgumentException("Unsupported target");
        JSONArray steps = new JSONArray();
        for (int i = 0; i < count; i++) {
          shortcut(KeyEvent.KEYCODE_DPAD_RIGHT);
          SystemClock.sleep(700);
          JSONObject step = snapshot(); steps.put(step);
          if (step.has("unexpectedPackage")) throw new IllegalStateException("Focus left allowed application");
          JSONObject focus = step.optJSONObject("focus");
          if (!target.isEmpty() && focus != null && target.equals(focus.optString("id"))) break;
        }
        result.put("steps", steps);
      }
      if (mode.equals("activate")) {
        String target = arguments.getString("target", "");
        if (!target.equals("auth-forgot-password") && !target.equals("auth-recovery-back")) throw new IllegalArgumentException("Only empty recovery navigation is allowed");
        JSONObject focus = before.optJSONObject("focus");
        if (focus == null || !target.equals(focus.optString("id")) || !focus.optBoolean("enabled") || !focus.optBoolean("accessibilityFocused")) throw new IllegalStateException("Expected TalkBack focus is absent");
        shortcut(KeyEvent.KEYCODE_ENTER);
        SystemClock.sleep(1200);
        result.put("activatedTarget", target);
      }
      result.put("after", snapshot()).put("focusEvents", events).put("status", "OBSERVED");
    } catch (Throwable error) {
      try { result.put("status", "INCOMPLETE").put("error", error.toString()); } catch (Exception ignored) { }
    } finally {
      if (automation != null) automation.setOnAccessibilityEventListener(null);
      Bundle output = new Bundle(); output.putString("observation", result.toString()); finish(-1, output);
    }
  }
}
