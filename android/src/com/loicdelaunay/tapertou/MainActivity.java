package com.loicdelaunay.tapertou;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.RoundedCorner;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/** Le seul écran de l'appli : la page du jeu, en plein écran, servie depuis l'APK. */
public final class MainActivity extends Activity {
    static final String TAG = "TaperTou";
    static final int INSTALL_PERMISSION = 1;

    private FrameLayout stage;
    private WebView page;
    private Bridge bridge;
    private Updates updates;
    /** Marges de la zone sûre, en px de la page : haut, droite, bas, gauche. */
    private volatile String edges = "0,0,0,0";
    private int density;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // Le décor passe sous la caméra ; l'interface, elle, s'en écarte grâce aux marges envoyées à la page.
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams look = getWindow().getAttributes();
            look.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(look);
        }
        density = getResources().getConfiguration().densityDpi;
        updates = new Updates(this);
        stage = new FrameLayout(this);
        setContentView(stage);
        stage.setOnApplyWindowInsetsListener((view, insets) -> {
            measure(insets);
            return insets;
        });
        hideBars();
        openPage();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void openPage() {
        page = new WebView(this);
        page.setBackgroundColor(0xFF1A1126);
        page.setOverScrollMode(View.OVER_SCROLL_NEVER);
        page.setVerticalScrollBarEnabled(false);
        page.setHorizontalScrollBarEnabled(false);
        WebSettings s = page.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        // La taille des textes se règle dans le jeu : celle du téléphone ferait déborder les étiquettes.
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled(isTest());
        bridge = new Bridge(this, updates);
        page.addJavascriptInterface(bridge, "TaperTouAndroid");
        page.setWebViewClient(new Usher());
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR || isTest()) Log.w(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }

            @Override
            public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
                result.confirm();
                return true;
            }
        });
        stage.addView(page, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        page.loadUrl(Pages.HOME);
    }

    /** Une version d'essai, construite par la CI : on peut l'inspecter et lui montrer un faux GitHub. */
    boolean isTest() {
        return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    String edges() {
        return edges;
    }

    /** Appelle une fonction de src/app/android.ts, depuis n'importe quel fil. */
    void tell(String call) {
        runOnUiThread(() -> {
            if (page != null) page.evaluateJavascript("window.tapertouDesk && tapertouDesk." + call, null);
        });
    }

    /* ── Plein écran et zone sûre ── */

    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsets.Type.systemBars());
        } else {
            hideOldBars();
        }
    }

    @SuppressWarnings("deprecation")
    private void hideOldBars() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        // Le clavier, un appel ou le partage font revenir les barres : on les range en reprenant la main.
        if (focused) hideBars();
    }

    /**
     * Où est la caméra, et de combien les coins sont-ils arrondis ? Appelé à chaque rotation, pliage ou partage d'écran. Android donne
     * une marge par côté, où que soit le trou ; pour les coins, une boîte écartée des bords de 0,3 rayon y tient tout juste.
     */
    private void measure(WindowInsets insets) {
        int top = 0, right = 0, bottom = 0, left = 0;
        if (Build.VERSION.SDK_INT >= 28) {
            DisplayCutout hole = insets.getDisplayCutout();
            if (hole != null) {
                top = hole.getSafeInsetTop();
                right = hole.getSafeInsetRight();
                bottom = hole.getSafeInsetBottom();
                left = hole.getSafeInsetLeft();
            }
        }
        if (Build.VERSION.SDK_INT >= 31) {
            int tl = corner(insets, RoundedCorner.POSITION_TOP_LEFT), tr = corner(insets, RoundedCorner.POSITION_TOP_RIGHT);
            int br = corner(insets, RoundedCorner.POSITION_BOTTOM_RIGHT), bl = corner(insets, RoundedCorner.POSITION_BOTTOM_LEFT);
            top = Math.max(top, Math.max(tl, tr));
            right = Math.max(right, Math.max(tr, br));
            bottom = Math.max(bottom, Math.max(bl, br));
            left = Math.max(left, Math.max(tl, bl));
        } else {
            int some = Math.round(6 * getResources().getDisplayMetrics().density);
            top = Math.max(top, some);
            right = Math.max(right, some);
            bottom = Math.max(bottom, some);
            left = Math.max(left, some);
        }
        float px = getResources().getDisplayMetrics().density;
        edges = (int) Math.ceil(top / px) + "," + (int) Math.ceil(right / px) + "," + (int) Math.ceil(bottom / px) + "," + (int) Math.ceil(left / px);
        tell("edges('" + edges + "')");
    }

    private static int corner(WindowInsets insets, int position) {
        if (Build.VERSION.SDK_INT < 31) return 0;
        RoundedCorner c = insets.getRoundedCorner(position);
        return c == null ? 0 : (int) Math.ceil(c.getRadius() * 0.3);
    }

    /**
     * Les deux écrans d'un pliable n'ont pas toujours la même densité de points. La page se remet alors en place avec la densité d'avant, et
     * ne remplit plus l'écran, ou le dépasse. Changer sa taille d'un point, puis la rendre, l'oblige à refaire le calcul avec la bonne.
     */
    @Override
    public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        if (now.densityDpi == density) return;
        density = now.densityDpi;
        // Android annonce le changement avant de l'avoir fini : on repasse un peu plus tard, pour les téléphones lents.
        for (int wait : new int[] {100, 500, 1500}) {
            stage.postDelayed(() -> nudge(1), wait);
            stage.postDelayed(() -> nudge(0), wait + 60);
        }
    }

    private void nudge(int by) {
        if (page == null) return;
        FrameLayout.LayoutParams place = (FrameLayout.LayoutParams) page.getLayoutParams();
        place.bottomMargin = by;
        page.setLayoutParams(place);
        if (by == 0) stage.requestApplyInsets();
    }

    /* ── Vie de l'appli ── */

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        tell("back()");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == INSTALL_PERMISSION) updates.permissionAnswered();
    }

    @Override
    protected void onDestroy() {
        updates.close();
        if (page != null) {
            stage.removeView(page);
            page.destroy();
            page = null;
        }
        super.onDestroy();
    }

    /** Sert les fichiers du jeu, et envoie tout le reste au navigateur. */
    private final class Usher extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return Pages.serve(getAssets(), request, isTest());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri to = request.getUrl();
            if (Pages.ours(to)) return false;
            bridge.open(to.toString());
            return true;
        }

        /** Android a tué la page pour récupérer de la mémoire : on la rouvre, au lieu de laisser l'appli tomber avec elle. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.w(TAG, "page perdue, " + (detail.didCrash() ? "plantage" : "mémoire reprise par Android"));
            if (view == page) {
                stage.removeView(view);
                view.destroy();
                page = null;
                if (!isFinishing()) openPage();
            }
            return true;
        }
    }
}
