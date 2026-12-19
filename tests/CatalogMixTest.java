import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CatalogMix;
import net.clevertree.quizgate.core.CurriculumIds;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.QuestionPicker;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.Random;

public class CatalogMixTest {
    public static void main(String[] args) {
        Assert.eq(CurriculumIds.FIRST_ACCESS, CurriculumIds.fromQuestionId("fa.k.nf123"), "fa");
        Assert.eq(CurriculumIds.BASIC_MATH, CurriculumIds.fromQuestionId("bm.k.a01"), "bm");
        Assert.eq(CurriculumIds.BASIC_MATH, CurriculumIds.fromQuestionId("a01"), "legacy a01");
        Assert.eq(CurriculumIds.BASIC_MATH, CurriculumIds.fromQuestionId("s12"), "legacy s12");
        Assert.isTrue(CurriculumIds.isMathQuestionId("a02"), "isMath a02");
        Assert.isTrue(!CurriculumIds.isMathQuestionId("fa.k.nf123"), "not math fa");
        Assert.eq(null, CurriculumIds.fromQuestionId("other"), "unknown");
        Assert.eq("fallback", CurriculumIds.fromQuestionIdOr("x", "fallback"), "fallback");
        Assert.eq("math-upper", CurriculumIds.fromQuestionId("math-upper.mult-facts"), "generated pack");
        Assert.isTrue(CurriculumIds.isMathQuestionId("math-middle.integers"), "generated math");

        // Many light FA asks vs few BM asks — without mix equalization BM would be rare.
        Catalog fa = new Catalog(Arrays.asList(
                q("fa.1", 1), q("fa.2", 1), q("fa.3", 1), q("fa.4", 1), q("fa.5", 1),
                q("fa.6", 1), q("fa.7", 1), q("fa.8", 1), q("fa.9", 1), q("fa.10", 1)));
        Catalog bm = new Catalog(Arrays.asList(q("bm.1", 1), q("bm.2", 1)));
        Catalog mixed = CatalogMix.mergeEqualPackWeight(Arrays.asList(fa, bm));
        QuestionPicker picker = new QuestionPicker(mixed, new Random(99L));
        int faHits = 0;
        int bmHits = 0;
        int n = 4000;
        for (int i = 0; i < n; i++) {
            String id = picker.first().id();
            if (id.startsWith("fa.")) faHits++;
            else bmHits++;
        }
        double faShare = faHits / (double) n;
        double bmShare = bmHits / (double) n;
        Assert.isTrue(faShare > 0.40 && faShare < 0.60,
                "FA pack share ~50% got " + faShare);
        Assert.isTrue(bmShare > 0.40 && bmShare < 0.60,
                "BM pack share ~50% got " + bmShare);

        // Within BM, equal original weights stay equal after scale.
        Map<String, Integer> bmCounts = new HashMap<>();
        for (int i = 0; i < n; i++) {
            String id = picker.first().id();
            if (id.startsWith("bm.")) bmCounts.put(id, bmCounts.getOrDefault(id, 0) + 1);
        }
        int b1 = bmCounts.getOrDefault("bm.1", 0);
        int b2 = bmCounts.getOrDefault("bm.2", 0);
        Assert.isTrue(Math.abs(b1 - b2) < n * 0.08, "bm items balanced b1=" + b1 + " b2=" + b2);

        // ~10% mix math / 90% first-access
        Catalog sparse = CatalogMix.mergeActiveWithMixPct(Arrays.asList(fa, bm), 10);
        QuestionPicker sparsePicker = new QuestionPicker(sparse, new Random(3L));
        int fa10 = 0;
        int bm10 = 0;
        for (int i = 0; i < n; i++) {
            if (sparsePicker.first().id().startsWith("fa.")) fa10++;
            else bm10++;
        }
        double bmShare10 = bm10 / (double) n;
        Assert.isTrue(bmShare10 > 0.06 && bmShare10 < 0.15,
                "BM mix~10% got " + bmShare10);
        Assert.eq(10, CatalogMix.clampMixAskPct(10), "clamp 10");
        Assert.eq(50, CatalogMix.clampMixAskPct(0), "clamp bad → 50");

        System.out.println("CatalogMixTest OK faShare=" + faShare + " bmShare=" + bmShare
                + " bmShare10=" + bmShare10);
    }

    private static Question q(String id, int weight) {
        return new Question(id, "math", "spoken " + id, "1 + 1 = _",
                Arrays.asList("1", "2", "3"), "2", null, weight);
    }
}
