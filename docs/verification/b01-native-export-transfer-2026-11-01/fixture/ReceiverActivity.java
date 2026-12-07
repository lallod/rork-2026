package com.kurdlove.qa.exportreceiver;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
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
import java.util.regex.Pattern;

public class ReceiverActivity extends Activity {
  private static final String MEMBER = "c2741ba3-9008-4a59-8e74-8c493faf8521";
  private static final int MAX_BYTES = 12 * 1024 * 1024;
  private JSONObject receipt;
  private Uri source;
  private TextView status;
  private File copy() { return new File(getFilesDir(), "received-export.json"); }
  private File receiptFile() { return new File(getExternalFilesDir(null), "receipt.json"); }
  private void require(boolean valid, String message) throws Exception { if (!valid) throw new Exception(message); }
  private byte[] read(InputStream input) throws Exception {
    require(input != null, "No input stream");
    try (InputStream in=input; ByteArrayOutputStream out=new ByteArrayOutputStream()) {
      byte[] buffer=new byte[8192]; int count;
      while ((count=in.read(buffer))!=-1) { require(out.size()+count<=MAX_BYTES,"Export exceeds test limit");out.write(buffer,0,count); }
      return out.toByteArray();
    }
  }
  private String hash(byte[] bytes) throws Exception {
    StringBuilder out=new StringBuilder();
    for(byte value:MessageDigest.getInstance("SHA-256").digest(bytes)) out.append(String.format("%02x",value&255));
    return out.toString();
  }
  private void write(File file, byte[] bytes) throws Exception {
    try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);out.getFD().sync();}
  }
  private void saveReceipt() throws Exception {write(receiptFile(),(receipt.toString(2)+"\n").getBytes(StandardCharsets.UTF_8));}
  private void owned(JSONArray rows, String field) throws Exception {
    for(int i=0;i<rows.length();i++)require(MEMBER.equals(rows.getJSONObject(i).optString(field)),"Foreign row in "+field);
  }
  private void validate(byte[] bytes) throws Exception {
    String raw=new String(bytes,StandardCharsets.UTF_8);JSONObject data=new JSONObject(raw);
    require("KurdLove personal data export".equals(data.getString("format")),"Wrong format");
    require(data.getInt("schemaVersion")==1,"Wrong schema");
    JSONObject account=data.getJSONObject("account");require(MEMBER.equals(account.getString("user_id")),"Wrong account");
    for(String key:new String[]{"role","suspended_at","is_synthetic_user","synthetic_metadata","created_by_admin_id"})require(!account.has(key),"Internal profile field");
    require(!Pattern.compile("\\\"(?:access_token|refresh_token|encrypted_password|push_token)\\\"\\s*:",Pattern.CASE_INSENSITIVE).matcher(raw).find(),"Secret field in export");
    require(!raw.contains("peshawa.halabjayi@gmail.com")&&!raw.contains("kurdish.designer@gmail.com"),"Foreign email in export");
    JSONObject profile=data.getJSONObject("profile"),messages=data.getJSONObject("messages");
    JSONArray sent=messages.getJSONArray("sentMessages"),photos=profile.getJSONArray("photos"),media=profile.getJSONArray("mediaAssets");
    owned(sent,"sender_id");owned(photos,"user_id");owned(media,"owner_id");
    JSONArray consents=data.getJSONObject("billingAndLegal").getJSONArray("legalConsents");owned(consents,"user_id");
    for(int i=0;i<consents.length();i++)require(!consents.getJSONObject(i).has("evidence"),"Internal consent evidence");
    receipt.put("ownAccountVerified",true).put("authSecretsAbsent",true).put("foreignEmailsAbsent",true).put("internalProfileFieldsAbsent",true);
    receipt.put("bytes",bytes.length).put("sha256",hash(bytes)).put("generatedAt",data.getString("generatedAt"));
    receipt.put("exportFingerprint",hash(data.getString("exportId").getBytes(StandardCharsets.UTF_8)));
    receipt.put("ownSentMessages",sent.length()).put("ownPhotos",photos.length()).put("ownMediaAssets",media.length()).put("ownConsents",consents.length());
  }
  private void action(String name, Checked operation){
    try{operation.run();receipt.put("lastAction",name).put("lastActionAt",System.currentTimeMillis());saveReceipt();status.setText(name+" passed");}
    catch(Exception failure){status.setText(name+" failed: "+failure.getClass().getSimpleName());try{receipt.put("failedAction",name).put("errorType",failure.getClass().getSimpleName());saveReceipt();}catch(Exception ignored){}}
  }
  private interface Checked {void run() throws Exception;}
  private void button(LinearLayout layout,String label,Checked operation){Button b=new Button(this);b.setText(label);b.setContentDescription(label);b.setOnClickListener(v->action(label,operation));layout.addView(b);}
  @Override public void onCreate(Bundle state){
    super.onCreate(state);
    LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);layout.setPadding(32,120,32,32);
    status=new TextView(this);status.setTextSize(22);status.setText("KurdLove local export test");layout.addView(status);setContentView(layout);
    try{
      if(Intent.ACTION_SEND.equals(getIntent().getAction())){
        require(!copy().exists(),"Existing copy must be removed first");source=getIntent().getParcelableExtra(Intent.EXTRA_STREAM);
        require(source!=null&&"content".equals(source.getScheme()),"Expected content URI");
        require("com.kurdlove.app.SharingFileProvider".equals(source.getAuthority()),"Unexpected provider");
        require("application/json".equals(getIntent().getType()),"Wrong MIME");
        receipt=new JSONObject().put("receivedIntentAt",System.currentTimeMillis()).put("sourceAuthority",source.getAuthority()).put("mimeType",getIntent().getType());
        receipt.put("readGranted",checkUriPermission(source,Process.myPid(),Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)==PackageManager.PERMISSION_GRANTED);
        receipt.put("writeGranted",checkUriPermission(source,Process.myPid(),Process.myUid(),Intent.FLAG_GRANT_WRITE_URI_PERMISSION)==PackageManager.PERMISSION_GRANTED);
        receipt.put("networkPermissionRequested",false).put("sourcePayloadCopiedToWorkspace",false);
        saveReceipt();status.setText("File selected. Ready to save locally.");
      }else{
        receipt=new JSONObject(new String(read(new FileInputStream(receiptFile())),StandardCharsets.UTF_8));
        receipt.put("receiverRelaunched",true);saveReceipt();status.setText(copy().exists()?"Saved copy available":"No saved copy");
      }
      if(source!=null)button(layout,"Save local copy",()->{
        require(receipt.getBoolean("readGranted")&&!receipt.getBoolean("writeGranted"),"Incorrect URI access");
        byte[] bytes=read(getContentResolver().openInputStream(source));validate(bytes);write(copy(),bytes);
        require(hash(read(new FileInputStream(copy()))).equals(receipt.getString("sha256")),"Copy differs");
        receipt.put("copySaved",true).put("copyReadbackVerified",true).put("sourceReadDelayMs",System.currentTimeMillis()-receipt.getLong("receivedIntentAt"));
      });
      button(layout,"Verify saved copy",()->{
        require(copy().exists(),"Copy absent");String before=receipt.getString("sha256");byte[] bytes=read(new FileInputStream(copy()));validate(bytes);
        require(before.equals(receipt.getString("sha256")),"Saved file changed");receipt.put("savedCopyReopened",true).put("reopenedAfterRelaunch",receipt.optBoolean("receiverRelaunched"));
      });
      button(layout,"Delete local copy",()->{require(copy().exists()&&copy().delete(),"Could not delete copy");require(!copy().exists(),"Copy still present");receipt.put("localCopyDeleted",true);});
      button(layout,"Finish test",()->{receipt.put("activityFinished",true);saveReceipt();finishAndRemoveTask();});
    }catch(Exception failure){status.setText("Setup failed: "+failure.getClass().getSimpleName());}
  }
}
