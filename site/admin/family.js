const messages = {
  claim_required: "Set up learner history for this sign-in first.",
  device_conflict: "That device cannot be replaced. Check the previous device and selected learner.",
  pairing_unavailable: "That pairing code has expired or already been used. Open QuizGate on the new device to get a fresh code.",
  confirmation_email_unavailable: "QuizGate could not send the confirmation email. Try again later.",
  invalid_confirmation: "That confirmation code did not match.",
  transfer_unavailable: "This request has expired or reached its attempt limit. Start again.",
  rate_limited: "Too many attempts. Wait before trying again.",
  unauthorized: "Sign in to Parent Admin again to manage devices.",
  history_unavailable: "The previous device history is temporarily unavailable. No device was replaced.",
};

export function createFamilyPanel(root, api) {
  const get = (id) => root.querySelector("#" + id);
  const announce = (text) => { get("familyStatus").textContent = text; };
  const send = async (path, data) => {
    const current = generation;
    const response = await api("/v1/family" + path, { method: "POST", body: JSON.stringify(data) });
    if (current !== generation) throw new Error("session_changed");
    return response;
  };
  const selected = () => learners.find(({ id }) => id === get("familyLearner").value);
  let learners = [];
  let pending = null;
  let mode = null;
  let refreshId = 0;
  let reportId = 0;
  let busy = false;
  let generation = 0;

  function option(select, value, label) {
    const node = document.createElement("option");
    node.value = value;
    node.textContent = label;
    select.append(node);
  }

  function dateLabel(ms) {
    return ms ? new Date(ms).toLocaleDateString() : "";
  }

  function clearConfirmation() {
    pending = null;
    get("familyConfirm").hidden = true;
    get("familyReference").hidden = true;
    get("familyReferenceValue").textContent = "";

  }

  function renderDevices() {
    reportId++;
    const { devices = [] } = selected() || {};
    const list = get("familyDevices");
    const byId = new Map(devices.map((device) => [device.reference, device]));
    const successors = new Map(devices.filter((d) => d.previous).map((d) => [d.previous, d.label]));
    const devicePicker = get("familyHistoryDevice");
    list.replaceChildren();
    devicePicker.replaceChildren();
    const replacement = get("familyReplace");
    replacement.replaceChildren();
    option(replacement, "", "Choose the old tablet");
    for (const device of devices.filter((row) => row.retired_at == null)) {
      option(replacement, device.reference, device.label + (device.activated_at ? " · linked " + dateLabel(device.activated_at) : ""));
    }
    option(devicePicker, "", "All installations");
    for (const device of devices) {
      option(devicePicker, device.reference, device.label);
      const row = document.createElement("li");
      const previous = byId.get(device.previous)?.label;
      const next = successors.get(device.reference);
      const since = dateLabel(device.activated_at);
      const until = dateLabel(device.retired_at);
      row.textContent = [device.label, since && "Linked " + since,
        until ? "Retired " + until : "Active", previous && "Replaces " + previous, next && "Replaced by " + next]
        .filter(Boolean).join(" · ");
      list.append(row);
    }
    get("familyHistory").hidden = !selected();
    get("familyHistoryRows").replaceChildren();
    get("familyHistoryResult").textContent = "";
  }

  async function refresh() {
    const current = ++refreshId;
    const data = await api("/v1/family");
    if (current !== refreshId) return;
    learners = data.learners;
    const select = get("familyLearner");
    const previous = select.value;
    select.replaceChildren();
    option(select, "", "Create a new learner");
    for (const learner of learners) option(select, learner.id, "Learner " + learner.number);
    select.value = learners.some(({ id }) => id === previous) ? previous : learners[0]?.id || "";
    get("familyClaim").classList.toggle("hidden", !data.can_claim);
    get("familyActions").hidden = !learners.length;
    get("familyPrepare").hidden = !learners.length || !mode;
    renderDevices();
  }

  function action(button, work) {
    return async (event) => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      const current = generation;
      button.disabled = true;
      try {
        await work();
      } catch (err) {
        if (current === generation) announce(messages[err.code] || "Could not complete that request. Try again.");
      } finally {
        if (current === generation) {
          button.disabled = false;
          busy = false;
        }
      }
    };
  }

  function chooseMode(value, focus = true) {
    mode = value === "add-tablet" ? "add-tablet" : "move-tablet";
    const moving = mode === "move-tablet";
    get("familyMove").setAttribute("aria-expanded", String(moving && learners.length > 0));
    get("familyAdd").setAttribute("aria-expanded", String(!moving && learners.length > 0));
    get("familyPrepare").hidden = !learners.length;
    get("familyReplaceFields").hidden = !moving;
    get("familyFormHeading").textContent = moving ? "Move quiz history" : "Add another tablet";
    if (focus && learners.length) get("familyFormHeading").focus();
  }

  get("familyMove").onclick = () => chooseMode("move-tablet");
  get("familyAdd").onclick = () => chooseMode("add-tablet");
  get("familyLearner").onchange = renderDevices;
  get("familyClaim").onclick = action(get("familyClaim"), async () => {
    const result = await send("/claim", {});
    await refresh();
    get("familyLearner").value = result.learner_id;
    renderDevices();
    if (mode) chooseMode(mode);
    announce("This installation is now assigned to Learner " + selected().number + ".");
  });
  get("familyPrepare").onsubmit = action(get("familyRequest"), async (event) => {
    if (pending) {
      announce("Check or cancel your current request before starting another.");
      get("familyConfirmHeading").focus();
      return;
    }
    const moving = mode === "move-tablet";
    const typed = moving ? get("familyPrevious").value.trim() : "";
    const picked = moving ? get("familyReplace").value : "";
    if (typed && picked && typed.toLowerCase() !== picked) {
      announce("Choose one previous installation before continuing.");
      return;
    }
    const previous = typed || picked;
    if (moving && !previous) {
      announce("Choose the old tablet or enter its device ID.");
      get("familyReplace").focus();
      return;
    }
    // A previous ID determines its learner. The picker applies to additional devices.
    const delegated = event.submitter?.id === "familyDelegate";
    const info = await send(delegated ? "/transfer/share-request" : "/transfer/request", {
      code: get("familyPairing").value.trim().toLowerCase(),
      previous: previous || null,
      learner_id: previous ? null : get("familyLearner").value || null,
    });
    pending = info.id;
    const actionText = info.old_device
      ? "Replace " + info.old_device.label + " with " + info.new_device.label
      : "Add " + info.new_device.label;
    get("familySummary").textContent = actionText + (info.learner_number
      ? " for Learner " + info.learner_number + "." : " for a new learner.");
    get("familyConfirm").hidden = false;
    get("familyConfirmHeading").textContent = delegated ? "Your help reference" : "Check your email";
    get("familyEmailHelp").hidden = delegated;
    get("familyReference").hidden = !delegated;
    if (delegated) get("familyReferenceValue").textContent = info.reference;
    announce(delegated ? "Your help reference is ready." : "QuizGate sent an approval link to your parent email.");
    get("familyConfirmHeading").focus();
  });
  get("familyCancel").onclick = action(get("familyCancel"), async () => {
    if (!pending) return;
    await send("/transfer/cancel", { id: pending });
    clearConfirmation();
    announce("Confirmation canceled.");
    get("familyRequest").focus();
  });
  get("familyCopyReference").onclick = action(get("familyCopyReference"), async () => {
    await navigator.clipboard.writeText(get("familyReferenceValue").textContent);
    announce("Help reference copied.");
  });
  get("familyCheck").onclick = action(get("familyCheck"), async () => {
    if (!pending) return;
    const result = await send("/transfer/status", { id: pending });
    if (result.state === "ready_to_send" || result.state === "sending") {
      announce("Waiting for the helper to send the approval email.");
      return;
    }
    if (result.state === "waiting_for_parent") {
      announce("Waiting for you to approve the request in your email.");
      return;
    }
    clearConfirmation();
    if (result.state === "expired") {
      announce("That request expired. Get a new pairing code on the new tablet.");
      get("familyPairing").focus();
      return;
    }
    get("familyPairing").value = "";
    get("familyPrevious").value = "";
    await refresh();
    announce("Tablet linked. On the new tablet, tap Check pairing and share progress.");
    get("familyLearner").focus();
  });
  get("familyLoadHistory").onclick = action(get("familyLoadHistory"), async () => {
    const learner = selected();
    if (!learner) return;
    const current = ++reportId;
    const data = await send("/learners/" + learner.id + "/progress", {
      device: get("familyHistoryDevice").value || null,
    });
    if (current !== reportId) return;
    const rows = get("familyHistoryRows");
    rows.replaceChildren();
    for (const day of data.days) {
      const tr = document.createElement("tr");
      const date = document.createElement("th");
      date.scope = "row";
      date.textContent = day.day;
      tr.append(date);
      for (const key of ["asked", "right", "wrong", "skipped"]) {
        const td = document.createElement("td");
        td.textContent = day.counts[key] ?? "—";
        tr.append(td);
      }
      rows.append(tr);
    }
    get("familyHistoryResult").textContent = data.days.length
      ? data.days.length + (data.days.length === 1 ? " day" : " days") + " with uploaded quiz results." : "No uploaded quiz results for this selection.";
  });

  const initialize = async () => {
    if (busy) return;
    try {
      await refresh();
      const fragment = location.hash.slice(1);
      const handoff = sessionStorage.getItem("quizgate-device-handoff");
      if (fragment === "move-tablet" || fragment === "add-tablet" || handoff) {
        chooseMode(fragment === "add-tablet" ? "add-tablet" : "move-tablet", false);
      }
      if (handoff && learners.length) {
        get("familyPairing").value = handoff;
        sessionStorage.removeItem("quizgate-device-handoff");
      }
      announce("");
    } catch (err) {
      announce(err.status === 404 ? "Device transfer is unavailable on this server."
        : messages[err.code] || "Could not load learner profiles.");
    }
  };
  initialize.selectTask = (task) => chooseMode(task, Boolean(learners.length));
  initialize.reset = () => {
    generation++;
    busy = false;
    for (const id of ["familyClaim", "familyRequest", "familyCancel", "familyCheck", "familyLoadHistory"]) {
      get(id).disabled = false;
    }
    refreshId++;
    reportId++;
    learners = [];
    mode = null;
    get("familyActions").hidden = true;
    clearConfirmation();
    get("familyPairing").value = "";
    get("familyPrevious").value = "";
    get("familyLearner").replaceChildren();
    get("familyPrepare").hidden = true;
    get("familyClaim").classList.add("hidden");
    renderDevices();
    announce("");
  };
  return initialize;
}
