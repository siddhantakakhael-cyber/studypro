package com.studypro.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * StudyPro — AI Smart Study.
 * Thin native shell: full-screen WebView rendering the bundled web app
 * (assets/index.html). The web app works fully offline (bundled content
 * snapshot) and syncs Current Affairs + Previous Year Questions from its
 * JSON APIs when a network is available.
 */
public class MainActivity extends Activity {

    private static final String APP_URL = "file:///android_asset/index.html";

    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Edge-to-edge white chrome (matches the flat white theme)
        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#FFFFFF"));
        window.setNavigationBarColor(Color.parseColor("#FFFFFF"));
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(
                    android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }

        webView = new WebView(this);
        webView.setId(View.generateViewId());
        configureWebView(webView);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FFFFFF"));
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    private static void openExternal(android.content.Context ctx, String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (android.content.ActivityNotFoundException ignored) {
            // No browser available — swallow silently
        }
    }

    private void configureWebView(WebView wv) {
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);               // localStorage — progress, streaks, mistakes
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);   // HTTP cache for API sync
        s.setAllowFileAccess(true);                 // bundled assets
        // The app ships as file:///android_asset/index.html. ES modules and
        // fetch() of bundled JSON are blocked on file:// origins unless these
        // are enabled — without them the app boots to a blank screen.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " StudyPro/1.0 (Android)");

        wv.setBackgroundColor(Color.parseColor("#FFFFFF"));
        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture,
                                          android.os.Message resultMsg) {
                // target="_blank" links (news articles, GitHub) → system browser
                WebView child = new WebView(view.getContext());
                child.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        openExternal(view.getContext(), req.getUrl().toString());
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(child);
                resultMsg.sendToTarget();
                return true;
            }
        });
        wv.setWebViewClient(new StudyProWebViewClient());
    }

    /** Keep in-app links inside the WebView; open news/external links in the system browser. */
    private static final class StudyProWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            String url = uri.toString();

            if ("file".equals(scheme)) {
                return false; // bundled assets stay in-app
            }
            if ("http".equals(scheme) || "https".equals(scheme)) {
                // Our own API hosts + AI endpoints stay inside the app; everything else goes to the browser
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
                if (host.endsWith("githubusercontent.com") || host.endsWith("github.com")
                        || host.equals("api.openai.com") || host.endsWith("openrouter.ai")
                        || host.equals("api.groq.com") || host.equals("127.0.0.1") || host.equals("localhost")) {
                    return false;
                }
                openExternal(view.getContext(), url);
                return true;
            }
            if ("tel".equals(scheme) || "mailto".equals(scheme) || "sms".equals(scheme)) {
                openExternal(view.getContext(), url);
                return true;
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request,
                                    android.webkit.WebResourceError error) {
            // Bundled fallback: if index.html itself fails, show a minimal offline message instead of a blank screen
            if (request.isForMainFrame()) {
                view.loadDataWithBaseURL(null,
                        "<html><head><meta name='viewport' content='width=device-width'></head>"
                                + "<body style='background:#ffffff;color:#c2410c;font-family:sans-serif;text-align:center;padding:48px 24px'>"
                                + "<h2>StudyPro</h2><p>App assets failed to load. Please reinstall the APK.</p></body></html>",
                        "text/html", "utf-8", null);
            }
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeAllViews();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
