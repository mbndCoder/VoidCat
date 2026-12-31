import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const versionName = String(pkg.version || '1.0.0');
const parts = versionName.split('.').map((n) => parseInt(n, 10) || 0);
const versionCode = Math.max(1, (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0));

// 1. Patch AndroidManifest.xml with required permissions for offline STT, notifications & local LLMs
const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
}
let manifest = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  'android.permission.INTERNET',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.USE_BIOMETRIC',
];
for (const perm of requiredPermissions) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`
    );
  }
}

// Allow local Ollama / LM Studio HTTP endpoints (e.g. http://192.168.x.x:11434) and VPN relays.
// Android network_security_config.xml does not support CIDR ranges for arbitrary LAN subnets.
if (!manifest.includes('android:usesCleartextTraffic')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:usesCleartextTraffic="true"'
  );
}

// Keep keyboard resizing smooth (prevent cards jumping awkwardly behind soft keyboard)
if (!manifest.includes('android:windowSoftInputMode')) {
  manifest = manifest.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"'
  );
}

// Register Android 14+ specialUse Foreground Service for active focus/rest timer keep-alive
if (!manifest.includes('AndroidForegroundService')) {
  manifest = manifest.replace(
    '</application>',
    `        <receiver
            android:name="io.capawesome.capacitorjs.plugins.foregroundservice.NotificationActionBroadcastReceiver"
            android:exported="false" />
        <service
            android:name="io.capawesome.capacitorjs.plugins.foregroundservice.AndroidForegroundService"
            android:foregroundServiceType="specialUse"
            android:stopWithTask="false"
            android:exported="false">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="User-started focus timer and active break session keep-alive" />
        </service>
        <service
            android:name=".VoidCatTimerService"
            android:foregroundServiceType="specialUse"
            android:stopWithTask="false"
            android:exported="false">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="User-started live chronometer focus and break timer notification" />
        </service>
        <receiver
            android:name=".VoidCatReminderReceiver"
            android:exported="false" />
        <receiver
            android:name=".VoidCatReminderBootReceiver"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
            </intent-filter>
        </receiver>
    </application>`
  );
}
fs.writeFileSync(manifestPath, manifest, 'utf8');

// 2. Patch android/app/build.gradle for a single clean Universal APK
//    (eliminates 3 byte-identical ABI split APKs) and env-based release signing when secrets are configured.
const gradlePath = path.join(root, 'android/app/build.gradle');
if (!fs.existsSync(gradlePath)) {
  throw new Error(`build.gradle not found at ${gradlePath}`);
}
let gradle = fs.readFileSync(gradlePath, 'utf8');

gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);

if (!gradle.includes('signingConfigs {')) {
  const signingBlock = `
    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.isEmpty()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
`;
  gradle = gradle.replace(/android\s*\{/, `android {${signingBlock}`);
}

// Wire signingConfig onto buildTypes.release (NOT signingConfigs.release!) when keystore env var exists
if (!gradle.includes('signingConfig signingConfigs.release')) {
  gradle = gradle.replace(
    /(buildTypes\s*\{\s*release\s*\{)/,
    `$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`
  );
}

fs.writeFileSync(gradlePath, gradle, 'utf8');

// 3. Copy density-matched VoidCat launcher icons generated by Tauri icon pipeline
const androidIconsSrc = path.join(root, 'src-tauri/icons/android');
const fallbackIcon = path.join(root, 'public/pwa-512x512.png');
const resDir = path.join(root, 'android/app/src/main/res');
if (fs.existsSync(androidIconsSrc)) {
  for (const entry of fs.readdirSync(androidIconsSrc)) {
    if (!entry.startsWith('mipmap-') && entry !== 'values') continue;
    const srcFolder = path.join(androidIconsSrc, entry);
    const dstFolder = path.join(resDir, entry);
    if (!fs.statSync(srcFolder).isDirectory()) continue;
    fs.mkdirSync(dstFolder, { recursive: true });
    for (const file of fs.readdirSync(srcFolder)) {
      if (file.endsWith('.png') || file.endsWith('.xml')) {
        fs.copyFileSync(path.join(srcFolder, file), path.join(dstFolder, file));
      }
    }
  }
} else if (fs.existsSync(fallbackIcon)) {
  for (const dir of fs.readdirSync(resDir)) {
    if (dir.startsWith('mipmap-')) {
      for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
        const dest = path.join(resDir, dir, name);
        if (fs.existsSync(dest)) fs.copyFileSync(fallbackIcon, dest);
      }
    }
  }
}

// 4. Add monochrome status-bar notification icon (Android OS requires monochrome white alpha for smallIcon)
//    AND copy full-color VoidCat icon as vc_notif_large.png for the expanded notification shade largeIcon.
const drawableDir = path.join(resDir, 'drawable');
fs.mkdirSync(drawableDir, { recursive: true });
const roundLargeSrc = path.join(androidIconsSrc, 'mipmap-xxxhdpi/ic_launcher_round.png');
if (fs.existsSync(roundLargeSrc)) {
  fs.copyFileSync(roundLargeSrc, path.join(drawableDir, 'vc_notif_large.png'));
} else if (fs.existsSync(fallbackIcon)) {
  fs.copyFileSync(fallbackIcon, path.join(drawableDir, 'vc_notif_large.png'));
}

// 5. Inject true sticky-immersive fullscreen JavascriptInterface into MainActivity.java
//    so Stealth/Calm Focus Mode hides BOTH Android status bar and bottom navigation bar.
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findMainActivity(full);
      if (hit) return hit;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(path.join(root, 'android/app/src/main/java'));
if (mainActivityPath) {
  let java = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = java.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  const pkgName = pkgMatch ? pkgMatch[1] : 'app.voidcat.client';
  const timerServicePath = path.join(path.dirname(mainActivityPath), 'VoidCatTimerService.java');

  // Native Android Chronometer ForegroundService:
  // Ticks MM:SS directly in SystemUI with honey-amber accent (#E59A46) even when WebView JS is frozen,
  // AND persists state in SharedPreferences + restarts cleanly on task swipe / reboot.
  const timerServiceJava = `package ${pkgName};

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;

public class VoidCatTimerService extends Service {
    public static final String ACTION_START = "voidcat.timer.START";
    public static final String ACTION_STOP = "voidcat.timer.STOP";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_LABEL = "label";
    public static final String EXTRA_ANCHOR_MS = "anchor_ms";
    public static final String EXTRA_COUNTDOWN = "countdown";

    private static final String PREFS = "voidcat_timer_prefs";
    private static final String CHANNEL_ID = "voidcat_live_timer_v1";
    private static final int NOTIF_ID = 7801;
    private static final int RESTART_REQ = 7802;
    private static final int AMBER_COLOR = 0xFFE59A46;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager mgr = getSystemService(NotificationManager.class);
            if (mgr != null && mgr.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "VoidCat Active Timer",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Live ticking focus and break timer notification");
                ch.setShowBadge(false);
                ch.enableVibration(false);
                ch.setSound(null, null);
                mgr.createNotificationChannel(ch);
            }
        }
    }

    public static void restoreIfRunning(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("running", false)) return;
        Intent restart = new Intent(ctx, VoidCatTimerService.class);
        restart.setAction(ACTION_START);
        restart.putExtra(EXTRA_TITLE, prefs.getString("title", "VoidCat"));
        restart.putExtra(EXTRA_LABEL, prefs.getString("label", ""));
        restart.putExtra(EXTRA_ANCHOR_MS, prefs.getLong("anchor_ms", System.currentTimeMillis()));
        restart.putExtra(EXTRA_COUNTDOWN, prefs.getBoolean("countdown", false));
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(restart);
            } else {
                ctx.startService(restart);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            prefs.edit().putBoolean("running", false).apply();
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                Intent ri = new Intent(this, VoidCatTimerService.class);
                ri.setAction(ACTION_START);
                int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
                PendingIntent pi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? PendingIntent.getForegroundService(this, RESTART_REQ, ri, piFlags)
                    : PendingIntent.getService(this, RESTART_REQ, ri, piFlags);
                am.cancel(pi);
            }
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        String title;
        String label;
        long anchorMs;
        boolean isCountdown;
        if (intent != null && ACTION_START.equals(intent.getAction())) {
            title = intent.getStringExtra(EXTRA_TITLE);
            label = intent.getStringExtra(EXTRA_LABEL);
            anchorMs = intent.getLongExtra(EXTRA_ANCHOR_MS, System.currentTimeMillis());
            isCountdown = intent.getBooleanExtra(EXTRA_COUNTDOWN, false);
            prefs.edit()
                .putBoolean("running", true)
                .putString("title", title != null ? title : "VoidCat")
                .putString("label", label != null ? label : "")
                .putLong("anchor_ms", anchorMs)
                .putBoolean("countdown", isCountdown)
                .apply();
        } else {
            if (!prefs.getBoolean("running", false)) {
                stopSelf();
                return START_NOT_STICKY;
            }
            title = prefs.getString("title", "VoidCat");
            label = prefs.getString("label", "");
            anchorMs = prefs.getLong("anchor_ms", System.currentTimeMillis());
            isCountdown = prefs.getBoolean("countdown", false);
        }

        ensureChannel();

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Bitmap largeIcon = BitmapFactory.decodeResource(getResources(), R.drawable.vc_notif_large);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_voidcat)
            .setContentTitle(title != null && !title.isEmpty() ? title : "VoidCat")
            .setContentText(label != null ? label : "")
            .setWhen(anchorMs)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(isCountdown)
            .setColor(AMBER_COLOR)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent);

        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }

        Notification notif = builder.build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notif);
        }
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (prefs.getBoolean("running", false)) {
            Intent restart = new Intent(getApplicationContext(), VoidCatTimerService.class);
            restart.setAction(ACTION_START);
            restart.putExtra(EXTRA_TITLE, prefs.getString("title", "VoidCat"));
            restart.putExtra(EXTRA_LABEL, prefs.getString("label", ""));
            restart.putExtra(EXTRA_ANCHOR_MS, prefs.getLong("anchor_ms", System.currentTimeMillis()));
            restart.putExtra(EXTRA_COUNTDOWN, prefs.getBoolean("countdown", false));
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? PendingIntent.getForegroundService(getApplicationContext(), RESTART_REQ, restart, piFlags)
                : PendingIntent.getService(getApplicationContext(), RESTART_REQ, restart, piFlags);
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                try {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 1000L, pi);
                } catch (Exception ignored) {
                }
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("running", false)) {
            stopForeground(true);
        }
        super.onDestroy();
    }
}
`;
  fs.writeFileSync(timerServicePath, timerServiceJava, 'utf8');

  // Native Android exact/doze-safe AlarmManager reminder receiver (works even when app is completely closed)
  const reminderReceiverPath = path.join(path.dirname(mainActivityPath), 'VoidCatReminderReceiver.java');
  const reminderReceiverJava = `package ${pkgName};

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;

public class VoidCatReminderReceiver extends BroadcastReceiver {
    private static final String PREFS = "voidcat_reminders_prefs";
    private static final String CHANNEL_ID = "voidcat_reminders_v3";
    private static final int AMBER_COLOR = 0xFFE59A46;

    private static int requestCodeForId(String id) {
        int h = 0x811c9dc5;
        String safe = id != null ? id : "default";
        for (int i = 0; i < safe.length(); i++) {
            h ^= safe.charAt(i);
            h *= 16777619;
        }
        return 12000 + ((h & 0x7fffffff) % 80000);
    }

    private static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager mgr = ctx.getSystemService(NotificationManager.class);
            if (mgr == null) return;
            try {
                mgr.deleteNotificationChannel("voidcat_reminders_v2");
            } catch (Exception ignored) {
            }
            if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "VoidCat Reminders",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Gentle break-end, timer, and scheduled reminder alerts");
                ch.enableVibration(false);
                Uri soundUri = Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/voidcat_gentle");
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build();
                ch.setSound(soundUri, attrs);
                mgr.createNotificationChannel(ch);
            }
        }
    }

    private static void postNotification(Context ctx, String id, String title, String body) {
        ensureChannel(ctx);
        NotificationManager mgr = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (mgr == null) return;

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentIntent = PendingIntent.getActivity(ctx, requestCodeForId(id), openIntent, piFlags);

        Bitmap largeIcon = BitmapFactory.decodeResource(ctx.getResources(), R.drawable.vc_notif_large);
        Uri soundUri = Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/voidcat_gentle");

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_voidcat)
            .setContentTitle(title != null && !title.isEmpty() ? title : "VoidCat")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setColor(AMBER_COLOR)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(soundUri)
            .setContentIntent(contentIntent);

        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }
        mgr.notify(requestCodeForId(id), builder.build());
    }

    private static void setAlarmInternal(Context ctx, String id, long triggerAtMs, String title, String body) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(ctx, VoidCatReminderReceiver.class);
        intent.putExtra("id", id);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, requestCodeForId(id), intent, piFlags);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException se) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        }
    }

    public static boolean scheduleAlarm(Context ctx, String id, long triggerAtMs, String title, String body) {
        if (id == null || id.isEmpty() || triggerAtMs <= System.currentTimeMillis()) return false;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject obj = new JSONObject();
            obj.put("triggerAtMs", triggerAtMs);
            obj.put("title", title != null ? title : "VoidCat");
            obj.put("body", body != null ? body : "");
            prefs.edit().putString(id, obj.toString()).apply();
        } catch (Exception ignored) {
        }
        setAlarmInternal(ctx, id, triggerAtMs, title, body);
        return true;
    }

    public static void cancelAlarm(Context ctx, String id) {
        if (id == null || id.isEmpty()) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().remove(id).apply();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            Intent intent = new Intent(ctx, VoidCatReminderReceiver.class);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, requestCodeForId(id), intent, piFlags);
            am.cancel(pi);
        }
    }

    public static void rescheduleAll(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        for (String key : prefs.getAll().keySet()) {
            String raw = prefs.getString(key, null);
            if (raw == null) continue;
            try {
                JSONObject obj = new JSONObject(raw);
                long triggerAtMs = obj.optLong("triggerAtMs", 0L);
                String title = obj.optString("title", "VoidCat");
                String body = obj.optString("body", "");
                if (triggerAtMs <= now) {
                    prefs.edit().remove(key).apply();
                    postNotification(ctx, key, title, body);
                } else {
                    setAlarmInternal(ctx, key, triggerAtMs, title, body);
                }
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String id = intent.getStringExtra("id");
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        if (id != null && !id.isEmpty()) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(id).apply();
        }
        postNotification(ctx, id, title, body);
    }
}
`;
  fs.writeFileSync(reminderReceiverPath, reminderReceiverJava, 'utf8');

  const bootReceiverPath = path.join(path.dirname(mainActivityPath), 'VoidCatReminderBootReceiver.java');
  const bootReceiverJava = `package ${pkgName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class VoidCatReminderBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        VoidCatReminderReceiver.rescheduleAll(ctx);
        VoidCatTimerService.restoreIfRunning(ctx);
    }
}
`;
  fs.writeFileSync(bootReceiverPath, bootReceiverJava, 'utf8');

  if (!java.includes('VoidCatFullscreen') || !java.includes('VoidCatTimer') || !java.includes('VoidCatFileSave') || !java.includes('VoidCatReminders')) {
    const neededImports = [
      'import android.Manifest;',
      'import android.app.Activity;',
      'import android.content.Intent;',
      'import android.content.pm.PackageManager;',
      'import android.net.Uri;',
      'import android.os.Build;',
      'import android.os.Bundle;',
      'import android.webkit.JavascriptInterface;',
      'import androidx.core.app.ActivityCompat;',
      'import androidx.core.content.ContextCompat;',
      'import androidx.core.view.WindowCompat;',
      'import androidx.core.view.WindowInsetsCompat;',
      'import androidx.core.view.WindowInsetsControllerCompat;',
      'import java.io.File;',
      'import java.io.FileInputStream;',
      'import java.io.FileOutputStream;',
      'import java.io.OutputStream;',
      'import java.nio.charset.StandardCharsets;',
    ].filter((imp) => !java.includes(imp));

    if (neededImports.length > 0) {
      java = java.replace(
        /import com\.getcapacitor\.BridgeActivity;/,
        `${neededImports.join('\n')}\nimport com.getcapacitor.BridgeActivity;`
      );
    }

    if (!java.includes('private String pendingSaveJsonContent')) {
      java = java.replace(
        /public class MainActivity extends BridgeActivity\s*\{/,
        `public class MainActivity extends BridgeActivity {
    private static final int REQ_SAVE_JSON = 9142;
    private static final String PENDING_BACKUP_FILE = "voidcat_pending_backup.json";
    private String pendingSaveJsonContent = null;
`
      );
    }

    const bridgesRegisterSnippet = `        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void setFullscreen(final boolean enabled) {
                    runOnUiThread(() -> {
                        WindowInsetsControllerCompat controller =
                            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                        if (controller == null) return;
                        controller.setSystemBarsBehavior(
                            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        );
                        if (enabled) {
                            controller.hide(WindowInsetsCompat.Type.systemBars());
                        } else {
                            controller.show(WindowInsetsCompat.Type.systemBars());
                        }
                    });
                }
            }, "VoidCatFullscreen");
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void start(final String title, final String label, final double anchorMs, final boolean isCountdown) {
                    try {
                        Intent intent = new Intent(MainActivity.this, VoidCatTimerService.class);
                        intent.setAction(VoidCatTimerService.ACTION_START);
                        intent.putExtra(VoidCatTimerService.EXTRA_TITLE, title);
                        intent.putExtra(VoidCatTimerService.EXTRA_LABEL, label);
                        intent.putExtra(VoidCatTimerService.EXTRA_ANCHOR_MS, (long) anchorMs);
                        intent.putExtra(VoidCatTimerService.EXTRA_COUNTDOWN, isCountdown);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(intent);
                        } else {
                            startService(intent);
                        }
                    } catch (Exception ignored) {
                    }
                }

                @JavascriptInterface
                public void stop() {
                    try {
                        Intent intent = new Intent(MainActivity.this, VoidCatTimerService.class);
                        intent.setAction(VoidCatTimerService.ACTION_STOP);
                        startService(intent);
                    } catch (Exception ignored) {
                    }
                }
            }, "VoidCatTimer");
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void saveJson(final String fileName, final String content) {
                    runOnUiThread(() -> {
                        try {
                            String safeContent = content != null ? content : "";
                            pendingSaveJsonContent = safeContent;
                            try {
                                File cacheFile = new File(getCacheDir(), PENDING_BACKUP_FILE);
                                FileOutputStream fos = new FileOutputStream(cacheFile);
                                fos.write(safeContent.getBytes(StandardCharsets.UTF_8));
                                fos.flush();
                                fos.close();
                            } catch (Exception ignored) {
                            }
                            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType("application/json");
                            intent.putExtra(Intent.EXTRA_TITLE, fileName != null && !fileName.isEmpty() ? fileName : "voidcat_backup.json");
                            startActivityForResult(intent, REQ_SAVE_JSON);
                        } catch (Exception e) {
                            pendingSaveJsonContent = null;
                            notifySaveJsonResult("error");
                        }
                    });
                }
            }, "VoidCatFileSave");
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void open(final String url) {
                    runOnUiThread(() -> {
                        try {
                            if (url == null || url.isEmpty()) return;
                            if (!url.startsWith("https://") && !url.startsWith("http://")) return;
                            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(intent);
                        } catch (Exception ignored) {
                        }
                    });
                }
            }, "VoidCatExternalLink");
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public boolean schedule(final String id, final double triggerAtMs, final String title, final String body) {
                    return VoidCatReminderReceiver.scheduleAlarm(
                        MainActivity.this.getApplicationContext(),
                        id,
                        (long) triggerAtMs,
                        title,
                        body
                    );
                }

                @JavascriptInterface
                public void cancel(final String id) {
                    VoidCatReminderReceiver.cancelAlarm(
                        MainActivity.this.getApplicationContext(),
                        id
                    );
                }

                @JavascriptInterface
                public void requestPermissionIfNeeded() {
                    runOnUiThread(() -> {
                        if (Build.VERSION.SDK_INT >= 33) {
                            if (ContextCompat.checkSelfPermission(
                                    MainActivity.this,
                                    Manifest.permission.POST_NOTIFICATIONS
                                ) != PackageManager.PERMISSION_GRANTED) {
                                ActivityCompat.requestPermissions(
                                    MainActivity.this,
                                    new String[]{ Manifest.permission.POST_NOTIFICATIONS },
                                    9143
                                );
                            }
                        }
                    });
                }
            }, "VoidCatReminders");
        }`;

    if (/void\s+onCreate\s*\(\s*Bundle\b/.test(java) && /super\.onCreate\([^)]*\);/.test(java)) {
      java = java.replace(
        /(super\.onCreate\([^)]*\);)/,
        `$1\n${bridgesRegisterSnippet}`
      );
    } else {
      java = java.replace(
        /public class MainActivity extends BridgeActivity\s*\{([\s\S]*?pendingSaveJsonContent = null;\n)/,
        `public class MainActivity extends BridgeActivity {$1
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
${bridgesRegisterSnippet}
    }
`
      );
    }

    if (!java.includes('private void notifySaveJsonResult(')) {
      const saveResultSnippet = `
    private void notifySaveJsonResult(final String status) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        final String safe = status != null ? status : "error";
        runOnUiThread(() -> this.bridge.getWebView().evaluateJavascript(
            "window.__voidcatSaveJsonCallback && window.__voidcatSaveJsonCallback('" + safe + "');",
            null
        ));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_SAVE_JSON) return;
        String payload = pendingSaveJsonContent;
        pendingSaveJsonContent = null;
        File cacheFile = new File(getCacheDir(), PENDING_BACKUP_FILE);
        if (payload == null && cacheFile.exists()) {
            try {
                FileInputStream fis = new FileInputStream(cacheFile);
                byte[] buf = new byte[(int) Math.min(cacheFile.length(), 16 * 1024 * 1024)];
                int readTotal = 0;
                while (readTotal < buf.length) {
                    int n = fis.read(buf, readTotal, buf.length - readTotal);
                    if (n <= 0) break;
                    readTotal += n;
                }
                fis.close();
                payload = new String(buf, 0, readTotal, StandardCharsets.UTF_8);
            } catch (Exception ignored) {
            }
        }
        try {
            if (cacheFile.exists()) cacheFile.delete();
        } catch (Exception ignored) {
        }
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null || payload == null) {
            notifySaveJsonResult("cancelled");
            return;
        }
        try {
            Uri uri = data.getData();
            OutputStream out = getContentResolver().openOutputStream(uri);
            if (out == null) {
                notifySaveJsonResult("error");
                return;
            }
            out.write(payload.getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.close();
            notifySaveJsonResult("saved");
        } catch (Exception e) {
            notifySaveJsonResult("error");
        }
    }
`;
      const lastBraceIdx = java.lastIndexOf('}');
      if (lastBraceIdx !== -1) {
        java = java.slice(0, lastBraceIdx) + saveResultSnippet + '}\n';
      }
    }

    fs.writeFileSync(mainActivityPath, java, 'utf8');
  }
}

// 6. Ensure FileProvider exposes cache-path for native JSON backup sharing (@capacitor/share)
const xmlDir = path.join(resDir, 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
const filePathsXmlPath = path.join(xmlDir, 'file_paths.xml');
if (!fs.existsSync(filePathsXmlPath)) {
  fs.writeFileSync(
    filePathsXmlPath,
    `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
</paths>
`,
    'utf8'
  );
} else {
  let xml = fs.readFileSync(filePathsXmlPath, 'utf8');
  if (!xml.includes('<cache-path')) {
    xml = xml.replace('</paths>', '    <cache-path name="shared_cache_files" path="." />\n</paths>');
    fs.writeFileSync(filePathsXmlPath, xml, 'utf8');
  }
}

const notifIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <!-- Clean monochrome VoidCat silhouette: pointed ears, rounded cheeks, calm half-lidded eyes -->
    <path
        android:fillColor="#FFFFFFFF"
        android:fillType="evenOdd"
        android:pathData="M3.5,3.5 L8.6,6.8 C9.7,6.3 10.8,6.0 12.0,6.0 C13.2,6.0 14.3,6.3 15.4,6.8 L20.5,3.5 C20.8,3.3 21.1,3.5 21.0,3.9 L19.8,11.8 C19.5,16.5 16.2,20.2 12.0,20.2 C7.8,20.2 4.5,16.5 4.2,11.8 L3.0,3.9 C2.9,3.5 3.2,3.3 3.5,3.5 Z M7.0,11.2 L10.6,11.2 C10.6,12.5 9.8,13.4 8.8,13.4 C7.8,13.4 7.0,12.5 7.0,11.2 Z M13.4,11.2 L17.0,11.2 C17.0,12.5 16.2,13.4 15.2,13.4 C14.2,13.4 13.4,12.5 13.4,11.2 Z" />
</vector>
`;
fs.writeFileSync(path.join(drawableDir, 'ic_stat_voidcat.xml'), notifIconXml, 'utf8');

// 7. Bundle a calm, warm synthesized bell chime (voidcat_gentle.wav) in res/raw/
// so Android notification channel voidcat_reminders_v3 plays a soft tone instead of the harsh system default.
const rawDir = path.join(resDir, 'raw');
fs.mkdirSync(rawDir, { recursive: true });
const sampleRate = 22050;
const durSec = 0.62;
const numSamples = Math.floor(sampleRate * durSec);
const pcm = Buffer.alloc(numSamples * 2);
for (let i = 0; i < numSamples; i++) {
  const t = i / sampleRate;
  const note1 = t < 0.36 ? Math.sin(2 * Math.PI * 523.25 * t) * Math.min(1, t / 0.02) * Math.exp(-t * 8.5) : 0;
  const t2 = t - 0.14;
  const note2 = t2 >= 0 ? Math.sin(2 * Math.PI * 659.25 * t2) * Math.min(1, t2 / 0.025) * Math.exp(-t2 * 6.5) : 0;
  const val = Math.max(-1, Math.min(1, (note1 * 0.32 + note2 * 0.28)));
  pcm.writeInt16LE(Math.round(val * 32767), i * 2);
}
const wavHeader = Buffer.alloc(44);
wavHeader.write('RIFF', 0);
wavHeader.writeUInt32LE(36 + pcm.length, 4);
wavHeader.write('WAVE', 8);
wavHeader.write('fmt ', 12);
wavHeader.writeUInt32LE(16, 16);
wavHeader.writeUInt16LE(1, 20);
wavHeader.writeUInt16LE(1, 22);
wavHeader.writeUInt32LE(sampleRate, 24);
wavHeader.writeUInt32LE(sampleRate * 2, 28);
wavHeader.writeUInt16LE(2, 32);
wavHeader.writeUInt16LE(16, 34);
wavHeader.write('data', 36);
wavHeader.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(path.join(rawDir, 'voidcat_gentle.wav'), Buffer.concat([wavHeader, pcm]));

console.log(`Patched Android project: versionName=${versionName}, versionCode=${versionCode}, single universal APK + largeIcon + voidcat_gentle.wav + VoidCatFullscreen`);
