package com.khaos.maiachess;

/** Проверяет на настоящей модели, что кодировка доски и ходов не перепутана. */
public final class SmokeTest {
    public static void main(String[] args) throws Exception {
        try (Maia maia = new Maia(args[0], 4)) {
            expect(maia, "первый ход белых", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
                    "e2e4", "d2d4", "g1f3", "c2c4");
            expect(maia, "ответ чёрных на 1.e4", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
                    "e7e5", "c7c5", "e7e6", "c7c6", "d7d5");
            expect(maia, "белые берут зевнутого ферзя", "rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1",
                    "f3g5");
            expect(maia, "чёрные берут зевнутого ферзя", "rnbqkb1r/pppp1ppp/5n2/4p3/4P1Q1/8/PPPP1PPP/RNB1KBNR b KQkq - 0 1",
                    "f6g4");
            cancelled(maia);
            expect(maia, "после прерванного расчёта модель отвечает", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
                    "e2e4", "d2d4", "g1f3", "c2c4");
        }
    }

    private static void cancelled(Maia maia) {
        Thinker.Ticket ticket = new Thinker.Ticket();
        ticket.cancel();
        try {
            maia.chooseMove(Chess.Position.start(), 1500, Style.BALANCED, ticket);
            throw new AssertionError("Отменённый расчёт всё равно дошёл до ответа");
        } catch (ai.onnxruntime.OrtException expected) {
            System.out.println("отменённый расчёт прерван: " + expected.getMessage());
        }
    }

    private static void expect(Maia maia, String name, String fen, String... allowed) throws Exception {
        long started = System.currentTimeMillis();
        String move = Chess.uci(maia.chooseMove(Chess.Position.fromFen(fen), 1500, 0f));
        System.out.println(name + ": " + move + " (" + (System.currentTimeMillis() - started) + " мс)");
        for (String a : allowed) if (a.equals(move)) return;
        throw new AssertionError("Подозрительный ход " + move + " в проверке «" + name + "»");
    }
}
