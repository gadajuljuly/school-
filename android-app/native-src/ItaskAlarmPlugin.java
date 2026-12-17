package com.gadajuljuly.itask;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.ShortcutManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONArray;

// Bridge for tasks.html. Alarms (syncNativeTaskAlarms there): the page sends
// the full set of active per-task reminders and this replaces whatever was
// scheduled before, so the native side never needs to know about tasks.
// Widget (syncNativeWidget): the page sends the open-tasks list for the
// home-screen widget. Launch view: tapping the widget starts the app with
// EXTRA_VIEW ("task|sheetId|date|taskId"), which the page picks up to open
// that project/task; text shared into ITASK from another app (Android's
// share sheet - a WhatsApp message...) arrives as view "share" plus the text,
// and the page opens it as a new task.
@CapacitorPlugin(name = "ItaskAlarm")
public class ItaskAlarmPlugin extends Plugin {
    static final String EXTRA_VIEW = "itask_view";
    static final String ACTION_OPEN_TASK = "com.gadajuljuly.itask.OPEN_TASK";
    // the "המשימות שלי" shortcut versions 13-14 added (that screen is gone)
    private static final String OLD_SHORTCUT_ID = "my_tasks";

    private String pendingLaunchView = null;
    private String pendingSharedText = null;
    // files shared in (photos, PDFs... from WhatsApp, the gallery): copied
    // into the app's cache, handed to the page as {name, type, size, path}
    private JSArray pendingSharedFiles = null;

    // Opens the app on a project ("task|sheetId||") or a task
    // ("task|sheetId|date|taskId"); null just opens the app.
    static Intent openAppIntent(android.content.Context c, String view) {
        Intent i = new Intent(c, MainActivity.class)
                .setAction(ACTION_OPEN_TASK)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (view != null) i.putExtra(EXTRA_VIEW, view);
        return i;
    }

    @Override
    public void load() {
        if (getActivity() != null) takeViewFromIntent(getActivity().getIntent());
        ShortcutManagerCompat.removeDynamicShortcuts(getContext(), Collections.singletonList(OLD_SHORTCUT_ID));
        ItaskFloatReceiver.schedule(getContext());
        ItaskBubbleService.sync(getContext());
        setUpFloatingWindow();
    }

    // The floating notebook (version 39): the window turns see-through, so
    // the page's margins and the system bars show whatever is under the app
    // (the home screen) and the page draws only the notebook, with its
    // shadow. Android 11+ (Activity.setTranslucent); older phones keep the
    // opaque window. The page asks windowMode() and styles itself by it.
    private boolean floatingWindow = false;

    private void setUpFloatingWindow() {
        final Activity a = getActivity();
        if (a == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        a.runOnUiThread(() -> {
            Window w = a.getWindow();
            try {
                w.setFormat(PixelFormat.TRANSLUCENT);
                w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                w.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
                floatingWindow = a.setTranslucent(true);
            } catch (Exception e) {
                floatingWindow = false;
            }
            if (!floatingWindow) {
                w.setFormat(PixelFormat.OPAQUE);
                w.setBackgroundDrawable(new ColorDrawable(Color.WHITE));
                return;
            }
            clearWindowBackgrounds();
            // the edge-to-edge plugin paints the bars' color on the WebView's
            // parent when it loads - clear it again after it
            View web = getBridge().getWebView();
            web.postDelayed(this::clearWindowBackgrounds, 400);
            web.postDelayed(this::clearWindowBackgrounds, 1500);
        });
    }

    private void clearWindowBackgrounds() {
        View v = getBridge().getWebView();
        v.setBackgroundColor(Color.TRANSPARENT);
        android.view.ViewParent p = v.getParent();
        while (p instanceof ViewGroup) {
            ((ViewGroup) p).setBackgroundColor(Color.TRANSPARENT);
            p = p.getParent();
        }
    }

    @PluginMethod
    public void windowMode(PluginCall call) {
        JSObject r = new JSObject();
        r.put("floating", floatingWindow);
        call.resolve(r);
    }

    // the assistant bubble hides while ITASK itself is on screen
    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        ItaskBubbleService.appVisible(getContext(), true);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        ItaskBubbleService.appVisible(getContext(), false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (takeViewFromIntent(intent)) {
            JSObject event = new JSObject();
            event.put("view", pendingLaunchView);
            if (pendingSharedText != null) event.put("text", pendingSharedText);
            if (pendingSharedFiles != null) event.put("files", pendingSharedFiles);
            notifyListeners("launchView", event);
        }
    }

    private boolean takeViewFromIntent(Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            JSArray files = copySharedFiles(intent);
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (files.length() > 0 || text != null) {
                pendingLaunchView = "share";
                pendingSharedText = text;
                pendingSharedFiles = files.length() > 0 ? files : null;
                // so a later reload doesn't offer the same again
                intent.setAction(Intent.ACTION_MAIN);
                intent.removeExtra(Intent.EXTRA_TEXT);
                intent.removeExtra(Intent.EXTRA_STREAM);
                return true;
            }
        }
        if (intent == null || intent.getStringExtra(EXTRA_VIEW) == null) return false;
        pendingSharedText = null;
        pendingSharedFiles = null;
        pendingLaunchView = intent.getStringExtra(EXTRA_VIEW);
        intent.removeExtra(EXTRA_VIEW); // so a later reload doesn't reopen it
        return true;
    }

    @PluginMethod
    public void takeLaunchView(PluginCall call) {
        JSObject result = new JSObject();
        result.put("view", pendingLaunchView);
        if (pendingSharedText != null) result.put("text", pendingSharedText);
        if (pendingSharedFiles != null) result.put("files", pendingSharedFiles);
        pendingLaunchView = null;
        pendingSharedText = null;
        pendingSharedFiles = null;
        call.resolve(result);
    }

    private File sharedInDir() {
        return new File(getContext().getCacheDir(), "shared-in");
    }

    @SuppressWarnings("deprecation")
    private JSArray copySharedFiles(Intent intent) {
        JSArray out = new JSArray();
        ArrayList<Uri> uris = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) uris.addAll(list);
            } else {
                Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (one != null) uris.add(one);
            }
        } catch (Exception e) {
            return out;
        }
        if (uris.isEmpty()) return out;
        File dir = sharedInDir();
        // the last share's copies are no longer needed
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        dir.mkdirs();
        int n = 0;
        for (Uri uri : uris) {
            if (uri == null) continue;
            String name = null;
            long size = -1;
            try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int si = c.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0) name = c.getString(ni);
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
                }
            } catch (Exception ignored) {
            }
            String type = getContext().getContentResolver().getType(uri);
            if (type == null) type = intent.getType();
            if (name == null || name.trim().isEmpty()) name = uri.getLastPathSegment();
            if (name == null || name.trim().isEmpty()) name = "file";
            name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            File target = new File(dir, (n++) + "-" + name);
            try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                 OutputStream os = new FileOutputStream(target)) {
                if (in == null) continue;
                byte[] buf = new byte[65536];
                int r;
                long total = 0;
                while ((r = in.read(buf)) > 0) { os.write(buf, 0, r); total += r; }
                size = total;
            } catch (Exception e) {
                target.delete();
                continue;
            }
            JSObject f = new JSObject();
            f.put("name", name);
            f.put("type", type == null || type.contains("*") ? "" : type);
            f.put("size", size);
            f.put("path", target.getAbsolutePath());
            out.put(f);
        }
        return out;
    }

    // Android's own print screen (printer, paper size, copies...) for a PDF the
    // page made (13-meeting-reports-pdf.js / 14l-print-tasks.js) and wrote into
    // the app's cache. Version 32+ (features.printPdf).
    @PluginMethod
    public void printPdf(PluginCall call) {
        String path = call.getString("path", "");
        final String name = call.getString("name", "ITASK");
        final File file;
        try {
            String p = path.startsWith("file:") ? Uri.parse(path).getPath() : path;
            file = new File(p == null ? "" : p).getCanonicalFile();
            if (!file.getPath().startsWith(getContext().getCacheDir().getCanonicalPath() + File.separator) || !file.isFile()) {
                call.reject("not a file of the app");
                return;
            }
        } catch (Exception e) {
            call.reject("bad path");
            return;
        }
        if (getActivity() == null) { call.reject("no activity"); return; }
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    PrintManager pm = (PrintManager) getActivity().getSystemService(android.content.Context.PRINT_SERVICE);
                    pm.print(name, new PrintDocumentAdapter() {
                        @Override
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes, CancellationSignal cancellationSignal,
                                             LayoutResultCallback callback, Bundle extras) {
                            if (cancellationSignal.isCanceled()) { callback.onLayoutCancelled(); return; }
                            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name)
                                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build();
                            callback.onLayoutFinished(info, true);
                        }
                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellationSignal,
                                            WriteResultCallback callback) {
                            try (InputStream in = new FileInputStream(file);
                                 OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                                byte[] buf = new byte[65536];
                                int r;
                                while ((r = in.read(buf)) > 0) {
                                    if (cancellationSignal.isCanceled()) { callback.onWriteCancelled(); return; }
                                    out.write(buf, 0, r);
                                }
                                callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
                            } catch (Exception e) {
                                callback.onWriteFailed(e.toString());
                            }
                        }
                    }, null);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("print failed");
                }
            }
        });
    }

    // a shared file's bytes, for the page (base64) - only the copies above
    @PluginMethod
    public void readSharedFile(PluginCall call) {
        String path = call.getString("path");
        try {
            File f = new File(path == null ? "" : path).getCanonicalFile();
            if (!f.getPath().startsWith(sharedInDir().getCanonicalPath() + File.separator) || !f.isFile()) {
                call.reject("not a shared file");
                return;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (InputStream in = new FileInputStream(f)) {
                byte[] buf = new byte[65536];
                int r;
                while ((r = in.read(buf)) > 0) bos.write(buf, 0, r);
            }
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("read failed");
        }
    }

    // What this build of the app can do, for the page to check before
    // relying on it (version 22+: quiet work-plan notices; 23+: the
    // home-screen bar; 25+: the floating task).
    @PluginMethod
    public void features(PluginCall call) {
        JSObject result = new JSObject();
        result.put("quietAlarms", true);
        result.put("assistantWidget", true);
        result.put("floatingTask", true);
        result.put("assistantBubble", true);
        result.put("shareFiles", true);
        result.put("printPdf", true);
        result.put("arMeasure", true);
        call.resolve(result);
    }

    // The camera tape (version 33): ItaskMeasureActivity, ARCore. Resolves
    // { lines: ["קו 1: 2.35 מ'", ...] }, or { unsupported: true } on a phone
    // without ARCore, or { lines: [] } when closed without measuring.
    @PluginMethod
    public void measureAR(PluginCall call) {
        try {
            com.google.ar.core.ArCoreApk.Availability a = com.google.ar.core.ArCoreApk.getInstance().checkAvailability(getContext());
            if (a != null && a.isUnsupported()) {
                JSObject r = new JSObject();
                r.put("unsupported", true);
                call.resolve(r);
                return;
            }
        } catch (Throwable t) {
            JSObject r = new JSObject();
            r.put("unsupported", true);
            call.resolve(r);
            return;
        }
        Intent intent = new Intent(getContext(), ItaskMeasureActivity.class);
        intent.putExtra("lang", call.getString("lang", "he"));
        startActivityForResult(call, intent, "measureARResult");
    }

    @ActivityCallback
    private void measureARResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        JSArray lines = new JSArray();
        Intent data = result.getData();
        if (data != null && data.getBooleanExtra("unsupported", false)) {
            r.put("unsupported", true);
        } else if (data != null) {
            ArrayList<String> got = data.getStringArrayListExtra(ItaskMeasureActivity.EXTRA_LINES);
            if (got != null) for (String l : got) lines.put(l);
        }
        r.put("lines", lines);
        call.resolve(r);
    }

    // The floating task (ItaskFloatReceiver): on / off, and whether Android
    // lets it show over other apps; openFloatSettings opens that permission.
    @PluginMethod
    public void floatStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("on", ItaskFloatReceiver.isOn(getContext()));
        result.put("canDraw", ItaskFloatReceiver.canDraw(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void setFloatOn(PluginCall call) {
        ItaskFloatReceiver.setOn(getContext(), Boolean.TRUE.equals(call.getBoolean("on", true)));
        call.resolve();
    }

    // The assistant bubble (ItaskBubbleService): on / off; the same
    // "display over other apps" permission as the floating task.
    @PluginMethod
    public void bubbleStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("on", ItaskBubbleService.isOn(getContext()));
        result.put("canDraw", ItaskFloatReceiver.canDraw(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void setBubbleOn(PluginCall call) {
        ItaskBubbleService.setOn(getContext(), Boolean.TRUE.equals(call.getBoolean("on", false)));
        call.resolve();
    }

    @PluginMethod
    public void openFloatSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            // no such screen on this phone
        }
        call.resolve();
    }

    @PluginMethod
    public void setWidgetData(PluginCall call) {
        ItaskWidgetProvider.saveAndRefresh(getContext(), call.getData().toString());
        call.resolve();
    }

    @PluginMethod
    public void setAlarms(PluginCall call) {
        JSArray alarms = call.getArray("alarms");
        try {
            TaskAlarmScheduler.replaceAll(getContext(), alarms != null ? alarms : new JSONArray());
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    // Reminders whose ringing was turned off ("כבה") since the last call,
    // as "sheetId:taskId" ids - the page removes them from their tasks.
    @PluginMethod
    public void takeTurnedOffAlarms(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ids", TaskAlarmScheduler.takeTurnedOff(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void canScheduleExact(PluginCall call) {
        JSObject result = new JSObject();
        result.put("value", TaskAlarmScheduler.canScheduleExact(getContext()));
        call.resolve(result);
    }

    // Opens a file the page saved to the app's cache (Filesystem.writeFile,
    // directory CACHE - its file:// uri) in the phone's own viewer for that
    // type (PDF reader, gallery, Word...), through Capacitor's FileProvider.
    @PluginMethod
    public void openFile(PluginCall call) {
        String path = call.getString("path");
        String mime = call.getString("mimeType");
        if (path == null) { call.reject("no path"); return; }
        try {
            File file = new File(Uri.parse(path).getPath());
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, mime != null && !mime.isEmpty() ? mime : "*/*")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no app", "NO_APP");
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }
}
