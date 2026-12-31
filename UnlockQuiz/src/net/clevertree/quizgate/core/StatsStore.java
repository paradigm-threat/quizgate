package net.clevertree.quizgate.core;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * Local quiz stats. Raw events/sessions are ring-buffered; per-day rollups in
 * {@code days.jsonl} persist historic asked/right/wrong/skipped within a day cap,
 * plus lock vs voluntary ({@code play}) splits for behavioral analysis (no ability gate).
 * Per-question rollups in {@code questions.jsonl} (shown/correct/wrong/skipped) survive
 * event compaction so SI can see which items struggle.
 * Paths: {@code files/stats/} (app-private). Never deleted on package replace.
 */
public final class StatsStore {
    public static final int MAX_EVENT_LINES = 1500;
    public static final long MAX_EVENT_BYTES = 512L * 1024L;
    public static final int MAX_SESSION_LINES = 400;
    public static final long MAX_SESSION_BYTES = 256L * 1024L;
    public static final int MAX_DAY_ROLLUPS = 90;
    /** Cap distinct question ids retained in the durable rollup. */
    public static final int MAX_QUESTION_ROLLUPS = 400;

    /** Scheduled Hard lock quiz (restricts until unlock). */
    public static final String SESSION_LOCK = "lock";
    /** Voluntary / practice use (widget, Parents force, icon) — seeking challenge. */
    public static final String SESSION_PLAY = "play";

    private final File dir;
    private final File eventsFile;
    private final File sessionsFile;
    private final File daysFile;
    private final File questionsFile;
    private final File questionsMarker;
    /** Last shown ask, so a skip after a first-tap miss can undo the live missed count. */
    private String openSid = "";
    private String openQid = "";
    private boolean openMissed;
    private final File contextMarker;
    private final BoundedJsonl eventsLog;
    private final BoundedJsonl sessionsLog;
    private boolean migrated;
    private boolean questionsMigrated;
    /** Local hour (0–23) when the stats day rolls; default 5 AM. */
    private int dayBarrierHour = StatsDayPolicy.DEFAULT_BARRIER_HOUR;

    public StatsStore(File dir) {
        this(dir, 32);
    }

    /**
     * @param compactEvery appends before opportunistic JSONL compaction
     *                     (slim profiles use a high value and compact on session end)
     */
    public StatsStore(File dir, int compactEvery) {
        if (!dir.exists()) dir.mkdirs();
        this.dir = dir;
        this.eventsFile = new File(dir, "events.jsonl");
        this.sessionsFile = new File(dir, "sessions.jsonl");
        this.daysFile = new File(dir, "days.jsonl");
        this.questionsFile = new File(dir, "questions.jsonl");
        this.questionsMarker = new File(dir, ".questions_v1");
        this.contextMarker = new File(dir, ".day_context_v1");
        int every = Math.max(1, compactEvery);
        this.eventsLog = new BoundedJsonl(eventsFile, MAX_EVENT_LINES, MAX_EVENT_BYTES, every);
        this.sessionsLog = new BoundedJsonl(sessionsFile, MAX_SESSION_LINES, MAX_SESSION_BYTES, every);
    }

    /** Apply admin/repo stats day barrier (hours before this count as prior day). */
    public void setDayBarrierHour(int hour) {
        this.dayBarrierHour = StatsDayPolicy.parseBarrierHour(hour);
    }

    public int getDayBarrierHour() {
        return dayBarrierHour;
    }

    public File getDir() { return dir; }
    public File getEventsFile() { return eventsFile; }
    public File getSessionsFile() { return sessionsFile; }
    public File getDaysFile() { return daysFile; }
    public File getQuestionsFile() { return questionsFile; }

    /** Normalize to {@link #SESSION_LOCK}, {@link #SESSION_PLAY}, or empty. */
    public static String normalizeSessionType(String raw) {
        if (raw == null) return "";
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (s.isEmpty()) return "";
        if (SESSION_LOCK.equals(s) || "hard".equals(s) || "scheduled".equals(s)) {
            return SESSION_LOCK;
        }
        if (SESSION_PLAY.equals(s) || "practice".equals(s) || "voluntary".equals(s)
                || "widget".equals(s)) {
            return SESSION_PLAY;
        }
        return "";
    }

    public synchronized void appendEvent(StatsEvent e) throws IOException {
        appendEvent(e, TimeZone.getDefault());
    }

    public synchronized void appendEvent(StatsEvent e, TimeZone zone) throws IOException {
        boolean counted = e.ts > 0 && isDayCountedType(e.type) && !e.demo;
        if (counted) {
            // Migrate (rebuild from existing events) before appending: otherwise the first
            // event of a fresh install is counted by the rebuild and again by the upsert.
            TimeZone z = zone == null ? TimeZone.getDefault() : zone;
            ensureMigrated(z);
            ensureQuestionsMigrated();
        }
        eventsLog.append(e.toJsonLine());
        // Demo/seed traffic (adb_/prime_) stays in events but does not inflate day cards.
        if (counted) {
            upsertDayFromEvent(e.ts, zone == null ? TimeZone.getDefault() : zone,
                    e.type, e.sessionType, e.attempt);
            upsertQuestionFromEvent(e.questionId, e.type);
            noteOpenAsk(e, zone == null ? TimeZone.getDefault() : zone);
        } else if ("consoling".equals(e.type) && !e.demo) {
            openSid = "";
            openQid = "";
            openMissed = false;
        }
    }

    /**
     * Live day cards use {@link #applyEvent}, which counts a first-tap miss immediately.
     * A later skip on that same ask must not also sit in {@code missed}.
     */
    private void noteOpenAsk(StatsEvent e, TimeZone zone) throws IOException {
        String qid = TelemetryRedaction.safeToken(e.questionId == null ? "" : e.questionId);
        String sid = e.sessionId == null ? "" : e.sessionId;
        if ("shown".equals(e.type)) {
            openSid = sid;
            openQid = qid;
            openMissed = false;
            return;
        }
        if ("wrong".equals(e.type) && e.attempt == 1 && qid.equals(openQid)) {
            openMissed = true;
            return;
        }
        if ("skipped".equals(e.type) && openMissed && qid.equals(openQid)
                && (openSid.isEmpty() || sid.equals(openSid))) {
            String key = dayKeyFor(e.ts, zone);
            Map<String, DayStats> map = loadDayRollups();
            DayStats d = map.get(key);
            if (d != null && d.missed > 0) {
                d.missed--;
                writeDayRollups(map);
            }
            openMissed = false;
            openQid = "";
            return;
        }
        if ("correct".equals(e.type) || "skipped".equals(e.type) || "abandoned".equals(e.type)) {
            openMissed = false;
            openQid = "";
        }
    }

    /** ADB/dev/seed triggers — kept in raw logs, excluded from day rollups. */
    public static boolean isDemoTrigger(String trigger) {
        if (trigger == null || trigger.isEmpty()) return false;
        return trigger.startsWith("adb_") || trigger.startsWith("prime_")
                || "debug".equals(trigger) || "seed".equals(trigger);
    }

    public synchronized void appendSession(QuizSession session) throws IOException {
        boolean demo = isDemoTrigger(session.getTrigger());
        String sessionType = inferSessionTypeFromTrigger(session.getTrigger());
        String line = "{\"session_id\":\"" + JsonUtil.esc(session.getSessionId()) + "\""
                + ",\"trigger\":\"" + JsonUtil.esc(TelemetryRedaction.safeToken(session.getTrigger())) + "\""
                + ",\"session_type\":\"" + JsonUtil.esc(sessionType) + "\""
                + ",\"started_at\":" + session.getStartedAt()
                + ",\"ended_at\":" + session.getEndedAt()
                + ",\"outcome\":\"" + JsonUtil.esc(session.getOutcome().name().toLowerCase(Locale.ROOT)) + "\""
                + ",\"wrong_count\":" + session.getMissStreak()
                + ",\"questions_shown\":" + toJsonArray(session.getQuestionsShown())
                + ",\"duration_ms\":" + session.durationMs()
                + (demo ? ",\"demo\":true" : "")
                + "}";
        sessionsLog.append(line);
    }

    /**
     * Map launch trigger → lock vs play. {@code play} / widget are voluntary;
     * scheduled / wake / interval (and unknown) are lock.
     */
    public static String inferSessionTypeFromTrigger(String trigger) {
        if (trigger == null || trigger.isEmpty()) return SESSION_LOCK;
        String t = trigger.trim().toLowerCase(Locale.ROOT);
        if (SESSION_PLAY.equals(t) || "widget".equals(t)) return SESSION_PLAY;
        return SESSION_LOCK;
    }

    public synchronized void compact() throws IOException {
        eventsLog.compact();
        sessionsLog.compact();
        pruneDayRollups(MAX_DAY_ROLLUPS);
    }

    public synchronized long approximateSizeBytes() {
        return sizeOf(eventsFile) + sizeOf(sessionsFile) + sizeOf(daysFile) + sizeOf(questionsFile);
    }

    public Aggregates aggregates() throws IOException {
        Aggregates a = new Aggregates();
        if (sessionsFile.exists()) {
            try (BufferedReader br = new BufferedReader(new FileReader(sessionsFile))) {
                String line;
                while ((line = br.readLine()) != null) {
                    a.sessions++;
                    if (line.contains("\"outcome\":\"correct\"")) a.correct++;
                    else if (line.contains("\"outcome\":\"bypass\"")) a.bypass++;
                    else if (line.contains("\"outcome\":\"consoling_unlock\"")) a.consoling++;
                }
            }
        }
        ensureQuestionsMigrated();
        for (Map.Entry<String, QuestionStats> e : loadQuestionRollups().entrySet()) {
            QuestionStats q = e.getValue();
            a.perQuestion.put(e.getKey(), new int[]{q.correct, q.wrong, q.shown, q.skipped});
        }
        return a;
    }

    /** All-time per-question rollups (durable across event compaction). */
    public synchronized List<QuestionEntry> allQuestionStats() throws IOException {
        ensureQuestionsMigrated();
        Map<String, QuestionStats> map = loadQuestionRollups();
        List<QuestionEntry> out = new ArrayList<>();
        for (Map.Entry<String, QuestionStats> e : map.entrySet()) {
            out.add(new QuestionEntry(e.getKey(), copyQuestion(e.getValue())));
        }
        out.sort((a, b) -> {
            int ta = a.stats.wrong + a.stats.skipped;
            int tb = b.stats.wrong + b.stats.skipped;
            if (ta != tb) return Integer.compare(tb, ta);
            return a.questionId.compareTo(b.questionId);
        });
        return out;
    }

    /**
     * Per-question counts for one stats day, derived from the events ring buffer.
     * Used for day-batch upload ({@code by_question}).
     */
    public synchronized Map<String, QuestionStats> questionStatsForDay(String dayKey, TimeZone zone)
            throws IOException {
        String day = canonicalDayKey(dayKey);
        Map<String, QuestionStats> out = new HashMap<>();
        if (day.isEmpty() || !eventsFile.exists()) return out;
        TimeZone z = zone == null ? TimeZone.getDefault() : zone;
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!isDayCountedType(type)) continue;
                String qid = JsonUtil.extract(line, "question_id");
                if (qid.isEmpty()) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts < 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                applyQuestionEvent(out.computeIfAbsent(qid, k -> new QuestionStats()), type);
            }
        }
        return out;
    }

    /**
     * Per-{@code curriculum_id} counts for one stats day ({@code by_curriculum} day-batch).
     * Events without a pack id are omitted so curation does not invent a pack.
     */
    public synchronized Map<String, QuestionStats> curriculumStatsForDay(String dayKey, TimeZone zone)
            throws IOException {
        String day = canonicalDayKey(dayKey);
        Map<String, QuestionStats> out = new HashMap<>();
        if (day.isEmpty() || !eventsFile.exists()) return out;
        TimeZone z = zone == null ? TimeZone.getDefault() : zone;
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!isDayCountedType(type)) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts < 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                String pack = TelemetryRedaction.safeToken(JsonUtil.extract(line, "curriculum_id"));
                if (pack.isEmpty()) continue;
                applyQuestionEvent(out.computeIfAbsent(pack, k -> new QuestionStats()), type);
            }
        }
        return out;
    }

    /**
     * Per-{@code render_format} counts for one stats day ({@code by_format} day-batch).
     * Unknown / empty format → {@code unknown}. Caps at a few known keys.
     */
    public synchronized Map<String, QuestionStats> formatStatsForDay(String dayKey, TimeZone zone)
            throws IOException {
        String day = canonicalDayKey(dayKey);
        Map<String, QuestionStats> out = new HashMap<>();
        if (day.isEmpty() || !eventsFile.exists()) return out;
        TimeZone z = zone == null ? TimeZone.getDefault() : zone;
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!isDayCountedType(type)) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts < 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                String fmt = TelemetryRedaction.safeToken(JsonUtil.extract(line, "render_format"));
                if (fmt.isEmpty()) fmt = "unknown";
                if (!isKnownRenderFormat(fmt)) fmt = "unknown";
                applyQuestionEvent(out.computeIfAbsent(fmt, k -> new QuestionStats()), type);
            }
        }
        return out;
    }

    private static boolean isKnownRenderFormat(String fmt) {
        return "equation".equals(fmt) || "true_false".equals(fmt) || "choice".equals(fmt);
    }

    /**
     * Build today/by_question/by_format/by_curriculum/by_template/latency for one stats day
     * from a single pass over {@code events.jsonl} (demo events excluded), using the same
     * counting rules as {@link #applyEvent}. Use this for day-batch upload so every section
     * shares one denominator.
     */
    public synchronized DaySnapshot daySnapshot(String dayKey, TimeZone zone) throws IOException {
        return daySnapshot(dayKey, zone, false);
    }

    /**
     * Same as {@link #daySnapshot(String, TimeZone)}. With {@code inferAttempts}, events that
     * predate the {@code attempt} field (every day before the per-question counters shipped)
     * get an attempt reconstructed from event order per {@code session_id + question_id}, the
     * same rule {@code QuizActivity.logPresented} applies live: the n-th wrong tap is attempt n,
     * the correct tap is attempt (wrongs so far + 1), and a correct tap resets the count. Without
     * this a legacy day uploads {@code first_try = missed = 0} and level-up falls back to the
     * tap-based accuracy (a hard ask with many wrong taps tanks the score).
     */
    public synchronized DaySnapshot daySnapshot(String dayKey, TimeZone zone, boolean inferAttempts)
            throws IOException {
        return daySnapshot(dayKey, zone, inferAttempts, false);
    }

    /**
     * @param closeOpenAsks when true (closed days), a shown ask with no
     *        {@code correct}/{@code skipped}/{@code abandoned} is counted as abandoned.
     *        Today leaves that ask in {@code stillOpen} so an in-progress quiz is not closed early.
     */
    public synchronized DaySnapshot daySnapshot(String dayKey, TimeZone zone, boolean inferAttempts,
                                                boolean closeOpenAsks)
            throws IOException {
        DaySnapshot snap = new DaySnapshot();
        Map<String, Integer> wrongSoFar = new HashMap<>();
        String day = canonicalDayKey(dayKey);
        if (day.isEmpty() || !eventsFile.exists()) return snap;
        TimeZone z = zone == null ? TimeZone.getDefault() : zone;
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!isDayCountedType(type)) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts <= 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                int attempt = attemptOf(line);
                String qid = TelemetryRedaction.safeToken(JsonUtil.extract(line, "question_id"));
                if (inferAttempts && attempt == 0 && !qid.isEmpty()
                        && ("wrong".equals(type) || "correct".equals(type))) {
                    String key = JsonUtil.extract(line, "session_id") + "|" + qid;
                    int prior = wrongSoFar.getOrDefault(key, 0);
                    if ("wrong".equals(type)) {
                        attempt = prior + 1;
                        wrongSoFar.put(key, attempt);
                    } else {
                        attempt = prior + 1;
                        wrongSoFar.remove(key);
                    }
                }
                applyEvent(snap.today, type, JsonUtil.extract(line, "session_type"), attempt);
                if (!qid.isEmpty()) {
                    applyQuestionEvent(snap.byQuestion.computeIfAbsent(qid, k -> new QuestionStats()),
                            type, attempt);
                }
                String fmt = TelemetryRedaction.safeToken(JsonUtil.extract(line, "render_format"));
                if (fmt.isEmpty() || !isKnownRenderFormat(fmt)) fmt = "unknown";
                applyQuestionEvent(snap.byFormat.computeIfAbsent(fmt, k -> new QuestionStats()),
                        type, attempt);
                String pack = TelemetryRedaction.safeToken(JsonUtil.extract(line, "curriculum_id"));
                if (!pack.isEmpty()) {
                    applyQuestionEvent(snap.byCurriculum.computeIfAbsent(pack, k -> new QuestionStats()),
                            type, attempt);
                }
                String template = TelemetryRedaction.safeToken(JsonUtil.extract(line, "template"));
                if (!template.isEmpty()) {
                    applyQuestionEvent(snap.byTemplate.computeIfAbsent(template, k -> new QuestionStats()),
                            type, attempt);
                }
                if ("correct".equals(type) || "wrong".equals(type)) {
                    long latency = JsonUtil.extractLong(line, "latency_ms");
                    if (latency >= 0) {
                        snap.latency.n++;
                        if (latency < TimeEarnPolicy.FAST_THRESHOLD_MS) snap.latency.fastLt3s++;
                        else if (latency <= TimeEarnPolicy.THINKING_THRESHOLD_MS) snap.latency.mid3To10s++;
                        else snap.latency.slowGe10s++;
                    }
                }
            }
        }
        reconcileAskOutcomes(snap, day, z, inferAttempts, closeOpenAsks);
        return snap;
    }

    /**
     * One shown ask gets one terminal outcome. A later {@code shown} in the same
     * session closes the previous ask as abandoned (digit-pad advance after a miss).
     * {@code skipped} wins over a prior first-tap miss so {@code missed} and
     * {@code skipped} stay mutually exclusive. Legacy days with no terminal event
     * are closed the same way when {@code closeOpenAsks} is true.
     */
    private void reconcileAskOutcomes(DaySnapshot snap, String day, TimeZone z,
                                      boolean inferAttempts, boolean closeOpenAsks)
            throws IOException {
        List<AskTrack> asks = new ArrayList<>();
        Map<String, AskTrack> openBySession = new HashMap<>();
        Map<String, Integer> wrongSoFar = new HashMap<>();
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!isDayCountedType(type) && !"consoling".equals(type)) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts <= 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                String sid = JsonUtil.extract(line, "session_id");
                if (sid == null) sid = "";
                String qid = TelemetryRedaction.safeToken(JsonUtil.extract(line, "question_id"));
                if ("shown".equals(type)) {
                    AskTrack prev = openBySession.remove(sid);
                    if (prev != null && prev.terminal == null) prev.terminal = "abandoned";
                    AskTrack rec = new AskTrack();
                    rec.sid = sid;
                    rec.qid = qid;
                    rec.fmt = formatKey(JsonUtil.extract(line, "render_format"));
                    rec.pack = TelemetryRedaction.safeToken(JsonUtil.extract(line, "curriculum_id"));
                    rec.template = TelemetryRedaction.safeToken(JsonUtil.extract(line, "template"));
                    asks.add(rec);
                    openBySession.put(sid, rec);
                    continue;
                }
                if ("consoling".equals(type)) {
                    AskTrack rec = openBySession.get(sid);
                    if (rec != null && rec.terminal == null) rec.terminal = "abandoned";
                    openBySession.remove(sid);
                    continue;
                }
                AskTrack rec = openBySession.get(sid);
                if (rec == null && !qid.isEmpty()) {
                    for (int i = asks.size() - 1; i >= 0; i--) {
                        AskTrack cand = asks.get(i);
                        if (sid.equals(cand.sid) && qid.equals(cand.qid) && cand.terminal == null) {
                            rec = cand;
                            break;
                        }
                    }
                }
                if (rec == null) continue;
                int attempt = attemptOf(line);
                if (inferAttempts && attempt == 0 && !rec.qid.isEmpty()
                        && ("wrong".equals(type) || "correct".equals(type))) {
                    String key = sid + "|" + rec.qid;
                    int prior = wrongSoFar.getOrDefault(key, 0);
                    attempt = prior + 1;
                    if ("wrong".equals(type)) wrongSoFar.put(key, attempt);
                    else wrongSoFar.remove(key);
                }
                if ("wrong".equals(type)) {
                    rec.wrong++;
                    if (attempt == 1) rec.firstWrong = true;
                } else if ("correct".equals(type)) {
                    rec.terminal = "solved";
                    if (attempt == 1) rec.firstCorrect = true;
                    openBySession.remove(sid);
                } else if ("skipped".equals(type)) {
                    rec.terminal = "skipped";
                    openBySession.remove(sid);
                } else if ("abandoned".equals(type)) {
                    rec.terminal = "abandoned";
                    openBySession.remove(sid);
                }
            }
        }
        for (AskTrack rec : asks) {
            if (rec.terminal == null) {
                rec.terminal = closeOpenAsks ? "abandoned" : "still_open";
            }
        }
        snap.today.firstTry = 0;
        snap.today.missed = 0;
        snap.today.abandoned = 0;
        snap.today.stillOpen = 0;
        clearOutcomeCounters(snap.byQuestion);
        clearOutcomeCounters(snap.byFormat);
        clearOutcomeCounters(snap.byCurriculum);
        clearOutcomeCounters(snap.byTemplate);
        for (AskTrack rec : asks) {
            boolean skipped = "skipped".equals(rec.terminal);
            if (!skipped && rec.firstCorrect) snap.today.firstTry++;
            else if (!skipped && rec.firstWrong) snap.today.missed++;
            if ("abandoned".equals(rec.terminal)) snap.today.abandoned++;
            if ("still_open".equals(rec.terminal)) snap.today.stillOpen++;
            bumpOutcome(snap.byQuestion, rec.qid, rec, skipped);
            bumpOutcome(snap.byFormat, rec.fmt, rec, skipped);
            bumpOutcome(snap.byCurriculum, rec.pack, rec, skipped);
            bumpOutcome(snap.byTemplate, rec.template, rec, skipped);
        }
    }

    private static String formatKey(String fmt) {
        String f = TelemetryRedaction.safeToken(fmt);
        if (f.isEmpty() || !isKnownRenderFormat(f)) return "unknown";
        return f;
    }

    private static void clearOutcomeCounters(Map<String, QuestionStats> map) {
        for (QuestionStats q : map.values()) {
            q.firstTry = 0;
            q.missed = 0;
            q.abandoned = 0;
        }
    }

    private static void bumpOutcome(Map<String, QuestionStats> map, String key, AskTrack rec,
                                    boolean skipped) {
        if (key == null || key.isEmpty()) return;
        QuestionStats q = map.get(key);
        if (q == null) return;
        if (!skipped && rec.firstCorrect) q.firstTry++;
        else if (!skipped && rec.firstWrong) q.missed++;
        if ("abandoned".equals(rec.terminal)) q.abandoned++;
    }

    private static final class AskTrack {
        String sid = "";
        String qid = "";
        String fmt = "";
        String pack = "";
        String template = "";
        int wrong;
        boolean firstWrong;
        boolean firstCorrect;
        String terminal;
    }

    /**
     * Privacy-safe latency bands for correct/wrong events on one stats day
     * (TimeEarn thresholds: &lt;3s / 3–10s / ≥10s). Skips ignored.
     */
    public synchronized LatencyBands latencyBandsForDay(String dayKey, TimeZone zone)
            throws IOException {
        String day = canonicalDayKey(dayKey);
        LatencyBands out = new LatencyBands();
        if (day.isEmpty() || !eventsFile.exists()) return out;
        TimeZone z = zone == null ? TimeZone.getDefault() : zone;
        try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.contains("\"demo\":true")) continue;
                String type = JsonUtil.extract(line, "type");
                if (!"correct".equals(type) && !"wrong".equals(type)) continue;
                long ts = JsonUtil.extractLong(line, "ts");
                if (ts < 0) continue;
                if (!day.equals(dayKeyFor(ts, z))) continue;
                long latency = JsonUtil.extractLong(line, "latency_ms");
                if (latency < 0) continue;
                out.n++;
                if (latency < TimeEarnPolicy.FAST_THRESHOLD_MS) out.fastLt3s++;
                else if (latency <= TimeEarnPolicy.THINKING_THRESHOLD_MS) out.mid3To10s++;
                else out.slowGe10s++;
            }
        }
        return out;
    }

    public DayStats dayStats(long nowMs, TimeZone zone) throws IOException {
        ensureMigrated(zone);
        String today = dayKeyFor(nowMs, zone);
        Map<String, DayStats> rollups = loadDayRollups();
        DayStats d = rollups.get(today);
        if (d == null) d = new DayStats();
        else d = copyDay(d);
        return d;
    }

    public List<DayEntry> allDayStats(TimeZone zone) throws IOException {
        ensureMigrated(zone);
        Map<String, DayStats> byDay = loadDayRollups();
        List<String> order = new ArrayList<>(byDay.keySet());
        order.sort((a, b) -> compareDayKeys(b, a));
        List<DayEntry> out = new ArrayList<>();
        for (String key : order) out.add(new DayEntry(key, byDay.get(key)));
        return out;
    }

    private static boolean isDayCountedType(String type) {
        return "shown".equals(type) || "correct".equals(type)
                || "wrong".equals(type) || "skipped".equals(type)
                || "abandoned".equals(type);
    }

    private void upsertQuestionFromEvent(String questionId, String type) throws IOException {
        String qid = TelemetryRedaction.safeToken(questionId == null ? "" : questionId);
        if (qid.isEmpty()) return;
        ensureQuestionsMigrated();
        Map<String, QuestionStats> map = loadQuestionRollups();
        QuestionStats q = map.computeIfAbsent(qid, k -> new QuestionStats());
        applyQuestionEvent(q, type);
        writeQuestionRollups(map);
    }

    private void ensureQuestionsMigrated() throws IOException {
        if (questionsMigrated) return;
        questionsMigrated = true;
        if (questionsMarker.exists() && questionsFile.exists()) return;
        Map<String, QuestionStats> map = new HashMap<>();
        if (eventsFile.exists()) {
            try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
                String line;
                while ((line = br.readLine()) != null) {
                    if (line.contains("\"demo\":true")) continue;
                    String type = JsonUtil.extract(line, "type");
                    if (!isDayCountedType(type)) continue;
                    String qid = JsonUtil.extract(line, "question_id");
                    if (qid.isEmpty()) continue;
                    applyQuestionEvent(map.computeIfAbsent(qid, k -> new QuestionStats()), type);
                }
            }
        }
        writeQuestionRollups(map);
        FileWriter mw = new FileWriter(questionsMarker, false);
        try {
            mw.write("1\n");
        } finally {
            mw.close();
        }
    }

    private Map<String, QuestionStats> loadQuestionRollups() throws IOException {
        Map<String, QuestionStats> map = new HashMap<>();
        if (!questionsFile.exists()) return map;
        try (BufferedReader br = new BufferedReader(new FileReader(questionsFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                String id = JsonUtil.extract(line, "id");
                if (id.isEmpty()) id = JsonUtil.extract(line, "question_id");
                if (id.isEmpty()) continue;
                QuestionStats q = map.get(id);
                if (q == null) q = new QuestionStats();
                q.shown = Math.max(q.shown, (int) Math.max(0, JsonUtil.extractLong(line, "shown")));
                q.correct = Math.max(q.correct, (int) Math.max(0, JsonUtil.extractLong(line, "correct")));
                q.wrong = Math.max(q.wrong, (int) Math.max(0, JsonUtil.extractLong(line, "wrong")));
                q.skipped = Math.max(q.skipped, (int) Math.max(0, JsonUtil.extractLong(line, "skipped")));
                map.put(id, q);
            }
        }
        return map;
    }

    private void writeQuestionRollups(Map<String, QuestionStats> map) throws IOException {
        List<Map.Entry<String, QuestionStats>> entries = new ArrayList<>(map.entrySet());
        entries.sort((a, b) -> {
            int ta = a.getValue().wrong + a.getValue().skipped;
            int tb = b.getValue().wrong + b.getValue().skipped;
            if (ta != tb) return Integer.compare(tb, ta);
            int ua = a.getValue().shown;
            int ub = b.getValue().shown;
            if (ua != ub) return Integer.compare(ub, ua);
            return a.getKey().compareTo(b.getKey());
        });
        if (entries.size() > MAX_QUESTION_ROLLUPS) {
            entries = new ArrayList<>(entries.subList(0, MAX_QUESTION_ROLLUPS));
        }
        File tmp = new File(questionsFile.getAbsolutePath() + ".tmp");
        FileWriter fw = new FileWriter(tmp, false);
        try {
            for (Map.Entry<String, QuestionStats> e : entries) {
                QuestionStats q = e.getValue();
                fw.write("{\"id\":\"");
                fw.write(JsonUtil.esc(e.getKey()));
                fw.write("\",\"shown\":");
                fw.write(Integer.toString(q.shown));
                fw.write(",\"correct\":");
                fw.write(Integer.toString(q.correct));
                fw.write(",\"wrong\":");
                fw.write(Integer.toString(q.wrong));
                fw.write(",\"skipped\":");
                fw.write(Integer.toString(q.skipped));
                fw.write("}\n");
            }
        } finally {
            fw.close();
        }
        if (!tmp.renameTo(questionsFile)) {
            try (FileReader fr = new FileReader(tmp); FileWriter out = new FileWriter(questionsFile, false)) {
                char[] buf = new char[4096];
                int n;
                while ((n = fr.read(buf)) >= 0) out.write(buf, 0, n);
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static void applyQuestionEvent(QuestionStats q, String type, int attempt) {
        applyQuestionEvent(q, type);
        if (attempt == 1) {
            if ("correct".equals(type)) q.firstTry++;
            else if ("wrong".equals(type)) q.missed++;
        }
    }

    private static void applyQuestionEvent(QuestionStats q, String type) {
        if ("shown".equals(type)) q.shown++;
        else if ("correct".equals(type)) q.correct++;
        else if ("wrong".equals(type)) q.wrong++;
        else if ("skipped".equals(type)) q.skipped++;
        else if ("abandoned".equals(type)) q.abandoned++;
    }

    private static QuestionStats copyQuestion(QuestionStats src) {
        QuestionStats q = new QuestionStats();
        q.shown = src.shown;
        q.correct = src.correct;
        q.wrong = src.wrong;
        q.skipped = src.skipped;
        q.firstTry = src.firstTry;
        q.missed = src.missed;
        q.abandoned = src.abandoned;
        return q;
    }

    private void upsertDayFromEvent(long ts, TimeZone zone, String type, String sessionType,
                                    int attempt) throws IOException {
        ensureMigrated(zone);
        String key = dayKeyFor(ts, zone);
        Map<String, DayStats> map = loadDayRollups();
        DayStats d = map.get(key);
        if (d == null) {
            d = new DayStats();
            map.put(key, d);
        }
        applyEvent(d, type, sessionType, attempt);
        writeDayRollups(map);
    }

    private void ensureMigrated(TimeZone zone) throws IOException {
        if (migrated) return;
        migrated = true;
        if (!daysFile.exists()) {
            rebuildDaysFromEvents(zone);
            touchContextMarker();
            return;
        }
        // Existing days.jsonl keeps totals; lock/play splits fill in from new events only
        // (do not rebuild from pruned events — that would drop historic rollups).
        if (!contextMarker.exists()) touchContextMarker();
    }

    private void rebuildDaysFromEvents(TimeZone zone) throws IOException {
        Map<String, DayStats> map = new HashMap<>();
        if (eventsFile.exists()) {
            try (BufferedReader br = new BufferedReader(new FileReader(eventsFile))) {
                String line;
                while ((line = br.readLine()) != null) {
                    if (line.contains("\"demo\":true")) continue;
                    long ts = JsonUtil.extractLong(line, "ts");
                    if (ts <= 0) continue;
                    String type = JsonUtil.extract(line, "type");
                    if (!isDayCountedType(type)) continue;
                    String key = dayKeyFor(ts, zone);
                    DayStats d = map.computeIfAbsent(key, k -> new DayStats());
                    applyEvent(d, type, JsonUtil.extract(line, "session_type"), attemptOf(line));
                }
            }
        }
        writeDayRollups(map);
    }

    private void touchContextMarker() throws IOException {
        FileWriter fw = new FileWriter(contextMarker, false);
        fw.write("v1\n");
        fw.close();
    }

    private Map<String, DayStats> loadDayRollups() throws IOException {
        Map<String, DayStats> map = new HashMap<>();
        if (!daysFile.exists()) return map;
        try (BufferedReader br = new BufferedReader(new FileReader(daysFile))) {
            String line;
            while ((line = br.readLine()) != null) {
                String day = canonicalDayKey(JsonUtil.extract(line, "day"));
                if (day.isEmpty()) continue;
                DayStats d = map.get(day);
                if (d == null) d = new DayStats();
                // Prefer higher totals when merging legacy unpadded + padded keys.
                d.questionsAsked = Math.max(d.questionsAsked,
                        (int) Math.max(0, JsonUtil.extractLong(line, "asked")));
                d.answeredRight = Math.max(d.answeredRight,
                        (int) Math.max(0, JsonUtil.extractLong(line, "right")));
                d.answeredWrong = Math.max(d.answeredWrong,
                        (int) Math.max(0, JsonUtil.extractLong(line, "wrong")));
                d.skipped = Math.max(d.skipped,
                        (int) Math.max(0, JsonUtil.extractLong(line, "skipped")));
                d.askedLock = Math.max(d.askedLock,
                        (int) Math.max(0, JsonUtil.extractLong(line, "asked_lock")));
                d.rightLock = Math.max(d.rightLock,
                        (int) Math.max(0, JsonUtil.extractLong(line, "right_lock")));
                d.wrongLock = Math.max(d.wrongLock,
                        (int) Math.max(0, JsonUtil.extractLong(line, "wrong_lock")));
                d.skippedLock = Math.max(d.skippedLock,
                        (int) Math.max(0, JsonUtil.extractLong(line, "skipped_lock")));
                d.askedPlay = Math.max(d.askedPlay,
                        (int) Math.max(0, JsonUtil.extractLong(line, "asked_play")));
                d.rightPlay = Math.max(d.rightPlay,
                        (int) Math.max(0, JsonUtil.extractLong(line, "right_play")));
                d.wrongPlay = Math.max(d.wrongPlay,
                        (int) Math.max(0, JsonUtil.extractLong(line, "wrong_play")));
                d.skippedPlay = Math.max(d.skippedPlay,
                        (int) Math.max(0, JsonUtil.extractLong(line, "skipped_play")));
                d.firstTry = Math.max(d.firstTry,
                        (int) Math.max(0, JsonUtil.extractLong(line, "first_try")));
                d.missed = Math.max(d.missed,
                        (int) Math.max(0, JsonUtil.extractLong(line, "missed")));
                d.abandoned = Math.max(d.abandoned,
                        (int) Math.max(0, JsonUtil.extractLong(line, "abandoned")));
                map.put(day, d);
            }
        }
        return map;
    }

    private void writeDayRollups(Map<String, DayStats> map) throws IOException {
        List<String> keys = new ArrayList<>(map.keySet());
        keys.sort(StatsStore::compareDayKeys);
        if (keys.size() > MAX_DAY_ROLLUPS) {
            keys = new ArrayList<>(keys.subList(keys.size() - MAX_DAY_ROLLUPS, keys.size()));
        }
        File tmp = new File(daysFile.getAbsolutePath() + ".tmp");
        FileWriter fw = new FileWriter(tmp, false);
        try {
            for (String key : keys) {
                DayStats d = map.get(key);
                if (d == null) continue;
                fw.write("{\"day\":\"");
                fw.write(JsonUtil.esc(key));
                fw.write("\",\"asked\":");
                fw.write(Integer.toString(d.questionsAsked));
                fw.write(",\"right\":");
                fw.write(Integer.toString(d.answeredRight));
                fw.write(",\"wrong\":");
                fw.write(Integer.toString(d.answeredWrong));
                fw.write(",\"skipped\":");
                fw.write(Integer.toString(d.skipped));
                fw.write(",\"asked_lock\":");
                fw.write(Integer.toString(d.askedLock));
                fw.write(",\"right_lock\":");
                fw.write(Integer.toString(d.rightLock));
                fw.write(",\"wrong_lock\":");
                fw.write(Integer.toString(d.wrongLock));
                fw.write(",\"skipped_lock\":");
                fw.write(Integer.toString(d.skippedLock));
                fw.write(",\"asked_play\":");
                fw.write(Integer.toString(d.askedPlay));
                fw.write(",\"right_play\":");
                fw.write(Integer.toString(d.rightPlay));
                fw.write(",\"wrong_play\":");
                fw.write(Integer.toString(d.wrongPlay));
                fw.write(",\"skipped_play\":");
                fw.write(Integer.toString(d.skippedPlay));
                fw.write(",\"first_try\":");
                fw.write(Integer.toString(d.firstTry));
                fw.write(",\"missed\":");
                fw.write(Integer.toString(d.missed));
                fw.write(",\"abandoned\":");
                fw.write(Integer.toString(d.abandoned));
                fw.write("}\n");
            }
        } finally {
            fw.close();
        }
        if (!tmp.renameTo(daysFile)) {
            try (FileReader fr = new FileReader(tmp); FileWriter out = new FileWriter(daysFile, false)) {
                char[] buf = new char[4096];
                int n;
                while ((n = fr.read(buf)) >= 0) out.write(buf, 0, n);
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private void pruneDayRollups(int maxDays) throws IOException {
        Map<String, DayStats> map = loadDayRollups();
        if (map.size() <= maxDays) return;
        writeDayRollups(map);
    }

    private static DayStats copyDay(DayStats src) {
        DayStats d = new DayStats();
        d.questionsAsked = src.questionsAsked;
        d.answeredRight = src.answeredRight;
        d.answeredWrong = src.answeredWrong;
        d.skipped = src.skipped;
        d.askedLock = src.askedLock;
        d.rightLock = src.rightLock;
        d.wrongLock = src.wrongLock;
        d.skippedLock = src.skippedLock;
        d.askedPlay = src.askedPlay;
        d.rightPlay = src.rightPlay;
        d.wrongPlay = src.wrongPlay;
        d.skippedPlay = src.skippedPlay;
        d.firstTry = src.firstTry;
        d.missed = src.missed;
        d.abandoned = src.abandoned;
        d.stillOpen = src.stillOpen;
        return d;
    }

    private static int attemptOf(String line) {
        return (int) Math.max(0, JsonUtil.extractLong(line, "attempt"));
    }

    private static void applyEvent(DayStats d, String type, String sessionType, int attempt) {
        String ctx = normalizeSessionType(sessionType);
        if (attempt == 1) {
            if ("correct".equals(type)) d.firstTry++;
            else if ("wrong".equals(type)) d.missed++;
        }
        if ("shown".equals(type)) {
            d.questionsAsked++;
            if (SESSION_LOCK.equals(ctx)) d.askedLock++;
            else if (SESSION_PLAY.equals(ctx)) d.askedPlay++;
        } else if ("correct".equals(type)) {
            d.answeredRight++;
            if (SESSION_LOCK.equals(ctx)) d.rightLock++;
            else if (SESSION_PLAY.equals(ctx)) d.rightPlay++;
        } else if ("wrong".equals(type)) {
            d.answeredWrong++;
            if (SESSION_LOCK.equals(ctx)) d.wrongLock++;
            else if (SESSION_PLAY.equals(ctx)) d.wrongPlay++;
        } else if ("skipped".equals(type)) {
            d.skipped++;
            if (SESSION_LOCK.equals(ctx)) d.skippedLock++;
            else if (SESSION_PLAY.equals(ctx)) d.skippedPlay++;
        } else if ("abandoned".equals(type)) {
            d.abandoned++;
        }
    }

    static int compareDayKeys(String a, String b) {
        String[] pa = a.split("-");
        String[] pb = b.split("-");
        for (int i = 0; i < 3; i++) {
            int ia = Integer.parseInt(pa[i]);
            int ib = Integer.parseInt(pb[i]);
            if (ia != ib) return Integer.compare(ia, ib);
        }
        return 0;
    }

    public static final class DayEntry {
        public final String dayKey;
        public final DayStats stats;
        public DayEntry(String dayKey, DayStats stats) {
            this.dayKey = dayKey;
            this.stats = stats;
        }
    }

    private String dayKeyFor(long whenMs, TimeZone zone) {
        return dayKey(whenMs, zone, dayBarrierHour);
    }

    /** Stats day key using {@link StatsDayPolicy#DEFAULT_BARRIER_HOUR}. */
    public static String dayKey(long whenMs, TimeZone zone) {
        return dayKey(whenMs, zone, StatsDayPolicy.DEFAULT_BARRIER_HOUR);
    }

    /** Stats day key with an explicit barrier hour (0 = midnight calendar day). */
    public static String dayKey(long whenMs, TimeZone zone, int barrierHour) {
        return StatsDayPolicy.dayKey(whenMs, zone, barrierHour);
    }

    /** Normalize {@code YYYY-M-D} / {@code YYYY-MM-DD} to zero-padded Intake day keys. */
    public static String canonicalDayKey(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        String[] p = s.split("-");
        if (p.length != 3) return s;
        try {
            int y = Integer.parseInt(p[0]);
            int m = Integer.parseInt(p[1]);
            int d = Integer.parseInt(p[2]);
            if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return s;
            return String.format(Locale.US, "%04d-%02d-%02d", y, m, d);
        } catch (NumberFormatException e) {
            return s;
        }
    }

    public static final class Aggregates {
        public int sessions;
        public int correct;
        public int bypass;
        public int consoling;
        /**
         * Per question id → {@code [correct, wrong, shown, skipped]}.
         * Legacy callers used index 0/1 as correct/wrong; shown/skipped appended.
         */
        public final Map<String, int[]> perQuestion = new HashMap<>();
        public double bypassRate() {
            return sessions == 0 ? 0 : (double) bypass / sessions;
        }
    }

    public static final class QuestionStats {
        public int shown;
        public int correct;
        public int wrong;
        public int skipped;
        /** Asks solved on the first tap (day maps only; 0 when events lack {@code attempt}). */
        public int firstTry;
        /** Asks that took at least one wrong tap (day maps only). */
        public int missed;
        /** Asks left without a solve or skip (consoling, pad advance, stale pending). Screen-off keeps the hold. */
        public int abandoned;
    }

    /**
     * One consistent view of a stats day built from a single events pass, so
     * {@code today}, {@code by_format}, {@code by_curriculum}, {@code by_template},
     * and {@code by_question} always add up to the same {@code asked}.
     */
    public static final class DaySnapshot {
        public final DayStats today = new DayStats();
        public final Map<String, QuestionStats> byQuestion = new HashMap<>();
        public final Map<String, QuestionStats> byFormat = new HashMap<>();
        public final Map<String, QuestionStats> byCurriculum = new HashMap<>();
        public final Map<String, QuestionStats> byTemplate = new HashMap<>();
        public final LatencyBands latency = new LatencyBands();

        public boolean hasEvents() {
            return today.questionsAsked + today.answeredRight + today.answeredWrong
                    + today.skipped + today.abandoned > 0;
        }
    }

    /** Day-batch latency histogram (correct+wrong only; no raw ms). */
    public static final class LatencyBands {
        public int fastLt3s;
        public int mid3To10s;
        public int slowGe10s;
        public int n;
    }

    public static final class QuestionEntry {
        public final String questionId;
        public final QuestionStats stats;
        public QuestionEntry(String questionId, QuestionStats stats) {
            this.questionId = questionId;
            this.stats = stats;
        }
    }

    public static final class DayStats {
        public int questionsAsked;
        public int answeredRight;
        public int answeredWrong;
        public int skipped;
        /** Asked during scheduled lock. */
        public int askedLock;
        public int rightLock;
        public int wrongLock;
        public int skippedLock;
        /** Asked during voluntary / practice play. */
        public int askedPlay;
        public int rightPlay;
        public int wrongPlay;
        public int skippedPlay;
        /** Questions solved on the first tap (0 for days recorded before {@code attempt}). */
        public int firstTry;
        /** Questions that needed at least one retry / were missed (0 for legacy days). */
        public int missed;
        /** Shown asks that ended with no solve and no skip. */
        public int abandoned;
        /** Shown asks still waiting for an outcome (today's in-progress ask). */
        public int stillOpen;

        /** True when this day carries per-question first-try counters. */
        public boolean hasQuestionCounters() { return firstTry + missed > 0; }

        public int answeredTotal() { return answeredRight + answeredWrong; }
        public double successRate() {
            int n = answeredTotal();
            return n == 0 ? 0 : (double) answeredRight / n;
        }
        public Level level() {
            if (questionsAsked == 0 && answeredTotal() == 0) return Level.READY;
            if (answeredTotal() == 0) return Level.READY;
            double r = successRate();
            if (r >= 0.75) return Level.GREAT;
            if (r >= 0.45) return Level.GOOD;
            return Level.KEEP_TRYING;
        }

        /** True when any lock/play split was recorded. */
        public boolean hasContextSplit() {
            return askedLock + askedPlay + rightLock + rightPlay
                    + wrongLock + wrongPlay + skippedLock + skippedPlay > 0;
        }
    }

    public enum Level { READY, GREAT, GOOD, KEEP_TRYING }

    private static String toJsonArray(List<String> ids) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < ids.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(JsonUtil.esc(TelemetryRedaction.safeToken(ids.get(i)))).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    private static long sizeOf(File f) {
        return f != null && f.exists() ? f.length() : 0L;
    }

    public List<String> readAllSessionLines() throws IOException {
        return sessionsLog.readAll();
    }

    public List<String> recentEventLines(int n) throws IOException {
        return eventsLog.tail(n);
    }
}
