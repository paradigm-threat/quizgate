package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public final class Question {
    public static final int DEFAULT_WEIGHT = 1;

    public final String id;
    public final String type;
    public final String spoken;
    public final String symbolic;
    public final List<String> choices;
    public final String correct;
    public final List<String> labels;
    /** Relative pick weight (≥1). Lower = rarer as the pool grows. */
    public final int weight;
    /**
     * Optional ask-time format override ({@code equation}/{@code true_false}/{@code choice}).
     * {@code null} → type defaults in {@link RenderFormat#allowedFor(Question)}.
     */
    public final List<RenderFormat> formats;
    /**
     * Local-profile keys that must be set before this ask may appear
     * (e.g. {@code learner_name}, {@code home_place}). Empty = always eligible
     * unless the text still contains unresolved {@code {tokens}} (see
     * {@link LocalProfile#requiredKeys}).
     */
    public final List<String> requires;
    /**
     * Optional prompt media ref ({@code drawable:name}, bare drawable name,
     * or {@code media:filename.webp} from the pack {@code media/} folder).
     * Empty when unused.
     */
    public final String promptMedia;
    /**
     * Optional per-choice media refs (same length as {@link #choices}).
     * Empty list when unused.
     */
    public final List<String> choiceMedia;
    /**
     * Optional authored ask template token ({@code visual_count}, {@code odd_one_out}, ...).
     * Empty → {@link #effectiveTemplate()} derives one from {@link #type}.
     */
    public final String template;

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels) {
        this(id, type, spoken, symbolic, choices, correct, labels, DEFAULT_WEIGHT, null, null,
                null, null);
    }

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels, int weight) {
        this(id, type, spoken, symbolic, choices, correct, labels, weight, null, null, null, null);
    }

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels, int weight,
                    List<RenderFormat> formats) {
        this(id, type, spoken, symbolic, choices, correct, labels, weight, formats, null, null, null);
    }

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels, int weight,
                    List<RenderFormat> formats, List<String> requires) {
        this(id, type, spoken, symbolic, choices, correct, labels, weight, formats, requires,
                null, null);
    }

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels, int weight,
                    List<RenderFormat> formats, List<String> requires,
                    String promptMedia, List<String> choiceMedia) {
        this(id, type, spoken, symbolic, choices, correct, labels, weight, formats, requires,
                promptMedia, choiceMedia, null);
    }

    public Question(String id, String type, String spoken, String symbolic,
                    List<String> choices, String correct, List<String> labels, int weight,
                    List<RenderFormat> formats, List<String> requires,
                    String promptMedia, List<String> choiceMedia, String template) {
        this.id = id;
        this.type = type;
        this.spoken = spoken;
        this.symbolic = symbolic == null ? "" : symbolic;
        this.choices = Collections.unmodifiableList(choices);
        this.correct = correct;
        this.labels = labels == null ? null : Collections.unmodifiableList(labels);
        this.weight = Math.max(1, weight);
        if (formats == null || formats.isEmpty()) {
            this.formats = null;
        } else {
            this.formats = Collections.unmodifiableList(new ArrayList<>(formats));
        }
        if (requires == null || requires.isEmpty()) {
            this.requires = Collections.emptyList();
        } else {
            this.requires = Collections.unmodifiableList(new ArrayList<>(requires));
        }
        this.template = sanitizeTemplate(template);
        this.promptMedia = promptMedia == null ? "" : promptMedia.trim();
        if (choiceMedia == null || choiceMedia.isEmpty()) {
            this.choiceMedia = Collections.emptyList();
        } else {
            this.choiceMedia = Collections.unmodifiableList(new ArrayList<>(choiceMedia));
        }
    }

    /** Lowercase token {@code [a-z0-9_]{1,32}} or empty (invalid values are dropped). */
    static String sanitizeTemplate(String raw) {
        if (raw == null) return "";
        String s = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (s.isEmpty() || s.length() > 32 || "null".equals(s)) return "";
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_')) return "";
        }
        return s;
    }

    /**
     * Template used for telemetry and cooldown: the authored {@link #template} when set,
     * else a coarse default from {@link #type} so existing packs report without edits.
     */
    public String effectiveTemplate() {
        if (!template.isEmpty()) return template;
        if ("access".equals(type)) return "next_in_sequence";
        if ("math".equals(type)) return "arithmetic";
        if ("picture".equals(type)) return "picture_match";
        if ("world".equals(type)) return "world_fact";
        if ("read".equals(type)) return "reading";
        String s = sanitizeTemplate(type);
        return s.isEmpty() ? "other" : s;
    }

    /** True when this ask should render large picture tiles for choices. */
    public boolean hasChoiceMedia() {
        if (choiceMedia == null || choiceMedia.isEmpty()) return false;
        if (choiceMedia.size() != choices.size()) return false;
        for (String m : choiceMedia) {
            if (m == null || m.trim().isEmpty()) return false;
        }
        return true;
    }

    public boolean isCorrect(String choice) {
        if (correct.equals(choice)) return true;
        if (choice == null) return false;
        // Digit-pad / typed numeric answers: "07" vs "7", "10" vs "10"
        if (("math".equals(type) || "access".equals(type))) {
            try {
                return Integer.parseInt(choice) == Integer.parseInt(correct);
            } catch (NumberFormatException ignored) {}
            if ("access".equals(type) && choice.length() == 1 && correct.length() == 1) {
                return Character.toUpperCase(choice.charAt(0))
                        == Character.toUpperCase(correct.charAt(0));
            }
        }
        return false;
    }

    public String displayLabel(int index) {
        if (labels != null && index >= 0 && index < labels.size()) {
            return labels.get(index);
        }
        return choices.get(index);
    }

    public void validate() {
        if (id == null || id.isEmpty()) throw new IllegalStateException("empty id");
        if (spoken == null || spoken.isEmpty()) throw new IllegalStateException(id + " empty spoken");
        boolean allowTwo = "picture".equals(type) || "world".equals(type) || "read".equals(type);
        if (choices == null
                || choices.size() < (allowTwo ? 2 : 3)
                || choices.size() > 4) {
            throw new IllegalStateException(id + " need "
                    + (allowTwo ? "2–4" : "3 or 4") + " choices");
        }
        if (correct == null || !choices.contains(correct)) {
            throw new IllegalStateException(id + " correct not in choices: " + correct + " " + choices);
        }
        if (weight < 1) throw new IllegalStateException(id + " weight must be ≥1");
        if ("math".equals(type) || "access".equals(type)) {
            if (symbolic == null || symbolic.isEmpty()) {
                throw new IllegalStateException(id + " " + type + " needs symbolic");
            }
        }
        if (labels != null && labels.size() != choices.size()) {
            throw new IllegalStateException(id + " labels size mismatch");
        }
        if (!choiceMedia.isEmpty() && choiceMedia.size() != choices.size()) {
            throw new IllegalStateException(id + " choiceMedia size mismatch");
        }
    }

    @Override public String toString() {
        return id + ":" + spoken + Arrays.toString(choices.toArray());
    }
}
