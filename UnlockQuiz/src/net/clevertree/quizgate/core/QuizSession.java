package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public final class QuizSession {
    public static final int MAX_WRONG = 3;

    public enum AnswerResult {
        CORRECT_CONTINUE,
        CORRECT_ROUND_DONE,
        /** Single-question round unlock (same as CORRECT_ROUND_DONE when roundSize==1). */
        CORRECT_UNLOCK,
        /**
         * Wrong on multiple-choice: same ask remains (UI hides tiles, then
         * greys that control). True/false and fill-in never return this.
         */
        WRONG_RETRY,
        /** Wrong and advanced to a different ask (fill-in, or pack {@code next}). */
        WRONG_CONTINUE,
        WRONG_CONSOLING
    }

    private final String sessionId;
    private final String trigger;
    private final long startedAt;
    private final QuestionPicker picker;
    private final int roundSize;
    private final int maxWrong;
    private final boolean consolingUnlock;
    private final WrongBehavior wrongBehavior;
    private PresentedQuestion current;
    private int missStreak;
    private int correctInRound;
    private final List<String> questionsShown = new ArrayList<>();
    /** In-session carousel; index is the settled ask. */
    private final List<PresentedQuestion> history = new ArrayList<>();
    private int index;
    /** Peek generated at end of history; appended only on {@link #commitForward()}. */
    private PresentedQuestion preparedNext;
    private final LinkedHashSet<String> skippedOnce = new LinkedHashSet<>();
    private SessionOutcome outcome = SessionOutcome.IN_PROGRESS;
    private long endedAt;
    private boolean ended;

    public QuizSession(String sessionId, String trigger, long startedAt, QuestionPicker picker) {
        this(sessionId, trigger, startedAt, picker, 1, MAX_WRONG, true, WrongBehavior.DISABLE);
    }

    public QuizSession(String sessionId, String trigger, long startedAt, QuestionPicker picker,
                       int roundSize, int maxWrong, boolean consolingUnlock) {
        this(sessionId, trigger, startedAt, picker, roundSize, maxWrong, consolingUnlock,
                WrongBehavior.DISABLE);
    }

    public QuizSession(String sessionId, String trigger, long startedAt, QuestionPicker picker,
                       int roundSize, int maxWrong, boolean consolingUnlock,
                       WrongBehavior wrongBehavior) {
        this.sessionId = sessionId;
        this.trigger = trigger;
        this.startedAt = startedAt;
        this.picker = picker;
        this.roundSize = Math.max(1, roundSize);
        this.maxWrong = Math.max(1, maxWrong);
        this.consolingUnlock = consolingUnlock;
        this.wrongBehavior = wrongBehavior == null ? WrongBehavior.DISABLE : wrongBehavior;
        this.current = picker.first();
        history.add(current);
        index = 0;
        questionsShown.add(current.id());
    }

    /**
     * Resume an in-progress ask (rotation / process restore) without picking a new
     * question. The held {@link PresentedQuestion} stays until answer / carousel commit.
     */
    public static QuizSession continuing(String sessionId, String trigger, long startedAt,
                                         QuestionPicker picker, int roundSize, int maxWrong,
                                         boolean consolingUnlock, PresentedQuestion hold,
                                         int missStreak, int correctInRound) {
        return continuing(sessionId, trigger, startedAt, picker, roundSize, maxWrong,
                consolingUnlock, WrongBehavior.DISABLE, hold, missStreak, correctInRound);
    }

    public static QuizSession continuing(String sessionId, String trigger, long startedAt,
                                         QuestionPicker picker, int roundSize, int maxWrong,
                                         boolean consolingUnlock, WrongBehavior wrongBehavior,
                                         PresentedQuestion hold, int missStreak, int correctInRound) {
        if (hold == null) throw new IllegalArgumentException("hold");
        QuizSession s = new QuizSession(sessionId, trigger, startedAt, picker,
                roundSize, maxWrong, consolingUnlock, wrongBehavior, hold);
        s.missStreak = Math.max(0, missStreak);
        s.correctInRound = Math.max(0, correctInRound);
        return s;
    }

    /** Internal: start with an already-chosen ask (no picker.first()). */
    private QuizSession(String sessionId, String trigger, long startedAt, QuestionPicker picker,
                        int roundSize, int maxWrong, boolean consolingUnlock,
                        WrongBehavior wrongBehavior, PresentedQuestion hold) {
        this.sessionId = sessionId;
        this.trigger = trigger;
        this.startedAt = startedAt;
        this.picker = picker;
        this.roundSize = Math.max(1, roundSize);
        this.maxWrong = Math.max(1, maxWrong);
        this.consolingUnlock = consolingUnlock;
        this.wrongBehavior = wrongBehavior == null ? WrongBehavior.DISABLE : wrongBehavior;
        this.current = hold;
        history.add(hold);
        index = 0;
        questionsShown.add(hold.id());
    }

    public String getSessionId() { return sessionId; }
    public String getTrigger() { return trigger; }
    public long getStartedAt() { return startedAt; }
    public PresentedQuestion getCurrent() { return current; }
    public int getMissStreak() { return missStreak; }
    public int getCorrectInRound() { return correctInRound; }
    public int getRoundSize() { return roundSize; }
    public SessionOutcome getOutcome() { return outcome; }
    public boolean isEnded() { return ended; }
    public List<String> getQuestionsShown() { return questionsShown; }
    public long getEndedAt() { return endedAt; }
    public long durationMs() { return ended ? endedAt - startedAt : 0; }

    public int getHistoryIndex() { return index; }
    public int getHistorySize() { return history.size(); }
    public boolean canGoPrev() { return index > 0; }

    public Set<String> getSkippedOnceIds() {
        return Collections.unmodifiableSet(skippedOnce);
    }

    /**
     * Record that this ask was left unanswered via a committed forward navigate.
     * @return true if this was the first skip for {@code qid} in the session
     */
    public boolean markSkippedOnce(String qid) {
        if (qid == null || qid.isEmpty()) return false;
        return skippedOnce.add(qid);
    }

    public boolean wasSkippedOnce(String qid) {
        return qid != null && skippedOnce.contains(qid);
    }

    /** Neighbor behind the current index, or null at the start. */
    public PresentedQuestion peekPrev() {
        if (index <= 0) return null;
        return history.get(index - 1);
    }

    /**
     * Neighbor ahead: existing history, or a prepared {@link QuestionPicker#nextAfterSkip}
     * peek that is not appended until {@link #commitForward()}.
     */
    public PresentedQuestion peekOrPrepareNext() {
        ensureOpen();
        if (index < history.size() - 1) {
            return history.get(index + 1);
        }
        if (preparedNext == null) {
            PresentedQuestion prev = current;
            preparedNext = picker.nextAfterSkip(
                    prev == null ? null : prev.question,
                    prev == null ? null : prev.format);
        }
        return preparedNext;
    }

    public PresentedQuestion getPreparedNext() {
        return preparedNext;
    }

    /** Settle onto the next ask (history or newly prepared). */
    public PresentedQuestion commitForward() {
        ensureOpen();
        if (index < history.size() - 1) {
            index++;
            current = history.get(index);
            return current;
        }
        if (preparedNext == null) {
            peekOrPrepareNext();
        }
        PresentedQuestion next = preparedNext;
        preparedNext = null;
        if (next == null) {
            throw new IllegalStateException("no next ask to commit");
        }
        history.add(next);
        questionsShown.add(next.id());
        index = history.size() - 1;
        current = next;
        return current;
    }

    /** Settle onto the previous history ask (no regeneration). */
    public PresentedQuestion commitPrev() {
        ensureOpen();
        if (index <= 0) return current;
        index--;
        current = history.get(index);
        return current;
    }

    public AnswerResult answer(String choice, long now) {
        ensureOpen();
        if (current.isCorrect(choice)) {
            correctInRound++;
            if (correctInRound >= roundSize) {
                end(SessionOutcome.CORRECT, now);
                return roundSize == 1 ? AnswerResult.CORRECT_UNLOCK : AnswerResult.CORRECT_ROUND_DONE;
            }
            advanceFromAnswer(picker.nextDifferent(current.id()));
            return AnswerResult.CORRECT_CONTINUE;
        }
        missStreak++;
        if (consolingUnlock && missStreak >= maxWrong) {
            end(SessionOutcome.CONSOLING_UNLOCK, now);
            return AnswerResult.WRONG_CONSOLING;
        }
        // DISABLE retries only multiple-choice. True/false marks the tap and
        // advances. Fill-in (equation) always advances so mash-through on the
        // pad still moves on.
        boolean retrySameAsk = current != null
                && WrongChoiceLockPolicy.retriesSameAskOnWrong(
                        current.isChoice(), current.isTrueFalse());
        if (wrongBehavior == WrongBehavior.DISABLE && retrySameAsk) {
            return AnswerResult.WRONG_RETRY;
        }
        advanceFromAnswer(picker.nextDifferent(current.id()));
        return AnswerResult.WRONG_CONTINUE;
    }

    public WrongBehavior getWrongBehavior() {
        return wrongBehavior;
    }

    /**
     * Child skip → commit forward (stats: skipped). Does not raise miss streak /
     * consoling; soft format bias lives in {@link QuestionPicker#nextAfterSkip}.
     * Kept for tests / callers that want an immediate commit without drag.
     */
    public PresentedQuestion skip() {
        peekOrPrepareNext();
        return commitForward();
    }

    public void bypass(long now) {
        if (ended) return;
        end(SessionOutcome.BYPASS, now);
    }

    private void advanceFromAnswer(PresentedQuestion next) {
        // Drop any uncommitted peek and any forward history past the current slot.
        preparedNext = null;
        while (history.size() > index + 1) {
            history.remove(history.size() - 1);
        }
        history.add(next);
        questionsShown.add(next.id());
        index = history.size() - 1;
        current = next;
    }

    private void end(SessionOutcome o, long now) {
        outcome = o;
        endedAt = now;
        ended = true;
    }

    private void ensureOpen() {
        if (ended) throw new IllegalStateException("session already ended: " + outcome);
    }
}
