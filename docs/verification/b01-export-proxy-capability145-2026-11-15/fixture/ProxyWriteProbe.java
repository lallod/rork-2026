package com.kurdlove.qa.exportproxycapability;

import android.app.Instrumentation;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.ProxyFileDescriptorCallback;
import android.os.storage.StorageManager;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

public final class ProxyWriteProbe extends Instrumentation {
  @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }

  @Override public void onStart() {
    JSONObject result = new JSONObject();
    HandlerThread worker = new HandlerThread("single-file-fault");
    ParcelFileDescriptor descriptor = null;
    File link = new File(getTargetContext().getCacheDir(), "synthetic-export-proxy.json");
    final long[] accepted = {0};
    final JSONArray writes = new JSONArray();
    try {
      if (!getTargetContext().getPackageName().equals("com.kurdlove.qa.exportproxycapability"))
        throw new IllegalStateException("Self-targeted probe only");
      if (link.exists()) throw new IllegalStateException("Unexpected existing fixture");
      worker.start();
      StorageManager storage = getTargetContext().getSystemService(StorageManager.class);
      descriptor = storage.openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_WRITE,
        new ProxyFileDescriptorCallback() {
          @Override public long onGetSize() { return accepted[0]; }
          @Override public int onRead(long offset, int size, byte[] data) throws ErrnoException {
            throw new ErrnoException("read-not-used", OsConstants.EPERM);
          }
          @Override public int onWrite(long offset, int size, byte[] data) throws ErrnoException {
            int count = (int) Math.max(0, Math.min((long) size, 17 - offset));
            try { writes.put(new JSONObject().put("offset", offset).put("requested", size)
                .put("accepted", count).put("errno", count == 0 ? OsConstants.ENOSPC : 0)); }
            catch (Exception ignored) { }
            if (count == 0) throw new ErrnoException("bounded-export-capacity", OsConstants.ENOSPC);
            accepted[0] = Math.max(accepted[0], offset + count);
            return count;
          }
          @Override public void onFsync() { }
          @Override public void onRelease() { }
        }, new Handler(worker.getLooper()));
      Os.symlink("/proc/self/fd/" + descriptor.getFd(), link.getAbsolutePath());
      result.put("linkIsFile", link.isFile());
      result.put("linkReadable", link.canRead());
      result.put("linkWritable", link.canWrite());
      byte[] synthetic = new byte[65536];
      java.util.Arrays.fill(synthetic, (byte) 65);
      String error = null;
      try (FileOutputStream stream = new FileOutputStream(link, false)) {
        stream.write(synthetic);
      } catch (IOException failure) { error = failure.toString(); }
      result.put("writeError", error == null ? JSONObject.NULL : error);
      result.put("acceptedBytes", accepted[0]);
      result.put("writeCallbacks", writes);
      result.put("status", accepted[0] == 17 && error != null && error.contains("ENOSPC")
          ? "CAPABILITY_PROVED_SYNTHETIC_ONLY" : "CAPABILITY_NOT_PROVED");
    } catch (Exception failure) {
      try { result.put("status", "CAPABILITY_NOT_PROVED").put("setupError", failure.toString()); }
      catch (Exception ignored) { }
    } finally {
      boolean removed = false;
      try { java.nio.file.Files.deleteIfExists(link.toPath()); removed = true; }
      catch (IOException ignored) { }
      try { if (descriptor != null) descriptor.close(); } catch (IOException ignored) { }
      worker.quitSafely();
      try { worker.join(3000); } catch (InterruptedException failure) { Thread.currentThread().interrupt(); }
      try { result.put("fixtureRemoved", removed).put("workerStopped", !worker.isAlive())
          .put("syntheticOnly", true).put("accountExportRead", false); }
      catch (Exception ignored) { }
      Bundle output = new Bundle(); output.putString("probe", result.toString());
      finish(-1, output);
    }
  }
}
