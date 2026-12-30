package org.redtf.app;

import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Пункт страницы в системном меню выделения. Событие: itemClicked. */
@CapacitorPlugin(name = "SelectionMenu")
public class SelectionMenuPlugin extends Plugin {

    @Override
    public void load() {
        SelectionWebView view = webView();
        if (view != null) view.setOnItemClick(() -> notifyListeners("itemClicked", new JSObject()));
    }

    /** Без title пункт убирается. */
    @PluginMethod
    public void setItem(PluginCall call) {
        String title = call.getString("title");
        getActivity().runOnUiThread(() -> {
            SelectionWebView view = webView();
            if (view != null) view.setItemTitle(title);
        });
        call.resolve();
    }

    private SelectionWebView webView() {
        WebView view = getBridge().getWebView();
        return view instanceof SelectionWebView ? (SelectionWebView) view : null;
    }
}
