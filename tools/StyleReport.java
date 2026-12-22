package com.khaos.maiachess;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

/**
 * Меряет характеры на настоящей модели: на одних и тех же позициях и логитах считает точные ожидания
 * (без сэмплирования, поэтому без шума) для каждого Elo и характера. java StyleReport модель.onnx
 */
public final class StyleReport {
    static final int[] ELOS = {800, 1500, 2200};

    public static void main(String[] args) throws Exception {
        int failures = 0;
        try (Maia maia = new Maia(args[0], 4)) {
            maia.seed(2026);
            List<Chess.Position> positions = positions(maia, new Random(2026), 120);
            System.out.printf("%d позиций%n", positions.size());
            System.out.println("Elo   характер       top1   потеря  шах   взятие  рокир.  под боем");
            double[][][] table = new double[ELOS.length][Style.values().length][];
            for (int e = 0; e < ELOS.length; e++) {
                List<double[]> logits = new ArrayList<>();
                List<List<Integer>> legals = new ArrayList<>();
                for (Chess.Position p : positions) {
                    List<Integer> legal = p.legalMoves();
                    legals.add(legal);
                    logits.add(maia.scores(p, legal, ELOS[e]));
                }
                for (Style style : Style.values()) {
                    double[] sum = new double[6];
                    for (int i = 0; i < positions.size(); i++) {
                        Chess.Position p = positions.get(i);
                        List<Integer> legal = legals.get(i);
                        double[] l = logits.get(i), d = style.distribution(p, legal, l);
                        double best = Double.NEGATIVE_INFINITY;
                        int top = 0;
                        for (int k = 0; k < l.length; k++) if (l[k] > best) { best = l[k]; top = k; }
                        sum[0] += d[top];
                        for (int k = 0; k < d.length; k++) {
                            int m = legal.get(k);
                            sum[1] += d[k] * (best - l[k]);
                            Chess.Position after = p.apply(m);
                            int from = Chess.from(m), to = Chess.to(m), type = Math.abs(p.board[from]);
                            if (after.inCheck()) sum[2] += d[k];
                            if (p.board[to] != 0 || type == Chess.PAWN && from % 8 != to % 8) sum[3] += d[k];
                            if (type == Chess.KING && Math.abs(to - from) == 2) sum[4] += d[k];
                            if (type != Chess.PAWN && type != Chess.KING && after.attacked(to, !p.white) && !after.attacked(to, p.white)) sum[5] += d[k];
                        }
                    }
                    double n = positions.size();
                    for (int k = 0; k < sum.length; k++) sum[k] /= n;
                    table[e][style.ordinal()] = sum;
                    System.out.printf("%-5d %-14s %.3f  %.3f   %.3f %.3f   %.3f   %.3f%n", ELOS[e], style.id, sum[0], sum[1], sum[2], sum[3], sum[4], sum[5]);
                }
            }
            for (int e = 0; e < ELOS.length; e++) {
                double[] bal = table[e][Style.BALANCED.ordinal()], agg = table[e][Style.AGGRESSIVE.ordinal()],
                        sol = table[e][Style.SOLID.ordinal()], exp = table[e][Style.EXPERIMENTAL.ordinal()];
                String at = " при " + ELOS[e] + " Elo";
                failures += check("aggressive чаще шахует и берёт" + at, agg[2] > bal[2] && agg[3] > bal[3]);
                failures += check("solid чаще рокируется" + at, sol[4] > bal[4]);
                failures += check("solid реже оставляет фигуры под боем" + at, sol[5] < bal[5]);
                failures += check("experimental менее предсказуем, чем balanced" + at, exp[0] < bal[0]);
                for (Style s : Style.values()) {
                    double loss = table[e][s.ordinal()][1];
                    failures += check(s.id + ": средняя потеря логита не больше 1.5x balanced" + at, loss <= 1.5 * bal[1] + 0.05);
                }
            }
        }
        if (failures > 0) throw new AssertionError(failures + " проверок характеров не прошли");
    }

    static int check(String name, boolean ok) {
        System.out.println((ok ? "  ok   " : "  FAIL ") + name);
        return ok ? 0 : 1;
    }

    /** Позиции из партий, которые сама Maia (1500, balanced) играет сама с собой после случайного начала. */
    static List<Chess.Position> positions(Maia maia, Random random, int count) throws Exception {
        List<Chess.Position> result = new ArrayList<>();
        while (result.size() < count) {
            Chess.Game game = new Chess.Game();
            int plies = 8 + random.nextInt(40);
            for (int i = 0; i < plies && game.status() == Chess.Status.PLAYING; i++) {
                List<Integer> legal = game.position().legalMoves();
                game.play(i < 4 ? legal.get(random.nextInt(legal.size())) : maia.chooseMove(game.position(), 1500, Style.BALANCED));
            }
            if (game.status() == Chess.Status.PLAYING && game.position().legalMoves().size() >= 8) result.add(game.position());
        }
        return result;
    }
}
