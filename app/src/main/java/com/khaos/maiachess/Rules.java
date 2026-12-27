package com.khaos.maiachess;

import java.util.Locale;

/** Мост между интерфейсом и правилами: по начальной позиции и списку ходов отдаёт JSON. */
public final class Rules {
    private Rules() {}

    /** Сколько ходов записано в строке. */
    static int count(String moves) {
        String trimmed = moves.trim();
        return trimmed.isEmpty() ? 0 : trimmed.split("\\s+").length;
    }

    /**
     * Повторяет партию. fen пустой для обычного старта. Останавливается на первом невозможном
     * ходе, поэтому plies() может быть меньше числа переданных ходов.
     */
    public static Chess.Game replay(String fen, String moves) {
        Chess.Game game = fen.isEmpty() ? new Chess.Game() : new Chess.Game(Chess.Position.parseFen(fen));
        for (String move : moves.trim().split("\\s+")) {
            if (!move.isEmpty() && !game.playUci(move)) break;
        }
        return game;
    }

    /** Все ходы партии в обычной записи через пробел: для списка ходов при просмотре. */
    public static String sans(String fen, String moves) {
        Chess.Game game;
        try {
            game = replay(fen, moves);
        } catch (IllegalArgumentException e) {
            return "";
        }
        StringBuilder out = new StringBuilder();
        for (int ply = 0; ply < game.plies(); ply++) {
            if (ply > 0) out.append(' ');
            out.append(game.positionAt(ply).san(game.moveAt(ply)));
        }
        return out.toString();
    }

    /**
     * board: 64 символа от a1 до h8 (заглавные белые, точка пусто); legal пуст, если партия
     * окончена; check: поле короля под шахом или -1; mate: могут ли белые и чёрные поставить мат.
     * Для испорченной начальной позиции возвращает {"error": причина}.
     */
    public static String info(String fen, String moves) {
        Chess.Game game;
        try {
            game = replay(fen, moves);
        } catch (IllegalArgumentException e) {
            return "{\"error\":" + quote(e.getMessage()) + "}";
        }
        Chess.Position p = game.position();
        Chess.Status status = game.status();

        StringBuilder json = new StringBuilder("{\"board\":\"");
        for (int piece : p.board) {
            char c = piece == 0 ? '.' : ".PNBRQK".charAt(Math.abs(piece));
            json.append(piece < 0 ? Character.toLowerCase(c) : c);
        }
        json.append("\",\"white\":").append(p.white);
        json.append(",\"plies\":").append(game.plies());
        json.append(",\"mate\":[").append(p.canMate(true)).append(',').append(p.canMate(false)).append(']');
        json.append(",\"check\":").append(p.inCheck() ? p.kingSquare(p.white) : -1);
        json.append(",\"status\":\"").append(status.name().toLowerCase(Locale.ROOT));
        json.append("\",\"legal\":[");
        if (status == Chess.Status.PLAYING) {
            String comma = "";
            for (int m : p.legalMoves()) {
                json.append(comma).append('"').append(Chess.uci(m)).append('"');
                comma = ",";
            }
        }
        return json.append("]}").toString();
    }

    /** Пустая строка, если с этой позиции можно начать партию, иначе причина отказа. */
    public static String checkFen(String fen) {
        try {
            Chess.Game game = new Chess.Game(Chess.Position.parseFen(fen));
            switch (game.status()) {
                case PLAYING: return "";
                case CHECKMATE: return "В этой позиции уже мат";
                case STALEMATE: return "В этой позиции уже пат";
                default: return "В этой позиции уже ничья";
            }
        } catch (IllegalArgumentException e) {
            return e.getMessage();
        }
    }

    private static String quote(String text) {
        return '"' + String.valueOf(text).replace("\\", "\\\\").replace("\"", "\\\"") + '"';
    }
}
