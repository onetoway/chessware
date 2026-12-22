package com.khaos.maiachess;

import java.util.List;
import java.util.Random;

/**
 * Характер Maia: как из логитов модели получить вероятности ходов.
 *
 * <p>Модель одна и та же, Elo по-прежнему подаётся только на её вход. Характер работает после модели и
 * использует лишь то, что реально есть: температуру сэмплирования, отсечение маловероятного хвоста и
 * небольшую добавку к логиту хода по простому признаку (шах, взятие, рокировка, фигура остаётся под боем).
 * Суммарная добавка не больше 2 логитов, поэтому невероятный ход (логит на 5-8 ниже лучшего) ими не становится
 * вероятным: характер сдвигает выбор среди правдоподобных ходов, а не заменяет решения модели.
 * BALANCED в точности повторяет поведение Build 8.
 */
public enum Style {
    BALANCED("balanced", 1.0, Double.POSITIVE_INFINITY, 0, 0, 0, 0, 0),
    AGGRESSIVE("aggressive", 1.0, Double.POSITIVE_INFINITY, 1.0, 0.6, 0.3, 0, 0),
    SOLID("solid", 1.0, Double.POSITIVE_INFINITY, 0, 0, 0, 1.0, -1.2),
    EXPERIMENTAL("experimental", 1.35, 3.0, 0, 0, 0, 0, 0);

    public final String id;
    /** Температура softmax; 1 = распределение ходов людей этого рейтинга. */
    public final double temperature;
    /** Ходы, чей логит ниже лучшего больше чем на это число, не выбираются. */
    public final double tail;
    final double check, capture, advance, castle, hanging;

    Style(String id, double temperature, double tail, double check, double capture, double advance,
          double castle, double hanging) {
        this.id = id;
        this.temperature = temperature;
        this.tail = tail;
        this.check = check;
        this.capture = capture;
        this.advance = advance;
        this.castle = castle;
        this.hanging = hanging;
    }

    /** Пустая строка (сохранение Build 8) означает BALANCED; неизвестное имя - ошибка, а не молчаливая замена. */
    public static Style parse(String id) {
        if (id == null || id.isEmpty()) return BALANCED;
        for (Style s : values()) if (s.id.equals(id)) return s;
        throw new IllegalArgumentException("Неизвестный характер: " + id);
    }

    /** Добавка к логиту хода из-за характера (0 у BALANCED и EXPERIMENTAL). */
    double bonus(Chess.Position p, int move) {
        if (check == 0 && capture == 0 && advance == 0 && castle == 0 && hanging == 0) return 0;
        int from = Chess.from(move), to = Chess.to(move), type = Math.abs(p.board[from]);
        double bonus = 0;
        boolean isCapture = p.board[to] != 0 || type == Chess.PAWN && from % 8 != to % 8;
        if (isCapture) bonus += capture;
        if (type == Chess.KING && Math.abs(to - from) == 2) bonus += castle;
        int rank = p.white ? to / 8 : 7 - to / 8;
        if (type == Chess.PAWN && rank >= 4) bonus += advance;
        if (check != 0 || hanging != 0) {
            Chess.Position after = p.apply(move);
            if (check != 0 && after.inCheck()) bonus += check;
            // фигура осталась под боем, а защитить её нечем (взятие пешкой или короля оставляем в покое)
            if (hanging != 0 && type != Chess.PAWN && type != Chess.KING
                    && after.attacked(to, !p.white) && !after.attacked(to, p.white)) bonus += hanging;
        }
        return bonus;
    }

    /** Вероятности ходов; сумма равна 1. logits[i] - логит модели для legal[i]. */
    public double[] distribution(Chess.Position p, List<Integer> legal, double[] logits) {
        int n = legal.size();
        double best = Double.NEGATIVE_INFINITY;
        for (double l : logits) best = Math.max(best, l);
        double[] weights = new double[n];
        double max = Double.NEGATIVE_INFINITY;
        for (int i = 0; i < n; i++) {
            if (best - logits[i] > tail) {
                weights[i] = Double.NaN;   // хвост отсечён
                continue;
            }
            weights[i] = (logits[i] + bonus(p, legal.get(i))) / temperature;
            max = Math.max(max, weights[i]);
        }
        double sum = 0;
        for (int i = 0; i < n; i++) {
            weights[i] = Double.isNaN(weights[i]) ? 0 : Math.exp(weights[i] - max);
            sum += weights[i];
        }
        for (int i = 0; i < n; i++) weights[i] /= sum;
        return weights;
    }

    public int choose(Chess.Position p, List<Integer> legal, double[] logits, Random random) {
        double[] probabilities = distribution(p, legal, logits);
        double pick = random.nextDouble();
        for (int i = 0; i < probabilities.length; i++) {
            pick -= probabilities[i];
            if (pick <= 0 && probabilities[i] > 0) return legal.get(i);
        }
        int best = 0;   // остаток от округления
        for (int i = 1; i < probabilities.length; i++) if (probabilities[i] > probabilities[best]) best = i;
        return legal.get(best);
    }
}
