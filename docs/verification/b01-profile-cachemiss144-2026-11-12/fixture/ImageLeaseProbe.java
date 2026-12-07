package com.kurdlove.qa.imagecachemiss;

import android.app.Activity;
import android.app.Application;
import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import java.lang.reflect.Field;
import java.io.File;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;

public final class ImageLeaseProbe extends Instrumentation {
  private volatile Activity activity;
  private volatile boolean released;
  private volatile boolean armed;
  private volatile boolean clearRequested;
  private boolean cachesCleared;
  private String nonce;
  private String expectedPathHash;
  private JSONObject initial;
  private JSONObject expired;
  private JSONObject renewed;
  private JSONObject cacheClearResult;
  private JSONObject cacheMissResult;
  private String failure;

  @Override public void onCreate(Bundle arguments) {
    super.onCreate(arguments);
    nonce = arguments.getString("nonce", "");
    expectedPathHash = arguments.getString("pathHash", "");
    start();
  }

  private static String hash(String value) throws Exception {
    byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes("UTF-8"));
    StringBuilder result = new StringBuilder();
    for (byte b : bytes) result.append(String.format("%02x", b & 255));
    return result.toString();
  }

  private void emit(String key, JSONObject value) {
    Bundle bundle = new Bundle();
    bundle.putString(key, value.toString());
    sendStatus(0, bundle);
  }

  private boolean hasDrawable(View view) {
    if (view instanceof ImageView && ((ImageView) view).getDrawable() != null) return true;
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) if (hasDrawable(group.getChildAt(i))) return true;
    }
    return false;
  }

  private JSONArray requestStates(View view) throws Exception {
    JSONArray states = new JSONArray();
    for (String name : new String[] { "firstTarget", "secondTarget" }) {
      Field targetField = view.getClass().getDeclaredField(name);
      targetField.setAccessible(true);
      Object target = targetField.get(view);
      Object request = target.getClass().getMethod("getRequest").invoke(target);
      if (request == null) continue;
      try {
        Field status = request.getClass().getDeclaredField("status");
        status.setAccessible(true);
        states.put(String.valueOf(status.get(request)));
      } catch (NoSuchFieldException ignored) { states.put("UNOBSERVED_REQUEST_STATUS"); }
    }
    return states;
  }

  private int diskEntries() {
    File directory = new File(getTargetContext().getCacheDir(), "image_manager_disk_cache");
    File[] files = directory.listFiles();
    if (files == null) return 0;
    int count = 0;
    for (File file : files) if (file.isFile() && !file.getName().startsWith("journal")) count++;
    return count;
  }

  private void clearImageCaches() throws Exception {
    if (initial == null || expired == null) throw new IllegalStateException("ExpiryNotObserved");
    JSONArray before = sample();
    for (int i = 0; i < before.length(); i++) {
      JSONObject item = before.getJSONObject(i);
      if (item.getBoolean("shown") && item.getInt("viewIdentity") == initial.getInt("viewIdentity")) throw new IllegalStateException("OriginalEditorStillVisible");
    }
    Class<?> glideClass = Class.forName("com.bumptech.glide.Glide");
    Object glide = glideClass.getMethod("get", Context.class).invoke(null, getTargetContext());
    int entriesBefore = diskEntries();
    glideClass.getMethod("clearDiskCache").invoke(glide);
    runOnMainSync(() -> {
      try { glideClass.getMethod("clearMemory").invoke(glide); }
      catch (Exception error) { failure = error.getClass().getSimpleName(); }
    });
    if (failure != null) throw new IllegalStateException("ImageCacheClearFailed");
    cachesCleared = true;
    cacheClearResult = new JSONObject().put("at", System.currentTimeMillis()).put("pid", Process.myPid())
      .put("imageDiskEntriesBefore", entriesBefore).put("imageDiskEntriesAfter", diskEntries())
      .put("glideDiskAndMemoryCleared", true).put("applicationDataOrExportCacheCleared", false);
    emit("imageCachesCleared", cacheClearResult);
  }

  private void collect(View view, JSONArray found) throws Exception {
    if (view.getClass().getName().equals("expo.modules.image.ExpoImageViewWrapper")) {
      Field field = view.getClass().getDeclaredField("sources");
      field.setAccessible(true);
      Object sources = field.get(view);
      if (sources instanceof Iterable) for (Object source : (Iterable<?>) sources) {
        if (!source.getClass().getName().equals("expo.modules.image.records.SourceMap")) continue;
        Object value = source.getClass().getMethod("getUri").invoke(source);
        if (!(value instanceof String)) continue;
        String raw = (String) value;
        Uri uri = Uri.parse(raw);
        if (!"https".equals(uri.getScheme()) || !"jajzwkfwuoxkvisvznet.supabase.co".equals(uri.getHost())) continue;
        if (!expectedPathHash.equals(hash(uri.getPath()))) continue;
        String token = uri.getQueryParameter("token");
        if (token == null) continue;
        String[] parts = token.split("\\.");
        if (parts.length != 3) continue;
        JSONObject claims = new JSONObject(new String(Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), "UTF-8"));
        found.put(new JSONObject().put("urlSha256", hash(raw)).put("pathSha256", expectedPathHash)
          .put("issuedAt", claims.optLong("iat", 0) * 1000L).put("expiresAt", claims.getLong("exp") * 1000L)
          .put("observedAt", System.currentTimeMillis()).put("elapsedRealtime", SystemClock.elapsedRealtime())
          .put("pid", Process.myPid()).put("drawablePresent", hasDrawable(view))
          .put("viewIdentity", System.identityHashCode(view)).put("requestStates", requestStates(view))
          .put("shown", view.isShown()).put("width", view.getWidth()).put("height", view.getHeight()));
      }
    }
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) collect(group.getChildAt(i), found);
    }
  }

  private JSONArray sample() {
    final JSONArray found = new JSONArray();
    runOnMainSync(() -> {
      try {
        Activity current = activity;
        if (current != null) collect(current.getWindow().getDecorView(), found);
      } catch (Exception error) { failure = error.getClass().getSimpleName(); }
    });
    return found;
  }

  @Override public void onStart() {
    Application app = (Application) getTargetContext().getApplicationContext();
    Application.ActivityLifecycleCallbacks lifecycle = new Application.ActivityLifecycleCallbacks() {
      public void onActivityResumed(Activity value) { activity = value; }
      public void onActivityCreated(Activity value, Bundle state) { activity = value; }
      public void onActivityStarted(Activity value) {}
      public void onActivityPaused(Activity value) {}
      public void onActivityStopped(Activity value) {}
      public void onActivitySaveInstanceState(Activity value, Bundle state) {}
      public void onActivityDestroyed(Activity value) { if (activity == value) activity = null; }
    };
    BroadcastReceiver receiver = new BroadcastReceiver() {
      @Override public void onReceive(Context context, Intent intent) {
        if (!nonce.equals(intent.getStringExtra("nonce"))) return;
        String mode = intent.getStringExtra("mode");
        if ("arm".equals(mode)) armed = true;
        else if ("clear".equals(mode)) clearRequested = true;
        else if ("finish".equals(mode)) released = true;
      }
    };
    long started = SystemClock.elapsedRealtime();
    try {
      if (Process.myUid() != 10217 || !expectedPathHash.matches("[0-9a-f]{64}") || nonce.length() < 30) throw new IllegalStateException();
      app.registerActivityLifecycleCallbacks(lifecycle);
      getTargetContext().registerReceiver(receiver, new IntentFilter("com.kurdlove.qa.imagecachemiss.CONTROL"), Context.RECEIVER_EXPORTED);
      emit("probeReady", new JSONObject().put("imageCacheOnly", true).put("pid", Process.myPid()).put("targetUid", Process.myUid()));
      while (!released && failure == null && SystemClock.elapsedRealtime() - started < 510000L) {
        if (clearRequested && !cachesCleared) clearImageCaches();
        JSONArray samples = sample();
        long now = System.currentTimeMillis();
        for (int i = 0; i < samples.length(); i++) {
          JSONObject item = samples.getJSONObject(i);
          if (!item.getBoolean("shown")) continue;
          if (initial == null && armed && item.getBoolean("drawablePresent")) {
            long remaining = item.getLong("expiresAt") - now;
            if (remaining <= 0 || remaining > 360000L) throw new IllegalStateException("UnexpectedLeaseBoundary");
            initial = item;
            emit("initialSample", item);
          }
          if (initial != null && expired == null && now > initial.getLong("expiresAt") + 2000L) {
            expired = item;
            emit("expiryReached", item);
          }
          if (expired != null && renewed == null && !initial.getString("urlSha256").equals(item.getString("urlSha256"))
              && item.getLong("expiresAt") > now && item.getLong("expiresAt") > initial.getLong("expiresAt")) {
            renewed = item;
            emit("renewedSample", item);
          }
          if (cachesCleared && cacheMissResult == null && item.getInt("viewIdentity") != initial.getInt("viewIdentity")
              && item.getInt("width") == initial.getInt("width") && item.getInt("height") == initial.getInt("height")) {
            String states = item.getJSONArray("requestStates").toString();
            if (states.contains("FAILED") || states.contains("COMPLETE")) {
              cacheMissResult = item;
              emit("cacheMissObserved", item);
            }
          }
        }
        if (initial == null && SystemClock.elapsedRealtime() - started > 90000L) failure = "NoMatchingNativeImageWithin90Seconds";
        SystemClock.sleep(1000);
      }
      if (!released && failure == null) failure = "WatchdogExpired";
    } catch (Exception error) { failure = error.getClass().getSimpleName(); }
    finally {
      app.unregisterActivityLifecycleCallbacks(lifecycle);
      try { getTargetContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
    }
    Bundle result = new Bundle();
    try {
      result.putString("metadata", new JSONObject().put("initial", initial).put("expired", expired).put("renewed", renewed)
        .put("cacheClear", cacheClearResult).put("cacheMiss", cacheMissResult)
        .put("failure", failure == null ? JSONObject.NULL : failure).put("released", released)
        .put("sameProcessDuringObservation", initial != null && renewed != null && initial.getInt("pid") == renewed.getInt("pid"))
        .put("elapsedMillis", SystemClock.elapsedRealtime() - started).put("rawUrlsOrTokensRecorded", false)
        .put("imageCacheCleared", cachesCleared).put("accountDataOrExportCacheChanged", false).put("networkRequestsByProbe", false).toString());
    } catch (Exception error) { result.putString("metadata", "{\"failure\":\"ResultEncodingFailed\"}"); }
    finish(Activity.RESULT_OK, result);
  }
}
