import net.clevertree.quizgate.core.AccessPad;
import net.clevertree.quizgate.core.AskCatalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.MathPresentation;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Random;

/**
 * Guardrails against opaque / confusing ask presentations.
 * Re-run whenever presentation or packs change — especially random TF paths.
 *
 * Forbidden for access sequences:
 * - filled list like {@code 6, 7, 8, 11} + “Is this correct?” (no blank, no claim arrow)
 * - choice/equation missing {@link MathPresentation#ACCESS_BLANK} ({@code _}) on sequence stems
 *
 * Access true/false must use {@code stem → token} + “Does N come next?”.
 */
public class AskClarityTest {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args.length > 0 ? args[0] : ".");
        Path fa = root.resolve("UnlockQuiz/assets/curricula/first-access");
        Path bm = root.resolve("UnlockQuiz/assets/curricula/basic-math");
        if (!Files.isDirectory(fa)) {
            fa = Paths.get("UnlockQuiz/assets/curricula/first-access");
            bm = Paths.get("UnlockQuiz/assets/curricula/basic-math");
            root = Paths.get(".");
        }
        assertPackClarity(fa);
        assertPackClarity(bm);
        fuzzAccessRandom(new Random(20261125L), 500);
        fuzzMathRandom(new Random(20261125L), 300);
        System.out.println("AskClarityTest OK");
    }

    private static void assertPackClarity(Path packDir) throws Exception {
        CurriculumPack pack = CurriculumParser.parse(
                Files.readString(packDir.resolve("manifest.json")),
                Files.readString(packDir.resolve("curriculum.json")));
        List<AskCatalog.AskConfig> asks = AskCatalog.enumerate(pack);
        int accessTf = 0;
        for (AskCatalog.AskConfig a : asks) {
            assertClearAsk(pack.id, a.questionId, a.format, a.spoken, a.displaySymbolic, a.level);
            if ("true_false".equals(a.format) && a.displaySymbolic.contains("→")) {
                accessTf++;
            }
        }
        // Exhaustive catalog must stay clear even when Random is not involved.
        Assert.isTrue(asks.size() >= pack.catalog.size(), pack.id + " catalog size");
        if ("first-access".equals(pack.id)) {
            Assert.isTrue(accessTf > 0, "first-access has clarified TF rows");
        }
        System.out.println("AskClarity catalog OK pack=" + pack.id + " asks=" + asks.size());
    }

    private static void assertClearAsk(String packId, String qid, String format,
                                       String spoken, String display, int level) {
        String d = display == null ? "" : display;
        String s = spoken == null ? "" : spoken;
        // Opaque filled sequence: comma list ending in a token, no blank/arrow/equals claim.
        boolean looksSequenceList = d.contains(",") && !d.contains("=");
        boolean hasClaimArrow = d.contains("→");
        boolean hasBlank = d.contains(MathPresentation.ACCESS_BLANK) || d.trim().endsWith("_");
        if ("true_false".equals(format) && looksSequenceList) {
            Assert.isTrue(hasClaimArrow,
                    packId + " " + qid + " opaque TF display=" + d);
            Assert.isTrue(s.startsWith("Does ") && s.endsWith(" come next?"),
                    packId + " " + qid + " opaque TF spoken=" + s);
            Assert.isTrue(!s.equals(MathPresentation.TRUE_FALSE_SPOKEN),
                    packId + " " + qid + " access TF must not use math spoken");
            Assert.isTrue(!d.matches(".*,\\s*\\d+$") && !d.matches(".*,\\s*[A-Za-z]$"),
                    packId + " " + qid + " filled-list TF=" + d);
        }
        if (("choice".equals(format) || "equation".equals(format)) && looksSequenceList) {
            Assert.isTrue(hasBlank || d.contains("="),
                    packId + " " + qid + " sequence missing blank: " + d);
            Assert.isTrue(!d.contains("□"),
                    packId + " " + qid + " legacy □ blank (use _): " + d);
        }
        // first-access L0/L1 must never emit true_false (pack formats)
        if ("first-access".equals(packId) && level <= 1) {
            Assert.isTrue(!"true_false".equals(format),
                    "first-access L" + level + " must not TF id=" + qid);
        }
    }

    /** Random ask-time path — the bug class that catalog goldens alone can miss if Random drifts. */
    private static void fuzzAccessRandom(Random random, int n) {
        Question[] samples = new Question[] {
                access("fx1", "6, 7, 8, _", "9"),
                access("fx2", "A, B, C, _", "D"),
                access("fx3", "5, 4, 3, _", "2"),
                access("fx4", "1, 2, 1, 2, _", "1"),
        };
        for (int i = 0; i < n; i++) {
            Question q = samples[random.nextInt(samples.length)];
            RenderFormat fmt = RenderFormat.allowedFor(q).get(random.nextInt(3));
            PresentedQuestion p = MathPresentation.present(q, fmt, random);
            assertClearAsk("fuzz-access", q.id, p.format.id, p.spoken, p.displaySymbolic, 2);
            if (p.isTrueFalse()) {
                Assert.isTrue(p.displaySymbolic.contains("→"), "fuzz TF arrow");
                Assert.isTrue(AccessPad.isAccessType(q), "access type");
            }
        }
    }

    private static void fuzzMathRandom(Random random, int n) {
        Question q = new Question("m1", "math", "Add", "1 + 1 = _",
                java.util.Arrays.asList("1", "2", "3"), "2", null);
        for (int i = 0; i < n; i++) {
            PresentedQuestion p = MathPresentation.trueFalse(q, random);
            Assert.isTrue(p.displaySymbolic.contains("="), "math TF equation");
            Assert.eq(MathPresentation.TRUE_FALSE_SPOKEN, p.spoken, "math TF spoken");
            Assert.isTrue(!p.displaySymbolic.contains("→"), "math TF no sequence arrow");
        }
    }

    private static Question access(String id, String sym, String correct) {
        return new Question(id, "access", "What comes next?", sym,
                java.util.Arrays.asList(correct, "0", "1", "2"), correct, null);
    }
}
