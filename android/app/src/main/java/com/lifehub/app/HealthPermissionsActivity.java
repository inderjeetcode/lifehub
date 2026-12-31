package com.lifehub.app;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

public class HealthPermissionsActivity extends Activity {
    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView explanation = new TextView(this);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        explanation.setPadding(padding, padding, padding, padding);
        explanation.setTextSize(18);
        explanation.setText("Life Hub reads your daily step totals from Health Connect when you connect and sync steps. These totals are used to show your step history and progress toward your goal. You can revoke access in Health Connect settings.");
        setContentView(explanation);
    }
}
