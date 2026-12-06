package net.clevertree.quizgate.core;

import java.util.Random;

/**
 * Ask-time presentation for math / access catalog items — no extra catalog rows.
 * True/false mutates the claimed next token (or math RHS) when the statement is false.
 * Access sequences keep an explicit claim ({@code stem → token}) so children can see
 * what they are judging; math keeps {@code a + b = n} + “Is this correct?”.
 */
public final class MathPresentation {
    /** Absolute offset range for a false RHS (inclusive): 1..MAX_OFFSET. */
    public static final int MAX_FALSE_OFFSET = 3;

    public static final String TRUE_FALSE_SPOKEN = "Is this correct?";

    /** Visible blank glyph for sequence stems (choice / equation). Prefer ASCII `_` over □ (reads as a broken glyph on some devices). */
    public static final String ACCESS_BLANK = "_";

    private MathPresentation() {}

    public static PresentedQuestion present(Question q, RenderFormat format, Random random) {
        if (q == null) throw new IllegalArgumentException("question");
        if (format == null) format = RenderFormat.EQUATION;
        boolean multiFormat = "math".equals(q.type) || "access".equals(q.type);
        if (format == RenderFormat.CHOICE) {
            // Reading / self items are choice-only; math/access also use this path.
            return choice(q);
        }
        if (format == RenderFormat.TRUE_FALSE && multiFormat) {
            return trueFalse(q, random);
        }
        return equation(q);
    }

    public static PresentedQuestion equation(Question q) {
        return new PresentedQuestion(
                q,
                RenderFormat.EQUATION,
                accessBlankDisplay(q),
                q.spoken,
                q.correct,
                true);
    }

    /** Same prompt as equation; UI always shows catalog multi-answer choices. */
    public static PresentedQuestion choice(Question q) {
        return new PresentedQuestion(
                q,
                RenderFormat.CHOICE,
                accessBlankDisplay(q),
                q.spoken,
                q.correct,
                true);
    }

    public static PresentedQuestion trueFalse(Question q, Random random) {
        if (random == null) throw new IllegalArgumentException("random");
        return trueFalse(q, random.nextBoolean(), random);
    }

    /** Test / forced ask-time path: {@code statementTrue} chooses correct vs mutated claim. */
    public static PresentedQuestion trueFalse(Question q, boolean statementTrue, Random random) {
        if (random == null) throw new IllegalArgumentException("random");
        String shownToken;
        if (AccessPad.isLetterToken(q.correct)) {
            shownToken = statementTrue
                    ? String.valueOf(AccessPad.normalizeLetter(q.correct))
                    : AccessPad.mutateLetter(q.correct, MAX_FALSE_OFFSET, random);
        } else {
            int correct = parseIntSafe(q.correct);
            int shown = statementTrue ? correct : mutateRhs(correct, random);
            shownToken = String.valueOf(shown);
        }
        boolean access = AccessPad.isAccessType(q);
        String display = access
                ? accessTrueFalseDisplay(q.symbolic, shownToken)
                : fillBlank(q.symbolic, shownToken);
        String spoken = access
                ? ("Does " + shownToken + " come next?")
                : TRUE_FALSE_SPOKEN;
        String choice = statementTrue ? PresentedQuestion.CHOICE_TRUE : PresentedQuestion.CHOICE_FALSE;
        return new PresentedQuestion(
                q,
                RenderFormat.TRUE_FALSE,
                display,
                spoken,
                choice,
                statementTrue);
    }

    /**
     * Wrong RHS: small nonzero offset (±1..±{@link #MAX_FALSE_OFFSET}), keeping the
     * displayed value non-negative for early-grade packs.
     */
    public static int mutateRhs(int correct, Random random) {
        int offset = 1 + random.nextInt(MAX_FALSE_OFFSET);
        boolean negative = random.nextBoolean();
        return applyFalseOffset(correct, offset, negative);
    }

    /**
     * Every distinct false numeric token {@link #mutateRhs} can emit for {@code correct}.
     * Deterministic catalog for site / AskCatalog — no Random.
     */
    public static java.util.List<Integer> allFalseNumericTokens(int correct) {
        java.util.LinkedHashSet<Integer> out = new java.util.LinkedHashSet<>();
        for (int offset = 1; offset <= MAX_FALSE_OFFSET; offset++) {
            out.add(applyFalseOffset(correct, offset, true));
            out.add(applyFalseOffset(correct, offset, false));
        }
        out.remove(correct);
        return new java.util.ArrayList<>(out);
    }

    static int applyFalseOffset(int correct, int offset, boolean negative) {
        int shown = negative ? correct - offset : correct + offset;
        if (shown < 0) {
            shown = correct + offset;
        }
        if (shown == correct) {
            shown = correct + 1;
        }
        return shown;
    }

    /** Sequence choice/equation: keep a visible ASCII blank ({@link #ACCESS_BLANK}). */
    static String accessBlankDisplay(Question q) {
        if (q == null || !AccessPad.isAccessType(q)) {
            return q == null ? "" : q.symbolic;
        }
        return emphasizeAccessBlank(q.symbolic);
    }

    /**
     * Access true/false claim: {@code 6, 7, 8 → 11} (stem without blank + arrow + token).
     * Never silently fill {@code 6, 7, 8, _} into an opaque finished list.
     */
    static String accessTrueFalseDisplay(String symbolic, String token) {
        String stem = sequenceStem(symbolic);
        if (stem.isEmpty()) {
            return token == null ? "" : token;
        }
        return stem + " → " + (token == null ? "" : token);
    }

    /** Drop trailing blank markers ({@code _}, legacy {@code □}) from a sequence symbolic. */
    static String sequenceStem(String symbolic) {
        if (symbolic == null || symbolic.isEmpty()) {
            return "";
        }
        String s = symbolic.trim();
        // "6, 7, 8, _" / legacy "6, 7, 8, □"
        if (s.endsWith(", _") || s.endsWith(",_")) {
            return s.substring(0, s.lastIndexOf(',')).trim();
        }
        if (s.endsWith(", □") || s.endsWith(",□")) {
            return s.substring(0, s.lastIndexOf(',')).trim();
        }
        if (s.endsWith("_") || s.endsWith("□")) {
            String cut = s.substring(0, s.length() - 1).trim();
            if (cut.endsWith(",")) {
                cut = cut.substring(0, cut.length() - 1).trim();
            }
            return cut;
        }
        return s;
    }

    static String emphasizeAccessBlank(String symbolic) {
        if (symbolic == null || symbolic.isEmpty()) {
            return "";
        }
        // Normalize legacy □ (and any catalog _) to ACCESS_BLANK.
        String s = symbolic.replace("□", ACCESS_BLANK);
        if (s.contains("_")) {
            return s.replace("_", ACCESS_BLANK);
        }
        return s;
    }

    static String fillBlank(String symbolic, String value) {
        if (symbolic == null || symbolic.isEmpty()) {
            return value;
        }
        if (symbolic.contains("□")) {
            return symbolic.replace("□", value);
        }
        if (symbolic.contains("_")) {
            return symbolic.replace("_", value);
        }
        // Already a full equation — replace trailing result if present, else append.
        int eq = symbolic.lastIndexOf('=');
        if (eq >= 0) {
            return symbolic.substring(0, eq + 1) + " " + value;
        }
        return symbolic + " = " + value;
    }

    private static int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            throw new IllegalArgumentException("math correct must be int: " + s);
        }
    }
}
