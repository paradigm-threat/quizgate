package net.clevertree.quizgate.core;

/**
 * Stable pack id helpers.
 * Bundled canonical ids use prefixes ({@code fa.*}, {@code bm.*}); basic-math
 * catalog rows still use short {@code legacyId} values ({@code a01}, {@code s03}, …)
 * as {@link Question#id} for ADB {@code force_qid} compatibility.
 */
public final class CurriculumIds {
    public static final String FIRST_ACCESS = "first-access";
    public static final String BASIC_MATH = "basic-math";
    public static final String EARLY_READY = "early-ready";
    public static final String FIRST_TOUCH = "first-touch";

    private CurriculumIds() {}

    /** Infer pack from question id; {@code null} if unknown. */
    public static String fromQuestionId(String questionId) {
        if (questionId == null || questionId.isEmpty()) return null;
        if (questionId.startsWith("fa.")) return FIRST_ACCESS;
        if (questionId.startsWith("bm.")) return BASIC_MATH;
        if (questionId.startsWith("er.")) return EARLY_READY;
        if (questionId.startsWith("ft.")) return FIRST_TOUCH;
        // Generated subject packs use "{packId}.{topic}".
        int dot = questionId.indexOf('.');
        if (dot > 0) {
            String pack = questionId.substring(0, dot);
            if (pack.indexOf('-') > 0) return pack;
        }
        // basic-math legacy catalog ids: a01, s12, m03, d01, …
        char c = questionId.charAt(0);
        if ((c == 'a' || c == 's' || c == 'm' || c == 'd') && isLegacySuffix(questionId)) {
            return BASIC_MATH;
        }
        return null;
    }

    private static boolean isLegacySuffix(String id) {
        if (id.length() < 2) return false;
        for (int i = 1; i < id.length(); i++) {
            char c = id.charAt(i);
            if (c < '0' || c > '9') return false;
        }
        return true;
    }

    /** Prefer id-prefix / legacy pack, else {@code fallback}. */
    public static String fromQuestionIdOr(String questionId, String fallback) {
        String guessed = fromQuestionId(questionId);
        return guessed != null ? guessed : fallback;
    }

    /** True when this ask is a real math item (not first-access sequence). */
    public static boolean isMathQuestionId(String questionId) {
        String pack = fromQuestionId(questionId);
        return BASIC_MATH.equals(pack) || (pack != null && pack.startsWith("math-"));
    }
}
