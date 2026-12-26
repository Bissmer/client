package org.redtf.app;

import android.content.Context;
import android.graphics.Rect;
import android.util.AttributeSet;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/** WebView, который добавляет один свой пункт в системное меню выделения текста. Пунктом управляет SelectionMenuPlugin. */
public class SelectionWebView extends CapacitorWebView {

    private String itemTitle;
    private Runnable onItemClick;
    private ActionMode mode;

    public SelectionWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    void setOnItemClick(Runnable listener) {
        onItemClick = listener;
    }

    /** Без названия пункта нет. Меню уже открыто — обновляется на месте: страница узнаёт о выделении одновременно с ним. */
    void setItemTitle(String title) {
        itemTitle = title;
        if (mode != null) mode.invalidate();
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        if (type != ActionMode.TYPE_FLOATING) return super.startActionMode(callback, type);
        return super.startActionMode(new ItemCallback(callback), type);
    }

    private class ItemCallback extends ActionMode.Callback2 {

        private final ActionMode.Callback base;

        ItemCallback(ActionMode.Callback base) {
            this.base = base;
        }

        @Override
        public boolean onCreateActionMode(ActionMode actionMode, Menu menu) {
            if (!base.onCreateActionMode(actionMode, menu)) return false;
            mode = actionMode;
            updateItem(menu);
            return true;
        }

        @Override
        public boolean onPrepareActionMode(ActionMode actionMode, Menu menu) {
            // WebView собирает здесь свои пункты заново и чужие может убрать
            boolean changed = base.onPrepareActionMode(actionMode, menu);
            return updateItem(menu) || changed;
        }

        @Override
        public boolean onActionItemClicked(ActionMode actionMode, MenuItem item) {
            if (item.getItemId() != R.id.selection_menu_item) return base.onActionItemClicked(actionMode, item);
            // Меню не закрываем: вместе с ним WebView снял бы выделение раньше, чем страница его прочтёт
            if (onItemClick != null) onItemClick.run();
            return true;
        }

        @Override
        public void onDestroyActionMode(ActionMode actionMode) {
            if (mode == actionMode) mode = null;
            base.onDestroyActionMode(actionMode);
        }

        @Override
        public void onGetContentRect(ActionMode actionMode, View view, Rect outRect) {
            if (base instanceof ActionMode.Callback2) ((ActionMode.Callback2) base).onGetContentRect(actionMode, view, outRect);
            else super.onGetContentRect(actionMode, view, outRect);
        }

        private boolean updateItem(Menu menu) {
            MenuItem present = menu.findItem(R.id.selection_menu_item);
            if (itemTitle == null) {
                if (present == null) return false;
                menu.removeItem(R.id.selection_menu_item);
                return true;
            }
            if (present != null && itemTitle.contentEquals(present.getTitle())) return false;
            menu.removeItem(R.id.selection_menu_item);
            // Без SHOW_AS_ACTION_IF_ROOM пункт ушёл бы под «⋮»
            menu.add(Menu.NONE, R.id.selection_menu_item, copyOrder(menu), itemTitle).setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM);
            return true;
        }

        /** Порядок «Копировать»: пункт с тем же порядком встаёт сразу за ним. Id у WebView свой, поэтому ищем и по названию. */
        private int copyOrder(Menu menu) {
            String copy = getContext().getString(android.R.string.copy);
            for (int i = 0; i < menu.size(); i++) {
                MenuItem item = menu.getItem(i);
                if (item.getItemId() == android.R.id.copy || copy.contentEquals(String.valueOf(item.getTitle()))) return item.getOrder();
            }
            return Menu.NONE;
        }
    }
}
