package com.kurdlove.qa.exportwarm;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public class CacheMetadataProbe extends Instrumentation {
  private JSONObject receipt;
  private File receiptFile;
  private long started;
  private String digest(String input) throws Exception {
    StringBuilder result=new StringBuilder();
    for(byte b:MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8))) result.append(String.format("%02x",b&255));
    return result.toString();
  }
  private void record(String state) throws Exception {
    receipt.put("state",state).put("observedAt",System.currentTimeMillis()).put("elapsedMs",SystemClock.elapsedRealtime());
    try(FileOutputStream output=new FileOutputStream(receiptFile)) {
      output.write(receipt.toString(2).getBytes(StandardCharsets.UTF_8));output.getFD().sync();
    }
  }
  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments);start(); }
  @Override public void onStart() {
    super.onStart();
    try {
      started=SystemClock.elapsedRealtime();long wallStart=System.currentTimeMillis();
      receiptFile=new File(getTargetContext().getExternalFilesDir(null),"b01-export-warm143-metadata.json");
      if(receiptFile.exists()) throw new Exception("Receipt already exists");
      receipt=new JSONObject().put("startedAt",wallStart).put("startedElapsedMs",started).put("pid",Process.myPid()).put("uid",Process.myUid()).put("payloadRead",false).put("exportFilesModified",false).put("clockModified",false).put("networkUsed",false);
      record("READY_NO_EXPORT_YET");
      Intent launch=getTargetContext().getPackageManager().getLaunchIntentForPackage("com.kurdlove.app");
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);getTargetContext().startActivity(launch);
      File observed=null;
      while(SystemClock.elapsedRealtime()-started<10*60*1000 && observed==null) {
        File[] entries=getTargetContext().getCacheDir().listFiles();
        if(entries==null) throw new Exception("Cache metadata unavailable");
        for(File item:entries) {
          String name=item.getName();
          if(!name.matches("[0-9]{13}-[a-f0-9-]{36}-kurdlove-personal-data-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json")) continue;
          if(Long.parseLong(name.substring(0,13))<wallStart) continue;
          if(observed!=null) throw new Exception("More than one new export");
          observed=item;
        }
        if(observed==null)SystemClock.sleep(250);
      }
      if(observed==null) {record("STOPPED_NO_EXPORT_WITHIN_TEN_MINUTES");finish(0,new Bundle());return;}
      receipt.put("fileNameSha256",digest(observed.getName())).put("fileCreatedAt",Long.parseLong(observed.getName().substring(0,13))).put("firstSeenElapsedMs",SystemClock.elapsedRealtime());
      long deadline=SystemClock.elapsedRealtime()+25*60*60*1000L,lastWrite=0;
      while(SystemClock.elapsedRealtime()<deadline) {
        if(!observed.exists()) {
          receipt.put("absentAt",System.currentTimeMillis()).put("absentElapsedMs",SystemClock.elapsedRealtime());
          record("SOURCE_ABSENCE_OBSERVED");finish(-1,new Bundle());return;
        }
        receipt.put("lastPresentAt",System.currentTimeMillis()).put("lastPresentElapsedMs",SystemClock.elapsedRealtime()).put("observedBytes",observed.length());
        if(SystemClock.elapsedRealtime()-lastWrite>=60000) {record("WATCHING_SAME_PROCESS");lastWrite=SystemClock.elapsedRealtime();}
        SystemClock.sleep(1000);
      }
      record("STOPPED_25H_WATCHDOG");finish(0,new Bundle());
    } catch(Exception error) {
      try {if(receipt!=null){receipt.put("errorType",error.getClass().getSimpleName());record("INCONCLUSIVE_PROBE_ERROR");}} catch(Exception ignored) {}
      finish(0,new Bundle());
    }
  }
}
