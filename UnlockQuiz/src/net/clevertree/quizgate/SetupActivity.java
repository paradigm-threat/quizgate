package net.clevertree.quizgate;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import net.clevertree.quizgate.core.AnonUserId;
import net.clevertree.quizgate.core.BuildFingerprint;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.DiagnosticsStore;
import net.clevertree.quizgate.core.Scheduler;
import net.clevertree.quizgate.core.StatsStore;
import net.clevertree.quizgate.core.SystemClock;
import net.clevertree.quizgate.telemetry.RemoteRegister;
import net.clevertree.quizgate.telemetry.FamilyPairing;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.TimeZone;

public class SetupActivity extends Activity {
    private TextView status;
    private TextView minutesJar;
    private TextView nextQuiz;
    private TextView scheduleHealth;
    private View statsCard;
    private TextView statsMood;
    private TextView statsAskedNum;
    private TextView statsRightNum;
    private TextView statsWrongNum;
    private TextView statsSkippedNum;
    private TextView statsContext;
    private CheckBox syncEnabled;
    private CheckBox remoteManagement;
    private EditText parentEmail;
    private EditText learnerName;
    private EditText homePlace;
    private TextView uuidLine;
    private TextView pillArmed;
    private TextView pillA11y;
    private ScrollView setupScroll;
    private Button curriculumPicker;
    private Spinner tierSpinner;
    private Spinner perfModeSpinner;
    private TextView perfDetail;
    private TextView gateReliabilityStats;
    private TextView intervalValue;
    private TextView jitterValue;
    private TextView windowValue;
    private Button addWidget;
    private LinearLayout reqList;
    private View reqCard;
    private boolean suppressSpinner;
    private boolean suppressPerfSpinner;
    private boolean skipAuthWarn;
    private final Handler countdownHandler = new Handler(Looper.getMainLooper());
    private final Runnable countdownTick = new Runnable() {
        @Override public void run() {
            refreshCountdown();
            long tick = PerformanceMode.setupCountdownTickMs(new AppPrefs(SetupActivity.this));
            countdownHandler.postDelayed(this, tick);
        }
    };

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_setup);
        UiChrome.padSystemBars(this);
        status = findViewById(R.id.setup_status);
        minutesJar = findViewById(R.id.minutes_jar);
        nextQuiz = findViewById(R.id.setup_next_quiz);
        scheduleHealth = findViewById(R.id.setup_schedule_health);
        statsCard = findViewById(R.id.stats_card);
        statsMood = findViewById(R.id.stats_mood);
        statsAskedNum = findViewById(R.id.stats_asked_num);
        statsRightNum = findViewById(R.id.stats_right_num);
        statsWrongNum = findViewById(R.id.stats_wrong_num);
        statsSkippedNum = findViewById(R.id.stats_skipped_num);
        statsContext = findViewById(R.id.stats_context);
        syncEnabled = findViewById(R.id.sync_enabled);
        remoteManagement = findViewById(R.id.remote_management);
        parentEmail = findViewById(R.id.parent_email);
        learnerName = findViewById(R.id.learner_name);
        homePlace = findViewById(R.id.home_place);
        uuidLine = findViewById(R.id.setup_uuid_line);
        curriculumPicker = findViewById(R.id.btn_curriculum_picker);
        curriculumPicker.setOnClickListener(v ->
                CurriculumChooser.show(this, this::refreshCurriculumPicker));
        tierSpinner = findViewById(R.id.tier_spinner);
        perfModeSpinner = findViewById(R.id.perf_mode_spinner);
        perfDetail = findViewById(R.id.setup_perf_detail);
        gateReliabilityStats = findViewById(R.id.setup_gate_ab_stats);
        intervalValue = findViewById(R.id.setup_interval_value);
        jitterValue = findViewById(R.id.setup_jitter_value);
        windowValue = findViewById(R.id.setup_window_value);
        Button arm = findViewById(R.id.btn_arm);
        Button force = findViewById(R.id.btn_force);
        addWidget = findViewById(R.id.btn_add_widget);
        reqList = findViewById(R.id.setup_req_list);
        reqCard = findViewById(R.id.setup_req_card);
        pillArmed = findViewById(R.id.setup_pill_armed);
        pillA11y = findViewById(R.id.setup_pill_a11y);
        setupScroll = findViewById(R.id.setup_scroll);
        Button syncNow = findViewById(R.id.btn_sync_now);

        AppPrefs prefs = new AppPrefs(this);
        syncEnabled.setChecked(prefs.isSyncEnabled());
        syncEnabled.setOnCheckedChangeListener((b, checked) -> {
            prefs.setSyncEnabled(checked);
            if (checked) CurriculumIndexClient.syncIfEnabled(this);
        });
        if (remoteManagement != null) {
            remoteManagement.setChecked(prefs.isRemoteManagementEnabled());
        }
        if (parentEmail != null) {
            parentEmail.setText(prefs.getParentEmail());
        }
        if (learnerName != null) {
            learnerName.setText(prefs.getLearnerName());
        }
        if (homePlace != null) {
            homePlace.setText(prefs.getHomePlace());
        }
        if (uuidLine != null) {
            uuidLine.setText(getString(R.string.setup_uuid_line, AnonUserId.getOrCreate(this)));
        }
        Button remoteSave = findViewById(R.id.btn_remote_save);
        if (remoteSave != null) {
            remoteSave.setOnClickListener(v -> saveRemoteManagement());
        }
        Button done = findViewById(R.id.btn_setup_done);
        if (done != null) {
            done.setOnClickListener(v -> {
                saveLocalProfile();
                finish();
            });
        }
        Button copyUuid = findViewById(R.id.btn_copy_uuid);
        if (copyUuid != null) {
            copyUuid.setOnClickListener(v -> copyDeviceUuid());
        }
        Button openAdmin = findViewById(R.id.btn_open_admin);
        if (openAdmin != null) {
            openAdmin.setOnClickListener(v -> openExternalPage(BuildFingerprint.ADMIN_URL));
        }
        bindFamilyPairing();
        Button privacy = findViewById(R.id.btn_privacy_policy);
        if (privacy != null) {
            privacy.setOnClickListener(v -> openExternalPage(BuildFingerprint.PRIVACY_URL));
        }
        Button feedback = findViewById(R.id.btn_send_feedback);
        if (feedback != null) {
            feedback.setOnClickListener(v -> openExternalPage(BuildFingerprint.FEEDBACK_URL));
        }
        bindSectionRail();
        bindPerfModeSpinner();
        syncNow.setOnClickListener(v -> {
            if (!prefs.isSyncEnabled()) {
                Toast.makeText(this, "Enable auto-sync first", Toast.LENGTH_SHORT).show();
                return;
            }
            Toast.makeText(this, "Syncing curricula…", Toast.LENGTH_SHORT).show();
            CurriculumIndexClient.syncIfEnabled(this);
            curriculumPicker.postDelayed(this::refreshCurriculumPicker, 2500);
        });

        findViewById(R.id.btn_setup_interval_minus).setOnClickListener(v -> bumpInterval(-1));
        findViewById(R.id.btn_setup_interval_plus).setOnClickListener(v -> bumpInterval(1));
        findViewById(R.id.btn_setup_jitter_minus).setOnClickListener(v -> bumpJitter(-1));
        findViewById(R.id.btn_setup_jitter_plus).setOnClickListener(v -> bumpJitter(1));

        arm.setOnClickListener(v -> armNow());
        force.setOnClickListener(v -> {
            Intent i = new Intent(this, QuizActivity.class);
            i.putExtra(QuizActivity.EXTRA_TRIGGER, "adb_force");
            startActivity(i);
        });
        if (addWidget != null) {
            addWidget.setOnClickListener(v -> requestHomeWidget());
        }
        refreshCurriculumPicker();
        applyDevExtras(getIntent());
        // Hard-only: migrate any legacy soft pref.
        new AppPrefs(this).setGateMode(GateMode.HARD);
        refreshScheduleLabels();
        refreshStatus();
        CurriculumIndexClient.syncIfEnabled(this);
    }

    private void bindSectionRail() {
        bindRail(R.id.rail_health, R.id.setup_section_health);
        bindRail(R.id.rail_learning, R.id.setup_section_learning);
        bindRail(R.id.rail_schedule, R.id.setup_section_schedule);
        bindRail(R.id.rail_remote, R.id.setup_section_remote);
        bindRail(R.id.rail_permissions, R.id.setup_req_card);
        bindRail(R.id.rail_advanced, R.id.setup_section_advanced);
    }

    private void bindRail(int buttonId, int sectionId) {
        View btn = findViewById(buttonId);
        if (btn == null) return;
        btn.setOnClickListener(v -> scrollToSection(sectionId));
    }

    private void scrollToSection(int sectionId) {
        if (setupScroll == null) return;
        View section = findViewById(sectionId);
        if (section == null) return;
        setupScroll.post(() -> {
            int y = section.getTop();
            View parent = (View) section.getParent();
            while (parent != null && parent != setupScroll) {
                y += parent.getTop();
                if (!(parent.getParent() instanceof View)) break;
                parent = (View) parent.getParent();
            }
            setupScroll.smoothScrollTo(0, Math.max(0, y - dp(8)));
        });
    }

    private void copyDeviceUuid() {
        String uuid = AnonUserId.getOrCreate(this);
        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (cm != null) {
            cm.setPrimaryClip(ClipData.newPlainText("Device UUID", uuid));
        }
        Toast.makeText(this, R.string.setup_uuid_copied, Toast.LENGTH_LONG).show();
    }

    private void bindFamilyPairing() {
        Button start = findViewById(R.id.btn_family_pair);
        Button check = findViewById(R.id.btn_family_check);
        TextView status = findViewById(R.id.family_pair_status);
        start.setOnClickListener(v -> updateFamilyPairing(start, check, status, true));
        check.setOnClickListener(v -> updateFamilyPairing(start, check, status, false));
    }

    private void updateFamilyPairing(Button start, Button check, TextView status, boolean create) {
        Button open = findViewById(R.id.btn_family_open_admin);
        View codePanel = findViewById(R.id.family_pair_code_panel);
        TextView code = findViewById(R.id.family_pair_code);
        if (create) {
            open.setVisibility(View.GONE);
            codePanel.setVisibility(View.GONE);
        }
        start.setEnabled(false);
        check.setEnabled(false);
        status.setText(R.string.family_pair_working);
        new Thread(() -> {
            String result;
            try {
                result = create ? FamilyPairing.start(this) : FamilyPairing.status(this);
            } catch (Exception e) {
                result = null;
            }
            String value = result;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                start.setEnabled(true);
                check.setEnabled(true);
                if (value == null) {
                    status.setText(R.string.family_pair_failed);
                } else if (create) {
                    code.setText(value);
                    StringBuilder spoken = new StringBuilder(value.length() * 2);
                    for (int i = 0; i < value.length(); i++) {
                        if (i > 0) spoken.append(' ');
                        spoken.append(value.charAt(i));
                    }
                    code.setContentDescription(getString(R.string.family_pair_code_spoken, spoken.toString()));
                    codePanel.setVisibility(View.VISIBLE);
                    codePanel.post(() -> {
                        android.graphics.Rect bounds = new android.graphics.Rect();
                        codePanel.getDrawingRect(bounds);
                        codePanel.requestRectangleOnScreen(bounds, false);
                    });
                    status.setText(R.string.family_pair_code_help);
                    open.setOnClickListener(v -> openExternalPage("https://admin.quizgate.app/account#pair=" + Uri.encode(value)));
                    open.setVisibility(View.VISIBLE);
                } else if ("active".equals(value)) {
                    codePanel.setVisibility(View.GONE);
                    open.setVisibility(View.GONE);
                    new AppPrefs(this).setRemoteManagementEnabled(true);
                    if (remoteManagement != null) remoteManagement.setChecked(true);
                    status.setText(R.string.family_pair_active);
                    Diag.flushAfterInteractiveSession(this);
                } else if ("pending".equals(value)) {
                    status.setText(R.string.family_pair_pending);
                } else if ("retired".equals(value)) {
                    codePanel.setVisibility(View.GONE);
                    open.setVisibility(View.GONE);
                    status.setText(R.string.family_pair_retired);
                } else {
                    codePanel.setVisibility(View.GONE);
                    open.setVisibility(View.GONE);
                    status.setText(R.string.family_pair_expired);
                }
            });
        }, "qg-family-pairing").start();
    }

    private void openExternalPage(String url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        try {
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, url, Toast.LENGTH_LONG).show();
        }
    }

    private void bindPerfModeSpinner() {
        if (perfModeSpinner == null) return;
        AppPrefs prefs = new AppPrefs(this);
        // Order: Auto (0), Performance (1), Slim (2)
        List<String> labels = new ArrayList<>();
        labels.add(getString(R.string.setup_perf_auto));
        labels.add(getString(R.string.setup_perf_performance));
        labels.add(getString(R.string.setup_perf_slim));
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this,
                android.R.layout.simple_spinner_dropdown_item, labels);
        suppressPerfSpinner = true;
        perfModeSpinner.setAdapter(adapter);
        String pref = prefs.getPerformanceMode();
        int sel = 0;
        if (PerformanceMode.PERFORMANCE.equals(pref)) sel = 1;
        else if (PerformanceMode.SLIM.equals(pref)) sel = 2;
        perfModeSpinner.setSelection(sel);
        refreshPerfDetail(pref);
        perfModeSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (suppressPerfSpinner) return;
                String mode = PerformanceMode.AUTO;
                if (position == 1) mode = PerformanceMode.PERFORMANCE;
                else if (position == 2) mode = PerformanceMode.SLIM;
                AppPrefs p = new AppPrefs(SetupActivity.this);
                if (!mode.equals(p.getPerformanceMode())) {
                    p.setPerformanceMode(mode);
                    PerformanceMode.reevaluate(SetupActivity.this, "setup_pref");
                }
                refreshPerfDetail(mode);
                countdownHandler.removeCallbacks(countdownTick);
                countdownHandler.post(countdownTick);
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        suppressPerfSpinner = false;
    }

    private void refreshPerfDetail(String preference) {
        if (perfDetail == null) return;
        String pref = PerformanceMode.normalize(preference);
        if (PerformanceMode.SLIM.equals(pref)) {
            perfDetail.setText(R.string.setup_perf_slim_detail);
        } else if (PerformanceMode.PERFORMANCE.equals(pref)) {
            perfDetail.setText(R.string.setup_perf_performance_detail);
        } else {
            perfDetail.setText(R.string.setup_perf_auto_detail);
        }
    }

    private void bumpInterval(int steps) {
        AppPrefs prefs = new AppPrefs(this);
        prefs.setIntervalMs(Scheduler.bump(prefs.getIntervalMs(), steps));
        onScheduleChanged();
    }

    private void bumpJitter(int steps) {
        AppPrefs prefs = new AppPrefs(this);
        prefs.setJitterMs(Scheduler.bump(prefs.getJitterMs(), steps));
        onScheduleChanged();
    }

    private void onScheduleChanged() {
        refreshScheduleLabels();
        AppPrefs prefs = new AppPrefs(this);
        if (prefs.isArmed()) {
            AlarmScheduler.armAll(this);
            Toast.makeText(this, "Schedule updated", Toast.LENGTH_SHORT).show();
        }
        refreshStatus();
    }

    private void refreshScheduleLabels() {
        AppPrefs prefs = new AppPrefs(this);
        long interval = prefs.getIntervalMs();
        long jitter = prefs.getJitterMs();
        if (intervalValue != null) intervalValue.setText(Scheduler.formatMinutes(interval));
        if (jitterValue != null) jitterValue.setText(Scheduler.formatMinutes(jitter));
        if (windowValue != null) {
            windowValue.setText(getString(R.string.setup_window_label) + ": "
                    + Scheduler.formatWindow(interval, jitter));
        }
    }

    private void refreshCurriculumPicker() {
        String selectedId = new AppPrefs(this).getActiveCurriculumId();
        List<CurriculumPack> packs = CatalogLoader.available(this);
        CurriculumPack selected = null;
        for (CurriculumPack pack : packs) {
            if (pack.id.equals(selectedId)) {
                selected = pack;
                break;
            }
        }
        if (selected == null && !packs.isEmpty()) selected = packs.get(0);
        boolean preview = CurriculumAccess.preview(this, false);
        findViewById(R.id.btn_sync_now).setEnabled(preview);
        syncEnabled.setEnabled(preview);
        tierSpinner.setEnabled(selected != null);
        if (selected == null) {
            curriculumPicker.setText(R.string.curriculum_choose_title);
            tierSpinner.setOnItemSelectedListener(null);
            tierSpinner.setAdapter(null);
            return;
        }
        curriculumPicker.setText(getString(R.string.curriculum_choose_selected, CurriculumChooser.label(this, selected)));
        bindTierSpinner(selected);
    }

    private void bindTierSpinner(CurriculumPack pack) {
        AppPrefs prefs = new AppPrefs(this);
        List<String> tiers = new ArrayList<>();
        tiers.add("all");
        for (CurriculumPack.Tier t : pack.tiers) {
            tiers.add(t.id + " — " + t.label);
        }
        int selected = 0;
        String active = prefs.getActiveTier();
        for (int i = 0; i < tiers.size(); i++) {
            String id = i == 0 ? "all" : pack.tiers.get(i - 1).id;
            if (id.equals(active)) selected = i;
        }
        suppressSpinner = true;
        tierSpinner.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, tiers));
        tierSpinner.setSelection(selected);
        tierSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (suppressSpinner) return;
                String tierId = position == 0 ? "all" : pack.tiers.get(position - 1).id;
                prefs.setActiveTier(tierId);
                refreshStatus();
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        suppressSpinner = false;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyDevExtras(intent);
        if (intent != null && intent.getBooleanExtra(ScoreWidgetProvider.EXTRA_WIDGET_PINNED, false)) {
            Toast.makeText(this, R.string.setup_widget_pinned, Toast.LENGTH_SHORT).show();
            ScoreWidgetProvider.refreshAll(this);
        }
        refreshStatus();
    }

    private void requestHomeWidget() {
        if (ScoreWidgetProvider.isPinned(this)) {
            Toast.makeText(this, R.string.setup_widget_pinned, Toast.LENGTH_SHORT).show();
            refreshWidgetButton();
            return;
        }
        boolean prompted = ScoreWidgetProvider.requestPin(this);
        if (prompted) {
            Toast.makeText(this, R.string.setup_widget_pin_prompt, Toast.LENGTH_SHORT).show();
        } else {
            ScoreWidgetProvider.toastManualAddPath(this);
        }
    }

    private void applyDevExtras(Intent in) {
        if (in == null) return;
        AppPrefs prefs = new AppPrefs(this);
        if (in.hasExtra("interval_ms")) {
            long ms = in.getLongExtra("interval_ms", 0);
            if (ms > 0) prefs.setIntervalMs(ms);
        } else {
            long cur = prefs.getIntervalMs();
            if (cur == 2L * 60L * 60L * 1000L) {
                prefs.setIntervalMs(Scheduler.DEFAULT_INTERVAL_MS);
            }
        }
        if (in.hasExtra("jitter_ms")) {
            long ms = in.getLongExtra("jitter_ms", -1);
            if (ms >= 0) prefs.setJitterMs(ms);
        }
        if (in.hasExtra("math_entry")) {
            prefs.setMathEntryMode(in.getStringExtra("math_entry"));
        }
        // Smoke / adb: gate_mode extra always Hard (Soft product mode removed).
        if (in.hasExtra("gate_mode")) {
            prefs.setGateMode(GateMode.HARD);
            // Re-asserting Hard must not leave a stale confine session.
            HardGate.clearSessionQuiet(this);
        }
        if (in.getBooleanExtra("clear_hard_session", false)) {
            HardGate.clearSessionQuiet(this);
        }
        if (in.getBooleanExtra("auto_arm", false)) {
            skipAuthWarn = true;
            armNow();
            skipAuthWarn = false;
        }
        // Smoke: schedule next interval fire in N ms without changing stored 40±10 prefs.
        if (in.hasExtra("next_in_ms")) {
            long delay = in.getLongExtra("next_in_ms", 0);
            if (delay > 0) {
                long at = System.currentTimeMillis() + delay;
                AlarmScheduler.scheduleInterval(this, at);
                prefs.setNextAlarmAt(at);
                android.util.Log.i(AlarmScheduler.TAG, "dev next_in_ms=" + delay + " at=" + at);
            }
        }
        refreshScheduleLabels();
    }

    @Override protected void onResume() {
        super.onResume();
        // Parent is in Setup — never keep a stale hard confine from e2e / process death.
        HardGate.clearSessionQuiet(this);
        CurriculumAccess.recordRecoveryOnSetup(this);
        A11yArm.reconcile(this, "setup_resume");
        // Stale/orphan clear + notif only — do not auto-launch Hard over Parents.
        // Orphan = pending with no held ask after quiet hard clear → re-arms schedule.
        ScreenLockGate.reconcilePendingLock(this, "setup_resume", false);
        refreshStatus();
        bindPendingQuizTap();
        countdownHandler.removeCallbacks(countdownTick);
        countdownHandler.post(countdownTick);
        // Parents screen is interactive — flush opted-in progress (throttled).
        Diag.flushAfterInteractiveSession(this);
        // Frequent tip profile pull so admin curriculum/settings enforce quickly.
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.applyPendingIfSafe(this);
        net.clevertree.quizgate.telemetry.RemoteSettingsPull.maybePullAsync(this, "setup");
    }

    /**
     * When a held Hard ask is still waiting, tapping the “quiz waiting” countdown
     * opens it (same as the pending notification) without auto-covering Parents.
     */
    private void bindPendingQuizTap() {
        if (nextQuiz == null) return;
        AppPrefs p = new AppPrefs(this);
        boolean waiting = p.isArmed() && p.isPendingScreenLock() && p.hasHeldAsk();
        if (!waiting) {
            nextQuiz.setOnClickListener(null);
            nextQuiz.setClickable(false);
            return;
        }
        nextQuiz.setClickable(true);
        nextQuiz.setOnClickListener(v -> {
            Intent open = QuizLaunch.quizIntent(this, "wake");
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            startActivity(open);
        });
    }

    @Override protected void onPause() {
        countdownHandler.removeCallbacks(countdownTick);
        saveLocalProfile();
        super.onPause();
    }

    /** Device-only student name / place — never tip or day-batch. */
    private void saveLocalProfile() {
        AppPrefs prefs = new AppPrefs(this);
        if (learnerName != null) {
            prefs.setLearnerName(learnerName.getText().toString());
        }
        if (homePlace != null) {
            prefs.setHomePlace(homePlace.getText().toString());
        }
    }

    private void armNow() {
        if (CatalogLoader.select(this, true) == null) {
            Toast.makeText(this, R.string.curriculum_lock_unavailable, Toast.LENGTH_LONG).show();
            return;
        }
        AlarmScheduler.armAll(this);
        refreshStatus();
        ScheduleAuth.Snapshot snap = ScheduleAuth.snapshot(this);
        if (!skipAuthWarn && snap.hasCriticalGap()) {
            showAuthCriticalBlock(snap);
            return;
        }
        if (!skipAuthWarn && snap.hasRequiredGap()) {
            showAuthSoftWarn(snap);
            return;
        }
        finishArmSuccess();
    }

    /**
     * Explain the grants needed for reliable scheduling and confinement.
     */
    private void showAuthCriticalBlock(ScheduleAuth.Snapshot snap) {
        String missing = ScheduleAuth.missingCriticalSummary(this);
        if (missing.isEmpty()) {
            finishArmSuccess();
            return;
        }
        String message = getString(R.string.setup_auth_critical_body, missing);
        if (!snap.exactAlarm) {
            message += "\n\n" + getString(R.string.setup_req_exact_detail);
        }
        new AlertDialog.Builder(this)
                .setTitle(R.string.setup_auth_critical_title)
                .setMessage(message)
                .setPositiveButton(R.string.setup_auth_critical_fix, (d, w) -> {
                    if (reqCard != null) reqCard.requestFocus();
                    ScheduleAuth.openGap(this, snap.firstCriticalGap());
                    refreshStatus();
                })
                .setCancelable(true)
                .show();
    }

    /** Explain optional improvements while keeping Arm available. */
    private void showAuthSoftWarn(ScheduleAuth.Snapshot snap) {
        String missing = ScheduleAuth.missingRequiredSummary(this);
        String message = missing.isEmpty() ? "" : getString(R.string.setup_auth_warn_body, missing);
        if (!snap.batteryUnrestricted) {
            String battery = getString(R.string.setup_auth_warn_battery);
            message = message.isEmpty() ? battery : battery + "\n\n" + message;
        }
        if (!snap.exactAlarm) {
            String fallback = getString(R.string.setup_req_exact_detail);
            message = message.isEmpty() ? fallback : fallback + "\n\n" + message;
        }
        new AlertDialog.Builder(this)
                .setTitle(snap.exactAlarm ? R.string.setup_auth_warn_title : R.string.setup_auth_fallback_title)
                .setMessage(message)
                .setNegativeButton(R.string.setup_auth_warn_back, (d, w) -> {
                    if (reqCard != null) reqCard.requestFocus();
                    ScheduleAuth.promptNextGap(this);
                    refreshStatus();
                })
                .setPositiveButton(R.string.setup_auth_warn_proceed, (d, w) -> {
                    Toast.makeText(this, "Armed", Toast.LENGTH_SHORT).show();
                    maybeRequestPhotos();
                    refreshStatus();
                })
                .setCancelable(true)
                .show();
    }

    private void finishArmSuccess() {
        // Prompt the next missing grant (one at a time, cooldown in ScheduleAuth).
        ScheduleAuth.promptNextGap(this);
        maybeRequestPhotos();
        Toast.makeText(this, "Armed", Toast.LENGTH_SHORT).show();
        refreshStatus();
    }

    /** Optional gallery backdrop — never stacks with auth Settings prompts. */
    private void maybeRequestPhotos() {
        ScheduleAuth.Snapshot s = ScheduleAuth.snapshot(this);
        // Don't stack photo prompt over required Settings screens.
        if (s.hasRequiredGap()) return;
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.READ_MEDIA_IMAGES}, 2);
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 2);
            }
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                                     int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1 && permissions != null) {
            for (int i = 0; i < permissions.length; i++) {
                if (Manifest.permission.POST_NOTIFICATIONS.equals(permissions[i])
                        && (grantResults == null || i >= grantResults.length
                        || grantResults[i] != PackageManager.PERMISSION_GRANTED)) {
                    ScheduleAuth.markNotificationDenied(this);
                }
            }
        }
        refreshStatus();
    }

    private void refreshStatus() {
        AppPrefs p = new AppPrefs(this);
        refreshDayStats();
        refreshCountdown();
        refreshWidgetButton();
        refreshRequirements();
        if (minutesJar != null) {
            minutesJar.setText("Minutes jar: " + p.getMinutesBalance());
        }
        boolean a11yOn = GateMode.isAccessibilityEnabled(this);
        boolean a11yPaused = p.isArmed() && !a11yOn;
        boolean pendingLock = p.isArmed() && p.isPendingScreenLock() && !a11yPaused;
        refreshStatusPills(p.isArmed(), a11yOn, pendingLock);
        StringBuilder sb = new StringBuilder();
        if (a11yPaused) {
            sb.append(getString(R.string.setup_status_a11y_paused_title));
        } else if (pendingLock) {
            sb.append(getString(R.string.setup_status_pending_lock_title));
        } else {
            sb.append(p.isArmed() ? "Armed" : "Not armed");
        }
        sb.append("\nSchedule: ~").append(Scheduler.formatMinutes(p.getIntervalMs()));
        sb.append(" ±").append(Scheduler.formatMinutes(p.getJitterMs()));
        sb.append(" (").append(Scheduler.formatWindow(p.getIntervalMs(), p.getJitterMs())).append(")");
        sb.append("\n+ morning gate");
        sb.append("\nCurriculum: ").append(p.getActiveCurriculumId());
        sb.append(" · L").append(p.getCurriculumLevel());
        java.util.List<String> mix = p.getMixCurriculumIds();
        if (!mix.isEmpty()) {
            sb.append(" + mix~").append(p.getMixAskPct()).append("% ");
            for (int i = 0; i < mix.size(); i++) {
                if (i > 0) sb.append(',');
                String mid = mix.get(i);
                sb.append(mid).append(" L").append(p.getPackCurriculumLevel(mid));
            }
        }
        sb.append(" · tier ").append(p.getActiveTier());
        if (a11yPaused) {
            sb.append("\n").append(getString(R.string.setup_status_a11y_paused));
        } else if (pendingLock) {
            sb.append("\n").append(getString(R.string.setup_status_pending_lock));
        }
        sb.append("\nSync: ").append(p.isSyncEnabled() ? "on (any network)" : "off");
        sb.append("\nMath entry: ").append(p.getMathEntryMode());
        if (status != null) status.setText(sb.toString());
    }

    private void refreshStatusPills(boolean armed, boolean a11yOn, boolean pendingLock) {
        if (pillArmed != null) {
            if (pendingLock) {
                pillArmed.setText(R.string.setup_pill_pending);
                pillArmed.setBackgroundResource(R.drawable.kit_pill_off);
                pillArmed.setTextColor(getResources().getColor(R.color.kit_warn, getTheme()));
            } else if (armed) {
                pillArmed.setText(R.string.setup_pill_armed);
                pillArmed.setBackgroundResource(R.drawable.kit_pill_on);
                pillArmed.setTextColor(getResources().getColor(R.color.kit_forest, getTheme()));
            } else {
                pillArmed.setText(R.string.setup_pill_not_armed);
                pillArmed.setBackgroundResource(R.drawable.kit_pill_off);
                pillArmed.setTextColor(getResources().getColor(R.color.kit_danger, getTheme()));
            }
        }
        if (pillA11y != null) {
            if (a11yOn) {
                pillA11y.setText(R.string.setup_pill_a11y_on);
                pillA11y.setBackgroundResource(R.drawable.kit_pill_on);
                pillA11y.setTextColor(getResources().getColor(R.color.kit_forest, getTheme()));
            } else {
                pillA11y.setText(R.string.setup_pill_a11y_off);
                pillA11y.setBackgroundResource(R.drawable.kit_pill_off);
                pillA11y.setTextColor(getResources().getColor(R.color.kit_danger, getTheme()));
            }
        }
    }

    private void refreshRequirements() {
        if (reqList == null) return;
        reqList.removeAllViews();
        int pad = dp(12);
        int gap = dp(8);
        for (ScheduleAuth.CheckItem item : ScheduleAuth.checklist(this)) {
            reqList.addView(buildReqRow(item, item.met ? null : () -> ScheduleAuth.openGap(this, item.gap)),
                    rowParams(gap));
        }
        boolean widgetPinned = ScoreWidgetProvider.isPinned(this);
        reqList.addView(buildReqRow(R.string.setup_req_widget_title, R.string.setup_req_widget_detail,
                        false, false, widgetPinned,
                        widgetPinned ? null : this::requestHomeWidget),
                rowParams(gap));
        reqList.setPadding(0, 0, 0, pad / 2);
    }

    private LinearLayout.LayoutParams rowParams(int gap) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = gap;
        return lp;
    }

    private View buildReqRow(ScheduleAuth.CheckItem item, Runnable onTap) {
        return buildReqRow(item.titleRes, item.detailRes, item.required,
                ScheduleAuth.isCritical(this, item.gap), item.met, onTap);
    }

    private View buildReqRow(int titleRes, int detailRes, boolean required, boolean critical,
                             boolean met, Runnable onTap) {
        int pad = dp(12);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(pad, pad, pad, pad);
        row.setBackgroundResource(R.drawable.setup_req_row);
        if (onTap != null) {
            row.setClickable(true);
            row.setFocusable(true);
            row.setOnClickListener(v -> onTap.run());
        }

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);

        TextView mark = new TextView(this);
        mark.setText(met ? "✓" : "!");
        mark.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        mark.setTextColor(getResources().getColor(
                met ? R.color.stats_mood_great : R.color.stats_mood_trying, getTheme()));
        mark.setPadding(0, 0, dp(10), 0);
        top.addView(mark);

        LinearLayout textCol = new LinearLayout(this);
        textCol.setOrientation(LinearLayout.VERTICAL);
        textCol.setLayoutParams(new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView title = new TextView(this);
        title.setText(titleRes);
        title.setTextColor(getResources().getColor(R.color.kit_ink, getTheme()));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setTypeface(title.getTypeface(), android.graphics.Typeface.BOLD);
        textCol.addView(title);

        TextView badge = new TextView(this);
        if (critical) {
            badge.setText(R.string.setup_req_badge_critical);
        } else if (required) {
            badge.setText(R.string.setup_req_badge_required);
        } else {
            badge.setText(R.string.setup_req_badge_optional);
        }
        badge.setTextColor(getResources().getColor(R.color.symbolic, getTheme()));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        textCol.addView(badge);

        top.addView(textCol);

        TextView statusTv = new TextView(this);
        statusTv.setText(met ? R.string.setup_req_status_ready : R.string.setup_req_status_needed);
        statusTv.setTextColor(getResources().getColor(
                met ? R.color.stats_mood_great : R.color.stats_mood_trying, getTheme()));
        statusTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusTv.setTypeface(statusTv.getTypeface(), android.graphics.Typeface.BOLD);
        top.addView(statusTv);

        row.addView(top);

        TextView detail = new TextView(this);
        detail.setText(detailRes);
        detail.setTextColor(getResources().getColor(R.color.kit_muted, getTheme()));
        detail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        detail.setPadding(dp(30), dp(4), 0, 0);
        row.addView(detail);
        return row;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private void saveRemoteManagement() {
        AppPrefs prefs = new AppPrefs(this);
        final boolean enable = remoteManagement != null && remoteManagement.isChecked();
        final String email = parentEmail != null ? parentEmail.getText().toString().trim() : "";
        if (FamilyPairing.isPaired(this)) {
            prefs.setRemoteManagementEnabled(enable);
            if (enable) Diag.flushAfterInteractiveSession(this);
            Toast.makeText(this, R.string.setup_remote_saved, Toast.LENGTH_SHORT).show();
            return;
        }
        prefs.setParentEmail(email);
        if (!enable) {
            if (prefs.isRemoteManagementEnabled()) {
                new AlertDialog.Builder(this)
                        .setTitle(R.string.setup_remote_disable_title)
                        .setMessage(R.string.setup_remote_disable_body)
                        .setPositiveButton(R.string.setup_remote_disable_confirm, (d, w) -> {
                            prefs.setRemoteManagementEnabled(false);
                            if (remoteManagement != null) remoteManagement.setChecked(false);
                            Toast.makeText(this, R.string.setup_remote_saved, Toast.LENGTH_SHORT).show();
                            final Context app = getApplicationContext();
                            new Thread(() -> RemoteRegister.withdraw(app), "qg-remote-withdraw").start();
                        })
                        .setNegativeButton(R.string.setup_remote_disable_cancel, (d, w) -> {
                            if (remoteManagement != null) remoteManagement.setChecked(true);
                        })
                        .show();
                return;
            }
            prefs.setRemoteManagementEnabled(false);
            Toast.makeText(this, R.string.setup_remote_saved, Toast.LENGTH_SHORT).show();
            return;
        }
        prefs.setRemoteManagementEnabled(true);
        Toast.makeText(this, R.string.setup_remote_saving, Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            boolean ok = RemoteRegister.register(SetupActivity.this, true,
                    email.contains("@") ? email : null);
            // Always attempt progress sync while Parents is open (opt-in already saved).
            Diag.flushLocalOnly(SetupActivity.this);
            final boolean registered = ok;
            runOnUiThread(() -> {
                if (registered) {
                    Toast.makeText(this, R.string.setup_remote_saved, Toast.LENGTH_LONG).show();
                    if (uuidLine != null) {
                        uuidLine.setText(getString(R.string.setup_uuid_line,
                                AnonUserId.getOrCreate(this)));
                    }
                } else {
                    Toast.makeText(this, R.string.setup_remote_failed, Toast.LENGTH_LONG).show();
                }
            });
        }, "remote-register").start();
    }

    private void refreshCountdown() {
        if (nextQuiz == null) return;
        AppPrefs p = new AppPrefs(this);
        if (p.isArmed() && !GateMode.isAccessibilityEnabled(this)) {
            nextQuiz.setText(R.string.setup_next_quiz_a11y_paused);
            refreshScheduleHealth(p);
            return;
        }
        if (p.isArmed() && p.isPendingScreenLock()) {
            nextQuiz.setText(R.string.setup_next_quiz_pending_lock);
            bindPendingQuizTap();
            refreshScheduleHealth(p);
            return;
        }
        if (!p.isArmed() || p.nextAlarmAt() <= 0L) {
            nextQuiz.setText(R.string.setup_next_quiz_unarmed);
            refreshScheduleHealth(p);
            return;
        }
        long mins = Scheduler.minutesUntil(p.nextAlarmAt(), System.currentTimeMillis());
        if (mins <= 0L) {
            nextQuiz.setText(R.string.setup_next_quiz_due);
        } else {
            nextQuiz.setText(getString(R.string.setup_next_quiz_armed, mins));
        }
        refreshScheduleHealth(p);
    }

    /** Absolute last-fired / next-alarm timestamps so schedule health is visible without adb. */
    private void refreshScheduleHealth(AppPrefs p) {
        if (scheduleHealth == null) return;
        long last = p.lastFiredAt();
        long next = p.nextAlarmAt();
        String lastLabel = last > 0L
                ? formatClock(last)
                : getString(R.string.setup_schedule_health_never);
        String nextLabel = (p.isArmed() && next > 0L)
                ? formatClock(next)
                : "—";
        scheduleHealth.setText(getString(R.string.setup_schedule_health_line, lastLabel, nextLabel));
        refreshGateAbStats();
    }

    private void refreshGateAbStats() {
        if (gateReliabilityStats == null) return;
        try {
            DiagnosticsStore.HardReliabilityStats st =
                    Diag.diagnostics(this).hardReliabilityStats(200);
            if (st.fired <= 0 && st.launchOk <= 0 && st.reintercept <= 0 && st.unlock <= 0) {
                gateReliabilityStats.setText(R.string.setup_gate_reliability_none);
            } else {
                gateReliabilityStats.setText(getString(R.string.setup_gate_reliability_line,
                        st.fired, st.launchOk, st.reintercept, st.unlock));
            }
        } catch (Exception e) {
            gateReliabilityStats.setText(R.string.setup_gate_reliability_none);
        }
    }

    private String formatClock(long ms) {
        return android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date(ms));
    }

    private void refreshWidgetButton() {
        if (addWidget == null) return;
        boolean pinned = ScoreWidgetProvider.isPinned(this);
        addWidget.setEnabled(!pinned);
        addWidget.setText(pinned ? R.string.setup_widget_pinned : R.string.setup_add_widget);
        addWidget.setAlpha(pinned ? 0.55f : 1f);
    }

    private void refreshDayStats() {
        StatsStore.DayStats day;
        try {
            StatsStore store = Diag.stats(this);
            day = store.dayStats(new SystemClock().nowMillis(), TimeZone.getDefault());
        } catch (Exception e) {
            day = new StatsStore.DayStats();
        }
        statsAskedNum.setText(String.valueOf(day.questionsAsked));
        statsRightNum.setText(String.valueOf(day.answeredRight));
        if (statsWrongNum != null) statsWrongNum.setText(String.valueOf(day.answeredWrong));
        if (statsSkippedNum != null) statsSkippedNum.setText(String.valueOf(day.skipped));
        if (statsContext != null) {
            if (day.hasContextSplit()) {
                statsContext.setVisibility(android.view.View.VISIBLE);
                statsContext.setText(getString(R.string.stats_context_line,
                        day.askedLock, day.askedPlay)
                        + "\n" + getString(R.string.stats_context_hint));
            } else {
                statsContext.setVisibility(android.view.View.GONE);
            }
        }
        switch (day.level()) {
            case GREAT:
                statsCard.setBackgroundResource(R.drawable.stats_card_great);
                statsMood.setText(R.string.stats_mood_great);
                statsMood.setTextColor(getResources().getColor(R.color.stats_mood_great, getTheme()));
                statsRightNum.setTextColor(getResources().getColor(R.color.stats_mood_great, getTheme()));
                break;
            case GOOD:
                statsCard.setBackgroundResource(R.drawable.stats_card_good);
                statsMood.setText(R.string.stats_mood_good);
                statsMood.setTextColor(getResources().getColor(R.color.stats_mood_good, getTheme()));
                statsRightNum.setTextColor(getResources().getColor(R.color.stats_mood_good, getTheme()));
                break;
            case KEEP_TRYING:
                statsCard.setBackgroundResource(R.drawable.stats_card_trying);
                statsMood.setText(R.string.stats_mood_trying);
                statsMood.setTextColor(getResources().getColor(R.color.stats_mood_trying, getTheme()));
                statsRightNum.setTextColor(getResources().getColor(R.color.stats_mood_trying, getTheme()));
                break;
            case READY:
            default:
                statsCard.setBackgroundResource(R.drawable.stats_card_ready);
                statsMood.setText(R.string.stats_mood_ready);
                statsMood.setTextColor(getResources().getColor(R.color.stats_mood_ready, getTheme()));
                statsRightNum.setTextColor(getResources().getColor(R.color.stats_mood_great, getTheme()));
                break;
        }
    }
}
