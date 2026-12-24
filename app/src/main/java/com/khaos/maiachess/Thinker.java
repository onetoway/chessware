package com.khaos.maiachess;

import java.util.concurrent.Executor;

/**
 * Очередь запросов к Maia: решает, чей ответ ещё нужен странице. Без Android, поэтому проверяется обычными тестами.
 * Ответ нужен, только если страницу (WebView) не пересоздавали и запрос не вытеснен более новым или отменён.
 * Ненужный расчёт не только отбрасывается, но и прерывается: иначе он держит очередь.
 */
final class Thinker {
    /** Модель и расчёт; вызывается только из рабочего потока. */
    interface Engine {
        void prepare() throws Exception;

        String choose(String fen, String moves, int elo, String style, Ticket ticket) throws Exception;
    }

    interface Sink {
        void move(int request, String uci);

        void error(int request, String message);
    }

    /** Отмена одного расчёта. Движок говорит, как прервать идущий расчёт; отменяют из другого потока. */
    static final class Ticket {
        private boolean cancelled;
        private Runnable stop;

        synchronized void onCancel(Runnable action) {
            if (cancelled) action.run();
            else stop = action;
        }

        /** Расчёт кончился: прерывать больше нечего, и объект, который прерывал, можно закрывать. */
        synchronized void done() {
            stop = null;
        }

        synchronized void cancel() {
            cancelled = true;
            if (stop != null) stop.run();
        }
    }

    private int latestRequest;
    private int epoch;
    private Ticket running;

    /** Страницу собрали заново: всё, что считалось для прежней, больше никому не нужно. */
    synchronized void newPage() {
        epoch++;
        cancel();
    }

    /** Ответ больше не нужен: партию отменили, сменили позицию или закрывают приложение. */
    synchronized void cancel() {
        latestRequest = -1;
        if (running != null) running.cancel();
    }

    private synchronized boolean wanted(int request, int page) {
        return request == latestRequest && page == epoch;
    }

    void think(Executor worker, Engine engine, Sink sink, String fen, String moves, int elo, String style, int request) {
        final int page;
        synchronized (this) {
            cancel();
            latestRequest = request;
            page = epoch;
        }
        worker.execute(() -> {
            if (!wanted(request, page)) return;
            try {
                engine.prepare();
                Ticket ticket = new Ticket();
                synchronized (this) {
                    if (!wanted(request, page)) return;
                    running = ticket;
                }
                String uci = engine.choose(fen, moves, elo, style, ticket);
                if (wanted(request, page)) sink.move(request, uci);
            } catch (Throwable t) {
                // прерванный расчёт тоже кончается ошибкой, но его ответа никто не ждёт
                if (wanted(request, page)) sink.error(request, describe(t));
            }
        });
    }

    /** Что сказать человеку об ошибке. */
    static String describe(Throwable t) {
        String message = t.getMessage();
        if (t instanceof OutOfMemoryError || message != null && message.contains("allocate")) return "не хватило памяти";
        return clean(message == null ? t.getClass().getSimpleName() : message);
    }

    /** Текст уходит в строку JavaScript, поэтому остаются только буквы, цифры и простая пунктуация. */
    static String clean(String message) {
        return String.valueOf(message).replaceAll("[^\\p{L}\\p{N} .,:_/-]", " ");
    }
}
