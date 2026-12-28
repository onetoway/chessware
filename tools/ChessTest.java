package com.khaos.maiachess;

/** Проверка правил (perft, материал, FEN, SAN, PGN) и кодировки для Maia. Запускается без Android. */
public final class ChessTest {
    private static int failures;

    public static void main(String[] args) {
        String start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
        perft(start, 5, 4865609L);
        perft("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 4, 4085603L);
        perft("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624L);
        perft("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422333L);
        perft("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 4, 2103487L);

        Chess.Game mate = new Chess.Game();
        play(mate, "f2f3", "e7e5", "g2g4", "d8h4");
        check("мат", mate.status() == Chess.Status.CHECKMATE);

        Chess.Game rep = new Chess.Game();
        play(rep, "g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1");
        check("ещё не повторение", rep.status() == Chess.Status.PLAYING);
        play(rep, "f6g8");
        check("троекратное повторение", rep.status() == Chess.Status.REPETITION);

        // Индексы ходов по словарю Maia-3
        check("e2e4 белыми", Maia.moveIndex(Chess.move(12, 28, 0), true) == 796);
        check("e7e5 чёрными зеркалится в e2e4", Maia.moveIndex(Chess.move(52, 36, 0), false) == 796);
        check("a7a8q", Maia.moveIndex(Chess.move(48, 56, Chess.QUEEN), true) == 4096);
        check("h7h8n", Maia.moveIndex(Chess.move(55, 63, Chess.KNIGHT), true) == 4351);
        float[] w = Maia.encode(Chess.Position.start());
        Chess.Game one = new Chess.Game();
        play(one, "e2e4");
        float[] b = Maia.encode(one.position());
        check("свой король на e1", w[4 * 12 + 5] == 1f);
        check("за чёрных свой король тоже на e1", b[4 * 12 + 5] == 1f);
        check("чужая пешка e4 видна на e5", b[36 * 12 + 6] == 1f);

        material();
        fen();
        san();
        pgn();
        rules();
        style();
        boundary();
        modelFiles();
        pgnImport();
        stateStore();
        thinker();

        if (failures > 0) throw new AssertionError("Провалено проверок: " + failures);
        System.out.println("Все проверки пройдены");
    }

    /** expected: могут ли белые и чёрные поставить мат, мёртвая ли позиция. */
    private static void mate(String name, String placement, boolean white, boolean black) {
        Chess.Position p = Chess.Position.fromFen(placement + " w - - 0 1");
        check(name + ": белые " + white + ", чёрные " + black,
                p.canMate(true) == white && p.canMate(false) == black);
        Chess.Game game = new Chess.Game(p);
        check(name + ": статус", (game.status() == Chess.Status.MATERIAL) == (!white && !black));
    }

    private static void material() {
        mate("K-K", "4k3/8/8/8/8/8/8/4K3", false, false);
        mate("KB-K", "4k3/8/8/8/8/8/8/2B1K3", false, false);
        mate("KN-K", "4k3/8/8/8/8/8/8/1N2K3", false, false);
        mate("KNN-K", "4k3/8/8/8/8/8/8/1N2K1N1", true, false);
        mate("KB-KB одного цвета", "4kb2/8/8/8/8/8/8/2B1K3", false, false);
        mate("KB-KB разных цветов", "2b1k3/8/8/8/8/8/8/2B1K3", true, true);
        mate("KBB-K одноцветные", "4k3/8/8/8/8/4B3/8/2B1K3", false, false);
        mate("KBB-K разноцветные", "4k3/8/8/8/8/8/8/2B1KB2", true, false);
        mate("KB-KN", "1n2k3/8/8/8/8/8/8/2B1K3", true, true);
        mate("KN-KN", "1n2k3/8/8/8/8/8/8/1N2K3", true, true);
        mate("KN-KQ", "3qk3/8/8/8/8/8/8/1N2K3", false, true);
        mate("KN-KR", "r3k3/8/8/8/8/8/8/1N2K3", true, true);
        mate("KB-KR", "r3k3/8/8/8/8/8/8/2B1K3", false, true);
        mate("KB-KP", "4k3/4p3/8/8/8/8/8/2B1K3", true, true);
        mate("KP-K", "4k3/8/8/8/8/8/4P3/4K3", true, false);
        mate("KQ-K", "4k3/8/8/8/8/8/8/3QK3", true, false);

        // мат важнее правила 50 ходов, пат распознаётся
        Chess.Game g = new Chess.Game(Chess.Position.parseFen("7k/8/6K1/8/8/8/8/R7 w - - 99 60"));
        play(g, "a1a8");
        check("мат на 100-м полуходу", g.status() == Chess.Status.CHECKMATE);
        g = new Chess.Game(Chess.Position.parseFen("7k/8/5K2/8/8/8/8/6Q1 w - - 0 1"));
        play(g, "g1g6");
        check("пат", g.status() == Chess.Status.STALEMATE);
        g = new Chess.Game(Chess.Position.parseFen("7k/8/8/8/8/8/R7/K7 w - - 99 60"));
        play(g, "a2a3");
        check("правило 50 ходов", g.status() == Chess.Status.FIFTY_MOVES);
    }

    private static void fen() {
        String[] good = {
            "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
            "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
            "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
            "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 12 40",
            "4k3/8/8/3p4/4K3/8/8/8 w - d6 0 1",          // прыжок пешки с шахом
            "4k2b/8/8/4K1p1/8/8/8/8 w - g6 0 1",         // прыжок пешки открыл шах слона
        };
        for (String f : good) {
            check("FEN принят и не меняется: " + f, Chess.Position.parseFen(f).toFen().equals(f));
        }
        check("FEN без счётчиков", Chess.Position.parseFen("4k3/8/8/8/8/8/4P3/4K3 w - -").toFen().endsWith(" 0 1"));
        String[] bad = {
            "", "привет", "4k3/8/8/8/8/8/8/4K3", "4k3/8/8/8/8/8/4K3 w - - 0 1",
            "4k3/8/8/8/8/8/8/4K4 w - - 0 1", "4k3/8/8/8/8/8/44/4K3 w - - 0 1",
            "4k3/8/8/8/8/8/8/4X3 w - - 0 1", "4k3/8/8/8/8/8/8/4K3 x - - 0 1",
            "4k3/8/8/8/8/8/8/4K3 w KQ - 0 1", "4k3/8/8/8/8/8/8/4K2R w KK - 0 1",
            "4k3/8/8/8/8/8/8/4K3 w - e3 0 1", "4k3/8/8/8/8/8/8/4K3 w - e6 0 1",
            "8/8/8/8/8/8/8/4K3 w - - 0 1", "4k3/8/8/8/8/8/8/3KK3 w - - 0 1",
            "P3k3/8/8/8/8/8/8/4K3 w - - 0 1", "4k3/8/8/8/8/PPPPPPPP/P7/4K3 w - - 0 1",
            "4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1", "4k3/4R3/8/8/8/8/8/4K3 w - - 0 1",
            "8/8/8/8/8/8/4k3/4K3 w - - 0 1", "4k3/8/8/8/8/8/8/4K3 w - - x 1",
            "4k3/8/8/8/8/8/8/4K3 w - - 0 0", "4k3/8/8/8/8/8/8/4K3 w - - 0 1 extra",
            "4k3/8/3N4/1B6/8/8/4R3/4K3 b - - 0 1",
            "8/B3p2N/4K3/2kB4/8/8/5B2/8 b - - 0 1",      // два слона бьют короля с одной диагонали
            "2bqkbBr/2ppp3/Q4p1p/pp4p1/1nP4P/3PP3/P1N2PP1/R1BrKBNR w KQk g6 0 9",   // шах ладьи не от прыжка пешки
        };
        for (String f : bad) {
            boolean rejected = false;
            try {
                Chess.Position.parseFen(f);
            } catch (IllegalArgumentException e) {
                rejected = !e.getMessage().isEmpty();
            }
            check("FEN отклонён: \"" + f + "\"", rejected);
        }
        check("checkFen: старт годится", Rules.checkFen(good[0]).isEmpty());
        check("checkFen: мат отклонён", Rules.checkFen("R6k/8/6K1/8/8/8/8/8 b - - 0 1").contains("мат"));
        check("checkFen: мёртвая позиция отклонена", Rules.checkFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1").contains("ничья"));
    }

    private static void sanCase(String fen, String uci, String expected) {
        Chess.Position p = Chess.Position.parseFen(fen);
        for (int m : p.legalMoves()) {
            if (Chess.uci(m).equals(uci)) {
                check("SAN " + uci + " = " + expected + " (" + p.san(m) + ")", p.san(m).equals(expected));
                return;
            }
        }
        check("SAN: ход " + uci + " легален", false);
    }

    private static void san() {
        sanCase("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "g1f3", "Nf3");
        sanCase("4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1", "b1d2", "Nbd2");
        sanCase("4k3/8/8/R7/8/8/8/R3K3 w - - 0 1", "a1a3", "R1a3");
        sanCase("1k6/8/8/8/4Q2Q/8/8/1K5Q w - - 0 1", "h4e1", "Qh4e1");
        sanCase("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1", "O-O");
        sanCase("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1c1", "O-O-O");
        sanCase("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "e5d6", "exd6");
        sanCase("3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1", "e7d8q", "exd8=Q+");
        sanCase("rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", "d8h4", "Qh4#");
    }

    private static void pgn() {
        String text = Pgn.build("", "f2f3 e7e5 g2g4 d8h4", "2026.12.17", "7", "Player", "Maia \"3\"", "0-1",
                "TimeControl", "180+2", "Empty", "");
        check("PGN: заголовки", text.startsWith("[Event \"Chessware\"]\n[Site \"Android\"]\n[Date \"2026.12.17\"]\n"
                + "[Round \"7\"]\n[White \"Player\"]\n[Black \"Maia \\\"3\\\"\"]\n[Result \"0-1\"]\n"));
        check("PGN: ходы", text.endsWith("\n\n1. f3 e5 2. g4 Qh4# 0-1\n"));
        check("PGN: контроль есть, пустых тегов нет", text.contains("[TimeControl \"180+2\"]") && !text.contains("Empty"));
        text = Pgn.build("4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 12", "e7e5 e2e4", "????.??.??", "1", "a", "b", "что-то");
        check("PGN: своя позиция", text.contains("[SetUp \"1\"]\n[FEN \"4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 12\"]"));
        check("PGN: начало с хода чёрных", text.endsWith("\n\n12... e5 13. e4 *\n"));
        boolean rejected = false;
        try {
            Pgn.build("", "e2e5", "", "", "", "", "*");
        } catch (IllegalArgumentException e) {
            rejected = true;
        }
        check("PGN: невозможный ход отклонён", rejected);
    }

    private static void rules() {
        check("Rules: мат без легальных ходов",
                Rules.info("", "f2f3 e7e5 g2g4 d8h4").contains("\"status\":\"checkmate\",\"legal\":[]"));
        check("Rules: старт", Rules.info("", "").startsWith(
                "{\"board\":\"RNBQKBNRPPPPPPPP................................pppppppprnbqkbnr\""));
        check("Rules: своя позиция", Rules.info("4k3/8/8/8/8/8/4P3/4K3 b - - 0 1", "").contains("\"white\":false"));
        check("Rules: кто может матовать", Rules.info("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "").contains("\"mate\":[true,false]"));
        check("Rules: невозможный ход обрывает партию", Rules.info("", "e2e4 e2e4").contains("\"plies\":1"));
        check("Rules: испорченный FEN", Rules.info("мусор", "").startsWith("{\"error\":\""));
    }

    private static void play(Chess.Game game, String... moves) {
        for (String m : moves) if (!game.playUci(m)) throw new AssertionError("Нелегальный ход " + m);
    }

    private static void perft(String fen, int depth, long expected) {
        long got = count(Chess.Position.fromFen(fen), depth);
        check("perft " + depth + " " + fen + " = " + got, got == expected);
    }

    private static long count(Chess.Position p, int depth) {
        if (depth == 1) return p.legalMoves().size();
        long total = 0;
        for (int m : p.legalMoves()) total += count(p.apply(m), depth - 1);
        return total;
    }

    // ---------- характеры Maia ----------

    private static double[] flat(int n) { return new double[n]; }

    private static double mass(Style style, Chess.Position p, java.util.List<Integer> legal, double[] logits,
                               java.util.function.IntPredicate pick) {
        double[] d = style.distribution(p, legal, logits);
        double sum = 0;
        for (int i = 0; i < d.length; i++) if (pick.test(legal.get(i))) sum += d[i];
        return sum;
    }

    private static int moveOf(String uci) {
        int promo = uci.length() > 4 ? " pnbrqk".indexOf(uci.charAt(4)) : 0;
        return Chess.move(uci.charAt(0) - 'a' + 8 * (uci.charAt(1) - '1'), uci.charAt(2) - 'a' + 8 * (uci.charAt(3) - '1'), promo);
    }

    /** Граничные случаи, найденные аудитом Build 10: сто полуходов, мат/пат на них, повторения и права рокировки. */
    private static void boundary() {
        Chess.Game g = game("3k4/8/8/8/8/8/4R3/4K3 w - - 99 80", "e2e3");
        check("50 ходов: 99 полуходов и тихий ход = ничья", g.status() == Chess.Status.FIFTY_MOVES);
        check("50 ходов: 98 полуходов и тихий ход = игра идёт",
            game("3k4/8/8/8/8/8/4R3/4K3 w - - 98 80", "e2e3").status() == Chess.Status.PLAYING);
        check("50 ходов: ход пешки сбрасывает счётчик",
            game("3k4/8/8/8/8/8/4P3/4K2R w - - 99 80", "e2e4").status() == Chess.Status.PLAYING);
        check("50 ходов: мат на сотом полуходе остаётся матом",
            game("7k/8/6K1/8/8/8/8/R7 w - - 99 80", "a1a8").status() == Chess.Status.CHECKMATE);
        check("50 ходов: пат на сотом полуходе остаётся патом",
            game("7k/8/8/6Q1/8/8/8/K7 w - - 99 80", "g5g6").status() == Chess.Status.STALEMATE);
        check("пат ферзём и королём", game("7k/8/5K2/6Q1/8/8/8/8 w - - 0 1", "g5g6").status() == Chess.Status.STALEMATE);

        Chess.Game rook = game("4k3/8/8/8/8/8/8/R3K3 w - - 0 1", "a1a2", "e8d8", "a2a1", "d8e8", "a1a2", "e8d8", "a2a1", "d8e8");
        check("повторение от позиции из FEN", rook.status() == Chess.Status.REPETITION);
        Chess.Game rights = game("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
            "a1b1", "a8b8", "b1a1", "b8a8", "a1b1", "a8b8", "b1a1", "b8a8");
        check("другие права рокировки: позиция не повторяется", rights.status() == Chess.Status.PLAYING);

        check("взятие на проходе возможно", legal("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "e5d6"));
        check("взятие на проходе без права невозможно", !legal("4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1", "e5d6"));
        check("взятие на проходе запрещено, если вскрывает короля по горизонтали",
            !legal("8/8/8/KPp4r/8/8/8/4k3 w - c6 0 1", "b5c6"));
        check("рокировка из-под шаха запрещена", !legal("4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1"));
        check("рокировка через битое поле запрещена", !legal("5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1"));
        check("длинная рокировка при битом b1 разрешена", legal("1r4k1/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1c1"));
        check("длинная рокировка при занятом b1 запрещена", !legal("6k1/8/8/8/8/8/8/RN2K2R w KQ - 0 1", "e1c1"));
        check("взятие ладьи на a8 снимает право q",
            !game("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "a1a8").position().toFen().split(" ")[2].contains("q"));
        int promotions = 0;
        for (int m : Chess.Position.parseFen("r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1").legalMoves()) if (Chess.promo(m) != 0) promotions++;
        check("превращение: ход и взятие по четыре фигуры", promotions == 8);

        // Крайние входы не должны ронять разбор: либо принимаются, либо отвечают текстом ошибки
        String[] odd = { "", "   ", "\u0000", "////////", "a".repeat(500), "8/8/8/8/8/8/8/8 w - - 0 1",
            "4k3/8/8/8/8/8/8/4K3 w - - 1000 1", "4k3/8/8/8/8/8/8/4K3 w - - 0 99999", "4k3/8/8/8/8/8/8/4K3\tw - - 0 1" };
        boolean calm = true;
        for (String f : odd) {
            try { Rules.checkFen(f); } catch (Throwable t) { calm = false; System.out.println("   checkFen бросил на «" + f + "»: " + t); }
        }
        check("checkFen не бросает исключений на крайних входах", calm);
        calm = true;
        for (String m : new String[] { "e2e4 e2e4", "zzzz", "e2e4  e7e5 ", "", "   ", "e7e8q" }) {
            try { Rules.info("", m); Rules.info("мусор", m); } catch (Throwable t) { calm = false; System.out.println("   info бросил на «" + m + "»: " + t); }
        }
        check("Rules.info не бросает исключений на мусоре", calm);
    }

    private static Chess.Game game(String fen, String... moves) {
        Chess.Game game = new Chess.Game(Chess.Position.parseFen(fen));
        play(game, moves);
        return game;
    }

    private static boolean legal(String fen, String uci) {
        for (int m : Chess.Position.parseFen(fen).legalMoves()) if (Chess.uci(m).equals(uci)) return true;
        return false;
    }

    private static void style() {
        check("характер: пустое имя из Build 8 = balanced", Style.parse("") == Style.BALANCED && Style.parse(null) == Style.BALANCED);
        boolean all = true;
        for (Style s : Style.values()) all &= Style.parse(s.id) == s;
        check("характер: все четыре имени разбираются", all && Style.values().length == 4);
        boolean rejected = false;
        try { Style.parse("berserk"); } catch (IllegalArgumentException e) { rejected = true; }
        check("характер: неизвестное имя отклоняется", rejected);

        Chess.Position open = Chess.Position.parseFen("r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 4 8");
        java.util.List<Integer> legal = open.legalMoves();
        java.util.Random rng = new java.util.Random(7);
        double[] logits = new double[legal.size()];
        for (int i = 0; i < logits.length; i++) logits[i] = rng.nextGaussian() * 2;

        boolean sums = true;
        for (Style s : Style.values()) {
            double total = 0;
            for (double v : s.distribution(open, legal, logits)) total += v;
            sums &= Math.abs(total - 1) < 1e-9;
        }
        check("характер: вероятности дают единицу", sums);

        // Balanced совпадает с softmax при температуре 1, как в Build 8
        double[] d = Style.BALANCED.distribution(open, legal, logits);
        double norm = 0;
        for (double l : logits) norm += Math.exp(l);
        boolean softmax = true;
        for (int i = 0; i < d.length; i++) softmax &= Math.abs(d[i] - Math.exp(logits[i]) / norm) < 1e-9;
        check("balanced: обычный softmax без добавок", softmax);

        double[] equal = flat(legal.size());
        java.util.function.IntPredicate castles = m -> Math.abs(open.board[Chess.from(m)]) == Chess.KING && Math.abs(Chess.to(m) - Chess.from(m)) == 2;
        check("solid: рокировка вероятнее, чем у balanced при равных логитах",
                mass(Style.SOLID, open, legal, equal, castles) > 1.5 * mass(Style.BALANCED, open, legal, equal, castles));

        Chess.Position tactics = Chess.Position.parseFen("r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4");
        java.util.List<Integer> tl = tactics.legalMoves();
        double[] te = flat(tl.size());
        java.util.function.IntPredicate checks = m -> tactics.apply(m).inCheck();
        java.util.function.IntPredicate captures = m -> tactics.board[Chess.to(m)] != 0;
        check("aggressive: шахи вероятнее, чем у balanced",
                mass(Style.AGGRESSIVE, tactics, tl, te, checks) > 1.5 * mass(Style.BALANCED, tactics, tl, te, checks));
        check("aggressive: взятия вероятнее, чем у balanced",
                mass(Style.AGGRESSIVE, tactics, tl, te, captures) > 1.2 * mass(Style.BALANCED, tactics, tl, te, captures));
        check("solid не любит шахи больше, чем balanced",
                mass(Style.SOLID, tactics, tl, te, checks) <= mass(Style.BALANCED, tactics, tl, te, checks) + 1e-9);

        Chess.Position hang = Chess.Position.parseFen("4k3/8/1p6/8/8/8/8/R3K3 w - - 0 1");
        check("solid: ладья под пешку без защиты наказана", Style.SOLID.bonus(hang, moveOf("a1a5")) == -1.2);
        check("solid: спокойный ход без штрафа", Style.SOLID.bonus(hang, moveOf("a1a2")) == 0);
        check("balanced: добавок нет", Style.BALANCED.bonus(hang, moveOf("a1a5")) == 0
                && Style.EXPERIMENTAL.bonus(hang, moveOf("a1a5")) == 0);

        // добавка не превращает нелепый ход в вероятный: рост шанса не больше, чем в e^2 раза
        double worstRatio = 0;
        for (Style s : Style.values()) {
            double[] skew = new double[tl.size()];
            java.util.Arrays.fill(skew, -8);
            skew[0] = 0;
            double[] base = Style.BALANCED.distribution(tactics, tl, skew), styled = s.distribution(tactics, tl, skew);
            for (int i = 1; i < skew.length; i++) if (styled[i] > 0) worstRatio = Math.max(worstRatio, styled[i] / base[i]);
        }
        check("характер не поднимает нелепые ходы выше 8x (добавка до 2 логитов)", worstRatio < 8);

        double[] steep = new double[tl.size()];
        steep[1] = -3.5;
        steep[2] = -2.5;
        double[] e = Style.EXPERIMENTAL.distribution(tactics, tl, steep);
        check("experimental: хвост дальше 3 логитов отсечён, ближе остаётся", e[1] == 0 && e[2] > 0);
        double[] flatTop = Style.BALANCED.distribution(tactics, tl, new double[tl.size()]);
        double[] flatExp = Style.EXPERIMENTAL.distribution(tactics, tl, new double[tl.size()]);
        check("experimental: при равных логитах всё равно равномерно", Math.abs(flatTop[0] - flatExp[0]) < 1e-12);

        // температура Experimental выше: самый вероятный ход получает меньше массы
        double[] peaked = new double[tl.size()];
        peaked[0] = 2;
        check("experimental менее предсказуем, solid и aggressive не острее balanced на лучшем ходе",
                Style.EXPERIMENTAL.distribution(tactics, tl, peaked)[0] < Style.BALANCED.distribution(tactics, tl, peaked)[0]);

        // сэмплирование идёт по тем же вероятностям
        double[] dist = Style.AGGRESSIVE.distribution(tactics, tl, logitsFor(tl.size()));
        int[] hits = new int[tl.size()];
        java.util.Random draw = new java.util.Random(1);
        int n = 40000;
        for (int i = 0; i < n; i++) hits[tl.indexOf(Style.AGGRESSIVE.choose(tactics, tl, logitsFor(tl.size()), draw))]++;
        double worst = 0;
        for (int i = 0; i < hits.length; i++) worst = Math.max(worst, Math.abs(hits[i] / (double) n - dist[i]));
        check("сэмплирование совпадает с распределением", worst < 0.01);
    }

    private static double[] logitsFor(int n) {
        double[] l = new double[n];
        for (int i = 0; i < n; i++) l[i] = (i * 37 % 11) / 4.0;
        return l;
    }

    // ---------- копирование модели ----------

    private static java.io.File tempDir() {
        try {
            return java.nio.file.Files.createTempDirectory("maia-model").toFile();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static ModelFile.Source bytes(int size, int failAfter, Throwable failure) {
        return () -> new java.io.InputStream() {
            int sent;

            @Override
            public int read() throws java.io.IOException {
                byte[] one = new byte[1];
                return read(one, 0, 1) < 0 ? -1 : one[0] & 0xFF;
            }

            @Override
            public int read(byte[] b, int off, int len) throws java.io.IOException {
                if (failure != null && sent >= failAfter) {
                    if (failure instanceof java.io.IOException) throw (java.io.IOException) failure;
                    if (failure instanceof Error) throw (Error) failure;
                    throw (RuntimeException) failure;
                }
                if (sent >= size) return -1;
                int n = Math.min(Math.min(len, size - sent), 1000);
                java.util.Arrays.fill(b, off, off + n, (byte) 7);
                sent += n;
                return n;
            }
        };
    }

    private static boolean has(java.io.File dir, String name) {
        return new java.io.File(dir, name).exists();
    }

    private static boolean fails(java.util.concurrent.Callable<?> action) {
        try {
            action.call();
            return false;
        } catch (Throwable t) {
            return true;
        }
    }

    private static void stateStore() {
        java.io.File dir = tempDir();
        StateStore store = new StateStore(dir);
        String value = "{\"moves\":[\"e2e4\"],\"name\":\"Маия\\n 😀\"}\nвторая строка";
        check("сохранение: запись и чтение возвращают то же значение и время", store.save("game", value, 1234L) && store.load("game").equals("1234\n" + value));
        check("сохранение: пустое значение отличается от отсутствия файла", store.save("e", "", 5L) && store.load("e").equals("5\n") && store.load("nope").isEmpty());
        check("сохранение: новая запись заменяет прежнюю целиком", store.save("game", "короче", 2000L) && store.load("game").equals("2000\nкороче"));
        check("сохранение: после записи нет временных файлов", dir.list((d, n) -> n.endsWith(".tmp")).length == 0);
        check("сохранение: чужие и опасные имена не принимаются", !store.save("../x", "1", 1) && !store.save("a/b", "1", 1) && !store.save(".hid", "1", 1) && !store.save("", "1", 1)
                && !store.save(null, "1", 1) && store.load("../game").isEmpty() && !store.save("game", null, 1) && !store.save("game", "1", -1));

        // обрыв записи: процесс убит до переименования, на диске остался недописанный временный файл
        try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, "game.state.tmp"))) {
            out.write("MAIA1 9999 500\nобрывок".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (java.io.IOException e) {
            check("сохранение: подготовка обрыва записи (" + e + ")", false);
        }
        check("сохранение: недописанный временный файл не подменяет прежнее значение", store.load("game").equals("2000\nкороче"));
        StateStore reopened = new StateStore(dir);
        check("сохранение: при следующем запуске недописанное удаляется, прежнее значение цело", !has(dir, "game.state.tmp") && reopened.load("game").equals("2000\nкороче"));

        // повреждения самого файла: обрезан, чужой заголовок, неверная длина, мусор
        java.io.File file = new java.io.File(dir, "game.state");
        byte[] good;
        try {
            good = java.nio.file.Files.readAllBytes(file.toPath());
        } catch (java.io.IOException e) {
            good = new byte[0];
        }
        String[] broken = {"truncated", "header", "length", "garbage", "empty", "nolf"};
        for (String kind : broken) {
            byte[] bad;
            switch (kind) {
                case "truncated": bad = java.util.Arrays.copyOf(good, good.length - 3); break;
                case "header": bad = new String(good, java.nio.charset.StandardCharsets.UTF_8).replace("MAIA1", "OTHER").getBytes(java.nio.charset.StandardCharsets.UTF_8); break;
                case "length": bad = new String(good, java.nio.charset.StandardCharsets.UTF_8).replace(" 12\n", " 99\n").getBytes(java.nio.charset.StandardCharsets.UTF_8); break;
                case "garbage": bad = new byte[] {1, 2, 3, '\n', 5}; break;
                case "empty": bad = new byte[0]; break;
                default: bad = "MAIA1 5 3".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            }
            try {
                java.nio.file.Files.write(file.toPath(), bad);
            } catch (java.io.IOException e) {
                check("сохранение: подготовка повреждения «" + kind + "»", false);
            }
            check("сохранение: повреждённый файл («" + kind + "») не принимают за настоящий", reopened.load("game").isEmpty());
        }
        check("сохранение: после повреждения новая запись снова работает", reopened.save("game", "новое", 3000L) && reopened.load("game").equals("3000\nновое"));

        // переименование не удалось (на месте файла каталог): запись отвергнута, временного файла не осталось
        java.io.File blocked = tempDir();
        new java.io.File(blocked, "game.state").mkdirs();
        StateStore stuck = new StateStore(blocked);
        check("сохранение: если переименовать нельзя, запись отвергается и ничего не оставляет", !stuck.save("game", "x", 1) && !has(blocked, "game.state.tmp"));

        // много записей одновременно: в конце файл целый и содержит одну из записанных версий
        java.io.File busy = tempDir();
        StateStore shared = new StateStore(busy);
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        java.util.List<java.util.concurrent.Future<Boolean>> results = new java.util.ArrayList<>();
        for (int t = 0; t < 4; t++) {
            final int id = t;
            results.add(pool.submit(() -> {
                boolean ok = true;
                for (int i = 0; i < 100; i++) ok &= shared.save("game", "поток" + id + " запись" + i, 100L * id + i);
                return ok;
            }));
        }
        boolean allOk = true;
        for (java.util.concurrent.Future<Boolean> f : results) {
            try {
                allOk &= f.get();
            } catch (Exception e) {
                allOk = false;
            }
        }
        pool.shutdown();
        String last = shared.load("game");
        check("сохранение: 400 одновременных записей из 4 потоков, файл цел", allOk && last.matches("\\d+\nпоток\\d запись\\d+") && busy.list((d, n) -> n.endsWith(".tmp")).length == 0);
    }

    private static void modelFiles() {
        java.io.File dir = tempDir();
        try {
            java.io.File model = ModelFile.ensure(dir, "m.onnx", 5000, bytes(5000, 0, null));
            check("модель: копия нужного размера", model.length() == 5000 && !has(dir, "m.onnx.part"));

            java.io.File again = ModelFile.ensure(dir, "m.onnx", 5000, () -> { throw new java.io.IOException("не должны читать APK"); });
            check("модель: готовый файл не копируется заново", again.length() == 5000);
        } catch (Exception e) {
            check("модель: обычное копирование (" + e + ")", false);
        }

        dir = tempDir();
        try {
            new java.io.FileOutputStream(new java.io.File(dir, "m.onnx")).close();
            new java.io.File(dir, "m.onnx").delete();
            java.io.File stale = new java.io.File(dir, "m.onnx.part");
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(stale)) {
                out.write(new byte[3000]);
            }
            java.io.File ok = ModelFile.ensure(dir, "m.onnx", 5000, bytes(5000, 0, null));
            check("модель: недокопированный .part от прошлого запуска не мешает", ok.length() == 5000 && !has(dir, "m.onnx.part"));
        } catch (Exception e) {
            check("модель: после прерванного копирования (" + e + ")", false);
        }

        dir = tempDir();
        try {
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, "m.onnx"))) {
                out.write(new byte[5000]);
            }
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, "m.onnx.part"))) {
                out.write(new byte[4000]);
            }
            ModelFile.ensure(dir, "m.onnx", 5000, () -> { throw new java.io.IOException("не должны читать APK"); });
            check("модель: модель уже на месте, лишний .part удалён (150 МБ не висят мёртвым грузом)", !has(dir, "m.onnx.part"));
        } catch (Exception e) {
            check("модель: готовая модель и старый .part (" + e + ")", false);
        }

        final java.io.File full = tempDir();
        check("модель: нехватка места посреди копирования — ошибка", fails(() -> ModelFile.ensure(full, "m.onnx", 5000,
                bytes(5000, 2000, new java.io.IOException("ENOSPC (No space left on device)")))));
        check("модель: после нехватки места нет ни .part, ни обрубка модели", !has(full, "m.onnx.part") && !has(full, "m.onnx"));

        final java.io.File boom = tempDir();
        check("модель: исключение при чтении APK — ошибка", fails(() -> ModelFile.ensure(boom, "m.onnx", 5000,
                bytes(5000, 1000, new IllegalStateException("сбой")))));
        check("модель: после исключения .part удалён", !has(boom, "m.onnx.part"));

        final java.io.File oom = tempDir();
        check("модель: нехватка памяти (Error) при копировании — ошибка", fails(() -> ModelFile.ensure(oom, "m.onnx", 5000,
                bytes(5000, 1000, new OutOfMemoryError("test")))));
        check("модель: после нехватки памяти .part удалён", !has(oom, "m.onnx.part"));

        final java.io.File busy = tempDir();
        new java.io.File(busy, "m.onnx").mkdir();
        try {
            new java.io.FileOutputStream(new java.io.File(new java.io.File(busy, "m.onnx"), "занято")).close();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        check("модель: не получилось переименовать .part в цель — ошибка", fails(() -> ModelFile.ensure(busy, "m.onnx", 5000, bytes(5000, 0, null))));
        check("модель: после неудачного переименования .part удалён", !has(busy, "m.onnx.part"));

        final java.io.File shortStream = tempDir();
        check("модель: APK оборвался без ошибки (короткий поток) — не принимаем обрубок", fails(() -> ModelFile.ensure(shortStream, "m.onnx", 5000, bytes(3000, 0, null))));
        check("модель: короткий поток не оставил ни .part, ни модель", !has(shortStream, "m.onnx.part") && !has(shortStream, "m.onnx"));

        dir = tempDir();

        dir = tempDir();
        try {
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, "m.onnx"))) {
                out.write(new byte[1234]);
            }
            java.io.File fixed = ModelFile.ensure(dir, "m.onnx", 5000, bytes(5000, 0, null));
            check("модель: файл неверного размера заменяется", fixed.length() == 5000 && !has(dir, "m.onnx.part"));
        } catch (Exception e) {
            check("модель: замена файла неверного размера (" + e + ")", false);
        }
    }

    // ---------- запросы к Maia после пересоздания страницы ----------

    private static final class Probe implements Thinker.Sink {
        final java.util.List<String> got = java.util.Collections.synchronizedList(new java.util.ArrayList<>());

        @Override
        public void move(int request, String uci) {
            got.add("move " + request + " " + uci);
        }

        @Override
        public void error(int request, String message) {
            got.add("error " + request + " " + message.trim());
        }
    }

    private static void drain(java.util.concurrent.ExecutorService ex) {
        try {
            ex.submit(() -> { }).get(5, java.util.concurrent.TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Движок, который ждёт сигнала и только потом отвечает или падает. */
    private static final class Slow implements Thinker.Engine {
        final java.util.concurrent.CountDownLatch entered = new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        final boolean fail;
        final boolean failInPrepare;

        static Slow open() {
            Slow s = new Slow(false, false);
            s.release.countDown();
            return s;
        }

        Slow(boolean fail, boolean failInPrepare) {
            this.fail = fail;
            this.failInPrepare = failInPrepare;
        }

        private void gate() throws Exception {
            entered.countDown();
            if (!release.await(5, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("тест завис");
        }

        @Override
        public void prepare() throws Exception {
            if (failInPrepare) {
                gate();
                throw new java.io.IOException("не загрузилась модель");
            }
        }

        @Override
        public String choose(String fen, String moves, int elo, String style, Thinker.Ticket ticket) throws Exception {
            gate();
            if (fail) throw new IllegalStateException("Maia упала: 'x'\n");
            return "e2e4";
        }
    }

    /** Движок, расчёт которого кончается, только когда его прервут. */
    private static final class Stoppable implements Thinker.Engine {
        final java.util.concurrent.CountDownLatch entered = new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.CountDownLatch stopped = new java.util.concurrent.CountDownLatch(1);

        @Override
        public void prepare() {
        }

        @Override
        public String choose(String fen, String moves, int elo, String style, Thinker.Ticket ticket) throws Exception {
            ticket.onCancel(stopped::countDown);
            entered.countDown();
            if (!stopped.await(3, java.util.concurrent.TimeUnit.SECONDS)) return "a1a1";
            throw new IllegalStateException("прервано");
        }
    }

    /** Движок, расчёт которого сразу падает. */
    private static Thinker.Engine throwing(Throwable failure) {
        return new Thinker.Engine() {
            @Override
            public void prepare() {
            }

            @Override
            public String choose(String fen, String moves, int elo, String style, Thinker.Ticket ticket) throws Exception {
                if (failure instanceof Error) throw (Error) failure;
                throw (Exception) failure;
            }
        };
    }

    private static PgnImport.Result read(String text) {
        return PgnImport.parse(text);
    }

    private static void pgnImport() {
        PgnImport.Result r = read("[Event \"Test\"]\n[White \"Иванов, И.\"]\n[Black \"B \\\"q\\\" \\\\\"]\n[Date \"2024.03.??\"]\n[Result \"1-0\"]\n\n"
                + "1. e4 {комментарий [не тег] (и не вариант)} e5 $1 2.Nf3 (2. f4 exf4 (2... d5)) Nc6! 3. Bb5?! a6 ; до конца строки\n% служебная строка\n4. O-O 1-0\n");
        check("импорт: одна партия без ошибок", r.games.size() == 1 && r.errors.isEmpty(), r.errors.toString());
        PgnImport.Game g = r.games.get(0);
        check("импорт: ходы без комментариев, вариантов и значков", g.moves.equals("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 e1g1"), g.moves);
        check("импорт: заголовки с кавычками и кириллицей", g.tag("White").equals("Иванов, И.") && g.tag("Black").equals("B \"q\" \\"), g.tag("Black"));
        check("импорт: результат, дата, обычный старт", g.result.equals("1-0") && g.tag("Date").equals("2024.03.??") && g.fen.isEmpty(), g.result);

        r = read("1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0");
        check("импорт: партия без заголовков", r.games.size() == 1 && r.games.get(0).moves.endsWith("h5f7"), r.errors.toString());
        r = read("\uFEFF[White \"a\"]\r\n[Black \"b\"]\r\n\r\n1. d4 d5 2. Ng1-f3 Ng8f6 3. e2e3 c6 4. Nbd2 *\r\n");
        check("импорт: BOM, CRLF, длинная и избыточная нотация", r.games.size() == 1 && r.games.get(0).moves.equals("d2d4 d7d5 g1f3 g8f6 e2e3 c7c6 b1d2"), r.errors.toString() + (r.games.isEmpty() ? "" : r.games.get(0).moves));

        r = read("[SetUp \"1\"]\n[FEN \"4k3/P7/8/8/8/8/7p/4K3 w - - 0 1\"]\n\n1. a8=Q+ Kd7 2. Qa1 h1N *");
        check("импорт: своя позиция и превращения", r.games.size() == 1 && r.games.get(0).moves.equals("a7a8q e8d7 a8a1 h2h1n") && r.games.get(0).fen.startsWith("4k3/P7/"), r.errors.toString());

        String three = "[White \"1\"]\n\n1. e4 1-0\n\n[White \"2\"]\n\n1. e4 e5 2. Ke3 Nc6 1-0\n\n[White \"3\"]\n\n1. d4 0-1\n";
        r = read(three);
        check("импорт: испорченная партия в середине не мешает соседним", r.games.size() == 2 && r.games.get(1).tag("White").equals("3") && r.errors.size() == 1
                && r.errors.get(0).startsWith("партия 2:") && r.errors.get(0).contains("Ke3"), r.errors.toString());
        r = read("[White \"1\"]\n\n1. e4 e5\n[White \"2\"]\n\n1. d4 *");
        check("импорт: партии без результата разделяются по заголовкам", r.games.size() == 2 && r.games.get(0).result.equals("*"), r.errors.toString());
        r = read("[White \"1\"]\n\n1. e4 {не закрыт\n\n[White \"2\"]\n\n1. d4 *");
        check("импорт: незакрытый комментарий не съедает следующую партию", r.games.size() == 1 && r.games.get(0).tag("White").equals("2") && r.errors.size() == 1, r.errors.toString());
        r = read("[White \"1\"]\n\n1. e4 (1. d4 d5\n\n[White \"2\"]\n\n1. d4 *");
        check("импорт: незакрытый вариант не съедает следующую партию", r.games.size() == 2 && r.games.get(1).moves.equals("d2d4"), r.errors.toString());
        r = read("[Variant \"Chess960\"]\n\n1. e4 *");
        check("импорт: чужой вариант шахмат отклоняется", r.games.isEmpty() && r.errors.get(0).contains("вариант"), r.errors.toString());
        r = read("[SetUp \"1\"]\n[FEN \"мусор\"]\n\n1. e4 *");
        check("импорт: испорченная позиция отклоняется", r.games.isEmpty() && r.errors.size() == 1, r.errors.toString());
        r = read("[White \"x\"]\n[Result \"1-0\"]\n\n1-0");
        check("импорт: партия без ходов не берётся", r.games.isEmpty() && r.errors.get(0).contains("нет ходов"), r.errors.toString());
        for (String junk : new String[]{"", "   \n", "[", "[Event \"", "{", ")))(((", "PK\u0003\u0004\u0000\u0000\u00ff\u00fe", "[[[[]]]] 1. 2. 3."}) {
            r = read(junk);
            check("импорт: мусор не роняет и партий не даёт (" + junk.length() + " симв.)", r.games.isEmpty(), r.errors.toString());
        }
        StringBuilder endless = new StringBuilder();
        for (int i = 0; i < 500; i++) endless.append("Nf3 Nf6 Ng1 Ng8 ");
        r = read(endless.toString());
        check("импорт: неправдоподобно длинная партия отклоняется", r.games.isEmpty() && r.errors.get(0).contains("длинная"), r.errors.toString());

        StringBuilder many = new StringBuilder();
        for (int i = 0; i < PgnImport.MAX_GAMES + 5; i++) many.append("1. e4 *\n");
        r = read(many.toString());
        check("импорт: число партий в файле ограничено", r.games.size() == PgnImport.MAX_GAMES
                && r.errors.get(r.errors.size() - 1).contains("больше " + PgnImport.MAX_GAMES), r.errors.toString());
        StringBuilder exact = new StringBuilder();
        for (int i = 0; i < PgnImport.MAX_GAMES; i++) exact.append("1. e4 *\n");
        r = read(exact.toString());
        check("импорт: ровно лимит партий — без предупреждения", r.games.size() == PgnImport.MAX_GAMES && r.errors.isEmpty(), r.errors.toString());

        byte[] cp1251 = "[White \"Петров\"]\n\n1. e4 *".getBytes(java.nio.charset.Charset.forName("windows-1251"));
        check("импорт: старая русская кодировка", read(PgnImport.decode(cp1251)).games.get(0).tag("White").equals("Петров"));
        byte[] utf = "[White \"Петров\"]\n\n1. e4 *".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        check("импорт: UTF-8", read(PgnImport.decode(utf)).games.get(0).tag("White").equals("Петров"));
        check("импорт: UTF-16 с BOM", read(PgnImport.decode("\uFEFF1. e4 *".getBytes(java.nio.charset.StandardCharsets.UTF_16LE))).games.size() == 1);

        String json = read("[White \"a\\\"b\u0001\"]\n\n1. e4 *\n\n1. Ke2 *").json();
        check("импорт: JSON для страницы экранирован", json.startsWith("{\"games\":[{") && json.contains("\"a\\\"b ") && json.contains("\"moves\":\"e2e4\"")
                && json.contains("\"errors\":[\"партия 2:"), json);

        // то, что приложение само выгрузило, читается обратно без потерь
        String own = Pgn.build("", "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1g1", "2026.12.24", "7", "Player", "Maia 3 (1500)", "1-0", "BlackElo", "1500");
        r = read(own);
        check("импорт: свой экспорт читается обратно", r.games.size() == 1 && r.games.get(0).moves.equals("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1g1")
                && r.games.get(0).tag("BlackElo").equals("1500"), r.errors.toString());
        String again = Pgn.export("", r.games.get(0).moves, r.games.get(0).tagLines());
        check("импорт: экспорт импортированной партии сохраняет заголовки", again.contains("[Black \"Maia 3 (1500)\"]") && again.contains("[Round \"7\"]")
                && again.contains("5. O-O 1-0") && read(again).games.get(0).moves.equals(r.games.get(0).moves), again);
        String fromFen = Pgn.export("4k3/P7/8/8/8/8/7p/4K3 w - - 0 1", "a7a8q", "White\tx\nResult\t*");
        check("экспорт: своя позиция получает SetUp и FEN", fromFen.contains("[SetUp \"1\"]") && fromFen.contains("[FEN \"4k3/P7/") && fromFen.contains("1. a8=Q+ *"), fromFen);
        try {
            check("импорт: файл в пределах размера читается целиком", PgnImport.readLimited(new java.io.ByteArrayInputStream(new byte[PgnImport.MAX_BYTES])).length == PgnImport.MAX_BYTES);
            check("импорт: файл больше предела не читается в память дальше", PgnImport.readLimited(new java.io.ByteArrayInputStream(new byte[PgnImport.MAX_BYTES + 1])) == null);
        } catch (java.io.IOException e) {
            check("импорт: чтение потока", false, e.toString());
        }
        check("SAN всей партии одной строкой", Rules.sans("", "e2e4 e7e5 g1f3").equals("e4 e5 Nf3"), Rules.sans("", "e2e4 e7e5 g1f3"));
    }

    private static void thinker() {
        java.util.concurrent.ExecutorService ex = java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            Thinker t = new Thinker();
            Probe p = new Probe();
            t.think(ex, Slow.open(), p, "", "", 1500, "balanced", 1);
            drain(ex);
            check("Maia: обычный ответ доходит до страницы", p.got.equals(java.util.List.of("move 1 e2e4")), p.got.toString());

            p = new Probe();
            Slow boom = new Slow(true, false);
            t.think(ex, boom, p, "", "", 1500, "balanced", 2);
            boom.release.countDown();
            drain(ex);
            check("Maia: ошибка текущей страницы доходит, кавычки и перевод строки вычищены", p.got.equals(java.util.List.of("error 2 Maia упала:  x")), p.got.toString());

            // страницу пересобрали, пока Maia ещё считала, и расчёт упал: старая ошибка не должна попасть в новую страницу
            p = new Probe();
            Slow late = new Slow(true, false);
            t.think(ex, late, p, "", "", 1500, "balanced", 3);
            await(late.entered);
            t.newPage();
            late.release.countDown();
            drain(ex);
            check("Maia: ошибка расчёта, начатого на прежней странице, новой странице не отправляется", p.got.isEmpty(), p.got.toString());

            p = new Probe();
            Slow lateLoad = new Slow(false, true);
            t.think(ex, lateLoad, p, "", "", 1500, "balanced", 4);
            await(lateLoad.entered);
            t.newPage();
            lateLoad.release.countDown();
            drain(ex);
            check("Maia: ошибка загрузки модели для прежней страницы новой странице не отправляется", p.got.isEmpty(), p.got.toString());

            p = new Probe();
            Slow lateOk = new Slow(false, false);
            t.think(ex, lateOk, p, "", "", 1500, "balanced", 5);
            await(lateOk.entered);
            t.newPage();
            lateOk.release.countDown();
            drain(ex);
            check("Maia: удачный ответ для прежней страницы отбрасывается", p.got.isEmpty(), p.got.toString());

            // несколько падений подряд
            p = new Probe();
            Slow first = new Slow(true, false);
            t.think(ex, first, p, "", "", 1500, "balanced", 6);
            await(first.entered);
            t.newPage();
            t.newPage();
            t.newPage();
            first.release.countDown();
            drain(ex);
            check("Maia: три пересоздания страницы подряд — от прежних расчётов ничего не приходит", p.got.isEmpty(), p.got.toString());
            t.think(ex, Slow.open(), p, "", "", 1500, "balanced", 7);
            drain(ex);
            check("Maia: после пересозданий новая страница получает свой ответ", p.got.equals(java.util.List.of("move 7 e2e4")), p.got.toString());

            // новый запрос вытесняет ещё не начатый старый
            p = new Probe();
            Slow busy = new Slow(false, false);
            Slow skipped = new Slow(false, false);
            t.think(ex, busy, p, "", "", 1500, "balanced", 8);
            await(busy.entered);
            t.think(ex, skipped, p, "", "", 1500, "balanced", 9);
            t.think(ex, Slow.open(), p, "", "", 1500, "balanced", 10);
            busy.release.countDown();
            drain(ex);
            check("Maia: вытесненный запрос не считается, нужный отвечает",
                    !p.got.contains("move 9 e2e4") && p.got.contains("move 10 e2e4"), p.got.toString());

            // Build 13: запрос вытеснен, пока Maia уже считала: ни ход, ни ошибка странице не уходят
            for (boolean fail : new boolean[]{false, true}) {
                p = new Probe();
                Slow stale = new Slow(fail, false);
                t.think(ex, stale, p, "", "", 1500, "balanced", 20);
                await(stale.entered);
                t.think(ex, Slow.open(), p, "", "", 1500, "balanced", 21);
                stale.release.countDown();
                drain(ex);
                check("Maia: " + (fail ? "ошибка" : "ответ") + " запроса, вытесненного во время расчёта, странице не отправляется",
                        p.got.equals(java.util.List.of("move 21 e2e4")), p.got.toString());
            }

            // нехватка памяти объясняется по-человечески, а не английским текстом или «null»
            for (Throwable failure : new Throwable[]{new OutOfMemoryError(), new OutOfMemoryError("Failed to allocate a 123 byte allocation"),
                    new IllegalStateException("Failed to allocate memory for requested buffer of size 5")}) {
                p = new Probe();
                t.think(ex, throwing(failure), p, "", "", 1500, "balanced", 22);
                drain(ex);
                check("Maia: нехватка памяти названа прямо (" + failure.getClass().getSimpleName() + ")",
                        p.got.equals(java.util.List.of("error 22 не хватило памяти")), p.got.toString());
            }
            p = new Probe();
            t.think(ex, throwing(new NullPointerException()), p, "", "", 1500, "balanced", 23);
            drain(ex);
            check("Maia: ошибка без текста не превращается в null", p.got.equals(java.util.List.of("error 23 NullPointerException")), p.got.toString());

            // пачка запросов подряд: очередь не растёт впустую, отвечает только последний
            p = new Probe();
            Stoppable first30 = new Stoppable();
            int[] computed = {0};
            t.think(ex, first30, p, "", "", 1500, "balanced", 100);
            await(first30.entered);
            // рабочий поток придержан, пока не придут все запросы: иначе на загруженной машине он успевает посчитать
            // промежуточный, пока тот ещё последний, и это не ошибка очереди
            java.util.concurrent.CountDownLatch burst = new java.util.concurrent.CountDownLatch(1);
            ex.execute(() -> await(burst));
            for (int i = 101; i <= 150; i++) {
                t.think(ex, new Thinker.Engine() {
                    @Override
                    public void prepare() {
                    }

                    @Override
                    public String choose(String fen, String moves, int elo, String style, Thinker.Ticket ticket) {
                        computed[0]++;
                        return "e2e4";
                    }
                }, p, "", "", 1500, "balanced", i);
            }
            burst.countDown();
            drain(ex);
            check("Maia: из 50 запросов подряд считается и отвечает только нужный",
                    computed[0] == 1 && p.got.equals(java.util.List.of("move 150 e2e4")),
                    computed[0] + " " + p.got);

            // отмена прерывает идущий расчёт: новым запросом, страницей, отменой и закрытием
            String[] how = {"новый запрос", "новая страница", "отмена"};
            for (int i = 0; i < how.length; i++) {
                p = new Probe();
                Stoppable stuck = new Stoppable();
                t.think(ex, stuck, p, "", "", 1500, "balanced", 30 + i);
                await(stuck.entered);
                if (i == 0) t.think(ex, Slow.open(), p, "", "", 1500, "balanced", 40);
                else if (i == 1) t.newPage();
                else t.cancel();
                drain(ex);
                check("Maia: расчёт прерывается (" + how[i] + ")", stuck.stopped.getCount() == 0
                        && p.got.equals(i == 0 ? java.util.List.of("move 40 e2e4") : java.util.List.<String>of()), p.got.toString());
            }
            // отменили раньше, чем движок успел сказать, как его прерывать
            Thinker.Ticket early = new Thinker.Ticket();
            early.cancel();
            int[] stops = {0};
            early.onCancel(() -> stops[0]++);
            check("Maia: отмена до начала расчёта прерывает его сразу", stops[0] == 1);
            // после конца расчёта прерывать нечего: тот объект уже закрыт
            Thinker.Ticket late2 = new Thinker.Ticket();
            late2.onCancel(() -> stops[0]++);
            late2.done();
            late2.cancel();
            check("Maia: законченный расчёт не прерывается", stops[0] == 1);

            // закрытие приложения
            p = new Probe();
            Slow closing = new Slow(false, false);
            Slow queued = new Slow(false, false);
            t.think(ex, closing, p, "", "", 1500, "balanced", 11);
            await(closing.entered);
            t.think(ex, queued, p, "", "", 1500, "balanced", 12);
            t.cancel();
            closing.release.countDown();
            queued.release.countDown();
            drain(ex);
            check("Maia: при закрытии приложения ожидающие запросы не выполняются", !p.got.contains("move 12 e2e4"), p.got.toString());
        } finally {
            ex.shutdownNow();
        }
    }

    private static void await(java.util.concurrent.CountDownLatch latch) {
        try {
            if (!latch.await(5, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("не дождались движка");
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void check(String name, boolean ok, String detail) {
        check(ok ? name : name + "  [" + detail + "]", ok);
    }

    private static void check(String name, boolean ok) {
        System.out.println((ok ? "  ok   " : "  FAIL ") + name);
        if (!ok) failures++;
    }
}
