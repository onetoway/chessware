package com.khaos.maiachess;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * Генератор для сверки с python-chess (tools/diff_check.py): случайные партии из обычной и из
 * случайных эндшпильных позиций, на каждом полуходе позиция, статус, флаги матовых шансов,
 * ходы и SAN, плюс PGN, а также испорченные FEN с вердиктом нашего разбора.
 * Печатает по одному JSON на строку: java DiffGen [семя] [партий].
 */
public final class DiffGen {
    private static final Random RNG = new Random();

    public static void main(String[] args) {
        RNG.setSeed(args.length > 0 ? Long.parseLong(args[0]) : 1);
        int games = args.length > 1 ? Integer.parseInt(args[1]) : 300;
        for (int i = 0; i < games; i++) {
            String fen = i % 3 == 0 ? "" : randomEndgame();
            printGame(fen, i);
        }
        for (int i = 0; i < 1500; i++) printFen(mutate(randomFenSource()));
    }

    private static String randomFenSource() {
        // позиция из середины случайной партии: настоящие рокировки, взятия на проходе и т. д.
        Chess.Game game = new Chess.Game();
        int plies = RNG.nextInt(60);
        for (int i = 0; i < plies && game.status() == Chess.Status.PLAYING; i++) {
            List<Integer> legal = game.position().legalMoves();
            game.play(legal.get(RNG.nextInt(legal.size())));
        }
        return game.position().toFen();
    }

    private static String mutate(String fen) {
        char[] c = fen.toCharArray();
        String alphabet = "pnbrqkPNBRQK12345678/ wb-KQkqa36";
        int edits = 1 + RNG.nextInt(3);
        for (int i = 0; i < edits; i++) c[RNG.nextInt(c.length)] = alphabet.charAt(RNG.nextInt(alphabet.length()));
        return new String(c);
    }

    private static void printFen(String fen) {
        String error = Rules.checkFen(fen);
        System.out.println("{\"kind\":\"fen\",\"fen\":" + q(fen) + ",\"ok\":" + error.isEmpty() + ",\"error\":" + q(error) + "}");
    }

    private static String randomEndgame() {
        String kinds = "NBRQPNBP";
        while (true) {
            int[] board = new int[64];
            place(board, Chess.KING);
            place(board, -Chess.KING);
            for (int side = 0; side < 2; side++) {
                int extra = RNG.nextInt(5);
                for (int i = 0; i < extra; i++) {
                    int type = " PNBRQK".indexOf(kinds.charAt(RNG.nextInt(kinds.length())));
                    place(board, side == 0 ? type : -type);
                }
            }
            StringBuilder sb = new StringBuilder();
            for (int r = 7; r >= 0; r--) {
                int empty = 0;
                for (int f = 0; f < 8; f++) {
                    int p = board[r * 8 + f];
                    if (p == 0) { empty++; continue; }
                    if (empty > 0) sb.append(empty);
                    empty = 0;
                    char ch = " PNBRQK".charAt(Math.abs(p));
                    sb.append(p > 0 ? ch : Character.toLowerCase(ch));
                }
                if (empty > 0) sb.append(empty);
                if (r > 0) sb.append('/');
            }
            String fen = sb + (RNG.nextBoolean() ? " w" : " b") + " - - 0 1";
            if (Rules.checkFen(fen).isEmpty()) return fen;
        }
    }

    private static void place(int[] board, int piece) {
        while (true) {
            int s = RNG.nextInt(64);
            boolean pawn = Math.abs(piece) == Chess.PAWN;
            if (board[s] == 0 && !(pawn && (s < 8 || s >= 56))) { board[s] = piece; return; }
        }
    }

    private static void printGame(String fen, int index) {
        Chess.Game game = fen.isEmpty() ? new Chess.Game() : new Chess.Game(Chess.Position.parseFen(fen));
        List<String> moves = new ArrayList<>(), san = new ArrayList<>(), positions = new ArrayList<>();
        int limit = 40 + RNG.nextInt(260);
        while (true) {
            Chess.Position p = game.position();
            List<String> legal = new ArrayList<>();
            for (int m : p.legalMoves()) legal.add(Chess.uci(m));
            Collections.sort(legal);
            Chess.Status status = game.status();
            positions.add("{\"fen\":" + q(p.toFen()) + ",\"status\":\"" + status + "\",\"white\":" + p.canMate(true)
                    + ",\"black\":" + p.canMate(false) + ",\"legal\":" + array(legal) + "}");
            if (status != Chess.Status.PLAYING || game.plies() >= limit) break;
            List<Integer> all = p.legalMoves();
            int m = all.get(RNG.nextInt(all.size()));
            san.add(p.san(m));
            moves.add(Chess.uci(m));
            game.play(m);
        }
        String start = fen.isEmpty() ? "" : fen;
        String text;
        try {
            text = Pgn.build(start, String.join(" ", moves), "2026.12.18", String.valueOf(index + 1), "Player", "Maia 3 (1500)",
                    "*", "BlackElo", "1500", "TimeControl", "300+0");
        } catch (IllegalArgumentException e) {
            text = "ERROR " + e.getMessage();
        }
        System.out.println("{\"kind\":\"game\",\"fen\":" + q(start) + ",\"moves\":" + array(moves) + ",\"san\":" + array(san)
                + ",\"positions\":[" + String.join(",", positions) + "],\"pgn\":" + q(text) + "}");
    }

    private static String array(List<String> items) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < items.size(); i++) sb.append(i > 0 ? "," : "").append(q(items.get(i)));
        return sb.append(']').toString();
    }

    private static String q(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c < 32) sb.append(String.format("\\u%04x", (int) c));
            else sb.append(c);
        }
        return sb.append('"').toString();
    }
}
