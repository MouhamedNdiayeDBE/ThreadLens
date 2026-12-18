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

        // Older Huawei/Android System WebViews may use legacy viewport defaults.
        // Honour index.html's width=device-width meta tag and never zoom the whole
        // page out to an overview width on narrow devices such as the Honor 9 Lite.
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(false);
            webView.setInitialScale(0);
            webView.requestLayout();
        }
    }
}
