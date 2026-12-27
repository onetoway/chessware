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
        tag(pgn, "Event", "Chessware");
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
        return movetext(pgn, game, result);
    }

    /**
     * Партия из чужого файла: заголовки остаются как были.
     *
     * @param tags строки «имя, табуляция, значение»
     */
    public static String export(String fen, String moves, String tags) {
        Chess.Game game = Rules.replay(fen, moves);
        if (game.plies() != Rules.count(moves)) {
            throw new IllegalArgumentException("В партии есть невозможный ход");
        }
        StringBuilder pgn = new StringBuilder();
        String result = "*";
        boolean position = false;
        for (String line : tags.split("\n")) {
            int tab = line.indexOf('\t');
            if (tab <= 0 || !line.substring(0, tab).matches("[A-Za-z0-9_]{1,40}")) continue;
            String name = line.substring(0, tab), value = line.substring(tab + 1);
            if (name.equals("PlyCount")) continue;
            if (name.equals("Result") && (value.equals("1-0") || value.equals("0-1") || value.equals("1/2-1/2"))) result = value;
            position |= name.equals("FEN");
            tag(pgn, name, value);
        }
        if (!fen.isEmpty() && !position) {
            tag(pgn, "SetUp", "1");
            tag(pgn, "FEN", game.positionAt(0).toFen());
        }
        return movetext(pgn, game, result);
    }

    private static String movetext(StringBuilder pgn, Chess.Game game, String result) {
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
