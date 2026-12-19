package com.scholasync.threadlens;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(IncomingSharePlugin.class);
        super.onCreate(savedInstanceState);

        // Use the physical WebView width in CSS pixels. On older Huawei WebView
        // versions, the wide-viewport fallback can leave a desktop-sized layout
        // viewport even when index.html declares width=device-width.
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setUseWideViewPort(false);
            settings.setLoadWithOverviewMode(false);

            // Capacitor may have started the first navigation before Activity
            // configuration finishes. Reload once with the final viewport settings.
            webView.post(() -> {
                webView.requestLayout();
                if (webView.getUrl() != null) {
                    webView.reload();
                }
            });
        }
    }
}
