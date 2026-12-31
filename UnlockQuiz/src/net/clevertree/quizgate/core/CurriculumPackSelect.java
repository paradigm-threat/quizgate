package net.clevertree.quizgate.core;

/** Choose installed vs bundled pack without Android dependencies. */
public final class CurriculumPackSelect {
    private CurriculumPackSelect() {}

    /**
     * Prefer higher {@link CurriculumPack#version}. Equal version: keep {@code a}
     * when content SHA matches (or either SHA is unknown); if both SHAs are set
     * and differ, prefer {@code b} so a stale offline copy cannot override the
     * APK at the same version number (e.g. old {@code wrongBehavior}).
     */
    public static CurriculumPack preferNewer(CurriculumPack a, CurriculumPack b) {
        if (a == null) return b;
        if (b == null) return a;
        if (a.version > b.version) return a;
        if (b.version > a.version) return b;
        String as = a.contentSha256 == null ? "" : a.contentSha256.trim();
        String bs = b.contentSha256 == null ? "" : b.contentSha256.trim();
        if (!as.isEmpty() && !bs.isEmpty() && !as.equalsIgnoreCase(bs)) {
            return b;
        }
        return a;
    }

    /**
     * Whether an index entry should be downloaded given local version/sha.
     * {@code bundled} is ignored — presence of packUrl + newer version/sha decides.
     */
    public static boolean needsInstall(int indexVersion, String indexSha,
                                       int localVersion, String localSha,
                                       String packUrl) {
        return needsInstall(indexVersion, indexSha, localVersion, localSha, packUrl, "", "");
    }

    public static boolean needsInstall(int indexVersion, String indexSha,
                                       int localVersion, String localSha,
                                       String packUrl, String indexMediaSha,
                                       String localMediaSha) {
        if (packUrl == null || packUrl.isEmpty()) return false;
        if (indexVersion > localVersion) return true;
        if (indexVersion < localVersion) return false;
        if (indexSha != null && !indexSha.isEmpty()) {
            String ls = localSha == null ? "" : localSha;
            if (ls.isEmpty() || !indexSha.equalsIgnoreCase(ls)) return true;
        }
        if (indexMediaSha != null && !indexMediaSha.isEmpty()) {
            String lm = localMediaSha == null ? "" : localMediaSha;
            if (lm.isEmpty() || !indexMediaSha.equalsIgnoreCase(lm)) return true;
        }
        return false;
    }
}
