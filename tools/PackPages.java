import org.aqimu.tilawa.PageData;
import java.io.*;
import java.nio.file.*;
import java.util.Arrays;

/** Build-only lossless packing of half-unit SVG coordinates before APK deflate. */
public final class PackPages {
    // Repeated coordinates use zigzag deltas in half units.
    // 0..226 literal, 227..246 high byte, 247 wide, 248 close, 249 decimal zero,
    // 250 end of path, 251..255 SVG commands. Other XML is copied verbatim.
    private static boolean path(byte[] data, int i, int end, ByteArrayOutputStream out) {
        int x = 0, y = 0;
        boolean horizontal = true;
        out.write(0);
        while (i < end) {
            int c = data[i++];
            if (c == 'Z') { out.write(248); continue; }
            int op = "MLQHV".indexOf(c);
            if (op >= 0) {
                out.write(251 + op);
                horizontal = c != 'V';
            } else if (c != ' ') return false;
            boolean neg = data[i] == '-';
            if (neg) i++;
            int value = 0;
            if (data[i] < '0' || data[i] > '9') return false;
            while (i < end && data[i] >= '0' && data[i] <= '9') {
                value = value * 10 + data[i++] - '0';
                if (value >= 100000) return false;
            }
            value *= 2;
            if (data[i] == '.') {
                i++;
                if (data[i] == '0') out.write(249);
                else if (data[i] == '5') value++;
                else return false;
                i++;
            }
            if (neg) value = -value;
            int delta = value - (horizontal ? x : y);
            if (horizontal) x = value; else y = value;
            horizontal = !horizontal;
            int code = (delta << 1) ^ (delta >> 31);
            if (code > 65535) return false;
            if (code >= 5120) { out.write(247); out.write(code >>> 8); }
            else if (code >= 227) out.write(227 + (code >>> 8));
            out.write(code);
        }
        out.write(250);
        return true;
    }

    static byte[] pack(byte[] data) throws IOException {
        ByteArrayOutputStream encoded = new ByteArrayOutputStream(data.length);
        ByteArrayOutputStream section = new ByteArrayOutputStream();
        int begin = 0;
        for (int i=4; i<data.length; i++) {
            if (data[i]!='M' || data[i-1]!='"' || data[i-2]!='=' || data[i-3]!='d' || data[i-4]!=' ') continue;
            int end=i;
            while (data[end]!='"') end++;
            section.reset();
            if (path(data,i,end,section) && section.size()<end-i) {
                encoded.write(data,begin,i-begin);
                section.writeTo(encoded);
                begin=end;
            }
            i=end;
        }
        encoded.write(data,begin,data.length-begin);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        DataOutputStream header = new DataOutputStream(bytes);
        header.writeInt(data.length);
        header.writeInt(encoded.size());
        encoded.writeTo(bytes);
        return bytes.toByteArray();
    }

    public static void main(String[] args) throws IOException {
        Path assets = Paths.get(args[0]), dest = Files.createDirectories(Paths.get(args[1]));
        long raw=0, packed=0, elapsed=0;
        for (int i=1;i<=604;i++) {
            String name=String.format(java.util.Locale.ROOT,"%03d.svg",i);
            byte[] source=Files.readAllBytes(assets.resolve(name));
            byte[] bytes=pack(source);
            long start=System.nanoTime();
            byte[] decoded=PageData.unpack(new ByteArrayInputStream(bytes));
            elapsed+=System.nanoTime()-start;
            if (!Arrays.equals(source,decoded)) throw new IOException("Page mismatch "+name);
            Files.write(dest.resolve(name+".bin"),bytes);
            raw+=source.length; packed+=bytes.length;
        }
        System.out.println("604 pages identical, bytes "+raw+" -> "+packed+", total decode ms "+elapsed/1_000_000);
    }
}
