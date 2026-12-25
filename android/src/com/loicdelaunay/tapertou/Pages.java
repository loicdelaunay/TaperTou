package com.loicdelaunay.tapertou;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/**
 * Les fichiers du jeu, lus dans l'APK. La page a une adresse ordinaire du site, jamais demandée au réseau : elle a ainsi un stockage à
 * elle, et le serveur de jeu en ligne la reconnaît comme il reconnaît la version web.
 */
final class Pages {
    static final String HOST = "loicdelaunay.com";
    private static final String ROOT = "/tapertou-appli/";
    static final String HOME = "https://" + HOST + ROOT + "index.html";

    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[][] all = {
            {"html", "text/html"}, {"js", "text/javascript"}, {"css", "text/css"}, {"json", "application/json"}, {"txt", "text/plain"},
            {"webp", "image/webp"}, {"png", "image/png"}, {"svg", "image/svg+xml"}, {"woff2", "font/woff2"}, {"woff", "font/woff"},
            {"ogg", "audio/ogg"}, {"mp3", "audio/mpeg"}, {"wasm", "application/wasm"},
        };
        for (String[] t : all) TYPES.put(t[0], t[1]);
    }

    /** La politique du jeu installé sur un ordinateur (electron/assets.ts), sans les liaisons en clair : ici, pas de réseau local. */
    private static final String POLICY = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        + "font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob: wss:; "
        + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";

    private Pages() {}

    static boolean ours(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(ROOT);
    }

    static WebResourceResponse serve(AssetManager assets, WebResourceRequest request, boolean test) {
        Uri u = request.getUrl();
        // Rien d'autre que le jeu ne se charge dans cette page.
        if (!ours(u) || !"GET".equals(request.getMethod())) return answer(403, "Forbidden", "text/plain", null, test);
        String file = u.getPath().substring(ROOT.length());
        if (file.contains("..")) return answer(403, "Forbidden", "text/plain", null, test);
        String type = TYPES.get(file.substring(file.lastIndexOf('.') + 1));
        try {
            return answer(200, "OK", type == null ? "application/octet-stream" : type, assets.open("jeu/" + file), test);
        } catch (IOException e) {
            return answer(404, "Not Found", "text/plain", null, test);
        }
    }

    private static WebResourceResponse answer(int code, String reason, String type, java.io.InputStream body, boolean test) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", test ? POLICY.replace(" wss:;", " wss: ws:;") : POLICY);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("xml");
        return new WebResourceResponse(type, text ? "utf-8" : null, code, reason, headers, body == null ? new ByteArrayInputStream(new byte[0]) : body);
    }
}
