package expo.modules.kurdlovestorage;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.channels.FileLock;
import java.util.UUID;
import java.util.regex.Pattern;

// One instance is retained by the Application, never by a reloadable JS runtime.
public final class StorageProcessLease {
  public interface PathCheck { boolean hasNoSymbolicLink(File file) throws IOException; }
  private static final Pattern LOCK_NAME = Pattern.compile("[a-f0-9]{64}\\.lock");
  private static final Pattern OWNER_NAME = Pattern.compile(
      "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.owner");
  private boolean started;
  private boolean prepared;
  private RandomAccessFile handle;
  private FileLock lease;
  private int recovered;
  private int preserved;
  private final PathCheck pathCheck;

  public StorageProcessLease(PathCheck pathCheck) { this.pathCheck = pathCheck; }

  public synchronized void start(File applicationFiles) {
    if (started) return;
    started = true;
    try {
      File files = applicationFiles.getCanonicalFile();
      if (!plainDirectory(files)) return;
      File control = new File(files, "kurdlove-storage-process-v1");
      if (!ensureDirectory(control)) return;
      File lockFile = new File(control, "process.lock");
      if (!plainPath(lockFile) || (lockFile.exists() && (!lockFile.isFile() || lockFile.length() != 0))) return;
      handle = new RandomAccessFile(lockFile, "rw");
      lease = handle.getChannel().tryLock();
      if (lease == null) { handle.close(); handle = null; return; }

      // Keep the OS lease for the entire process lifetime. A JS reload, timeout,
      // background transition or bridge destruction must never release it.
      File root = new File(files, "kurdlove-event-store-locks-v1");
      if (!plainPath(root) || (root.exists() && !plainDirectory(root))) return;
      if (root.exists()) {
        File[] locks = root.listFiles();
        if (locks == null || locks.length > 256) return;
        File archive = new File(control, "retired-locks-v1");
        if (!ensureDirectory(archive)) return;
        for (File directory : locks) {
          if (!recoverable(directory)) { preserved++; continue; }
          File destination = new File(archive, UUID.randomUUID().toString());
          // Same private filesystem, unique absent destination, no recursive
          // deletion. Preserve the exact old directory and marker bytes.
          if (!plainPath(destination) || destination.exists() || !directory.renameTo(destination)) {
            preserved++;
            continue;
          }
          recovered++;
        }
      }
      prepared = true;
    } catch (Exception ignored) {
      // Missing ownership or uncertain filesystem state stays unavailable.
      // If acquired, retain the lease even after partial preparation.
    }
  }

  public synchronized boolean isReady() {
    return prepared && handle != null && handle.getChannel().isOpen() && lease != null && lease.isValid();
  }

  public synchronized int recoveredCount() { return recovered; }
  public synchronized int preservedCount() { return preserved; }

  private boolean recoverable(File directory) throws IOException {
    if (!LOCK_NAME.matcher(directory.getName()).matches() || !plainDirectory(directory)) return false;
    File[] entries = directory.listFiles();
    if (entries == null || entries.length != 1) return false;
    File marker = entries[0];
    return OWNER_NAME.matcher(marker.getName()).matches() && plainPath(marker)
        && marker.isFile() && marker.length() == 0;
  }

  private boolean ensureDirectory(File directory) throws IOException {
    if (!plainPath(directory)) return false;
    if (!directory.exists() && !directory.mkdir()) return false;
    return plainDirectory(directory);
  }

  private boolean plainDirectory(File directory) throws IOException {
    return plainPath(directory) && directory.isDirectory();
  }

  private boolean plainPath(File file) throws IOException {
    return pathCheck.hasNoSymbolicLink(file) && file.getAbsoluteFile().equals(file.getCanonicalFile());
  }
}
