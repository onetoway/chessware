package com.khaos.maiachess;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.FileOutputStream;

/** Копия модели из APK в обычный файл (ONNX Runtime нужен путь). Без Android, поэтому проверяется обычными тестами. */
final class ModelFile {
    interface Source {
        InputStream open() throws IOException;
    }

    private ModelFile() {
    }

    /**
     * Возвращает готовый файл модели. Временный .part не остаётся ни при одном исходе:
     * ни при ошибке чтения или записи (нет места, сбой APK), ни при нехватке памяти, ни если переименовать не вышло,
     * ни если от прошлого запуска остался недокопированный файл.
     */
    static File ensure(File dir, String name, long size, Source source) throws IOException {
        File target = new File(dir, name);
        File partial = new File(dir, name + ".part");
        if (target.isFile() && target.length() == size) {
            partial.delete();   // остаток прерванного копирования: модель уже на месте
            return target;
        }
        try {
            try (InputStream in = source.open(); OutputStream out = new FileOutputStream(partial)) {
                byte[] buffer = new byte[1 << 20];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            }
            if (partial.length() != size) throw new IOException("Модель скопирована не полностью");
            if (!partial.renameTo(target)) throw new IOException("Не удалось сохранить модель");
        } catch (Throwable t) {
            partial.delete();
            throw t;
        }
        return target;
    }
}
