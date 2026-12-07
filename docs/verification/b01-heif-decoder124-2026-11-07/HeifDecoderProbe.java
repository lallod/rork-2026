import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.util.Locale;

public final class HeifDecoderProbe {
  private static final String ROOT = "/data/local/tmp/b01-heif-decoder124-20261107/";

  private static JSONObject decode(File file, boolean imageDecoder) throws Exception {
    JSONObject result = new JSONObject();
    result.put("api", imageDecoder ? "ImageDecoder/software" : "BitmapFactory");
    Bitmap bitmap = null;
    long start = System.nanoTime();
    try {
      if (imageDecoder) {
        bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(file), (decoder, info, source) -> {
          decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
      } else {
        bitmap = BitmapFactory.decodeFile(file.getAbsolutePath());
      }
      if (bitmap == null) {
        result.put("outcome", "NULL_BITMAP");
      } else {
        result.put("outcome", "DECODED");
        result.put("width", bitmap.getWidth());
        result.put("height", bitmap.getHeight());
        result.put("config", String.valueOf(bitmap.getConfig()));
        result.put("colourSpace", String.valueOf(bitmap.getColorSpace()));
      }
    } catch (Exception error) {
      result.put("outcome", "REJECTED");
      result.put("exception", error.getClass().getName());
      result.put("message", String.valueOf(error.getMessage()));
      if (error instanceof ImageDecoder.DecodeException) {
        result.put("decodeError", ((ImageDecoder.DecodeException) error).getError());
      }
    } finally {
      result.put("elapsedMs", (System.nanoTime() - start) / 1000000L);
      if (bitmap != null) bitmap.recycle();
    }
    return result;
  }

  public static void main(String[] args) throws Exception {
    if (args.length != 3) throw new IllegalArgumentException("Exactly three neutral fixtures required");
    JSONObject report = new JSONObject();
    report.put("androidApi", android.os.Build.VERSION.SDK_INT);
    report.put("buildFingerprint", android.os.Build.FINGERPRINT);
    report.put("executionUid", android.os.Process.myUid());
    JSONArray codecs = new JSONArray();
    for (MediaCodecInfo codec : new MediaCodecList(MediaCodecList.ALL_CODECS).getCodecInfos()) {
      if (codec.isEncoder()) continue;
      for (String type : codec.getSupportedTypes()) {
        String lower = type.toLowerCase(Locale.ROOT);
        if (!lower.contains("hevc") && !lower.contains("heic") && !lower.contains("heif")) continue;
        JSONObject item = new JSONObject();
        item.put("name", codec.getName());
        item.put("type", type);
        item.put("softwareOnly", codec.isSoftwareOnly());
        JSONArray levels = new JSONArray();
        for (MediaCodecInfo.CodecProfileLevel level : codec.getCapabilitiesForType(type).profileLevels) {
          levels.put(new JSONObject().put("profile", level.profile).put("level", level.level));
        }
        item.put("profileLevels", levels);
        codecs.put(item);
      }
    }
    report.put("codecs", codecs);
    JSONArray files = new JSONArray();
    for (String name : args) {
      if (!name.equals("multi-image-burst.heic") && !name.equals("broken-truncated.heic") && !name.equals("display-p3-10bit.heic")) {
        throw new IllegalArgumentException("Unknown fixture");
      }
      File file = new File(ROOT, name);
      if (!file.getCanonicalPath().equals(ROOT + name) || !file.isFile()) throw new IllegalArgumentException("Invalid fixture path");
      JSONObject item = new JSONObject().put("file", name).put("bytes", file.length());
      item.put("results", new JSONArray().put(decode(file, true)).put(decode(file, false)));
      files.put(item);
    }
    report.put("files", files);
    System.out.println("B01_HEIF_PROBE=" + report.toString());
  }
}
