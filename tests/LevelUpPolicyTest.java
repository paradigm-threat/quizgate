import net.clevertree.quizgate.core.LevelUpPolicy;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class LevelUpPolicyTest {
    public static void main(String[] args) {
        Assert.eq(75, LevelUpPolicy.DEFAULT_MIN_ACCURACY_PCT, "acc default");
        Assert.eq(5, LevelUpPolicy.DEFAULT_MIN_CORRECT, "min correct default");
        Assert.eq(-1, LevelUpPolicy.DEFAULT_MAX_SKIP_PCT, "skip default sentinel");

        // Default skip rule: skipped <= right+wrong
        LevelUpPolicy.Eligibility ok = LevelUpPolicy.evaluate(
                10, 8, 2, 1, 75, 5, -1);
        Assert.isTrue(ok.eligible, "8/2 answered 80%, 1 skip ≤ 10 → eligible");
        Assert.eq(80, ok.accuracyPct, "accuracy");

        LevelUpPolicy.Eligibility sim = LevelUpPolicy.evaluate(
                15, 9, 1, 5, 75, 5, -1);
        Assert.isTrue(sim.eligible, "9/1 + 5 skips (5≤10) → eligible");

        LevelUpPolicy.Eligibility tooManySkips = LevelUpPolicy.evaluate(
                15, 5, 0, 10, 75, 5, -1);
        Assert.isTrue(!tooManySkips.eligible, "10 skips > 5 answered → block");
        Assert.isTrue(!tooManySkips.skipsOk, "skipsOk false");

        LevelUpPolicy.Eligibility lowAcc = LevelUpPolicy.evaluate(
                10, 5, 5, 0, 75, 5, -1);
        Assert.isTrue(!lowAcc.eligible, "50% accuracy fails");

        LevelUpPolicy.Eligibility few = LevelUpPolicy.evaluate(
                4, 4, 0, 0, 75, 5, -1);
        Assert.isTrue(!few.eligible, "only 4 correct fails min");

        // Admin pct override still works
        LevelUpPolicy.Eligibility pctFail = LevelUpPolicy.evaluate(
                10, 8, 0, 4, 75, 5, 25);
        Assert.isTrue(!pctFail.eligible, "40% skip fails pct override");

        // Per-question basis: retries on one ask count once, not per tap.
        // 12 asks solved (all correct); 9 first try, 3 needed retries with 7 wrong taps total.
        LevelUpPolicy.Eligibility retries = LevelUpPolicy.evaluate(
                12, 12, 7, 0, 9, 3, 75, 5, -1);
        Assert.eq(LevelUpPolicy.BASIS_QUESTION, retries.accuracyBasis, "basis question");
        Assert.eq(75, retries.accuracyPct, "9 of 12 first-try = 75%");
        Assert.isTrue(retries.eligible, "75% per question clears the gate");
        LevelUpPolicy.Eligibility sameTaps = LevelUpPolicy.evaluate(
                12, 12, 7, 0, 75, 5, -1);
        Assert.eq(LevelUpPolicy.BASIS_TAPS, sameTaps.accuracyBasis, "legacy basis without counters");
        Assert.eq(63, sameTaps.accuracyPct, "legacy per-tap accuracy 12/19");
        Assert.isTrue(!sameTaps.eligible, "legacy per-tap blocks the same day");
        // Per-question skip rule uses questions that got a tap.
        LevelUpPolicy.Eligibility skipHeavy = LevelUpPolicy.evaluate(
                30, 6, 0, 10, 6, 0, 75, 5, -1);
        Assert.isTrue(!skipHeavy.eligible, "10 skips > 6 answered questions");

        Assert.eq(75, LevelUpPolicy.parseMinAccuracyPct(-1), "bad → default");
        Assert.eq(5, LevelUpPolicy.parseMinCorrect(0), "bad min → default");
        goldenCases();
        System.out.println("LevelUpPolicyTest OK");
    }

    /** Shared with levelUpPolicy.mjs and relay-gateway user_analysis.rs (same file). */
    @SuppressWarnings("unchecked")
    private static void goldenCases() {
        String root = System.getProperty("quizgate.root", System.getProperty("user.dir"));
        Path file = Path.of(root, "data-plane", "fixtures", "level_up_golden.json");
        String text;
        try {
            text = new String(Files.readAllBytes(file), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new AssertionError("golden fixture missing: " + file, e);
        }
        Map<String, Object> doc = (Map<String, Object>) new MiniJson(text).value();
        List<Object> cases = (List<Object>) doc.get("cases");
        Assert.isTrue(cases.size() >= 9, "golden has cases");
        for (Object o : cases) {
            Map<String, Object> c = (Map<String, Object>) o;
            String name = (String) c.get("name");
            Map<String, Object> counts = (Map<String, Object>) c.get("counts");
            Map<String, Object> settings = c.containsKey("settings")
                    ? (Map<String, Object>) c.get("settings") : new LinkedHashMap<>();
            Map<String, Object> expect = (Map<String, Object>) c.get("expect");
            LevelUpPolicy.Eligibility e = LevelUpPolicy.evaluate(
                    n(counts, "asked", 0), n(counts, "right", 0), n(counts, "wrong", 0),
                    n(counts, "skipped", 0), n(counts, "first_try", 0), n(counts, "missed", 0),
                    n(settings, "level_up_min_accuracy_pct", LevelUpPolicy.DEFAULT_MIN_ACCURACY_PCT),
                    n(settings, "level_up_min_correct", LevelUpPolicy.DEFAULT_MIN_CORRECT),
                    n(settings, "level_up_max_skip_pct", LevelUpPolicy.DEFAULT_MAX_SKIP_PCT));
            Assert.eq((Boolean) expect.get("eligible"), e.eligible, "golden eligible: " + name);
            Assert.eq((String) expect.get("accuracy_basis"), e.accuracyBasis, "golden basis: " + name);
            Assert.eq(((Number) expect.get("accuracy_pct")).intValue(), e.accuracyPct, "golden accuracy: " + name);
        }
    }

    private static int n(Map<String, Object> m, String k, int def) {
        Object v = m.get(k);
        return v instanceof Number ? ((Number) v).intValue() : def;
    }

    /** Just enough JSON for the golden fixture (objects, arrays, strings, numbers, booleans). */
    private static final class MiniJson {
        private final String s;
        private int i;

        MiniJson(String s) {
            this.s = s;
        }

        Object value() {
            ws();
            char c = s.charAt(i);
            if (c == '{') {
                Map<String, Object> m = new LinkedHashMap<>();
                i++;
                ws();
                if (s.charAt(i) == '}') { i++; return m; }
                while (true) {
                    ws();
                    String k = str();
                    ws();
                    i++; // ':'
                    m.put(k, value());
                    ws();
                    if (s.charAt(i++) == '}') return m;
                }
            }
            if (c == '[') {
                List<Object> l = new ArrayList<>();
                i++;
                ws();
                if (s.charAt(i) == ']') { i++; return l; }
                while (true) {
                    l.add(value());
                    ws();
                    if (s.charAt(i++) == ']') return l;
                }
            }
            if (c == '"') return str();
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return null; }
            int st = i;
            while (i < s.length() && "-+.eE0123456789".indexOf(s.charAt(i)) >= 0) i++;
            return Double.valueOf(s.substring(st, i));
        }

        private String str() {
            StringBuilder b = new StringBuilder();
            i++; // opening quote
            while (s.charAt(i) != '"') {
                char c = s.charAt(i++);
                if (c == '\\') c = s.charAt(i++);
                b.append(c);
            }
            i++;
            return b.toString();
        }

        private void ws() {
            while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
        }
    }
}
