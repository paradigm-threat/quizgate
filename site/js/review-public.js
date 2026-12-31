export const quizgateApi = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://127.0.0.1:8791" : "https://api.quizgate.app";

export async function reviewApi(path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${quizgateApi}/v1/review/${path}`, {
    method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error === "confirm_identity_and_public_display_name"
    ? "Verify the applicant’s identity and enter a public display name."
    : String(data.error || "Review request failed").replaceAll("_", " ") + ".");
  return data;
}

export function reviewSummary(row, showReference = false) {
  const decision = { "signed-off": "Signed off", "changes-requested": "Requested changes", withdrawn: "Withdrew a review" };
  const scope = { practice: "Practice", "scheduled-unlock": "Scheduled unlock", "practice-and-unlock": "Practice and scheduled unlock" };
  return [row.reviewer, decision[row.decision], `${row.pack} v${row.version}`, scope[row.scope],
    row.level == null ? null : `Through level ${row.level}`, row.question, new Date(row.reviewedAt).toLocaleDateString(),
    showReference ? `Review ID ${row.id}` : null].filter(Boolean).join(" · ");
}
