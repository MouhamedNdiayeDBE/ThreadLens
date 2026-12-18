package com.scholasync.threadlens;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.net.Uri;
import android.text.TextUtils;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;
import java.net.InetAddress;
import java.util.regex.Pattern;
import java.util.regex.Matcher;

@CapacitorPlugin(name = "IncomingShare")
public class IncomingSharePlugin extends Plugin {
    private static final int MAX_URL_LENGTH = 2048;
    private static final Pattern HTML_MARKUP = Pattern.compile("<[^>]+>", Pattern.CASE_INSENSITIVE);
    private static final Pattern URL_PATTERN = Pattern.compile("https?://[^\\s<>]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern TRAILING_PUNCTUATION = Pattern.compile("[),.!?;:]+$");
    private String pendingUrl;

    @Override
    public void load() {
        super.load();
        if (getActivity() != null) {
            queueIntent(getActivity().getIntent(), false);
        }
    }

    @Override
    public void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (getActivity() != null && intent != null) {
            getActivity().setIntent(intent);
        }
        queueIntent(intent, true);
    }

    @PluginMethod
    public void getPendingShare(PluginCall call) {
        JSObject result = new JSObject();
        if (!TextUtils.isEmpty(pendingUrl)) {
            result.put("url", pendingUrl);
            pendingUrl = null;
        }
        call.resolve(result);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String value = call.getString("url", "");
        String safe = validateWebUrl(value);
        if (safe == null) {
            call.reject("Seules les URL HTTP et HTTPS publiques sont acceptées.");
            return;
        }
        if (getActivity() == null) {
            call.reject("L’activité ThreadLens n’est pas disponible.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(safe));
            Intent chooser = Intent.createChooser(intent, "Ouvrir le lien");
            if (Build.VERSION.SDK_INT >= 24) {
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] {
                    new ComponentName(getContext().getPackageName(), MainActivity.class.getName())
                });
            }
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("Aucune application ne peut ouvrir ce lien.");
        }
    }

    private void queueIntent(Intent intent, boolean notify) {
        String url = extractUrl(intent);
        if (url == null) return;
        pendingUrl = url;
        if (notify) {
            JSObject event = new JSObject();
            event.put("url", url);
            notifyListeners("shareReceived", event);
        }
    }

    private String extractUrl(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        String candidate = null;
        if (Intent.ACTION_SEND.equals(action)) {
            String type = intent.getType();
            if (type == null || !type.toLowerCase(Locale.ROOT).startsWith("text/plain")) return null;
            CharSequence sharedText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (sharedText != null) candidate = extractSinglePlainUrl(sharedText.toString());
            // EXTRA_HTML_TEXT is intentionally ignored: only plain text containing one URL is accepted.
        } else if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) candidate = data.toString();
        }
        return validateWebUrl(candidate);
    }

    private String validateWebUrl(String raw) {
        if (TextUtils.isEmpty(raw)) return null;
        String value = raw.trim();
        if (value.length() > MAX_URL_LENGTH || value.indexOf('\u0000') >= 0 || HTML_MARKUP.matcher(value).find()) return null;
        Uri uri = Uri.parse(value);
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || uri.getUserInfo() != null) return null;
        scheme = scheme.toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
        int port = uri.getPort();
        int expectedPort = "https".equals(scheme) ? 443 : 80;
        if (port != -1 && port != expectedPort) return null;
        host = host.toLowerCase(Locale.ROOT).replaceAll("\\.$", "").replaceAll("^\\[|\\]$", "");
        if ("localhost".equals(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
        if (isPrivateIpLiteral(host)) return null;
        return uri.toString();
    }

    private String extractSinglePlainUrl(String sharedText) {
        if (sharedText == null || sharedText.length() > MAX_URL_LENGTH || HTML_MARKUP.matcher(sharedText).find()) return null;
        Matcher matcher = URL_PATTERN.matcher(sharedText);
        if (!matcher.find()) return null;
        String value = matcher.group();
        if (matcher.find()) return null; // Reject ambiguous shares containing multiple destinations.
        return TRAILING_PUNCTUATION.matcher(value).replaceFirst("");
    }

    private boolean isPrivateIpLiteral(String host) {
        // Do not resolve hostnames on the UI thread. Only inspect numeric literals here;
        // the app URL parser and metadata server perform hostname/DNS validation.
        if (host.matches("\\d+(?:\\.\\d+){3}")) {
            String[] parts = host.split("\\.");
            int[] octets = new int[4];
            try {
                for (int i = 0; i < 4; i++) {
                    // Reject octal-looking IPv4 forms; browser URL parsers may normalize them.
                    if (parts[i].length() > 1 && parts[i].startsWith("0")) return true;
                    octets[i] = Integer.parseInt(parts[i]);
                    if (octets[i] > 255) return true;
                }
            } catch (NumberFormatException invalidLiteral) {
                return true;
            }
            int a = octets[0];
            int b = octets[1];
            int c = octets[2];
            return a == 0 || a == 10 || a == 127 || (a == 100 && b >= 64 && b <= 127) ||
                    (a == 169 && b == 254) || (a == 172 && b >= 16 && b <= 31) ||
                    (a == 192 && (b == 168 || (b == 0 && (c == 0 || c == 2)) ||
                            (b == 31 && c == 196) || (b == 52 && c == 193) || (b == 88 && c == 99) || (b == 175 && c == 48))) ||
                    (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100))) ||
                    (a == 203 && b == 0 && c == 113) || a >= 224;
        }
        // Reject shorthand, octal and hexadecimal numeric host forms instead of
        // letting downstream URL parsers reinterpret them as local IPv4 addresses.
        if (host.matches("[0-9.]+") || host.matches("(?i)0x[0-9a-f]+") || host.matches("[0-9]+")) return true;
        if (host.contains(":")) {
            try {
                byte[] bytes = InetAddress.getByName(host).getAddress();
                if (bytes.length != 16) return true;
                // Accept only IPv6 global unicast (2000::/3).
                if ((bytes[0] & 0xe0) != 0x20) return true;
                int secondHextet = ((bytes[2] & 0xff) << 8) | (bytes[3] & 0xff);
                // IETF special-purpose 2001::/23, documentation 2001:db8::/32,
                // and 6to4 (2002::/16) are deliberately rejected.
                if ((bytes[0] & 0xff) == 0x20 && (bytes[1] & 0xff) == 0x01 && secondHextet <= 0x01ff) return true;
                if ((bytes[0] & 0xff) == 0x20 && (bytes[1] & 0xff) == 0x01 && secondHextet == 0x0db8) return true;
                if ((bytes[0] & 0xff) == 0x20 && (bytes[1] & 0xff) == 0x02) return true;
                return false;
            } catch (Exception error) {
                return true;
            }
        }
        return false;
    }
}
