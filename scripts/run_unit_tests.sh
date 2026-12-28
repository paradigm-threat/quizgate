#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/UnlockQuiz/src"
TESTS="$ROOT/tests"
OUT="$ROOT/build/test-classes"
JSON="$ROOT/UnlockQuiz/assets/questions.json"
rm -rf "$OUT"
mkdir -p "$OUT"
# Core + tests only (no Android framework sources)
# Skip Android-only helpers (e.g. AnonUserId uses Context) so JVM unit tests stay runnable.
find "$SRC/net/clevertree/quizgate/core" -name '*.java' ! -name 'AnonUserId.java' > "$OUT/sources.txt"
find "$TESTS" -name '*.java' >> "$OUT/sources.txt"
javac --release 17 -d "$OUT" @"$OUT/sources.txt"

cp "$JSON" "$OUT/questions.json"
echo "== CatalogTest =="
java -cp "$OUT" CatalogTest "$JSON"
echo "== QuizSessionTest =="
java -cp "$OUT" QuizSessionTest "$JSON"
echo "== ExactAlarmPolicyTest =="
java -cp "$OUT" ExactAlarmPolicyTest
echo "== SchedulerTest =="
java -cp "$OUT" SchedulerTest
echo "== StatsDayPolicyTest =="
java -cp "$OUT" StatsDayPolicyTest
echo "== StatsStoreTest =="
java -cp "$OUT" StatsStoreTest "$JSON"
echo "== DaySnapshotTest =="
java -cp "$OUT" DaySnapshotTest
echo "== BoundedJsonlTest =="
java -cp "$OUT" BoundedJsonlTest
echo "== DiagnosticsStoreTest =="
java -cp "$OUT" DiagnosticsStoreTest
echo "== TelemetryRedactionTest =="
java -cp "$OUT" TelemetryRedactionTest
echo "== LocalProfileTest =="
java -cp "$OUT" LocalProfileTest
echo "== BuildFingerprintTest =="
java -cp "$OUT" BuildFingerprintTest

echo "== DigitAnswerTest =="
java -cp "$OUT" DigitAnswerTest
echo "== QuestionPickerTest =="
java -cp "$OUT" QuestionPickerTest
echo "== CatalogMixTest =="
java -cp "$OUT" CatalogMixTest
echo "== PickerVarietyTest =="
java -cp "$OUT" PickerVarietyTest
echo "== MathPresentationTest =="
java -cp "$OUT" MathPresentationTest
echo "== AccessPadTest =="
java -cp "$OUT" AccessPadTest
echo "== PerfPolicyTest =="
java -cp "$OUT" PerfPolicyTest
echo "== GatePolicyTest =="
java -cp "$OUT" GatePolicyTest
echo "== A11yArmPolicyTest =="
java -cp "$OUT" A11yArmPolicyTest
echo "== ScreenLockPolicyTest =="
java -cp "$OUT" ScreenLockPolicyTest
echo "== WrongChoiceLockPolicyTest =="
java -cp "$OUT" WrongChoiceLockPolicyTest
echo "== CurriculumParserTest =="
java -cp "$OUT" CurriculumParserTest "$ROOT/UnlockQuiz/assets/curricula/basic-math"
echo "== CurriculumApprovalTest =="
java -cp "$OUT" CurriculumApprovalTest "$ROOT/UnlockQuiz/assets/curricula"
echo "== FirstAccessPackTest =="
java -cp "$OUT" FirstAccessPackTest "$ROOT/UnlockQuiz/assets/curricula/first-access"
echo "== EarlyReadyPackTest =="
java -cp "$OUT" EarlyReadyPackTest "$ROOT/UnlockQuiz/assets/curricula/early-ready"
echo "== FirstTouchPackTest =="
java -cp "$OUT" FirstTouchPackTest "$ROOT/UnlockQuiz/assets/curricula/first-touch"
echo "== AskMediaTest =="
java -cp "$OUT" AskMediaTest
echo "== AskCatalogTest =="
java -cp "$OUT" AskCatalogTest "$ROOT/UnlockQuiz/assets/curricula/first-access"
echo "== AskCatalogTest (early-ready) =="
java -cp "$OUT" AskCatalogTest "$ROOT/UnlockQuiz/assets/curricula/early-ready"
echo "== AskCatalogTest (first-touch) =="
java -cp "$OUT" AskCatalogTest "$ROOT/UnlockQuiz/assets/curricula/first-touch"
echo "== AskCatalogTest (basic-math) =="
java -cp "$OUT" AskCatalogTest "$ROOT/UnlockQuiz/assets/curricula/basic-math"
echo "== AskClarityTest =="
java -cp "$OUT" AskClarityTest "$ROOT"
echo "== TimeEarnTest =="
java -cp "$OUT" TimeEarnTest
echo "== JarSchedulePolicyTest =="
java -cp "$OUT" JarSchedulePolicyTest
echo "== LockLaunchPolicyTest =="
java -cp "$OUT" LockLaunchPolicyTest
echo "== QuizLayoutPolicyTest =="
java -cp "$OUT" QuizLayoutPolicyTest
echo "== AskPagerPolicyTest =="
java -cp "$OUT" AskPagerPolicyTest
echo "== QuizUiScaleTest =="
java -cp "$OUT" QuizUiScaleTest
echo "== DayBatchSyncPolicyTest =="
java -cp "$OUT" DayBatchSyncPolicyTest
echo "== ScheduleHealthPolicyTest =="
java -cp "$OUT" ScheduleHealthPolicyTest
echo "== StatsUploadQueueTest =="
java -cp "$OUT" StatsUploadQueueTest
echo "== LevelUpPolicyTest =="
java -cp "$OUT" LevelUpPolicyTest
echo "== AutoLevelUpTest =="
java -cp "$OUT" AutoLevelUpTest
echo "== AnswerHintPolicyTest =="
java -cp "$OUT" AnswerHintPolicyTest
echo "== CountBlocksLayoutTest =="
java -cp "$OUT" CountBlocksLayoutTest
echo "== CurriculumSyncTest =="
java -cp "$OUT" CurriculumSyncTest
echo "== ProfilePullPolicyTest =="
java -cp "$OUT" ProfilePullPolicyTest
echo "== UiContrastTest =="
java -cp "$OUT" UiContrastTest "$ROOT"

echo "ALL UNIT TESTS PASSED"
