package com.khaos.maiachess;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Чтение PGN из чужого файла. Каждая партия разбирается отдельно: испорченная попадает в список ошибок
 * и не мешает соседним. Комментарии, варианты и значки оценок пропускаются. Чистая Java: проверяется в ChessTest.
 */
public final class PgnImport {
    static final int MAX_BYTES = 2 * 1024 * 1024;
    static final int MAX_PLIES = 1000;
    static final int MAX_GAMES = 1000;   // файл из сотен тысяч мини-партий не должен раздувать память
    private static final int MAX_TAGS = 30, MAX_TAG_VALUE = 200, MAX_ERRORS = 20;

    private static final Pattern MOVE_NUMBER = Pattern.compile("^\\d+\\s*(\\.+|…)");
    private static final Pattern TAG = Pattern.compile("\\[\\s*([A-Za-z0-9_]{1,40})\\s+\"((?:[^\"\\\\\\r\\n]|\\\\.)*)\"\\s*\\]");
    private static final Pattern SAN = Pattern.compile("([KQRBN])?([a-h])?([1-8])?[x:-]?([a-h][1-8])(?:=?([QRBNqrbn]))?");

    static final class Game {
        private final Map<String, String> tags = new LinkedHashMap<>();
        private final List<String> words = new ArrayList<>();
        private String problem;
        String moves = "", fen = "", result = "*";

        String tag(String name) {
            String value = tags.get(name);
            return value == null ? "" : value;
        }

        /** «имя, табуляция, значение» построчно: так заголовки уходят обратно в Pgn.export. */
        String tagLines() {
            StringBuilder out = new StringBuilder();
            for (Map.Entry<String, String> t : tags.entrySet()) out.append(t.getKey()).append('\t').append(t.getValue()).append('\n');
            return out.toString();
        }
    }

    public static final class Result {
        final List<Game> games = new ArrayList<>();
        final List<String> errors = new ArrayList<>();
        int failed;
        private int seen;

        public String json() {
            StringBuilder out = new StringBuilder("{\"games\":[");
            String comma = "";
            for (Game g : games) {
                out.append(comma).append("{\"tags\":[");
                String inner = "";
                for (Map.Entry<String, String> t : g.tags.entrySet()) {
                    out.append(inner).append('[').append(quote(t.getKey())).append(',').append(quote(t.getValue())).append(']');
                    inner = ",";
                }
                out.append("],\"fen\":").append(quote(g.fen)).append(",\"moves\":").append(quote(g.moves))
                        .append(",\"result\":").append(quote(g.result)).append('}');
                comma = ",";
            }
            out.append("],\"failed\":").append(failed).append(",\"errors\":[");
            comma = "";
            for (String e : errors) {
                out.append(comma).append(quote(e));
                comma = ",";
            }
            return out.append("]}").toString();
        }
    }

    private PgnImport() {
    }

    /** Весь поток или null, если он больше MAX_BYTES. */
    static byte[] readLimited(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] chunk = new byte[1 << 16];
        for (int n; (n = in.read(chunk)) > 0; ) {
            if (all.size() + n > MAX_BYTES) return null;
            all.write(chunk, 0, n);
        }
        return all.toByteArray();
    }

    /** UTF-8, UTF-16 с BOM, а если байты не UTF-8, то Windows-1251: в ней лежат старые русские базы. */
    public static String decode(byte[] bytes) {
        if (bytes.length >= 2 && (bytes[0] == (byte) 0xFF && bytes[1] == (byte) 0xFE || bytes[0] == (byte) 0xFE && bytes[1] == (byte) 0xFF)) {
            return new String(bytes, StandardCharsets.UTF_16);
        }
        try {
            return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            return new String(bytes, Charset.forName("windows-1251"));
        }
    }

    public static Result parse(String text) {
        Result result = new Result();
        Game game = new Game();
        int depth = 0, length = text.length(), i = 0;
        Matcher tag = TAG.matcher(text);
        for (; i < length && result.games.size() < MAX_GAMES; ) {
            char c = text.charAt(i);
            boolean lineStart = i == 0 || text.charAt(i - 1) == '\n';
            if (Character.isWhitespace(c) || c == '\uFEFF') {
                i++;
            } else if (c == ';' || c == '%' && lineStart) {
                i = lineEnd(text, i);
            } else if (c == '{') {
                int close = text.indexOf('}', i + 1), next = text.indexOf("\n[", i + 1);
                // не закрыт, а дальше уже заголовки: обрываем на них, чтобы не съесть следующую партию
                if (close < 0 || next >= 0 && next < close && tag.region(next + 1, length).lookingAt()) {
                    game.problem = "незакрытый комментарий";
                    i = next < 0 ? length : next + 1;
                } else {
                    i = close + 1;
                }
            } else if (c == '(') {
                depth++;
                i++;
            } else if (c == ')') {
                if (depth > 0) depth--;
                i++;
            } else if (c == '[' && tag.region(i, length).lookingAt()) {
                if (!game.words.isEmpty() || game.problem != null && lineStart) {
                    finish(result, game, null);
                    game = new Game();
                }
                depth = 0;
                if (game.tags.size() < MAX_TAGS && !game.tags.containsKey(tag.group(1))) {
                    game.tags.put(tag.group(1), value(tag.group(2)));
                }
                i = tag.end();
            } else if (c == '[') {
                game.problem = "испорченный заголовок";
                i = lineEnd(text, i);
            } else {
                int end = i + 1;
                while (end < length && !Character.isWhitespace(text.charAt(end)) && "{}();[".indexOf(text.charAt(end)) < 0) end++;
                String word = text.substring(i, end);
                i = end;
                if (depth > 0 || c == '}') continue;
                if (word.equals("1-0") || word.equals("0-1") || word.equals("1/2-1/2") || word.equals("*")) {
                    finish(result, game, word);
                    game = new Game();
                    continue;
                }
                word = MOVE_NUMBER.matcher(word).replaceFirst("");
                if (word.isEmpty() || word.matches("\\$\\d+|[!?]+|\\d+|\\.+|e\\.p\\.|\\+-|-\\+|=")) continue;
                if (game.words.size() <= MAX_PLIES) game.words.add(word);
            }
        }
        if (result.games.size() < MAX_GAMES) {
            finish(result, game, null);
        } else {
            boolean more = false;
            for (int k = i; k < length; k++) if (!Character.isWhitespace(text.charAt(k))) { more = true; break; }
            if (more) result.errors.add("в файле больше " + MAX_GAMES + " партий: разобраны первые " + MAX_GAMES);
        }
        return result;
    }

    private static int lineEnd(String text, int from) {
        int end = text.indexOf('\n', from);
        return end < 0 ? text.length() : end + 1;
    }

    private static String value(String raw) {
        String text = raw.replaceAll("\\\\(.)", "$1").replaceAll("\\p{Cntrl}", " ");
        return text.length() > MAX_TAG_VALUE ? text.substring(0, MAX_TAG_VALUE) : text;
    }

    private static void finish(Result result, Game game, String ending) {
        if (game.tags.isEmpty() && game.words.isEmpty() && game.problem == null) return;
        int number = ++result.seen;
        String problem = game.problem;
        if (problem == null) {
            try {
                problem = replay(game);
            } catch (IllegalArgumentException e) {
                problem = e.getMessage();
            }
        }
        if (problem != null) {
            result.failed++;
            if (result.errors.size() < MAX_ERRORS) result.errors.add("партия " + number + ": " + problem);
            return;
        }
        String tagged = game.tag("Result");
        if (ending != null && !ending.equals("*")) game.result = ending;
        else if (tagged.equals("1-0") || tagged.equals("0-1") || tagged.equals("1/2-1/2")) game.result = tagged;
        result.games.add(game);
    }

    /** null, если все ходы партии разыграны по правилам; иначе причина. */
    private static String replay(Game game) {
        String variant = game.tag("Variant");
        if (!variant.isEmpty() && !variant.equalsIgnoreCase("Standard") && !variant.equalsIgnoreCase("From Position")) {
            return "вариант шахмат не поддерживается: " + variant;
        }
        Chess.Position position = Chess.Position.start();
        if (!game.tag("FEN").isEmpty()) {
            position = Chess.Position.parseFen(game.tag("FEN"));
            game.fen = position.toFen();
        }
        if (game.words.isEmpty()) return "нет ходов";
        if (game.words.size() > MAX_PLIES) return "слишком длинная партия";
        Chess.Game played = new Chess.Game(position);
        StringBuilder moves = new StringBuilder();
        for (String word : game.words) {
            int move = find(played.position(), word);
            if (move < 0) {
                String shown = word.length() > 12 ? word.substring(0, 12) : word;
                return "непонятный ход «" + shown.replaceAll("\\p{Cntrl}", " ") + "» на ходу " + played.position().fullmove;
            }
            played.play(move);
            if (moves.length() > 0) moves.append(' ');
            moves.append(Chess.uci(move));
        }
        game.moves = moves.toString();
        return null;
    }

    /** Ход по записи: короткой, избыточной или длинной. -1, если такого хода нет или подходят несколько. */
    private static int find(Chess.Position p, String word) {
        String text = word.replaceAll("[+#!?]+$", "").replaceAll("[+#!?]+(?==)", "");
        boolean shortCastle = text.equals("O-O") || text.equals("0-0"), longCastle = text.equals("O-O-O") || text.equals("0-0-0");
        Matcher m = SAN.matcher(text);
        if (!shortCastle && !longCastle && !m.matches()) return -1;
        int found = -1;
        for (int move : p.legalMoves()) {
            int from = Chess.from(move), to = Chess.to(move), type = Math.abs(p.board[from]);
            if (shortCastle || longCastle) {
                if (type == Chess.KING && to - from == (shortCastle ? 2 : -2)) return move;
                continue;
            }
            if (!Chess.squareName(to).equals(m.group(4))) continue;
            boolean fullSquare = m.group(2) != null && m.group(3) != null;
            if (m.group(1) != null) {
                if (" PNBRQK".charAt(type) != m.group(1).charAt(0)) continue;
            } else if (!fullSquare && (type != Chess.PAWN || m.group(2) == null && from % 8 != to % 8)) {
                continue;
            }
            if (m.group(2) != null && from % 8 != m.group(2).charAt(0) - 'a') continue;
            if (m.group(3) != null && from / 8 != m.group(3).charAt(0) - '1') continue;
            int promo = m.group(5) == null ? 0 : " PNBRQK".indexOf(Character.toUpperCase(m.group(5).charAt(0)));
            if (Chess.promo(move) != promo) continue;
            if (found >= 0) return -1;
            found = move;
        }
        return found;
    }

    private static String quote(String text) {
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 32 || c == '\u2028' || c == '\u2029') out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('"').toString();
    }
}
