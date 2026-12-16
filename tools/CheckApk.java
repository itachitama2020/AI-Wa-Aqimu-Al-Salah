import java.io.*;
import java.util.zip.ZipFile;
import java.nio.file.*;
import java.util.*;
import org.aqimu.tilawa.PageData;

public final class CheckApk {
    public static void main(String[] args) throws Exception {
        try (ZipFile z = new ZipFile(args[0])) {
            for (String edition : List.of("hafs", "tajweed")) {
                for (int i = 1; i <= 604; i++) {
                    String file = String.format(Locale.ROOT, "assets/pages/%s/%03d.svg", edition, i);
                    boolean packed = edition.equals("tajweed");
                    byte[] source = Files.readAllBytes(Paths.get("app/src/main/" + file));
                    try (InputStream in = z.getInputStream(z.getEntry(file + (packed ? ".bin" : "")))) {
                        byte[] restored = packed ? PageData.unpack(in) : in.readAllBytes();
                        if (!Arrays.equals(source, restored)) throw new IOException("Mismatch " + file);
                    }
                }
            }
            System.out.println("APK: 1208 pages match the original SVG files byte for byte");
        }
    }
}
