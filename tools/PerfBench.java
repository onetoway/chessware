package com.khaos.maiachess;

import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.io.BufferedReader;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Замеряет варианты настроек ONNX Runtime на настоящей модели. Это компьютер x86, не телефон: числа годятся
 * только для сравнения вариантов между собой. Каждый замер идёт в отдельном процессе, поэтому память вариантов
 * не смешивается, а падение одного (оптимизации графа роняли fp16-модель) не роняет остальные.
 *
 * PerfBench модель                    — все варианты по кругу, в конце сводка
 * PerfBench модель номер файл         — один замер (так программа запускает сама себя; номер, а не имя:
 *                                       русский аргумент дочернему процессу при локали без UTF-8 приходит испорченным)
 */
public final class PerfBench {
    private static final String BASE = "рабочие";
    private static final int ROUNDS = 3;
    private static final String GAME = "e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6"
            + " c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8";

    private interface Change {
        void apply(OrtSession.SessionOptions options) throws OrtException;
    }

    private static Map<String, Change> variants() {
        Map<String, Change> v = new LinkedHashMap<>();
        v.put(BASE, o -> { });
        v.put("1-поток", o -> o.setIntraOpNumThreads(1));
        v.put("2-потока", o -> o.setIntraOpNumThreads(2));
        v.put("с-ожиданием-в-цикле", o -> o.addConfigEntry("session.intra_op.allow_spinning", "1"));
        v.put("базовые-оптимизации", o -> o.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT));
        v.put("без-арены", o -> o.setCPUArenaAllocator(false));
        v.put("с-планом-памяти", o -> o.setMemoryPatternOptimization(true));
        return v;
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 3) one(args[0], Integer.parseInt(args[1]), new File(args[2]));
        else all(args[0]);
    }

    private static int threads() {
        return Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
    }

    private static void one(String model, int variant, File reference) throws Exception {
        List<Chess.Position> positions = new ArrayList<>();
        String[] moves = GAME.split(" ");
        for (int n = 0; n <= moves.length; n++) {
            positions.add(Rules.replay("", String.join(" ", Arrays.copyOf(moves, n))).position());
        }
        long started = System.nanoTime();
        // сначала окружение: вариант, переписывающий уже заданный параметр, пишет предупреждение в журнал ONNX,
        // а без окружения журнала ещё нет и процесс падает с кодом 134
        OrtEnvironment.getEnvironment();
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            Maia.configure(options, threads());
            new ArrayList<>(variants().values()).get(variant).apply(options);
            try (Maia maia = new Maia(model, options)) {
                double load = ms(started);
                List<double[]> scores = new ArrayList<>();
                long first = System.nanoTime();
                scores.add(maia.scores(positions.get(0), positions.get(0).legalMoves(), 1500));
                double firstMs = ms(first);
                double[] times = new double[positions.size() - 1];
                long cpu = cpuNanos();
                for (int i = 1; i < positions.size(); i++) {
                    Thread.sleep(100);   // как в партии: между ходами процессор должен отдыхать
                    Chess.Position p = positions.get(i);
                    long t = System.nanoTime();
                    scores.add(maia.scores(p, p.legalMoves(), 1500));
                    times[i - 1] = ms(t);
                }
                Thread.sleep(100);
                double cpuPerMove = (cpuNanos() - cpu) / 1e6 / times.length;
                Arrays.sort(times);
                System.out.println("RESULT " + load + " " + firstMs + " " + times[times.length / 2] + " "
                        + times[times.length * 9 / 10] + " " + cpuPerMove + " " + residentMb() + " " + difference(scores, reference));
            }
        }
    }

    /** Наибольшее отличие оценок ходов от рабочих настроек; первый замер рабочих настроек записывает эталон. */
    private static double difference(List<double[]> scores, File reference) throws IOException {
        if (!reference.isFile() || reference.length() == 0) {
            try (DataOutputStream out = new DataOutputStream(new FileOutputStream(reference))) {
                for (double[] row : scores) for (double s : row) out.writeDouble(s);
            }
            return 0;
        }
        double worst = 0;
        try (DataInputStream in = new DataInputStream(new FileInputStream(reference))) {
            for (double[] row : scores) for (double s : row) worst = Math.max(worst, Math.abs(s - in.readDouble()));
        }
        return worst;
    }

    private static double ms(long since) {
        return (System.nanoTime() - since) / 1e6;
    }

    private static long cpuNanos() {
        return ProcessHandle.current().info().totalCpuDuration().map(java.time.Duration::toNanos).orElse(0L);
    }

    private static long residentMb() throws IOException {
        Path status = Path.of("/proc/self/status");
        if (Files.isReadable(status)) {
            for (String line : Files.readAllLines(status)) {
                if (line.startsWith("VmRSS:")) return Long.parseLong(line.replaceAll("\\D", "")) / 1024;
            }
        }
        return 0;
    }

    private static void all(String model) throws Exception {
        File reference = File.createTempFile("maia-reference", ".bin");
        reference.deleteOnExit();
        System.out.println("Замер ONNX Runtime (компьютер, не телефон): ядер " + Runtime.getRuntime().availableProcessors()
                + ", рабочих потоков " + threads() + ", кругов " + ROUNDS);
        Map<String, List<double[]>> results = new LinkedHashMap<>();
        Map<String, Integer> failed = new LinkedHashMap<>();
        for (int round = 1; round <= ROUNDS; round++) {
            for (String name : variants().keySet()) {
                Process child = new ProcessBuilder(System.getProperty("java.home") + "/bin/java", "-Dstdout.encoding=UTF-8",
                        "-cp", System.getProperty("java.class.path"),
                        PerfBench.class.getName(), model, String.valueOf(new ArrayList<>(variants().keySet()).indexOf(name)),
                        reference.getPath()).redirectErrorStream(true).start();
                double[] result = null;
                List<String> tail = new ArrayList<>();
                try (BufferedReader out = new BufferedReader(new InputStreamReader(child.getInputStream(), StandardCharsets.UTF_8))) {
                    for (String line; (line = out.readLine()) != null; ) {
                        if (line.startsWith("RESULT ")) result = Arrays.stream(line.substring(7).split(" ")).mapToDouble(Double::parseDouble).toArray();
                        else {
                            tail.add(line);
                            if (tail.size() > 8) tail.remove(0);
                        }
                    }
                }
                int code = child.waitFor();
                if (code != 0 || result == null) {
                    System.out.println("вариант " + name + " (круг " + round + "): не работает, код " + code);
                    for (String line : tail) System.out.println("    " + line);
                    failed.put(name, code);
                    if (name.equals(BASE)) throw new AssertionError("рабочие настройки не отработали");
                } else {
                    results.computeIfAbsent(name, k -> new ArrayList<>()).add(result);
                }
            }
        }
        System.out.println("ИТОГ (медианы по кругам): вариант | загрузка мс | первый ответ мс | ответ мс | p90 мс | CPU на ход мс | RSS МБ | отличие оценок");
        for (String name : variants().keySet()) {
            List<double[]> rows = results.get(name);
            if (failed.containsKey(name) || rows == null) {
                System.out.println("ИТОГ " + name + " | не работает (код " + failed.get(name) + ")");
                continue;
            }
            StringBuilder line = new StringBuilder("ИТОГ " + name);
            for (int column = 0; column < 7; column++) {
                final int c = column;
                double[] values = rows.stream().mapToDouble(r -> r[c]).sorted().toArray();
                double value = column == 6 ? values[values.length - 1] : values[values.length / 2];
                line.append(" | ").append(column == 6 ? String.format(java.util.Locale.ROOT, "%.5f", value) : String.valueOf(Math.round(value)));
            }
            System.out.println(line);
        }
    }
}
