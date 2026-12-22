package com.khaos.maiachess;

import java.util.concurrent.Executor;

/**
 * Очередь запросов к Maia: решает, чей ответ ещё нужен странице. Без Android, поэтому проверяется обычными тестами.
 * Ответ нужен, только если страницу (WebView) не пересоздавали и запрос не вытеснен более новым.
 */
final class Thinker {
    /** Модель и расчёт; вызывается только из рабочего потока. */
    interface Engine {
        void prepare() throws Exception;

        String choose(String fen, String moves, int elo, String style) throws Exception;
    }

    interface Sink {
        void move(int request, String uci);

        void error(int request, String message);
    }

    private volatile int latestRequest;
    private volatile int epoch;

    /** Страницу собрали заново: всё, что считалось для прежней, больше никому не нужно. */
    void newPage() {
        epoch++;
        latestRequest = -1;
    }

    /** Приложение закрывается. */
    void cancelAll() {
        latestRequest = -1;
    }

    void think(Executor worker, Engine engine, Sink sink, String fen, String moves, int elo, String style, int request) {
        latestRequest = request;
        final int page = epoch;
        worker.execute(() -> {
            if (request != latestRequest || page != epoch) return;
            try {
                engine.prepare();
                if (request != latestRequest || page != epoch) return;
                String uci = engine.choose(fen, moves, elo, style);
                if (page != epoch) return;
                sink.move(request, uci);
            } catch (Throwable t) {
                if (page != epoch) return;   // страницу пересобрали: её прежняя ошибка не должна попасть в новую
                sink.error(request, clean(t.getMessage()));
            }
        });
    }

    /** Текст уходит в строку JavaScript, поэтому остаются только буквы, цифры и простая пунктуация. */
    static String clean(String message) {
        return String.valueOf(message).replaceAll("[^\\p{L}\\p{N} .,:_/-]", " ");
    }
}
