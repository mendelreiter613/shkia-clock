package com.shkiatrusher.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.UserManager;

import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationRestoreReceiver;
import com.capacitorjs.plugins.localnotifications.LocalNotificationSchedule;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;

import java.util.ArrayList;
import java.util.Date;

/**
 * Sets the reminders again after the phone restarts, which clears them.
 *
 * The plugin's own receiver also shows every reminder missed while the phone was
 * off. After Shabbos that would say shkia is "15 minutes from now" hours late,
 * so drop the missed ones first and let the plugin do the rest.
 */
public class ReminderRestoreReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        // Before the first unlock the saved reminders can't be read yet.
        UserManager users = context.getSystemService(UserManager.class);
        if (users == null || !users.isUserUnlocked()) return;

        NotificationStorage storage = new NotificationStorage(context);
        Date now = new Date();
        for (String id : new ArrayList<>(storage.getSavedNotificationIds())) {
            LocalNotification reminder = storage.getSavedNotification(id);
            LocalNotificationSchedule schedule = reminder == null ? null : reminder.getSchedule();
            Date at = schedule == null ? null : schedule.getAt();
            if (at != null && at.before(now)) storage.deleteNotification(id);
        }

        new LocalNotificationRestoreReceiver().onReceive(context, intent);
    }
}
