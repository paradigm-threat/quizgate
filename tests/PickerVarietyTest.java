import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CatalogMix;
import net.clevertree.quizgate.core.CurriculumIds;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.QuestionPicker;
import net.clevertree.quizgate.core.RenderFormat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;

/**
 * Live-data regressions: (1) skips must not inflate a mix pack past mix_ask_pct,
 * (2) the digit-pad (equation) cap and id cooldown must hold across one-ask-per-picker
 * lock sessions via the persisted history.
 */
public class PickerVarietyTest {
    private static Question faQ(int i, List<RenderFormat> formats) {
        return new Question("fa.k." + i, "access", "What comes next?", "1, 2, 3, _",
                Arrays.asList("4", "3", "5", "2"), "4", null, 1, formats);
    }

    private static Question bmQ(int i) {
        return new Question("bm.k.a" + i, "math", "one plus one", "1 + 1 = _",
                Arrays.asList("2", "1", "3", "0"), "2", null, 1);
    }

    /**
     * Mix share must use pack identity, not a {@code bm.} prefix. Bundled
     * basic-math catalog rows keep legacy {@code Question.id} values
     * ({@code a01}, {@code s03}) for ADB {@code force_qid}.
     */
    private static boolean isBasicMath(PresentedQuestion q) {
        return CurriculumIds.BASIC_MATH.equals(CurriculumIds.fromQuestionId(q.id()));
    }

    public static void main(String[] args) throws Exception {
        skipKeepsMixShare();
        mixShareRebuildsEachLockSession();
        equationCapAcrossSessions();
        youngEquationCapAcrossSessions();
        realCatalogMixShare();
        System.out.println("PickerVarietyTest OK");
    }

    private static void skipKeepsMixShare() {
        List<Question> fa = new ArrayList<>();
        List<Question> bm = new ArrayList<>();
        for (int i = 0; i < 20; i++) fa.add(faQ(i, null));
        for (int i = 0; i < 20; i++) bm.add(bmQ(i));
        Catalog mixed = CatalogMix.mergeActiveWithMixPct(
                Arrays.asList(new Catalog(fa), new Catalog(bm)), 15);
        for (double skip : new double[] {0.0, 0.15, 0.35}) {
            QuestionPicker p = new QuestionPicker(mixed, new Random(7L));
            Random child = new Random(11L);
            PresentedQuestion cur = p.first();
            int n = 20000;
            int bmN = 0;
            for (int i = 0; i < n; i++) {
                if (isBasicMath(cur)) bmN++;
                cur = child.nextDouble() < skip
                        ? p.nextAfterSkip(cur.question, cur.format)
                        : p.nextDifferent(cur.id());
            }
            double share = bmN / (double) n;
            // Before the fix a 15% skip rate gave ~21% and 35% gave ~27%.
            Assert.isTrue(share > 0.12 && share < 0.18,
                    "mix share stays ~15% at skip=" + skip + " got " + share);
        }
    }

    private static void equationCapAcrossSessions() {
        List<RenderFormat> eqChoice = Arrays.asList(RenderFormat.EQUATION, RenderFormat.CHOICE);
        List<Question> pool = new ArrayList<>();
        for (int i = 0; i < 24; i++) pool.add(faQ(i, eqChoice));
        Catalog cat = new Catalog(pool);

        // Without history every session is a fresh coin flip: ~50% equation.
        Random r = new Random(3L);
        int eq = 0;
        int n = 4000;
        for (int i = 0; i < n; i++) {
            if (new QuestionPicker(cat, r).first().format == RenderFormat.EQUATION) eq++;
        }
        Assert.isTrue(eq / (double) n > 0.42, "no history → ~50% equation, got " + eq / (double) n);

        // With the persisted history: never more than EQUATION_MAX_RECENT in any recent window.
        final String[] state = {""};
        QuestionPicker.RecentStore store = new QuestionPicker.RecentStore() {
            @Override public String load() { return state[0]; }
            @Override public void save(String s) { state[0] = s; }
        };
        List<RenderFormat> seq = new ArrayList<>();
        String last = "";
        int repeats = 0;
        for (int i = 0; i < n; i++) {
            PresentedQuestion q = new QuestionPicker(cat, r).attachStore(store).first();
            seq.add(q.format);
            if (q.id().equals(last)) repeats++;
            last = q.id();
        }
        int worst = 0;
        int total = 0;
        for (int i = 0; i + QuestionPicker.RECENT_FORMATS <= seq.size(); i++) {
            int c = 0;
            for (RenderFormat f : seq.subList(i, i + QuestionPicker.RECENT_FORMATS)) {
                if (f == RenderFormat.EQUATION) c++;
            }
            worst = Math.max(worst, c);
        }
        for (RenderFormat f : seq) if (f == RenderFormat.EQUATION) total++;
        Assert.isTrue(worst <= QuestionPicker.EQUATION_MAX_RECENT,
                "equation cap per window, worst=" + worst);
        Assert.isTrue(total / (double) n < 0.36, "capped equation share, got " + total / (double) n);
        Assert.eq(0, repeats, "id cooldown holds across sessions");

        // Forced formats (ADB) are never persisted into the child's history.
        final String[] adb = {""};
        new QuestionPicker(cat, r).preferFormat(RenderFormat.EQUATION)
                .attachStore(new QuestionPicker.RecentStore() {
                    @Override public String load() { return adb[0]; }
                    @Override public void save(String s) { adb[0] = s; }
                }).first();
        Assert.eq("", adb[0], "forced picker does not save history");
    }

    /** Lock sessions rebuild the picker; persisted history must still hold ~15% mix. */
    private static void mixShareRebuildsEachLockSession() {
        List<Question> fa = new ArrayList<>();
        List<Question> bm = new ArrayList<>();
        for (int i = 0; i < 20; i++) fa.add(faQ(i, null));
        for (int i = 0; i < 20; i++) bm.add(bmQ(i));
        Catalog mixed = CatalogMix.mergeActiveWithMixPct(
                Arrays.asList(new Catalog(fa), new Catalog(bm)), 15);
        final String[] state = {""};
        QuestionPicker.RecentStore store = new QuestionPicker.RecentStore() {
            @Override public String load() { return state[0]; }
            @Override public void save(String s) { state[0] = s; }
        };
        Random child = new Random(11L);
        Random pick = new Random(7L);
        int n = 1000;
        int bmN = 0;
        PresentedQuestion cur = new QuestionPicker(mixed, pick).attachStore(store).first();
        for (int i = 0; i < n; i++) {
            if (isBasicMath(cur)) bmN++;
            QuestionPicker p = new QuestionPicker(mixed, pick).attachStore(store);
            cur = child.nextDouble() < 0.15
                    ? p.nextAfterSkip(cur.question, cur.format)
                    : p.first();
        }
        double share = bmN / (double) n;
        Assert.isTrue(share > 0.12 && share < 0.18,
                "rebuild mix share ~15% at 15% skip, got " + share);
    }

    private static void youngEquationCapAcrossSessions() {
        List<RenderFormat> eqChoice = Arrays.asList(RenderFormat.EQUATION, RenderFormat.CHOICE);
        List<Question> pool = new ArrayList<>();
        for (int i = 0; i < 24; i++) pool.add(faQ(i, eqChoice));
        Catalog cat = new Catalog(pool);
        final String[] state = {""};
        QuestionPicker.RecentStore store = new QuestionPicker.RecentStore() {
            @Override public String load() { return state[0]; }
            @Override public void save(String s) { state[0] = s; }
        };
        Random r = new Random(3L);
        List<RenderFormat> seq = new ArrayList<>();
        int n = 1000;
        for (int i = 0; i < n; i++) {
            PresentedQuestion q = new QuestionPicker(cat, r).setCurriculumLevel(1)
                    .attachStore(store).first();
            seq.add(q.format);
        }
        int worst = 0;
        int total = 0;
        for (int i = 0; i + QuestionPicker.RECENT_FORMATS <= seq.size(); i++) {
            int c = 0;
            for (RenderFormat f : seq.subList(i, i + QuestionPicker.RECENT_FORMATS)) {
                if (f == RenderFormat.EQUATION) c++;
            }
            worst = Math.max(worst, c);
        }
        for (RenderFormat f : seq) if (f == RenderFormat.EQUATION) total++;
        Assert.isTrue(worst <= QuestionPicker.EQUATION_MAX_YOUNG,
                "young equation cap per window, worst=" + worst);
        Assert.isTrue(total / (double) n <= 0.20, "young equation share, got " + total / (double) n);
    }

    private static void realCatalogMixShare() throws Exception {
        Path root = Paths.get("UnlockQuiz/assets/curricula");
        CurriculumPack fa = CurriculumParser.parse(
                Files.readString(root.resolve("first-access/manifest.json")),
                Files.readString(root.resolve("first-access/curriculum.json")));
        CurriculumPack bm = CurriculumParser.parse(
                Files.readString(root.resolve("basic-math/manifest.json")),
                Files.readString(root.resolve("basic-math/curriculum.json")));
        Catalog mixed = CatalogMix.mergeActiveWithMixPct(
                Arrays.asList(fa.catalogFiltered(null, 3), bm.catalogFiltered(null, 0)), 15);
        final String[] state = {""};
        QuestionPicker.RecentStore store = new QuestionPicker.RecentStore() {
            @Override public String load() { return state[0]; }
            @Override public void save(String s) { state[0] = s; }
        };
        Random child = new Random(19L);
        Random pick = new Random(23L);
        int n = 1000;
        int bmN = 0;
        PresentedQuestion cur = new QuestionPicker(mixed, pick).setCurriculumLevel(3)
                .attachStore(store).first();
        for (int i = 0; i < n; i++) {
            if (isBasicMath(cur)) bmN++;
            QuestionPicker p = new QuestionPicker(mixed, pick).setCurriculumLevel(3).attachStore(store);
            if (child.nextDouble() < 0.15) {
                cur = p.nextAfterSkip(cur.question, cur.format);
            } else if (child.nextDouble() < 0.35) {
                // Retry: same pack share draw as a fresh lock after a miss (fill-in advance).
                cur = p.first();
            } else {
                cur = p.first();
            }
        }
        double share = bmN / (double) n;
        System.out.println("real catalog mix share=" + share + " n=" + n + " bm=" + bmN);
        Assert.isTrue(share > 0.12 && share < 0.18,
                "real catalog mix share 15% ± 3, got " + share);
    }
}
