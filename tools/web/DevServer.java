import com.khaos.maiachess.Pgn;
import com.khaos.maiachess.PgnImport;
import com.khaos.maiachess.Rules;
import com.sun.net.httpserver.HttpServer;

import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

/**
 * Только для тестов интерфейса: раздаёт assets/web и отвечает настоящими правилами,
 * вместо Java-моста Android. Запуск: java DevServer путь/к/assets/web [порт]
 */
public class DevServer {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args[0]).toAbsolutePath().normalize();
        int port = args.length > 1 ? Integer.parseInt(args[1]) : 8765;
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.createContext("/", x -> {
            try {
                String path = x.getRequestURI().getPath();
                Map<String, String> q = query(x.getRequestURI().getRawQuery());
                byte[] body;
                String type = "text/plain";
                if (path.equals("/info")) {
                    body = utf8(Rules.info(q.get("fen"), q.get("moves")));
                } else if (path.equals("/checkFen")) {
                    body = utf8(Rules.checkFen(q.get("fen")));
                } else if (path.equals("/sans")) {
                    body = utf8(Rules.sans(q.get("fen"), q.get("moves")));
                } else if (path.equals("/pgnExport")) {
                    body = utf8(export(q));
                } else if (path.equals("/import")) {
                    java.io.ByteArrayOutputStream raw = new java.io.ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    for (int n; (n = x.getRequestBody().read(chunk)) > 0; ) raw.write(chunk, 0, n);
                    body = utf8(PgnImport.parse(PgnImport.decode(raw.toByteArray())).json());
                } else if (path.equals("/pgn")) {
                    body = utf8(pgn(q));
                } else {
                    Path file = root.resolve(path.equals("/") ? "index.html" : path.substring(1)).normalize();
                    if (!file.startsWith(root) || !Files.isRegularFile(file)) {
                        x.sendResponseHeaders(404, -1);
                        return;
                    }
                    body = Files.readAllBytes(file);
                    type = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".css") ? "text/css"
                            : path.endsWith(".js") ? "text/javascript" : path.endsWith(".mp3") ? "audio/mpeg" : "text/html";
                }
                x.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
                x.sendResponseHeaders(200, body.length == 0 ? -1 : body.length);
                if (body.length > 0) x.getResponseBody().write(body);
            } finally {
                x.close();
            }
        });
        server.start();
    }

    private static String export(Map<String, String> q) {
        try {
            return Pgn.export(q.get("fen"), q.get("moves"), q.get("tags"));
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    /** То же самое, что MainActivity.Bridge.pgn. */
    private static String pgn(Map<String, String> q) {
        try {
            return Pgn.build(q.get("fen"), q.get("moves"), q.get("date"), q.get("round"), q.get("white"),
                    q.get("black"), q.get("result"),
                    "WhiteElo", q.get("whiteElo"), "BlackElo", q.get("blackElo"),
                    "TimeControl", q.get("timeControl"), "Termination", q.get("termination"),
                    "MaiaStyle", q.get("maiaStyle"));
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    private static byte[] utf8(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static Map<String, String> query(String raw) throws java.io.UnsupportedEncodingException {
        Map<String, String> map = new HashMap<>();
        if (raw == null) return map;
        for (String pair : raw.split("&")) {
            String[] kv = pair.split("=", 2);
            map.put(kv[0], kv.length > 1 ? URLDecoder.decode(kv[1], "UTF-8") : "");
        }
        return map;
    }
}
