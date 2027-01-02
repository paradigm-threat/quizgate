import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.QuestionPicker;
import net.clevertree.quizgate.core.QuizSession;
import net.clevertree.quizgate.core.RenderFormat;
import net.clevertree.quizgate.core.SessionOutcome;
import net.clevertree.quizgate.core.WrongBehavior;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Random;

public class QuizSessionTest {
    public static void main(String[] args) throws Exception {
        Catalog c = Catalog.fromJson(new String(Files.readAllBytes(Paths.get(args[0]))));
        testCorrect(c);
        testThreeWrongMcHolds(c);
        testTrueFalseWrongAdvancesUnderDisable(c);
        testEquationWrongAdvancesUnderDisable(c);
        testLegacyNextAdvances(c);
        testBypass(c);
        testNoRepeatAfterWrong(c);
        testSkipDoesNotRaiseMissStreak(c);
        testSkipThenWrongsStillConsoling(c);
        testMultipleSkipsStayOpen(c);
        testHoldAskUntilAnswered(c);
        testCarouselPrevRestoresSameAsk(c);
        testCarouselSkipOncePerQid(c);
        testPreparedNextNotCommittedUntilForward(c);
        System.out.println("QuizSessionTest OK");
    }

    private static QuestionPicker equationPicker(Catalog c, long seed) {
        // Equation so answers use catalog numeric correct (not true/false tokens).
        return new QuestionPicker(c, new Random(seed)).preferFormat(RenderFormat.EQUATION);
    }

    private static QuestionPicker choicePicker(Catalog c, long seed) {
        return new QuestionPicker(c, new Random(seed)).preferFormat(RenderFormat.CHOICE);
    }

    private static QuestionPicker trueFalsePicker(Catalog c, long seed) {
        return new QuestionPicker(c, new Random(seed)).preferFormat(RenderFormat.TRUE_FALSE);
    }

    private static void testCorrect(Catalog c) {
        QuizSession s = new QuizSession("s1", "adb_force", 1000L, equationPicker(c, 1L));
        PresentedQuestion q = s.getCurrent();
        QuizSession.AnswerResult r = s.answer(q.correctChoice, 2000L);
        Assert.eq(QuizSession.AnswerResult.CORRECT_UNLOCK, r, "correct unlock");
        Assert.eq(SessionOutcome.CORRECT, s.getOutcome(), "outcome correct");
        Assert.isTrue(s.isEnded(), "ended");
    }

    private static void testThreeWrongMcHolds(Catalog c) {
        // DISABLE + MC: same ask until consoling (mash cannot cycle questions).
        QuizSession s = new QuizSession("s2", "interval", 1000L, choicePicker(c, 2L));
        Assert.isTrue(s.getCurrent().isChoice(), "MC ask for retry");
        String held = s.getCurrent().id();
        for (int i = 0; i < 2; i++) {
            PresentedQuestion q = s.getCurrent();
            String wrong = wrongChoice(q);
            QuizSession.AnswerResult r = s.answer(wrong, 1000L + i);
            Assert.eq(QuizSession.AnswerResult.WRONG_RETRY, r, "wrong retry " + i);
            Assert.eq(held, s.getCurrent().id(), "same ask after wrong " + i);
            Assert.eq(SessionOutcome.IN_PROGRESS, s.getOutcome(), "still open");
        }
        PresentedQuestion q = s.getCurrent();
        QuizSession.AnswerResult r = s.answer(wrongChoice(q), 3000L);
        Assert.eq(QuizSession.AnswerResult.WRONG_CONSOLING, r, "consoling");
        Assert.eq(SessionOutcome.CONSOLING_UNLOCK, s.getOutcome(), "consoling outcome");
        Assert.eq(3, s.getMissStreak(), "streak 3");
    }

    /** True/false marks the tap and advances; no same-ask retry. */
    private static void testTrueFalseWrongAdvancesUnderDisable(Catalog c) {
        QuizSession s = new QuizSession("s2tf", "interval", 1000L, trueFalsePicker(c, 6L),
                1, QuizSession.MAX_WRONG, true, WrongBehavior.DISABLE);
        Assert.isTrue(s.getCurrent().isTrueFalse(), "true/false ask");
        String first = s.getCurrent().id();
        QuizSession.AnswerResult r = s.answer(wrongChoice(s.getCurrent()), 1100L);
        Assert.eq(QuizSession.AnswerResult.WRONG_CONTINUE, r, "T/F advances");
        Assert.isTrue(!first.equals(s.getCurrent().id()) || c.size() == 1, "different after T/F wrong");
        Assert.eq(SessionOutcome.IN_PROGRESS, s.getOutcome(), "still open");
        Assert.eq(1, s.getMissStreak(), "T/F miss counts");
    }

    /** Fill-in (equation) advances even when pack wrongBehavior is disable. */
    private static void testEquationWrongAdvancesUnderDisable(Catalog c) {
        QuizSession s = new QuizSession("s2eq", "interval", 1000L, equationPicker(c, 5L),
                1, QuizSession.MAX_WRONG, true, WrongBehavior.DISABLE);
        Assert.eq(RenderFormat.EQUATION, s.getCurrent().format, "equation ask");
        String first = s.getCurrent().id();
        QuizSession.AnswerResult r = s.answer(wrongChoice(s.getCurrent()), 1100L);
        Assert.eq(QuizSession.AnswerResult.WRONG_CONTINUE, r, "fill-in advances");
        Assert.isTrue(!first.equals(s.getCurrent().id()) || c.size() == 1, "different after wrong");
        Assert.eq(SessionOutcome.IN_PROGRESS, s.getOutcome(), "still open");
    }

    private static void testLegacyNextAdvances(Catalog c) {
        QuizSession s = new QuizSession("s2b", "interval", 1000L, equationPicker(c, 2L),
                1, QuizSession.MAX_WRONG, true, WrongBehavior.NEXT);
        String first = s.getCurrent().id();
        QuizSession.AnswerResult r = s.answer(wrongChoice(s.getCurrent()), 1100L);
        Assert.eq(QuizSession.AnswerResult.WRONG_CONTINUE, r, "legacy advance");
        Assert.isTrue(!first.equals(s.getCurrent().id()) || c.size() == 1, "different after wrong");
    }

    private static void testBypass(Catalog c) {
        QuizSession s = new QuizSession("s3", "morning", 1000L, equationPicker(c, 3L));
        s.bypass(1500L);
        Assert.eq(SessionOutcome.BYPASS, s.getOutcome(), "bypass");
        Assert.isTrue(s.isEnded(), "ended bypass");
    }

    private static void testNoRepeatAfterWrong(Catalog c) {
        // Legacy NEXT still advances; DISABLE+MC keeps the ask (covered in testThreeWrongMcHolds).
        QuizSession s = new QuizSession("s4", "interval", 1000L, equationPicker(c, 42L),
                1, QuizSession.MAX_WRONG, true, WrongBehavior.NEXT);
        String first = s.getCurrent().id();
        s.answer(wrongChoice(s.getCurrent()), 1100L);
        Assert.isTrue(!first.equals(s.getCurrent().id()) || c.size() == 1, "different after wrong");
    }

    private static void testSkipDoesNotRaiseMissStreak(Catalog c) {
        // Unforced formats so skip path uses nextAfterSkip.
        QuestionPicker free = new QuestionPicker(c, new Random(9L));
        QuizSession s = new QuizSession("s5", "play", 1000L, free);
        String first = s.getCurrent().id();
        Assert.eq(0, s.getMissStreak(), "start streak");
        PresentedQuestion next = s.skip();
        Assert.eq(0, s.getMissStreak(), "skip is not a miss");
        Assert.eq(SessionOutcome.IN_PROGRESS, s.getOutcome(), "still open after skip");
        Assert.isTrue(next != null, "next after skip");
        Assert.isTrue(!first.equals(next.id()) || c.size() == 1, "different id after skip");
        Assert.isTrue(s.getQuestionsShown().size() >= 2, "shown list grew");
    }

    /** Skips must not burn consoling budget — three wrongs still unlock. */
    private static void testSkipThenWrongsStillConsoling(Catalog c) {
        QuizSession s = new QuizSession("s6", "interval", 1000L, choicePicker(c, 21L));
        s.skip();
        s.skip();
        Assert.eq(0, s.getMissStreak(), "skips leave streak at 0");
        Assert.isTrue(s.getCurrent().isChoice(), "MC for retry after skip");
        for (int i = 0; i < 2; i++) {
            Assert.eq(QuizSession.AnswerResult.WRONG_RETRY,
                    s.answer(wrongChoice(s.getCurrent()), 2000L + i), "wrong " + i);
        }
        Assert.eq(QuizSession.AnswerResult.WRONG_CONSOLING,
                s.answer(wrongChoice(s.getCurrent()), 3000L), "consoling after 3 wrongs");
        Assert.eq(3, s.getMissStreak(), "streak counts wrongs only");
        Assert.eq(SessionOutcome.CONSOLING_UNLOCK, s.getOutcome(), "consoling");
    }

    private static void testMultipleSkipsStayOpen(Catalog c) {
        QuestionPicker free = new QuestionPicker(c, new Random(33L));
        QuizSession s = new QuizSession("s7", "play", 1000L, free);
        for (int i = 0; i < 5; i++) {
            String prev = s.getCurrent().id();
            PresentedQuestion n = s.skip();
            Assert.eq(SessionOutcome.IN_PROGRESS, s.getOutcome(), "open after skip " + i);
            Assert.eq(0, s.getMissStreak(), "streak still 0");
            Assert.isTrue(!prev.equals(n.id()) || c.size() == 1, "id change " + i);
        }
        Assert.isTrue(s.getQuestionsShown().size() >= 6, "all skips recorded in shown");
    }

    /**
     * Rotation / process restore must keep the same presented ask (spoken/display/
     * correct) until the child answers — a fresh picker.first() would swap questions.
     */
    private static void testHoldAskUntilAnswered(Catalog c) {
        QuestionPicker p1 = equationPicker(c, 77L);
        QuizSession first = new QuizSession("hold1", "interval", 1000L, p1);
        PresentedQuestion held = first.getCurrent();
        // Simulate recreate with a different Random seed (what rotation used to do).
        QuestionPicker p2 = equationPicker(c, 999L);
        QuizSession restored = QuizSession.continuing(
                first.getSessionId(), first.getTrigger(), first.getStartedAt(), p2,
                first.getRoundSize(), QuizSession.MAX_WRONG, true,
                held, first.getMissStreak(), first.getCorrectInRound());
        PresentedQuestion again = restored.getCurrent();
        Assert.eq(held.id(), again.id(), "same qid after hold");
        Assert.eq(held.format, again.format, "same format");
        Assert.eq(held.spoken, again.spoken, "same spoken");
        Assert.eq(held.displaySymbolic, again.displaySymbolic, "same display");
        Assert.eq(held.correctChoice, again.correctChoice, "same correct");
        Assert.eq(held.statementTrue, again.statementTrue, "same statementTrue");
        Assert.eq(first.getMissStreak(), restored.getMissStreak(), "miss streak held");
        // Answering the held ask still unlocks.
        Assert.eq(QuizSession.AnswerResult.CORRECT_UNLOCK,
                restored.answer(again.correctChoice, 2000L), "unlock held ask");
    }

    private static void testCarouselPrevRestoresSameAsk(Catalog c) {
        QuestionPicker free = new QuestionPicker(c, new Random(101L));
        QuizSession s = new QuizSession("car1", "play", 1000L, free);
        PresentedQuestion a = s.getCurrent();
        PresentedQuestion peek = s.peekOrPrepareNext();
        Assert.isTrue(peek != null, "peek next");
        Assert.eq(a.id(), s.getCurrent().id(), "peek does not change current");
        PresentedQuestion b = s.commitForward();
        Assert.eq(peek.id(), b.id(), "commit uses prepared peek");
        Assert.isTrue(!a.id().equals(b.id()) || c.size() == 1, "forward different");
        PresentedQuestion back = s.commitPrev();
        Assert.eq(a.id(), back.id(), "prev restores same qid");
        Assert.eq(a.spoken, back.spoken, "prev same spoken");
        Assert.eq(0, s.getHistoryIndex(), "index back at 0");
    }

    private static void testCarouselSkipOncePerQid(Catalog c) {
        QuestionPicker free = new QuestionPicker(c, new Random(102L));
        QuizSession s = new QuizSession("car2", "play", 1000L, free);
        String a = s.getCurrent().id();
        Assert.isTrue(s.markSkippedOnce(a), "first skip marks");
        Assert.isTrue(!s.markSkippedOnce(a), "second mark no-op");
        s.commitForward();
        s.commitPrev();
        Assert.isTrue(s.wasSkippedOnce(a), "still marked after round-trip");
        Assert.isTrue(!s.markSkippedOnce(a), "still once after back/forth");
    }

    private static void testPreparedNextNotCommittedUntilForward(Catalog c) {
        QuestionPicker free = new QuestionPicker(c, new Random(103L));
        QuizSession s = new QuizSession("car3", "play", 1000L, free);
        PresentedQuestion a = s.getCurrent();
        PresentedQuestion peek1 = s.peekOrPrepareNext();
        PresentedQuestion peek2 = s.peekOrPrepareNext();
        Assert.eq(peek1.id(), peek2.id(), "cancel/re-peek reuses prepared");
        Assert.eq(1, s.getHistorySize(), "history unchanged until commit");
        Assert.eq(a.id(), s.getCurrent().id(), "still on A");
        s.commitForward();
        Assert.eq(2, s.getHistorySize(), "history grew on commit");
        Assert.eq(peek1.id(), s.getCurrent().id(), "settled on prepared");
    }

    private static String wrongChoice(PresentedQuestion q) {
        if (q.isTrueFalse()) {
            return q.statementTrue ? PresentedQuestion.CHOICE_FALSE : PresentedQuestion.CHOICE_TRUE;
        }
        for (String ch : q.question.choices) {
            if (!q.isCorrect(ch)) return ch;
        }
        throw new IllegalStateException("no wrong");
    }
}
