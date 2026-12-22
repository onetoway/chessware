package com.khaos.maiachess;

import java.util.ArrayList;
import java.util.List;

/** Правила шахмат. Поля: a1 = 0, h1 = 7, a8 = 56. Белые фигуры > 0, чёрные < 0. */
public final class Chess {
    public static final int PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;

    private static final int[][] KNIGHT_STEPS =
            {{1, 2}, {2, 1}, {2, -1}, {1, -2}, {-1, -2}, {-2, -1}, {-2, 1}, {-1, 2}};
    private static final int[][] DIAGONAL = {{1, 1}, {1, -1}, {-1, -1}, {-1, 1}};
    private static final int[][] STRAIGHT = {{1, 0}, {0, -1}, {-1, 0}, {0, 1}};

    private Chess() {}

    public static int move(int from, int to, int promo) { return from | (to << 6) | (promo << 12); }
    public static int from(int move) { return move & 63; }
    public static int to(int move) { return (move >> 6) & 63; }
    public static int promo(int move) { return move >> 12; }

    public static String squareName(int s) {
        return "" + (char) ('a' + s % 8) + (char) ('1' + s / 8);
    }

    public static String uci(int m) {
        String p = promo(m) == 0 ? "" : String.valueOf(" pnbrqk".charAt(promo(m)));
        return squareName(from(m)) + squareName(to(m)) + p;
    }

    public static final class Position {
        public final int[] board = new int[64];
        public boolean white = true;
        int castle;      // 1 = O-O белых, 2 = O-O-O белых, 4 = O-O чёрных, 8 = O-O-O чёрных
        int ep = -1;     // поле взятия на проходе
        int halfmove;    // для правила 50 ходов
        int fullmove = 1;

        public static Position start() {
            return fromFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
        }

        public static Position fromFen(String fen) {
            String[] f = fen.trim().split("\\s+");
            Position p = new Position();
            int rank = 7, file = 0;
            for (char c : f[0].toCharArray()) {
                if (c == '/') { rank--; file = 0; }
                else if (Character.isDigit(c)) file += c - '0';
                else {
                    int type = "pnbrqk".indexOf(Character.toLowerCase(c)) + 1;
                    p.board[rank * 8 + file++] = Character.isUpperCase(c) ? type : -type;
                }
            }
            p.white = f[1].equals("w");
            if (f[2].contains("K")) p.castle |= 1;
            if (f[2].contains("Q")) p.castle |= 2;
            if (f[2].contains("k")) p.castle |= 4;
            if (f[2].contains("q")) p.castle |= 8;
            if (!f[3].equals("-")) p.ep = (f[3].charAt(1) - '1') * 8 + (f[3].charAt(0) - 'a');
            if (f.length > 4) p.halfmove = Integer.parseInt(f[4]);
            if (f.length > 5) p.fullmove = Integer.parseInt(f[5]);
            return p;
        }

        /** Разбор FEN от пользователя: бросает IllegalArgumentException с понятной причиной. */
        public static Position parseFen(String fen) {
            require(fen != null && !fen.trim().isEmpty(), "Пустая строка");
            require(fen.trim().length() <= 120, "Слишком длинная строка");
            String[] f = fen.trim().split("\\s+");
            require(f.length >= 4 && f.length <= 6, "В FEN должно быть от 4 до 6 полей через пробел");

            String[] ranks = f[0].split("/", -1);
            require(ranks.length == 8, "В расстановке должно быть 8 горизонталей");
            for (int i = 0; i < 8; i++) {
                int width = 0;
                boolean digit = false;
                for (char c : ranks[i].toCharArray()) {
                    if (c >= '1' && c <= '8') {
                        require(!digit, "Две цифры подряд в расстановке");
                        width += c - '0';
                        digit = true;
                    } else {
                        require("pnbrqkPNBRQK".indexOf(c) >= 0, "Неизвестный символ в расстановке: " + c);
                        width++;
                        digit = false;
                    }
                }
                require(width == 8, "В горизонтали " + (8 - i) + " не 8 полей");
            }
            require(f[1].equals("w") || f[1].equals("b"), "Очередь хода: w или b");
            require(f[2].equals("-") || f[2].matches("(?!.*(.).*\\1)[KQkq]{1,4}"), "Неверная запись рокировок");
            require(f[3].matches("-|[a-h][36]"), "Неверное поле взятия на проходе");
            require(f.length < 5 || f[4].matches("\\d{1,3}"), "Неверный счётчик полуходов");
            require(f.length < 6 || f[5].matches("[1-9]\\d{0,3}"), "Неверный номер хода");

            Position p = fromFen(fen);
            p.checkMaterial(true);
            p.checkMaterial(false);
            for (int s = 0; s < 8; s++) {
                require(Math.abs(p.board[s]) != PAWN && Math.abs(p.board[56 + s]) != PAWN,
                        "Пешка на крайней горизонтали");
            }
            require((p.castle & 1) == 0 || p.board[4] == KING && p.board[7] == ROOK,
                    "Короткая рокировка белых невозможна: король или ладья не на месте");
            require((p.castle & 2) == 0 || p.board[4] == KING && p.board[0] == ROOK,
                    "Длинная рокировка белых невозможна: король или ладья не на месте");
            require((p.castle & 4) == 0 || p.board[60] == -KING && p.board[63] == -ROOK,
                    "Короткая рокировка чёрных невозможна: король или ладья не на месте");
            require((p.castle & 8) == 0 || p.board[60] == -KING && p.board[56] == -ROOK,
                    "Длинная рокировка чёрных невозможна: король или ладья не на месте");
            if (p.ep >= 0) {
                int dir = p.white ? -8 : 8;   // куда смотрит пешка, которая только что прыгнула
                require(p.ep / 8 == (p.white ? 5 : 2)
                                && p.board[p.ep] == 0 && p.board[p.ep - dir] == 0
                                && p.board[p.ep + dir] == (p.white ? -PAWN : PAWN),
                        "Взятие на проходе не соответствует расстановке");
            }
            require(!p.attacked(p.kingSquare(!p.white), p.white), "Король того, кто не ходит, под шахом");
            p.checkChecks();
            return p;
        }

        private void checkMaterial(boolean ofWhite) {
            int[] count = new int[7];
            int total = 0;
            for (int piece : board) {
                if (ofWhite ? piece > 0 : piece < 0) {
                    count[Math.abs(piece)]++;
                    total++;
                }
            }
            String side = ofWhite ? "белых" : "чёрных";
            require(count[KING] == 1, "У " + side + " должен быть ровно один король");
            int promoted = Math.max(0, count[QUEEN] - 1) + Math.max(0, count[ROOK] - 2)
                    + Math.max(0, count[BISHOP] - 2) + Math.max(0, count[KNIGHT] - 2);
            require(total <= 16 && count[PAWN] + promoted <= 8, "У " + side + " слишком много фигур");
        }

        /** Поля фигур, дающих шах королю того, чей ход. */
        private List<Integer> checkerSquares() {
            Position other = copy();
            other.white = !white;
            int king = kingSquare(white);
            List<Integer> from = new ArrayList<>();
            for (int m : other.pseudoMoves()) if (Chess.to(m) == king && !from.contains(Chess.from(m))) from.add(Chess.from(m));
            return from;
        }

        private static boolean aligned(int a, int b, int c) {
            return ((b % 8 - a % 8) * (c / 8 - a / 8) - (b / 8 - a / 8) * (c % 8 - a % 8)) == 0;
        }

        /** c лежит строго между a и b на одной линии. */
        private static boolean between(int a, int b, int c) {
            return c != a && c != b && aligned(a, b, c)
                    && c % 8 >= Math.min(a % 8, b % 8) && c % 8 <= Math.max(a % 8, b % 8)
                    && c / 8 >= Math.min(a / 8, b / 8) && c / 8 <= Math.max(a / 8, b / 8);
        }

        /** Шахи, которые не могли возникнуть одним ходом. */
        private void checkChecks() {
            List<Integer> checkers = checkerSquares();
            int king = kingSquare(white);
            require(checkers.size() <= 2, "Невозможный шах: атакующих больше двух");
            if (checkers.size() == 2) {
                require(!aligned(checkers.get(0), checkers.get(1), king),
                        "Невозможный шах: две фигуры атакуют короля с одной линии");
            }
            if (ep >= 0 && !checkers.isEmpty()) {
                int dir = white ? -8 : 8;
                int pawn = ep + dir, origin = ep - dir;   // где пешка стоит и откуда прыгнула
                for (int c : checkers) {
                    require(c == pawn || between(c, king, origin),
                            "Невозможный шах: после прыжка пешки шах мог дать только она или открывшаяся фигура");
                }
            }
        }

        public String toFen() {
            StringBuilder sb = new StringBuilder();
            for (int r = 7; r >= 0; r--) {
                int empty = 0;
                for (int f = 0; f < 8; f++) {
                    int piece = board[r * 8 + f];
                    if (piece == 0) {
                        empty++;
                        continue;
                    }
                    if (empty > 0) sb.append(empty);
                    empty = 0;
                    char c = " PNBRQK".charAt(Math.abs(piece));
                    sb.append(piece > 0 ? c : Character.toLowerCase(c));
                }
                if (empty > 0) sb.append(empty);
                if (r > 0) sb.append('/');
            }
            sb.append(white ? " w " : " b ");
            if (castle == 0) sb.append('-');
            for (int i = 0; i < 4; i++) if ((castle & (1 << i)) != 0) sb.append("KQkq".charAt(i));
            sb.append(' ').append(ep < 0 ? "-" : squareName(ep));
            return sb.append(' ').append(halfmove).append(' ').append(fullmove).toString();
        }

        /** Запись легального хода в стандартной алгебраической нотации. */
        public String san(int m) {
            int from = Chess.from(m), to = Chess.to(m);
            int type = Math.abs(board[from]);
            StringBuilder sb = new StringBuilder();
            if (type == KING && Math.abs(to - from) == 2) {
                sb.append(to > from ? "O-O" : "O-O-O");
            } else {
                boolean capture = board[to] != 0 || type == PAWN && to == ep;
                if (type == PAWN) {
                    if (capture) sb.append(squareName(from).charAt(0));
                } else {
                    sb.append(" PNBRQK".charAt(type));
                    boolean twin = false, sameFile = false, sameRank = false;
                    for (int other : legalMoves()) {
                        int o = Chess.from(other);
                        if (Chess.to(other) != to || o == from || board[o] != board[from]) continue;
                        twin = true;
                        sameFile |= o % 8 == from % 8;
                        sameRank |= o / 8 == from / 8;
                    }
                    if (twin && (!sameFile || sameRank)) sb.append(squareName(from).charAt(0));
                    if (twin && sameFile) sb.append(squareName(from).charAt(1));
                }
                if (capture) sb.append('x');
                sb.append(squareName(to));
                if (Chess.promo(m) != 0) sb.append('=').append(" PNBRQK".charAt(Chess.promo(m)));
            }
            Position next = apply(m);
            if (next.inCheck()) sb.append(next.legalMoves().isEmpty() ? '#' : '+');
            return sb.toString();
        }

        private Position copy() {
            Position p = new Position();
            System.arraycopy(board, 0, p.board, 0, 64);
            p.white = white;
            p.castle = castle;
            p.ep = ep;
            p.halfmove = halfmove;
            p.fullmove = fullmove;
            return p;
        }

        public int kingSquare(boolean ofWhite) {
            int king = ofWhite ? KING : -KING;
            for (int s = 0; s < 64; s++) if (board[s] == king) return s;
            return -1;
        }

        public boolean attacked(int square, boolean byWhite) {
            int sign = byWhite ? 1 : -1;
            int f = square % 8, r = square / 8;
            int pawnRank = r - sign;
            for (int df = -1; df <= 1; df += 2) {
                if (on(f + df, pawnRank) && board[pawnRank * 8 + f + df] == sign * PAWN) return true;
            }
            for (int[] d : KNIGHT_STEPS) {
                if (on(f + d[0], r + d[1]) && board[(r + d[1]) * 8 + f + d[0]] == sign * KNIGHT) return true;
            }
            return rayHits(f, r, DIAGONAL, sign, BISHOP) || rayHits(f, r, STRAIGHT, sign, ROOK);
        }

        private boolean rayHits(int f, int r, int[][] dirs, int sign, int slider) {
            for (int[] d : dirs) {
                int x = f + d[0], y = r + d[1];
                for (int dist = 1; on(x, y); dist++, x += d[0], y += d[1]) {
                    int piece = board[y * 8 + x];
                    if (piece == 0) continue;
                    if (piece == sign * slider || piece == sign * QUEEN) return true;
                    if (dist == 1 && piece == sign * KING) return true;
                    break;
                }
            }
            return false;
        }

        public boolean inCheck() { return attacked(kingSquare(white), !white); }

        public List<Integer> legalMoves() {
            List<Integer> legal = new ArrayList<>(48);
            for (int m : pseudoMoves()) {
                Position next = apply(m);
                if (!next.attacked(next.kingSquare(white), !white)) legal.add(m);
            }
            return legal;
        }

        private List<Integer> pseudoMoves() {
            List<Integer> out = new ArrayList<>(64);
            int sign = white ? 1 : -1;
            for (int s = 0; s < 64; s++) {
                if (board[s] * sign <= 0) continue;
                int f = s % 8, r = s / 8;
                switch (Math.abs(board[s])) {
                    case PAWN: pawnMoves(out, s, sign); break;
                    case KNIGHT: steps(out, s, f, r, KNIGHT_STEPS, sign); break;
                    case BISHOP: slides(out, s, f, r, DIAGONAL, sign); break;
                    case ROOK: slides(out, s, f, r, STRAIGHT, sign); break;
                    case QUEEN:
                        slides(out, s, f, r, DIAGONAL, sign);
                        slides(out, s, f, r, STRAIGHT, sign);
                        break;
                    default:
                        steps(out, s, f, r, DIAGONAL, sign);
                        steps(out, s, f, r, STRAIGHT, sign);
                        castles(out, s);
                }
            }
            return out;
        }

        private void pawnMoves(List<Integer> out, int s, int sign) {
            int f = s % 8, r = s / 8;
            int next = r + sign;
            if (next < 0 || next > 7) return;
            int one = next * 8 + f;
            if (board[one] == 0) {
                addPawn(out, s, one);
                int two = one + 8 * sign;
                if (r == (white ? 1 : 6) && board[two] == 0) out.add(move(s, two, 0));
            }
            for (int df = -1; df <= 1; df += 2) {
                if (!on(f + df, next)) continue;
                int t = next * 8 + f + df;
                if (board[t] * sign < 0 || t == ep) addPawn(out, s, t);
            }
        }

        private void addPawn(List<Integer> out, int s, int t) {
            if (t >= 56 || t < 8) {
                for (int p = QUEEN; p >= KNIGHT; p--) out.add(move(s, t, p));
            } else {
                out.add(move(s, t, 0));
            }
        }

        private void steps(List<Integer> out, int s, int f, int r, int[][] dirs, int sign) {
            for (int[] d : dirs) {
                int x = f + d[0], y = r + d[1];
                if (on(x, y) && board[y * 8 + x] * sign <= 0) out.add(move(s, y * 8 + x, 0));
            }
        }

        private void slides(List<Integer> out, int s, int f, int r, int[][] dirs, int sign) {
            for (int[] d : dirs) {
                for (int x = f + d[0], y = r + d[1]; on(x, y); x += d[0], y += d[1]) {
                    int target = board[y * 8 + x] * sign;
                    if (target <= 0) out.add(move(s, y * 8 + x, 0));
                    if (target != 0) break;
                }
            }
        }

        private void castles(List<Integer> out, int s) {
            int home = white ? 4 : 60;
            if (s != home || attacked(home, !white)) return;
            int rook = white ? ROOK : -ROOK;
            if ((castle & (white ? 1 : 4)) != 0 && board[home + 3] == rook
                    && board[home + 1] == 0 && board[home + 2] == 0
                    && !attacked(home + 1, !white) && !attacked(home + 2, !white)) {
                out.add(move(home, home + 2, 0));
            }
            if ((castle & (white ? 2 : 8)) != 0 && board[home - 4] == rook
                    && board[home - 1] == 0 && board[home - 2] == 0 && board[home - 3] == 0
                    && !attacked(home - 1, !white) && !attacked(home - 2, !white)) {
                out.add(move(home, home - 2, 0));
            }
        }

        /** Новая позиция после хода. Ход должен быть псевдолегальным. */
        public Position apply(int m) {
            Position p = copy();
            int from = Chess.from(m), to = Chess.to(m);
            int piece = p.board[from];
            int type = Math.abs(piece);
            boolean capture = p.board[to] != 0;
            if (type == PAWN && to == ep) {
                p.board[to + (white ? -8 : 8)] = 0;
                capture = true;
            }
            p.board[to] = Chess.promo(m) == 0 ? piece : (white ? Chess.promo(m) : -Chess.promo(m));
            p.board[from] = 0;
            if (type == KING && Math.abs(to - from) == 2) {
                int rookFrom = to > from ? from + 3 : from - 4;
                int rookTo = to > from ? from + 1 : from - 1;
                p.board[rookTo] = p.board[rookFrom];
                p.board[rookFrom] = 0;
            }
            p.castle &= castleMask(from) & castleMask(to);
            p.ep = type == PAWN && Math.abs(to - from) == 16 ? (from + to) / 2 : -1;
            p.halfmove = type == PAWN || capture ? 0 : halfmove + 1;
            p.fullmove = white ? fullmove : fullmove + 1;
            p.white = !white;
            return p;
        }

        private static int castleMask(int s) {
            switch (s) {
                case 0: return ~2;
                case 4: return ~3;
                case 7: return ~1;
                case 56: return ~8;
                case 60: return ~12;
                case 63: return ~4;
                default: return ~0;
            }
        }

        /** Ключ для троекратного повторения. */
        String key() {
            StringBuilder sb = new StringBuilder(72);
            for (int piece : board) sb.append((char) ('g' + piece));
            sb.append(white ? 'w' : 'b').append(castle);
            if (ep >= 0) {
                for (int m : legalMoves()) {
                    if (Chess.to(m) == ep && Math.abs(board[Chess.from(m)]) == PAWN) {
                        sb.append('e').append(ep);
                        break;
                    }
                }
            }
            return sb.toString();
        }

        /**
         * Может ли сторона хоть как-то поставить мат, пусть и с помощью соперника (правило FIDE
         * для флага и мёртвой позиции). Запертые пешечные цепи не распознаются.
         */
        public boolean canMate(boolean ofWhite) {
            int own = 0, ownKnights = 0, ownBishops = 0;
            int pawns = 0, knights = 0, light = 0, dark = 0;
            boolean helpers = false;   // у соперника есть что-то кроме короля и ферзей
            for (int s = 0; s < 64; s++) {
                int type = Math.abs(board[s]);
                if (type == 0) continue;
                boolean mine = ofWhite ? board[s] > 0 : board[s] < 0;
                if (mine) own++;
                if (mine && (type == PAWN || type == ROOK || type == QUEEN)) return true;
                if (!mine && type != KING && type != QUEEN) helpers = true;
                if (type == PAWN) pawns++;
                if (type == KNIGHT) {
                    knights++;
                    if (mine) ownKnights++;
                }
                if (type == BISHOP) {
                    if ((s / 8 + s % 8) % 2 == 1) light++;
                    else dark++;
                    if (mine) ownBishops++;
                }
            }
            // один конь: мат возможен, только если чужая фигура отнимает поле у своего короля
            if (ownKnights > 0) return own > 2 || helpers;
            if (ownBishops > 0) return light > 0 && dark > 0 || pawns > 0 || knights > 0;
            return false;
        }

        boolean deadPosition() { return !canMate(true) && !canMate(false); }
    }

    private static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException(message);
    }

    private static boolean on(int f, int r) { return f >= 0 && f < 8 && r >= 0 && r < 8; }

    public enum Status { PLAYING, CHECKMATE, STALEMATE, REPETITION, FIFTY_MOVES, MATERIAL }

    /** Партия: история позиций и ходов. */
    public static final class Game {
        private final List<Position> positions = new ArrayList<>();
        private final List<Integer> moves = new ArrayList<>();

        public Game() { this(Position.start()); }
        public Game(Position start) { positions.add(start); }

        public Position positionAt(int ply) { return positions.get(ply); }
        public int moveAt(int ply) { return moves.get(ply); }

        public Position position() { return positions.get(positions.size() - 1); }
        public int plies() { return moves.size(); }

        public void play(int move) {
            positions.add(position().apply(move));
            moves.add(move);
        }

        public boolean playUci(String text) {
            for (int m : position().legalMoves()) {
                if (uci(m).equals(text)) { play(m); return true; }
            }
            return false;
        }

        public Status status() {
            Position p = position();
            if (p.legalMoves().isEmpty()) return p.inCheck() ? Status.CHECKMATE : Status.STALEMATE;
            if (p.deadPosition()) return Status.MATERIAL;
            if (p.halfmove >= 100) return Status.FIFTY_MOVES;
            String key = p.key();
            int same = 0;
            for (Position old : positions) if (old.white == p.white && old.key().equals(key)) same++;
            return same >= 3 ? Status.REPETITION : Status.PLAYING;
        }
    }
}
