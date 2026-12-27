package com.khaos.maiachess;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.nio.FloatBuffer;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

/**
 * Обёртка над Maia-3. Кодировка повторяет maia3/utils.py и maia3/dataset.py
 * из CSSLab/maia3: доска всегда с точки зрения того, кто ходит.
 */
public final class Maia implements AutoCloseable {
    public static final int VOCABULARY = 4096 + 256;

    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession session;
    private final Random random = new Random();

    public Maia(String modelPath, int threads) throws OrtException {
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            configure(options, threads);
            session = env.createSession(modelPath, options);
        }
    }

    /** Готовые настройки сессии: этим пользуется замерялка, чтобы сравнивать варианты с рабочими настройками. */
    Maia(String modelPath, OrtSession.SessionOptions options) throws OrtException {
        session = env.createSession(modelPath, options);
    }

    /** Рабочие настройки ONNX Runtime приложения. */
    static void configure(OrtSession.SessionOptions options, int threads) throws OrtException {
        options.setIntraOpNumThreads(threads);
        // Без этого потоки после расчёта ещё крутятся вхолостую и тратят батарею. Замер PerfBench (x86, 4 потока):
        // ответ те же 63 мс, процессорное время на ход 385 -> 204 мс, оценки ходов совпадают.
        options.addConfigEntry("session.intra_op.allow_spinning", "0");
        // План выделения памяти под известные формы тензоров держал лишние ~270 МБ резидентной памяти
        // без выигрыша по скорости (замер на эмуляторе, медиана ответа та же). Арену CPU не трогаем:
        // без неё ответ медленнее на ~40 %.
        options.setMemoryPatternOptimization(false);
        // На fp16-модели слияние LayerNorm в ONNX Runtime роняет процесс (SIGSEGV),
        // поэтому оптимизации графа выключены.
        options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.NO_OPT);
    }

    /** 64 поля x 12 каналов: PNBRQK того, кто ходит, затем PNBRQK соперника. */
    static float[] encode(Chess.Position p) {
        float[] tokens = new float[64 * 12];
        for (int s = 0; s < 64; s++) {
            int piece = p.white ? p.board[s] : -p.board[s ^ 56];
            if (piece == 0) continue;
            int channel = Math.abs(piece) - 1 + (piece > 0 ? 0 : 6);
            tokens[s * 12 + channel] = 1f;
        }
        return tokens;
    }

    static int moveIndex(int move, boolean white) {
        int flip = white ? 0 : 56;
        int from = Chess.from(move) ^ flip;
        int to = Chess.to(move) ^ flip;
        int promo = Chess.promo(move);
        if (promo == 0) return from * 64 + to;
        int piece = Chess.QUEEN - promo;   // q, r, b, n
        return 4096 + ((from % 8) * 8 + to % 8) * 4 + piece;
    }

    /** Логиты модели для каждого из ходов legal (в том же порядке). */
    public double[] scores(Chess.Position p, List<Integer> legal, int elo) throws OrtException {
        return scores(p, legal, elo, null);
    }

    private double[] scores(Chess.Position p, List<Integer> legal, int elo, Thinker.Ticket ticket) throws OrtException {
        float[] logits = policy(p, elo, ticket);
        double[] scores = new double[legal.size()];
        for (int i = 0; i < scores.length; i++) scores[i] = logits[moveIndex(legal.get(i), p.white)];
        return scores;
    }

    /** Фиксирует генератор случайных чисел (для воспроизводимых проверок). */
    public void seed(long seed) {
        random.setSeed(seed);
    }

    /** Ход с характером; Elo влияет только на вход модели. */
    public int chooseMove(Chess.Position p, int elo, Style style) throws OrtException {
        return chooseMove(p, elo, style, (Thinker.Ticket) null);
    }

    /** То же с возможностью прервать расчёт через ticket. */
    int chooseMove(Chess.Position p, int elo, Style style, Thinker.Ticket ticket) throws OrtException {
        List<Integer> legal = p.legalMoves();
        if (legal.isEmpty()) throw new IllegalStateException("Нет легальных ходов");
        return style.choose(p, legal, scores(p, legal, elo, ticket), random);
    }

    /** temperature <= 0 всегда берёт самый вероятный ход (для проверок модели). */
    public int chooseMove(Chess.Position p, int elo, float temperature) throws OrtException {
        if (temperature > 0) return chooseMove(p, elo, Style.BALANCED);
        List<Integer> legal = p.legalMoves();
        if (legal.isEmpty()) throw new IllegalStateException("Нет легальных ходов");
        double[] scores = scores(p, legal, elo);
        int best = 0;
        for (int i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
        return legal.get(best);
    }

    private float[] policy(Chess.Position p, int elo, Thinker.Ticket ticket) throws OrtException {
        float[] rating = {elo};
        try (OnnxTensor tokens = OnnxTensor.createTensor(env, FloatBuffer.wrap(encode(p)), new long[]{1, 64, 12});
             OnnxTensor self = OnnxTensor.createTensor(env, FloatBuffer.wrap(rating), new long[]{1});
             OnnxTensor oppo = OnnxTensor.createTensor(env, FloatBuffer.wrap(rating.clone()), new long[]{1});
             OrtSession.RunOptions run = new OrtSession.RunOptions()) {
            Map<String, OnnxTensor> inputs = new HashMap<>();
            inputs.put("tokens", tokens);
            inputs.put("elo_self", self);
            inputs.put("elo_oppo", oppo);
            if (ticket != null) ticket.onCancel(() -> terminate(run));
            try (OrtSession.Result result = session.run(inputs, run)) {
                float[][] logits = (float[][]) result.get("logits_move")
                        .orElseThrow(() -> new IllegalStateException("Нет выхода logits_move"))
                        .getValue();
                if (logits[0].length != VOCABULARY) {
                    throw new IllegalStateException("Неожиданный размер словаря: " + logits[0].length);
                }
                return logits[0];
            } finally {
                if (ticket != null) ticket.done();   // до закрытия run: отмена не должна тронуть закрытый объект
            }
        }
    }

    private static void terminate(OrtSession.RunOptions run) {
        try {
            run.setTerminate(true);
        } catch (OrtException ignored) {
            // не получилось прервать: расчёт дойдёт до конца, а ответ всё равно отбросят
        }
    }

    @Override
    public void close() throws OrtException {
        session.close();
    }
}
