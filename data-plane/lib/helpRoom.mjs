import { randomBytes, randomUUID } from "node:crypto";
import { FeedbackIrc } from "./ircFeedback.mjs";

const CHANNEL = "#quizgate-help";
const TTL = 12 * 60 * 60_000;
const ORIGINS = new Set(["https://quizgate.app", "https://www.quizgate.app", "https://admin.quizgate.app"]);
const reply = (status, body) => ({ status, body });
const fail = (status, error) => reply(status, { error });

function cleanLine(value) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
}

// A first line of moderation. Reporting and moderated IRC membership cover what regex cannot.
function exposesContact(line) {
  return /\b[^\s@]+@[^\s@]+\.[a-z]{2,}\b/i.test(line)
    || /(?:\+\d{1,3}[ .-]?)?(?:\(?\d{3}\)?[ .-]?)\d{3}[ .-]?\d{4}/.test(line)
    || /(?:https?:\/\/|www\.)/i.test(line);
}

export function createHelpRoom({ env = process.env, irc, clock = Date.now } = {}) {
  const enabled = env.QUIZGATE_HELP_ENABLED === "1";
  const sessions = new Map();
  const attempts = new Map();
  const messages = [];
  const allowed = (origin) => ORIGINS.has(origin) ||
    (typeof origin === "string" && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)
      && env.QUIZGATE_HELP_LOCAL_ORIGIN === origin);
  function add(nick, value) {
    const text = cleanLine(value).slice(0, 320);
    if (!text || exposesContact(text)) return;
    messages.push({ id: randomUUID(), nick: cleanLine(nick).slice(0, 32), text, at: new Date(clock()).toISOString() });
    if (messages.length > 100) messages.shift();
  }
  const bot = irc ?? new FeedbackIrc({
    host: enabled ? env.QUIZGATE_HELP_IRC_HOST : "",
    port: env.QUIZGATE_HELP_IRC_PORT,
    nick: env.QUIZGATE_HELP_IRC_NICK || "quizgate-help",
    password: env.QUIZGATE_HELP_IRC_PASSWORD,
    tls: env.QUIZGATE_HELP_IRC_TLS === "1",
    channel: CHANNEL,
    onMessage: add,
  });
  if (enabled) bot.start();

  function withinRate(key, max, period) {
    const at = clock();
    for (const [id, entry] of attempts) if (entry.until <= at) attempts.delete(id);
    let entry = attempts.get(key);
    if (!entry) {
      if (attempts.size >= 10000) return false;
      entry = { until: at + period, count: 0 };
      attempts.set(key, entry);
    }
    return ++entry.count <= max;
  }
  function eligible() {
    return enabled && bot.status().ready && bot.opped === true && bot.moderated === true;
  }

  return {
    close: () => bot.stop(),
    async handle(method, url, headers, body = {}, ip = "") {
      const route = url.pathname.slice("/v1/help/".length);
      if (method === "GET" && route === "messages") {
        return reply(200, { channel: CHANNEL, postingAvailable: eligible(), messages: messages.slice() });
      }
      if (method !== "POST" || !allowed(headers.origin)) return fail(403, "site_origin_required");
      if (!eligible()) return fail(503, "help_unavailable");
      if (route === "attest") {
        if (body.adult !== true) return fail(400, "adult_confirmation_required");
        if (!withinRate(`attest:${ip}`, 20, 60_000)) return fail(429, "rate_limited");
        for (const [key, value] of sessions) if (value.expiresAt <= clock()) sessions.delete(key);
        if (sessions.size >= 5000) return fail(503, "help_busy");
        const token = randomBytes(32).toString("base64url");
        const nick = `Guest-${randomBytes(3).toString("hex")}`;
        sessions.set(token, { nick, origin: headers.origin, expiresAt: clock() + TTL });
        return reply(201, { token, nick });
      }
      if (route !== "messages") return fail(404, "not_found");
      const token = /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(headers.authorization || "")?.[1];
      const session = sessions.get(token);
      if (!session || session.expiresAt <= clock() || session.origin !== headers.origin) {
        return fail(401, "adult_confirmation_required");
      }
      const text = cleanLine(body.text);
      if (!text || text.length > 320 || Buffer.byteLength(text) > 350) return fail(400, "invalid_message");
      if (exposesContact(text)) return fail(400, "remove_links_or_contact_information");
      if (!withinRate(`post:${token}`, 5, 60_000) || !withinRate(`ip:${ip}`, 18, 60_000)) {
        return fail(429, "rate_limited");
      }
      const sent = await new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(false), 5000);
        bot.post(`<${session.nick}> ${text}`, ({ ok }) => {
          clearTimeout(timeout);
          if (ok) add(session.nick, text);
          resolve(ok);
        });
      });
      return sent ? reply(201, { ok: true }) : fail(503, "irc_delivery_unconfirmed");
    },
  };
}
