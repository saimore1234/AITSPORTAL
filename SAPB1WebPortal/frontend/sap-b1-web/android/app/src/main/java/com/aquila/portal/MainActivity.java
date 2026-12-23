package com.aquila.portal;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle state) {
        registerPlugin(SiteAddressPlugin.class);
        super.onCreate(state);
    }
}
