package net.clevertree.quizgate.telemetry;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import net.clevertree.quizgate.core.AnonUserId;
import net.clevertree.quizgate.core.BuildFingerprint;
import net.clevertree.quizgate.core.StatsUploadQueue;
import net.clevertree.quizgate.core.StatsUploadQueue.Outcome;
import net.clevertree.quizgate.core.StatsUploadQueue.SendResult;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Wires {@link StatsUploadQueue} to SharedPreferences and the Relay gateway MCP endpoint
 * ({@code POST /api/mcp/quizgate-users}, tool {@code batch_stats}). Contract:
 * {@code relay-gateway/docs/USER_BATCH.md}. Upload stays opt-in (compile flag or remote
 * management pref) and needs a build-time {@code StatsGatewayStamp} token.
 */
public final class StatsGatewaySync {
    private static final String PREFS = "qg_stats_upload";
    private static final String KEY_STATE = "state";

    private StatsGatewaySync() {}

    private static String stamp(String field) {
        try {
            Class<?> c = Class.forName("net.clevertree.quizgate.StatsGatewayStamp");
            Object v = c.getField(field).get(null);
            return v instanceof String ? (String) v : "";
        } catch (Throwable t) {
            return "";
        }
    }

    public static boolean isConfigured(Context context) {
        if (FamilyPairing.isPaired(context)) return true;
        return !stamp("URL").isEmpty() && !stamp("TOKEN").isEmpty();
    }

    private static StatsUploadQueue queue(Context ctx) {
        final Context app = ctx.getApplicationContext();
        final SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        StatsUploadQueue.StateStore store = new StatsUploadQueue.StateStore() {
            @Override public String load() { return sp.getString(KEY_STATE, ""); }
            @Override public void save(String state) { sp.edit().putString(KEY_STATE, state).apply(); }
        };
        final String uuid = AnonUserId.getOrCreate(app);
        StatsUploadQueue.Sender sender = items -> send(app, uuid, items);
        return new StatsUploadQueue(store, sender, System::currentTimeMillis);
    }

    /** Queue one compact day JSON. False when upload is not configured or inputs are bad. */
    public static synchronized boolean enqueue(Context ctx, String day, String itemJson) {
        if (ctx == null || !isConfigured(ctx)) return false;
        try {
            queue(ctx).enqueue(day, itemJson);
            return true;
        } catch (Exception e) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "stats_queue_enqueue_failed: " + e.getMessage());
            return false;
        }
    }

    /** Send at most one batch if the 1 h / 429 / backoff guards allow it. */
    public static synchronized Outcome flush(Context ctx) {
        if (ctx == null || !isConfigured(ctx)) return Outcome.NOTHING_PENDING;
        StatsUploadQueue q = queue(ctx);
        Outcome o = q.flush();
        Log.i(BuildFingerprint.DIAG_LOG_TAG, "stats_queue_flush outcome=" + o
                + " pending=" + q.pendingCount());
        return o;
    }

    private static SendResult send(Context context, String uuid, Map<String, String> items) {
        HttpURLConnection conn = null;
        try {
            boolean paired = FamilyPairing.isPaired(context);
            String payload = StatsUploadQueue.toolCallBody(items);
            if (paired) {
                payload = new org.json.JSONObject(payload).getJSONObject("params").getJSONObject("arguments").toString();
                conn = FamilyPairing.open("/stats", FamilyPairing.credential(context));
            } else {
                conn = (HttpURLConnection) new URL(stamp("URL")).openConnection();
                conn.setRequestProperty("Authorization", "Bearer " + stamp("TOKEN"));
                conn.setRequestProperty("X-Relay-User", uuid);
                conn.setRequestProperty("X-Relay-Branch", "users");
            }
            byte[] body = payload.getBytes(StandardCharsets.UTF_8);
            conn.setConnectTimeout(12_000);
            conn.setReadTimeout(20_000);
            conn.setDoOutput(true);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setFixedLengthStreamingMode(body.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body);
            }
            int code = conn.getResponseCode();
            InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            String text = is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8);
            return StatsUploadQueue.interpret(code, text, conn.getHeaderField("Retry-After"));
        } catch (Throwable t) {
            return SendResult.failed(t.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream is) throws java.io.IOException {
        try (InputStream in = is) {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            int total = 0;
            while ((n = in.read(buf)) >= 0 && total < 65_536) {
                bos.write(buf, 0, n);
                total += n;
            }
            return bos.toByteArray();
        }
    }
}
