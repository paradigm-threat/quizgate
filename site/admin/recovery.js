export function createRecoveryPanel(root, api) {
  const get = (name) => root.querySelector("#" + name);
  const status = get("recoveryStatus");
  const keyField = get("parentPublicKey");
  const actions = [get("recoveryEmailSave"), get("recoveryEmailRemove"), get("parentKeySave"), get("parentKeyRemove")];
  const messages = {
    fresh_signin_required: "Sign out and sign back in using your parent email code to change recovery settings.",
    claim_required: "Save this tablet’s quiz history above before setting up account recovery.",
    invalid_recovery_contact: "Enter a different email address that you can access.",
    invalid_signing_key: "Enter an OpenSSH Ed25519 public key from your .pub file.",
    signing_key_unavailable: "This key is already registered. Use a dedicated key for this account.",
  };
  const request = (action, data) => api("/v1/family/recovery/" + action,
    data ? { method: "POST", body: JSON.stringify(data) } : {});
  const render = (data) => {
    get("recoveryEmailRemove").hidden = !data.backup_configured;
    get("recoveryEmailRemove").previousElementSibling.textContent = data.backup_configured
      ? "Verify a different backup email" : "Send verification link";
    get("parentKeyRemove").hidden = !data.public_key;
    keyField.value = data.public_key || "";
  };
  function submit(element, action, data, finished) {
    element.addEventListener(element.tagName === "FORM" ? "submit" : "click", async (event) => {
      event.preventDefault();
      if (actions.some((button) => button.disabled)) return;
      actions.forEach((button) => { button.disabled = true; });
      try {
        const result = await request(action, data());
        finished(result);
      } catch (error) {
        status.textContent = messages[error.code] || "QuizGate couldn’t update recovery settings. Try again.";
      } finally {
        actions.forEach((button) => { button.disabled = false; });
      }
    });
  }
  submit(get("recoveryEmailForm"), "enroll", () => ({ email: get("recoveryEmail").value.trim() }), () => {
    get("recoveryEmail").value = "";
    status.textContent = "Open the verification link sent to your backup email.";
  });
  submit(get("parentKeyForm"), "signing-key", () => ({ public_key: keyField.value.trim() }), (data) => {
    render(data);
    status.textContent = "Signing key registered.";
  });
  for (const [button, method] of [["recoveryEmailRemove", "email"], ["parentKeyRemove", "signing-key"]]) {
    submit(get(button), "remove", () => ({ method }), (data) => {
      render(data);
      status.textContent = "Recovery method removed.";
    });
  }
  return async () => {
    try {
      render(await request("status"));
    } catch (error) {
      status.textContent = messages[error.code] || "Could not load recovery settings.";
    }
  };
}
