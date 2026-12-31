/**
 * Minimal IRC egress for the public #quizgate-feedback channel.
 *
 * Intake runs on the same host as Ergo, so this opens a plain TCP connection to
 * the loopback listener (127.0.0.1:6667), registers one bot nick, joins the
 * channel and sends throttled PRIVMSG lines. Best effort: the ledger is the
 * source of truth, and callers get a result callback per line.
 */
import net from "node:net";
import tls from "node:tls";
import { truncateUtf8, IRC_LINE_MAX_BYTES } from "./feedbackStore.mjs";

const MAX_QUEUE = 200;

export class FeedbackIrc {
  /**
   * @param {{
   *   host?: string, port?: number, nick?: string, channel?: string, topic?: string,
   *   tls?: boolean, intervalMs?: number, maxLineAgeMs?: number,
   *   backoffMinMs?: number, backoffMaxMs?: number, password?: string
   * }} opts
   */
  constructor(opts = {}) {
    this.host = opts.host || "";
    this.port = Number(opts.port) || 6667;
    this.nick = (opts.nick || "quizgate-fb").slice(0, 24);
    this.channel = opts.channel || "#quizgate-feedback";
    this.topic = opts.topic || "";
    this.onMessage = opts.onMessage;
    this.useTls = Boolean(opts.tls);
    this.password = opts.password || "";
    this.intervalMs = opts.intervalMs ?? 1000;
    this.maxLineAgeMs = opts.maxLineAgeMs ?? 10 * 60_000;
    this.backoffMin = opts.backoffMinMs ?? 2000;
    this.backoffMax = opts.backoffMaxMs ?? 60_000;
    this.queue = [];
    this.sock = null;
    this.buf = "";
    this.ready = false;
    this.stopped = true;
    this.backoff = this.backoffMin;
    this.reconnectTimer = null;
    this.drainTimer = null;
    this.nickTries = 0;
    this.opped = false;
    this.moderated = false;
  }

  get enabled() {
    return Boolean(this.host);
  }

  status() {
    return {
      enabled: this.enabled,
      ready: this.ready,
      queued: this.queue.length,
      channel: this.channel,
    };
  }

  start() {
    if (!this.enabled || !this.stopped) return;
    this.stopped = false;
    this.#connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.drainTimer);
    this.drainTimer = null;
    this.ready = false;
    try {
      this.sock?.write(`QUIT :bye\r\n`);
      this.sock?.destroy();
    } catch {
      /* closed */
    }
    this.sock = null;
    for (const item of this.queue.splice(0)) item.cb?.({ ok: false, error: "stopped" });
  }

  /**
   * Queue one line. `cb({ ok, error? })` runs once when sent, expired or dropped.
   * Starts the connection lazily on first use.
   */
  post(text, cb) {
    if (!this.enabled) {
      cb?.({ ok: false, error: "irc_disabled" });
      return;
    }
    const line = truncateUtf8(
      String(text)
        .replace(/[\r\n\0]+/g, " ")
        .trim(),
      IRC_LINE_MAX_BYTES,
    );
    if (!line) {
      cb?.({ ok: false, error: "empty" });
      return;
    }
    if (this.queue.length >= MAX_QUEUE) {
      cb?.({ ok: false, error: "queue_full" });
      return;
    }
    this.queue.push({ line, cb, at: Date.now() });
    if (this.stopped) this.start();
    this.#ensureDrain();
  }

  #ensureDrain() {
    if (this.drainTimer) return;
    this.drainTimer = setInterval(() => this.#drainOne(), this.intervalMs);
    this.drainTimer.unref?.();
  }

  #drainOne() {
    const now = Date.now();
    while (this.queue.length && now - this.queue[0].at > this.maxLineAgeMs) {
      this.queue.shift().cb?.({ ok: false, error: "expired" });
    }
    if (!this.queue.length) {
      clearInterval(this.drainTimer);
      this.drainTimer = null;
      return;
    }
    if (!this.ready || !this.sock) return;
    const item = this.queue.shift();
    try {
      this.sock.write(`PRIVMSG ${this.channel} :${item.line}\r\n`);
      item.cb?.({ ok: true });
    } catch (e) {
      item.cb?.({ ok: false, error: String(e?.message || e) });
    }
  }

  #connect() {
    if (this.stopped) return;
    const onConnect = () => {
      if (this.password) this.#send(`PASS ${this.password}`);
      this.#send(`NICK ${this.nick}`);
      this.#send(`USER ${this.nick} 0 * :QuizGate feedback relay`);
    };
    const sock = this.useTls
      ? tls.connect({ host: this.host, port: this.port }, onConnect)
      : net.connect({ host: this.host, port: this.port }, onConnect);
    this.sock = sock;
    this.buf = "";
    this.ready = false;
    this.opped = false;
    sock.setEncoding("utf8");
    sock.on("data", (d) => this.#onData(d));
    const lost = () => {
      if (this.sock !== sock) return;
      this.sock = null;
      this.ready = false;
      if (this.stopped) return;
      const wait = this.backoff;
      this.backoff = Math.min(this.backoff * 2, this.backoffMax);
      this.reconnectTimer = setTimeout(() => this.#connect(), wait);
      this.reconnectTimer.unref?.();
    };
    sock.on("error", lost);
    sock.on("close", lost);
  }

  #send(line) {
    try {
      this.sock?.write(`${line}\r\n`);
    } catch {
      /* socket closing; reconnect path handles it */
    }
  }

  #onData(chunk) {
    this.buf += chunk;
    let idx;
    while ((idx = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, "");
      this.buf = this.buf.slice(idx + 1);
      if (line) this.#onLine(line);
    }
    if (this.buf.length > 16384) this.buf = "";
  }

  #onLine(line) {
    const parts = line.split(" ");
    if (parts[0] === "PING") {
      this.#send(`PONG ${parts.slice(1).join(" ")}`);
      return;
    }
    const message = /^:([^ !]+)[^ ]* PRIVMSG ([^ ]+) :(.*)$/.exec(line);
    if (message && message[2].toLowerCase() === this.channel.toLowerCase()
        && message[1].toLowerCase() !== this.nick.toLowerCase()) {
      this.onMessage?.(message[1], message[3]);
      return;
    }
    const cmd = parts[0].startsWith(":") ? parts[1] : parts[0];
    if (cmd === "001") {
      this.backoff = this.backoffMin;
      this.#send(`JOIN ${this.channel}`);
    } else if (cmd === "433" || cmd === "432") {
      // Nick in use: suffix and retry registration.
      this.nickTries++;
      this.nick = `${this.nick.replace(/_\d+$/, "")}_${this.nickTries}`.slice(0, 24);
      this.#send(`NICK ${this.nick}`);
    } else if (cmd === "353") {
      // NAMES reply: ":srv 353 me = #chan :@op +voice nick" — track our own op status.
      const names = line.split(" :")[1] || "";
      this.opped = names.split(" ").some((n) => n === `@${this.nick}` || n === `~${this.nick}`);
    } else if (cmd === "324" && parts[3]?.toLowerCase() === this.channel.toLowerCase()) {
      this.moderated = Boolean(parts[4]?.includes("m"));
    } else if (cmd === "MODE" && parts[2]?.toLowerCase() === this.channel.toLowerCase()) {
      // Numeric 324 is authoritative after channel operators change modes.
      this.moderated = false;
      this.#send(`MODE ${this.channel}`);
    } else if (cmd === "366") {
      this.ready = true;
      if (this.opped) {
        this.#send(`MODE ${this.channel} +ntm`);
        if (this.topic) this.#send(`TOPIC ${this.channel} :${this.topic}`);
      }
      this.#send(`MODE ${this.channel}`);
    } else if (cmd === "404" || cmd === "442") {
      // Cannot send to channel: treat as not ready so lines wait / expire.
      this.ready = false;
      this.#send(`JOIN ${this.channel}`);
    }
  }
}

/** Build the shared instance from env (disabled when QUIZGATE_IRC_HOST is unset). */
export function ircFromEnv(env = process.env) {
  return new FeedbackIrc({
    host: env.QUIZGATE_IRC_HOST || "",
    port: Number(env.QUIZGATE_IRC_PORT) || 6667,
    nick: env.QUIZGATE_IRC_NICK || "quizgate-fb",
    channel: env.QUIZGATE_IRC_CHANNEL || "#quizgate-feedback",
    tls: env.QUIZGATE_IRC_TLS === "1",
    password: env.QUIZGATE_IRC_PASSWORD || "",
    topic:
      env.QUIZGATE_IRC_TOPIC ||
      "QuizGate feedback - submit at https://quizgate.app/support#feedback or via MCP submit_feedback (https://api.quizgate.app/mcp)",
  });
}
