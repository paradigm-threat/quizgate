package net.clevertree.quizgate.core;

/**
 * What happens after a wrong answer before consoling / correct / skip.
 * Default {@link #DISABLE}: multiple-choice keeps the same ask and greys the
 * wrong control. True/false and fill-in (equation pad) always advance.
 */
public enum WrongBehavior {
    /** Multiple-choice: stay on ask and disable the wrong control. */
    DISABLE("disable"),
    /** Advance to a different catalog ask after each wrong (all formats). */
    NEXT("next");

    public final String id;

    WrongBehavior(String id) {
        this.id = id;
    }

    public static WrongBehavior fromId(String raw) {
        if (raw == null || raw.isEmpty()) return DISABLE;
        String s = raw.trim().toLowerCase();
        if (NEXT.id.equals(s)) return NEXT;
        return DISABLE;
    }
}
