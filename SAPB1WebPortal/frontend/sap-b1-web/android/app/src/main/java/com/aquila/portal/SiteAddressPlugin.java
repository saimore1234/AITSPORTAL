package com.aquila.portal;

import android.location.Geocoder;
import android.location.Address;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

@CapacitorPlugin(name = "SiteAddress")
public class SiteAddressPlugin extends Plugin {
    @PluginMethod
    public void reverse(PluginCall call) {
        Double lat = call.getDouble("latitude");
        Double lon = call.getDouble("longitude");
        if (lat == null || lon == null || Math.abs(lat)>90 || Math.abs(lon)>180 || !Geocoder.isPresent()) {
            call.reject("Address lookup unavailable");
            return;
        }
        new Thread(() -> {
            try {
                List<Address> places = new Geocoder(getContext()).getFromLocation(lat, lon, 1);
                JSObject result = new JSObject();
                result.put("address", places == null || places.isEmpty() ? "" : places.get(0).getAddressLine(0));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Address lookup failed", error);
            }
        }).start();
    }
}
