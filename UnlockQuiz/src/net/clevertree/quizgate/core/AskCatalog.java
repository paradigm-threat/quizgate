package net.clevertree.quizgate.core;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Exhaustive, deterministic ask configurations for a {@link CurriculumPack}.
 * Used by the APK build pipeline / site browse so the web shows the same
 * spoken / symbolic / correct tokens the runtime {@link MathPresentation} emits.
 */
public final class AskCatalog {
    private AskCatalog() {}

    public static final class AskConfig {
        public final String configId;
        public final String packId;
        public final int packVersion;
        public final String questionId;
        public final int level;
        public final String format;
        public final String spoken;
        public final String displaySymbolic;
        public final String correctChoice;
        public final List<String> choices;
        public final Boolean statementTrue;
        public final String shownToken;
        public final String promptMedia;
        public final List<String> choiceMedia;

        AskConfig(String configId, String packId, int packVersion, String questionId, int level,
                  String format, String spoken, String displaySymbolic, String correctChoice,
                  List<String> choices, Boolean statementTrue, String shownToken) {
            this(configId, packId, packVersion, questionId, level, format, spoken, displaySymbolic,
                    correctChoice, choices, statementTrue, shownToken, "", null);
        }

        AskConfig(String configId, String packId, int packVersion, String questionId, int level,
                  String format, String spoken, String displaySymbolic, String correctChoice,
                  List<String> choices, Boolean statementTrue, String shownToken,
                  String promptMedia, List<String> choiceMedia) {
            this.configId = configId;
            this.packId = packId;
            this.packVersion = packVersion;
            this.questionId = questionId;
            this.level = level;
            this.format = format;
            this.spoken = spoken;
            this.displaySymbolic = displaySymbolic;
            this.correctChoice = correctChoice;
            this.choices = choices == null
                    ? Collections.emptyList()
                    : Collections.unmodifiableList(new ArrayList<>(choices));
            this.statementTrue = statementTrue;
            this.shownToken = shownToken == null ? "" : shownToken;
            this.promptMedia = promptMedia == null ? "" : promptMedia;
            this.choiceMedia = choiceMedia == null
                    ? Collections.emptyList()
                    : Collections.unmodifiableList(new ArrayList<>(choiceMedia));
        }
    }

    public static List<AskConfig> enumerate(CurriculumPack pack) {
        if (pack == null) throw new IllegalArgumentException("pack");
        List<AskConfig> out = new ArrayList<>();
        List<Question> qs = pack.catalog.all();
        for (int i = 0; i < qs.size(); i++) {
            Question q = qs.get(i);
            int level = i < pack.itemMeta.size() ? pack.itemMeta.get(i).level : 0;
            for (RenderFormat fmt : RenderFormat.allowedFor(q)) {
                if (fmt == RenderFormat.TRUE_FALSE) {
                    appendTrueFalse(out, pack, q, level);
                } else if (fmt == RenderFormat.CHOICE) {
                    PresentedQuestion p = MathPresentation.choice(q);
                    out.add(fromPresented(pack, q, level, p, null, q.choices));
                } else {
                    PresentedQuestion p = MathPresentation.equation(q);
                    out.add(fromPresented(pack, q, level, p, null, null));
                }
            }
        }
        return out;
    }

    private static void appendTrueFalse(List<AskConfig> out, CurriculumPack pack,
                                        Question q, int level) {
        String trueToken = AccessPad.isLetterToken(q.correct)
                ? String.valueOf(AccessPad.normalizeLetter(q.correct))
                : String.valueOf(Integer.parseInt(q.correct.trim()));
        PresentedQuestion t = MathPresentation.trueFalse(q, true, new java.util.Random(1L));
        out.add(fromPresented(pack, q, level, t, trueToken, null));

        List<String> falseTokens;
        if (AccessPad.isLetterToken(q.correct)) {
            falseTokens = AccessPad.allFalseLetterTokens(q.correct, MathPresentation.MAX_FALSE_OFFSET);
        } else {
            falseTokens = new ArrayList<>();
            for (Integer n : MathPresentation.allFalseNumericTokens(Integer.parseInt(q.correct.trim()))) {
                falseTokens.add(String.valueOf(n));
            }
        }
        for (String token : falseTokens) {
            boolean access = AccessPad.isAccessType(q);
            String display = access
                    ? MathPresentation.accessTrueFalseDisplay(q.symbolic, token)
                    : MathPresentation.fillBlank(q.symbolic, token);
            String spoken = access
                    ? ("Does " + token + " come next?")
                    : MathPresentation.TRUE_FALSE_SPOKEN;
            PresentedQuestion fake = new PresentedQuestion(
                    q, RenderFormat.TRUE_FALSE, display, spoken,
                    PresentedQuestion.CHOICE_FALSE, false);
            out.add(fromPresented(pack, q, level, fake, token, null));
        }
    }

    private static AskConfig fromPresented(CurriculumPack pack, Question q, int level,
                                           PresentedQuestion p, String shownToken,
                                           List<String> choicesOverride) {
        List<String> choices = choicesOverride;
        if (p.isTrueFalse()) {
            choices = List.of(PresentedQuestion.CHOICE_TRUE, PresentedQuestion.CHOICE_FALSE);
        } else if (choices == null) {
            choices = Collections.emptyList();
        }
        String shown = shownToken;
        if (shown == null || shown.isEmpty()) {
            if (p.isTrueFalse()) {
                shown = extractShownToken(p);
            } else {
                shown = p.correctChoice == null ? "" : p.correctChoice;
            }
        }
        Boolean st = p.isTrueFalse() ? p.statementTrue : null;
        String configId = configId(pack.id, q.id, p.format.id, p.spoken, p.displaySymbolic,
                p.correctChoice, st, shown);
        return new AskConfig(
                configId, pack.id, pack.version, q.id, level, p.format.id,
                p.spoken, p.displaySymbolic, p.correctChoice, choices, st, shown,
                q.promptMedia, q.choiceMedia);
    }

    private static String extractShownToken(PresentedQuestion p) {
        String d = p.displaySymbolic == null ? "" : p.displaySymbolic;
        int arrow = d.lastIndexOf('→');
        if (arrow >= 0) return d.substring(arrow + 1).trim();
        int eq = d.lastIndexOf('=');
        if (eq >= 0) return d.substring(eq + 1).trim();
        return p.correctChoice == null ? "" : p.correctChoice;
    }

    public static String configId(String packId, String questionId, String format,
                                  String spoken, String display, String correct,
                                  Boolean statementTrue, String shownToken) {
        String raw = String.join("|",
                nullToEmpty(packId),
                nullToEmpty(questionId),
                nullToEmpty(format),
                nullToEmpty(spoken),
                nullToEmpty(display),
                nullToEmpty(correct),
                statementTrue == null ? "" : (statementTrue ? "1" : "0"),
                nullToEmpty(shownToken));
        return sha256Hex(raw).substring(0, 16);
    }

    public static String toJson(CurriculumPack pack) {
        List<AskConfig> asks = enumerate(pack);
        StringBuilder sb = new StringBuilder(asks.size() * 180);
        sb.append("{\n");
        sb.append("  \"schema\": \"quizgate.asks.v1\",\n");
        sb.append("  \"pack_id\": ").append(jsonStr(pack.id)).append(",\n");
        sb.append("  \"pack_version\": ").append(pack.version).append(",\n");
        sb.append("  \"pack_title\": ").append(jsonStr(pack.title)).append(",\n");
        sb.append("  \"content_sha256\": ").append(jsonStr(pack.contentSha256)).append(",\n");
        sb.append("  \"ask_count\": ").append(asks.size()).append(",\n");
        sb.append("  \"asks\": [\n");
        for (int i = 0; i < asks.size(); i++) {
            AskConfig a = asks.get(i);
            if (i > 0) sb.append(",\n");
            sb.append("    {");
            sb.append("\"config_id\":").append(jsonStr(a.configId)).append(',');
            sb.append("\"question_id\":").append(jsonStr(a.questionId)).append(',');
            sb.append("\"level\":").append(a.level).append(',');
            sb.append("\"format\":").append(jsonStr(a.format)).append(',');
            sb.append("\"spoken\":").append(jsonStr(a.spoken)).append(',');
            sb.append("\"display_symbolic\":").append(jsonStr(a.displaySymbolic)).append(',');
            sb.append("\"correct_choice\":").append(jsonStr(a.correctChoice)).append(',');
            sb.append("\"shown_token\":").append(jsonStr(a.shownToken)).append(',');
            if (a.statementTrue != null) {
                sb.append("\"statement_true\":").append(a.statementTrue).append(',');
            }
            sb.append("\"choices\":[");
            for (int c = 0; c < a.choices.size(); c++) {
                if (c > 0) sb.append(',');
                sb.append(jsonStr(a.choices.get(c)));
            }
            sb.append(']');
            if (a.promptMedia != null && !a.promptMedia.isEmpty()) {
                sb.append(",\"prompt_media\":").append(jsonStr(a.promptMedia));
            }
            if (a.choiceMedia != null && !a.choiceMedia.isEmpty()) {
                sb.append(",\"choice_media\":[");
                for (int c = 0; c < a.choiceMedia.size(); c++) {
                    if (c > 0) sb.append(',');
                    sb.append(jsonStr(a.choiceMedia.get(c)));
                }
                sb.append(']');
            }
            sb.append('}');
        }
        sb.append("\n  ]\n}\n");
        return sb.toString();
    }

    /** Stable map for golden compare (config_id → display+spoken+correct). */
    public static Map<String, String> fingerprintMap(CurriculumPack pack) {
        Map<String, String> m = new LinkedHashMap<>();
        for (AskConfig a : enumerate(pack)) {
            m.put(a.configId, a.format + "|" + a.spoken + "|" + a.displaySymbolic + "|" + a.correctChoice);
        }
        return m;
    }

    private static String nullToEmpty(String s) {
        return s == null ? "" : s;
    }

    private static String jsonStr(String s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': b.append("\\\\"); break;
                case '"': b.append("\\\""); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format(Locale.US, "\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
        return b.toString();
    }

    private static String sha256Hex(String raw) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] dig = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(dig.length * 2);
            for (byte b : dig) hex.append(String.format(Locale.US, "%02x", b));
            return hex.toString();
        } catch (Exception e) {
            throw new IllegalStateException("sha256", e);
        }
    }
}
