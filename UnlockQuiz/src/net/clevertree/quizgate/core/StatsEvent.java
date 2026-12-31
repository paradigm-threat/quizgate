package net.clevertree.quizgate.core;

/**
 * One quiz event line for {@code events.jsonl}.
 * Prefer question ids + outcome types; choice is kept for local debugging but
 * free-text is scrubbed via {@link TelemetryRedaction}.
 */
public final class StatsEvent {
    public final long ts;
    public final String sessionId;
    public final String type;
    public final String questionId;
    public final String choice;
    public final int missStreak;
    public final long latencyMs;
    public final String curriculumId;
    public final String sessionType;
    /** True for adb_/prime_/seed sessions — excluded from day rollups. */
    public final boolean demo;
    /** Ask-time render format id ({@code equation}, {@code true_false}, {@code choice}); empty if unknown. */
    public final String renderFormat;
    /**
     * 1-based tap index on this ask for {@code correct}/{@code wrong} events
     * ({@code correct} with {@code attempt==1} is a first-try solve; {@code wrong}
     * with {@code attempt==1} marks a question that needed a retry). {@code 0} = unknown
     * (legacy events, shown/skipped).
     */
    public final int attempt;
    /** Ask template token ({@code next_in_sequence}, {@code odd_one_out}, ...); empty if unknown. */
    public final String template;

    public StatsEvent(long ts, String sessionId, String type, String questionId, String choice, int missStreak) {
        this(ts, sessionId, type, questionId, choice, missStreak, -1L, "", "", false, "");
    }

    public StatsEvent(long ts, String sessionId, String type, String questionId, String choice,
                      int missStreak, long latencyMs, String curriculumId, String sessionType) {
        this(ts, sessionId, type, questionId, choice, missStreak, latencyMs, curriculumId, sessionType, false, "");
    }

    public StatsEvent(long ts, String sessionId, String type, String questionId, String choice,
                      int missStreak, long latencyMs, String curriculumId, String sessionType,
                      boolean demo) {
        this(ts, sessionId, type, questionId, choice, missStreak, latencyMs, curriculumId, sessionType, demo, "");
    }

    public StatsEvent(long ts, String sessionId, String type, String questionId, String choice,
                      int missStreak, long latencyMs, String curriculumId, String sessionType,
                      boolean demo, String renderFormat) {
        this(ts, sessionId, type, questionId, choice, missStreak, latencyMs, curriculumId, sessionType,
                demo, renderFormat, 0, "");
    }

    public StatsEvent(long ts, String sessionId, String type, String questionId, String choice,
                      int missStreak, long latencyMs, String curriculumId, String sessionType,
                      boolean demo, String renderFormat, int attempt, String template) {
        this.ts = ts;
        this.sessionId = sessionId == null ? "" : sessionId;
        this.type = type == null ? "" : type;
        this.questionId = questionId == null ? "" : questionId;
        this.choice = choice == null ? "" : choice;
        this.missStreak = missStreak;
        this.latencyMs = latencyMs;
        this.curriculumId = curriculumId == null ? "" : curriculumId;
        this.sessionType = sessionType == null ? "" : sessionType;
        this.demo = demo;
        this.renderFormat = renderFormat == null ? "" : renderFormat;
        this.attempt = Math.max(0, attempt);
        this.template = template == null ? "" : template;
    }

    public String toJsonLine() {
        StringBuilder sb = new StringBuilder(128);
        sb.append("{\"ts\":").append(ts);
        sb.append(",\"session_id\":\"").append(JsonUtil.esc(sessionId)).append('"');
        sb.append(",\"type\":\"").append(JsonUtil.esc(type)).append('"');
        sb.append(",\"question_id\":\"").append(JsonUtil.esc(TelemetryRedaction.safeToken(questionId))).append('"');
        String safeChoice = TelemetryRedaction.safeChoiceForUpload(choice);
        sb.append(",\"choice\":\"").append(JsonUtil.esc(safeChoice)).append('"');
        sb.append(",\"miss_streak\":").append(missStreak);
        if (latencyMs >= 0) sb.append(",\"latency_ms\":").append(latencyMs);
        if (!curriculumId.isEmpty()) {
            sb.append(",\"curriculum_id\":\"")
                    .append(JsonUtil.esc(TelemetryRedaction.safeToken(curriculumId))).append('"');
        }
        if (!sessionType.isEmpty()) {
            sb.append(",\"session_type\":\"")
                    .append(JsonUtil.esc(TelemetryRedaction.safeToken(sessionType))).append('"');
        }
        if (!renderFormat.isEmpty()) {
            sb.append(",\"render_format\":\"")
                    .append(JsonUtil.esc(TelemetryRedaction.safeToken(renderFormat))).append('"');
        }
        if (attempt > 0) sb.append(",\"attempt\":").append(attempt);
        if (!template.isEmpty()) {
            sb.append(",\"template\":\"")
                    .append(JsonUtil.esc(TelemetryRedaction.safeToken(template))).append('"');
        }
        if (demo) sb.append(",\"demo\":true");
        sb.append('}');
        return sb.toString();
    }
}
