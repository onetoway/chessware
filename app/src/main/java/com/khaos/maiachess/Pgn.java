package com.khaos.maiachess;

/** Экспорт партии в PGN. */
public final class Pgn {
    private static final int LINE = 79;

    private Pgn() {}

    /**
     * @param fen    начальная позиция, пустая строка для обычного старта
     * @param result 1-0, 0-1, 1/2-1/2 или * для незаконченной партии
     * @param extra  пары имя, значение для дополнительных тегов; пустые значения пропускаются
     */
    public static String build(String fen, String moves, String date, String round,
                               String white, String black, String result, String... extra) {
        Chess.Game game = Rules.replay(fen, moves);
        if (game.plies() != Rules.count(moves)) {
            throw new IllegalArgumentException("В партии есть невозможный ход");
        }
        if (!result.equals("1-0") && !result.equals("0-1") && !result.equals("1/2-1/2")) result = "*";

        StringBuilder pgn = new StringBuilder();
        tag(pgn, "Event", "Maia Chess");
        tag(pgn, "Site", "Android");
        tag(pgn, "Date", date);
        tag(pgn, "Round", round);
        tag(pgn, "White", white);
        tag(pgn, "Black", black);
        tag(pgn, "Result", result);
        for (int i = 0; i + 1 < extra.length; i += 2) {
            if (!extra[i + 1].isEmpty()) tag(pgn, extra[i], extra[i + 1]);
        }
        if (!fen.isEmpty()) {
            tag(pgn, "SetUp", "1");
            tag(pgn, "FEN", game.positionAt(0).toFen());
        }
        tag(pgn, "PlyCount", String.valueOf(game.plies()));
        pgn.append('\n');

        StringBuilder line = new StringBuilder();
        for (int ply = 0; ply < game.plies(); ply++) {
            Chess.Position p = game.positionAt(ply);
            if (p.white) word(pgn, line, p.fullmove + ".");
            else if (ply == 0) word(pgn, line, p.fullmove + "...");
            word(pgn, line, p.san(game.moveAt(ply)));
        }
        word(pgn, line, result);
        return pgn.append(line).append('\n').toString();
    }

    private static void tag(StringBuilder pgn, String name, String value) {
        String safe = value.replaceAll("[\\r\\n\\t]", " ").replace("\\", "\\\\").replace("\"", "\\\"");
        pgn.append('[').append(name).append(" \"").append(safe).append("\"]\n");
    }

    private static void word(StringBuilder pgn, StringBuilder line, String word) {
        if (line.length() + word.length() + 1 > LINE) {
            pgn.append(line).append('\n');
            line.setLength(0);
        }
        if (line.length() > 0) line.append(' ');
        line.append(word);
    }
}
