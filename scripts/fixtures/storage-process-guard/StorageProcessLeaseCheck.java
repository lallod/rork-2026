package expo.modules.kurdlovestorage;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class StorageProcessLeaseCheck {
  private static int passed;
  private static final String OWNER = "03e5f509-a87f-4f64-bde3-afeae76253c0.owner";
  private static final String KEY = String.join("", Collections.nCopies(64, "a")) + ".lock";
  private static final String SECOND = String.join("", Collections.nCopies(64, "b")) + ".lock";
  private static final String PAYLOAD = "synthetic-encrypted-record-not-a-session";
  private static Path base;
  private static StorageProcessLease lease() { return new StorageProcessLease(file -> !Files.isSymbolicLink(file.toPath())); }
  private static Path fresh(String name) throws Exception { return Files.createDirectory(base.resolve(name)).toRealPath(); }
  private static Path root(Path files) { return files.resolve("kurdlove-event-store-locks-v1"); }
  private static Path control(Path files) { return files.resolve("kurdlove-storage-process-v1"); }
  private static Path marker(Path files, String name) throws Exception {
    Path dir = Files.createDirectories(root(files).resolve(name));
    return Files.write(dir.resolve(OWNER), new byte[0]);
  }
  private static void require(boolean result, String message) { if (!result) throw new AssertionError(message); }
  private interface Test { void run() throws Exception; }
  private static void check(String name, Test test) throws Exception {
    test.run(); passed++; System.out.println("PASS " + name);
  }
  private static Map<String,String> tree(Path path) throws Exception {
    Map<String,String> result = new TreeMap<>();
    if (!Files.exists(path)) return result;
    try (java.util.stream.Stream<Path> walk = Files.walk(path)) {
      for (Path entry : (Iterable<Path>)walk::iterator) {
        String name = path.relativize(entry).toString().replace('\\','/');
        if (Files.isSymbolicLink(entry)) result.put(name, "LINK:" + Files.readSymbolicLink(entry));
        else if (Files.isDirectory(entry)) result.put(name, "DIR");
        else result.put(name, Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(entry))));
      }
    }
    return result;
  }
  private static Process child(Path files, String mode) throws Exception {
    String java = Paths.get(System.getProperty("java.home"),"bin",System.getProperty("os.name").startsWith("Windows")?"java.exe":"java").toString();
    return new ProcessBuilder(java,"-cp",System.getProperty("java.class.path"),StorageProcessLeaseCheck.class.getName(),mode,files.toString())
      .redirectErrorStream(true).start();
  }
  private static String finish(Process process) throws Exception {
    if (!process.waitFor(20,TimeUnit.SECONDS)) { process.destroyForcibly(); throw new AssertionError("Child timeout"); }
    String result = new String(process.getInputStream().readAllBytes(),StandardCharsets.UTF_8).trim();
    require(process.exitValue()==0,"Child failed: " + result); return result;
  }
  public static void main(String[] args) throws Exception {
    if (args[0].equals("probe") || args[0].equals("hold")) {
      Path files = Paths.get(args[1]); StorageProcessLease guard = lease(); guard.start(files.toFile());
      if (args[0].equals("hold")) {
        require(guard.isReady(),"holder missing ownership");
        marker(files,KEY); Files.write(files.resolve("payload"),PAYLOAD.getBytes(StandardCharsets.UTF_8));
        System.out.println("HOLDING"); System.out.flush(); Thread.sleep(60000);
      } else System.out.println("READY="+guard.isReady()+" RECOVERED="+guard.recoveredCount()+" PRESERVED="+guard.preservedCount());
      return;
    }
    base = Paths.get(args[0]).toRealPath();
    check("fresh process accepts storage and does not create a data lock", () -> {
      Path files=fresh("fresh"); StorageProcessLease guard=lease(); require(!guard.isReady(),"ready before application start");
      guard.start(files.toFile()); require(guard.isReady() && guard.recoveredCount()==0,"fresh blocked"); require(!Files.exists(root(files)),"created data lock");
    });
    check("two old empty-marker locks are moved intact; other app data is unchanged", () -> {
      Path files=fresh("two"); marker(files,KEY); marker(files,SECOND);
      Files.write(files.resolve("payload"),PAYLOAD.getBytes(StandardCharsets.UTF_8));
      StorageProcessLease guard=lease(); guard.start(files.toFile()); require(guard.isReady() && guard.recoveredCount()==2,"two recovery");
      require(root(files).toFile().list().length==0,"old locks remain");
      File[] archived=control(files).resolve("retired-locks-v1").toFile().listFiles(); require(archived!=null&&archived.length==2,"archive count");
      for(File dir:archived) require(dir.listFiles().length==1&&new File(dir,OWNER).isFile()&&new File(dir,OWNER).length()==0,"marker changed");
      require(Files.readString(files.resolve("payload")).equals(PAYLOAD),"data changed");
    });
    for (String kind : new String[]{"empty","unknown-name","extra-file","extra-directory","nonempty-marker","wrong-owner","file-not-directory","marker-directory"}) {
      check("unknown contents remain untouched: "+kind, () -> {
        Path files=fresh(kind); Path entry=marker(files,kind.equals("unknown-name")?"not-a-lock":KEY),dir=entry.getParent();
        if(kind.equals("empty")) Files.delete(entry);
        if(kind.equals("extra-file")) Files.write(dir.resolve("private.jpg"),new byte[]{1,2,3});
        if(kind.equals("extra-directory")) Files.createDirectory(dir.resolve("unknown"));
        if(kind.equals("nonempty-marker")) Files.write(entry,new byte[]{4});
        if(kind.equals("wrong-owner")) Files.move(entry,dir.resolve("other.owner"));
        if(kind.equals("file-not-directory")) { Files.delete(entry); Files.delete(dir); Files.write(dir,new byte[]{5}); }
        if(kind.equals("marker-directory")) { Files.delete(entry); Files.createDirectory(entry); }
        Map<String,String> before=tree(root(files)); StorageProcessLease guard=lease(); guard.start(files.toFile());
        require(guard.isReady()&&guard.recoveredCount()==0&&guard.preservedCount()==1,"unknown accepted for recovery"); require(tree(root(files)).equals(before),"unknown data changed");
      });
    }
    check("repeated startup and JS reload cannot sweep a current lock", () -> {
      Path files=fresh("reload"); StorageProcessLease guard=lease(); guard.start(files.toFile()); marker(files,KEY);
      Map<String,String> before=tree(root(files)); guard.start(files.toFile());
      require(guard.isReady()&&guard.recoveredCount()==0&&tree(root(files)).equals(before),"current writer stolen");
    });
    check("a competing process cannot recover an active writer", () -> {
      Path files=fresh("compete"); StorageProcessLease guard=lease(); guard.start(files.toFile()); marker(files,KEY); Map<String,String> before=tree(root(files));
      require(finish(child(files,"probe")).equals("READY=false RECOVERED=0 PRESERVED=0"),"competing process acquired lease");
      require(guard.isReady()&&tree(root(files)).equals(before),"active writer changed");
    });
    check("process death releases the OS lease; cold restart preserves data and recovers marker", () -> {
      Path files=fresh("process-death"); Process holder=child(files,"hold");
      try {
        BufferedReader output=new BufferedReader(new InputStreamReader(holder.getInputStream(),StandardCharsets.UTF_8));
        require("HOLDING".equals(output.readLine()),"holder did not start");
        require(finish(child(files,"probe")).equals("READY=false RECOVERED=0 PRESERVED=0"),"live process stolen");
      } finally { holder.destroyForcibly(); require(holder.waitFor(10,TimeUnit.SECONDS),"holder still alive"); }
      require(finish(child(files,"probe")).equals("READY=true RECOVERED=1 PRESERVED=0"),"cold recovery failed");
      require(Files.readString(files.resolve("payload")).equals(PAYLOAD),"payload lost on death");
      require(finish(child(files,"probe")).equals("READY=true RECOVERED=0 PRESERVED=0"),"recovery replayed");
    });
    for (String kind:new String[]{"control-file","lease-content","root-file","archive-file","too-many"}) {
      check("uncertain process setup fails closed: "+kind, () -> {
        Path files=fresh(kind); marker(files,KEY);
        if(kind.equals("control-file")) Files.write(control(files),new byte[]{1});
        if(kind.equals("lease-content")) { Files.createDirectory(control(files)); Files.write(control(files).resolve("process.lock"),new byte[]{1}); }
        if(kind.equals("root-file")) { Files.delete(root(files).resolve(KEY).resolve(OWNER));Files.delete(root(files).resolve(KEY));Files.delete(root(files));Files.write(root(files),new byte[]{2}); }
        if(kind.equals("archive-file")) { Files.createDirectory(control(files));Files.write(control(files).resolve("retired-locks-v1"),new byte[]{3}); }
        if(kind.equals("too-many")) for(int i=0;i<256;i++) Files.createDirectory(root(files).resolve("unknown"+i));
        Map<String,String> before=tree(root(files)); StorageProcessLease guard=lease();guard.start(files.toFile());
        require(!guard.isReady()&&guard.recoveredCount()==0,"uncertain setup ready");require(tree(root(files)).equals(before),"uncertain setup changed locks");
      });
    }
    check("a rejected link/path check cannot touch data or retry in-process", () -> {
      Path files=fresh("path-check"); marker(files,KEY); Map<String,String> before=tree(root(files));
      StorageProcessLease guard=new StorageProcessLease(file->!file.getName().equals("kurdlove-event-store-locks-v1")); guard.start(files.toFile());
      require(!guard.isReady()&&tree(root(files)).equals(before),"path denial ignored"); guard.start(files.toFile());require(!guard.isReady(),"retried uncertain process");
    });
    System.out.println("TOTAL_PASS="+passed);
  }
}
