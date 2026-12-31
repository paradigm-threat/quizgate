package net.clevertree.quizgate;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.Toast;

import net.clevertree.quizgate.core.CurriculumPack;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Native picker shared by onboarding and parent settings. Age range is an optional local preference. */
final class CurriculumChooser {
    private CurriculumChooser() {}

    static void showOnboarding(Activity activity) {
        if (CatalogLoader.available(activity).isEmpty()) show(activity, () -> {});
        else chooseAge(activity, () -> {});
    }

    static void show(Activity activity, Runnable onChanged) {
        AppPrefs prefs = new AppPrefs(activity);
        boolean preview = CurriculumAccess.preview(activity, false);
        List<CurriculumPack> packs = CatalogLoader.available(activity);
        String filter = prefs.getCurriculumAgeRange();
        // Match first without hiding other choices, including when no approved range matches.
        packs.sort((a, b) -> Boolean.compare(matches(b, filter), matches(a, filter)));
        List<String> labels = new ArrayList<>();
        for (CurriculumPack pack : packs) labels.add(label(activity, pack));
        AlertDialog.Builder dialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.curriculum_choose_title)
                .setNegativeButton(android.R.string.cancel, null)
                .setNeutralButton(R.string.curriculum_age_filter, (d, which) -> chooseAge(activity, onChanged));
        if (packs.isEmpty()) {
            dialog.setMessage(R.string.curriculum_none_available);
        } else {
            dialog.setItems(labels.toArray(new String[0]), (d, which) -> {
                prefs.setActiveCurriculumId(packs.get(which).id);
                onChanged.run();
            });
        }
        if (CurriculumAccess.internalBuild(activity)) {
            dialog.setPositiveButton(preview ? R.string.curriculum_leave_preview : R.string.curriculum_open_preview,
                    (d, which) -> changePreview(activity, preview, onChanged));
        }
        dialog.show();
    }

    static String label(Activity activity, CurriculumPack pack) {
        net.clevertree.quizgate.core.CurriculumApproval approval =
                CurriculumAccess.approvals(activity).get(pack.id);
        boolean preview = CurriculumAccess.preview(activity, false);
        String status = activity.getString(R.string.curriculum_preview_status);
        if (!preview && approval != null) {
            status = activity.getString(R.string.curriculum_human_level_status, approval.maxLevel);
        }
        return activity.getString(R.string.curriculum_pack_label, pack.title, pack.ageMin,
                pack.ageMax, pack.version, status);
    }

    private static boolean matches(CurriculumPack pack, String range) {
        if (range.isEmpty()) return true;
        String[] bounds = range.split("-");
        if (bounds.length != 2) return false;
        try {
            return pack.ageMin <= Integer.parseInt(bounds[1]) && pack.ageMax >= Integer.parseInt(bounds[0]);
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private static void chooseAge(Activity activity, Runnable onChanged) {
        AppPrefs prefs = new AppPrefs(activity);
        Set<String> available = new LinkedHashSet<>();
        available.add("");
        for (CurriculumPack pack : CatalogLoader.available(activity)) {
            available.add(pack.ageMin + "-" + pack.ageMax);
        }
        List<String> ranges = new ArrayList<>(available);
        List<String> labels = new ArrayList<>();
        for (String range : ranges) {
            labels.add(range.isEmpty() ? activity.getString(R.string.curriculum_all_ages) : range.replace("-", "–"));
        }
        new AlertDialog.Builder(activity).setTitle(R.string.curriculum_age_filter)
                .setSingleChoiceItems(labels.toArray(new String[0]), ranges.indexOf(prefs.getCurriculumAgeRange()),
                        (dialog, which) -> {
                            prefs.setCurriculumAgeRange(ranges.get(which));
                            dialog.dismiss();
                            show(activity, onChanged);
                        })
                .setNegativeButton(R.string.curriculum_skip_age, (dialog, which) -> {
                    prefs.setCurriculumAgeRange("");
                    show(activity, onChanged);
                })
                .show();
    }

    private static void changePreview(Activity activity, boolean wasEnabled, Runnable onChanged) {
        if (wasEnabled) {
            updatePreview(activity, false, onChanged);
            return;
        }
        new AlertDialog.Builder(activity).setTitle(R.string.curriculum_open_preview)
                .setMessage(R.string.curriculum_preview_consent)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.curriculum_preview_confirm,
                        (dialog, which) -> updatePreview(activity, true, onChanged))
                .show();
    }

    private static void updatePreview(Activity activity, boolean enabled, Runnable onChanged) {
        if (!CurriculumAccess.setPreview(activity, enabled)) {
            Toast.makeText(activity, R.string.curriculum_preview_failed, Toast.LENGTH_LONG).show();
            return;
        }
        new AppPrefs(activity).clearHeldAsk();
        if (enabled) CurriculumIndexClient.syncIfEnabled(activity);
        if (CatalogLoader.select(activity, true) == null) AlarmScheduler.cancelAllAlarms(activity);
        onChanged.run();
        show(activity, onChanged);
    }
}
