package com.loicdelaunay.tapertou;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Mises à jour depuis la publication GitHub. L'annonce, latest-android.json, donne la version, la taille et l'empreinte de l'APK. Android
 * vérifie ensuite lui-même qu'il est signé avec la même clé que l'appli installée : un autre fichier serait refusé.
 *
 * Rien ne se télécharge ni ne s'installe sans un oui du joueur, donné dans la page.
 */
final class Updates {
    private static final String RELEASES = "https://github.com/loicdelaunay/TaperTou/releases";
    private static final String FILE = "TaperTou-android.apk";
    private static final String DONE = "com.loicdelaunay.tapertou.INSTALL";
    private static final long SPARE = 50_000_000;

    private final MainActivity app;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private JSONObject news;
    private volatile int installing;
    private volatile boolean asked;

    private final BroadcastReceiver verdict = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            onVerdict(intent);
        }
    };

    Updates(MainActivity app) {
        this.app = app;
        IntentFilter filter = new IntentFilter(DONE);
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(verdict, filter, Context.RECEIVER_NOT_EXPORTED);
        else app.registerReceiver(verdict, filter);
    }

    void close() {
        app.unregisterReceiver(verdict);
        work.shutdownNow();
    }

    String versionName() {
        return me().versionName;
    }

    private PackageInfo me() {
        try {
            return app.getPackageManager().getPackageInfo(app.getPackageName(), 0);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings("deprecation")
    private long versionCode() {
        return Build.VERSION.SDK_INT >= 28 ? me().getLongVersionCode() : me().versionCode;
    }

    /** Une panne que le joueur doit pouvoir lire. Son code désigne un message de src/app/android.ts. */
    private static final class Trouble extends Exception {
        Trouble(String code) {
            super(code);
        }
    }

    private interface Task {
        /** Renvoie la réponse, déjà écrite en JSON. */
        String run() throws IOException, JSONException, Trouble;
    }

    private void answer(int id, Task task) {
        work.execute(() -> {
            try {
                app.tell("answer(" + id + ",true," + task.run() + ")");
            } catch (Trouble e) {
                app.tell("answer(" + id + ",false," + JSONObject.quote(e.getMessage()) + ")");
            } catch (IOException e) {
                Log.w(MainActivity.TAG, e);
                app.tell("answer(" + id + ",false,'network')");
            } catch (JSONException | RuntimeException e) {
                Log.w(MainActivity.TAG, e);
                app.tell("answer(" + id + ",false,'corrupt')");
            }
        });
    }

    /* ── Annonce ── */

    void check(int id) {
        answer(id, () -> {
            JSONObject n;
            try {
                n = new JSONObject(new String(read(base() + "/latest/download/latest-android.json", 200_000), "UTF-8"));
            } catch (FileNotFoundException e) {
                return "null"; // une version sortie sans son appli Android : rien de neuf ici
            }
            if (n.getLong("code") <= versionCode()) return "null";
            // Une page d'erreur ou un fichier trafiqué n'ira pas plus loin.
            if (!FILE.equals(n.getString("file")) || !n.getString("version").matches("[0-9]+(\\.[0-9]+){2}[0-9A-Za-z.-]*") || !n.getString("sha256").matches("[0-9a-f]{64}")) {
                throw new JSONException("annonce inattendue");
            }
            news = n;
            return new JSONObject().put("version", n.getString("version")).put("notes", n.optString("notes")).put("size", n.getLong("size") / 1e6).toString();
        });
    }

    /** GitHub, sauf pour une version d'essai à qui l'on montre un faux. */
    private String base() {
        String other = app.isTest() ? app.getIntent().getStringExtra("github") : null;
        return other == null ? RELEASES : other;
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20_000);
        c.setReadTimeout(30_000);
        c.setRequestProperty("Accept-Encoding", "identity");
        int code = c.getResponseCode();
        if (code != 200) {
            c.disconnect();
            if (code == 404) throw new FileNotFoundException(url);
            throw new IOException("réponse " + code + " de " + url);
        }
        return c;
    }

    private static byte[] read(String url, int most) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[8192];
            for (int n = in.read(part); n >= 0; n = in.read(part)) {
                out.write(part, 0, n);
                if (out.size() > most) throw new IOException("annonce démesurée");
            }
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    /* ── Téléchargement ── */

    private File apk() {
        return new File(app.getCacheDir(), "maj.apk");
    }

    void download(int id) {
        answer(id, () -> {
            JSONObject n = news;
            if (n == null) throw new Trouble("network");
            long size = n.getLong("size");
            File to = apk();
            if (genuine(to, n)) return "null"; // déjà là, après un refus au moment d'installer
            if (app.getCacheDir().getUsableSpace() < size * 2 + SPARE) throw new Trouble("space");
            HttpURLConnection c = open(base() + "/download/v" + n.getString("version") + "/" + FILE);
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] part = new byte[1 << 16];
                long got = 0, start = System.nanoTime(), told = start;
                for (int k = in.read(part); k >= 0; k = in.read(part)) {
                    out.write(part, 0, k);
                    got += k;
                    if (got > size) throw new Trouble("corrupt");
                    long now = System.nanoTime();
                    if (now - told < 200_000_000L) continue;
                    told = now;
                    app.tell(String.format(Locale.ROOT, "progress(%.1f,%.2f)", 100.0 * got / size, got / 1e6 / ((now - start) / 1e9)));
                }
            } finally {
                c.disconnect();
            }
            if (!genuine(to, n)) {
                to.delete();
                throw new Trouble("corrupt");
            }
            return "null";
        });
    }

    private static boolean genuine(File f, JSONObject n) throws IOException, JSONException {
        if (f.length() != n.getLong("size")) return false;
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            byte[] part = new byte[1 << 16];
            for (int k = in.read(part); k >= 0; k = in.read(part)) hash.update(part, 0, k);
            StringBuilder hex = new StringBuilder();
            for (byte b : hash.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString().equals(n.getString("sha256"));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /* ── Installation ── */

    void install(int id) {
        installing = id;
        if (app.getPackageManager().canRequestPackageInstalls()) {
            commit();
            return;
        }
        // Une seule fois : Android veut que le joueur autorise cette appli à en installer d'autres, elle-même comprise.
        asked = true;
        app.runOnUiThread(() -> app.startActivityForResult(
            new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())), MainActivity.INSTALL_PERMISSION));
    }

    void permissionAnswered() {
        if (!asked) return;
        asked = false;
        if (app.getPackageManager().canRequestPackageInstalls()) commit();
        else refuse("permission");
    }

    private void refuse(String code) {
        app.tell("answer(" + installing + ",false,'" + code + "')");
    }

    private void commit() {
        work.execute(() -> {
            PackageInstaller installer = app.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(app.getPackageName());
            if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            File from = apk();
            p.setSize(from.length());
            int session = -1;
            try {
                session = installer.createSession(p);
                try (PackageInstaller.Session s = installer.openSession(session)) {
                    try (InputStream in = new FileInputStream(from); OutputStream out = s.openWrite("tapertou", 0, from.length())) {
                        byte[] part = new byte[1 << 16];
                        for (int k = in.read(part); k >= 0; k = in.read(part)) out.write(part, 0, k);
                        s.fsync(out);
                    }
                    // Modifiable : c'est Android qui y écrit son verdict. Adressé à cette appli seule.
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    s.commit(PendingIntent.getBroadcast(app, session, new Intent(DONE).setPackage(app.getPackageName()), flags).getIntentSender());
                }
            } catch (IOException | RuntimeException e) {
                Log.w(MainActivity.TAG, e);
                if (session >= 0) {
                    try {
                        installer.abandonSession(session);
                    } catch (RuntimeException ignored) {
                        // Déjà refermée par Android.
                    }
                }
                refuse("install");
            }
        });
    }

    /** Ce que dit Android. En cas de succès, rien n'arrive ici : l'appli a déjà été remplacée. */
    private void onVerdict(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = confirmation(intent);
            if (confirm != null) app.startActivity(confirm);
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS) return;
        Log.w(MainActivity.TAG, "installation refusée, " + status + " : " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        refuse(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "space" : "install");
    }

    @SuppressWarnings("deprecation")
    private static Intent confirmation(Intent verdict) {
        return Build.VERSION.SDK_INT >= 33 ? verdict.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class) : (Intent) verdict.getParcelableExtra(Intent.EXTRA_INTENT);
    }
}
