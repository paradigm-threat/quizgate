package net.clevertree.quizgate;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import net.clevertree.quizgate.core.AccessPad;
import net.clevertree.quizgate.core.AskMedia;
import net.clevertree.quizgate.core.AnswerHintPolicy;
import net.clevertree.quizgate.core.CountBlocksLayout;
import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.DiagBreadcrumb;
import net.clevertree.quizgate.core.DiagnosticsStore;
import net.clevertree.quizgate.core.CurriculumIds;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.DigitAnswer;
import net.clevertree.quizgate.core.LockLaunchPolicy;
import net.clevertree.quizgate.core.MathPresentation;
import net.clevertree.quizgate.core.PresentedQuestion;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.QuestionPicker;
import net.clevertree.quizgate.core.QuizSession;
import net.clevertree.quizgate.core.QuizUiScale;
import net.clevertree.quizgate.core.RenderFormat;
import net.clevertree.quizgate.core.ScreenLockPolicy;
import net.clevertree.quizgate.core.StatsEvent;
import net.clevertree.quizgate.core.StatsStore;
import net.clevertree.quizgate.core.SystemClock;
import net.clevertree.quizgate.core.TimeEarnPolicy;
import net.clevertree.quizgate.core.WrongBehavior;
import net.clevertree.quizgate.core.WrongChoiceLockPolicy;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.TimeZone;
import java.util.UUID;

public class QuizActivity extends Activity {
    public static final String EXTRA_TRIGGER = "trigger";
    /** Bring existing quiz to front without starting a new round (stats Back). */
    public static final String EXTRA_RESUME_ONLY = "resume_only";
    /** Kid opened QuizGate from the launcher — practice mode, not a soft lock. */
    public static final String TRIGGER_PLAY = "play";
    /** Bundle keys — hold the current ask across process death / unexpected recreate. */
    private static final String STATE_ASK_ACTIVE = "ask_active";
    private static final String STATE_SESSION_ID = "ask_session_id";
    private static final String STATE_TRIGGER = "ask_trigger";
    private static final String STATE_STARTED_AT = "ask_started_at";
    private static final String STATE_MISS = "ask_miss";
    private static final String STATE_CORRECT_IN_ROUND = "ask_correct_in_round";
    private static final String STATE_QID = "ask_qid";
    private static final String STATE_FORMAT = "ask_format";
    private static final String STATE_SPOKEN = "ask_spoken";
    private static final String STATE_DISPLAY = "ask_display";
    private static final String STATE_CORRECT_CHOICE = "ask_correct_choice";
    private static final String STATE_STATEMENT_TRUE = "ask_statement_true";
    private static final String STATE_PLAY_MODE = "ask_play_mode";
    private static final String STATE_SHOWN_AT = "ask_shown_at";
    private static final String STATE_DIGITS = "ask_digits";
    private static final String STATE_CHOICE_ORDER = "ask_choice_order";
    private static final String STATE_DISABLED = "ask_disabled_choices";
    private static final int ERROR_COUNTDOWN_SEC = 3;
    private static final int FAIL_COUNTDOWN_SEC = 6;
    private static final long FADE_MS = 450;
    private static final long PHOTO_FLASH_MS = 280;
    private static final float BALLOON_INFLATED = 1.10f;
    private static final float BALLOON_SUCCESS_INFLATED = 1.16f;
    private static final long BALLOON_INFLATE_MS = 720;
    private static final long BALLOON_RELAX_MS = 880;
    private static final long BALLOON_PAUSE_MS = 280;
    private static final int[] CONFETTI_COLORS = {
            0xFFE74C3C, 0xFFF1C40F, 0xFF2ECC71, 0xFF3498DB,
            0xFFE87A2E, 0xFF9B59B6, 0xFFFF8FB1, 0xFF1ABC9C
    };

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final SystemClock clock = new SystemClock();
    private final Random random = new Random();
    private final MediaGate mediaGate = new MediaGate();
    /** When false (Home leave / play mode), do not yank the child back into the previous app. */
    private boolean restorePreviousApp = true;
    private boolean playMode;
    /** True while historic stats is open — skip Home soft-bypass on leave. */
    private boolean browsingStats;

    private QuizSession session;
    private CurriculumPack activePack;
    private StatsStore stats;
    private Catalog catalog;
    private QuestionPicker picker;
    private boolean finishing;
    private boolean inTransition;
    private boolean mediaResumePending;
    /** Lock exit prep started during success/fail celebration (schedule/grace/restore). */
    private boolean unlockExitPrepared;
    /**
     * Sticky: this activity tore down a Hard lock (grace + reschedule already ran).
     * Used by {@link #completeUnlockExit} for return-to-app after the success hold.
     */
    private boolean lockSessionUnlocked;
    /** Wall clock when current question was shown (for latency_ms). */
    private long questionShownAt;
    /** Standalone rapid-fire jar minutes (play mode only). */
    private TimeEarnPolicy timeEarn;
    private boolean timeEarnActive;
    private long lastAnswerLatencyMs = -1L;
    private boolean lastCorrectTimeEarnApplied;
    private int lastEarnGrantedMinutes;
    private View btnEarnMoreTime;
    /** Control scale (digit pad / tiles) — fit-constrained, not text-boosted. */
    private float uiScale = 1f;
    /** Prompt text scale (header/spoken/symbolic/skip/choice marks); up to 2× controls. */
    private float textScale = 1f;

    private TextView spoken;
    private TextView symbolic;
    private TextView digitAnswerView;
    private View questionBalloon;
    private View balloonTarget;
    private float balloonInflateTo = BALLOON_INFLATED;
    private int balloonCyclesLeft;
    private LinearLayout choices;
    private TextView wrongChoiceOops;
    private LinearLayout digitPad;
    private AskPagerView quizPan;
    private View quizPanel;
    private View quizPeekPanel;
    private TextView peekSpoken;
    private TextView peekSymbolic;
    private View btnAskPrev;
    private View btnAskNext;
    private View quizStatsBar;
    private TextView quizStatsMood;
    private TextView quizStatsAsked;
    private TextView quizStatsRight;
    private boolean balloonRunning;
    private Runnable successEndTick;
    private View transitionOverlay;
    private View transitionScrim;
    private View transitionMessage;
    private FrameLayout confettiLayer;
    private ImageView quizBg;
    private ImageView photoOverlay;
    private ImageView photoOverlayB;
    private TextView transitionTitle;
    private TextView transitionRetryLabel;
    private TextView transitionCountdown;
    private ImageView transitionGateIcon;
    private TextView transitionPlayPrompt;
    private View transitionPlayActions;
    private FrameLayout statsOverlay;
    private AppPrefs prefs;
    private DigitAnswer digitAnswer = new DigitAnswer();
    /** Access-pack equation pad: single-key tries (outcome-only stats). */
    private boolean accessPadMode;
    /** Local wrong-key greys before one session {@link #onChoice} (fill-in advances). */
    private int accessPadFails;
    private static final int ACCESS_PAD_MAX_FAILS = 3;
    private static final long ACCESS_PAD_ERROR_MS = 1000L;
    /** Brief Yes/No mark before unlock chrome or the next ask. */
    private static final long TRUE_FALSE_MARK_MS = 400L;
    /** Delay before forward carousel nav is armed after each settled ask. */
    private static final long NAV_ARM_DELAY_MS = 1000L;
    private Runnable navArmRunnable;
    /**
     * Blocks further answer taps (race + mash) until wrong-choice lock ends or
     * the ask advances. Set at the start of {@link #onChoice}.
     */
    private boolean answerControlsLocked;
    /** ElapsedRealtime deadline; mash taps before this are ignored even if UI lags. */
    private long answerLockUntilElapsed;
    private Runnable wrongChoiceUnlockRunnable;
    private String symbolicTemplate = "";
    private Runnable countdownTick;
    private Runnable pulseAnim;
    private Runnable photoFlashTick;
    private boolean photoFlashUseB;
    private List<Uri> devicePhotos = new ArrayList<>();
    private List<Uri> successPhotos = new ArrayList<>();
    private int successPhotoIndex;
    /** False until the current question gets a correct/wrong tap. */
    private boolean currentAnswered;
    /** Stable MC tile order for the held ask (survives rotate rebind). */
    private List<Integer> heldChoiceOrder;
    /** Wrong choices already greyed on the held ask (MC/TF/pad). */
    private final java.util.LinkedHashSet<String> disabledChoices = new java.util.LinkedHashSet<>();
    /** Per-carousel-slot UI restore (choice order + disabled greys). */
    private final java.util.HashMap<Integer, SlotUiState> slotUiByIndex = new java.util.HashMap<>();

    private final MapColors colors = new MapColors();
    private TextView quizStatsWrong;
    private TextView quizStatsSkipped;

    /** Correct MC tile for idle hints; cleared on rebind/cancel. */
    private Button hintCorrectButton;
    private Runnable restoreHintPulseColors;
    private LinearLayout countBlocksRow;
    private AnswerHintPolicy.Config hintConfig = AnswerHintPolicy.Config.disabled();
    private final Runnable hintSoftPulseTick = this::runHintSoftPulse;
    private final Runnable hintStrongTick = this::runHintStrongReveal;
    private final Runnable hintBlocksTick = this::runHintCountBlocks;
    private boolean previewQuestions;
    private boolean hintStrongDone;
    private boolean hintBlocksDone;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Hide foreign overlays + immersive before content draws.
        OverlayGate.apply(this);
        setContentView(R.layout.activity_quiz);
        UiChrome.routeBack(this, this::handleBack);
        prefs = new AppPrefs(this);
        // Capture previous app if alarm path missed it (e.g. Test quiz / ADB).
        // Always refresh when allowed — detect skips our own package, so a late
        // capture still finds YouTube/games under a long-lived foreground session.
        // Slim skips usage-stats return-to-app entirely.
        if (PerformanceMode.allowReturnToApp(prefs)) {
            ForegroundApp.captureNow(this);
        } else {
            restorePreviousApp = false;
        }
        // Pause YouTube / music / game audio while the quiz is up (required even if
        // overlay/PiP hide is unavailable on the OEM). Alarm path already settled a
        // pre-pause; this reinforces and keeps the sticky resume latch.
        spoken = findViewById(R.id.spoken);
        if (spoken != null) {
            spoken.setOnLongClickListener(v -> {
                openParentsSetup();
                return true;
            });
        }
        symbolic = findViewById(R.id.symbolic);
        digitAnswerView = findViewById(R.id.digit_answer);
        questionBalloon = findViewById(R.id.question_balloon);
        choices = findViewById(R.id.choices);
        wrongChoiceOops = findViewById(R.id.wrong_choice_oops);
        digitPad = findViewById(R.id.digit_pad);
        quizPan = findViewById(R.id.quiz_pan);
        quizPanel = findViewById(R.id.quiz_panel);
        quizPeekPanel = findViewById(R.id.quiz_peek_panel);
        peekSpoken = findViewById(R.id.peek_spoken);
        peekSymbolic = findViewById(R.id.peek_symbolic);
        btnAskPrev = findViewById(R.id.btn_ask_prev);
        btnAskNext = findViewById(R.id.btn_ask_next);
        if (quizPan != null) {
            quizPan.setPages(quizPanel, quizPeekPanel);
            quizPan.setCallback(new AskPagerView.Callback() {
                @Override public boolean canDragForward() {
                    return canNavigateCarousel(true);
                }
                @Override public boolean canDragBack() {
                    return canNavigateCarousel(false);
                }
                @Override public void onPreparePeek(boolean towardNext) {
                    saveCurrentSlotUi();
                    bindPeekForDirection(towardNext);
                }
                @Override public void onCommitForward() {
                    settleCarouselForward();
                }
                @Override public void onCommitPrev() {
                    settleCarouselPrev();
                }
                @Override public void onCancelSwipe() {
                    // Prepared peek retained for reuse; no stats.
                }
            });
        }
        if (btnAskPrev != null) {
            btnAskPrev.setOnClickListener(v -> {
                if (quizPan != null && canNavigateCarousel(false) && !quizPan.isGestureBusy()) {
                    saveCurrentSlotUi();
                    quizPan.animateCommit(false, null);
                }
            });
        }
        if (btnAskNext != null) {
            btnAskNext.setOnClickListener(v -> {
                if (quizPan != null && canNavigateCarousel(true) && !quizPan.isGestureBusy()) {
                    saveCurrentSlotUi();
                    quizPan.animateCommit(true, null);
                }
            });
        }
        quizStatsBar = findViewById(R.id.quiz_stats_bar);
        refreshUiScale();
        applyQuizChrome();
        applyQuizTypeScale();
        // Fire-and-forget: upload any missing day batches (weeks/months OK).
        // Profile pull is unlock/Setup-primary; fresh quiz start pulls below when no hold.
        Diag.syncDayBatchesOnOpen(this);
        quizStatsMood = findViewById(R.id.quiz_stats_mood);
        quizStatsAsked = findViewById(R.id.quiz_stats_asked);
        quizStatsRight = findViewById(R.id.quiz_stats_right);
        quizStatsWrong = findViewById(R.id.quiz_stats_wrong);
        quizStatsSkipped = findViewById(R.id.quiz_stats_skipped);
        quizBg = findViewById(R.id.quiz_bg);
        transitionOverlay = findViewById(R.id.transition_overlay);
        transitionScrim = findViewById(R.id.transition_scrim);
        transitionMessage = findViewById(R.id.transition_message);
        confettiLayer = findViewById(R.id.confetti_layer);
        photoOverlay = findViewById(R.id.photo_overlay);
        photoOverlayB = findViewById(R.id.photo_overlay_b);
        devicePhotos = PhotoLibrary.listForQuiz(this, true);
        applyQuizBackground();
        transitionTitle = findViewById(R.id.transition_title);
        transitionRetryLabel = findViewById(R.id.transition_retry_label);
        transitionCountdown = findViewById(R.id.transition_countdown);
        transitionGateIcon = findViewById(R.id.transition_gate_icon);
        transitionPlayPrompt = findViewById(R.id.transition_play_prompt);
        transitionPlayActions = findViewById(R.id.transition_play_actions);
        btnEarnMoreTime = findViewById(R.id.btn_earn_more_time);
        if (btnEarnMoreTime != null) {
            btnEarnMoreTime.setOnClickListener(v -> onEarnMoreTime());
        }
        findViewById(R.id.btn_ask_another).setOnClickListener(v -> askAnotherQuestion());
        findViewById(R.id.btn_quit_play).setOnClickListener(v -> quitPlay());
        findViewById(R.id.btn_play_parents).setOnClickListener(v -> openParentsSetup());
        findViewById(R.id.btn_view_stats).setOnClickListener(v -> openStatsHistory());
        statsOverlay = findViewById(R.id.stats_overlay);

        String trigger = getIntent() != null ? getIntent().getStringExtra(EXTRA_TRIGGER) : "interval";
        if (trigger == null) trigger = "interval";
        QuizLaunch.cancelNotification(this);
        // Resume-only intents (legacy StatsActivity Back) must not start a new round
        if (getIntent() != null && getIntent().getBooleanExtra(EXTRA_RESUME_ONLY, false)) {
            playMode = true;
            restorePreviousApp = false;
            return;
        }
        if (!TRIGGER_PLAY.equals(trigger)) {
            Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                    clock.nowMillis(), TimeZone.getDefault(), DiagnosticsStore.KIND_LAUNCH_OK,
                    trigger, "lock", prefs.nextAlarmAt(), prefs.getIntervalMs(), prefs.getJitterMs(),
                    prefs.getResumePackage() != null, "path=activity_visible"));
        }
        playMode = TRIGGER_PLAY.equals(trigger);
        if (playMode) {
            // Practice must never activate Hard confine (clear stale session from a prior lock).
            HardGate.clearSessionQuiet(this);
            resetTimeEarnSession();
        }
        if (playMode || !PerformanceMode.allowReturnToApp(prefs)) {
            restorePreviousApp = false;
        }
        if (getIntent() != null && getIntent().hasExtra("interval_ms")) {
            long ms = getIntent().getLongExtra("interval_ms", 0);
            if (ms > 0) prefs.setIntervalMs(ms);
        }
        if (getIntent() != null && getIntent().hasExtra("jitter_ms")) {
            long ms = getIntent().getLongExtra("jitter_ms", -1);
            if (ms >= 0) prefs.setJitterMs(ms);
        }
        if (getIntent() != null && getIntent().hasExtra("math_entry")) {
            prefs.setMathEntryMode(getIntent().getStringExtra("math_entry"));
        }

        stats = Diag.stats(this);
        boolean hadHeldAsk = prefs != null && prefs.hasHeldAsk();
        // Fresh session: apply deferred tip curriculum before loading the pack/catalog.
        if (!hadHeldAsk) {
            net.clevertree.quizgate.telemetry.RemoteSettingsPull.applyPendingIfSafe(this);
        }
        if (!loadEligibleQuestions()) return;
        if (!playMode) HardGate.startSession(this);
        mediaGate.pauseForQuiz(this);
        picker = newPicker();
        if (previewQuestions && getIntent() != null && getIntent().hasExtra("force_qid")) {
            picker.preferFirst(getIntent().getStringExtra("force_qid"));
        }
        if (previewQuestions && getIntent() != null && getIntent().hasExtra("render_format")) {
            RenderFormat forced = RenderFormat.fromId(getIntent().getStringExtra("render_format"));
            if (forced != null) picker.preferFormat(forced);
        } else if (previewQuestions && trigger != null && trigger.startsWith("adb_")) {
            // Digit-pad / MC e2e stays on equation entry UI.
            picker.preferFormat(RenderFormat.EQUATION);
        }
        // Rotation / process restore: keep the same ask until answered — never startRound.
        // A lock launch must not restore a leftover practice ask.
        if (savedInstanceState != null && restoreHeldAsk(savedInstanceState)) {
            if (!LockLaunchPolicy.shouldDropHeldPracticeAsk(trigger, playMode)) {
                return;
            }
            dropHeldPracticeAskForLock();
        }
        if (hadHeldAsk && restoreHeldAskFromPrefs()) {
            if (!LockLaunchPolicy.shouldDropHeldPracticeAsk(trigger, playMode)) {
                // Held ask: do not pull/apply curriculum mid-question.
                return;
            }
            dropHeldPracticeAskForLock();
        }
        // Background tip pull for next sessions; current pick uses prefs after pending apply.
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.maybePullAsync(this, "quiz_start");
        startRound(trigger);
    }

    @Override public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Manifest configChanges keeps this instance alive; re-fit chrome for land/port
        // without picking a new question.
        OverlayGate.apply(this);
        refreshUiScale();
        applyQuizChrome();
        applyQuizTypeScale();
        if (session == null || session.isEnded() || finishing || inTransition) return;
        PresentedQuestion cur = session.getCurrent();
        if (cur == null) return;
        // Persist before any view rebuild — OEM recreate mid-rotate still recovers.
        persistHeldAsk();
        String digits = digitAnswer != null ? digitAnswer.value() : "";
        boolean reveal = quizPanel == null || quizPanel.getVisibility() == View.VISIBLE;
        // Rebind same PresentedQuestion (stable choice order + disabled set).
        bindQuestion(cur, reveal);
        restoreDigitBuffer(digits);
        reapplyDisabledChoices();
        Log.i(AlarmScheduler.TAG, "configChanged held qid=" + cur.id()
                + " format=" + (cur.format != null ? cur.format.id : ""));
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        persistHeldAsk();
        if (session == null || session.isEnded() || finishing) return;
        PresentedQuestion cur = session.getCurrent();
        if (cur == null || cur.question == null) return;
        outState.putBoolean(STATE_ASK_ACTIVE, true);
        outState.putString(STATE_SESSION_ID, session.getSessionId());
        outState.putString(STATE_TRIGGER, session.getTrigger());
        outState.putLong(STATE_STARTED_AT, session.getStartedAt());
        outState.putInt(STATE_MISS, session.getMissStreak());
        outState.putInt(STATE_CORRECT_IN_ROUND, session.getCorrectInRound());
        outState.putString(STATE_QID, cur.id());
        outState.putString(STATE_FORMAT, cur.format != null ? cur.format.id : "");
        outState.putString(STATE_SPOKEN, cur.spoken);
        outState.putString(STATE_DISPLAY, cur.displaySymbolic);
        outState.putString(STATE_CORRECT_CHOICE, cur.correctChoice);
        outState.putBoolean(STATE_STATEMENT_TRUE, cur.statementTrue);
        outState.putBoolean(STATE_PLAY_MODE, playMode);
        outState.putLong(STATE_SHOWN_AT, questionShownAt);
        if (digitAnswer != null && !digitAnswer.isEmpty()) {
            outState.putString(STATE_DIGITS, digitAnswer.value());
        }
        if (heldChoiceOrder != null && !heldChoiceOrder.isEmpty()) {
            outState.putIntegerArrayList(STATE_CHOICE_ORDER, new ArrayList<>(heldChoiceOrder));
        }
        if (!disabledChoices.isEmpty()) {
            outState.putStringArrayList(STATE_DISABLED,
                    new ArrayList<>(disabledChoices));
        }
    }

    /**
     * Rebuild session + UI for the saved ask. Returns false if the bundle is incomplete
     * so the caller can fall through to {@link #startRound}.
     */
    private boolean restoreHeldAsk(Bundle state) {
        if (state == null || !state.getBoolean(STATE_ASK_ACTIVE, false)) return false;
        ArrayList<Integer> order = state.getIntegerArrayList(STATE_CHOICE_ORDER);
        if (order != null) heldChoiceOrder = new ArrayList<>(order);
        ArrayList<String> disabled = state.getStringArrayList(STATE_DISABLED);
        disabledChoices.clear();
        if (disabled != null) disabledChoices.addAll(disabled);
        return applyHeldAsk(
                state.getString(STATE_SESSION_ID),
                state.getString(STATE_TRIGGER),
                state.getLong(STATE_STARTED_AT, clock.nowMillis()),
                state.getInt(STATE_MISS, 0),
                state.getInt(STATE_CORRECT_IN_ROUND, 0),
                state.getBoolean(STATE_PLAY_MODE, playMode),
                state.getString(STATE_QID),
                state.getString(STATE_FORMAT),
                state.getString(STATE_SPOKEN),
                state.getString(STATE_DISPLAY),
                state.getString(STATE_CORRECT_CHOICE),
                state.getBoolean(STATE_STATEMENT_TRUE, true),
                state.getLong(STATE_SHOWN_AT, clock.nowMillis()),
                state.getString(STATE_DIGITS, ""),
                "bundle");
    }

    private boolean restoreHeldAskFromPrefs() {
        if (prefs == null || !prefs.hasHeldAsk()) return false;
        String orderCsv = prefs.getHeldAskChoiceOrder();
        heldChoiceOrder = parseChoiceOrderCsv(orderCsv);
        disabledChoices.clear();
        return applyHeldAsk(
                prefs.getHeldAskSessionId(),
                prefs.getHeldAskTrigger(),
                prefs.getHeldAskStartedAt(),
                prefs.getHeldAskMiss(),
                prefs.getHeldAskCorrectInRound(),
                prefs.getHeldAskPlay(),
                prefs.getHeldAskQid(),
                prefs.getHeldAskFormat(),
                prefs.getHeldAskSpoken(),
                prefs.getHeldAskDisplay(),
                prefs.getHeldAskCorrect(),
                prefs.getHeldAskStatementTrue(),
                prefs.getHeldAskShownAt(),
                "",
                "prefs");
    }

    private boolean applyHeldAsk(String sessionId, String trigger, long startedAt,
                                 int miss, int correctInRound, boolean play,
                                 String qid, String formatId, String spoken, String display,
                                 String correctChoice, boolean statementTrue, long shownAt,
                                 String digits, String source) {
        if (play != playMode || qid == null || qid.isEmpty() || catalog == null) return false;
        Question q = catalog.byId(qid);
        if (q == null) return false;
        RenderFormat fmt = RenderFormat.fromId(formatId);
        if (fmt == null) fmt = RenderFormat.EQUATION;
        PresentedQuestion hold = new PresentedQuestion(
                q, fmt,
                display != null ? display : q.symbolic,
                spoken != null ? spoken : q.spoken,
                correctChoice != null ? correctChoice : q.correct,
                statementTrue);
        if (sessionId == null || sessionId.isEmpty()) sessionId = UUID.randomUUID().toString();
        if (trigger == null || trigger.isEmpty()) trigger = "interval";
        if (startedAt <= 0L) startedAt = clock.nowMillis();
        int roundSize = ScreenLockPolicy.lockRoundSize();
        int maxWrong = activePack != null ? activePack.maxWrong : QuizSession.MAX_WRONG;
        boolean consoling = activePack == null || activePack.consolingUnlock;
        WrongBehavior wrong = WrongBehavior.fromId(
                activePack != null ? activePack.wrongBehavior : null);
        playMode = play;
        session = QuizSession.continuing(
                sessionId, trigger, startedAt, picker, roundSize, maxWrong, consoling, wrong,
                hold, miss, correctInRound);
        finishing = false;
        unlockExitPrepared = false;
        inTransition = false;
        currentAnswered = false;
        questionShownAt = shownAt > 0L ? shownAt : clock.nowMillis();
        bindQuestion(hold);
        restoreDigitBuffer(digits);
        reapplyDisabledChoices();
        persistHeldAsk();
        Log.i(AlarmScheduler.TAG, "quiz ask held across recreate via=" + source
                + " qid=" + qid + " format=" + fmt.id);
        return true;
    }

    private void persistHeldAsk() {
        if (prefs == null || session == null || session.isEnded() || finishing) return;
        PresentedQuestion cur = session.getCurrent();
        if (cur == null || cur.question == null) return;
        prefs.holdActiveAsk(
                session.getSessionId(),
                session.getTrigger(),
                session.getStartedAt(),
                session.getMissStreak(),
                session.getCorrectInRound(),
                playMode,
                cur.id(),
                cur.format != null ? cur.format.id : "",
                cur.spoken,
                cur.displaySymbolic,
                cur.correctChoice,
                cur.statementTrue,
                questionShownAt,
                choiceOrderCsv());
    }

    private void clearHeldAsk() {
        heldChoiceOrder = null;
        disabledChoices.clear();
        if (prefs != null) prefs.clearHeldAsk();
        // Safe now: apply tip curriculum deferred while the ask was held.
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.applyPendingIfSafe(this);
    }

    private String choiceOrderCsv() {
        if (heldChoiceOrder == null || heldChoiceOrder.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < heldChoiceOrder.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(heldChoiceOrder.get(i));
        }
        return sb.toString();
    }

    private static List<Integer> parseChoiceOrderCsv(String csv) {
        if (csv == null || csv.isEmpty()) return null;
        List<Integer> out = new ArrayList<>();
        for (String p : csv.split(",")) {
            try {
                out.add(Integer.parseInt(p.trim()));
            } catch (NumberFormatException ignored) {}
        }
        return out.isEmpty() ? null : out;
    }

    private void reapplyDisabledChoices() {
        if (disabledChoices.isEmpty()) return;
        for (String c : new ArrayList<>(disabledChoices)) {
            disableWrongControl(findChoiceButton(c), c);
        }
    }

    private Button findChoiceButton(String choice) {
        if (choice == null) return null;
        if (choices != null) {
            Button b = findButtonWithChoice(choices, choice);
            if (b != null) return b;
        }
        if (digitPad != null) {
            return findButtonWithChoice(digitPad, choice);
        }
        return null;
    }

    private Button findButtonWithChoice(ViewGroup root, String choice) {
        for (int i = 0; i < root.getChildCount(); i++) {
            View child = root.getChildAt(i);
            if (child instanceof ViewGroup) {
                Button nested = findButtonWithChoice((ViewGroup) child, choice);
                if (nested != null) return nested;
            }
            if (child instanceof Button) {
                Object tag = child.getTag(R.id.quiz_choice_token);
                if (choice.equals(tag)) return (Button) child;
                // Access pad / digit keys: text matches token.
                CharSequence t = ((Button) child).getText();
                if (t != null && AccessPad.normalizeToken(t.toString())
                        .equals(AccessPad.normalizeToken(choice))) {
                    return (Button) child;
                }
            }
        }
        return null;
    }

    private void restoreDigitBuffer(String digits) {
        if (digits == null || digits.isEmpty() || digitAnswer == null) return;
        digitAnswer.clear();
        for (int i = 0; i < digits.length(); i++) {
            char c = digits.charAt(i);
            if (c >= '0' && c <= '9') digitAnswer.press(c - '0');
        }
        refreshSymbolic();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent == null) return;
        // StatsActivity Back — restore this instance without restarting a round
        if (intent.getBooleanExtra(EXTRA_RESUME_ONLY, false)) {
            browsingStats = false;
            return;
        }
        String trigger = intent.getStringExtra(EXTRA_TRIGGER);
        if (trigger == null || trigger.isEmpty()) trigger = "interval";
        boolean adbForce = trigger.startsWith("adb_");
        boolean sessionUnended = session != null && !session.isEnded();
        // Mid-ask: never replace a Hard question (rotate/a11y reorder). Practice
        // yields to a lock launch so the gate still opens.
        if (LockLaunchPolicy.shouldHoldUnfinishedAsk(
                playMode, sessionUnended, finishing, trigger, adbForce)) {
            Log.i(AlarmScheduler.TAG, "onNewIntent ignored — ask held qid="
                    + (session.getCurrent() != null ? session.getCurrent().id() : "?")
                    + " trigger=" + trigger);
            return;
        }
        if (LockLaunchPolicy.shouldTakeOverForLock(trigger, playMode, finishing)) {
            takeOverForLock(trigger, intent, adbForce);
            return;
        }
        if (finishing || inTransition) return;
        playMode = TRIGGER_PLAY.equals(trigger);
        if (playMode) {
            HardGate.clearSessionQuiet(this);
            restorePreviousApp = false;
        }
        if (intent.hasExtra("math_entry")) {
            prefs.setMathEntryMode(intent.getStringExtra("math_entry"));
        }
        if (adbForce) {
            if (!loadEligibleQuestions()) return;
            picker = newPicker();
            if (previewQuestions && intent.hasExtra("force_qid")) {
                picker.preferFirst(intent.getStringExtra("force_qid"));
            }
            if (previewQuestions) picker.preferFormat(RenderFormat.EQUATION);
            if (!playMode) HardGate.startSession(this);
            startRound(trigger);
            return;
        }
        if (LockLaunchPolicy.isLockTrigger(trigger)) {
            startLockRound(trigger, null);
            return;
        }
        if (TRIGGER_PLAY.equals(trigger) && (session == null || session.isEnded())) {
            if (!loadEligibleQuestions()) return;
            picker = newPicker();
            resetTimeEarnSession();
            startRound(TRIGGER_PLAY);
        }
    }

    /**
     * Drop leftover practice / play-choice chrome and open a Hard lock ask.
     * Unfinished Hard asks never reach here — they stay held.
     */
    private void takeOverForLock(String trigger, Intent intent, boolean adbForce) {
        Log.i(AlarmScheduler.TAG, "lock takeover from practice trigger=" + trigger);
        persistPlaySessionForLockTakeover();
        cancelPlayChromeForLockTakeover();
        playMode = false;
        lockSessionUnlocked = false;
        unlockExitPrepared = false;
        finishing = false;
        restorePreviousApp = PerformanceMode.allowReturnToApp(prefs);
        if (PerformanceMode.allowReturnToApp(prefs)) {
            ForegroundApp.captureNow(this);
        }
        if (intent != null && intent.hasExtra("math_entry")) {
            prefs.setMathEntryMode(intent.getStringExtra("math_entry"));
        }
        startLockRound(trigger, adbForce ? intent : null);
    }

    private void startLockRound(String trigger, Intent diagnostic) {
        playMode = false;
        if (!loadEligibleQuestions()) return;
        HardGate.startSession(this);
        if (stats == null) stats = Diag.stats(this);
        picker = newPicker();
        if (diagnostic != null && previewQuestions) {
            picker.preferFirst(diagnostic.getStringExtra("force_qid"));
            picker.preferFormat(RenderFormat.EQUATION);
        }
        startRound(trigger);
    }

    private boolean loadEligibleQuestions() {
        CatalogLoader.Selection selection = CatalogLoader.select(this, !playMode);
        if (selection == null) {
            HardGate.clearSessionQuiet(this);
            clearHeldAsk();
            mediaGate.resumeAfterQuiz(this);
            android.widget.Toast.makeText(this, R.string.curriculum_none_available, android.widget.Toast.LENGTH_LONG).show();
            if (playMode) startActivity(new Intent(this, SetupActivity.class));
            finish();
            return false;
        }
        activePack = selection.pack;
        catalog = selection.catalog;
        previewQuestions = selection.preview;
        return true;
    }

    private void persistPlaySessionForLockTakeover() {
        if (!playMode || session == null || stats == null) return;
        try {
            if (!session.isEnded()) {
                PresentedQuestion cur = session.getCurrent();
                if (!currentAnswered && cur != null) {
                    logPresented("skipped", cur, "", session.getMissStreak());
                    currentAnswered = true;
                }
                session.bypass(clock.nowMillis());
            }
            stats.appendSession(session);
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "lock takeover persist play", e);
        }
    }

    private void cancelPlayChromeForLockTakeover() {
        hideStatsOverlay();
        hidePlayChoiceChrome();
        stopPhotoFlash();
        stopBalloonPulse();
        stopFailPulse();
        if (successEndTick != null) {
            handler.removeCallbacks(successEndTick);
            successEndTick = null;
        }
        inTransition = false;
        if (transitionOverlay != null) {
            transitionOverlay.animate().cancel();
            transitionOverlay.setVisibility(View.GONE);
            transitionOverlay.setAlpha(0f);
        }
        if (quizPanel != null) {
            quizPanel.animate().cancel();
            quizPanel.setVisibility(View.VISIBLE);
            quizPanel.setAlpha(1f);
        }
        resetTimeEarnSession();
        clearHeldAsk();
    }

    /** Lock launch found a leftover practice hold — discard it and start Hard. */
    private void dropHeldPracticeAskForLock() {
        Log.i(AlarmScheduler.TAG, "lock launch dropped held practice ask");
        abandonHeldAskIfOpen();
        clearHeldAsk();
        session = null;
        playMode = false;
        restorePreviousApp = PerformanceMode.allowReturnToApp(prefs);
        HardGate.startSession(this);
    }

    @Override protected void onResume() {
        super.onResume();
        OverlayGate.onFocus(this);
        applyQuizChrome();
        applyQuizTypeScale();
        if (browsingStats) browsingStats = false;
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) OverlayGate.onFocus(this);
    }

    private void startRound(String trigger) {
        // Lock / wake / interval: one correct unlocks — never stack multi-question jails.
        // Play (widget): also one question so success can offer "another".
        int roundSize = ScreenLockPolicy.lockRoundSize();
        WrongBehavior wrong = WrongBehavior.fromId(
                activePack != null ? activePack.wrongBehavior : null);
        abandonHeldAskIfOpen();
        clearHeldAsk();
        slotUiByIndex.clear();
        heldChoiceOrder = null;
        disabledChoices.clear();
        session = new QuizSession(UUID.randomUUID().toString(), trigger, clock.nowMillis(), picker,
                roundSize, activePack.maxWrong, activePack.consolingUnlock, wrong);
        finishing = false;
        unlockExitPrepared = false;
        inTransition = false;
        currentAnswered = false;
        String sessionType = playMode ? StatsStore.SESSION_PLAY : StatsStore.SESSION_LOCK;
        Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                clock.nowMillis(), TimeZone.getDefault(), DiagnosticsStore.KIND_QUIZ_STARTED,
                trigger, sessionType, prefs.nextAlarmAt(), prefs.getIntervalMs(), prefs.getJitterMs(),
                prefs.getResumePackage() != null, ""));
        logPresented("shown", session.getCurrent(), "", 0);
        bindQuestion(session.getCurrent());
        persistHeldAsk();
    }

    @Override protected void onStop() {
        super.onStop();
        // After unlock, activity is finishing — resume media once we're in background
        if (mediaResumePending || finishing || unlockExitPrepared) {
            mediaResumePending = false;
            mediaGate.resumeAfterQuiz(this);
        } else if (!playMode && HardGate.isHardLockActive(this)) {
            // Second belt if leave-hint was skipped (some OEM Home paths).
            // Never reintercept when the display is off — that would wake the tablet.
            handler.postDelayed(() -> {
                if (!ScreenLockGate.isInteractive(QuizActivity.this)) {
                    Log.i(AlarmScheduler.TAG, "on_stop reintercept skipped — screen off");
                    return;
                }
                HardGate.bringQuizToFront(QuizActivity.this, "on_stop");
            }, 500L);
        }
    }

    @Override protected void onDestroy() {
        stopBalloonPulse();
        cancelNavArm();
        if (mediaResumePending) {
            mediaResumePending = false;
            mediaGate.resumeAfterQuiz(this);
        }
        handler.removeCallbacksAndMessages(null);
        // Abandoned lock quiz (process death / unfinished) — keep the schedule chain alive.
        if (!playMode && !finishing && prefs != null && prefs.isArmed()) {
            try {
                AlarmScheduler.ensureNextInterval(this, "on_destroy");
            } catch (Exception e) {
                Log.e(AlarmScheduler.TAG, "ensure on destroy", e);
            }
        }
        super.onDestroy();
    }

    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Navigating to historic stats is not a Home leave
        if (browsingStats) return;
        if (finishing) return;
        // After Hard unlock the activity auto-finishes; leftover playMode is practice.
        if (lockSessionUnlocked && playMode) {
            quitPlay();
            return;
        }
        if (inTransition || session == null || session.isEnded()) return;
        // Lock: do not bypass — Accessibility (and a leave-hint belt) reopen quiz.
        if (!playMode) {
            restorePreviousApp = false;
            // Belt-and-suspenders when a11y is unbound/slow (Samsung user builds often need a
            // manual Accessibility toggle even after settings put). Debounced in HardGate.
            if (HardGate.isHardLockActive(this)) {
                handler.postDelayed(() -> HardGate.bringQuizToFront(this, "leave_hint"), 400L);
            }
            return;
        }
        // Play (widget / Setup practice): Home leaves freely.
        restorePreviousApp = false;
        finishWithBypass();
    }

    @Override public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (statsOverlay != null && statsOverlay.getVisibility() == View.VISIBLE) {
            hideStatsOverlay();
            return;
        }
        // Hard unlock auto-finishes; leftover playMode after teardown is practice.
        if (!finishing && lockSessionUnlocked && playMode) {
            quitPlay();
            return;
        }
        if (!finishing && !inTransition && session != null && !session.isEnded()) {
            if (!playMode) {
                // Lock: ignore Back; Accessibility keeps the quiz foreground.
                return;
            }
            // Play mode: leave freely (no Hard confine).
            restorePreviousApp = false;
            finishWithBypass();
        } else if (!inTransition) {
            finish();
        }
    }

    private void bindQuestion(PresentedQuestion presented) {
        bindQuestion(presented, true);
    }

    /**
     * @param reveal when false, keep the panel invisible and leave any transition
     *               overlay up — used so retry fade-out reveals the <em>next</em> ask
     *               instead of flashing the previous one.
     */
    private void bindQuestion(PresentedQuestion presented, boolean reveal) {
        cancelWrongChoiceLockout();
        hideWrongChoiceOops();
        cancelAnswerHints();
        Question q = presented.question;
        spoken.setText(presented.spoken);
        digitAnswer = new DigitAnswer();
        accessPadMode = false;
        accessPadFails = 0;
        boolean trueFalse = presented.isTrueFalse();
        boolean choiceFormat = presented.isChoice();
        boolean accessEq = !trueFalse && !choiceFormat && AccessPad.isAccessType(q);
        // Access equation always uses the pad (rush blocker). Math: digit pad when preferred.
        boolean digitMode = accessEq
                || (!trueFalse && !choiceFormat
                && "math".equals(q.type) && prefs.useDigitPadForMath());
        if (presented.displaySymbolic != null && !presented.displaySymbolic.isEmpty()) {
            // Prefer ask-time display (access _ blank / true-false → claim); not raw catalog.
            symbolicTemplate = presented.displaySymbolic;
            symbolic.setVisibility(View.VISIBLE);
            if (trueFalse) {
                symbolic.setText(presented.displaySymbolic);
            } else {
                refreshSymbolic();
            }
        } else {
            symbolicTemplate = "";
            symbolic.setVisibility(View.GONE);
        }
        choices.removeAllViews();
        digitPad.removeAllViews();
        if (trueFalse) {
            digitPad.setVisibility(View.GONE);
            digitAnswerView.setVisibility(View.GONE);
            choices.setVisibility(View.VISIBLE);
            buildTrueFalseChoices();
        } else if (digitMode) {
            choices.setVisibility(View.GONE);
            digitPad.setVisibility(View.VISIBLE);
            digitAnswerView.setVisibility(View.VISIBLE);
            refreshDigitAnswer();
            if (accessEq) {
                accessPadMode = true;
                buildAccessPad(q);
            } else {
                buildDigitPad();
            }
        } else {
            // EQUATION with math_entry=multiple_choice, or RenderFormat.CHOICE
            digitPad.setVisibility(View.GONE);
            digitAnswerView.setVisibility(View.GONE);
            choices.setVisibility(View.VISIBLE);
            buildMultipleChoice(q);
        }
        currentAnswered = false;
        applyQuizTypeScale();
        refreshQuizDayStats();
        if (reveal) {
            scheduleNavArm();
            quizPanel.setVisibility(View.VISIBLE);
            quizPanel.setAlpha(1f);
            hideTransitionOverlayImmediate();
            if (PerformanceMode.allowRichMotion(prefs)) {
                startBalloonPulse(questionBalloon, BALLOON_INFLATED, 3);
            }
            // MC, pad, and T/F all share the idle correct-control pulse.
            scheduleAnswerHints(q);
        } else {
            // Laid out under the overlay; caller reveals after fade-out.
            cancelNavArm();
            setForwardNavArmed(false);
            quizPanel.setVisibility(View.VISIBLE);
            quizPanel.setAlpha(0f);
        }
    }

    private void refreshUiScale() {
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        int statsReserve = dp(56);
        if (quizStatsBar != null && quizStatsBar.getHeight() > 0) {
            ViewGroup.MarginLayoutParams mlp = quizStatsBar.getLayoutParams()
                    instanceof ViewGroup.MarginLayoutParams
                    ? (ViewGroup.MarginLayoutParams) quizStatsBar.getLayoutParams()
                    : null;
            int margins = mlp == null ? dp(16) : mlp.topMargin + mlp.bottomMargin;
            statsReserve = quizStatsBar.getHeight() + margins;
        }
        // Controls keep today's size; prompt text targets 2× then caps to viewport.
        QuizUiScale.Scales scales = QuizUiScale.scalesToFit(
                dm.widthPixels, dm.heightPixels, dm.density, statsReserve);
        uiScale = scales.control;
        textScale = scales.text;
    }

    /** Cap prompt SP so a string never exceeds the quiz column width. */
    private float fitPromptSp(float desiredSp, CharSequence sample) {
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        int colW = QuizUiScale.columnWidthPx(dm.widthPixels, uiScale);
        String s = sample == null ? "" : sample.toString();
        float approx = QuizUiScale.spFitWidthApprox(
                desiredSp, colW, dm.density, s.length());
        if (s.isEmpty() || colW <= 0) return approx;
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setTextSize(approx * dm.density);
        if (paint.measureText(s) <= colW) return approx;
        float lo = 8f;
        float hi = approx;
        float best = 8f;
        for (int i = 0; i < 24; i++) {
            float mid = (lo + hi) * 0.5f;
            paint.setTextSize(mid * dm.density);
            if (paint.measureText(s) <= colW) {
                best = mid;
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return best;
    }

    /** Size header/question/skip to the fit-constrained text scale; pad stays on uiScale. */
    private void applyQuizTypeScale() {
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean compact = QuizUiScale.useCompactChrome(
                dm.widthPixels, dm.heightPixels, dens);
        TextView header = findViewById(R.id.header);
        if (header != null) {
            float sp = QuizUiScale.sp(compact ? 18f : 26f, textScale);
            header.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                    fitPromptSp(sp, header.getText()));
        }
        if (spoken != null) {
            float sp = QuizUiScale.sp(compact ? 20f : 28f, textScale);
            spoken.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                    fitPromptSp(sp, spoken.getText()));
        }
        if (symbolic != null) {
            float sp = QuizUiScale.sp(compact ? 24f : 36f, textScale);
            symbolic.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                    fitPromptSp(sp, symbolic.getText()));
        }
        if (digitAnswerView != null) {
            float sp = QuizUiScale.sp(compact ? 32f : 44f, textScale);
            digitAnswerView.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                    fitPromptSp(sp, digitAnswerView.getText()));
            digitAnswerView.setMinHeight(QuizUiScale.scaledDp(
                    compact ? 36 : 48, textScale, dens));
        }
        if (wrongChoiceOops != null) {
            float sp = QuizUiScale.sp(compact ? 18f : 24f, textScale);
            wrongChoiceOops.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                    fitPromptSp(sp, wrongChoiceOops.getText()));
        }
        refreshAskNavChrome();
    }

    private static final class SlotUiState {
        final List<Integer> choiceOrder;
        final java.util.LinkedHashSet<String> disabled;
        SlotUiState(List<Integer> order, java.util.LinkedHashSet<String> disabled) {
            this.choiceOrder = order == null ? null : new ArrayList<>(order);
            this.disabled = disabled == null
                    ? new java.util.LinkedHashSet<>()
                    : new java.util.LinkedHashSet<>(disabled);
        }
    }

    private boolean canNavigateCarousel(boolean forward) {
        if (session == null || session.isEnded() || finishing || inTransition || currentAnswered) {
            return false;
        }
        if (isAnswerTapLocked()) return false;
        if (quizPan != null && quizPan.isGestureBusy()) return false;
        if (forward) {
            return quizPan == null || quizPan.isForwardArmed();
        }
        return session.canGoPrev();
    }

    private void bindPeekForDirection(boolean towardNext) {
        if (session == null) return;
        PresentedQuestion peek = towardNext
                ? session.peekOrPrepareNext()
                : session.peekPrev();
        bindPeekQuestion(peek);
    }

    private void bindPeekQuestion(PresentedQuestion q) {
        if (peekSpoken == null) return;
        if (q == null) {
            peekSpoken.setText("");
            if (peekSymbolic != null) {
                peekSymbolic.setText("");
                peekSymbolic.setVisibility(View.GONE);
            }
            return;
        }
        peekSpoken.setText(q.spoken);
        if (peekSymbolic != null) {
            if (q.displaySymbolic != null && !q.displaySymbolic.isEmpty()) {
                peekSymbolic.setText(q.displaySymbolic);
                peekSymbolic.setVisibility(View.VISIBLE);
            } else {
                peekSymbolic.setText("");
                peekSymbolic.setVisibility(View.GONE);
            }
        }
    }

    private void saveCurrentSlotUi() {
        if (session == null) return;
        int idx = session.getHistoryIndex();
        slotUiByIndex.put(idx, new SlotUiState(heldChoiceOrder, disabledChoices));
    }

    private void restoreSlotUi(int idx) {
        SlotUiState st = slotUiByIndex.get(idx);
        heldChoiceOrder = null;
        disabledChoices.clear();
        if (st != null) {
            heldChoiceOrder = st.choiceOrder;
            disabledChoices.addAll(st.disabled);
        }
    }

    /** Committed forward settle: skip once if leaving unanswered, then bind neighbor. */
    private void settleCarouselForward() {
        if (session == null || session.isEnded() || finishing || inTransition) return;
        PresentedQuestion leaving = session.getCurrent();
        if (leaving == null) return;
        saveCurrentSlotUi();
        cancelAnswerHints();
        cancelNavArm();
        setDigitPadEnabled(false);
        if (!currentAnswered && session.markSkippedOnce(leaving.id())) {
            if (playMode && timeEarnActive) {
                ensureTimeEarnPolicy().recordSkip();
            }
            logPresented("skipped", leaving, "", session.getMissStreak());
        }
        currentAnswered = false;
        PresentedQuestion next = session.commitForward();
        restoreSlotUi(session.getHistoryIndex());
        bindQuestion(next);
        persistHeldAsk();
        logPresented("shown", next, "", session.getMissStreak());
        refreshAskNavChrome();
    }

    private void settleCarouselPrev() {
        if (session == null || session.isEnded() || finishing || inTransition) return;
        if (!session.canGoPrev()) return;
        saveCurrentSlotUi();
        cancelAnswerHints();
        cancelNavArm();
        setDigitPadEnabled(false);
        currentAnswered = false;
        PresentedQuestion prev = session.commitPrev();
        restoreSlotUi(session.getHistoryIndex());
        bindQuestion(prev);
        persistHeldAsk();
        refreshAskNavChrome();
    }

    private void setForwardNavArmed(boolean armed) {
        if (quizPan != null) quizPan.setForwardArmed(armed);
        refreshAskNavChrome();
    }

    /** Disarm forward nav, then re-arm after {@link #NAV_ARM_DELAY_MS}. */
    private void scheduleNavArm() {
        setForwardNavArmed(false);
        cancelNavArm();
        navArmRunnable = () -> {
            navArmRunnable = null;
            if (!finishing && !inTransition && !currentAnswered
                    && session != null && !session.isEnded()) {
                setForwardNavArmed(true);
            }
        };
        handler.postDelayed(navArmRunnable, NAV_ARM_DELAY_MS);
    }

    private void cancelNavArm() {
        if (navArmRunnable != null) {
            handler.removeCallbacks(navArmRunnable);
            navArmRunnable = null;
        }
    }

    private void refreshAskNavChrome() {
        boolean back = session != null && !session.isEnded() && session.canGoPrev()
                && !finishing && !inTransition;
        boolean fwd = canNavigateCarousel(true);
        if (btnAskPrev != null) {
            btnAskPrev.setEnabled(back);
            btnAskPrev.setClickable(back);
            btnAskPrev.setAlpha(back ? 0.55f : 0.2f);
            btnAskPrev.setVisibility(View.VISIBLE);
        }
        if (btnAskNext != null) {
            boolean showFwd = session != null && !session.isEnded() && !finishing && !inTransition;
            btnAskNext.setEnabled(fwd);
            btnAskNext.setClickable(fwd);
            btnAskNext.setAlpha(fwd ? 0.55f : 0.2f);
            btnAskNext.setVisibility(showFwd ? View.VISIBLE : View.INVISIBLE);
        }
    }

    private void refreshQuizDayStats() {
        if (quizStatsBar == null || stats == null) return;
        StatsStore.DayStats day;
        try {
            day = stats.dayStats(clock.nowMillis(), TimeZone.getDefault());
        } catch (Exception e) {
            day = new StatsStore.DayStats();
        }
        if (quizStatsAsked != null) {
            quizStatsAsked.setText(day.questionsAsked + " asked");
        }
        quizStatsRight.setText(day.answeredRight + " right");
        if (quizStatsWrong != null) {
            quizStatsWrong.setText(day.answeredWrong + " wrong");
        }
        if (quizStatsSkipped != null) {
            quizStatsSkipped.setText(day.skipped + " skipped");
        }
        switch (day.level()) {
            case GREAT:
                quizStatsBar.setBackgroundResource(R.drawable.stats_card_great);
                quizStatsMood.setText(R.string.stats_mood_great);
                quizStatsMood.setTextColor(color(R.color.stats_mood_great));
                quizStatsRight.setTextColor(color(R.color.stats_mood_great));
                break;
            case GOOD:
                quizStatsBar.setBackgroundResource(R.drawable.stats_card_good);
                quizStatsMood.setText(R.string.stats_mood_good);
                quizStatsMood.setTextColor(color(R.color.stats_mood_good));
                quizStatsRight.setTextColor(color(R.color.stats_mood_good));
                break;
            case KEEP_TRYING:
                quizStatsBar.setBackgroundResource(R.drawable.stats_card_trying);
                quizStatsMood.setText(R.string.stats_mood_trying);
                quizStatsMood.setTextColor(color(R.color.stats_mood_trying));
                quizStatsRight.setTextColor(color(R.color.stats_mood_trying));
                break;
            case READY:
            default:
                quizStatsBar.setBackgroundResource(R.drawable.stats_card_ready);
                quizStatsMood.setText(R.string.stats_mood_ready);
                quizStatsMood.setTextColor(color(R.color.stats_mood_ready));
                quizStatsRight.setTextColor(color(R.color.stats_mood_great));
                break;
        }
    }

    private void buildMultipleChoice(Question q) {
        hintCorrectButton = null;
        List<Integer> order;
        if (heldChoiceOrder != null && heldChoiceOrder.size() == q.choices.size()) {
            order = new ArrayList<>(heldChoiceOrder);
        } else {
            order = new ArrayList<>();
            for (int i = 0; i < q.choices.size(); i++) order.add(i);
            Collections.shuffle(order, random);
            heldChoiceOrder = new ArrayList<>(order);
        }

        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean compact = QuizUiScale.useCompactChrome(dm.widthPixels, dm.heightPixels, dens);
        int colW = QuizUiScale.columnWidthPx(dm.widthPixels, uiScale);
        int n = order.size();
        boolean picture = q.hasChoiceMedia();
        // Picture asks prefer large tiles; 3–4 → grid, 2 → side-by-side squares.
        boolean grid = picture ? n >= 2 : n >= 4;
        int tile = (grid || picture)
                ? QuizUiScale.gridTilePx(colW, uiScale, dens, compact)
                : QuizUiScale.scaledDp(
                        compact ? QuizUiScale.BASE_CHOICE_COMPACT_DP : QuizUiScale.BASE_CHOICE_DP,
                        uiScale, dens);
        int gap = QuizUiScale.scaledDp(compact ? 6 : 8, uiScale, dens);

        choices.setClipChildren(false);
        choices.setClipToPadding(false);
        maybeAddPromptMedia(q, colW, tile);

        if (!grid) {
            for (int idx : order) {
                final String choice = q.choices.get(idx);
                Button btn = styleChoiceButton(q.displayLabel(idx), colors.forChoice(q.type, choice),
                        colW, tile, false);
                if (q.isCorrect(choice)) hintCorrectButton = btn;
                btn.setTag(R.id.quiz_choice_token, choice);
                btn.setOnClickListener(v -> onChoice(choice, btn));
                choices.addView(btn);
            }
            return;
        }

        // Large tiles: 2 side-by-side, or 2×2 for 3–4 options.
        int cols = n == 2 ? 2 : 2;
        int rows = n <= 2 ? 1 : 2;
        for (int row = 0; row < rows; row++) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            line.setGravity(Gravity.CENTER);
            line.setClipChildren(false);
            line.setClipToPadding(false);
            LinearLayout.LayoutParams lineLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            line.setLayoutParams(lineLp);
            for (int col = 0; col < cols; col++) {
                int pos = row * cols + col;
                if (pos >= order.size()) break;
                int idx = order.get(pos);
                final String choice = q.choices.get(idx);
                Button btn;
                if (picture) {
                    btn = stylePictureChoiceButton(q, idx, choice, tile, dens);
                } else {
                    btn = styleChoiceButton(q.displayLabel(idx), colors.forChoice(q.type, choice),
                            tile, tile, true);
                }
                if (q.isCorrect(choice)) hintCorrectButton = btn;
                btn.setTag(R.id.quiz_choice_token, choice);
                btn.setOnClickListener(v -> onChoice(choice, btn));
                LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) btn.getLayoutParams();
                lp.setMargins(gap, gap, gap, gap);
                btn.setLayoutParams(lp);
                line.addView(btn);
            }
            choices.addView(line);
        }
    }

    /** Optional prompt image above picture/text choices. */
    private void maybeAddPromptMedia(Question q, int colW, int tile) {
        if (q == null || !AskMedia.hasName(q.promptMedia)) return;
        ImageView img = new ImageView(this);
        if (!bindAskMedia(img, q, q.promptMedia)) return;
        img.setScaleType(ImageView.ScaleType.FIT_CENTER);
        img.setContentDescription(q.spoken);
        int h = Math.max(tile, tile * 3 / 4);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(colW, h);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        lp.bottomMargin = QuizUiScale.scaledDp(8, uiScale,
                getResources().getDisplayMetrics().density);
        img.setLayoutParams(lp);
        choices.addView(img);
    }

    /**
     * Framework/Material {@link Button} keeps default insets + font padding that
     * shove short labels (digits, Yes/No) toward the bottom of fixed-height tiles.
     */
    private static void centerQuizButtonLabel(Button btn) {
        btn.setGravity(Gravity.CENTER);
        btn.setIncludeFontPadding(false);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        btn.setMinWidth(0);
        btn.setMinimumWidth(0);
        btn.setPadding(0, 0, 0, 0);
        btn.setPaddingRelative(0, 0, 0, 0);
    }

    private Button stylePictureChoiceButton(Question q, int choiceIndex, String choice,
                                            int tilePx, float dens) {
        String media = choiceIndex >= 0 && choiceIndex < q.choiceMedia.size()
                ? q.choiceMedia.get(choiceIndex) : "";
        android.graphics.drawable.Drawable art = resolveAskDrawable(q, media);
        String label = q.displayLabel(choiceIndex);
        Button btn = new Button(this);
        btn.setAllCaps(false);
        btn.setText(art != null ? "" : label);
        btn.setContentDescription(label);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, QuizUiScale.sp(22f, textScale));
        btn.setTextColor(getResources().getColor(R.color.header, getTheme()));
        GradientDrawable fallback = new GradientDrawable();
        fallback.setCornerRadius(QuizUiScale.scaledDp(22, uiScale, dens));
        fallback.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                getResources().getColor(R.color.button_stroke, getTheme()));
        fallback.setColor(getResources().getColor(R.color.button, getTheme()));
        if (art != null) {
            android.graphics.drawable.LayerDrawable layered =
                    new android.graphics.drawable.LayerDrawable(
                            new android.graphics.drawable.Drawable[] { art, strokeOverlay(dens) });
            btn.setBackground(layered);
        } else {
            btn.setBackground(fallback);
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(tilePx, tilePx);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        btn.setLayoutParams(lp);
        centerQuizButtonLabel(btn);
        btn.setTag(fallback);
        return btn;
    }

    private GradientDrawable strokeOverlay(float dens) {
        GradientDrawable stroke = new GradientDrawable();
        stroke.setCornerRadius(QuizUiScale.scaledDp(22, uiScale, dens));
        stroke.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                getResources().getColor(R.color.button_stroke, getTheme()));
        stroke.setColor(Color.TRANSPARENT);
        return stroke;
    }

    private int resolveDrawableId(String ref) {
        String name = AskMedia.drawableName(ref);
        if (name.isEmpty()) return 0;
        return getResources().getIdentifier(name, "drawable", getPackageName());
    }

    private boolean bindAskMedia(ImageView img, Question q, String ref) {
        android.graphics.drawable.Drawable art = resolveAskDrawable(q, ref);
        if (art == null) return false;
        img.setImageDrawable(art);
        return true;
    }

    private android.graphics.drawable.Drawable resolveAskDrawable(Question q, String ref) {
        if (q == null || !AskMedia.hasName(ref)) return null;
        if (AskMedia.isPackMedia(ref)) {
            String packId = CurriculumIds.fromQuestionIdOr(q.id, prefs.getActiveCurriculumId());
            String file = AskMedia.rasterFileName(AskMedia.packFileName(ref));
            Bitmap bmp = decodePackBitmap(packId, file);
            if (bmp != null) {
                return new android.graphics.drawable.BitmapDrawable(getResources(), bmp);
            }
        }
        int resId = resolveDrawableId(ref);
        if (resId == 0) return null;
        return getResources().getDrawable(resId, getTheme());
    }

    private Bitmap decodePackBitmap(String packId, String fileName) {
        if (packId == null || packId.isEmpty() || fileName == null || fileName.isEmpty()) {
            return null;
        }
        if (!AskMedia.isRasterName(fileName)) return null;
        java.io.File installed = previewQuestions ? CurriculumStore.installedMediaFile(this, packId, fileName) : null;
        if (installed != null) {
            Bitmap bmp = android.graphics.BitmapFactory.decodeFile(installed.getAbsolutePath());
            if (bmp != null) return bmp;
        }
        try (java.io.InputStream in = getAssets().open(
                "curricula/" + packId + "/media/" + fileName)) {
            return android.graphics.BitmapFactory.decodeStream(in);
        } catch (Exception ignored) {
            return null;
        }
    }

    /** Yes / No: large green and red buttons with readable words. */
    private void buildTrueFalseChoices() {
        hintCorrectButton = null;
        refreshUiScale();
        int colW = QuizUiScale.columnWidthPx(
                getResources().getDisplayMetrics().widthPixels, uiScale);
        choices.setClipChildren(false);
        choices.setClipToPadding(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.setClipChildren(false);
        row.setClipToPadding(false);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                colW, LinearLayout.LayoutParams.WRAP_CONTENT);
        rowLp.gravity = Gravity.CENTER_HORIZONTAL;
        row.setLayoutParams(rowLp);

        String correct = session != null && session.getCurrent() != null
                ? session.getCurrent().correctChoice : null;
        Button trueBtn = styleTrueFalseButton(
                getString(R.string.choice_true), R.color.tf_yes,
                PresentedQuestion.CHOICE_TRUE);
        Button falseBtn = styleTrueFalseButton(
                getString(R.string.choice_false), R.color.tf_no,
                PresentedQuestion.CHOICE_FALSE);
        if (PresentedQuestion.CHOICE_TRUE.equals(correct)) hintCorrectButton = trueBtn;
        if (PresentedQuestion.CHOICE_FALSE.equals(correct)) hintCorrectButton = falseBtn;
        row.addView(trueBtn);
        row.addView(falseBtn);
        choices.addView(row);
    }

    private Button styleTrueFalseButton(String label, int fillRes, String choice) {
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        boolean land = getResources().getConfiguration().orientation
                == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        int height = QuizUiScale.scaledDp(
                land ? QuizUiScale.BASE_TF_COMPACT_DP : QuizUiScale.BASE_TF_DP,
                uiScale, dens);
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        float labelScale = Math.min(textScale, uiScale * QuizUiScale.TEXT_MULT);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                QuizUiScale.sp(land ? 28f : 34f, labelScale));
        btn.setTextColor(getResources().getColor(R.color.on_accent, getTheme()));
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(QuizUiScale.scaledDp(22, uiScale, dens));
        bg.setColor(getResources().getColor(fillRes, getTheme()));
        bg.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                getResources().getColor(R.color.button_stroke, getTheme()));
        btn.setBackground(bg);
        btn.setTag(bg); // idle hint stroke pulse
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                0, height, 1f);
        int m = QuizUiScale.scaledDp(land ? 8 : 12, uiScale, dens);
        lp.setMargins(m, m, m, m);
        btn.setLayoutParams(lp);
        centerQuizButtonLabel(btn);
        btn.setContentDescription(label);
        btn.setTag(R.id.quiz_choice_token, choice);
        btn.setOnClickListener(v -> onChoice(choice, btn));
        return btn;
    }

    /**
     * Stats chrome at the bottom; quiz column centered in the remaining band.
     * Overlay/PiP clearance is MediaGate + OverlayGate + Accessibility — not drag.
     */
    private void applyQuizChrome() {
        if (quizStatsBar != null) {
            FrameLayout.LayoutParams lp = quizStatsBar.getLayoutParams() instanceof FrameLayout.LayoutParams
                    ? (FrameLayout.LayoutParams) quizStatsBar.getLayoutParams()
                    : new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            lp.leftMargin = dp(8);
            lp.rightMargin = dp(8);
            lp.topMargin = dp(8);
            lp.bottomMargin = dp(8);
            quizStatsBar.setLayoutParams(lp);
            quizStatsBar.post(() -> {
                syncPanEdgeReserves();
                // Re-fit once stats height is known so scale never assumes a short bar.
                float beforeC = uiScale;
                float beforeT = textScale;
                refreshUiScale();
                if (Math.abs(beforeC - uiScale) > 0.01f
                        || Math.abs(beforeT - textScale) > 0.01f) {
                    applyQuizTypeScale();
                }
            });
        }
        if (quizPan != null) {
            syncPanEdgeReserves();
            quizPan.resetPan(false);
        }
    }

    /** Keep the quiz column out from under the bottom stats chrome. */
    private void syncPanEdgeReserves() {
        if (quizPan == null) return;
        int reserve = dp(56);
        if (quizStatsBar != null && quizStatsBar.getHeight() > 0) {
            ViewGroup.MarginLayoutParams mlp = quizStatsBar.getLayoutParams()
                    instanceof ViewGroup.MarginLayoutParams
                    ? (ViewGroup.MarginLayoutParams) quizStatsBar.getLayoutParams()
                    : null;
            int margins = mlp == null ? dp(16) : mlp.topMargin + mlp.bottomMargin;
            reserve = quizStatsBar.getHeight() + margins;
        }
        quizPan.setEdgeReservesPx(0, reserve);
    }

    private void buildDigitPad() {
        // rows: 1 2 3 / 4 5 6 / 7 8 9 / Clear 0 OK — sizes follow fit-constrained uiScale
        hintCorrectButton = null;
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        boolean land = getResources().getConfiguration().orientation
                == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        boolean compact = QuizUiScale.useCompactChrome(screenW, screenH, dens);
        int keyH = QuizUiScale.scaledDp(
                compact ? QuizUiScale.BASE_KEY_COMPACT_DP : QuizUiScale.BASE_KEY_DP,
                uiScale, dens);
        float keySp = QuizUiScale.sp(compact ? 22f : 28f, uiScale);
        float clearSp = QuizUiScale.sp(compact ? 15f : 18f, uiScale);
        int keyMargin = QuizUiScale.scaledDp(compact ? 1 : 4, uiScale, dens);
        int[][] rows = {
                {1, 2, 3},
                {4, 5, 6},
                {7, 8, 9},
                {-1, 0, -2} // -1 clear, -2 enter/OK
        };
        // Next digit to type (multi-digit RHS); empty buffer → first digit.
        String correct = session != null && session.getCurrent() != null
                ? session.getCurrent().correctChoice : null;
        String typed = digitAnswer != null ? digitAnswer.value() : "";
        Integer hintDigit = null;
        if (correct != null && correct.matches("\\d+")
                && typed.length() < correct.length()
                && correct.startsWith(typed)) {
            hintDigit = correct.charAt(typed.length()) - '0';
        }
        int padW = QuizUiScale.columnWidthPx(screenW, uiScale);
        LinearLayout.LayoutParams padLp = new LinearLayout.LayoutParams(
                padW, LinearLayout.LayoutParams.WRAP_CONTENT);
        padLp.gravity = Gravity.CENTER_HORIZONTAL;
        digitPad.setLayoutParams(padLp);
        digitPad.setClipChildren(false);
        digitPad.setClipToPadding(false);
        for (int[] row : rows) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            line.setGravity(Gravity.CENTER);
            line.setClipChildren(false);
            line.setClipToPadding(false);
            LinearLayout.LayoutParams lineLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            line.setLayoutParams(lineLp);
            for (int key : row) {
                Button btn = new Button(this);
                btn.setAllCaps(false);
                btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, keySp);
                btn.setTextColor(getResources().getColor(R.color.header, getTheme()));
                GradientDrawable bg = new GradientDrawable();
                bg.setCornerRadius(QuizUiScale.scaledDp(land ? 14 : 18, uiScale, dens));
                bg.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                        getResources().getColor(R.color.button_stroke, getTheme()));
                bg.setColor(getResources().getColor(R.color.button, getTheme()));
                btn.setBackground(bg);
                btn.setTag(bg); // idle hint stroke pulse
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, keyH, 1f);
                lp.setMargins(keyMargin, keyMargin, keyMargin, keyMargin);
                btn.setLayoutParams(lp);
                centerQuizButtonLabel(btn);
                if (key >= 0) {
                    btn.setText(String.valueOf(key));
                    if (hintDigit != null && key == hintDigit) hintCorrectButton = btn;
                    final int d = key;
                    btn.setOnClickListener(v -> {
                        digitAnswer.press(d);
                        refreshDigitAnswer();
                        refreshSymbolic();
                        maybeRetargetDigitPadHint();
                        maybeAutoSubmitDigit();
                    });
                } else if (key == -1) {
                    btn.setText("Clear");
                    btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, clearSp);
                    btn.setOnClickListener(v -> {
                        digitAnswer.clear();
                        refreshDigitAnswer();
                        refreshSymbolic();
                        maybeRetargetDigitPadHint();
                    });
                } else {
                    btn.setText("OK");
                    bg.setColor(getResources().getColor(R.color.accent, getTheme()));
                    btn.setTextColor(Color.WHITE);
                    btn.setOnClickListener(v -> submitDigitAnswer());
                }
                line.addView(btn);
            }
            digitPad.addView(line);
        }
        if (quizPan != null) quizPan.requestLayout();
    }

    /** After a digit press/clear, move the idle hint to the next needed key. */
    private void maybeRetargetDigitPadHint() {
        if (digitPad == null || digitPad.getVisibility() != View.VISIBLE || accessPadMode) return;
        String correct = session != null && session.getCurrent() != null
                ? session.getCurrent().correctChoice : null;
        if (correct == null || !correct.matches("\\d+")) return;
        String typed = digitAnswer != null ? digitAnswer.value() : "";
        cancelAnswerHints();
        hintCorrectButton = null;
        if (typed.length() >= correct.length() || !correct.startsWith(typed)) {
            return;
        }
        int need = correct.charAt(typed.length()) - '0';
        for (int i = 0; i < digitPad.getChildCount(); i++) {
            View row = digitPad.getChildAt(i);
            if (!(row instanceof ViewGroup)) continue;
            ViewGroup line = (ViewGroup) row;
            for (int j = 0; j < line.getChildCount(); j++) {
                View child = line.getChildAt(j);
                if (!(child instanceof Button)) continue;
                Button btn = (Button) child;
                CharSequence t = btn.getText();
                if (t != null && t.length() == 1 && t.charAt(0) == ('0' + need)) {
                    hintCorrectButton = btn;
                    PresentedQuestion pq = session.getCurrent();
                    if (pq != null) scheduleAnswerHints(pq.question);
                    return;
                }
            }
        }
    }

    /**
     * Shared pad for access packs: letter or digit glyphs, single-key submit,
     * up to {@link #ACCESS_PAD_MAX_FAILS} local greys → one stats wrong outcome.
     */
    private void buildAccessPad(Question q) {
        hintCorrectButton = null;
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        boolean land = getResources().getConfiguration().orientation
                == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        boolean compact = QuizUiScale.useCompactChrome(screenW, screenH, dens);
        int keyH = QuizUiScale.scaledDp(
                compact ? QuizUiScale.BASE_KEY_COMPACT_DP : QuizUiScale.BASE_KEY_DP,
                uiScale, dens);
        float keySp = QuizUiScale.sp(compact ? 22f : 28f, uiScale);
        int keyMargin = QuizUiScale.scaledDp(compact ? 1 : 4, uiScale, dens);
        String packForPad = CurriculumIds.fromQuestionIdOr(q.id, prefs.getActiveCurriculumId());
        List<String> glyphs = AccessPad.glyphsFor(q,
                prefs.getPackCurriculumLevel(packForPad), new Random());
        boolean letterPad = AccessPad.isLetterToken(q.correct);
        // 3×3 for letters (A–I / window); 3×3 + bottom 0-only row omitted for letters.
        // Digits: 1–9 then optional 0 as 4th row center (phone layout without Clear/OK).
        int padW = QuizUiScale.columnWidthPx(screenW, uiScale);
        LinearLayout.LayoutParams padLp = new LinearLayout.LayoutParams(
                padW, LinearLayout.LayoutParams.WRAP_CONTENT);
        padLp.gravity = Gravity.CENTER_HORIZONTAL;
        digitPad.setLayoutParams(padLp);
        digitPad.setClipChildren(false);
        digitPad.setClipToPadding(false);

        List<String> grid = new ArrayList<>();
        String zeroGlyph = null;
        for (String g : glyphs) {
            if (!letterPad && "0".equals(g)) {
                zeroGlyph = g;
            } else {
                grid.add(g);
            }
        }
        int cols = 3;
        for (int i = 0; i < grid.size(); i += cols) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            line.setGravity(Gravity.CENTER);
            line.setClipChildren(false);
            line.setClipToPadding(false);
            line.setLayoutParams(new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            for (int c = 0; c < cols; c++) {
                int idx = i + c;
                if (idx >= grid.size()) break;
                line.addView(makeAccessPadKey(grid.get(idx), keyH, keySp, keyMargin, dens, land, q));
            }
            digitPad.addView(line);
        }
        if (zeroGlyph != null) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            line.setGravity(Gravity.CENTER);
            line.setClipChildren(false);
            line.setClipToPadding(false);
            line.setLayoutParams(new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            // spacer | 0 | spacer
            View sp1 = new View(this);
            sp1.setLayoutParams(new LinearLayout.LayoutParams(0, keyH, 1f));
            line.addView(sp1);
            line.addView(makeAccessPadKey(zeroGlyph, keyH, keySp, keyMargin, dens, land, q));
            View sp2 = new View(this);
            sp2.setLayoutParams(new LinearLayout.LayoutParams(0, keyH, 1f));
            line.addView(sp2);
            digitPad.addView(line);
        }
        if (quizPan != null) quizPan.requestLayout();
    }

    private Button makeAccessPadKey(String glyph, int keyH, float keySp, int keyMargin,
                                    float dens, boolean land, Question q) {
        Button btn = new Button(this);
        btn.setAllCaps(false);
        btn.setText(glyph);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, keySp);
        btn.setTextColor(getResources().getColor(R.color.header, getTheme()));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(QuizUiScale.scaledDp(land ? 14 : 18, uiScale, dens));
        bg.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                getResources().getColor(R.color.button_stroke, getTheme()));
        bg.setColor(getResources().getColor(R.color.button, getTheme()));
        btn.setBackground(bg);
        btn.setTag(bg); // idle hint stroke pulse
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, keyH, 1f);
        lp.setMargins(keyMargin, keyMargin, keyMargin, keyMargin);
        btn.setLayoutParams(lp);
        centerQuizButtonLabel(btn);
        final String token = glyph;
        btn.setTag(R.id.quiz_choice_token, AccessPad.normalizeToken(glyph));
        if (q != null && AccessPad.normalizeToken(glyph).equals(AccessPad.normalizeToken(q.correct))) {
            hintCorrectButton = btn;
        }
        btn.setOnClickListener(v -> onAccessPadKey(btn, token));
        return btn;
    }

    private void onAccessPadKey(Button btn, String glyph) {
        if (!accessPadMode || session == null || session.isEnded() || finishing || inTransition) {
            return;
        }
        if (isAnswerTapLocked() || !btn.isEnabled()) return;
        PresentedQuestion q = session.getCurrent();
        if (q == null) return;
        String choice = AccessPad.normalizeToken(glyph);
        digitAnswer.clear();
        // Show pressed glyph in the answer readout
        digitAnswerView.setText(choice);
        if (symbolicTemplate != null && !symbolicTemplate.isEmpty()) {
            symbolic.setText(fillSymbolicBlank(symbolicTemplate, choice));
        }
        if (q.isCorrect(choice)) {
            // Success flash on the correct key, then submit once (outcome correct).
            answerControlsLocked = true;
            flashAccessPadSuccess(btn, () -> {
                setDigitPadEnabled(false);
                onChoice(choice, btn, true);
            });
            return;
        }
        // Wrong: grey key locally; after N fails submit one wrong (fill-in advances).
        btn.setEnabled(false);
        btn.setAlpha(0.35f);
        disabledChoices.add(choice);
        accessPadFails++;
        playAccessPadError(btn);
        digitAnswer.clear();
        refreshDigitAnswer();
        refreshSymbolic();
        if (accessPadFails >= ACCESS_PAD_MAX_FAILS) {
            setDigitPadEnabled(false);
            // One wrong outcome only — not per-key stats.
            onChoice(choice, btn);
            return;
        }
        // Lock remaining keys briefly so mash cannot burn through the pad.
        beginWrongChoiceLockout(btn);
    }

    private void playAccessPadError(Button btn) {
        if (btn == null) return;
        btn.animate().cancel();
        btn.setScaleX(1f);
        btn.setScaleY(1f);
        Object tag = btn.getTag();
        if (tag instanceof GradientDrawable) {
            GradientDrawable bg = (GradientDrawable) tag;
            bg.setColor(getResources().getColor(R.color.stats_mood_trying, getTheme()));
            handler.postDelayed(() -> {
                try {
                    bg.setColor(getResources().getColor(R.color.button, getTheme()));
                } catch (Exception ignored) {}
            }, ACCESS_PAD_ERROR_MS);
        }
        btn.animate()
                .scaleX(0.92f).scaleY(0.92f)
                .setDuration(120)
                .withEndAction(() -> btn.animate()
                        .scaleX(1f).scaleY(1f)
                        .setDuration(ACCESS_PAD_ERROR_MS - 120)
                        .start())
                .start();
    }

    private void flashAccessPadSuccess(Button btn, Runnable then) {
        if (btn == null) {
            if (then != null) then.run();
            return;
        }
        Object tag = btn.getTag();
        if (tag instanceof GradientDrawable) {
            ((GradientDrawable) tag).setColor(getResources().getColor(R.color.accent, getTheme()));
            btn.setTextColor(Color.WHITE);
        }
        btn.animate()
                .scaleX(1.08f).scaleY(1.08f)
                .setDuration(180)
                .withEndAction(() -> handler.postDelayed(() -> {
                    if (then != null) then.run();
                }, 220))
                .start();
    }

    private Button styleChoiceButton(String label, Integer chipColor) {
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean compact = QuizUiScale.useCompactChrome(
                dm.widthPixels, dm.heightPixels, dens);
        int colW = QuizUiScale.columnWidthPx(dm.widthPixels, uiScale);
        int btnH = QuizUiScale.scaledDp(
                compact ? QuizUiScale.BASE_CHOICE_COMPACT_DP : QuizUiScale.BASE_CHOICE_DP,
                uiScale, dens);
        return styleChoiceButton(label, chipColor, colW, btnH, false);
    }

    private Button styleChoiceButton(String label, Integer chipColor, int widthPx, int heightPx,
                                     boolean gridTile) {
        refreshUiScale();
        float dens = getResources().getDisplayMetrics().density;
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean compact = QuizUiScale.useCompactChrome(
                dm.widthPixels, dm.heightPixels, dens);
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        // Choice glyphs ≤2× control — tile height stays on uiScale (pad-sized).
        float labelScale = Math.min(textScale, uiScale * QuizUiScale.TEXT_MULT);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                QuizUiScale.sp(gridTile ? (compact ? 28f : 34f) : (compact ? 22f : 26f),
                        labelScale));
        btn.setTextColor(getResources().getColor(R.color.header, getTheme()));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(QuizUiScale.scaledDp(gridTile ? 22 : 18, uiScale, dens));
        bg.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                getResources().getColor(R.color.button_stroke, getTheme()));
        bg.setColor(chipColor != null ? chipColor
                : getResources().getColor(R.color.button, getTheme()));
        btn.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(widthPx, heightPx);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        int m = QuizUiScale.scaledDp(compact ? 4 : 6, uiScale, dens);
        lp.setMargins(m, m, m, m);
        btn.setLayoutParams(lp);
        centerQuizButtonLabel(btn);
        btn.setTag(bg); // GradientDrawable for idle hint stroke pulse
        return btn;
    }

    private void scheduleAnswerHints(Question q) {
        // Keep the correct control pointer; only cancel pending pulses / restore stroke.
        Button keep = hintCorrectButton;
        cancelAnswerHints();
        hintCorrectButton = keep;
        int todayRight = 0;
        try {
            if (stats != null) {
                todayRight = stats.dayStats(clock.nowMillis(), TimeZone.getDefault()).answeredRight;
            }
        } catch (Exception ignored) {}
        boolean rich = PerformanceMode.allowRichMotion(prefs);
        // first-access L0: always-on hints for UI basics. L1+: configured mode.
        // First pulse delay is random 1–3s so the wait cannot be gamed.
        String mode = prefs.getHintMode();
        String hintPack = q == null ? prefs.getActiveCurriculumId()
                : CurriculumIds.fromQuestionIdOr(q.id, prefs.getActiveCurriculumId());
        int faLevel = prefs.getPackCurriculumLevel(CurriculumIds.FIRST_ACCESS);
        if (faLevel <= 0 && (CurriculumIds.FIRST_ACCESS.equals(hintPack)
                || CurriculumIds.FIRST_ACCESS.equals(prefs.getActiveCurriculumId()))) {
            mode = AnswerHintPolicy.MODE_ALWAYS;
        }
        int delayMs = AnswerHintPolicy.sampleDelayMs(random);
        hintConfig = AnswerHintPolicy.resolve(
                mode, todayRight, rich,
                delayMs, prefs.getHintPulseMs(), prefs.getHintPeriodMs(),
                prefs.getHintStrongAfterMs(), prefs.getHintBlocksAfterMs(),
                prefs.isHintBlocksEnabled());
        if (!hintConfig.enabled || hintCorrectButton == null) return;
        hintStrongDone = false;
        hintBlocksDone = false;
        // The first pulse applies the accent. Until then every answer uses its normal style.
        handler.postDelayed(hintSoftPulseTick, hintConfig.delayMs);
        if (hintConfig.strongEnabled) {
            handler.postDelayed(hintStrongTick, hintConfig.strongAfterMs);
        }
        // Count-blocks only for math addend equations (not access sequences / pad).
        if (hintConfig.blocksEnabled && q != null
                && AnswerHintPolicy.parseAddends(q.symbolic) != null) {
            handler.postDelayed(hintBlocksTick, hintConfig.blocksAfterMs);
        }
    }

    /** Accent (hinted) vs normal stroke on a GradientDrawable-tagged control. */
    private void applyHintIdleStroke(Button btn, boolean hinted) {
        if (btn == null) return;
        Object tag = btn.getTag();
        if (!(tag instanceof GradientDrawable)) return;
        float dens = getResources().getDisplayMetrics().density;
        GradientDrawable bg = (GradientDrawable) tag;
        if (hinted) {
            bg.setStroke(QuizUiScale.scaledDp(6, uiScale, dens),
                    getResources().getColor(R.color.accent_dark, getTheme()));
        } else {
            bg.setStroke(QuizUiScale.scaledDp(3, uiScale, dens),
                    getResources().getColor(R.color.button_stroke, getTheme()));
        }
    }

    private void cancelAnswerHints() {
        handler.removeCallbacks(hintSoftPulseTick);
        handler.removeCallbacks(hintStrongTick);
        handler.removeCallbacks(hintBlocksTick);
        if (hintCorrectButton != null) {
            hintCorrectButton.animate().cancel();
            restoreHintPulseColors();
            hintCorrectButton.setScaleX(1f);
            hintCorrectButton.setScaleY(1f);
            clearHintOverlay(hintCorrectButton);
            applyHintIdleStroke(hintCorrectButton, false);
        }
        if (countBlocksRow != null) {
            ViewGroup parent = (ViewGroup) countBlocksRow.getParent();
            if (parent != null) parent.removeView(countBlocksRow);
            countBlocksRow = null;
        }
        hintConfig = AnswerHintPolicy.Config.disabled();
    }

    private void restoreHintPulseColors() {
        if (restoreHintPulseColors == null) return;
        restoreHintPulseColors.run();
        restoreHintPulseColors = null;
    }

    private void runHintSoftPulse() {
        if (currentAnswered || finishing || inTransition || hintCorrectButton == null) return;
        if (!hintConfig.enabled) return;
        final Button btn = hintCorrectButton;
        final int pulse = Math.max(100, hintConfig.pulseMs);
        float dens = getResources().getDisplayMetrics().density;
        Object tag = btn.getTag();
        final GradientDrawable bg = tag instanceof GradientDrawable ? (GradientDrawable) tag : null;
        final int fat = QuizUiScale.scaledDp(8, uiScale, dens);
        final int accent = getResources().getColor(R.color.accent_dark, getTheme());
        final int fillPulse = getResources().getColor(R.color.accent, getTheme());
        restoreHintPulseColors();
        if (bg != null) {
            android.content.res.ColorStateList fillNormal = bg.getColor();
            android.content.res.ColorStateList labelNormal = btn.getTextColors();
            restoreHintPulseColors = () -> {
                bg.setColor(fillNormal);
                btn.setTextColor(labelNormal);
            };
            bg.setStroke(fat, accent);
            bg.setColor(fillPulse);
            btn.setTextColor(Color.WHITE);
        }
        // Pad/MC keys scale past their cell — unclip every ancestor or edges shear off.
        // Use elevation (not bringToFront): LinearLayout treats bringToFront as a
        // child reorder and shuffled digit-pad rows (456 dropped below OK).
        allowHintScaleOverflow(btn);
        raiseHintOverlay(btn);
        btn.animate().cancel();
        btn.animate()
                .scaleX(1.18f).scaleY(1.18f)
                .setDuration(pulse / 2)
                .setInterpolator(new OvershootInterpolator())
                .withEndAction(() -> btn.animate()
                        .scaleX(1f).scaleY(1f)
                        .setDuration(pulse / 2)
                        .setInterpolator(new DecelerateInterpolator())
                        .withEndAction(() -> {
                            clearHintOverlay(btn);
                            restoreHintPulseColors();
                            // Keep the outline after the first pulse, until the hint is canceled.
                            applyHintIdleStroke(btn, true);
                            if (hintConfig.enabled && hintConfig.softRepeat
                                    && !currentAnswered && !finishing) {
                                handler.postDelayed(hintSoftPulseTick, hintConfig.periodMs);
                            }
                        })
                        .start())
                .start();
    }

    private void runHintStrongReveal() {
        if (currentAnswered || finishing || inTransition || hintCorrectButton == null) return;
        if (!hintConfig.enabled || !hintConfig.strongEnabled || hintStrongDone) return;
        hintStrongDone = true;
        final Button btn = hintCorrectButton;
        btn.animate().cancel();
        restoreHintPulseColors();
        CharSequence label = btn.getText();
        float dens = getResources().getDisplayMetrics().density;
        Object tag = btn.getTag();
        final GradientDrawable bg = tag instanceof GradientDrawable ? (GradientDrawable) tag : null;
        final int stroke = QuizUiScale.scaledDp(3, uiScale, dens);
        final int fat = QuizUiScale.scaledDp(8, uiScale, dens);
        final int strokeColor = getResources().getColor(R.color.button_stroke, getTheme());
        final int accent = getResources().getColor(R.color.accent_dark, getTheme());
        final float baseSp = btn.getTextSize() / dens;
        if (bg != null) bg.setStroke(fat, accent);
        allowHintScaleOverflow(btn);
        raiseHintOverlay(btn);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, baseSp * 1.45f);
        btn.animate()
                .scaleX(1.28f).scaleY(1.28f)
                .setDuration(420)
                .setInterpolator(new OvershootInterpolator())
                .withEndAction(() -> btn.animate()
                        .scaleX(1f).scaleY(1f)
                        .setDuration(380)
                        .setInterpolator(new DecelerateInterpolator())
                        .withEndAction(() -> {
                            clearHintOverlay(btn);
                            btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, baseSp);
                            btn.setText(label);
                            if (bg != null) bg.setStroke(stroke, strokeColor);
                        })
                        .start())
                .start();
    }

    /** Draw above siblings without changing LinearLayout child order. */
    private void raiseHintOverlay(View btn) {
        if (btn == null) return;
        btn.setElevation(24f);
        btn.setTranslationZ(24f);
        ViewParent p = btn.getParent();
        if (p instanceof View) {
            ((View) p).setElevation(12f);
            ((View) p).setTranslationZ(12f);
        }
    }

    private void clearHintOverlay(View btn) {
        if (btn == null) return;
        btn.setElevation(0f);
        btn.setTranslationZ(0f);
        ViewParent p = btn.getParent();
        if (p instanceof View) {
            ((View) p).setElevation(0f);
            ((View) p).setTranslationZ(0f);
        }
    }

    /**
     * Hint pulses scale keys/tiles past their layout box. Android clips by default
     * on every {@link ViewGroup}, including pad rows — walk up and disable clipping.
     */
    private void allowHintScaleOverflow(View from) {
        View v = from;
        while (v != null) {
            if (v instanceof ViewGroup) {
                ViewGroup g = (ViewGroup) v;
                g.setClipChildren(false);
                g.setClipToPadding(false);
            }
            ViewParent p = v.getParent();
            v = p instanceof View ? (View) p : null;
        }
        if (digitPad != null) {
            digitPad.setClipChildren(false);
            digitPad.setClipToPadding(false);
            for (int i = 0; i < digitPad.getChildCount(); i++) {
                View row = digitPad.getChildAt(i);
                if (row instanceof ViewGroup) {
                    ((ViewGroup) row).setClipChildren(false);
                    ((ViewGroup) row).setClipToPadding(false);
                }
            }
        }
        if (choices != null) {
            choices.setClipChildren(false);
            choices.setClipToPadding(false);
            for (int i = 0; i < choices.getChildCount(); i++) {
                View row = choices.getChildAt(i);
                if (row instanceof ViewGroup) {
                    ((ViewGroup) row).setClipChildren(false);
                    ((ViewGroup) row).setClipToPadding(false);
                }
            }
        }
    }

    private void runHintCountBlocks() {
        if (currentAnswered || finishing || inTransition) return;
        if (!hintConfig.enabled || !hintConfig.blocksEnabled || hintBlocksDone) return;
        PresentedQuestion pq = session == null ? null : session.getCurrent();
        if (pq == null) return;
        int[] add = AnswerHintPolicy.parseAddends(pq.question.symbolic);
        if (add == null) return;
        hintBlocksDone = true;
        float dens = getResources().getDisplayMetrics().density;
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int avail = QuizUiScale.columnWidthPx(screenW, uiScale);
        if (quizPanel != null && quizPanel.getWidth() > 0) {
            avail = Math.min(avail, quizPanel.getWidth());
        }
        // Keep the strip under ~24% of screen so MC tiles / Skip stay visible.
        int maxH = Math.max(
                Math.round(CountBlocksLayout.HARD_MIN_BLOCK_DP * dens),
                Math.round(screenH * 0.24f));
        CountBlocksLayout.Plan plan = CountBlocksLayout.plan(
                add[0], add[1], avail, maxH, dens);
        ensureCountBlocksRow(plan.mode == CountBlocksLayout.Mode.STACKED);
        countBlocksRow.removeAllViews();
        if (plan.mode == CountBlocksLayout.Mode.STACKED) {
            LinearLayout row1 = newHintBlockLine();
            appendBlockGroup(row1, plan.left, plan.colorLeft(), plan);
            appendOpLabel(row1, "+", plan);
            appendBlockGroup(row1, plan.right, plan.colorRight(), plan);
            countBlocksRow.addView(row1);
            LinearLayout row2 = newHintBlockLine();
            appendOpLabel(row2, "=", plan);
            appendBlockGroup(row2, plan.sum, plan.colorSum(), plan);
            countBlocksRow.addView(row2);
        } else {
            appendBlockGroup(countBlocksRow, plan.left, plan.colorLeft(), plan);
            appendOpLabel(countBlocksRow, "+", plan);
            appendBlockGroup(countBlocksRow, plan.right, plan.colorRight(), plan);
            appendOpLabel(countBlocksRow, "=", plan);
            appendBlockGroup(countBlocksRow, plan.sum, plan.colorSum(), plan);
        }
        // Sanity: every planned unit must be present (never drop cubes to "fit").
        int drawn = countHintBlockViews(countBlocksRow);
        if (drawn != plan.totalUnits()) {
            Log.w(AlarmScheduler.TAG, "count blocks mismatch drawn=" + drawn
                    + " expected=" + plan.totalUnits()
                    + " a=" + plan.left + " b=" + plan.right);
        }
        countBlocksRow.setAlpha(0f);
        countBlocksRow.animate().alpha(1f).setDuration(400).start();
    }

    private LinearLayout newHintBlockLine() {
        LinearLayout line = new LinearLayout(this);
        line.setOrientation(LinearLayout.HORIZONTAL);
        line.setGravity(Gravity.CENTER);
        line.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return line;
    }

    private void ensureCountBlocksRow(boolean stacked) {
        if (countBlocksRow != null) {
            countBlocksRow.setOrientation(stacked
                    ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
            return;
        }
        countBlocksRow = new LinearLayout(this);
        countBlocksRow.setOrientation(stacked
                ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        countBlocksRow.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        lp.bottomMargin = dp(8);
        countBlocksRow.setLayoutParams(lp);
        countBlocksRow.setClipToPadding(false);
        countBlocksRow.setClipChildren(false);
        // Outside the balloon circle (circle clips children) — between equation and tiles.
        ViewGroup parent = choices != null && choices.getParent() instanceof ViewGroup
                ? (ViewGroup) choices.getParent() : null;
        if (parent != null) {
            parent.setClipChildren(false);
            parent.setClipToPadding(false);
            int idx = parent.indexOfChild(choices);
            parent.addView(countBlocksRow, Math.max(0, idx));
        } else if (questionBalloon instanceof ViewGroup) {
            ((ViewGroup) questionBalloon).addView(countBlocksRow);
        }
    }

    /**
     * One addend/sum group: wraps into rows of {@link CountBlocksLayout.Plan#maxPerRow}
     * so large totals shrink/wrap instead of clipping.
     */
    private void appendBlockGroup(LinearLayout row, int n, int color,
                                  CountBlocksLayout.Plan plan) {
        if (n <= 0) return;
        int size = plan.blockPx;
        int gap = plan.gapPx;
        int perRow = plan.maxPerRow;
        if (perRow == Integer.MAX_VALUE) perRow = n;
        LinearLayout g = new LinearLayout(this);
        g.setOrientation(LinearLayout.VERTICAL);
        g.setGravity(Gravity.CENTER_HORIZONTAL);
        int stroke = Math.max(2, size / 12);
        int dark = Color.parseColor("#37474F");
        boolean strokeDark = plan.needsDarkStroke(n);
        LinearLayout line = null;
        int inRow = 0;
        for (int i = 0; i < n; i++) {
            if (line == null || inRow >= perRow) {
                line = new LinearLayout(this);
                line.setOrientation(LinearLayout.HORIZONTAL);
                line.setGravity(Gravity.CENTER);
                g.addView(line);
                inRow = 0;
            }
            View b = new View(this);
            GradientDrawable d = new GradientDrawable();
            d.setShape(GradientDrawable.RECTANGLE);
            d.setCornerRadius(Math.max(4f, size / 5f));
            d.setColor(color);
            if (strokeDark) {
                d.setStroke(stroke, dark);
            } else {
                d.setStroke(Math.max(1, stroke / 2), Color.argb(40, 0, 0, 0));
            }
            b.setBackground(d);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size, size);
            int m = Math.max(1, gap / 2);
            lp.setMargins(m, m, m, m);
            b.setLayoutParams(lp);
            // Tag unit cubes so hierarchy walks can count them.
            b.setTag("count_block");
            line.addView(b);
            inRow++;
        }
        row.addView(g);
    }

    private void appendOpLabel(LinearLayout row, String op, CountBlocksLayout.Plan plan) {
        TextView label = new TextView(this);
        label.setText(op);
        // Match cube size — do NOT apply prompt textScale (that made +/= dominate
        // and overflow the width the planner reserved).
        float dens = getResources().getDisplayMetrics().density;
        float sp = Math.max(20f, plan.blockPx / dens * 0.85f);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        label.setTypeface(label.getTypeface(), android.graphics.Typeface.BOLD);
        label.setTextColor(getResources().getColor(R.color.header, getTheme()));
        label.setPadding(plan.opPadPx, 0, plan.opPadPx, 0);
        label.setGravity(Gravity.CENTER_VERTICAL);
        label.setMinHeight(plan.blockPx);
        row.addView(label);
    }

    /** Count unit cube views under a count-blocks container. */
    private static int countHintBlockViews(ViewGroup root) {
        if (root == null) return 0;
        int n = 0;
        for (int i = 0; i < root.getChildCount(); i++) {
            View c = root.getChildAt(i);
            if (c instanceof ViewGroup) {
                n += countHintBlockViews((ViewGroup) c);
            } else if (c != null && "count_block".equals(c.getTag())) {
                n++;
            }
        }
        return n;
    }

    private void refreshDigitAnswer() {
        String v = digitAnswer.value();
        digitAnswerView.setText(v.isEmpty() ? "?" : v);
    }

    private void refreshSymbolic() {
        if (symbolicTemplate == null || symbolicTemplate.isEmpty()) return;
        if (digitAnswer.isEmpty()) {
            // Keep ACCESS_BLANK / legacy □ visible as the empty blank.
            symbolic.setText(symbolicTemplate);
            return;
        }
        symbolic.setText(fillSymbolicBlank(symbolicTemplate, digitAnswer.value()));
    }

    /** Fill access {@link MathPresentation#ACCESS_BLANK} (or legacy □) with the typed token. */
    private static String fillSymbolicBlank(String template, String value) {
        if (template == null) return "";
        if (template.contains("□")) {
            return template.replace("□", value);
        }
        if (template.contains(MathPresentation.ACCESS_BLANK)) {
            return template.replace(MathPresentation.ACCESS_BLANK, value);
        }
        return template.replace("_", value);
    }

    /** If the pad already equals the correct value, submit without waiting for OK. */
    private void maybeAutoSubmitDigit() {
        if (session == null || session.isEnded() || finishing || inTransition) return;
        PresentedQuestion q = session.getCurrent();
        if (q == null || q.correctChoice == null) return;
        if (!digitAnswer.matches(q.correctChoice)) return;
        submitDigitAnswer();
    }

    private void submitDigitAnswer() {
        if (digitAnswer.isEmpty()) return;
        if (session != null && session.isEnded()) return;
        if (finishing || inTransition) return;
        String v = digitAnswer.value();
        // Normalize to catalog correct string form
        String choice = v;
        try {
            choice = String.valueOf(Integer.parseInt(v));
        } catch (NumberFormatException ignored) {}
        onChoice(choice, null);
    }

    private void setDigitPadEnabled(boolean enabled) {
        if (digitPad == null) return;
        digitPad.setEnabled(enabled);
        for (int i = 0; i < digitPad.getChildCount(); i++) {
            View row = digitPad.getChildAt(i);
            if (row instanceof LinearLayout) {
                LinearLayout line = (LinearLayout) row;
                for (int j = 0; j < line.getChildCount(); j++) {
                    View child = line.getChildAt(j);
                    // Keep already-disabled wrong keys greyed when re-enabling the pad.
                    if (enabled && child instanceof Button && child.getAlpha() < 0.5f) continue;
                    child.setEnabled(enabled);
                }
            } else if (row != null) {
                if (enabled && row instanceof Button && row.getAlpha() < 0.5f) continue;
                row.setEnabled(enabled);
            }
        }
    }

    private void onChoice(String choice) {
        onChoice(choice, null, false);
    }

    private void onChoice(String choice, Button source) {
        onChoice(choice, source, false);
    }

    /**
     * @param alreadyClaimed when true, {@link #answerControlsLocked} was set by the
     *                       caller (e.g. access-pad success flash) — do not reject.
     */
    private void onChoice(String choice, Button source, boolean alreadyClaimed) {
        if (session == null || session.isEnded() || finishing || inTransition) return;
        if (currentAnswered) return;
        if (!alreadyClaimed && isAnswerTapLocked()) {
            Log.i("WrongChoiceLock", "reject mash choice=" + choice);
            return;
        }
        PresentedQuestion q = session.getCurrent();
        boolean trueFalseAsk = q != null && q.isTrueFalse();
        // Claim the tap immediately so a second finger cannot race another answer.
        answerControlsLocked = true;
        // True/false never holds the mash wait. Other formats keep the lock window.
        if (trueFalseAsk) {
            answerLockUntilElapsed = 0L;
        } else {
            answerLockUntilElapsed = android.os.SystemClock.elapsedRealtime()
                    + wrongChoiceLockMs();
        }
        cancelAnswerHints();
        long now = clock.nowMillis();
        lastAnswerLatencyMs = questionShownAt > 0 ? Math.max(0L, now - questionShownAt) : -1L;
        lastCorrectTimeEarnApplied = false;
        lastEarnGrantedMinutes = 0;
        QuizSession.AnswerResult result = session.answer(choice, now);
        if (result == QuizSession.AnswerResult.CORRECT_UNLOCK
                || result == QuizSession.AnswerResult.CORRECT_ROUND_DONE) {
            currentAnswered = true;
            cancelNavArm();
            setForwardNavArmed(false);
            setDigitPadEnabled(false);
            if (trueFalseAsk) markTrueFalseChoice(source, true);
            logPresented("correct", q, choice, session.getMissStreak());
            int earn = activePack == null ? 0
                    : session.getCorrectInRound() * activePack.earnMinutesPerCorrect;
            if (earn > 0) {
                prefs.addMinutes(earn);
                pushJarIfUnlocked();
            }
            if (playMode && timeEarnActive) {
                applyTimeEarnForLastCorrect();
            }
            clearHeldAsk();
            showSuccessThenFinish();
            return;
        }
        if (result == QuizSession.AnswerResult.CORRECT_CONTINUE) {
            currentAnswered = true;
            cancelNavArm();
            setForwardNavArmed(false);
            if (trueFalseAsk) markTrueFalseChoice(source, true);
            logPresented("correct", q, choice, session.getMissStreak());
            inTransition = true;
            handler.postDelayed(() -> {
                inTransition = false;
                currentAnswered = false;
                answerControlsLocked = false;
                slotUiByIndex.clear();
                heldChoiceOrder = null;
                disabledChoices.clear();
                bindQuestion(session.getCurrent());
                persistHeldAsk();
                logPresented("shown", session.getCurrent(), "", session.getMissStreak());
            }, trueFalseAsk ? TRUE_FALSE_MARK_MS : 350);
            return;
        }
        logPresented("wrong", q, choice, session.getMissStreak());
        if (result == QuizSession.AnswerResult.WRONG_CONSOLING) {
            currentAnswered = true;
            cancelNavArm();
            setForwardNavArmed(false);
            setDigitPadEnabled(false);
            if (trueFalseAsk) markTrueFalseChoice(source, false);
            logPresented("abandoned", q, "", session.getMissStreak());
            clearHeldAsk();
            showFailTransitionThenFinish();
            return;
        }
        if (result == QuizSession.AnswerResult.WRONG_RETRY) {
            // Same MC ask: hide every choice for the lock, show the oops line,
            // then re-enable only the remaining (unselected) options.
            // Leave forward-nav arming alone — do not force-enable early.
            if (choice != null) disabledChoices.add(choice);
            disableWrongControl(source, choice);
            currentAnswered = false;
            persistHeldAsk();
            if (q != null && WrongChoiceLockPolicy.hideChoicesOnWrong(q.isChoice())) {
                beginMultipleChoiceWrongHide();
            } else {
                beginWrongChoiceLockout(source);
            }
            return;
        }
        // True/false: mark the tap, then move to the next ask (no hide, no lock).
        if (trueFalseAsk) {
            currentAnswered = true;
            cancelNavArm();
            setForwardNavArmed(false);
            markTrueFalseChoice(source, false);
            logPresented("abandoned", q, "", session.getMissStreak());
            showTrueFalseWrongThenNext(session.getCurrent());
            return;
        }
        // Fill-in / legacy WRONG_CONTINUE — next ask after error chrome.
        // The missed pad ask is closed here; otherwise it has no solved/skipped event.
        currentAnswered = true;
        cancelNavArm();
        setForwardNavArmed(false);
        logPresented("abandoned", q, "", session.getMissStreak());
        showErrorTransitionThen(session.getCurrent());
    }

    /** Grey out a wrong MC/TF/pad key; for digit-compose OK, clear and keep trying. */
    private void disableWrongControl(Button source, String choice) {
        if (source != null) {
            freezeAnswerButton(source);
            source.setAlpha(0.35f);
            playAccessPadError(source);
            if (accessPadMode) {
                digitAnswer.clear();
                refreshDigitAnswer();
                refreshSymbolic();
            }
            return;
        }
        // Math digit pad (OK submit): clear typed value, re-enable pad for another try.
        if (digitPad != null && digitPad.getVisibility() == View.VISIBLE) {
            digitAnswer.clear();
            refreshDigitAnswer();
            refreshSymbolic();
            setDigitPadEnabled(true);
            // Soft-disable digit keys that match a fully-wrong single-digit guess.
            if (choice != null && choice.length() == 1 && Character.isDigit(choice.charAt(0))) {
                disableDigitKey(choice.charAt(0));
            }
        }
    }

    /**
     * After a wrong tap: keep every answer control disabled for
     * {@link WrongChoiceLockPolicy#LOCK_MS}, pulse the remaining options so the
     * pause is visible, then re-enable only keys that are not permanently greyed.
     */
    private boolean isAnswerTapLocked() {
        if (answerControlsLocked) return true;
        return android.os.SystemClock.elapsedRealtime() < answerLockUntilElapsed;
    }

    /**
     * Tip {@code wrongChoiceLockMs} override when set; otherwise pack value
     * (default 1600), clamped 200–10000.
     */
    private long wrongChoiceLockMs() {
        if (prefs != null) {
            int override = prefs.getWrongChoiceLockMsOverride();
            if (override > 0) return WrongChoiceLockPolicy.clampMs(override);
        }
        long raw = activePack != null
                ? activePack.wrongChoiceLockMs
                : WrongChoiceLockPolicy.DEFAULT_LOCK_MS;
        return WrongChoiceLockPolicy.clampMs(raw);
    }

    /**
     * Multiple-choice wrong tap: hide the tiles for {@link #wrongChoiceLockMs()}
     * and show {@link WrongChoiceLockPolicy#WRONG_CHOICE_COPY}, then restore the
     * remaining choices. Access-pad lock stays on {@link #beginWrongChoiceLockout}.
     */
    private void beginMultipleChoiceWrongHide() {
        cancelWrongChoiceUnlockOnly();
        answerControlsLocked = true;
        long lockMs = wrongChoiceLockMs();
        answerLockUntilElapsed = android.os.SystemClock.elapsedRealtime() + lockMs;
        cancelAnswerHints();
        if (choices != null) {
            choices.setEnabled(false);
            choices.setVisibility(View.GONE);
        }
        if (wrongChoiceOops != null) {
            wrongChoiceOops.setText(R.string.wrong_choice_oops);
            wrongChoiceOops.setVisibility(View.VISIBLE);
        }
        Log.i("WrongChoiceLock", "hide choices lockMs=" + lockMs);
        wrongChoiceUnlockRunnable = this::finishMultipleChoiceWrongHide;
        handler.postDelayed(wrongChoiceUnlockRunnable, lockMs);
    }

    private void finishMultipleChoiceWrongHide() {
        wrongChoiceUnlockRunnable = null;
        hideWrongChoiceOops();
        if (choices != null) {
            choices.setVisibility(View.VISIBLE);
        }
        finishWrongChoiceLockout();
    }

    private void hideWrongChoiceOops() {
        if (wrongChoiceOops != null) {
            wrongChoiceOops.setVisibility(View.GONE);
        }
        if (choices != null && choices.getVisibility() == View.GONE
                && session != null && session.getCurrent() != null
                && session.getCurrent().isChoice()) {
            choices.setVisibility(View.VISIBLE);
        }
    }

    private void markTrueFalseChoice(Button source, boolean correct) {
        Button trueBtn = findChoiceButton(PresentedQuestion.CHOICE_TRUE);
        Button falseBtn = findChoiceButton(PresentedQuestion.CHOICE_FALSE);
        freezeAnswerButton(trueBtn);
        freezeAnswerButton(falseBtn);
        if (source == null) return;
        if (correct) {
            Object tag = source.getTag();
            if (tag instanceof GradientDrawable) {
                ((GradientDrawable) tag).setColor(
                        getResources().getColor(R.color.success, getTheme()));
            }
            source.setTextColor(Color.WHITE);
            source.setAlpha(1f);
            return;
        }
        playAccessPadError(source);
    }

    private void showTrueFalseWrongThenNext(PresentedQuestion next) {
        inTransition = true;
        handler.postDelayed(() -> {
            inTransition = false;
            currentAnswered = false;
            answerControlsLocked = false;
            answerLockUntilElapsed = 0L;
            slotUiByIndex.clear();
            heldChoiceOrder = null;
            disabledChoices.clear();
            bindQuestion(next);
            persistHeldAsk();
            logPresented("shown", next, "", session.getMissStreak());
        }, TRUE_FALSE_MARK_MS);
    }

    private void beginWrongChoiceLockout(Button wrongSource) {
        cancelWrongChoiceUnlockOnly();
        answerControlsLocked = true;
        long lockMs = wrongChoiceLockMs();
        answerLockUntilElapsed = android.os.SystemClock.elapsedRealtime() + lockMs;
        cancelAnswerHints();
        List<Button> buttons = allAnswerButtons();
        boolean rich = prefs != null && PerformanceMode.allowRichMotion(prefs);
        // Freeze the whole answer host first so sibling tiles cannot stay tappable.
        if (choices != null && choices.getVisibility() == View.VISIBLE) {
            choices.setEnabled(false);
        }
        if (digitPad != null && digitPad.getVisibility() == View.VISIBLE) {
            digitPad.setEnabled(false);
        }
        for (Button b : buttons) {
            b.animate().cancel();
            freezeAnswerButton(b);
            boolean grey = b == wrongSource || isPermanentlyGreyedChoice(b);
            if (grey) {
                b.setAlpha(0.35f);
                b.setScaleX(1f);
                b.setScaleY(1f);
            } else if (!rich) {
                b.setAlpha(0.55f);
                b.setScaleX(1f);
                b.setScaleY(1f);
            } else {
                // Pulse without touching enabled/clickable — those stay frozen.
                b.setAlpha(1f);
                b.setScaleX(1f);
                b.setScaleY(1f);
                b.animate()
                        .alpha(0.45f).scaleX(0.94f).scaleY(0.94f)
                        .setDuration(WrongChoiceLockPolicy.PULSE_IN_MS)
                        .setInterpolator(new DecelerateInterpolator())
                        .withEndAction(() -> {
                            if (finishing || inTransition || currentAnswered) return;
                            if (isPermanentlyGreyedChoice(b)) return;
                            // Re-assert freeze; some OEM anim paths restore interactivity.
                            freezeAnswerButton(b);
                            b.animate()
                                    .alpha(0.72f).scaleX(0.97f).scaleY(0.97f)
                                    .setDuration(WrongChoiceLockPolicy.pulseHoldMs(lockMs))
                                    .setInterpolator(new AccelerateDecelerateInterpolator())
                                    .start();
                        })
                        .start();
            }
            Log.i("WrongChoiceLock", "froze text=" + b.getText()
                    + " grey=" + grey
                    + " en=" + b.isEnabled()
                    + " click=" + b.isClickable()
                    + " lockMs=" + lockMs);
        }
        // Re-assert on the next looper pass after click dispatch finishes.
        handler.post(() -> {
            for (Button b : allAnswerButtons()) {
                freezeAnswerButton(b);
                if (isPermanentlyGreyedChoice(b) || b == wrongSource) {
                    b.setAlpha(0.35f);
                }
            }
            if (choices != null && choices.getVisibility() == View.VISIBLE) {
                choices.setEnabled(false);
            }
            if (digitPad != null && digitPad.getVisibility() == View.VISIBLE) {
                digitPad.setEnabled(false);
            }
        });
        wrongChoiceUnlockRunnable = this::finishWrongChoiceLockout;
        handler.postDelayed(wrongChoiceUnlockRunnable, lockMs);
    }

    private void finishWrongChoiceLockout() {
        wrongChoiceUnlockRunnable = null;
        if (finishing || inTransition || currentAnswered) {
            answerControlsLocked = false;
            return;
        }
        if (choices != null && choices.getVisibility() == View.VISIBLE) {
            choices.setEnabled(true);
        }
        if (digitPad != null && digitPad.getVisibility() == View.VISIBLE) {
            digitPad.setEnabled(true);
        }
        for (Button b : allAnswerButtons()) {
            b.animate().cancel();
            if (isPermanentlyGreyedChoice(b)) {
                freezeAnswerButton(b);
                b.setAlpha(0.35f);
                b.setScaleX(1f);
                b.setScaleY(1f);
                continue;
            }
            thawAnswerButton(b);
            b.setAlpha(1f);
            b.setScaleX(1f);
            b.setScaleY(1f);
        }
        answerControlsLocked = false;
        PresentedQuestion q = session != null ? session.getCurrent() : null;
        if (q != null) scheduleAnswerHints(q.question);
    }

    private static void freezeAnswerButton(Button b) {
        if (b == null) return;
        b.setEnabled(false);
        b.setClickable(false);
        b.setFocusable(false);
    }

    private static void thawAnswerButton(Button b) {
        if (b == null) return;
        b.setEnabled(true);
        b.setClickable(true);
        b.setFocusable(true);
    }

    private void cancelWrongChoiceUnlockOnly() {
        if (wrongChoiceUnlockRunnable != null) {
            handler.removeCallbacks(wrongChoiceUnlockRunnable);
            wrongChoiceUnlockRunnable = null;
        }
    }

    private void cancelWrongChoiceLockout() {
        cancelWrongChoiceUnlockOnly();
        hideWrongChoiceOops();
        answerControlsLocked = false;
        answerLockUntilElapsed = 0L;
        for (Button b : allAnswerButtons()) {
            b.animate().cancel();
            if (isPermanentlyGreyedChoice(b)) {
                b.setEnabled(false);
                b.setAlpha(0.35f);
            } else {
                b.setScaleX(1f);
                b.setScaleY(1f);
                // Leave enabled state to the caller (rebind rebuilds buttons).
            }
        }
    }

    private boolean isPermanentlyGreyedChoice(Button b) {
        if (b == null) return false;
        String token = choiceTokenOf(b);
        if (token != null) {
            for (String d : disabledChoices) {
                if (token.equals(d)
                        || AccessPad.normalizeToken(token).equals(AccessPad.normalizeToken(d))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static String choiceTokenOf(Button b) {
        if (b == null) return null;
        Object tag = b.getTag(R.id.quiz_choice_token);
        if (tag != null) return String.valueOf(tag);
        CharSequence t = b.getText();
        if (t == null) return null;
        String s = t.toString().trim();
        return s.isEmpty() ? null : s;
    }

    private List<Button> allAnswerButtons() {
        java.util.LinkedHashSet<Button> uniq = new java.util.LinkedHashSet<>();
        // Prefer tokens from the current ask — reliable for MC / T/F grids.
        PresentedQuestion pq = session != null ? session.getCurrent() : null;
        if (pq != null && pq.question != null) {
            Question q = pq.question;
            if (pq.isTrueFalse()) {
                Button t = findChoiceButton(PresentedQuestion.CHOICE_TRUE);
                Button f = findChoiceButton(PresentedQuestion.CHOICE_FALSE);
                if (t != null) uniq.add(t);
                if (f != null) uniq.add(f);
            } else if (q.choices != null) {
                for (String c : q.choices) {
                    Button b = findChoiceButton(c);
                    if (b != null) uniq.add(b);
                }
            }
        }
        // Access / digit pad keys (and any MC tiles missed above).
        if (choices != null && choices.getVisibility() == View.VISIBLE) {
            collectButtons(choices, uniq);
        }
        if (digitPad != null && digitPad.getVisibility() == View.VISIBLE) {
            collectButtons(digitPad, uniq);
        }
        return new ArrayList<>(uniq);
    }

    private static void collectButtons(ViewGroup root, java.util.Collection<Button> out) {
        if (root == null) return;
        for (int i = 0; i < root.getChildCount(); i++) {
            View child = root.getChildAt(i);
            if (child instanceof ViewGroup) {
                collectButtons((ViewGroup) child, out);
            }
            if (child instanceof Button) {
                out.add((Button) child);
            }
        }
    }

    private void disableDigitKey(char digit) {
        if (digitPad == null) return;
        for (int i = 0; i < digitPad.getChildCount(); i++) {
            View row = digitPad.getChildAt(i);
            if (!(row instanceof ViewGroup)) continue;
            ViewGroup line = (ViewGroup) row;
            for (int j = 0; j < line.getChildCount(); j++) {
                View child = line.getChildAt(j);
                if (!(child instanceof Button)) continue;
                Button btn = (Button) child;
                CharSequence t = btn.getText();
                if (t != null && t.length() == 1 && t.charAt(0) == digit) {
                    btn.setEnabled(false);
                    btn.setAlpha(0.35f);
                }
            }
        }
    }

    private void showErrorTransitionThen(PresentedQuestion next) {
        inTransition = true;
        stopBalloonPulse();
        applyErrorStyle();
        transitionTitle.setText(R.string.wrong_title);
        preparePhotoBackground(false);
        // Hide the failed ask immediately so it never peeks under the retry chrome
        // or flashes again when the overlay lifts for the next question.
        hideQuizPanelForTransition();
        fadeInTransition(() -> startCountdown(ERROR_COUNTDOWN_SEC, R.string.retry_in, false, () -> {
            // Install next ask under the cover (panel stays alpha 0), then lift overlay.
            bindQuestion(next, /* reveal= */ false);
            fadeOutTransition(() -> {
                inTransition = false;
                slotUiByIndex.clear();
                heldChoiceOrder = null;
                disabledChoices.clear();
                revealBoundQuestion(next);
                persistHeldAsk();
                logPresented("shown", next, "", session.getMissStreak());
            });
        }));
    }

    /** Show a question already bound with {@code reveal=false}. */
    private void revealBoundQuestion(PresentedQuestion presented) {
        if (quizPanel != null) {
            quizPanel.setVisibility(View.VISIBLE);
            quizPanel.setAlpha(1f);
        }
        scheduleNavArm();
        if (PerformanceMode.allowRichMotion(prefs)) {
            startBalloonPulse(questionBalloon, BALLOON_INFLATED, 3);
        }
        if (presented != null) {
            scheduleAnswerHints(presented.question);
        }
    }

    /** Drop the old ask from view while retry / success chrome covers the screen. */
    private void hideQuizPanelForTransition() {
        if (quizPanel == null) return;
        quizPanel.animate().cancel();
        quizPanel.setAlpha(0f);
        // Clear copy so a partial-alpha frame cannot show the previous stem.
        if (spoken != null) spoken.setText("");
        if (symbolic != null) {
            symbolic.setText("");
            symbolicTemplate = "";
        }
        if (digitAnswerView != null) digitAnswerView.setText("");
        if (wrongChoiceOops != null) wrongChoiceOops.setVisibility(View.GONE);
        if (choices != null) choices.removeAllViews();
        if (digitPad != null) digitPad.removeAllViews();
    }

    private void showFailTransitionThenFinish() {
        inTransition = true;
        stopBalloonPulse();
        logEvent("consoling", "", "", session.getMissStreak(), "");
        applyErrorStyle();
        transitionTitle.setText(R.string.fail_title);
        preparePhotoBackground(false);
        // Prep leave during the fail overlay so countdown end only has to finish().
        if (!playMode) prepareUnlockExit();
        fadeInTransition(() -> {
            if (playMode) {
                showPlayChoiceChrome(R.string.play_fail_prompt, false);
                return;
            }
            startFailPulse();
            // Leave on the fail overlay — never fade back to the question before exit.
            startCountdown(FAIL_COUNTDOWN_SEC, R.string.retry_in, true,
                    this::completeUnlockExit);
        });
    }

    private void showSuccessThenFinish() {
        inTransition = true;
        stopBalloonPulse();
        applySuccessStyle();
        transitionTitle.setText(R.string.success_title);
        preparePhotoBackground(true);
        // Start grace / schedule / restore immediately so teardown overlaps the party.
        if (!playMode) prepareUnlockExit();
        fadeInTransition(() -> {
            boolean party = PerformanceMode.allowRichMotion(prefs);
            if (party) {
                startPhotoFlash();
                burstConfetti();
                startBalloonPulse(transitionMessage, BALLOON_SUCCESS_INFLATED, 2);
            }
            long holdMs = PerformanceMode.successHoldMs(prefs);
            if (playMode) {
                showPlayChoiceChrome(R.string.play_success_prompt, true);
                // Finite party, then idle so taps/dumps aren't blocked by looping anims
                if (successEndTick != null) handler.removeCallbacks(successEndTick);
                successEndTick = () -> {
                    successEndTick = null;
                    stopPhotoFlash();
                    stopBalloonPulse();
                };
                handler.postDelayed(successEndTick, holdMs);
                return;
            }
            // Hard lock: success message then auto-finish. Ask another stays practice-only.
            if (successEndTick != null) handler.removeCallbacks(successEndTick);
            successEndTick = () -> {
                successEndTick = null;
                completeUnlockExit();
            };
            handler.postDelayed(successEndTick, holdMs);
        });
    }

    private void showPlayChoiceChrome(int promptRes, boolean successPath) {
        // Ask another / Quit chrome is practice-only. Hard lock auto-finishes.
        if (!playMode) return;
        if (transitionGateIcon != null) transitionGateIcon.setVisibility(View.VISIBLE);
        if (transitionPlayPrompt != null) {
            if (successPath && timeEarnActive && lastEarnGrantedMinutes > 0) {
                transitionPlayPrompt.setText(getString(R.string.play_earn_granted_prompt,
                        lastEarnGrantedMinutes));
            } else if (promptRes != 0) {
                transitionPlayPrompt.setText(promptRes);
            }
            transitionPlayPrompt.setVisibility(View.VISIBLE);
            // Prompt under Great job — keep readable next to 2× CTA labels.
            transitionPlayPrompt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 40);
        }
        if (transitionPlayActions != null) transitionPlayActions.setVisibility(View.VISIBLE);
        // Great-job / play CTAs: 2× prior label sizes (layout heights match).
        setPlayCtaTextSize(R.id.btn_earn_more_time, 40f);
        setPlayCtaTextSize(R.id.btn_ask_another, 36f);
        setPlayCtaTextSize(R.id.btn_quit_play, 44f);
        setPlayCtaTextSize(R.id.btn_view_stats, 34f);
        View parents = findViewById(R.id.btn_play_parents);
        if (parents instanceof TextView) {
            ((TextView) parents).setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f);
        }
        updateEarnMoreTimeButton(successPath);
        transitionRetryLabel.setVisibility(View.GONE);
        transitionCountdown.setVisibility(View.GONE);
        transitionTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 40);
    }

    private void setPlayCtaTextSize(int id, float sp) {
        View v = findViewById(id);
        if (v instanceof TextView) {
            ((TextView) v).setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        }
    }

    private void hidePlayChoiceChrome() {
        if (transitionGateIcon != null) transitionGateIcon.setVisibility(View.GONE);
        if (transitionPlayPrompt != null) transitionPlayPrompt.setVisibility(View.GONE);
        if (transitionPlayActions != null) transitionPlayActions.setVisibility(View.GONE);
        if (btnEarnMoreTime != null) btnEarnMoreTime.setVisibility(View.GONE);
    }

    private void resetTimeEarnSession() {
        timeEarnActive = false;
        lastCorrectTimeEarnApplied = false;
        lastAnswerLatencyMs = -1L;
        lastEarnGrantedMinutes = 0;
        timeEarn = new TimeEarnPolicy(prefs.getTimeEarnCapMinutes(),
                TimeEarnPolicy.DEFAULT_FLOOR_MINUTES);
    }

    private TimeEarnPolicy ensureTimeEarnPolicy() {
        if (timeEarn == null) {
            timeEarn = new TimeEarnPolicy(prefs.getTimeEarnCapMinutes(),
                    TimeEarnPolicy.DEFAULT_FLOOR_MINUTES);
        }
        return timeEarn;
    }

    private boolean shouldShowEarnMoreTime() {
        if (prefs == null) return false;
        if (!playMode) return false;
        TimeEarnPolicy policy = ensureTimeEarnPolicy();
        if (policy.isCapExhausted()) return false;
        return TimeEarnPolicy.isFeatureVisibleAt(
                prefs.nextAlarmAt(), clock.nowMillis(), policy.getCapMinutes());
    }

    private void updateEarnMoreTimeButton(boolean successPath) {
        if (btnEarnMoreTime == null) return;
        boolean show = successPath && shouldShowEarnMoreTime();
        btnEarnMoreTime.setVisibility(show ? View.VISIBLE : View.GONE);
    }

    /** Grant jar minutes for the just-answered correct question (band from latency). */
    private int applyTimeEarnForLastCorrect() {
        if (lastCorrectTimeEarnApplied) return lastEarnGrantedMinutes;
        TimeEarnPolicy policy = ensureTimeEarnPolicy();
        TimeEarnPolicy.Band band = lastAnswerLatencyMs >= 0L
                ? TimeEarnPolicy.bandForLatencyMs(lastAnswerLatencyMs)
                : TimeEarnPolicy.Band.SLOW;
        int granted = policy.recordCorrect(band);
        if (granted > 0) {
            prefs.addMinutes(granted);
            pushJarIfUnlocked();
        }
        lastCorrectTimeEarnApplied = true;
        lastEarnGrantedMinutes = granted;
        return granted;
    }

    /**
     * After Hard unlock already rescheduled, push new jar minutes onto that next
     * alarm immediately so practice Earn more time still delays the upcoming lock.
     */
    private void pushJarIfUnlocked() {
        if (!lockSessionUnlocked || prefs == null) return;
        try {
            AlarmScheduler.applyJarBonusToNextAlarm(this);
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "apply jar after unlock earn", e);
        }
    }

    private void onEarnMoreTime() {
        if (finishing) return;
        if (!playMode) return;
        timeEarnActive = true;
        applyTimeEarnForLastCorrect();
        askAnotherQuestion();
    }

    private void askAnotherQuestion() {
        if (finishing) return;
        if (!playMode) return;
        stopPhotoFlash();
        stopBalloonPulse();
        stopFailPulse();
        if (successEndTick != null) {
            handler.removeCallbacks(successEndTick);
            successEndTick = null;
        }
        try {
            if (session != null && session.isEnded()) {
                stats.appendSession(session);
            } else if (session != null && !session.isEnded()) {
                // Shouldn't happen on success path, but be safe
                session.bypass(clock.nowMillis());
                stats.appendSession(session);
            }
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "ask another persist", e);
        }
        ScoreWidgetProvider.refreshAll(this);
        hidePlayChoiceChrome();
        fadeOutTransition(() -> {
            inTransition = false;
            startRound(TRIGGER_PLAY);
        });
    }

    private void quitPlay() {
        if (finishing) return;
        if (lockSessionUnlocked) {
            pushJarIfUnlocked();
            resetTimeEarnSession();
            stopPhotoFlash();
            stopBalloonPulse();
            if (successEndTick != null) {
                handler.removeCallbacks(successEndTick);
                successEndTick = null;
            }
            completeUnlockExit();
            return;
        }
        if (!playMode) return;
        restorePreviousApp = false;
        resetTimeEarnSession();
        stopPhotoFlash();
        stopBalloonPulse();
        fadeOutTransition(this::finishSession);
    }

    private void openParentsSetup() {
        // Parent override: end hard session before leaving so Accessibility stops confining.
        if (HardGate.isHardLockActive(this)) {
            HardGate.endSession(this, "parent_override");
            if (!playMode && !previewQuestions && session != null) {
                String trigger = session.getTrigger();
                if ("interval".equals(trigger) || "morning".equals(trigger) || "wake".equals(trigger)) {
                    CurriculumAccess.noteRecovery(this);
                }
            }
        }
        Intent i = new Intent(this, SetupActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(i);
        restorePreviousApp = false;
        if (session != null && !session.isEnded()) {
            if (!playMode) {
                session.bypass(clock.nowMillis());
                logPresented("bypass", session.getCurrent(), "", session.getMissStreak());
                finishSession();
            } else {
                finishWithBypass();
            }
        } else {
            finishSession();
        }
    }

    private void openStatsHistory() {
        if (!playMode) return;
        showStatsOverlay();
    }

    private void showStatsOverlay() {
        if (statsOverlay == null) return;
        browsingStats = true;
        statsOverlay.removeAllViews();
        View page = getLayoutInflater().inflate(R.layout.activity_stats, statsOverlay, false);
        statsOverlay.addView(page);
        page.findViewById(R.id.stats_back).setOnClickListener(v -> hideStatsOverlay());
        TextView empty = page.findViewById(R.id.stats_empty);
        LinearLayout list = page.findViewById(R.id.stats_day_list);
        List<StatsStore.DayEntry> days;
        try {
            days = stats.allDayStats(TimeZone.getDefault());
        } catch (Exception e) {
            days = Collections.emptyList();
        }
        if (days.isEmpty()) {
            empty.setVisibility(View.VISIBLE);
        } else {
            empty.setVisibility(View.GONE);
            String todayKey = StatsStore.dayKey(clock.nowMillis(), TimeZone.getDefault(),
                    prefs.getStatsDayBarrierHour());
            StatsHistoryViews.populateDayList(this, list, days, todayKey);
        }
        statsOverlay.setVisibility(View.VISIBLE);
    }

    private void hideStatsOverlay() {
        if (statsOverlay == null) return;
        statsOverlay.setVisibility(View.GONE);
        statsOverlay.removeAllViews();
        browsingStats = false;
    }

    private void startBalloonPulse(View target, float inflateTo, int cycles) {
        if (target == null || cycles <= 0) return;
        stopBalloonPulse();
        balloonTarget = target;
        balloonInflateTo = inflateTo;
        balloonCyclesLeft = cycles;
        balloonRunning = true;
        balloonTarget.setScaleX(1f);
        balloonTarget.setScaleY(1f);
        balloonTarget.post(() -> {
            if (!balloonRunning || finishing || balloonTarget == null) return;
            balloonTarget.setPivotX(balloonTarget.getWidth() / 2f);
            balloonTarget.setPivotY(balloonTarget.getHeight() / 2f);
            runBalloonInflate();
        });
    }

    private void runBalloonInflate() {
        if (!balloonRunning || finishing || balloonTarget == null || balloonCyclesLeft <= 0) {
            stopBalloonPulse();
            return;
        }
        balloonCyclesLeft--;
        balloonTarget.animate().cancel();
        // Pump up — ease out like air filling a balloon
        balloonTarget.animate()
                .scaleX(balloonInflateTo)
                .scaleY(balloonInflateTo)
                .setDuration(BALLOON_INFLATE_MS)
                .setInterpolator(new DecelerateInterpolator(1.4f))
                .withEndAction(() -> {
                    if (!balloonRunning || finishing || balloonTarget == null) return;
                    // Soft settle / exhale
                    balloonTarget.animate()
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(BALLOON_RELAX_MS)
                            .setInterpolator(new AccelerateDecelerateInterpolator())
                            .withEndAction(() -> {
                                if (!balloonRunning || finishing || balloonTarget == null) return;
                                if (balloonCyclesLeft > 0) {
                                    handler.postDelayed(this::runBalloonInflate, BALLOON_PAUSE_MS);
                                } else {
                                    stopBalloonPulse();
                                }
                            })
                            .start();
                })
                .start();
    }

    private void stopBalloonPulse() {
        balloonRunning = false;
        if (balloonTarget != null) {
            balloonTarget.animate().cancel();
            balloonTarget.setScaleX(1f);
            balloonTarget.setScaleY(1f);
        }
        if (questionBalloon != null && questionBalloon != balloonTarget) {
            questionBalloon.animate().cancel();
            questionBalloon.setScaleX(1f);
            questionBalloon.setScaleY(1f);
        }
        if (transitionMessage != null && transitionMessage != balloonTarget) {
            transitionMessage.animate().cancel();
            transitionMessage.setScaleX(1f);
            transitionMessage.setScaleY(1f);
        }
        balloonTarget = null;
    }

    private void applyErrorStyle() {
        hidePlayChoiceChrome();
        transitionMessage.setBackgroundResource(R.drawable.transition_text_plate);
        transitionScrim.setBackgroundColor(Color.parseColor("#B3000000"));
        transitionTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        transitionTitle.setTextColor(color(R.color.transition_title));
        transitionRetryLabel.setVisibility(View.VISIBLE);
        transitionCountdown.setVisibility(View.VISIBLE);
        transitionRetryLabel.setTextColor(color(R.color.transition_body));
        transitionCountdown.setTextColor(color(R.color.transition_countdown));
        confettiLayer.setVisibility(View.GONE);
        confettiLayer.removeAllViews();
    }

    private void applySuccessStyle() {
        hidePlayChoiceChrome();
        transitionMessage.setBackgroundResource(R.drawable.success_text_plate);
        transitionScrim.setBackgroundColor(color(R.color.success_scrim));
        transitionTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 56);
        transitionTitle.setTextColor(color(R.color.success_title));
        transitionRetryLabel.setVisibility(View.GONE);
        transitionCountdown.setVisibility(View.GONE);
        confettiLayer.setVisibility(View.VISIBLE);
        confettiLayer.removeAllViews();
    }

    private int color(int resId) {
        return getResources().getColor(resId, getTheme());
    }

    private void applyQuizBackground() {
        Uri photo = pickPhoto(true);
        Bitmap bmp = photo != null ? PhotoLibrary.decodeSampled(this, photo, 1600, 1000) : null;
        if (bmp != null) {
            quizBg.setImageBitmap(bmp);
            Log.i(AlarmScheduler.TAG, "quiz backdrop loaded source=" + prefs.getPhotoSource());
        } else {
            quizBg.setImageDrawable(null);
            Log.w(AlarmScheduler.TAG, "quiz backdrop empty — no photos");
        }
    }

    private void preparePhotoBackground(boolean forSuccess) {
        photoOverlayB.setVisibility(View.GONE);
        photoOverlayB.setAlpha(0f);
        photoFlashUseB = false;
        Uri photo = pickPhoto(forSuccess);
        Bitmap bmp = photo != null ? PhotoLibrary.decodeSampled(this, photo, 1280, 800) : null;
        if (bmp != null) {
            photoOverlay.setImageBitmap(bmp);
            photoOverlay.setBackground(null);
            photoOverlay.setVisibility(View.VISIBLE);
            photoOverlay.setScaleX(1f);
            photoOverlay.setScaleY(1f);
            photoOverlay.setAlpha(1f);
        } else {
            photoOverlay.setImageDrawable(null);
            photoOverlay.setBackgroundColor(forSuccess
                    ? Color.parseColor("#2E9B5A")
                    : Color.parseColor("#1A3A4A"));
            photoOverlay.setVisibility(View.VISIBLE);
        }
        transitionScrim.setAlpha(1f);
        transitionMessage.setAlpha(1f);
        transitionMessage.setScaleX(1f);
        transitionMessage.setScaleY(1f);
        transitionCountdown.setScaleX(1f);
        transitionCountdown.setScaleY(1f);
        if (forSuccess) {
            successPhotos = new ArrayList<>(PhotoLibrary.listForQuiz(this, true));
            Collections.shuffle(successPhotos, random);
            successPhotoIndex = 0;
            Log.i(AlarmScheduler.TAG, "success slideshow photos=" + successPhotos.size());
        }
    }

    private void fadeInTransition(Runnable after) {
        quizPanel.animate().cancel();
        transitionOverlay.animate().cancel();
        transitionOverlay.setVisibility(View.VISIBLE);
        // Never leave the previous ask ghosted under the overlay (was 0.15f).
        if (quizPanel != null) {
            quizPanel.animate().cancel();
            quizPanel.setAlpha(0f);
        }
        if (!PerformanceMode.allowRichMotion(prefs)) {
            transitionOverlay.setAlpha(1f);
            photoOverlay.setScaleX(1f);
            photoOverlay.setScaleY(1f);
            transitionMessage.setScaleX(1f);
            transitionMessage.setScaleY(1f);
            if (after != null) after.run();
            return;
        }
        transitionOverlay.setAlpha(0f);
        photoOverlay.setScaleX(1f);
        photoOverlay.setScaleY(1f);
        // Short Ken Burns only — long animations block UIAutomator idle / make dumps flaky
        photoOverlay.setScaleX(1f);
        photoOverlay.setScaleY(1f);
        photoOverlay.animate()
                .scaleX(1.06f)
                .scaleY(1.06f)
                .setDuration(FADE_MS + 150)
                .setInterpolator(new AccelerateDecelerateInterpolator())
                .start();
        transitionOverlay.animate()
                .alpha(1f)
                .setDuration(FADE_MS)
                .setInterpolator(new AccelerateDecelerateInterpolator())
                .withEndAction(() -> {
                    if (after != null) after.run();
                })
                .start();
        // Pop the readable text plate in
        transitionMessage.setScaleX(0.85f);
        transitionMessage.setScaleY(0.85f);
        transitionMessage.animate()
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(FADE_MS)
                .setInterpolator(new OvershootInterpolator(1.2f))
                .start();
    }

    private void fadeOutTransition(Runnable after) {
        stopFailPulse();
        stopPhotoFlash();
        photoOverlay.animate().cancel();
        photoOverlayB.animate().cancel();
        // Keep quiz panel hidden during the lift — caller reveals after binding the
        // next ask (or finishing). Restoring alpha here flashed the previous question.
        if (quizPanel != null) {
            quizPanel.animate().cancel();
            quizPanel.setAlpha(0f);
        }
        if (!PerformanceMode.allowRichMotion(prefs)) {
            hideTransitionOverlayImmediate();
            if (after != null) after.run();
            return;
        }
        transitionOverlay.animate()
                .alpha(0f)
                .setDuration(FADE_MS)
                .withEndAction(() -> {
                    hideTransitionOverlayImmediate();
                    if (after != null) after.run();
                })
                .start();
    }

    private void hideTransitionOverlayImmediate() {
        stopFailPulse();
        stopPhotoFlash();
        if (countdownTick != null) {
            handler.removeCallbacks(countdownTick);
            countdownTick = null;
        }
        transitionOverlay.animate().cancel();
        photoOverlay.animate().cancel();
        photoOverlayB.animate().cancel();
        transitionOverlay.setVisibility(View.GONE);
        transitionOverlay.setAlpha(1f);
        photoOverlay.setScaleX(1f);
        photoOverlay.setScaleY(1f);
        photoOverlayB.setVisibility(View.GONE);
        confettiLayer.setVisibility(View.GONE);
        confettiLayer.removeAllViews();
    }

    private void startCountdown(int seconds, int labelRes, boolean celebratoryPulse, Runnable onDone) {
        if (countdownTick != null) handler.removeCallbacks(countdownTick);
        final int[] left = {seconds};
        transitionRetryLabel.setText(labelRes);
        transitionCountdown.setText(String.valueOf(left[0]));
        bumpCountdown();
        countdownTick = new Runnable() {
            @Override public void run() {
                left[0]--;
                if (left[0] <= 0) {
                    countdownTick = null;
                    if (onDone != null) onDone.run();
                    return;
                }
                transitionCountdown.setText(String.valueOf(left[0]));
                bumpCountdown();
                if (celebratoryPulse) bumpMessagePlate();
                handler.postDelayed(this, 1000);
            }
        };
        handler.postDelayed(countdownTick, 1000);
    }

    private void startPhotoFlash() {
        stopPhotoFlash();
        if (!PerformanceMode.allowRichMotion(prefs)) return;
        if (successPhotos.isEmpty()) return;
        photoFlashTick = new Runnable() {
            @Override public void run() {
                if (!inTransition || successPhotos.isEmpty()) return;
                Uri next = successPhotos.get(successPhotoIndex % successPhotos.size());
                successPhotoIndex++;
                Bitmap bmp = PhotoLibrary.decodeSampled(QuizActivity.this, next, 960, 640);
                if (bmp != null) {
                    ImageView incoming = photoFlashUseB ? photoOverlay : photoOverlayB;
                    ImageView outgoing = photoFlashUseB ? photoOverlayB : photoOverlay;
                    incoming.setImageBitmap(bmp);
                    incoming.setVisibility(View.VISIBLE);
                    incoming.setAlpha(0f);
                    incoming.setScaleX(1.04f);
                    incoming.setScaleY(1.04f);
                    incoming.animate().cancel();
                    outgoing.animate().cancel();
                    incoming.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(90).start();
                    outgoing.animate().alpha(0f).setDuration(90).start();
                    photoFlashUseB = !photoFlashUseB;
                    // Tint scrim through bright colors for a party feel
                    int c = CONFETTI_COLORS[successPhotoIndex % CONFETTI_COLORS.length];
                    int scrim = (0x99 << 24) | (c & 0x00FFFFFF);
                    transitionScrim.setBackgroundColor(scrim);
                }
                handler.postDelayed(this, PHOTO_FLASH_MS);
            }
        };
        handler.post(photoFlashTick);
    }

    private void stopPhotoFlash() {
        if (photoFlashTick != null) {
            handler.removeCallbacks(photoFlashTick);
            photoFlashTick = null;
        }
        photoOverlayB.animate().cancel();
        photoOverlayB.setVisibility(View.GONE);
        photoOverlayB.setAlpha(0f);
        photoOverlay.setAlpha(1f);
    }

    private void burstConfetti() {
        if (!PerformanceMode.allowRichMotion(prefs)) return;
        confettiLayer.removeAllViews();
        confettiLayer.setVisibility(View.VISIBLE);
        int w = transitionOverlay.getWidth();
        int h = transitionOverlay.getHeight();
        if (w <= 0) w = getResources().getDisplayMetrics().widthPixels;
        if (h <= 0) h = getResources().getDisplayMetrics().heightPixels;
        for (int i = 0; i < 18; i++) {
            View bit = new View(this);
            int size = dp(10 + random.nextInt(14));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(size, size);
            int startX = random.nextInt(Math.max(1, w));
            lp.leftMargin = startX;
            lp.topMargin = -dp(20);
            bit.setLayoutParams(lp);
            GradientDrawable shape = new GradientDrawable();
            shape.setShape(random.nextBoolean()
                    ? GradientDrawable.OVAL
                    : GradientDrawable.RECTANGLE);
            shape.setColor(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
            shape.setCornerRadius(dp(4));
            bit.setBackground(shape);
            bit.setRotation(random.nextInt(360));
            confettiLayer.addView(bit);
            float endY = h + dp(40);
            float endX = startX + (random.nextInt(240) - 120);
            long dur = 700 + random.nextInt(500);
            bit.animate()
                    .translationY(endY)
                    .translationX(endX - startX)
                    .rotation(bit.getRotation() + 180 + random.nextInt(180))
                    .alpha(0f)
                    .setDuration(dur)
                    .setInterpolator(new AccelerateInterpolator())
                    .start();
        }
    }

    private void bumpCountdown() {
        if (!PerformanceMode.allowRichMotion(prefs)) return;
        transitionCountdown.animate().cancel();
        transitionCountdown.setScaleX(0.55f);
        transitionCountdown.setScaleY(0.55f);
        transitionCountdown.setAlpha(0.35f);
        transitionCountdown.setRotation(-8f);
        transitionCountdown.animate()
                .scaleX(1f)
                .scaleY(1f)
                .alpha(1f)
                .rotation(0f)
                .setDuration(360)
                .setInterpolator(new OvershootInterpolator(2.4f))
                .start();
    }

    private void bumpMessagePlate() {
        if (!PerformanceMode.allowRichMotion(prefs)) return;
        transitionMessage.animate().cancel();
        transitionMessage.setRotation(0f);
        transitionMessage.animate()
                .scaleX(1.08f)
                .scaleY(1.08f)
                .rotation(2f)
                .setDuration(200)
                .withEndAction(() -> transitionMessage.animate()
                        .scaleX(1f)
                        .scaleY(1f)
                        .rotation(0f)
                        .setDuration(260)
                        .setInterpolator(new OvershootInterpolator(1.1f))
                        .start())
                .start();
    }

    private void startFailPulse() {
        stopFailPulse();
        // Soft plate bounce on each countdown tick (no continuous animator loop).
        transitionScrim.setAlpha(1f);
        bumpMessagePlate();
    }

    private void stopFailPulse() {
        if (pulseAnim != null) {
            handler.removeCallbacks(pulseAnim);
            pulseAnim = null;
        }
        transitionScrim.animate().cancel();
        transitionScrim.setAlpha(1f);
    }

    private void finishWithBypass() {
        if (finishing) return;
        PresentedQuestion cur = session.getCurrent();
        String qid = cur != null ? cur.id() : "";
        if (!currentAnswered && !qid.isEmpty()) {
            logPresented("skipped", cur, "", session.getMissStreak());
            currentAnswered = true; // avoid double-count
        }
        session.bypass(clock.nowMillis());
        logPresented("bypass", cur, "", session.getMissStreak());
        finishSession();
    }

    /**
     * Heavy unlock teardown that should overlap the success/fail celebration:
     * hide quiz under overlay, clear Hard confine + grace, persist stats, re-arm
     * schedule, and kick return-to-app. Does <em>not</em> call {@link #finish()} or
     * stop celebration animations.
     */
    private void prepareUnlockExit() {
        if (unlockExitPrepared || playMode) return;
        unlockExitPrepared = true;
        lockSessionUnlocked = true;
        mediaResumePending = true;

        // Keep success/fail overlay covering the quiz until the activity is gone.
        if (quizPanel != null) {
            quizPanel.animate().cancel();
            quizPanel.setAlpha(0f);
            quizPanel.setVisibility(View.INVISIBLE);
        }
        if (transitionOverlay != null) {
            transitionOverlay.setVisibility(View.VISIBLE);
            transitionOverlay.setAlpha(1f);
        }

        QuizLaunch.cancelNotification(this);
        String outcome = session != null && session.getOutcome() != null
                ? session.getOutcome().name().toLowerCase() : "";
        long now = clock.nowMillis();
        prefs.setPendingScreenLock(false);
        prefs.beginUnlockGrace(now);
        String reason = outcome.isEmpty() ? "session_end" : outcome;
        if ("bypass".equals(reason)) reason = "parent_or_bypass";
        if (prefs.isHardSessionActive()) {
            HardGate.endSession(this, reason);
        } else {
            Log.i(AlarmScheduler.TAG, "prepareUnlockExit grace set reason=" + reason);
        }

        try {
            if (session != null) stats.appendSession(session);
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "stats session", e);
            Diag.nonFatal(this, "stats_session", e);
        }
        String sessionType = "lock";
        String trigger = session != null ? session.getTrigger() : "";
        Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                now, TimeZone.getDefault(), DiagnosticsStore.KIND_QUIZ_ENDED,
                trigger, sessionType, prefs.nextAlarmAt(), prefs.getIntervalMs(), prefs.getJitterMs(),
                null, outcome));
        ScoreWidgetProvider.refreshAll(this);
        if (PerformanceMode.isSlim(prefs)) {
            Diag.compactLocal(this);
        }
        AlarmScheduler.scheduleAfterSessionEnd(this);
        // Active quiz UI only — no idle/background upload.
        Diag.flushAfterInteractiveSession(this);
        // Primary tip profile pull: after unlock, ask already cleared — admin curriculum applies.
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.applyPendingIfSafe(this);
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.maybePullAsync(this, "unlock");
        // Do not ForegroundApp.restore() here — that would steal focus mid-celebration.
        // Restore runs in completeUnlockExit when the party has had its hold time.
        Log.i(AlarmScheduler.TAG, "unlock exit prepared during celebration");
    }

    /**
     * End the activity after {@link #prepareUnlockExit()} (or do both for bypass).
     * Celebration animations keep running until the window is destroyed.
     */
    private void completeUnlockExit() {
        if (finishing) return;
        if (!lockSessionUnlocked && !playMode) prepareUnlockExit();
        finishing = true;
        inTransition = false;
        successEndTick = null;
        // Do not cancel celebration callbacks here — finish() tears the window down.
        // Drop only reintercept-style posts by ignoring them via finishing + cleared hard.

        if (lockSessionUnlocked && restorePreviousApp && PerformanceMode.allowReturnToApp(prefs)) {
            try {
                ForegroundApp.restore(this);
            } catch (Exception e) {
                Log.e(AlarmScheduler.TAG, "restore previous app", e);
            }
            // Brief beat so restore can win focus while success is still on screen.
            handler.postDelayed(this::finish, 120);
            return;
        }
        AppPrefs clear = new AppPrefs(this);
        clear.setResumePackage(null);
        clear.setResumeClass(null);
        finish();
    }

    private void finishSession() {
        if (finishing) return;
        if (playMode) {
            finishing = true;
            inTransition = false;
            mediaResumePending = true;
            stopBalloonPulse();
            stopPhotoFlash();
            handler.removeCallbacksAndMessages(null);
            successEndTick = null;
            QuizLaunch.cancelNotification(this);
            try {
                if (session != null) stats.appendSession(session);
            } catch (Exception e) {
                Log.e(AlarmScheduler.TAG, "stats session", e);
                Diag.nonFatal(this, "stats_session", e);
            }
            String outcome = session != null && session.getOutcome() != null
                    ? session.getOutcome().name().toLowerCase() : "";
            String trigger = session != null ? session.getTrigger() : "";
            Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                    clock.nowMillis(), TimeZone.getDefault(), DiagnosticsStore.KIND_QUIZ_ENDED,
                    trigger, "play", prefs.nextAlarmAt(), prefs.getIntervalMs(), prefs.getJitterMs(),
                    null, outcome));
            ScoreWidgetProvider.refreshAll(this);
            if (PerformanceMode.isSlim(prefs)) {
                Diag.compactLocal(this);
            }
            Diag.flushAfterInteractiveSession(this);
            AppPrefs clear = new AppPrefs(this);
            clear.setResumePackage(null);
            clear.setResumeClass(null);
            finish();
            return;
        }
        prepareUnlockExit();
        completeUnlockExit();
    }

    /** Wrong taps so far per ask id in this quiz screen (cleared on correct). */
    private final Map<String, Integer> wrongTapsByQid = new HashMap<>();

    private void logPresented(String type, PresentedQuestion presented, String choice, int streak) {
        String qid = presented == null ? "" : presented.id();
        String format = presented != null && presented.format != null ? presented.format.id : "";
        String template = presented != null && presented.question != null
                ? presented.question.effectiveTemplate() : "";
        // 1-based tap index on this ask: lets stats separate first-try solves from retries.
        int attempt = 0;
        if (!qid.isEmpty()) {
            Integer prior = wrongTapsByQid.get(qid);
            int wrongSoFar = prior == null ? 0 : prior;
            if ("wrong".equals(type)) {
                wrongSoFar++;
                wrongTapsByQid.put(qid, wrongSoFar);
                attempt = wrongSoFar;
            } else if ("correct".equals(type)) {
                attempt = wrongSoFar + 1;
                wrongTapsByQid.remove(qid);
            }
        }
        logEvent(type, qid, choice, streak, format, attempt, template);
    }

    private void logEvent(String type, String qid, String choice, int streak, String renderFormat) {
        logEvent(type, qid, choice, streak, renderFormat, 0, "");
    }

    private void logEvent(String type, String qid, String choice, int streak, String renderFormat,
                          int attempt, String template) {
        long now = clock.nowMillis();
        long latency = -1L;
        if ("shown".equals(type)) {
            questionShownAt = now;
        } else if (questionShownAt > 0
                && ("correct".equals(type) || "wrong".equals(type) || "skipped".equals(type))) {
            latency = Math.max(0L, now - questionShownAt);
        }
        String sessionType = playMode ? StatsStore.SESSION_PLAY : StatsStore.SESSION_LOCK;
        String curriculumId = CurriculumIds.fromQuestionIdOr(qid, prefs.getActiveCurriculumId());
        String trigger = session != null ? session.getTrigger() : "";
        boolean demo = StatsStore.isDemoTrigger(trigger);
        String format = renderFormat == null ? "" : renderFormat;
        try {
            stats.appendEvent(new StatsEvent(now, session.getSessionId(), type, qid, choice, streak,
                    latency, curriculumId, sessionType, demo, format, attempt, template),
                    TimeZone.getDefault());
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "stats event", e);
            Diag.nonFatal(this, "stats_event", e);
        }
        if ("correct".equals(type) || "wrong".equals(type) || "skipped".equals(type)
                || "abandoned".equals(type) || "bypass".equals(type) || "consoling".equals(type)) {
            Diag.breadcrumb(this, DiagBreadcrumb.builder(now, DiagnosticsStore.KIND_QUIZ)
                    .sessionType(sessionType)
                    .curriculumId(curriculumId)
                    .questionId(qid)
                    .outcome(type)
                    .latencyMs(latency)
                    .missStreak(streak)
                    .trigger(session != null ? session.getTrigger() : "")
                    .build());
        }
        if ("shown".equals(type) || "correct".equals(type) || "wrong".equals(type)
                || "skipped".equals(type) || "abandoned".equals(type)) {
            refreshQuizDayStats();
            ScoreWidgetProvider.refreshAllOnAnswer(this);
        }
        if ("correct".equals(type) || "wrong".equals(type) || "skipped".equals(type)) {
            maybeAutoLevelUp();
        }
    }

    /**
     * Fresh picker wired to the persisted variety history (a lock session is a single ask, so
     * every session builds a new picker — see {@link QuestionPicker#attachStore}).
     */
    private QuestionPicker newPicker() {
        final AppPrefs p = prefs != null ? prefs : new AppPrefs(this);
        return new QuestionPicker(catalog, random)
                .setCurriculumLevel(p.getCurriculumLevel())
                .attachStore(new QuestionPicker.RecentStore() {
            @Override public String load() { return p.getPickerRecent(); }
            @Override public void save(String state) { p.setPickerRecent(state); }
        });
    }

    /**
     * Close a held ask that will not be restored. Screen-off keeps the hold so
     * wake can restore the same ask; stale pending / a fresh startRound logs abandoned.
     */
    private void abandonHeldAskIfOpen() {
        if (prefs == null || !prefs.hasHeldAsk()) return;
        if (currentAnswered && session != null && session.getCurrent() != null
                && prefs.getHeldAskQid().equals(session.getCurrent().id())) {
            return;
        }
        PresentedQuestion cur = session != null ? session.getCurrent() : null;
        if (cur != null && !currentAnswered) {
            logPresented("abandoned", cur, "", session.getMissStreak());
            currentAnswered = true;
            return;
        }
        try {
            if (stats == null) stats = Diag.stats(this);
            String qid = prefs.getHeldAskQid();
            String format = prefs.getHeldAskFormat();
            String sessionType = prefs.getHeldAskPlay()
                    ? StatsStore.SESSION_PLAY : StatsStore.SESSION_LOCK;
            stats.appendEvent(new StatsEvent(clock.nowMillis(), prefs.getHeldAskSessionId(),
                    "abandoned", qid, "", prefs.getHeldAskMiss(), -1L,
                    CurriculumIds.fromQuestionIdOr(qid, prefs.getActiveCurriculumId()),
                    sessionType, false, format, 0, ""), TimeZone.getDefault());
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "abandon held ask", e);
        }
    }

    /** Bump active curriculum_level when today's stats clear soft gates (once per stats day). */
    private void maybeAutoLevelUp() {
        if (prefs == null || !prefs.isAutoLevelUpEnabled()) return;
        try {
            // Today's counters do not reset after a bump, so without this guard every following
            // answer re-evaluates the same eligible day and cascades L1 → L2 → L3 in two taps.
            String statsDay = StatsStore.dayKey(clock.nowMillis(), TimeZone.getDefault(),
                    prefs.getStatsDayBarrierHour());
            if (net.clevertree.quizgate.core.AutoLevelUp.alreadyBumpedToday(
                    prefs.getAutoLevelUpDay(), statsDay)) return;
            StatsStore.DayStats day = stats.dayStats(clock.nowMillis(), TimeZone.getDefault());
            int before = prefs.getCurriculumLevel();
            int after = net.clevertree.quizgate.core.AutoLevelUp.maybeBump(
                    before, true,
                    day.questionsAsked, day.answeredRight, day.answeredWrong, day.skipped,
                    day.firstTry, day.missed,
                    prefs.getLevelUpMinAccuracyPct(), prefs.getLevelUpMinCorrect(),
                    prefs.getLevelUpMaxSkipPct());
            if (after > before) {
                prefs.setCurriculumLevel(after);
                prefs.setAutoLevelUpDay(statsDay);
                CatalogLoader.clearCache();
                CurriculumStore.clearCache();
                if (!loadEligibleQuestions()) return;
                picker = newPicker();
                Log.i(AlarmScheduler.TAG, "auto_level_up " + before + "→" + after
                        + " right=" + day.answeredRight + " wrong=" + day.answeredWrong
                        + " skip=" + day.skipped);
                Diag.breadcrumb(this, DiagBreadcrumb.builder(clock.nowMillis(),
                                DiagnosticsStore.KIND_QUIZ)
                        .curriculumId(prefs.getActiveCurriculumId())
                        .outcome("auto_level_up")
                        .message("L" + before + "→L" + after)
                        .build());
            }
        } catch (Exception e) {
            Log.w(AlarmScheduler.TAG, "auto_level_up failed", e);
        }
    }

    private Uri pickPhoto(boolean forSuccess) {
        List<Uri> pool = PhotoLibrary.listForQuiz(this, forSuccess);
        if (pool.isEmpty()) {
            pool = devicePhotos;
        } else {
            devicePhotos = pool;
        }
        if (pool.isEmpty()) return null;
        return pool.get(random.nextInt(pool.size()));
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /** Color chip helpers for color questions. */
    private static final class MapColors {
        Integer forChoice(String type, String choice) {
            if (!"color".equals(type)) return null;
            switch (choice) {
                case "red": return Color.parseColor("#E74C3C");
                case "blue": return Color.parseColor("#3498DB");
                case "green": return Color.parseColor("#27AE60");
                case "yellow": return Color.parseColor("#F1C40F");
                case "orange": return Color.parseColor("#E67E22");
                case "purple": return Color.parseColor("#9B59B6");
                case "brown": return Color.parseColor("#8B5A2B");
                case "pink": return Color.parseColor("#FF8FB1");
                case "black": return Color.parseColor("#2C3E50");
                default: return Color.WHITE;
            }
        }
    }
}
