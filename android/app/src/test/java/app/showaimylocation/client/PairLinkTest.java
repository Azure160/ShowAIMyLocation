package app.showaimylocation.client;

import org.junit.Test;
import static org.junit.Assert.*;

public class PairLinkTest {
    private final String token = "sal_pair_" + "x".repeat(43);

    @Test public void acceptsWebAndApplicationHandoff() {
        PairLink link = PairLink.parse("https://location.example:8443/#pair=" + token, false);
        assertEquals("https://location.example:8443", link.origin);
        assertEquals(token, link.ticket);
        PairLink app = PairLink.parse(
                "showaimylocation://pair#https%3A%2F%2Flocation.example%2F%23pair%3D" + token, false);
        assertEquals("https://location.example", app.origin);
        assertEquals(token, app.ticket);
    }

    @Test public void productionRejectsPlaintextEvenOnLoopback() {
        String url = "http://127.0.0.1:3000/#pair=" + token;
        assertThrows(IllegalArgumentException.class, () -> PairLink.parse(url, false));
        assertEquals(token, PairLink.parse(url, true).ticket);
        assertThrows(IllegalArgumentException.class, () -> PairLink.parse("http://example.com/#pair=" + token, true));
    }

    @Test public void rejectsCredentialsPathsAndOtherRoles() {
        for (String url : new String[]{"https://user@location.example/", "https://location.example/path/",
                "https://example.org/?query", "https://example.org:90000/", "file:///tmp/",
                "showaimylocation://other/", "https://example.org%2F.fake.example/"}) {
            assertThrows(IllegalArgumentException.class, () -> PairLink.parse(url + "#pair=" + token, false));
        }
        assertThrows(IllegalArgumentException.class,
                () -> PairLink.parse("https://example.org/#pair=" + token.replace("_pair_", "_read_"), false));
    }

    @Test public void batteryGuidanceSupportsVendorAndGenericDevices() {
        assertTrue(PowerGuide.steps("XIAOMI").contains("小米"));
        assertTrue(PowerGuide.steps("HONOR").contains("荣耀"));
        assertTrue(PowerGuide.steps("Google").contains("不受限制"));
    }
}
