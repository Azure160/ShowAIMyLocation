package app.showaimylocation.client;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

final class MobileApi {
    static final class Failure extends IOException {
        final int status;

        Failure(int status) {
            this.status = status;
        }
    }

    static JSONObject claim(PairLink pair) throws Exception {
        return request(
                pair.origin,
                "/pairings/claim",
                "POST",
                pair.ticket,
                new JSONObject().put("name", "Android"));
    }

    static JSONObject status(Session session) throws Exception {
        return request(session.origin, "/share", "GET", session.control, null);
    }

    static void end(Session session) throws Exception {
        request(session.origin, "/share", "DELETE", session.control, null);
    }

    static void send(Session session, double latitude, double longitude, float accuracy, long time)
            throws Exception {
        JSONObject sample =
                new JSONObject()
                        .put("latitude", latitude)
                        .put("longitude", longitude)
                        .put("accuracyMeters", accuracy)
                        .put("coordinateSystem", "WGS84")
                        .put("sampledAt", Instant.ofEpochMilli(time).toString());
        request(session.origin, "/location", "POST", session.upload, sample);
    }

    private static JSONObject request(
            String origin, String path, String method, String token, JSONObject body)
            throws Exception {
        HttpURLConnection conn =
                (HttpURLConnection) new URL(origin + "/api/v1" + path).openConnection();
        try {
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setRequestMethod(method);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", "application/json");
            if (body != null) {
                byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(data);
                }
            }
            int status = conn.getResponseCode();
            if (status == 204) return new JSONObject();
            if (status != 201 && status != 200) throw new Failure(status);
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream result = new ByteArrayOutputStream();
                byte[] buffer = new byte[2048];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (result.size() + n > 32768) throw new IOException();
                    result.write(buffer, 0, n);
                }
                return new JSONObject(result.toString("UTF-8"));
            }
        } finally {
            conn.disconnect();
        }
    }
}
