package com.kurdlove.qa.exportcleanup;

import android.app.Activity;
import android.app.Application;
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
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CleanupLifecycle extends Instrumentation {
  private static final long TTL = TimeUnit.HOURS.toMillis(24);
  private static final byte[] NEUTRAL = "{\"syntheticFixtureOnly\":true}\n".getBytes(StandardCharsets.UTF_8);
  private static final String SIGNAL = "com.kurdlove.qa.exportcleanup.COMMAND";
  private Bundle args;
  private File cache;
  private String nonce;
  private long threshold, seedWall, seedNano;
  private final List<Fixture> fixtures = new ArrayList<>();
  private final AtomicBoolean resumed = new AtomicBoolean(false);
  private static final class Fixture {
    File file; String label; long inode, deadline; boolean expire;
    JSONObject json() throws Exception {
      return new JSONObject().put("case", label).put("relativePath", file.getName()).put("inode", inode)
        .put("size", NEUTRAL.length).put("deadline", deadline).put("expectedExpired", expire);
    }
  }
  @Override public void onCreate(Bundle input) { super.onCreate(input); args = input; start(); }
  private void require(boolean condition, String message) { if (!condition) throw new IllegalStateException(message); }
  private void target() throws Exception {
    Context context = getTargetContext();
    require("com.kurdlove.app".equals(context.getPackageName()) && context.getApplicationInfo().uid == 10217, "Unexpected app");
    cache = context.getCacheDir().getCanonicalFile();
    require(cache.isDirectory() && Os.stat(cache.getPath()).st_uid == 10217, "Unexpected cache");
    nonce = args.getString("nonce", "");
    require(nonce.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"), "Invalid nonce");
  }
  private String hash(String value) throws Exception {
    StringBuilder out = new StringBuilder();
    for (byte b : MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))) out.append(String.format("%02x", b & 255));
    return out.toString();
  }
  private JSONArray existingExports() throws Exception {
    String[] names = cache.list(); require(names != null, "Cache unavailable"); Arrays.sort(names);
    JSONArray out = new JSONArray(); long now = System.currentTimeMillis();
    for (String name : names) {
      if (name.contains(nonce) || !name.matches("(?i)^(?:[0-9]{13}-)?(?:[a-f0-9-]{36}-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-[0-9-]{10}\\.json$")) continue;
      StructStat stat = Os.lstat(new File(cache, name).getPath());
      require(OsConstants.S_ISREG(stat.st_mode) && stat.st_uid == 10217, "Unexpected existing export type");
      require(name.matches("^[0-9]{13}-.*"), "Legacy existing export requires separate handling");
      long created = Long.parseLong(name.substring(0, 13));
      require(created <= now + 60000 && now - created < TTL - TimeUnit.MINUTES.toMillis(10), "Existing export too close to expiry");
      out.put(new JSONObject().put("nameSha256", hash(name)).put("inode", stat.st_ino).put("size", stat.st_size)
        .put("mode", stat.st_mode & 07777).put("mtime", stat.st_mtime).put("ctime", stat.st_ctime));
    }
    require(out.length() <= 20, "Unexpected existing export count"); return out;
  }
  private void emit(String name, JSONObject value) { Bundle data = new Bundle(); data.putString(name, value.toString()); sendStatus(1, data); }
  private JSONObject inventory() throws Exception {
    JSONArray rows = new JSONArray(); for (Fixture f : fixtures) rows.put(f.json());
    return new JSONObject().put("nonce", nonce).put("fixtures", rows).put("syntheticOnly", true);
  }
  private void seed() throws Exception {
    seedWall = System.currentTimeMillis(); seedNano = System.nanoTime(); threshold = seedWall + 90000;
    SimpleDateFormat date = new SimpleDateFormat("yyyy-MM-dd", Locale.US); date.setTimeZone(TimeZone.getTimeZone("UTC"));
    for (String kind : new String[] {"personal-data", "draft-text", "draft-recovery", "message-recovery"}) {
      for (boolean expires : new boolean[] {true, false}) {
        long deadline = threshold + (expires ? 0 : TimeUnit.MINUTES.toMillis(10));
        File file = new File(cache, (deadline - TTL) + "-" + nonce + "-kurdlove-" + kind + "-" + date.format(new java.util.Date(seedWall)) + ".json");
        require(file.getCanonicalFile().getParentFile().equals(cache) && !file.exists(), "Fixture collision");
        require(file.createNewFile(), "Create failed");
        Fixture f = new Fixture(); f.file = file; f.label = (expires ? "threshold-" : "later-") + kind;
        f.inode = Os.lstat(file.getPath()).st_ino; f.deadline = deadline; f.expire = expires; fixtures.add(f);
        try (FileOutputStream stream = new FileOutputStream(file, false)) { stream.write(NEUTRAL); }
      }
    }
  }
  private JSONArray snapshot(boolean after) throws Exception {
    JSONArray rows = new JSONArray();
    for (Fixture f : fixtures) {
      boolean exists = f.file.exists(), unchanged = false;
      if (exists) { StructStat stat = Os.lstat(f.file.getPath()); unchanged = stat.st_uid == 10217 && stat.st_ino == f.inode && stat.st_size == NEUTRAL.length && OsConstants.S_ISREG(stat.st_mode); }
      rows.put(f.json().put("exists", exists).put("identityAndSizeUnchanged", unchanged).put("observedAt", System.currentTimeMillis())
        .put("passed", after && f.expire ? !exists : exists && unchanged));
    }
    return rows;
  }
  private boolean allPassed(JSONArray rows) throws Exception {
    require(rows.length() == 8, "Wrong fixture count");
    for (int i = 0; i < rows.length(); i++) if (!rows.getJSONObject(i).getBoolean("passed")) return false;
    return true;
  }
  private void clockConsistent() {
    long wall = System.currentTimeMillis() - seedWall, monotonic = (System.nanoTime() - seedNano) / 1000000;
    require(Math.abs(wall - monotonic) < 500, "Wall clock shifted");
  }
  private void expect(LinkedBlockingQueue<String> commands, String value) throws Exception { require(value.equals(commands.poll(60, TimeUnit.SECONDS)), "Command timeout: " + value); }
  private JSONObject clean() throws Exception {
    int gone = 0, removed = 0;
    for (Fixture f : fixtures) {
      if (!f.file.exists()) { gone++; continue; }
      StructStat stat = Os.lstat(f.file.getPath());
      require(f.file.getCanonicalFile().getParentFile().equals(cache) && f.file.getName().contains(nonce)
        && stat.st_uid == 10217 && stat.st_ino == f.inode && stat.st_size == NEUTRAL.length && OsConstants.S_ISREG(stat.st_mode), "Refuse to remove changed fixture");
      require(f.file.delete(), "Fixture cleanup failed"); removed++;
    }
    for (Fixture f : fixtures) require(!f.file.exists(), "Fixture remains");
    return new JSONObject().put("alreadyAbsent", gone).put("filesRemoved", removed).put("testFixturesRemaining", 0);
  }
  private void recover() throws Exception {
    JSONObject stored = new JSONObject(new String(android.util.Base64.decode(args.getString("inventory", ""), android.util.Base64.NO_WRAP), StandardCharsets.UTF_8));
    require(nonce.equals(stored.getString("nonce")), "Recovery nonce mismatch"); JSONArray rows = stored.getJSONArray("fixtures"); require(rows.length() <= 8, "Invalid recovery count");
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.getJSONObject(i); String relative = row.getString("relativePath");
      require(!relative.contains("/") && !relative.contains("\\") && relative.contains(nonce) && !relative.contains(".."), "Invalid fixture path");
      require(row.getLong("size") == NEUTRAL.length, "Invalid fixture size");
      Fixture f = new Fixture(); f.file = new File(cache, relative); f.label = row.getString("case"); f.inode = row.getLong("inode");
      f.deadline = row.getLong("deadline"); f.expire = row.getBoolean("expectedExpired"); fixtures.add(f);
    }
  }
  @Override public void onStart() {
    JSONObject report = new JSONObject(); BroadcastReceiver receiver = null; Application app = null;
    Application.ActivityLifecycleCallbacks callbacks = null; int mode = -1; String existingBefore = null;
    try {
      target(); mode = Os.stat(cache.getPath()).st_mode & 07777;
      existingBefore = existingExports().toString(); report.put("existingBefore", new JSONArray(existingBefore));
      if ("recover".equals(args.getString("mode"))) { recover(); report.put("status", "RECOVERY"); }
      else {
        app = (Application) getTargetContext().getApplicationContext();
        callbacks = new Application.ActivityLifecycleCallbacks() {
          public void onActivityCreated(Activity a, Bundle b) {} public void onActivityStarted(Activity a) {}
          public void onActivityResumed(Activity a) { resumed.set(true); } public void onActivityPaused(Activity a) { resumed.set(false); }
          public void onActivityStopped(Activity a) {} public void onActivitySaveInstanceState(Activity a, Bundle b) {} public void onActivityDestroyed(Activity a) {}
        }; app.registerActivityLifecycleCallbacks(callbacks);
        final LinkedBlockingQueue<String> commands = new LinkedBlockingQueue<>();
        receiver = new BroadcastReceiver() { public void onReceive(Context c, Intent i) {
          if (SIGNAL.equals(i.getAction()) && nonce.equals(i.getStringExtra("nonce"))) commands.offer(i.getStringExtra("command"));
        }};
        getTargetContext().registerReceiver(receiver, new IntentFilter(SIGNAL), Context.RECEIVER_EXPORTED);
        startActivitySync(new Intent().setClassName("com.kurdlove.app", "com.kurdlove.app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(3000); require(resumed.get(), "App not resumed");
        JSONObject ready = new JSONObject().put("processId", android.os.Process.myPid()).put("status", "READY"); report.put("appReady", ready); emit("appReady", ready);
        expect(commands, "seed"); require(!resumed.get(), "Seed requires ordinary background state"); seed(); emit("fixtureInventory", inventory());
        JSONObject seeded = new JSONObject().put("thresholdAt", threshold).put("seedAt", seedWall).put("rows", snapshot(false));
        require(allPassed(seeded.getJSONArray("rows")), "Fixtures not established"); report.put("seed", seeded); emit("seedReady", seeded);
        expect(commands, "before"); require(resumed.get(), "Before check requires ordinary foreground return");
        JSONArray beforeSamples = new JSONArray();
        for (int i = 0; i < 15; i++) {
          clockConsistent(); require(System.currentTimeMillis() < threshold - 5000, "Before check too late");
          JSONArray rows = snapshot(false); require(allPassed(rows), "Early removal before threshold");
          beforeSamples.put(new JSONObject().put("at", System.currentTimeMillis()).put("allEightPresent", true)); Thread.sleep(200);
        }
        JSONObject before = new JSONObject().put("status", "PASS").put("samples", beforeSamples).put("rows", snapshot(false)).put("activityResumed", resumed.get());
        report.put("before", before); emit("beforeComplete", before);
        expect(commands, "cross"); require(!resumed.get(), "Crossing requires background state");
        while (System.currentTimeMillis() < threshold + 1000) {
          clockConsistent(); require(!resumed.get() && allPassed(snapshot(false)), "Background control changed"); Thread.sleep(100);
        }
        JSONObject crossed = new JSONObject().put("at", System.currentTimeMillis()).put("thresholdAt", threshold).put("allEightPresent", allPassed(snapshot(false))).put("activityPaused", !resumed.get());
        report.put("crossed", crossed); emit("thresholdCrossed", crossed);
        long limit = System.nanoTime() + TimeUnit.SECONDS.toNanos(45); JSONArray rows = snapshot(true);
        long lastAllPresent = crossed.getLong("at"), firstMissing = 0;
        do {
          clockConsistent(); rows = snapshot(true); boolean allPresent = true;
          for (int i = 0; i < rows.length(); i++) if (!rows.getJSONObject(i).getBoolean("exists")) allPresent = false;
          if (allPresent) lastAllPresent = System.currentTimeMillis(); else if (firstMissing == 0) firstMissing = System.currentTimeMillis();
          if (allPassed(rows)) break; Thread.sleep(100);
        } while (System.nanoTime() < limit);
        require(resumed.get() && allPassed(rows), "Post-threshold cleanup incomplete"); require(firstMissing >= threshold, "Deleted before threshold");
        report.put("after", new JSONObject().put("status", "PASS").put("rows", rows).put("lastAllPresentAt", lastAllPresent).put("firstMissingAt", firstMissing)
          .put("completedAt", System.currentTimeMillis()).put("activityResumed", true).put("processId", android.os.Process.myPid()));
        report.put("status", "PASS_NATIVE_THRESHOLD_BEFORE_AND_AFTER");
      }
    } catch (Exception e) { try { report.put("status", "INCOMPLETE").put("errorType", e.getClass().getSimpleName()).put("error", e.getMessage()); } catch (Exception ignored) {} }
    finally {
      if (receiver != null) try { getTargetContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
      if (app != null && callbacks != null) app.unregisterActivityLifecycleCallbacks(callbacks);
      try {
        if (cache != null) {
          report.put("cleanup", clean()).put("fixtureInventory", inventory()).put("cacheModeUnchanged", (Os.stat(cache.getPath()).st_mode & 07777) == mode);
          JSONArray existingAfter = existingExports(); report.put("existingAfter", existingAfter).put("existingExportsMetadataUnchanged", existingAfter.toString().equals(existingBefore));
        }
      } catch (Exception e) { try { report.put("cleanupError", e.getClass().getSimpleName()); } catch (Exception ignored) {} }
      try { report.put("noMemberExportPayloadRead", true).put("deviceClockChanged", false).put("metadataTimestampsEdited", false); } catch (Exception ignored) {}
      Bundle result = new Bundle(); result.putString("cleanupResult", report.toString()); finish(Activity.RESULT_OK, result);
    }
  }
}
