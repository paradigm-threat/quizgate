package net.clevertree.quizgate.core;

/**
 * Curriculum media refs for picture asks. Values are drawable resource names,
 * optionally prefixed with {@code drawable:}.
 */
public final class AskMedia {
    private AskMedia() {}

    /** Strip optional {@code drawable:} prefix; empty if unset. */
    public static String drawableName(String ref) {
        if (ref == null) return "";
        String s = ref.trim();
        if (s.isEmpty() || "null".equalsIgnoreCase(s)) return "";
        if (s.regionMatches(true, 0, "drawable:", 0, 9)) {
            s = s.substring(9).trim();
        }
        return s;
    }

    public static boolean hasName(String ref) {
        return !drawableName(ref).isEmpty();
    }
}
