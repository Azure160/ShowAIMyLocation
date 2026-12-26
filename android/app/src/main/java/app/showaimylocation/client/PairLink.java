package app.showaimylocation.client;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Only an explicit user confirmation may exchange this short-lived ticket. */
final class PairLink {
    private static final Pattern TICKET = Pattern.compile("pair=sal_pair_[a-zA-Z0-9_-]{43}");
    final String origin;
    final String ticket;

    private PairLink(String origin, String ticket) {
        this.origin = origin;
        this.ticket = ticket;
    }

    static PairLink parse(String text, boolean debug) {
        URI url = URI.create(text.trim());
        if ("showaimylocation".equals(url.getScheme())) {
            if (!"pair".equals(url.getRawAuthority())
                    || !"".equals(url.getRawPath())
                    || url.getRawQuery() != null
                    || url.getFragment() == null) {
                throw new IllegalArgumentException();
            }
            url = URI.create(url.getFragment());
        }
        String host = url.getHost();
        String fragment = url.getRawFragment();
        boolean loopback = "localhost".equals(host) || "127.0.0.1".equals(host);
        boolean secure = "https".equals(url.getScheme());
        if (host == null
                || fragment == null
                || !TICKET.matcher(fragment).matches()
                || !"/".equals(url.getRawPath())
                || url.getRawQuery() != null
                || url.getRawUserInfo() != null
                || url.getPort() > 65535
                || url.getPort() == 0
                || url.getRawAuthority().contains("%")
                || url.getRawAuthority().endsWith(":")
                || (!secure && !(debug && loopback && "http".equals(url.getScheme())))) {
            throw new IllegalArgumentException();
        }
        String origin = url.getScheme() + "://" + url.getRawAuthority().toLowerCase(Locale.ROOT);
        return new PairLink(origin, fragment.substring(5));
    }
}
