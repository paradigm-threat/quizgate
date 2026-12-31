package net.clevertree.quizgate;

import android.content.Context;
import android.util.Log;

import net.clevertree.quizgate.core.CurriculumApproval;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** Release approvals are APK assets. Preview enrollment and recovery stay on the test device. */
final class CurriculumAccess {
    private static Map<String, CurriculumApproval> approvals;
    private static Boolean internalBuild;
    private static boolean recoveryPending;

    private CurriculumAccess() {}

    static synchronized Map<String, CurriculumApproval> approvals(Context context) {
        if (approvals != null) return approvals;
        Map<String, CurriculumApproval> result = new LinkedHashMap<>();
        try {
            JSONObject registry = new JSONObject(CurriculumStore.readAsset(context, "curriculum-approvals.json"));
            if (registry.getInt("schemaVersion") != 1) throw new IllegalArgumentException("Unsupported registry");
            JSONArray entries = registry.getJSONArray("approvals");
            for (int i = 0; i < entries.length(); i++) {
                JSONObject row = entries.getJSONObject(i);
                if (!"human".equals(row.getString("reviewKind"))
                        || row.getString("reviewer").trim().isEmpty()
                        || row.getString("reviewerRole").trim().isEmpty()
                        || row.getString("scope").trim().isEmpty()) {
                    throw new IllegalArgumentException("Approval needs attributable human review and scope");
                }
                java.time.LocalDate.parse(row.getString("reviewedOn"));
                CurriculumApproval entry = new CurriculumApproval(row.getString("id"), row.getInt("version"),
                        row.getString("contentSha256"), row.getString("tier"), row.getInt("maxLevel"),
                        row.getBoolean("practice"), row.getBoolean("scheduledUnlock"));
                if (result.put(entry.id, entry) != null) throw new IllegalArgumentException("Duplicate approval");
            }
        } catch (Exception e) {
            Log.e("QuizGate", "Could not load curriculum approvals", e);
            result.clear();
        }
        approvals = Collections.unmodifiableMap(result);
        return approvals;
    }

    static synchronized boolean internalBuild(Context context) {
        if (internalBuild == null) {
            try (InputStream marker = context.getAssets().open("internal-curriculum-testing")) {
                internalBuild = marker.read() == '1';
            } catch (Exception e) {
                internalBuild = false;
            }
        }
        return internalBuild;
    }

    private static File marker(Context context, String name) {
        return new File(context.getNoBackupFilesDir(), name);
    }

    static boolean preview(Context context, boolean scheduled) {
        return internalBuild(context) && marker(context, "curriculum-preview").isFile()
                && (!scheduled || marker(context, "curriculum-preview-recovery").isFile());
    }

    static boolean setPreview(Context context, boolean enabled) {
        if (!internalBuild(context)) return false;
        try {
            File enrollment = marker(context, "curriculum-preview");
            if (enabled) {
                return enrollment.isFile() || enrollment.createNewFile();
            }
            return !enrollment.exists() || enrollment.delete();
        } catch (Exception e) {
            Log.e("QuizGate", "Could not change curriculum preview enrollment", e);
            return false;
        } finally {
            CatalogLoader.clearCache();
        }
    }

    static void noteRecovery(Context context) {
        recoveryPending = preview(context, false);
    }

    static void recordRecoveryOnSetup(Context context) {
        if (!recoveryPending) return;
        recoveryPending = false;
        if (!preview(context, false) || HardGate.isHardLockActive(context)) return;
        try {
            marker(context, "curriculum-preview-recovery").createNewFile();
        } catch (Exception e) {
            Log.e("QuizGate", "Could not record test-device recovery", e);
        } finally {
            CatalogLoader.clearCache();
        }
    }
}
