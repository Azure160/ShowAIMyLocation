package app.showaimylocation.client;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;

final class Session {
    final String origin;
    final String control;
    final String upload;
    final long expires;
    volatile boolean ending;

    Session(String origin, JSONObject data) throws JSONException {
        this.origin = origin;
        control = data.getString("deviceToken");
        upload = data.getString("uploadToken");
        if (!control.matches("sal_device_[A-Za-z0-9_-]{43}")
                || !upload.matches("sal_upload_[A-Za-z0-9_-]{43}")) {
            throw new JSONException("Invalid credentials");
        }
        expires = Instant.parse(data.getString("expiresAt")).toEpochMilli();
        ending = data.optBoolean("ending", false);
    }

    JSONObject serialize() throws JSONException {
        return new JSONObject()
                .put("origin", origin)
                .put("deviceToken", control)
                .put("uploadToken", upload)
                .put("expiresAt", Instant.ofEpochMilli(expires).toString())
                .put("ending", ending);
    }
}
