package com.kurdlove.qa.exportcleanup;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CleanupLifecycle extends Instrumentation {
  private Bundle args;
  private File cache;
  private String nonce;
  private final List<Fixture> fixtures = new ArrayList<>();
  private static final byte[] NEUTRAL = "{\"syntheticFixtureOnly\":true}\n".getBytes(StandardCharsets.UTF_8);
  private static final String SIGNAL = "com.kurdlove.qa.exportcleanup.COMMAND";
  private static final class Fixture {
    File file; String name, phase; long inode, size; boolean directory, expire;
    JSONObject json(File root) throws Exception {
      JSONObject o = new JSONObject(); o.put("case", name); o.put("phase", phase);
      o.put("relativePath", file.getPath().substring(root.getPath().length() + 1));
      o.put("inode", inode); o.put("size", size); o.put("directory", directory); o.put("expectedExpired", expire); return o;
    }
  }
  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); args = arguments; start(); }
  private void target() throws Exception {
    Context context = getTargetContext();
    if (!"com.kurdlove.app".equals(context.getPackageName()) || context.getApplicationInfo().uid != 10217)
      throw new IllegalStateException("Unexpected app");
    cache = context.getCacheDir().getCanonicalFile();
    if (!cache.isDirectory() || Os.stat(cache.getPath()).st_uid != 10217) throw new IllegalStateException("Unexpected cache");
    nonce = args.getString("nonce", "");
    if (!nonce.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
      throw new IllegalArgumentException("Invalid test nonce");
  }
  private int exportCount() {
    String[] names = cache.list(); if (names == null) throw new IllegalStateException("Unreadable cache");
    int count = 0;
    for (String name : names) if (name.matches("(?i)^(?:[0-9]{13}-)?(?:[a-f0-9-]{36}-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-[0-9-]{10}\\.json$")) count++;
    return count;
  }
  private void emit(String key, JSONObject value) { Bundle b = new Bundle(); b.putString(key, value.toString()); sendStatus(1, b); }
  private JSONObject inventory() throws Exception {
    JSONArray rows = new JSONArray(); for (Fixture f : fixtures) rows.put(f.json(cache));
    return new JSONObject().put("nonce", nonce).put("fixtures", rows).put("syntheticOnly", true);
  }
  private Fixture create(String phase, String label, File file, boolean directory, boolean expire) throws Exception {
    File canonical = file.getCanonicalFile();
    if (!canonical.getPath().startsWith(cache.getPath() + File.separator) || !canonical.getPath().contains(nonce))
      throw new IllegalStateException("Fixture escaped scope");
    if (canonical.exists()) throw new IllegalStateException("Refuse to overwrite existing file");
    boolean made = directory ? canonical.mkdir() : canonical.createNewFile();
    if (!made) throw new IllegalStateException("Fixture creation failed");
    Fixture f = new Fixture(); f.file = canonical; f.name = label; f.phase = phase; f.directory = directory; f.expire = expire;
    f.inode = Os.lstat(canonical.getPath()).st_ino; fixtures.add(f);
    if (!directory) try (FileOutputStream out = new FileOutputStream(canonical, false)) { out.write(NEUTRAL); }
    f.size = directory ? 0 : NEUTRAL.length;
    return f;
  }
  private String filename(long timestamp, String kind, String date) { return timestamp + "-" + nonce + "-kurdlove-" + kind + "-" + date + ".json"; }
  private JSONObject seed(String phase) throws Exception {
    long now = System.currentTimeMillis(), old = now - TimeUnit.HOURS.toMillis(26);
    SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.US); format.setTimeZone(TimeZone.getTimeZone("UTC"));
    String date = format.format(new java.util.Date(now));
    for (String kind : new String[] {"personal-data", "draft-text", "draft-recovery", "message-recovery"}) {
      create(phase, "expired-" + kind, new File(cache, filename(old, kind, date)), false, true);
      create(phase, "fresh-" + kind, new File(cache, filename(now, kind, date)), false, false);
    }
    create(phase, "future-timestamp", new File(cache, filename(now + TimeUnit.HOURS.toMillis(1), "personal-data", date)), false, false);
    // Each phase has a unique neutral legacy filename, while retaining the app-owned naming form.
    String legacyDate = phase.equals("cold") ? "2001-01-01" : "2001-01-02";
    create(phase, "legacy-fresh-metadata", new File(cache, nonce + "-kurdlove-personal-data-" + legacyDate + ".json"), false, false);
    create(phase, "wrong-extension", new File(cache, filename(old, "personal-data", date) + ".bak"), false, false);
    create(phase, "unrelated-json", new File(cache, "qa-" + nonce + "-" + phase + "-unrelated.json"), false, false);
    Fixture nested = create(phase, "nested-directory", new File(cache, "qa-" + nonce + "-" + phase + "-nested"), true, false);
    create(phase, "nested-expired-name", new File(nested.file, filename(old, "personal-data", date)), false, false);
    Fixture named = create(phase, "directory-with-export-name", new File(cache, filename(old - 1000, "personal-data", date)), true, false);
    create(phase, "child-of-named-directory", new File(named.file, "neutral-" + nonce + ".txt"), false, false);
    return new JSONObject().put("phase", phase).put("createdAt", now).put("rows", snapshot(phase, false));
  }
  private JSONArray snapshot(String phase, boolean evaluate) throws Exception {
    JSONArray rows = new JSONArray();
    for (Fixture f : fixtures) if (phase.equals(f.phase)) {
      boolean exists = f.file.exists(), identity = false;
      if (exists) {
        StructStat stat = Os.lstat(f.file.getPath());
        identity = stat.st_uid == 10217 && stat.st_ino == f.inode
          && (f.directory ? OsConstants.S_ISDIR(stat.st_mode) : OsConstants.S_ISREG(stat.st_mode) && stat.st_size == f.size);
      }
      JSONObject row = f.json(cache); row.put("exists", exists); row.put("identityAndSizeUnchanged", identity);
      row.put("passed", evaluate ? (f.expire ? !exists : exists && identity) : exists && identity); rows.put(row);
    }
    return rows;
  }
  private boolean allPassed(JSONArray rows) throws Exception {
    if (rows.length() != 16) throw new IllegalStateException("Fixture count changed");
    for (int i = 0; i < rows.length(); i++) if (!rows.getJSONObject(i).getBoolean("passed")) return false;
    return true;
  }
  private JSONObject waitCleanup(String phase) throws Exception {
    long started = System.nanoTime(), limit = started + TimeUnit.SECONDS.toNanos(45);
    JSONArray rows;
    do {
      rows = snapshot(phase, true);
      if (allPassed(rows)) return new JSONObject().put("phase", phase).put("status", "PASS").put("rows", rows).put("waitMs", (System.nanoTime() - started) / 1000000).put("processId", android.os.Process.myPid());
      Thread.sleep(200);
    } while (System.nanoTime() < limit);
    return new JSONObject().put("phase", phase).put("status", "INCOMPLETE").put("rows", rows);
  }
  private JSONObject clean() throws Exception {
    int alreadyGone = 0, filesRemoved = 0, dirsRemoved = 0;
    for (int i = fixtures.size() - 1; i >= 0; i--) {
      Fixture f = fixtures.get(i);
      if (!f.file.exists()) { alreadyGone++; continue; }
      StructStat stat = Os.lstat(f.file.getPath());
      if (stat.st_uid != 10217 || stat.st_ino != f.inode || !f.file.getCanonicalPath().startsWith(cache.getPath() + File.separator)
          || !f.file.getPath().contains(nonce) || (f.directory ? !OsConstants.S_ISDIR(stat.st_mode) : !OsConstants.S_ISREG(stat.st_mode) || stat.st_size != f.size))
        throw new IllegalStateException("Refuse to delete changed fixture");
      if (f.directory && f.file.list().length != 0) throw new IllegalStateException("Refuse to delete nonempty directory");
      if (!f.file.delete()) throw new IllegalStateException("Fixture cleanup failed");
      if (f.directory) dirsRemoved++; else filesRemoved++;
    }
    for (Fixture f : fixtures) if (f.file.exists()) throw new IllegalStateException("Fixture remains");
    return new JSONObject().put("status", "PASS").put("alreadyAbsent", alreadyGone).put("filesRemoved", filesRemoved)
      .put("directoriesRemoved", dirsRemoved).put("testFixturesRemaining", 0).put("postCleanupExportCount", exportCount());
  }
  private void loadRecovery() throws Exception {
    String json = new String(android.util.Base64.decode(args.getString("inventory", ""), android.util.Base64.NO_WRAP), StandardCharsets.UTF_8);
    JSONObject report = new JSONObject(json);
    if (!nonce.equals(report.getString("nonce"))) throw new IllegalStateException("Recovery nonce mismatch");
    JSONArray rows = report.getJSONArray("fixtures");
    if (rows.length() > 32) throw new IllegalStateException("Recovery inventory too large");
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.getJSONObject(i); String relative = row.getString("relativePath");
      if (relative.contains("..") || relative.startsWith("/") || !relative.contains(nonce)) throw new IllegalStateException("Invalid recovery path");
      Fixture f = new Fixture(); f.file = new File(cache, relative); f.name = row.getString("case"); f.phase = row.getString("phase");
      f.inode = row.getLong("inode"); f.size = row.getLong("size"); f.directory = row.getBoolean("directory"); f.expire = row.getBoolean("expectedExpired");
      fixtures.add(f);
    }
  }
  @Override public void onStart() {
    JSONObject report = new JSONObject(); BroadcastReceiver receiver = null; int originalMode = -1;
    android.app.Application app = null;
    android.app.Application.ActivityLifecycleCallbacks lifecycle = null;
    try {
      target(); originalMode = Os.stat(cache.getPath()).st_mode & 07777;
      report.put("targetUid", 10217).put("cacheMode", Integer.toOctalString(originalMode)).put("initialExportCount", exportCount());
      if ("recover".equals(args.getString("mode"))) { loadRecovery(); report.put("status", "RECOVERY"); }
      else {
        if (exportCount() != 0) throw new IllegalStateException("Existing export blocks synthetic test");
        final LinkedBlockingQueue<String> commands = new LinkedBlockingQueue<>();
        receiver = new BroadcastReceiver() {
          @Override public void onReceive(Context context, Intent intent) {
            if (SIGNAL.equals(intent.getAction()) && nonce.equals(intent.getStringExtra("nonce"))) commands.offer(intent.getStringExtra("command"));
          }
        };
        getTargetContext().registerReceiver(receiver, new IntentFilter(SIGNAL), Context.RECEIVER_EXPORTED);
        Activity displayed = startActivitySync(new Intent().setClassName("com.kurdlove.app", "com.kurdlove.app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        app = displayed.getApplication();
        final java.util.concurrent.atomic.AtomicBoolean resumed = new java.util.concurrent.atomic.AtomicBoolean(true);
        final java.util.concurrent.atomic.AtomicInteger resumes = new java.util.concurrent.atomic.AtomicInteger();
        final java.util.concurrent.atomic.AtomicInteger pauses = new java.util.concurrent.atomic.AtomicInteger();
        lifecycle = new android.app.Application.ActivityLifecycleCallbacks() {
          @Override public void onActivityResumed(Activity activity) { resumed.set(true); resumes.incrementAndGet(); }
          @Override public void onActivityPaused(Activity activity) { resumed.set(false); pauses.incrementAndGet(); }
          @Override public void onActivityCreated(Activity activity, Bundle state) {}
          @Override public void onActivityStarted(Activity activity) {}
          @Override public void onActivityStopped(Activity activity) {}
          @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
          @Override public void onActivityDestroyed(Activity activity) {}
        };
        app.registerActivityLifecycleCallbacks(lifecycle);
        Thread.sleep(3500);
        JSONObject ready = new JSONObject().put("status", "READY").put("processId", android.os.Process.myPid());
        report.put("appReady", ready); emit("appReady", ready);
        if (!"seed-background".equals(commands.poll(60, TimeUnit.SECONDS))) throw new IllegalStateException("Background signal timeout");
        if (resumed.get() || pauses.get() == 0) throw new IllegalStateException("Android activity did not pause");
        int beforeResumes = resumes.get();
        JSONObject seeded = seed("background"); emit("fixtureInventory", inventory());
        if (!allPassed(seeded.getJSONArray("rows"))) throw new IllegalStateException("Background fixtures not established");
        report.put("seed", seeded); emit("backgroundReady", seeded);
        long started = System.nanoTime(), deadline = started + TimeUnit.SECONDS.toNanos(315), nextSample = started;
        JSONArray samples = new JSONArray();
        while (System.nanoTime() < deadline) {
          if (resumed.get() || resumes.get() != beforeResumes) throw new IllegalStateException("Unexpected foreground return");
          JSONArray rows = snapshot("background", false);
          if (!allPassed(rows)) throw new IllegalStateException("Background fixture changed before return");
          if (System.nanoTime() >= nextSample) {
            JSONObject sample = new JSONObject().put("elapsedMs", (System.nanoTime() - started) / 1000000)
              .put("all16PresentUnchanged", true).put("activityPaused", true).put("resumeEventsDuringWait", 0);
            samples.put(sample); emit("backgroundProgress", sample); nextSample += TimeUnit.SECONDS.toNanos(30);
          }
          Thread.sleep(200);
        }
        JSONObject background = new JSONObject().put("status", "PASS").put("elapsedMs", (System.nanoTime() - started) / 1000000)
          .put("rows", snapshot("background", false)).put("samples", samples).put("processId", android.os.Process.myPid())
          .put("resumeEventsDuringWait", resumes.get() - beforeResumes).put("activityPaused", !resumed.get());
        report.put("background", background); emit("backgroundComplete", background);
        if (!"resume".equals(commands.poll(60, TimeUnit.SECONDS))) throw new IllegalStateException("Resume signal timeout");
        JSONObject returned = waitCleanup("background"); report.put("returned", returned);
        if (!"PASS".equals(returned.getString("status")) || !resumed.get() || resumes.get() <= beforeResumes)
          throw new IllegalStateException("Cleanup after foreground return incomplete");
        report.put("actualResumeObserved", true).put("status", "PASS_BACKGROUND_INTERVAL_AND_RETURN");
      }
    } catch (Exception error) {
      try { report.put("status", "INCOMPLETE").put("errorType", error.getClass().getSimpleName()).put("error", error.getMessage()); } catch (Exception ignored) {}
    } finally {
      if (app != null && lifecycle != null) app.unregisterActivityLifecycleCallbacks(lifecycle);
      if (receiver != null) try { getTargetContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
      try {
        if (cache != null) {
          report.put("cleanup", clean()); report.put("cacheModeUnchanged", (Os.stat(cache.getPath()).st_mode & 07777) == originalMode);
          report.put("fixtureInventory", inventory());
        }
      } catch (Exception error) { try { report.put("cleanupError", error.getClass().getSimpleName()); } catch (Exception ignored) {} }
      try { report.put("noMemberExportPayloadRead", true).put("deviceClockChanged", false).put("metadataTimestampsEdited", false); } catch (Exception ignored) {}
      Bundle result = new Bundle(); result.putString("cleanupResult", report.toString()); finish(Activity.RESULT_OK, result);
    }
  }
}
