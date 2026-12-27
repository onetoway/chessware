package com.khaos.maiachess;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Оболочка: показывает веб-интерфейс из assets/web и крутит Maia в фоне. */
public final class MainActivity extends Activity {
    private static final String TAG = "MaiaLife";
    private static final String MODEL = "maia3.onnx";
    /** 1 = играет как люди этого рейтинга, 0 = всегда самый вероятный ход. */
    private static final int SAVE_PGN = 1;
    private static final String PENDING_PGN = "pendingPgn";
    private static final int OPEN_PGN = 2;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Maia maia;   // трогаем только из worker
    private WebView web;
    private ClipboardManager clipboard;
    private String pendingPgn;   // текст, ждущий выбора файла
    private StateStore state;   // копия сохранений страницы в файлах: переживает убийство процесса
    private final Thinker thinker = new Thinker();   // ответы Maia прежней страницы отбрасываются
    private String importResult = "";   // разобранный файл, ждущий, пока страница его заберёт
    private FrameLayout root;
    private boolean resumed;
    private Object backCallback;   // OnBackInvokedCallback, только Android 13+

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Log.i(TAG, "onCreate activity=" + System.identityHashCode(this) + " восстановление=" + (saved != null)
                + " флаги=0x" + Integer.toHexString(getIntent().getFlags()) + " задача=" + getTaskId());
        if (saved != null) pendingPgn = saved.getString(PENDING_PGN);
        clipboard = getSystemService(ClipboardManager.class);
        state = new StateStore(new File(getFilesDir(), "state"));
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF141414);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(root);
        createWebView();
        if (Build.VERSION.SDK_INT >= 33) {
            // С Android 13 «Назад» (кнопкой и жестом) приходит сюда, а не в onBackPressed; на Android 16 onBackPressed не вызывается вовсе
            OnBackInvokedCallback callback = this::handleBack;
            backCallback = callback;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
        }

        // Часы идут с первой секунды, поэтому модель грузим заранее, а не на первом ходу.
        worker.execute(() -> {
            try {
                loadEngine();
            } catch (Throwable ignored) {
                // ошибку покажет первый запрос хода
            }
        });
    }

    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(0xFF141414);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            /** Процесс отрисовки убила система (чаще всего из-за нехватки памяти): без этого обработчика падает всё приложение. */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == web) recoverWebView();
                return true;
            }
        });
        root.addView(web);
        web.loadUrl("file:///android_asset/web/index.html");
    }

    /** Партия лежит в localStorage (его держит процесс приложения), поэтому страница просто собирается заново. */
    private void recoverWebView() {
        thinker.newPage();
        root.removeView(web);
        web.destroy();
        createWebView();
        if (!resumed) web.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString(PENDING_PGN, pendingPgn);
    }

    @Override
    protected void onPause() {
        resumed = false;
        Log.i(TAG, "onPause activity=" + System.identityHashCode(this) + " web=" + System.identityHashCode(web));
        web.evaluateJavascript("window.App && App.pause()", r -> Log.i(TAG, "App.pause() -> " + r));
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        // после сброса модели в фоне вернуть её, пока человек смотрит на доску, а не на первом ходу Maia
        worker.execute(() -> {
            try {
                loadEngine();
            } catch (Throwable ignored) {
                // ошибку покажет запрос хода
            }
        });
        Log.i(TAG, "onResume activity=" + System.identityHashCode(this) + " web=" + System.identityHashCode(web));
        web.onResume();
        web.evaluateJavascript("window.App && App.resume()", r -> Log.i(TAG, "App.resume() -> " + r));
    }

    /**
     * Приложение не на экране и ушло в список кэшированных процессов: около 700 МБ модели — первое, что стоит вернуть системе,
     * иначе при нехватке памяти она убьёт весь процесс. Модель вернётся в onResume.
     */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_BACKGROUND && !resumed) {
            worker.execute(() -> {
                try {
                    if (maia != null) maia.close();
                } catch (Exception ignored) {
                    // всё равно отпускаем
                }
                maia = null;
            });
        }
    }

    /** Страница сама решает, что закрыть; если ей нечего закрывать, выходим. */
    private void handleBack() {
        web.evaluateJavascript("window.App ? App.back() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    /** Android 12 и старше. */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_PGN) {
            Uri chosen = result == RESULT_OK && data != null ? data.getData() : null;
            // не на потоке Maia: он может быть занят, и не на главном: файл может лежать в облаке
            if (chosen != null) new Thread(() -> deliverImport(readImport(chosen))).start();
            return;
        }
        if (request != SAVE_PGN) return;
        String text = pendingPgn;
        pendingPgn = null;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null || text == null) return;   // пользователь передумал
        boolean ok = false;
        try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
            if (out != null) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                ok = true;
            }
        } catch (IOException | RuntimeException ignored) {
            // сообщим в интерфейсе, что не вышло
        }
        script("window.App && App.onSaved(" + ok + ")");
    }

    private String readImport(Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in != null) {
                byte[] bytes = PgnImport.readLimited(in);
                return bytes == null ? "{\"error\":\"Файл больше 2 МБ\"}" : PgnImport.parse(PgnImport.decode(bytes)).json();
            }
        } catch (IOException | RuntimeException | OutOfMemoryError ignored) {
            // сообщим в интерфейсе
        }
        return "{\"error\":\"Не удалось прочитать файл\"}";
    }

    private void deliverImport(String json) {
        synchronized (this) {
            importResult = json;
        }
        script("window.App && App.onPgnImported()");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Log.i(TAG, "onNewIntent activity=" + System.identityHashCode(this));
    }

    @Override
    protected void onDestroy() {
        Log.i(TAG, "onDestroy activity=" + System.identityHashCode(this) + " завершается=" + isFinishing());
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
        }
        thinker.cancel();
        worker.execute(() -> {
            try {
                if (maia != null) maia.close();
                maia = null;
            } catch (Exception ignored) {
                // закрываемся в любом случае
            }
        });
        worker.shutdown();
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    private void script(String code) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript(code, null);
        });
    }

    /** Только из worker. */
    private void loadEngine() throws Exception {
        if (maia != null) return;
        File model = modelFile();
        try {
            maia = new Maia(model.getAbsolutePath(),
                    Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors())));
        } catch (Exception e) {
            model.delete();   // копия могла побиться, в следующий раз распакуем заново
            throw e;
        }
    }

    private final Thinker.Engine engine = new Thinker.Engine() {
        @Override
        public void prepare() throws Exception {
            loadEngine();
        }

        @Override
        public String choose(String fen, String moves, int elo, String style, Thinker.Ticket ticket) throws Exception {
            Style character = Style.parse(style);
            Chess.Game game = Rules.replay(fen, moves);
            if (game.plies() != Rules.count(moves)) {
                throw new IllegalStateException("Партия повреждена");
            }
            return Chess.uci(maia.chooseMove(game.position(), elo, character, ticket));
        }
    };

    private final Thinker.Sink sink = new Thinker.Sink() {
        @Override
        public void move(int request, String uci) {
            script("App.onBotMove(" + request + ",'" + uci + "')");
        }

        @Override
        public void error(int request, String message) {
            script("App.onBotError(" + request + ",'" + message + "')");
        }
    };

    private final class Bridge {
        /** «время\nзначение» последней записи или пустая строка. */
        @JavascriptInterface
        public String loadState(String key) {
            return state.load(key);
        }

        /** Время передаётся строкой: число из JavaScript приходит в Java как double. */
        @JavascriptInterface
        public boolean saveState(String key, String value, String time) {
            try {
                return state.save(key, value, Long.parseLong(time));
            } catch (RuntimeException e) {
                return false;
            }
        }

        @JavascriptInterface
        public String info(String fen, String moves) {
            return Rules.info(fen, moves);
        }

        @JavascriptInterface
        public String checkFen(String fen) {
            return Rules.checkFen(fen);
        }

        /** Пустая строка, если партию не удалось записать. */
        @JavascriptInterface
        public String pgn(String fen, String moves, String date, String round, String white, String black,
                          String result, String whiteElo, String blackElo, String timeControl,
                          String termination, String maiaStyle) {
            try {
                return Pgn.build(fen, moves, date, round, white, black, result,
                        "WhiteElo", whiteElo, "BlackElo", blackElo,
                        "TimeControl", timeControl, "Termination", termination,
                        "MaiaStyle", maiaStyle);
            } catch (IllegalArgumentException e) {
                return "";
            }
        }

        /** Асинхронно; ответ приходит в App.onBotMove или App.onBotError. */
        @JavascriptInterface
        public void think(String fen, String moves, int elo, String style, int request) {
            thinker.think(worker, engine, sink, fen, moves, elo, style, request);
        }

        /** Страница больше не ждёт ответ: отмена хода, уход с доски, конец партии. */
        @JavascriptInterface
        public void cancelThink() {
            thinker.cancel();
        }

        @JavascriptInterface
        public String sans(String fen, String moves) {
            return Rules.sans(fen, moves);
        }

        /** PGN импортированной партии с её заголовками; пустая строка, если запись испорчена. */
        @JavascriptInterface
        public String pgnExport(String fen, String moves, String tags) {
            try {
                return Pgn.export(fen, moves, tags);
            } catch (IllegalArgumentException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void openPgn() {
            runOnUiThread(() -> {
                // тип не уточняется: разные файловые программы называют .pgn по-разному
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(open, OPEN_PGN);
                } catch (RuntimeException e) {
                    deliverImport("{\"error\":\"Не удалось открыть выбор файла\"}");
                }
            });
        }

        /** Результат чтения файла; отдаётся один раз. */
        @JavascriptInterface
        public String takeImport() {
            synchronized (MainActivity.this) {
                String result = importResult;
                importResult = "";
                return result;
            }
        }

        @JavascriptInterface
        public String clipboardText() {
            ClipData clip = clipboard.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return "";
            CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
            return text == null ? "" : text.toString();
        }

        @JavascriptInterface
        public void copyText(String text) {
            clipboard.setPrimaryClip(ClipData.newPlainText("PGN", text));
        }

        @JavascriptInterface
        public void shareText(String text) {
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(send, "PGN")));
        }

        @JavascriptInterface
        public void savePgn(String name, String text) {
            runOnUiThread(() -> {
                pendingPgn = text;
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/x-chess-pgn")
                        .putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(create, SAVE_PGN);
                } catch (RuntimeException e) {
                    pendingPgn = null;
                    script("window.App && App.onSaved(false)");
                }
            });
        }
    }

    /** ONNX Runtime нужен обычный файл, поэтому один раз копируем модель из APK. */
    private File modelFile() throws IOException {
        long size;
        try (AssetFileDescriptor fd = getAssets().openFd(MODEL)) {
            size = fd.getLength();
        }
        return ModelFile.ensure(getFilesDir(), MODEL, size, () -> getAssets().open(MODEL));
    }
}
