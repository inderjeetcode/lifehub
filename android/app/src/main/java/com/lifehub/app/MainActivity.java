package com.lifehub.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LifeHubHealthPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
