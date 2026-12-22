package com.khaos.maiachess;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * Копия сохранений страницы в файлах приложения.
 *
 * localStorage в WebView Chromium сбрасывает на диск с задержкой, и если процесс убит (нехватка памяти, сбой native-кода),
 * последние секунды партии пропадают. Здесь запись идёт сразу и целиком: во временный файл, fsync, затем переименование,
 * поэтому на диске всегда лежит либо прежнее, либо новое значение, но не обрывок.
 *
 * Формат файла: «MAIA1 &lt;время&gt; &lt;байт&gt;\n» и значение в UTF-8. Длина в заголовке нужна, чтобы обрезанный файл не приняли за настоящий.
 * Чистая Java, без Android: проверяется в ChessTest.
 */
final class StateStore {
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9._-]{1,32}");
    private static final String MAGIC = "MAIA1 ";
    private static final long MAX_BYTES = 4L * 1024 * 1024;

    private final File dir;

    StateStore(File dir) {
        this.dir = dir;
        dir.mkdirs();
        File[] stale = dir.listFiles((d, name) -> name.endsWith(".tmp"));
        if (stale != null) for (File f : stale) f.delete();   // недописанное от прошлого процесса
    }

    private File file(String key) {
        return key != null && KEY.matcher(key).matches() && !key.startsWith(".") ? new File(dir, key + ".state") : null;
    }

    /** Записывает значение; true только когда оно уже лежит на диске под своим именем. */
    synchronized boolean save(String key, String value, long time) {
        File target = file(key);
        if (target == null || value == null || time < 0) return false;
        byte[] body = value.getBytes(StandardCharsets.UTF_8);
        if (body.length > MAX_BYTES) return false;
        File temp = new File(dir, key + ".state.tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write((MAGIC + time + " " + body.length + "\n").getBytes(StandardCharsets.UTF_8));
                out.write(body);
                out.getFD().sync();
            }
            if (!temp.renameTo(target)) throw new IOException("rename");
            return true;
        } catch (IOException | RuntimeException e) {
            temp.delete();
            return false;
        }
    }

    /** «время\nзначение» или пустая строка, если файла нет или он повреждён. */
    synchronized String load(String key) {
        File source = file(key);
        if (source == null || !source.isFile()) return "";
        try (InputStream in = new FileInputStream(source)) {
            long size = source.length();
            if (size > MAX_BYTES + 128) return "";
            byte[] all = new byte[(int) size];
            int got = 0;
            while (got < all.length) {
                int n = in.read(all, got, all.length - got);
                if (n < 0) return "";
                got += n;
            }
            int eol = -1;
            for (int i = 0; i < Math.min(all.length, 64); i++) if (all[i] == '\n') { eol = i; break; }
            if (eol < 0) return "";
            String[] head = new String(all, 0, eol, StandardCharsets.UTF_8).split(" ");
            if (head.length != 3 || !(head[0] + " ").equals(MAGIC)) return "";
            long time = Long.parseLong(head[1]);
            long length = Long.parseLong(head[2]);
            if (time < 0 || length != all.length - eol - 1) return "";
            return time + "\n" + new String(all, eol + 1, (int) length, StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException e) {
            return "";
        }
    }
}
