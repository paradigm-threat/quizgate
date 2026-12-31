package net.clevertree.quizgate;

import android.content.Context;

import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumPackSelect;
import net.clevertree.quizgate.core.CurriculumParser;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Loads bundled + installed curriculum packs; prefers the higher version. */
public final class CurriculumStore {
    private CurriculumStore() {}

    public static File installedDir(Context ctx) {
        return new File(ctx.getFilesDir(), "curricula");
    }

    public static void clearCache() {
        CatalogLoader.clearCache();
    }

    static String bundledContentSha(Context ctx, String id) {
        try (InputStream input = ctx.getAssets().open("curricula/" + id + "/curriculum.json")) {
            java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            for (int count; (count = input.read(buffer)) != -1;) digest.update(buffer, 0, count);
            StringBuilder hex = new StringBuilder();
            for (byte value : digest.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", value));
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * Prefer the newer of installed {@code files/curricula/{id}/} vs APK assets.
     * Same version + matching SHA keeps installed; same version + different SHA
     * prefers APK so a stale offline copy cannot pin old pack flags.
     */
    public static CurriculumPack loadById(Context ctx, String id) {
        if (id == null || id.isEmpty()) id = "basic-math";
        CurriculumPack installed = null;
        File installedDir = new File(installedDir(ctx), id);
        if (new File(installedDir, "curriculum.json").isFile()) {
            try {
                installed = loadFromDir(installedDir);
            } catch (Exception ignored) {
                installed = null;
            }
        }
        CurriculumPack bundled = loadBundled(ctx, id);
        return CurriculumPackSelect.preferNewer(installed, bundled);
    }

    /** Highest local version for {@code id} (installed or bundled). */
    public static int localVersion(Context ctx, String id) {
        CurriculumPack p = loadById(ctx, id);
        return p == null ? 0 : p.version;
    }

    public static String localContentSha(Context ctx, String id) {
        CurriculumPack p = loadById(ctx, id);
        return p == null ? "" : (p.contentSha256 == null ? "" : p.contentSha256);
    }

    /**
     * Version of the unpacked pack under {@code files/curricula/{id}/} only
     * (0 if missing/unreadable). Sync compares the index against this so a
     * current APK still downloads a shared offline copy when packUrl is set.
     */
    public static int installedVersion(Context ctx, String id) {
        CurriculumPack p = loadInstalledOnly(ctx, id);
        return p == null ? 0 : p.version;
    }

    public static String installedContentSha(Context ctx, String id) {
        CurriculumPack p = loadInstalledOnly(ctx, id);
        return p == null ? "" : (p.contentSha256 == null ? "" : p.contentSha256);
    }

    public static String installedMediaSha(Context ctx, String id) {
        if (id == null || id.isEmpty()) return "";
        File man = new File(new File(installedDir(ctx), id), "manifest.json");
        if (!man.isFile()) return "";
        try {
            String json = readFile(man);
            String needle = "\"mediaSha256\"";
            int k = json.indexOf(needle);
            if (k < 0) return "";
            int q1 = json.indexOf('"', json.indexOf(':', k) + 1);
            if (q1 < 0) return "";
            int q2 = json.indexOf('"', q1 + 1);
            if (q2 < 0) return "";
            return json.substring(q1 + 1, q2);
        } catch (Exception e) {
            return "";
        }
    }

    private static CurriculumPack loadInstalledOnly(Context ctx, String id) {
        if (id == null || id.isEmpty()) id = "basic-math";
        File installedDir = new File(installedDir(ctx), id);
        if (!new File(installedDir, "curriculum.json").isFile()) return null;
        try {
            return loadFromDir(installedDir);
        } catch (Exception e) {
            return null;
        }
    }

    public static CurriculumPack loadBundled(Context ctx, String id) {
        try {
            String base = "curricula/" + id + "/";
            String manifest = readAsset(ctx, base + "manifest.json");
            String curriculum = readAsset(ctx, base + "curriculum.json");
            return CurriculumParser.parse(manifest, curriculum);
        } catch (Exception e) {
            return null;
        }
    }

    public static CurriculumPack loadFromDir(File dir) {
        try {
            String manifest = readFile(new File(dir, "manifest.json"));
            String curriculum = readFile(new File(dir, "curriculum.json"));
            return CurriculumParser.parse(manifest, curriculum);
        } catch (Exception e) {
            throw new RuntimeException("Failed to load pack from " + dir, e);
        }
    }

    public static List<CurriculumPack> listInstalledAndBundled(Context ctx) {
        List<CurriculumPack> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        // Prefer stable order by ladder; final sort is difficultyRank ascending.
        for (String id : new String[] {
                "first-touch", "early-ready", "first-access", "basic-math"}) {
            CurriculumPack p = loadById(ctx, id);
            if (p == null) continue;
            out.add(p);
            seen.add(id);
        }
        File root = installedDir(ctx);
        File[] kids = root.listFiles();
        if (kids != null) {
            for (File d : kids) {
                if (!d.isDirectory()) continue;
                if (seen.contains(d.getName())) continue;
                try {
                    CurriculumPack p = loadById(ctx, d.getName());
                    if (p != null) {
                        out.add(p);
                        seen.add(d.getName());
                    }
                } catch (Exception ignored) {}
            }
        }
        out.sort((a, b) -> Integer.compare(a.difficultyRank, b.difficultyRank));
        return out;
    }

    /** Installed pack media file, or {@code null} if missing. */
    public static File installedMediaFile(Context ctx, String packId, String fileName) {
        if (ctx == null || packId == null || fileName == null || fileName.isEmpty()) return null;
        File f = new File(new File(installedDir(ctx), packId), "media/" + fileName);
        return f.isFile() ? f : null;
    }

    static String readAsset(Context ctx, String path) throws Exception {
        InputStream in = ctx.getAssets().open(path);
        return readStream(in);
    }

    private static String readFile(File f) throws Exception {
        return readStream(new FileInputStream(f));
    }

    private static String readStream(InputStream in) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = br.readLine()) != null) sb.append(line).append('\n');
        br.close();
        return sb.toString();
    }
}
