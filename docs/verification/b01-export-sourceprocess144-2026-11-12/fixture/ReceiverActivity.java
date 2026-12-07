package com.kurdlove.qa.exportguard;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public class ReceiverActivity extends Activity {
  private static final String AUTHORITY = "com.kurdlove.app.SharingFileProvider";
  private static final String MEMBER = "c2741ba3-9008-4a59-8e74-8c493faf8521";
  private static final int MAX_BYTES = 12 * 1024 * 1024;
  private Uri source;
  private JSONObject receipt;
  private TextView status;
  private File receiptFile() { return new File(getExternalFilesDir(null), "receipt.json"); }
  private void require(boolean condition, String reason) throws Exception { if (!condition) throw new Exception(reason); }
  private byte[] read(InputStream input) throws Exception {
    require(input != null, "No input");
    try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      byte[] buffer = new byte[8192]; int count;
      while ((count = in.read(buffer)) != -1) { require(out.size() + count <= MAX_BYTES, "Size limit"); out.write(buffer, 0, count); }
      return out.toByteArray();
    }
  }
  private String hash(byte[] bytes) throws Exception {
    StringBuilder value = new StringBuilder();
    for (byte item : MessageDigest.getInstance("SHA-256").digest(bytes)) value.append(String.format("%02x", item & 255));
    return value.toString();
  }
  private void save() throws Exception {
    try (FileOutputStream out = new FileOutputStream(receiptFile())) {
      out.write((receipt.toString(2) + "\n").getBytes(StandardCharsets.UTF_8)); out.getFD().sync();
    }
  }
  private boolean granted(Uri uri, int permission) {
    return checkUriPermission(uri, Process.myPid(), Process.myUid(), permission) == PackageManager.PERMISSION_GRANTED;
  }
  private boolean readDenied(Uri uri) throws Exception {
    try (InputStream in = getContentResolver().openInputStream(uri)) { return false; }
    catch (SecurityException expected) { return true; }
  }
  private JSONObject inspect(boolean authorized) throws Exception {
    JSONObject item = new JSONObject().put("at", System.currentTimeMillis()).put("expectedAuthorized", authorized);
    boolean readGranted = granted(source, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    boolean writeGranted = granted(source, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    item.put("readGranted", readGranted).put("writeGranted", writeGranted);
    boolean writeDenied;
    try (ParcelFileDescriptor fd = getContentResolver().openFileDescriptor(source, "rw")) { writeDenied = false; }
    catch (SecurityException expected) { writeDenied = true; }
    item.put("actualWriteOpenDenied", writeDenied).put("bytesWritten", 0);
    boolean persistDenied = false, persisted = false;
    try { getContentResolver().takePersistableUriPermission(source, Intent.FLAG_GRANT_READ_URI_PERMISSION); persisted = true; }
    catch (SecurityException expected) { persistDenied = true; }
    finally { if (persisted) getContentResolver().releasePersistableUriPermission(source, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
    item.put("persistableGrantDenied", persistDenied).put("unexpectedPersistedGrantReleased", persisted);
    String path = source.getPath();
    Uri sibling = source.buildUpon().path(path.substring(0, path.lastIndexOf('/') + 1) + "kurdlove-unshared-qa-file.json").build();
    item.put("siblingReadDenied", readDenied(sibling));
    if (authorized) {
      byte[] bytes = read(getContentResolver().openInputStream(source));
      JSONObject payload = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
      require(MEMBER.equals(payload.getJSONObject("account").getString("user_id")), "Wrong account");
      item.put("sourceReadSucceeded", true).put("ownAccount", true).put("bytes", bytes.length).put("sha256", hash(bytes));
      item.put("exportFingerprint", hash(payload.getString("exportId").getBytes(StandardCharsets.UTF_8)));
    } else item.put("actualReadDenied", readDenied(source));
    item.put("passed", readGranted == authorized && !writeGranted && writeDenied && persistDenied && item.getBoolean("siblingReadDenied") && (authorized || item.getBoolean("actualReadDenied")));
    return item;
  }
  private interface Checked { void run() throws Exception; }
  private void button(LinearLayout layout, String label, Checked action) {
    Button button = new Button(this); button.setText(label); button.setContentDescription(label);
    button.setOnClickListener(v -> {
      try { action.run(); receipt.put("lastAction", label); save(); }
      catch (Exception error) { status.setText("Probe failed: " + error.getClass().getSimpleName()); try { receipt.put("failedAction", label).put("errorType", error.getClass().getSimpleName()); save(); } catch (Exception ignored) {} }
    }); layout.addView(button);
  }
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    LinearLayout layout = new LinearLayout(this); layout.setOrientation(LinearLayout.VERTICAL); layout.setPadding(32, 120, 32, 32);
    status = new TextView(this); status.setTextSize(20); layout.addView(status); setContentView(layout);
    try {
      boolean received = Intent.ACTION_SEND.equals(getIntent().getAction());
      if (received) {
        require("application/json".equals(getIntent().getType()), "Wrong MIME");
        source = getIntent().getParcelableExtra(Intent.EXTRA_STREAM);
        receipt = new JSONObject().put("receivedAt", System.currentTimeMillis()).put("checks", new JSONArray());
      } else {
        String input = getIntent().getStringExtra("source");
        if (input != null) { source = Uri.parse(input); receipt = new JSONObject().put("checks", new JSONArray()); }
        else { receipt = new JSONObject(new String(read(new FileInputStream(receiptFile())), StandardCharsets.UTF_8)); source = Uri.parse(receipt.getString("sourceUri")); }
      }
      require(source != null && "content".equals(source.getScheme()) && AUTHORITY.equals(source.getAuthority()), "Unexpected source");
      require(source.getLastPathSegment().matches("[0-9]{13}-[a-f0-9-]{36}-kurdlove-personal-data-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json"), "Unexpected file");
      receipt.put("sourceUri", source.toString()).put("sourceUriSha256", hash(source.toString().getBytes(StandardCharsets.UTF_8)));
      receipt.put("package", getPackageName()).put("uid", Process.myUid()).put("receivedSendIntent", received);
      receipt.put("incomingReadFlag", (getIntent().getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
      receipt.put("incomingWriteFlag", (getIntent().getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0);
      receipt.put("phase", received ? "selected" : getIntent().getStringExtra("phase"));
      receipt.put("networkPermissionRequested", false).put("payloadSaved", false); save();
      status.setText(received ? "Selected receiver ready" : "Unprivileged probe ready");
      button(layout, received ? "Check selected access" : "Check denied access", () -> {
        JSONObject result = inspect(received); receipt.getJSONArray("checks").put(result); save();
        status.setText(result.getBoolean("passed") ? "Access check passed" : "Access check failed");
      });
      button(layout, "Finish probe", () -> { receipt.put("finishedActivityAt", System.currentTimeMillis()); save(); finishAndRemoveTask(); });
    } catch (Exception error) { status.setText("Setup failed: " + error.getClass().getSimpleName()); }
  }
}
