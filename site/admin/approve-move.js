const token = location.hash.slice(1);
if (token) history.replaceState(null, "", location.pathname);
const status = document.getElementById("approval-status");
const detail = document.getElementById("approval-detail");
const approve = document.getElementById("approve");

async function call(action) {
  const response = await fetch("https://api.quizgate.app/v1/family/transfer/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw new Error(response.status < 500 ? "expired" : "retry");
  return response.json();
}

function done() {
  approve.hidden = true;
  detail.textContent = "";
  status.textContent = "Tablet linked. In QuizGate on the new tablet, tap Check pairing and share progress.";
}

approve.addEventListener("click", async () => {
  approve.disabled = true;
  try {
    await call("approve-link");
    done();
  } catch (error) {
    status.textContent = error.message === "expired"
      ? "This request is no longer available. Start a new request in Parent Admin."
      : "QuizGate could not finish the move. Please try again.";
    approve.hidden = error.message === "expired";
    approve.disabled = false;
  }
});

try {
  if (!token) throw new Error("missing");
  const move = await call("review-link");
  if (move.state === "complete") {
    done();
  } else if (move.state === "waiting_for_parent") {
    const learner = move.learner_number ? "Learner " + move.learner_number : "a new learner";
    status.textContent = move.previous_label
      ? "Move quiz history to " + move.new_label + " for " + learner + "."
      : "Add " + move.new_label + " for " + learner + ".";
    detail.textContent = move.previous_label
      ? move.previous_label + " will stop sharing new progress. Past results stay with the learner."
      : "Other tablets can keep sharing progress for this learner.";
    approve.textContent = move.previous_label ? "Approve move" : "Approve added tablet";
    approve.hidden = false;
  } else {
    status.textContent = "This request has expired. Start a new request in Parent Admin.";
  }
} catch (error) {
  status.textContent = error.message === "missing" || error.message === "expired"
    ? "This approval link is missing or expired. Open the original email link or start a new request in Parent Admin."
    : "QuizGate could not load this request. Open the original email link to try again.";
}
