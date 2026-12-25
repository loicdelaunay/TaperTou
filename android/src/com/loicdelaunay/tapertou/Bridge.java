package com.loicdelaunay.tapertou;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;

/** Ce que la page peut demander à l'appli. L'autre moitié est dans src/app/android.ts. */
final class Bridge {
    private final MainActivity app;
    private final Updates updates;

    Bridge(MainActivity app, Updates updates) {
        this.app = app;
        this.updates = updates;
    }

    @JavascriptInterface
    public String version() {
        return updates.versionName();
    }

    @JavascriptInterface
    public String edges() {
        return app.edges();
    }

    @JavascriptInterface
    public void check(int id) {
        updates.check(id);
    }

    @JavascriptInterface
    public void download(int id) {
        updates.download(id);
    }

    @JavascriptInterface
    public void install(int id) {
        updates.install(id);
    }

    @JavascriptInterface
    public void share(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        start(Intent.createChooser(send, null));
    }

    @JavascriptInterface
    public void open(String url) {
        // Seulement des pages web : la page ne doit pas pouvoir lancer autre chose sur le téléphone.
        if (url.startsWith("https://")) start(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
    }

    @JavascriptInterface
    public void quit() {
        app.runOnUiThread(app::finishAndRemoveTask);
    }

    private void start(Intent intent) {
        app.runOnUiThread(() -> {
            try {
                app.startActivity(intent);
            } catch (ActivityNotFoundException ignored) {
                // Un téléphone sans navigateur : il n'y a rien à ouvrir.
            }
        });
    }
}
