package dev.apenasgabs.pesae;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int LIGHT_BG_COLOR = Color.parseColor("#F8F9FA");
    private static final int DARK_BG_COLOR = Color.parseColor("#0F172A");

    private boolean hasWebThemeOverride = false;
    private int activeBgColor = DARK_BG_COLOR;
    private boolean activeIsDark = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        EdgeToEdge.enable(
            this,
            SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
        );
        super.onCreate(savedInstanceState);

        applyInitialSystemTheme();

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(activeBgColor);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

                View decorView = getWindow().getDecorView();
                int targetBottom = Math.max(systemBars.bottom, ime.bottom);
                int leftPadding = Math.max(0, systemBars.left - decorView.getPaddingLeft());
                int topPadding = Math.max(0, systemBars.top - decorView.getPaddingTop());
                int rightPadding = Math.max(0, systemBars.right - decorView.getPaddingRight());
                int bottomPadding = Math.max(0, targetBottom - decorView.getPaddingBottom());

                view.setPadding(leftPadding, topPadding, rightPadding, bottomPadding);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
            contentView.post(() -> applyWindowTheme(activeBgColor, activeIsDark));
        }

        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().addJavascriptInterface(new NativeThemeBridge(), "PesaeNativeTheme");
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);

        if (!hasWebThemeOverride) {
            applyInitialSystemTheme();
        } else {
            applyWindowTheme(activeBgColor, activeIsDark);
        }
    }

    private void applyInitialSystemTheme() {
        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isSystemDark = nightMask == Configuration.UI_MODE_NIGHT_YES;
        applyWindowTheme(isSystemDark ? DARK_BG_COLOR : LIGHT_BG_COLOR, isSystemDark);
    }

    private void applyWindowTheme(int bgColor, boolean isDark) {
        activeBgColor = bgColor;
        activeIsDark = isDark;

        Window window = getWindow();
        if (window == null) {
            return;
        }

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(bgColor);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(bgColor);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private final class NativeThemeBridge {

        @JavascriptInterface
        public void syncTheme(final String hexColor, final boolean isDark) {
            int parsedColor = isDark ? DARK_BG_COLOR : LIGHT_BG_COLOR;
            if (hexColor != null && !hexColor.trim().isEmpty()) {
                try {
                    parsedColor = Color.parseColor(hexColor.trim());
                } catch (IllegalArgumentException ignored) {
                    // Mantém fallback seguro do tema efetivo
                }
            }
            final int resolvedColor = parsedColor;
            runOnUiThread(() -> {
                hasWebThemeOverride = true;
                applyWindowTheme(resolvedColor, isDark);
            });
        }
    }
}
