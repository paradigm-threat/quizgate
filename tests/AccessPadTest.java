import net.clevertree.quizgate.core.AccessPad;
import net.clevertree.quizgate.core.MathPresentation;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

public class AccessPadTest {
    public static void main(String[] args) {
        testFixedAI();
        testCenteredWindowIncludesAnswer();
        testCenteredClampsAtEdges();
        testRandomLettersIncludeCorrect();
        testAccessFormatsAllowed();
        testAccessTrueFalseLetter();
        testAccessChoiceKeepsBlankBox();
        testAccessTrueFalseNumber();
        testAccessIsCorrectLetter();
        System.out.println("AccessPadTest OK");
    }

    private static void testFixedAI() {
        List<String> g = AccessPad.fixedLettersAI();
        Assert.eq(9, g.size(), "A-I size");
        Assert.eq("A", g.get(0), "first");
        Assert.eq("I", g.get(8), "last");
    }

    private static void testCenteredWindowIncludesAnswer() {
        List<String> g = AccessPad.centeredLetterWindow("L");
        Assert.eq(9, g.size(), "window size");
        Assert.isTrue(g.contains("L"), "contains L");
        // Contiguous ascending
        for (int i = 1; i < g.size(); i++) {
            Assert.isTrue(g.get(i).charAt(0) == g.get(i - 1).charAt(0) + 1, "contiguous");
        }
    }

    private static void testCenteredClampsAtEdges() {
        List<String> a = AccessPad.centeredLetterWindow("A");
        Assert.eq("A", a.get(0), "starts A");
        Assert.eq(9, a.size(), "size");
        List<String> z = AccessPad.centeredLetterWindow("Z");
        Assert.eq("Z", z.get(z.size() - 1), "ends Z");
    }

    private static void testRandomLettersIncludeCorrect() {
        List<String> g = AccessPad.randomLetters("L", new Random(42L));
        Assert.eq(9, g.size(), "random size");
        Assert.isTrue(g.contains("L"), "has L");
        Set<String> uniq = new HashSet<>(g);
        Assert.eq(9, uniq.size(), "unique");
    }

    private static void testAccessFormatsAllowed() {
        Question q = access("fa01", "A, B, C, _", "D", Arrays.asList("D", "C", "E", "B"));
        List<RenderFormat> allowed = RenderFormat.allowedFor(q);
        Assert.eq(3, allowed.size(), "access default formats");
        Assert.isTrue(allowed.contains(RenderFormat.EQUATION), "equation");
        Assert.isTrue(allowed.contains(RenderFormat.TRUE_FALSE), "tf");
        Assert.isTrue(allowed.contains(RenderFormat.CHOICE), "choice");
    }

    private static void testAccessTrueFalseLetter() {
        Question q = access("fa01", "A, B, C, _", "D", Arrays.asList("D", "C", "E", "B"));
        PresentedQuestion t = MathPresentation.trueFalse(q, true, new Random(1L));
        Assert.eq("A, B, C → D", t.displaySymbolic, "true claim");
        Assert.eq("Does D come next?", t.spoken, "true spoken");
        PresentedQuestion f = MathPresentation.trueFalse(q, false, new Random(2L));
        Assert.isTrue(!f.statementTrue, "false flag");
        Assert.isTrue(f.displaySymbolic.contains(" → "), "arrow claim");
        Assert.isTrue(!f.displaySymbolic.equals("A, B, C → D"), "false token differs");
        Assert.isTrue(f.spoken.startsWith("Does ") && f.spoken.endsWith(" come next?"),
                "false spoken=" + f.spoken);
    }

    private static void testAccessChoiceKeepsBlankBox() {
        Question q = access("fa01", "6, 7, 8, _", "9", Arrays.asList("9", "8", "7", "6"));
        PresentedQuestion p = MathPresentation.choice(q);
        Assert.eq("6, 7, 8, " + MathPresentation.ACCESS_BLANK, p.displaySymbolic, "box blank");
        Assert.eq("What comes next?", p.spoken, "spoken unchanged");
    }

    private static void testAccessTrueFalseNumber() {
        Question q = access("fa02", "6, 7, 8, _", "9", Arrays.asList("9", "8", "7", "6"));
        PresentedQuestion bad = MathPresentation.trueFalse(q, false, new Random(7L));
        Assert.isTrue(bad.displaySymbolic.startsWith("6, 7, 8 → "), "stem+arrow");
        Assert.isTrue(!bad.displaySymbolic.equals("6, 7, 8, 11")
                        && !bad.displaySymbolic.matches("6, 7, 8, \\d+"),
                "not opaque filled list: " + bad.displaySymbolic);
        Assert.isTrue(bad.spoken.startsWith("Does "), "spoken=" + bad.spoken);
    }

    private static void testAccessIsCorrectLetter() {
        Question q = access("fa01", "A, B, C, _", "D", Arrays.asList("D", "C", "E", "B"));
        Assert.isTrue(q.isCorrect("D"), "D");
        Assert.isTrue(q.isCorrect("d"), "d");
        Assert.isTrue(!q.isCorrect("E"), "E wrong");
    }

    private static Question access(String id, String sym, String correct, List<String> choices) {
        return new Question(id, "access", "What comes next?", sym, choices, correct, null);
    }
}
