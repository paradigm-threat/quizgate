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
    get("familyOtp").value = "";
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
    option(replacement, "", "Add an installation");
    for (const device of devices.filter((row) => row.retired_at == null)) {
      option(replacement, device.reference, device.label);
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
    get("familyPrepare").hidden = !learners.length;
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

  get("familyLearner").onchange = renderDevices;
  get("familyClaim").onclick = action(get("familyClaim"), async () => {
    const result = await send("/claim", {});
    await refresh();
    get("familyLearner").value = result.learner_id;
    renderDevices();
    announce("This installation is now assigned to Learner " + selected().number + ".");
  });
  get("familyPrepare").onsubmit = action(get("familyRequest"), async () => {
    clearConfirmation();
    const typed = get("familyPrevious").value.trim();
    const picked = get("familyReplace").value;
    if (typed && picked && typed.toLowerCase() !== picked) {
      announce("Choose one previous installation before continuing.");
      return;
    }
    const previous = typed || picked;
    // A previous ID determines its learner. The picker applies to additional devices.
    const info = await send("/transfer/prepare", {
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
    announce("Check your parent email for the confirmation code.");
    get("familyOtp").focus();
  });
  get("familyCancel").onclick = action(get("familyCancel"), async () => {
    if (!pending) return;
    await send("/transfer/cancel", { id: pending });
    clearConfirmation();
    announce("Confirmation canceled.");
    get("familyRequest").focus();
  });
  get("familyConfirm").onsubmit = action(get("familyApprove"), async () => {
    if (!pending) return;
    const result = await send("/transfer/confirm", { id: pending, code: get("familyOtp").value.trim() });
    clearConfirmation();
    get("familyPairing").value = "";
    get("familyPrevious").value = "";
    await refresh();
    get("familyLearner").value = result.learner_id;
    renderDevices();
    announce(result.registration_email_sent === false
      ? "Device linked. The registration email could not be sent. Copy the UUID from Parents on the device."
      : "Device linked. Check pairing on the new installation to start sharing progress.");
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
    clearConfirmation();
    try {
      await refresh();
      announce("");
    } catch (err) {
      announce(err.status === 404 ? "Device transfer is unavailable on this server."
        : messages[err.code] || "Could not load learner profiles.");
    }
  };
  initialize.reset = () => {
    generation++;
    busy = false;
    for (const id of ["familyClaim", "familyRequest", "familyCancel", "familyApprove", "familyLoadHistory"]) {
      get(id).disabled = false;
    }
    refreshId++;
    reportId++;
    learners = [];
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
