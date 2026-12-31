import net.clevertree.quizgate.core.StatsUploadQueue;
import net.clevertree.quizgate.core.StatsUploadQueue.Outcome;
import net.clevertree.quizgate.core.StatsUploadQueue.SendResult;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class StatsUploadQueueTest {
    static final class Mem implements StatsUploadQueue.StateStore {
        String s;
        public String load() { return s; }
        public void save(String state) { s = state; }
    }

    static final class Script implements StatsUploadQueue.Sender {
        final List<SendResult> results = new ArrayList<>();
        final List<Map<String, String>> sent = new ArrayList<>();
        public SendResult send(Map<String, String> items) {
            sent.add(items);
            return results.isEmpty() ? SendResult.ok() : results.remove(0);
        }
    }

    static final long MIN = 60_000L;
    static final long HOUR = 60 * MIN;

    public static void main(String[] args) {
        final long[] now = {1_000_000_000L};
        StatsUploadQueue.Clock clock = () -> now[0];
        Mem mem = new Mem();
        Script sender = new Script();
        StatsUploadQueue q = new StatsUploadQueue(mem, sender, clock);

        Assert.eq(Outcome.NOTHING_PENDING, q.flush(), "empty queue");
        Assert.eq(-1L, q.nextDueAt(), "no due time when empty");

        q.enqueue("2026-12-19", "{\"day\":\"2026-12-19\",\"today\":{\"asked\":1}}");
        q.enqueue("2026-12-20", "{\"day\":\"2026-12-20\",\"today\":{\"asked\":2}}");
        q.enqueue("2026-12-20", "{\"day\":\"2026-12-20\",\"today\":{\"asked\":3}}");
        Assert.eq(2, q.pendingCount(), "last write per day wins");

        // First send is allowed immediately (lastCommitAt = 0), one batch, queue cleared.
        Assert.eq(Outcome.SENT, q.flush(), "first flush sends");
        Assert.eq(1, sender.sent.size(), "one request");
        Assert.isTrue(sender.sent.get(0).get("2026-12-20").contains("\"asked\":3"), "newest data sent");
        Assert.eq(0, q.pendingCount(), "sent days cleared");

        // Inside the hour: nothing goes out, even with new data.
        q.enqueue("2026-12-21", "{\"day\":\"2026-12-21\",\"today\":{\"asked\":1}}");
        now[0] += 30 * MIN;
        Assert.eq(Outcome.WAITING_FOR_INTERVAL, q.flush(), "<1h after accepted batch waits");
        Assert.eq(1, sender.sent.size(), "no second request");

        // Guard survives a restart (lastCommitAt persisted).
        StatsUploadQueue restarted = new StatsUploadQueue(mem, sender, clock);
        Assert.eq(1, restarted.pendingCount(), "pending restored");
        Assert.eq(Outcome.WAITING_FOR_INTERVAL, restarted.flush(), "interval guard restored");

        // 429: retry_after replaces the local guess exactly; queue intact.
        now[0] += 31 * MIN;
        sender.results.add(SendResult.rateLimited(1234));
        Assert.eq(Outcome.RATE_LIMITED, restarted.flush(), "429 reported");
        Assert.eq(1, restarted.pendingCount(), "queue kept on 429");
        Assert.eq(now[0] + 1234_000L, restarted.nextDueAt(), "next attempt exactly retry_after away");
        now[0] += 1233_000L;
        Assert.eq(Outcome.WAITING_FOR_INTERVAL, restarted.flush(), "still waiting 1s early");
        now[0] += 1_000L;
        Assert.eq(Outcome.SENT, restarted.flush(), "sends at retry_after");

        // Other failure: keep queue and back off 5 minutes.
        restarted.enqueue("2026-12-22", "{\"day\":\"2026-12-22\",\"today\":{}}");
        now[0] += HOUR;
        sender.results.add(SendResult.failed("HTTP 500"));
        Assert.eq(Outcome.FAILED, restarted.flush(), "failure reported");
        Assert.eq(1, restarted.pendingCount(), "queue kept on failure");
        now[0] += 4 * MIN;
        Assert.eq(Outcome.WAITING_FOR_INTERVAL, restarted.flush(), "backoff holds");
        now[0] += 1 * MIN + 1;
        Assert.eq(Outcome.SENT, restarted.flush(), "retries after 5 min");

        // Bounds: at most 8 days per batch, 14 pending, oldest dropped.
        Mem mem2 = new Mem();
        Script s2 = new Script();
        StatsUploadQueue big = new StatsUploadQueue(mem2, s2, clock);
        for (int d = 1; d <= 20; d++) {
            String day = String.format("2026-11-%02d", d);
            big.enqueue(day, "{\"day\":\"" + day + "\",\"today\":{}}");
        }
        Assert.eq(StatsUploadQueue.MAX_PENDING_DAYS, big.pendingCount(), "pending capped");
        Assert.eq("2026-11-07", big.pendingDays().get(0), "oldest dropped first");
        Assert.eq(Outcome.SENT, big.flush(), "big flush");
        Assert.eq(StatsUploadQueue.MAX_BATCH_DAYS, s2.sent.get(0).size(), "batch capped at 8");
        Assert.eq(6, big.pendingCount(), "remainder stays queued");

        // HTTP mapping.
        Assert.eq(SendResult.Kind.RATE_LIMITED,
                StatsUploadQueue.interpret(429, "{\"result\":{\"structuredContent\":{\"error\":\"rate_limited\",\"retry_after_secs\":99}}}", "5").kind,
                "429 kind");
        Assert.eq(99L, StatsUploadQueue.interpret(429, "{\"structuredContent\":{\"retry_after_secs\":99}}", "5").retryAfterSecs,
                "body beats header");
        Assert.eq(5L, StatsUploadQueue.interpret(429, "", "5").retryAfterSecs, "header used");
        Assert.eq(3600L, StatsUploadQueue.interpret(429, null, null).retryAfterSecs, "default 1h");
        Assert.eq(SendResult.Kind.FAILED, StatsUploadQueue.interpret(500, "x", null).kind, "5xx fails");
        Assert.eq(SendResult.Kind.FAILED,
                StatsUploadQueue.interpret(200, "{\"result\":{\"isError\":true,\"content\":[]}}", null).kind, "tool error");
        Assert.eq(SendResult.Kind.OK,
                StatsUploadQueue.interpret(200, "{\"jsonrpc\":\"2.0\",\"result\":{\"isError\":false}}", null).kind, "ok");

        String call = StatsUploadQueue.toolCallBody(s2.sent.get(0));
        Assert.isTrue(call.contains("\"name\":\"batch_stats\"") && call.contains("\"days\":[{"), "tool call shape");

        System.out.println("StatsUploadQueueTest OK");
    }
}
