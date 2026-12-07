package com.kurdlove.qa.exportexpiry;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CacheMetadataProbe extends Instrumentation {
  private static final String UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
  private static final Pattern OWNED = Pattern.compile(
      "^(?:(\\d{13})-)?(?:" + UUID + "-)?kurdlove-(?:personal-data|draft-text|draft-recovery|message-recovery)-(\\d{4}-\\d{2}-\\d{2})\\.json$",
      Pattern.CASE_INSENSITIVE);

  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }

  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      Context target = getTargetContext();
      if (!"com.kurdlove.app".equals(target.getPackageName()) || target.getApplicationInfo().uid != 10217)
        throw new IllegalStateException("Unexpected target identity");
      File cache = target.getCacheDir().getCanonicalFile();
      File[] entries = cache.listFiles();
      if (!cache.isDirectory() || entries == null) throw new IllegalStateException("Cache not readable");
      JSONArray matched = new JSONArray();
      int expired = 0;
      long now = System.currentTimeMillis();
      for (File entry : entries) {
        Matcher name = OWNED.matcher(entry.getName());
        if (!name.matches()) continue;
        if (!entry.isFile() || !entry.getCanonicalFile().equals(new File(cache, entry.getName())))
          throw new IllegalStateException("Unexpected export file boundary");
        long created = name.group(1) == null ? entry.lastModified() : Long.parseLong(name.group(1));
        if (now - created >= 86400000L) expired++;
        JSONObject item = new JSONObject();
        item.put("nameSha256", hashName(entry.getName()));
        item.put("embeddedCreatedAt", name.group(1) == null ? JSONObject.NULL : created);
        item.put("lastModified", entry.lastModified());
        item.put("bytes", entry.length());
        matched.put(item);
      }
      JSONObject metadata = new JSONObject();
      metadata.put("status", "READ_ONLY_METADATA_OBSERVED");
      metadata.put("deviceTime", now);
      metadata.put("targetPackage", target.getPackageName());
      metadata.put("targetUid", target.getApplicationInfo().uid);
      metadata.put("cacheIsDirectTargetCache", true);
      metadata.put("cacheReadable", true);
      metadata.put("matchingCount", matched.length());
      metadata.put("expiredMatchingCount", expired);
      metadata.put("files", matched);
      metadata.put("payloadRead", false);
      metadata.put("fileWritesOrDeletes", false);
      result.putString("metadata", metadata.toString());
      finish(Activity.RESULT_OK, result);
    } catch (Exception error) {
      result.putString("probeErrorType", error.getClass().getSimpleName());
      finish(Activity.RESULT_CANCELED, result);
    }
  }

  private static String hashName(String name) throws Exception {
    byte[] digest = MessageDigest.getInstance("SHA-256").digest(name.getBytes(StandardCharsets.UTF_8));
    StringBuilder value = new StringBuilder();
    for (byte item : digest) value.append(String.format("%02x", item & 255));
    return value.toString();
  }
}
