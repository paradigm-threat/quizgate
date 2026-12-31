package net.clevertree.quizgate.telemetry;

import android.content.Context;

import net.clevertree.quizgate.core.AnonUserId;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** Pairs this installation with Parent Admin, without changing its locally generated UUID. */
public final class FamilyPairing {
    private static final String PREFS = "qg_family_pairing";
    private static final String TOKEN = "device_credential";
    private static final String ACTIVE = "paired";
    private static final SecureRandom RANDOM = new SecureRandom();

    private FamilyPairing() {}

    private static android.content.SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String credential(Context context) {
        return prefs(context).getString(TOKEN, "");
    }

    public static boolean isPaired(Context context) {
        return !credential(context).isEmpty() && prefs(context).getBoolean(ACTIVE, false);
    }

    public static synchronized String start(Context context) throws Exception {
        String key = credential(context);
        if (key.isEmpty()) {
            key = randomHex(32);
            if (!prefs(context).edit().putString(TOKEN, key).commit()) {
                throw new IOException("Pairing credential could not be saved");
            }
        }
        JSONObject data = new JSONObject();
        data.put("uuid", AnonUserId.getOrCreate(context));
        String code = request("/pair", key, data).getString("code");
        if (!code.matches("[2-9A-HJ-NP-Z]{8}")) {
            throw new IOException("Unexpected pairing code format");
        }
        return code;
    }

    public static synchronized String status(Context context) throws Exception {
        String key = credential(context);
        if (key.isEmpty()) return "expired";
        String state = request("/status", key, null).getString("state");
        prefs(context).edit().putBoolean(ACTIVE, "active".equals(state) || "retired".equals(state)).apply();
        return state;
    }

    static HttpURLConnection open(String path, String credential) throws IOException {
        URL url = new URL(ApiConfig.API_BASE + "/v1/family/device" + path);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(12_000);
        conn.setReadTimeout(20_000);
        conn.setInstanceFollowRedirects(false);
        conn.setRequestProperty("Authorization", "Bearer " + credential);
        return conn;
    }

    private static JSONObject request(String path, String credential, JSONObject data) throws Exception {
        HttpURLConnection conn = open(path, credential);
        try {
            if (data != null) {
                byte[] body = data.toString().getBytes(StandardCharsets.UTF_8);
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setFixedLengthStreamingMode(body.length);
                try (java.io.OutputStream out = conn.getOutputStream()) {
                    out.write(body);
                }
            }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("Pairing request failed: " + code);
            try (InputStream input = conn.getInputStream()) {
                java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[1024];
                int size;
                while ((size = input.read(buffer)) != -1) {
                    if (output.size() + size > 8192) throw new IOException("Pairing response is too large");
                    output.write(buffer, 0, size);
                }
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String randomHex(int size) {
        byte[] data = new byte[size];
        RANDOM.nextBytes(data);
        StringBuilder result = new StringBuilder(size * 2);
        for (byte b : data) {
            result.append(Character.forDigit((b >>> 4) & 15, 16));
            result.append(Character.forDigit(b & 15, 16));
        }
        return result.toString();
    }
}
