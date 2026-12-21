package net.clevertree.quizgate.core;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Device-local learner fields for personalized asks. Never tip / Bunny / Intake —
 * values live only in app prefs and are resolved when materializing the catalog.
 *
 * Curriculum tokens: {@code {learner_name}}, {@code {home_place}}.
 * Items list required keys in {@link Question#requires}; unmet → ask is dropped.
 * Choice <em>values</em> keep unresolved tokens so stats stay privacy-safe;
 * display uses substituted {@link Question#labels}.
 */
public final class LocalProfile {
    public static final String KEY_LEARNER_NAME = "learner_name";
    public static final String KEY_HOME_PLACE = "home_place";

    public static final String TOKEN_LEARNER_NAME = "{learner_name}";
    public static final String TOKEN_HOME_PLACE = "{home_place}";

    public final String learnerName;
    public final String homePlace;

    public LocalProfile(String learnerName, String homePlace) {
        this.learnerName = normalize(learnerName);
        this.homePlace = normalize(homePlace);
    }

    public static String normalize(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("\\s+", " ");
    }

    public boolean isSet(String key) {
        String v = get(key);
        return v != null && !v.isEmpty();
    }

    public String get(String key) {
        if (KEY_LEARNER_NAME.equals(key)) return learnerName;
        if (KEY_HOME_PLACE.equals(key)) return homePlace;
        return "";
    }

    /** Stable cache fingerprint (not a secret hash — local cache key only). */
    public String fingerprint() {
        return "n=" + learnerName.length() + ":" + simpleHash(learnerName)
                + "|p=" + homePlace.length() + ":" + simpleHash(homePlace);
    }

    private static int simpleHash(String s) {
        int h = 0;
        for (int i = 0; i < s.length(); i++) h = 31 * h + s.charAt(i);
        return h;
    }

    /**
     * Drop asks whose {@link Question#requires} are unset; substitute tokens in
     * spoken/symbolic/labels. Choice tokens that are profile placeholders stay
     * as {@code {key}} so uploads never carry the typed name/place. Returns
     * {@code null} if the catalog has no eligible questions.
     */
    public Catalog materialize(Catalog catalog) {
        if (catalog == null) return null;
        List<Question> out = new ArrayList<>();
        for (Question q : catalog.all()) {
            Question m = materialize(q);
            if (m != null) out.add(m);
        }
        if (out.isEmpty()) return null;
        return new Catalog(out);
    }

    /** @return personalized question, or {@code null} when required fields are missing */
    public Question materialize(Question q) {
        if (q == null) return null;
        List<String> needs = requiredKeys(q);
        for (String key : needs) {
            if (!isSet(key)) return null;
        }
        if (needs.isEmpty() && !containsAnyToken(q)) {
            return q;
        }
        String spoken = substitute(q.spoken);
        String symbolic = substitute(q.symbolic);
        String correct = q.correct; // keep token when it is a placeholder
        List<String> choices = new ArrayList<>(q.choices.size());
        List<String> labels = new ArrayList<>(q.choices.size());
        List<String> choiceMedia = q.hasChoiceMedia() ? new ArrayList<>(q.choices.size()) : null;
        Set<String> displayKeys = new LinkedHashSet<>();
        String correctKey = labelKey(substitute(correct));
        for (int i = 0; i < q.choices.size(); i++) {
            String choice = q.choices.get(i);
            String label = substitute(choice);
            String key = labelKey(label);
            if (!choice.equals(correct) && key.equals(correctKey)) continue;
            if (!displayKeys.add(key)) continue;
            choices.add(choice);
            labels.add(label);
            if (choiceMedia != null) choiceMedia.add(q.choiceMedia.get(i));
        }
        if (choices.size() < q.minimumChoices()) return null;
        return new Question(q.id, q.type, spoken, symbolic, choices, correct, labels,
                q.weight, q.formats, q.requires, q.promptMedia, choiceMedia, q.template);
    }

    private static String labelKey(String label) {
        return normalize(Normalizer.normalize(label, Normalizer.Form.NFKC)).toLowerCase(Locale.ROOT);
    }

    /** Explicit {@code requires} plus any tokens found in spoken/symbolic/choices/correct. */
    public static List<String> requiredKeys(Question q) {
        LinkedHashSet<String> keys = new LinkedHashSet<>();
        if (q.requires != null) {
            for (String r : q.requires) {
                String k = normalizeKey(r);
                if (!k.isEmpty()) keys.add(k);
            }
        }
        collectTokens(q.spoken, keys);
        collectTokens(q.symbolic, keys);
        collectTokens(q.correct, keys);
        if (q.choices != null) {
            for (String c : q.choices) collectTokens(c, keys);
        }
        return new ArrayList<>(keys);
    }

    static void collectTokens(String text, Set<String> keys) {
        if (text == null || text.isEmpty()) return;
        int i = 0;
        while (i < text.length()) {
            int open = text.indexOf('{', i);
            if (open < 0) break;
            int close = text.indexOf('}', open + 1);
            if (close < 0) break;
            String key = normalizeKey(text.substring(open + 1, close));
            if (!key.isEmpty()) keys.add(key);
            i = close + 1;
        }
    }

    static String normalizeKey(String raw) {
        if (raw == null) return "";
        String k = raw.trim().toLowerCase(Locale.US);
        if (KEY_LEARNER_NAME.equals(k) || KEY_HOME_PLACE.equals(k)) return k;
        return k;
    }

    public String substitute(String text) {
        if (text == null || text.isEmpty()) return text == null ? "" : text;
        String out = text;
        if (isSet(KEY_LEARNER_NAME)) {
            out = out.replace(TOKEN_LEARNER_NAME, learnerName);
        }
        if (isSet(KEY_HOME_PLACE)) {
            out = out.replace(TOKEN_HOME_PLACE, homePlace);
        }
        return out;
    }

    private static boolean containsAnyToken(Question q) {
        return textHasToken(q.spoken) || textHasToken(q.symbolic) || textHasToken(q.correct)
                || (q.choices != null && q.choices.stream().anyMatch(LocalProfile::textHasToken));
    }

    private static boolean textHasToken(String text) {
        return text != null && text.indexOf('{') >= 0 && text.indexOf('}') > text.indexOf('{');
    }

    public static List<String> knownKeys() {
        return Collections.unmodifiableList(List.of(KEY_LEARNER_NAME, KEY_HOME_PLACE));
    }
}
