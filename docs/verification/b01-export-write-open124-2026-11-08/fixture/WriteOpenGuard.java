package com.kurdlove.qa.exportwriteopen;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.os.FileObserver;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.security.MessageDigest;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class WriteOpenGuard extends Instrumentation {
  private static final String RELEASE = "com.kurdlove.qa.exportwriteopen.RESTORE";
  private static final String NAME = "^[0-9]{13}-[a-f0-9-]{36}-kurdlove-personal-data-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json$";
  private Bundle args;
  private final Object lock = new Object();
  private final JSONArray events = new JSONArray();
  private File target;
  private long inode;
  private int originalMode;
  private boolean changed, deleted, modified;
  private String observerError;
  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); args = arguments; start(); }
  private File cache() throws Exception {
    Context c = getTargetContext();
    if (!"com.kurdlove.app".equals(c.getPackageName()) || c.getApplicationInfo().uid != 10217)
      throw new IllegalStateException("Unexpected target");
    File dir = c.getCacheDir().getCanonicalFile();
    if (!dir.isDirectory() || Os.stat(dir.getPath()).st_uid != 10217) throw new IllegalStateException("Unexpected cache");
    return dir;
  }
  private String hash(String value) throws Exception {
    byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes("UTF-8"));
    StringBuilder out = new StringBuilder();
    for (byte b : digest) out.append(String.format("%02x", b & 255));
    return out.toString();
  }
  private int exports(File dir) {
    String[] names = dir.list(); if (names == null) throw new IllegalStateException("Cache inaccessible");
    int count = 0;
    for (String name : names) if (name.matches("(?i)^(?:[0-9]{13}-)?(?:[a-f0-9-]{36}-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-[0-9-]{10}\\.json$")) count++;
    return count;
  }
  private JSONObject mutation() throws Exception {
    JSONObject value = new JSONObject();
    value.put("fileNameSha256", hash(target.getName())); value.put("inode", inode);
    value.put("originalMode", Integer.toOctalString(originalMode));
    value.put("restrictedMode", Integer.toOctalString(originalMode & ~0222));
    return value;
  }
  private void observe(File dir, int rawEvent, String name) {
    if (name == null || !name.matches(NAME)) return;
    synchronized (lock) {
      try {
        int event = rawEvent & FileObserver.ALL_EVENTS;
        JSONObject item = new JSONObject(); item.put("event", event); item.put("elapsedNanos", System.nanoTime());
        events.put(item);
        if (target == null && (event & FileObserver.CREATE) != 0) {
          File file = new File(dir, name).getCanonicalFile();
          if (!dir.equals(file.getParentFile())) throw new IllegalStateException("Not a direct child");
          StructStat stat = Os.lstat(file.getPath());
          if (!OsConstants.S_ISREG(stat.st_mode) || stat.st_uid != 10217 || stat.st_size != 0)
            throw new IllegalStateException("Write already started or unexpected file");
          target = file; inode = stat.st_ino; originalMode = stat.st_mode & 07777;
          if ((originalMode & 0200) == 0) throw new IllegalStateException("Original file not writable");
          Os.chmod(file.getPath(), originalMode & ~0222); changed = true;
          StructStat restricted = Os.lstat(file.getPath());
          if (restricted.st_ino != inode || restricted.st_size != 0 || (restricted.st_mode & 0222) != 0)
            throw new IllegalStateException("Concurrent write or failed restriction");
          item.put("zeroBytesAtRestriction", true);
          Bundle status = new Bundle(); status.putString("guardMutation", mutation().toString()); sendStatus(2, status);
        }
        if (target != null && !target.getName().equals(name)) throw new IllegalStateException("Unexpected second export");
        if ((event & FileObserver.MODIFY) != 0) modified = true;
        if ((event & FileObserver.DELETE) != 0) deleted = true;
      } catch (Exception error) { observerError = error.getClass().getSimpleName(); }
    }
  }
  private JSONObject inspect(File dir) throws Exception {
    JSONObject report = new JSONObject(); report.put("status", "INSPECTED"); report.put("targetUid", 10217);
    report.put("cacheMode", Integer.toOctalString(Os.stat(dir.getPath()).st_mode & 07777));
    report.put("exportsBefore", exports(dir)); report.put("payloadRead", false); return report;
  }
  private JSONObject recover(File dir) throws Exception {
    String expectedHash = args.getString("fileHash", "");
    if (!expectedHash.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Missing recovery identity");
    int mode = Integer.parseInt(args.getString("originalMode", "0"), 8);
    long expectedInode = Long.parseLong(args.getString("inode", "0"));
    if ((mode & 0200) == 0 || (mode & ~07777) != 0 || expectedInode <= 0) throw new IllegalArgumentException("Invalid recovery");
    boolean found = false;
    for (String name : dir.list()) if (name.matches(NAME) && hash(name).equals(expectedHash)) {
      File file = new File(dir, name); StructStat s = Os.lstat(file.getPath());
      if (!OsConstants.S_ISREG(s.st_mode) || s.st_uid != 10217 || s.st_ino != expectedInode)
        throw new IllegalStateException("Recovery identity mismatch");
      if ((s.st_mode & 07777) != mode && (s.st_mode & 07777) != (mode & ~0222))
        throw new IllegalStateException("Unexpected recovery mode");
      Os.chmod(file.getPath(), mode); found = true;
    }
    JSONObject report = inspect(dir); report.put("status", "RECOVERED"); report.put("matchedFileRestored", found);
    report.put("restrictionRemaining", false); return report;
  }
  @Override public void onStart() {
    JSONObject report = new JSONObject(); FileObserver observer = null; BroadcastReceiver receiver = null;
    File dir = null; int cacheMode = -1;
    try {
      dir = cache(); report = inspect(dir); String mode = args.getString("mode", "inspect");
      if ("inspect".equals(mode)) { finishReport(report); return; }
      if ("restore".equals(mode)) { finishReport(recover(dir)); return; }
      if (!"guard".equals(mode) || exports(dir) != 0) throw new IllegalStateException("Invalid guard preconditions");
      final String nonce = args.getString("nonce", "");
      if (!nonce.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException("Invalid nonce");
      cacheMode = Os.stat(dir.getPath()).st_mode & 07777;
      startActivitySync(new Intent().setClassName("com.kurdlove.app", "com.kurdlove.app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      Thread.sleep(5000);
      if (exports(dir) != 0) throw new IllegalStateException("Existing export appeared");
      final CountDownLatch released = new CountDownLatch(1);
      receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
          if (RELEASE.equals(i.getAction()) && nonce.equals(i.getStringExtra("nonce"))) released.countDown();
        }
      };
      getTargetContext().registerReceiver(receiver, new IntentFilter(RELEASE), Context.RECEIVER_EXPORTED);
      final File watched = dir;
      observer = new FileObserver(dir, FileObserver.CREATE | FileObserver.MODIFY | FileObserver.OPEN | FileObserver.CLOSE_WRITE | FileObserver.DELETE) {
        @Override public void onEvent(int event, String name) { observe(watched, event, name); }
      };
      observer.startWatching();
      Bundle ready = new Bundle(); ready.putString("guardReady", "{\"watching\":true,\"noExistingExports\":true}"); sendStatus(1, ready);
      boolean requested = released.await(150, TimeUnit.SECONDS);
      report.put("releasedByController", requested); report.put("watchdogExpired", !requested);
      report.put("status", "GUARD_FINISHED");
    } catch (Exception error) {
      try { report.put("status", "GUARD_FAILED"); report.put("errorType", error.getClass().getSimpleName()); } catch (Exception ignored) {}
    } finally {
      if (observer != null) observer.stopWatching();
      if (receiver != null) try { getTargetContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
      synchronized (lock) {
        try {
          if (changed && target != null) {
            if (target.exists()) {
              StructStat stat = Os.lstat(target.getPath());
              if (stat.st_ino != inode || stat.st_uid != 10217 || !OsConstants.S_ISREG(stat.st_mode))
                throw new IllegalStateException("Cleanup identity changed");
              Os.chmod(target.getPath(), originalMode);
              report.put("remainingFileModeRestored", (Os.stat(target.getPath()).st_mode & 07777) == originalMode);
            } else { report.put("fileAbsentAfterAppCleanup", true); }
            report.put("mutation", mutation());
          }
          report.put("restrictionApplied", changed); report.put("deleteObserved", deleted); report.put("modifyObserved", modified);
          report.put("events", events); report.put("observerError", observerError == null ? JSONObject.NULL : observerError);
          report.put("payloadRead", false); report.put("probeDeletedExports", false);
          report.put("restrictionRemaining", changed && target.exists() && (Os.stat(target.getPath()).st_mode & 07777) != originalMode);
          if (dir != null && cacheMode != -1) {
            report.put("exportsAfter", exports(dir)); report.put("cacheModeUnchanged", (Os.stat(dir.getPath()).st_mode & 07777) == cacheMode);
          }
        } catch (Exception error) { try { report.put("cleanupError", error.getClass().getSimpleName()); } catch (Exception ignored) {} }
      }
    }
    finishReport(report);
  }
  private void finishReport(JSONObject report) {
    Bundle result = new Bundle(); result.putString("guardResult", report.toString()); finish(Activity.RESULT_OK, result);
  }
}
