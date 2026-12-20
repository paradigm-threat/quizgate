import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.QuestionPicker;
import net.clevertree.quizgate.core.RenderFormat;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

public class QuestionPickerTest {
    public static void main(String[] args) {
        Question heavy = q("add", 4);
        Question light = q("sub", 1);
        Catalog catalog = new Catalog(Arrays.asList(heavy, light));
        QuestionPicker picker = new QuestionPicker(catalog, new Random(42L));

        Map<String, Integer> counts = new HashMap<>();
        int n = 2000;
        for (int i = 0; i < n; i++) {
            String id = picker.first().id();
            counts.put(id, counts.getOrDefault(id, 0) + 1);
        }
        int add = counts.getOrDefault("add", 0);
        int sub = counts.getOrDefault("sub", 0);
        Assert.isTrue(add > sub, "heavier weight should win more often add=" + add + " sub=" + sub);
        // Expected ~80% / 20% with weights 4:1 — allow wide band for RNG
        Assert.isTrue(add > n * 0.65, "add share too low: " + add);
        Assert.isTrue(sub < n * 0.35, "sub share too high: " + sub);
        Assert.isTrue(sub > n * 0.05, "sub should still appear: " + sub);

        PresentedQuestion next = picker.nextDifferent("add");
        Assert.eq("sub", next.id(), "only other question");

        // force_qid path stays on equation (ADB / screenshots)
        QuestionPicker forced = new QuestionPicker(catalog, new Random(1L)).preferFirst("add");
        for (int i = 0; i < 20; i++) {
            Assert.eq(RenderFormat.EQUATION, forced.first().format, "preferFirst → equation");
        }

        testSkipFormatBias();
        testSkipOpKindAndForcedFormat();
        testConsecutiveSkipsCanRepeatEasyFormat();
        testRecentIdCooldown();
        testTemplateDownweightKeepsPackShare();
        testNoConsecutivePadForAccess();
        System.out.println("QuestionPickerTest OK add=" + add + " sub=" + sub);
    }

    private static void testSkipFormatBias() {
        Question add = new Question("a1", "math", "one plus one", "1 + 1 = _",
                Arrays.asList("1", "2", "3"), "2", null, 2);
        Question sub = new Question("s1", "math", "two minus one", "2 - 1 = _",
                Arrays.asList("0", "1", "2"), "1", null, 1);
        Catalog catalog = new Catalog(Arrays.asList(add, sub));
        QuestionPicker picker = new QuestionPicker(catalog, new Random(7L));

        int easy = 0;
        int differentFmt = 0;
        int n = 200;
        RenderFormat prev = RenderFormat.EQUATION;
        for (int i = 0; i < n; i++) {
            PresentedQuestion p = picker.nextAfterSkip(add, prev);
            if (p.format == RenderFormat.TRUE_FALSE || p.format == RenderFormat.CHOICE) easy++;
            if (p.format != prev) differentFmt++;
            prev = p.format;
        }
        Assert.isTrue(easy > n * 0.55, "post-skip should favor easy formats easy=" + easy);
        Assert.isTrue(differentFmt > n * 0.4, "often changes format different=" + differentFmt);
        // Still allows same easy format again (no permanent ladder).
        Assert.isTrue(differentFmt < n, "must allow some format repeats");
    }

    private static void testSkipOpKindAndForcedFormat() {
        Assert.eq("add", QuestionPicker.opKind(math("a", "1 + 2 = _")), "add");
        Assert.eq("subtract", QuestionPicker.opKind(math("s", "5 - 2 = _")), "sub");
        Assert.eq("multiply", QuestionPicker.opKind(math("m", "2 × 3 = _")), "mul");

        Question add = math("a1", "1 + 1 = _");
        Question mul = math("m1", "2 × 2 = _");
        Catalog catalog = new Catalog(Arrays.asList(add, mul));
        QuestionPicker picker = new QuestionPicker(catalog, new Random(11L));
        int differentOp = 0;
        for (int i = 0; i < 100; i++) {
            PresentedQuestion p = picker.nextAfterSkip(add, RenderFormat.EQUATION);
            if ("multiply".equals(QuestionPicker.opKind(p.question))) differentOp++;
        }
        Assert.isTrue(differentOp > 40, "soft prefer other op after skip got=" + differentOp);

        QuestionPicker forced = new QuestionPicker(catalog, new Random(3L))
                .preferFormat(RenderFormat.EQUATION);
        for (int i = 0; i < 30; i++) {
            Assert.eq(RenderFormat.EQUATION,
                    forced.nextAfterSkip(add, RenderFormat.TRUE_FALSE).format,
                    "forced format wins after skip");
        }
    }

    private static void testConsecutiveSkipsCanRepeatEasyFormat() {
        Question a = math("a1", "1 + 1 = _");
        Question b = math("b1", "2 + 2 = _");
        Catalog catalog = new Catalog(Arrays.asList(a, b));
        QuestionPicker picker = new QuestionPicker(catalog, new Random(99L));
        int tfThenTf = 0;
        for (int i = 0; i < 150; i++) {
            PresentedQuestion p1 = picker.nextAfterSkip(a, RenderFormat.EQUATION);
            PresentedQuestion p2 = picker.nextAfterSkip(p1.question, p1.format);
            if (p1.format == RenderFormat.TRUE_FALSE && p2.format == RenderFormat.TRUE_FALSE) {
                tfThenTf++;
            }
        }
        Assert.isTrue(tfThenTf > 0, "consecutive skips may both be yes/no (no fixed ladder)");
    }

    private static Question math(String id, String symbolic) {
        return new Question(id, "math", "spoken " + id, symbolic,
                Arrays.asList("1", "2", "3"), "2", null, 1);
    }

    private static Question q(String id, int weight) {
        List<String> choices = Arrays.asList("1", "2", "3");
        return new Question(id, "math", "spoken " + id, "1+1", choices, "2", null, weight);
    }

    private static Question tq(String id, String template, int weight) {
        return new Question(id, "picture", "spoken " + id, "",
                Arrays.asList("a", "b", "c"), "a", null, weight, null, null, null, null, template);
    }

    private static void testRecentIdCooldown() {
        java.util.ArrayList<Question> qs = new java.util.ArrayList<>();
        for (int i = 0; i < 20; i++) qs.add(tq("vc-pack." + i, "t" + (i % 5), 1));
        QuestionPicker picker = new QuestionPicker(new Catalog(qs), new Random(5L));
        java.util.ArrayDeque<String> window = new java.util.ArrayDeque<>();
        String prev = null;
        for (int i = 0; i < 400; i++) {
            PresentedQuestion p = prev == null ? picker.first() : picker.nextDifferent(prev);
            Assert.isTrue(!window.contains(p.id()),
                    "id repeated inside cooldown window: " + p.id() + " window=" + window);
            window.addLast(p.id());
            while (window.size() > 8) window.removeFirst();
            prev = p.id();
        }
        // Small pool: cooldown must not empty it or loop forever.
        java.util.ArrayList<Question> few = new java.util.ArrayList<>();
        for (int i = 0; i < 3; i++) few.add(tq("few-pack." + i, "t", 1));
        QuestionPicker small = new QuestionPicker(new Catalog(few), new Random(6L));
        String last = small.first().id();
        for (int i = 0; i < 50; i++) last = small.nextDifferent(last).id();
        Assert.isTrue(last != null, "small pool keeps serving");
    }

    private static void testTemplateDownweightKeepsPackShare() {
        // Pack A: 12 asks of one template; pack B: 12 asks of another. Equal pack mass
        // must stay ~50/50 even though same-template repeats are down-weighted.
        java.util.ArrayList<Question> qs = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) qs.add(tq("pack-a." + i, "alpha", 100));
        for (int i = 0; i < 12; i++) qs.add(tq("pack-b." + i, "beta", 100));
        QuestionPicker picker = new QuestionPicker(new Catalog(qs), new Random(21L));
        int a = 0;
        int n = 4000;
        String prev = null;
        for (int i = 0; i < n; i++) {
            PresentedQuestion p = prev == null ? picker.first() : picker.nextDifferent(prev);
            if (p.id().startsWith("pack-a.")) a++;
            prev = p.id();
        }
        double share = a / (double) n;
        Assert.isTrue(share > 0.44 && share < 0.56, "pack share preserved ~50% got " + share);

        // Within one pack: a rare template mixed with a common one → repeats of the
        // same template are reduced (but never forbidden).
        java.util.ArrayList<Question> one = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) one.add(tq("solo-pack.c" + i, "common", 1));
        for (int i = 0; i < 12; i++) one.add(tq("solo-pack.d" + i, "other", 1));
        QuestionPicker solo = new QuestionPicker(new Catalog(one), new Random(22L));
        int sameAsPrev = 0;
        int total = 3000;
        String prevT = null;
        String prevId = null;
        for (int i = 0; i < total; i++) {
            PresentedQuestion p = prevId == null ? solo.first() : solo.nextDifferent(prevId);
            String t = p.question.effectiveTemplate();
            if (t.equals(prevT)) sameAsPrev++;
            prevT = t;
            prevId = p.id();
        }
        Assert.isTrue(sameAsPrev < total * 0.45,
                "template repeats should be rarer than 50% got " + sameAsPrev / (double) total);
        Assert.isTrue(sameAsPrev > 0, "template repeats still possible");
    }

    private static void testNoConsecutivePadForAccess() {
        java.util.ArrayList<Question> qs = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) {
            qs.add(new Question("fa.k." + i, "access", "next", "1, 2, _",
                    Arrays.asList("3", "4", "5"), "3", null, 1));
        }
        QuestionPicker picker = new QuestionPicker(new Catalog(qs), new Random(31L));
        RenderFormat prev = null;
        String prevId = null;
        for (int i = 0; i < 500; i++) {
            PresentedQuestion p = prevId == null ? picker.first() : picker.nextDifferent(prevId);
            Assert.isTrue(!(prev == RenderFormat.EQUATION && p.format == RenderFormat.EQUATION),
                    "two digit-pad asks in a row at " + i);
            prev = p.format;
            prevId = p.id();
        }
    }
}
