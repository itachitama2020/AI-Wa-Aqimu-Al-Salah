package org.aqimu.tilawa;

import java.io.IOException;
import java.io.InputStream;

/** Restores the exact SVG bytes. Called on the WebView resource worker. */
public final class PageData {
    private PageData() {}

    public static byte[] unpack(InputStream input) throws IOException {
        java.io.DataInputStream stream = new java.io.DataInputStream(input);
        int size = stream.readInt(), packed = stream.readInt();
        if (size <= 0 || size > 4_000_000 || packed <= 0 || packed > size)
            throw new IOException("Page size");
        byte[] source = new byte[packed], result = new byte[size];
        stream.readFully(source);
        int p = 0, w = 0;
        while (p < packed) {
            int begin = p;
            while (p < packed && source[p] != 0) p++;
            System.arraycopy(source, begin, result, w, p - begin);
            w += p - begin;
            if (p == packed) break;
            p++;
            int x = 0, y = 0;
            boolean horizontal = true, space = false;
            while (true) {
                int code = source[p++] & 255;
                if (code == 250) break;
                if (code > 250) {
                    char op = "MLQHV".charAt(code - 251);
                    result[w++] = (byte)op;
                    horizontal = op != 'V';
                    space = false;
                    continue;
                }
                if (code == 248) {
                    result[w++] = 'Z';
                    space = false;
                    continue;
                }
                boolean decimal = code == 249;
                if (decimal) code = source[p++] & 255;
                if (code == 247) code = ((source[p++] & 255) << 8) | (source[p++] & 255);
                else if (code >= 227) code = ((code - 227) << 8) | (source[p++] & 255);
                int delta = (code >>> 1) ^ -(code & 1);
                int n;
                if (horizontal) { x += delta; n = x; }
                else { y += delta; n = y; }
                horizontal = !horizontal;
                if (space) result[w++] = ' ';
                space = true;
                if (n < 0) { result[w++] = '-'; n = -n; }
                int v = n >>> 1;
                if (v >= 10000) result[w++] = (byte)('0' + v / 10000);
                if (v >= 1000) result[w++] = (byte)('0' + v / 1000 % 10);
                if (v >= 100) result[w++] = (byte)('0' + v / 100 % 10);
                if (v >= 10) result[w++] = (byte)('0' + v / 10 % 10);
                result[w++] = (byte)('0' + v % 10);
                if ((n & 1) != 0 || decimal) {
                    result[w++] = '.';
                    result[w++] = (byte)((n & 1) == 0 ? '0' : '5');
                }
            }
        }
        if (w != size) throw new IOException("Incomplete page");
        return result;
    }
}
