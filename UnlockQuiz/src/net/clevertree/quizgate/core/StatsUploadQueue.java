package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Local-first queue for day-stat batches sent to the Relay gateway ({@code batch_stats}).
 * Mirrors {@code TasteFeedbackQueue} (relay-client-android); contract:
 * {@code relay-gateway/docs/USER_BATCH.md}.
 *
 * <ul>
 *   <li>Last write per day wins in the queue; bounded to {@link #MAX_PENDING_DAYS}.</li>
 *   <li>Never sends less than {@link #minCommitIntervalMs} (1 h) after the last accepted batch;
 *       {@code lastCommitAt} is persisted so the guard survives restarts.</li>
 *   <li>{@code 429 rate_limited}: keep the queue; next attempt is exactly {@code retry_after}
 *       seconds away (body {@code retry_after_secs} beats the {@code Retry-After} header).</li>
 *   <li>Other failures keep the queue and back off {@link #failureBackoffMs} (5 min).</li>
 *   <li>{@link #idleMs} is 0 for QuizGate: flushes run on app open / session close, there is no
 *       background scheduler. Raise it for always-on clients.</li>
 * </ul>
 * Plain Java (no Android types) so it unit-tests on the JVM.
 */
public final class StatsUploadQueue {
    public static final long DEFAULT_IDLE_MS = 0L;
    public static final long DEFAULT_MIN_COMMIT_INTERVAL_MS = 60 * 60_000L;
    public static final long DEFAULT_FAILURE_BACKOFF_MS = 5 * 60_000L;
    /** Gateway {@code maxItems} for {@code batch_stats}. */
    public static final int MAX_BATCH_DAYS = 8;
    public static final int MAX_PENDING_DAYS = 14;
    public static final long DEFAULT_RETRY_AFTER_SECS = 3600L;

    public interface StateStore {
        String load();
        void save(String state);
    }

    public interface Sender {
        /** Send one batch; {@code items} are compact JSON day objects keyed by day. Must not throw. */
        SendResult send(Map<String, String> items);
    }

    public static final class SendResult {
        public enum Kind { OK, RATE_LIMITED, FAILED }

        public final Kind kind;
        public final long retryAfterSecs;
        public final String message;

        private SendResult(Kind kind, long retryAfterSecs, String message) {
            this.kind = kind;
            this.retryAfterSecs = retryAfterSecs;
            this.message = message;
        }

        public static SendResult ok() {
            return new SendResult(Kind.OK, 0, "");
        }

        public static SendResult rateLimited(long retryAfterSecs) {
            return new SendResult(Kind.RATE_LIMITED, Math.max(1, retryAfterSecs), "rate_limited");
        }

        public static SendResult failed(String message) {
            return new SendResult(Kind.FAILED, 0, message == null ? "failed" : message);
        }
    }

    public enum Outcome { NOTHING_PENDING, WAITING_FOR_IDLE, WAITING_FOR_INTERVAL, SENT, RATE_LIMITED, FAILED }

    public interface Clock {
        long now();
    }

    private final StateStore store;
    private final Sender sender;
    private final Clock clock;
    public final long idleMs;
    public final long minCommitIntervalMs;
    public final long failureBackoffMs;

    // day (YYYY-MM-DD) -> compact JSON object; TreeMap keeps oldest-first.
    private final TreeMap<String, String> pending = new TreeMap<>();
    private long lastActivityAt;
    private long lastCommitAt;
    private long notBefore;

    public StatsUploadQueue(StateStore store, Sender sender, Clock clock) {
        this(store, sender, clock, DEFAULT_IDLE_MS, DEFAULT_MIN_COMMIT_INTERVAL_MS, DEFAULT_FAILURE_BACKOFF_MS);
    }

    public StatsUploadQueue(StateStore store, Sender sender, Clock clock,
                            long idleMs, long minCommitIntervalMs, long failureBackoffMs) {
        this.store = store;
        this.sender = sender;
        this.clock = clock;
        this.idleMs = idleMs;
        this.minCommitIntervalMs = minCommitIntervalMs;
        this.failureBackoffMs = failureBackoffMs;
        restore();
    }

    // ---------------------------------------------------------------- edits

    /** Queue (or replace) one day's compact JSON object. */
    public synchronized void enqueue(String day, String itemJson) {
        String d = StatsStore.canonicalDayKey(day);
        if (d.isEmpty() || itemJson == null || itemJson.isEmpty()) return;
        if (itemJson.indexOf('\n') >= 0 || itemJson.indexOf('\r') >= 0) {
            throw new IllegalArgumentException("item must be compact single-line JSON");
        }
        pending.put(d, itemJson);
        while (pending.size() > MAX_PENDING_DAYS) pending.pollFirstEntry();
        lastActivityAt = clock.now();
        persist();
    }

    public synchronized int pendingCount() {
        return pending.size();
    }

    public synchronized List<String> pendingDays() {
        return new ArrayList<>(pending.keySet());
    }

    public synchronized long lastCommitAt() {
        return lastCommitAt;
    }

    /** Earliest time a flush may run, or -1 when nothing is pending. */
    public synchronized long nextDueAt() {
        if (pending.isEmpty()) return -1L;
        return Math.max(Math.max(lastActivityAt + idleMs, lastCommitAt + minCommitIntervalMs), notBefore);
    }

    // ---------------------------------------------------------------- flush

    /** Try to send one batch. Cheap to call often; sends at most one batch, only when allowed. */
    public Outcome flush() {
        long now = clock.now();
        Map<String, String> batch = new LinkedHashMap<>();
        synchronized (this) {
            if (pending.isEmpty()) return Outcome.NOTHING_PENDING;
            if (now < lastActivityAt + idleMs) return Outcome.WAITING_FOR_IDLE;
            if (now < Math.max(lastCommitAt + minCommitIntervalMs, notBefore)) {
                return Outcome.WAITING_FOR_INTERVAL;
            }
            for (Map.Entry<String, String> e : pending.entrySet()) {
                if (batch.size() >= MAX_BATCH_DAYS) break;
                batch.put(e.getKey(), e.getValue());
            }
        }
        SendResult result;
        try {
            result = sender.send(batch);
        } catch (Exception e) {
            result = SendResult.failed(e.getMessage());
        }
        synchronized (this) {
            long done = clock.now();
            switch (result.kind) {
                case OK:
                    for (Map.Entry<String, String> e : batch.entrySet()) {
                        // Keep a day that was re-queued with newer data while the request ran.
                        if (e.getValue().equals(pending.get(e.getKey()))) pending.remove(e.getKey());
                    }
                    lastCommitAt = done;
                    notBefore = 0L;
                    persist();
                    return Outcome.SENT;
                case RATE_LIMITED:
                    // Server knows best: next attempt exactly retry_after later.
                    notBefore = done + result.retryAfterSecs * 1000L;
                    lastCommitAt = Math.max(lastCommitAt, notBefore - minCommitIntervalMs);
                    persist();
                    return Outcome.RATE_LIMITED;
                default:
                    notBefore = done + failureBackoffMs;
                    persist();
                    return Outcome.FAILED;
            }
        }
    }

    // ---------------------------------------------------------------- HTTP mapping (pure)

    /**
     * Retry delay in seconds: the tool body's {@code retry_after_secs} beats the
     * {@code Retry-After} header; null when neither is usable.
     */
    public static Long retryAfterSecs(String body, String retryAfterHeader) {
        if (body != null) {
            long v = JsonUtil.extractLong(body, "retry_after_secs");
            if (v > 0) return v;
        }
        if (retryAfterHeader != null) {
            try {
                long v = Long.parseLong(retryAfterHeader.trim());
                if (v > 0) return v;
            } catch (NumberFormatException ignored) {
            }
        }
        return null;
    }

    /** Map an MCP HTTP response to a queue result. */
    public static SendResult interpret(int code, String body, String retryAfterHeader) {
        if (code == 429) {
            Long secs = retryAfterSecs(body, retryAfterHeader);
            return SendResult.rateLimited(secs != null ? secs : DEFAULT_RETRY_AFTER_SECS);
        }
        if (code < 200 || code > 299) return SendResult.failed("HTTP " + code);
        if (body == null || body.isEmpty()) return SendResult.failed("empty response");
        if (body.contains("\"rate_limited\"")) {
            Long secs = retryAfterSecs(body, null);
            return SendResult.rateLimited(secs != null ? secs : DEFAULT_RETRY_AFTER_SECS);
        }
        if (body.contains("\"isError\":true")) return SendResult.failed("tool error");
        if (!body.contains("\"result\"")) return SendResult.failed("bad response");
        return SendResult.ok();
    }

    /** JSON-RPC {@code tools/call} body for {@code batch_stats}. */
    public static String toolCallBody(Map<String, String> items) {
        StringBuilder sb = new StringBuilder(256 + items.size() * 512);
        sb.append("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":")
                .append("{\"name\":\"batch_stats\",\"arguments\":{\"days\":[");
        boolean first = true;
        for (String json : items.values()) {
            if (!first) sb.append(',');
            first = false;
            sb.append(json);
        }
        sb.append("]}}}");
        return sb.toString();
    }

    // ---------------------------------------------------------------- persistence

    private void restore() {
        String s = store.load();
        if (s == null || s.isEmpty()) return;
        for (String line : s.split("\n")) {
            if (line.startsWith("c=")) {
                lastCommitAt = parseLong(line.substring(2));
            } else if (line.startsWith("n=")) {
                notBefore = parseLong(line.substring(2));
            } else if (line.startsWith("a=")) {
                lastActivityAt = parseLong(line.substring(2));
            } else if (line.startsWith("D\t")) {
                int t = line.indexOf('\t', 2);
                if (t > 2) {
                    String day = StatsStore.canonicalDayKey(line.substring(2, t));
                    String json = line.substring(t + 1);
                    if (!day.isEmpty() && !json.isEmpty()) pending.put(day, json);
                }
            }
        }
    }

    private void persist() {
        StringBuilder sb = new StringBuilder();
        sb.append("c=").append(lastCommitAt).append('\n');
        sb.append("n=").append(notBefore).append('\n');
        sb.append("a=").append(lastActivityAt).append('\n');
        for (Map.Entry<String, String> e : pending.entrySet()) {
            sb.append("D\t").append(e.getKey()).append('\t').append(e.getValue()).append('\n');
        }
        store.save(sb.toString());
    }

    private static long parseLong(String s) {
        try {
            return Long.parseLong(s.trim());
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
