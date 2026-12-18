import java.io.*;
import java.util.zip.ZipFile;
import java.nio.file.*;
import java.util.*;
import org.aqimu.tilawa.PageData;

public final class CheckApk {
    // From 0.8.8 onward only the first pages and the signed remote index ship.
    private static void checkIndex(ZipFile z) throws Exception {
        String index = "assets/page-index.tsv";
        byte[] manifest;
        try (InputStream in = z.getInputStream(z.getEntry(index))) { manifest = in.readAllBytes(); }
        if (!Arrays.equals(manifest, Files.readAllBytes(Path.of("app/src/main", index))))
            throw new IOException("Unexpected page index");
        List<String> rows = new String(manifest, java.nio.charset.StandardCharsets.UTF_8).lines().toList();
        if (rows.size() != 1208) throw new IOException("Incomplete page index");
        for (int i = 0; i < rows.size(); i++) {
            String[] fields = rows.get(i).split("\t");
            String edition = i < 604 ? "hafs" : "tajweed";
            String number = String.format(Locale.ROOT, "%03d", i % 604 + 1);
            String name = "assets/pages/" + edition + "/" + number + ".svg";
            if (fields.length != 10 || !fields[0].equals(edition) || !fields[1].equals(number) ||
                !fields[2].equals(name + (i < 604 ? "" : ".bin")))
                throw new IOException("Bad index row for " + name);
            if (i % 604 != 0) continue;
            var inflater = new java.util.zip.Inflater(true);
            try (InputStream raw = z.getInputStream(z.getEntry("assets/first-" + edition + ".bin"));
                 InputStream in = new java.util.zip.InflaterInputStream(raw, inflater)) {
                byte[] data = in.readNBytes(4_000_001);
                String hash = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(data));
                if (!hash.equals(fields[4]) || data.length != Integer.parseInt(fields[3]) ||
                    !inflater.finished() || inflater.getBytesRead() != Long.parseLong(fields[9]))
                    throw new IOException("Bad first page " + edition);
                byte[] svg = i < 604 ? data : PageData.unpack(new ByteArrayInputStream(data));
                if (!Arrays.equals(svg, Files.readAllBytes(Path.of("app/src/main",name))))
                    throw new IOException("Mismatch " + name);
            } finally { inflater.end(); }
        }
        System.out.println("APK: 1208 verified index entries and both embedded pages match source");
    }

    public static void main(String[] args) throws Exception {
        try (ZipFile z = new ZipFile(args[0])) {
            if (z.getEntry("assets/page-index.tsv") != null) {
                checkIndex(z);
                return;
            }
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
