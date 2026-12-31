import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.QuestionPicker;
import net.clevertree.quizgate.core.QuizSession;
import net.clevertree.quizgate.core.RenderFormat;
import net.clevertree.quizgate.core.StatsEvent;
import net.clevertree.quizgate.core.StatsStore;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Random;
import java.util.TimeZone;

public class StatsStoreTest {
    public static void main(String[] args) throws Exception {
        Catalog c = Catalog.fromJson(new String(Files.readAllBytes(Paths.get(args[0]))));
        File dir = Files.createTempDirectory("unlock-stats").toFile();
        StatsStore store = new StatsStore(dir);
        // Midnight calendar days for rollup assertions (prod default is 5 AM).
        store.setDayBarrierHour(0);
        TimeZone utc = TimeZone.getTimeZone("UTC");

        QuestionPicker picker = new QuestionPicker(c, new Random(7)).preferFormat(RenderFormat.EQUATION);
        QuizSession s = new QuizSession("sessA", "adb_force", 1000L, picker);
        store.appendEvent(new StatsEvent(1000, "sessA", "shown", s.getCurrent().id(), "", 0), utc);
        String correct = s.getCurrent().correctChoice;
        store.appendEvent(new StatsEvent(1100, "sessA", "correct", s.getCurrent().id(), correct, 0), utc);
        s.answer(correct, 1100L);
        store.appendSession(s);

        QuizSession s2 = new QuizSession("sessB", "interval", 2000L,
                new QuestionPicker(c, new Random(8)).preferFormat(RenderFormat.EQUATION));
        s2.bypass(2100L);
        store.appendEvent(new StatsEvent(2100, "sessB", "bypass", s2.getCurrent().id(), "", 0), utc);
        store.appendSession(s2);

        StatsStore.Aggregates a = store.aggregates();
        Assert.eq(2, a.sessions, "sessions");
        Assert.eq(1, a.correct, "correct");
        Assert.eq(1, a.bypass, "bypass");
        Assert.eq(0.5, a.bypassRate(), 0.001, "bypass rate");

        long now = System.currentTimeMillis();
        store.appendEvent(new StatsEvent(now, "d1", "shown", "m01", "", 0, -1L, "basic-math",
                StatsStore.SESSION_LOCK), utc);
        store.appendEvent(new StatsEvent(now + 1, "d1", "wrong", "m01", "9", 1, 100L, "basic-math",
                StatsStore.SESSION_LOCK), utc);
        store.appendEvent(new StatsEvent(now + 2, "d1", "shown", "m02", "", 1, -1L, "basic-math",
                StatsStore.SESSION_PLAY), utc);
        store.appendEvent(new StatsEvent(now + 3, "d1", "correct", "m02", "3", 0, 50L, "basic-math",
                StatsStore.SESSION_PLAY), utc);
        store.appendEvent(new StatsEvent(now + 4, "d1", "shown", "m03", "", 0, -1L, "basic-math",
                StatsStore.SESSION_LOCK), utc);
        store.appendEvent(new StatsEvent(now + 5, "d1", "skipped", "m03", "", 0, 0L, "basic-math",
                StatsStore.SESSION_LOCK), utc);
        StatsStore.DayStats day = store.dayStats(now, utc);
        Assert.eq(3, day.questionsAsked, "day asked");
        Assert.eq(1, day.answeredRight, "day right");
        Assert.eq(1, day.answeredWrong, "day wrong");
        Assert.eq(1, day.skipped, "day skipped");
        Assert.eq(StatsStore.Level.GOOD, day.level(), "day level ~50%");
        Assert.eq(2, day.askedLock, "asked lock");
        Assert.eq(1, day.askedPlay, "asked play");
        Assert.eq(1, day.rightPlay, "right play");
        Assert.eq(1, day.wrongLock, "wrong lock");
        Assert.eq(1, day.skippedLock, "skipped lock");
        Assert.isTrue(day.hasContextSplit(), "context split");
        Assert.eq(StatsStore.SESSION_PLAY, StatsStore.normalizeSessionType("voluntary"), "alias");
        Assert.eq(StatsStore.SESSION_LOCK, StatsStore.inferSessionTypeFromTrigger("interval"), "interval→lock");
        Assert.eq(StatsStore.SESSION_PLAY, StatsStore.inferSessionTypeFromTrigger("play"), "play");

        // Durable per-question rollups (survive beyond day cards)
        java.util.List<StatsStore.QuestionEntry> qs = store.allQuestionStats();
        Assert.isTrue(qs.size() >= 2, "question rollups");
        StatsStore.QuestionStats m01 = null;
        StatsStore.QuestionStats m03 = null;
        for (StatsStore.QuestionEntry e : qs) {
            if ("m01".equals(e.questionId)) m01 = e.stats;
            if ("m03".equals(e.questionId)) m03 = e.stats;
        }
        Assert.isTrue(m01 != null, "m01 rollup");
        Assert.eq(1, m01.wrong, "m01 wrong");
        Assert.isTrue(m01.shown >= 1, "m01 shown");
        Assert.isTrue(m03 != null, "m03 rollup");
        Assert.eq(1, m03.skipped, "m03 skipped");
        java.util.Map<String, StatsStore.QuestionStats> dayQ =
                store.questionStatsForDay(StatsStore.dayKey(now, utc, 0), utc);
        Assert.isTrue(dayQ.containsKey("m02"), "day by_question m02");
        Assert.eq(1, dayQ.get("m02").correct, "day m02 correct");
        java.util.Map<String, StatsStore.QuestionStats> dayC =
                store.curriculumStatsForDay(StatsStore.dayKey(now, utc, 0), utc);
        Assert.isTrue(dayC.containsKey("basic-math"), "day by_curriculum basic-math");
        Assert.isTrue(dayC.get("basic-math").shown >= 1, "basic-math shown");

        // Historic days survive in days.jsonl even after raw event prune
        long older = now - 3L * 24L * 60L * 60L * 1000L;
        store.appendEvent(new StatsEvent(older, "old", "shown", "m01", "", 0), utc);
        store.appendEvent(new StatsEvent(older + 1, "old", "correct", "m01", "2", 0), utc);
        java.util.List<StatsStore.DayEntry> hist = store.allDayStats(utc);
        Assert.isTrue(hist.size() >= 2, "historic days >= 2");
        Assert.eq(StatsStore.dayKey(now, utc, 0), hist.get(0).dayKey, "newest day first");
        boolean foundOld = false;
        for (StatsStore.DayEntry e : hist) {
            if (e.dayKey.equals(StatsStore.dayKey(older, utc, 0))) {
                foundOld = true;
                Assert.eq(1, e.stats.answeredRight, "old day right");
                Assert.eq(1, e.stats.questionsAsked, "old day asked");
            }
        }
        Assert.isTrue(foundOld, "older day retained");

        // Day rollups persist after compacting raw events
        store.compact();
        Assert.isTrue(store.getDaysFile().exists(), "days.jsonl exists");
        StatsStore.DayStats dayAfter = store.dayStats(now, utc);
        Assert.eq(3, dayAfter.questionsAsked, "rollup asked after compact");
        Assert.isTrue(store.approximateSizeBytes() >= 0, "size non-negative");

        System.out.println("StatsStoreTest OK dir=" + dir.getAbsolutePath());
    }
}
