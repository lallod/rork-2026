package com.kurdlove.qa.exportfileerror;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.system.Os;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public final class FileCreationGuard extends Instrumentation {
  private Bundle args;
  private static final String RELEASE = "com.kurdlove.qa.exportfileerror.RESTORE";
  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); args = arguments; start(); }
  private File cache() throws Exception {
    Context context = getTargetContext();
    if (!"com.kurdlove.app".equals(context.getPackageName()) || context.getApplicationInfo().uid != 10217)
      throw new IllegalStateException("Unexpected target");
    File dir = context.getCacheDir().getCanonicalFile();
    if (!dir.isDirectory() || Os.stat(dir.getPath()).st_uid != 10217)
      throw new IllegalStateException("Unexpected cache owner");
    return dir;
  }
  private int mode(File dir) throws Exception { return Os.stat(dir.getPath()).st_mode & 07777; }
  private int exports(File dir) {
    String[] names = dir.list(); if (names == null) throw new IllegalStateException("Cache inaccessible");
    int count = 0;
    for (String name : names) if (name.matches("(?i)^(?:[0-9]{13}-)?(?:[a-f0-9-]{36}-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-[0-9-]{10}\\.json$")) count++;
    return count;
  }
  private boolean writeControl(File dir, String nonce) throws Exception {
    File file = new File(dir, ".kurdlove-qa-exportguard-" + nonce);
    if (file.exists()) throw new IllegalStateException("Existing control file");
    try { return file.createNewFile(); }
    catch (IOException denied) { return false; }
    finally { if (file.exists() && (file.length() != 0 || !file.delete())) throw new IllegalStateException("Control cleanup failed"); }
  }
  private void finishJson(JSONObject value, boolean pass) {
    Bundle result = new Bundle(); result.putString("guardResult", value.toString()); finish(pass ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
  }
  @Override public void onStart() {
    JSONObject report = new JSONObject(); File dir = null; int original = -1; boolean changed = false;
    BroadcastReceiver receiver = null;
    try {
      dir = cache(); String action = args.getString("mode", "inspect");
      report.put("targetUid", 10217); report.put("cacheMode", Integer.toOctalString(mode(dir))); report.put("exportsBefore", exports(dir));
      if ("inspect".equals(action)) { report.put("status", "INSPECTED"); finishJson(report, true); return; }
      final String nonce = args.getString("nonce", "");
      if (!nonce.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException("Invalid nonce");
      original = Integer.parseInt(args.getString("originalMode", "0"), 8);
      if ((original & 0200) == 0 || (original & ~07777) != 0) throw new IllegalArgumentException("Invalid original mode");
      int restricted = original & ~0222;
      if ("restore".equals(action)) {
        if (mode(dir) != restricted && mode(dir) != original) throw new IllegalStateException("Unexpected mode during restore");
        Os.chmod(dir.getPath(), original);
        report.put("modeRestored", mode(dir) == original); report.put("writeControlRestored", writeControl(dir, nonce));
        report.put("status", "RECOVERED"); finishJson(report, true); return;
      }
      if (!"guard".equals(action) || mode(dir) != original || exports(dir) != 0)
        throw new IllegalStateException("Guard preconditions changed");
      startActivitySync(new Intent().setClassName("com.kurdlove.app", "com.kurdlove.app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      Thread.sleep(5000);
      if (mode(dir) != original || !writeControl(dir, nonce)) throw new IllegalStateException("Initial write control failed");
      final CountDownLatch released = new CountDownLatch(1);
      receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
          if (RELEASE.equals(intent.getAction()) && nonce.equals(intent.getStringExtra("nonce"))) released.countDown();
        }
      };
      getTargetContext().registerReceiver(receiver, new IntentFilter(RELEASE), Context.RECEIVER_EXPORTED);
      Os.chmod(dir.getPath(), restricted); changed = true;
      if (mode(dir) != restricted || writeControl(dir, nonce)) throw new IllegalStateException("File creation not blocked");
      report.put("nativeCreationDenied", true); report.put("restrictedMode", Integer.toOctalString(restricted));
      report.put("payloadRead", false); report.put("exportFilesDeleted", false);
      Bundle ready = new Bundle(); ready.putString("guardReady", report.toString()); sendStatus(1, ready);
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(150);
      boolean requested = false;
      while (System.nanoTime() < deadline) {
        if (mode(dir) != restricted) throw new IllegalStateException("Mode changed while guarded");
        if (released.await(100, TimeUnit.MILLISECONDS)) { requested = true; break; }
      }
      report.put("releasedByController", requested); report.put("watchdogExpired", !requested);
      report.put("exportsDuringGuard", exports(dir)); report.put("status", "GUARD_FINISHED");
    } catch (Exception error) {
      try { report.put("errorType", error.getClass().getSimpleName()); report.put("status", "GUARD_FAILED"); } catch (Exception ignored) {}
    } finally {
      if (receiver != null) try { getTargetContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
      if (changed && dir != null) {
        try {
          Os.chmod(dir.getPath(), original);
          report.put("modeRestored", mode(dir) == original);
          report.put("writeControlRestored", writeControl(dir, args.getString("nonce")));
          report.put("finalMode", Integer.toOctalString(mode(dir)));
        } catch (Exception error) { try { report.put("restoreError", error.getClass().getSimpleName()); } catch (Exception ignored) {} }
      }
    }
    boolean pass = "GUARD_FINISHED".equals(report.optString("status")) && report.optBoolean("modeRestored") && report.optBoolean("writeControlRestored");
    finishJson(report, pass);
  }
}
