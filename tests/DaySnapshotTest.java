import net.clevertree.quizgate.core.StatsEvent;
import net.clevertree.quizgate.core.StatsStore;

import java.io.File;
import java.nio.file.Files;
import java.util.Map;
import java.util.TimeZone;

/**
 * Per-question counters (first try / missed) and the single-pass day snapshot:
 * today.asked must equal the sum of every by_* map's shown.
 */
public class DaySnapshotTest {
    private static StatsEvent ev(long ts, String type, String qid, int attempt, String fmt,
                                 String pack, String template, boolean demo) {
        return new StatsEvent(ts, "s1", type, qid, "", 0, "correct".equals(type) ? 1200L : -1L,
                pack, StatsStore.SESSION_LOCK, demo, fmt, attempt, template);
    }

    public static void main(String[] args) throws Exception {
        File dir = Files.createTempDirectory("day-snap").toFile();
        StatsStore store = new StatsStore(dir);
        store.setDayBarrierHour(0);
        TimeZone utc = TimeZone.getTimeZone("UTC");
        long t = System.currentTimeMillis();

        // q1: first-try correct (choice, next_in_sequence)
        store.appendEvent(ev(t, "shown", "fa1", 0, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 1, "correct", "fa1", 1, "choice", "first-access", "next_in_sequence", false), utc);
        // q2: two wrong taps, then correct on third (retry inflation)
        store.appendEvent(ev(t + 2, "shown", "fa2", 0, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 3, "wrong", "fa2", 1, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 4, "wrong", "fa2", 2, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 5, "correct", "fa2", 3, "choice", "first-access", "next_in_sequence", false), utc);
        // q3: equation, wrong on first tap (pad advances; no correct)
        store.appendEvent(ev(t + 6, "shown", "m1", 0, "equation", "basic-math", "arithmetic", false), utc);
        store.appendEvent(ev(t + 7, "wrong", "m1", 1, "equation", "basic-math", "arithmetic", false), utc);
        // q4: skipped, no format recorded
        store.appendEvent(ev(t + 8, "shown", "fa3", 0, "", "first-access", "", false), utc);
        store.appendEvent(ev(t + 9, "skipped", "fa3", 0, "", "first-access", "", false), utc);
        // demo traffic is excluded everywhere
        store.appendEvent(ev(t + 10, "shown", "demo1", 0, "choice", "first-access", "x", true), utc);
        // legacy event with no attempt: counts as right, not first_try / missed
        store.appendEvent(new StatsEvent(t + 11, "s1", "shown", "fa4", "", 0, -1L, "first-access",
                StatsStore.SESSION_LOCK, false, "choice"), utc);
        store.appendEvent(new StatsEvent(t + 12, "s1", "correct", "fa4", "x", 0, 500L, "first-access",
                StatsStore.SESSION_LOCK, false, "choice"), utc);

        StatsStore.DayStats rollup = store.dayStats(t, utc);
        Assert.eq(5, rollup.questionsAsked, "rollup asked");
        Assert.eq(3, rollup.answeredRight, "rollup right (solved)");
        Assert.eq(3, rollup.answeredWrong, "rollup wrong taps");
        Assert.eq(1, rollup.firstTry, "rollup first_try");
        Assert.eq(2, rollup.missed, "rollup missed questions");
        Assert.isTrue(rollup.hasQuestionCounters(), "has counters");

        StatsStore.DaySnapshot snap = store.daySnapshot(StatsStore.dayKey(t, utc, 0), utc);
        Assert.isTrue(snap.hasEvents(), "snapshot has events");
        Assert.eq(rollup.questionsAsked, snap.today.questionsAsked, "snapshot asked == rollup asked");
        Assert.eq(rollup.answeredRight, snap.today.answeredRight, "snapshot right");
        Assert.eq(rollup.answeredWrong, snap.today.answeredWrong, "snapshot wrong");
        Assert.eq(rollup.firstTry, snap.today.firstTry, "snapshot first_try");
        Assert.eq(rollup.missed, snap.today.missed, "snapshot missed");

        // Invariant: every map's shown sums to today.asked (demo excluded).
        Assert.eq(snap.today.questionsAsked, sumShown(snap.byFormat), "by_format shown sum");
        Assert.eq(snap.today.questionsAsked, sumShown(snap.byQuestion), "by_question shown sum");
        Assert.eq(snap.today.questionsAsked, sumShown(snap.byCurriculum), "by_curriculum shown sum");
        Assert.isTrue(snap.byFormat.containsKey("unknown"), "unknown format bucket");
        Assert.eq(2, snap.byTemplate.get("next_in_sequence").shown, "template shown");
        Assert.eq(1, snap.byTemplate.get("next_in_sequence").firstTry, "template first_try");
        Assert.eq(1, snap.byTemplate.get("next_in_sequence").missed, "template missed");
        Assert.eq(1, snap.byFormat.get("equation").missed, "equation missed");
        Assert.eq(0, snap.byFormat.get("equation").correct, "equation never solved");
        // Next shown in the same session closes the unanswered pad ask.
        Assert.eq(1, snap.today.abandoned, "pad miss then next ask → abandoned");
        Assert.eq(1, snap.byFormat.get("equation").abandoned, "equation abandoned");
        Assert.eq(0, snap.today.stillOpen, "later asks closed the pad miss");
        Assert.eq(3, snap.latency.n, "latency counts correct answers with latency_ms");

        // Legacy days (no `attempt` on any event): the upload snapshot reconstructs first-try
        // vs retry from event order per session+question; the plain snapshot keeps them unknown.
        File legacyDir = Files.createTempDirectory("day-snap-legacy").toFile();
        StatsStore legacy = new StatsStore(legacyDir);
        legacy.setDayBarrierHour(0);
        long l = System.currentTimeMillis();
        String[][] seq = {
                {"shown", "a"}, {"correct", "a"},                 // first try
                {"shown", "b"}, {"wrong", "b"}, {"wrong", "b"}, {"correct", "b"}, // missed, 3 taps
                {"shown", "c"}, {"wrong", "c"},                   // missed, never solved
                {"shown", "d"}, {"skipped", "d"},                 // skipped
        };
        for (int i = 0; i < seq.length; i++) {
            legacy.appendEvent(new StatsEvent(l + i, "sess", seq[i][0], seq[i][1], "", 0, -1L,
                    "first-access", StatsStore.SESSION_LOCK, false, "choice"), utc);
        }
        String day = StatsStore.dayKey(l, utc, 0);
        StatsStore.DaySnapshot plain = legacy.daySnapshot(day, utc);
        Assert.eq(0, plain.today.firstTry + plain.today.missed, "plain snapshot: legacy stays unknown");
        StatsStore.DaySnapshot inferred = legacy.daySnapshot(day, utc, true);
        Assert.eq(1, inferred.today.firstTry, "inferred first_try");
        Assert.eq(2, inferred.today.missed, "inferred missed (b, c)");
        Assert.eq(3, inferred.today.answeredWrong, "wrong taps unchanged");
        Assert.eq(2, inferred.today.answeredRight, "solved unchanged");
        Assert.eq(1, inferred.byQuestion.get("a").firstTry, "by_question first_try");
        Assert.eq(1, inferred.byQuestion.get("b").missed, "by_question missed counts once");
        Assert.eq(inferred.today.firstTry, inferred.byFormat.get("choice").firstTry, "by_format first_try");
        Assert.eq(inferred.today.questionsAsked, sumShown(inferred.byFormat), "shown invariant holds");
        Assert.eq(1, inferred.today.abandoned, "unsolved c closed when d was shown");
        Assert.eq(inferred.today.questionsAsked,
                inferred.today.answeredRight + inferred.today.skipped + inferred.today.abandoned
                        + inferred.today.stillOpen,
                "solved + skipped + abandoned + still_open == asked");

        skipAfterWrongIsExclusive();
        closeOpenAskOnClosedDay();
        unansweredShownStaysOpenToday();

        System.out.println("DaySnapshotTest OK");
    }

    /** Wrong first tap, then skip: terminal is skipped; missed and skipped stay exclusive. */
    private static void skipAfterWrongIsExclusive() throws Exception {
        File dir = Files.createTempDirectory("day-snap-skip").toFile();
        StatsStore store = new StatsStore(dir);
        store.setDayBarrierHour(0);
        TimeZone utc = TimeZone.getTimeZone("UTC");
        long t = System.currentTimeMillis();
        store.appendEvent(ev(t, "shown", "fa9", 0, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 1, "wrong", "fa9", 1, "choice", "first-access", "next_in_sequence", false), utc);
        store.appendEvent(ev(t + 2, "skipped", "fa9", 0, "choice", "first-access", "next_in_sequence", false), utc);
        StatsStore.DaySnapshot snap = store.daySnapshot(StatsStore.dayKey(t, utc, 0), utc, true);
        Assert.eq(1, snap.today.questionsAsked, "skip-after-wrong asked");
        Assert.eq(1, snap.today.skipped, "skip-after-wrong skipped");
        Assert.eq(0, snap.today.missed, "skip wins over missed");
        Assert.eq(0, snap.today.firstTry, "skip-after-wrong not first_try");
        Assert.eq(0, store.dayStats(t, utc).missed, "live rollup missed undone after skip");
        Assert.eq(1, snap.today.questionsAsked,
                snap.today.answeredRight + snap.today.skipped + snap.today.abandoned + snap.today.stillOpen,
                "skip-after-wrong outcome sum");
        Assert.isTrue(snap.today.firstTry + snap.today.missed <= snap.today.questionsAsked - snap.today.skipped,
                "first_try + missed <= asked - skipped");
    }

    /** Process death / stale pending: closed-day snapshot counts the open ask once as abandoned. */
    private static void closeOpenAskOnClosedDay() throws Exception {
        File dir = Files.createTempDirectory("day-snap-abandon").toFile();
        StatsStore store = new StatsStore(dir);
        store.setDayBarrierHour(0);
        TimeZone utc = TimeZone.getTimeZone("UTC");
        long t = System.currentTimeMillis();
        store.appendEvent(ev(t, "shown", "fa24", 0, "true_false", "first-access", "next_in_sequence", false), utc);
        String day = StatsStore.dayKey(t, utc, 0);
        StatsStore.DaySnapshot closed = store.daySnapshot(day, utc, true, true);
        Assert.eq(1, closed.today.abandoned, "closed day abandons unanswered shown");
        Assert.eq(0, closed.today.stillOpen, "closed day has no still_open");
        Assert.eq(1, closed.today.questionsAsked,
                closed.today.answeredRight + closed.today.skipped + closed.today.abandoned,
                "closed day outcome sum");
        // Relaunch: same events file, still one abandoned.
        StatsStore again = new StatsStore(dir);
        again.setDayBarrierHour(0);
        StatsStore.DaySnapshot relaunch = again.daySnapshot(day, utc, true, true);
        Assert.eq(1, relaunch.today.abandoned, "relaunch still one abandoned");
    }

    private static void unansweredShownStaysOpenToday() throws Exception {
        File dir = Files.createTempDirectory("day-snap-open").toFile();
        StatsStore store = new StatsStore(dir);
        store.setDayBarrierHour(0);
        TimeZone utc = TimeZone.getTimeZone("UTC");
        long t = System.currentTimeMillis();
        store.appendEvent(ev(t, "shown", "faOpen", 0, "choice", "first-access", "next_in_sequence", false), utc);
        StatsStore.DaySnapshot today = store.daySnapshot(StatsStore.dayKey(t, utc, 0), utc, true, false);
        Assert.eq(0, today.today.abandoned, "today does not abandon an in-progress ask");
        Assert.eq(1, today.today.stillOpen, "today still_open");
    }

    private static int sumShown(Map<String, StatsStore.QuestionStats> m) {
        int n = 0;
        for (StatsStore.QuestionStats q : m.values()) n += q.shown;
        return n;
    }
}
