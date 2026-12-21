package io.readbook.probe;

import android.app.Instrumentation;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;

/** Standalone test APK, installed only on the disposable CI emulator. */
public class InputProbe extends Instrumentation {
    private Bundle args;
    private long start;
    private int x, y;

    @Override public void onCreate(Bundle extras) {
        args = extras;
        start();
    }

    private void send(int action, int buttons, int count, boolean pen, int dx, int dy) {
        MotionEvent.PointerProperties[] props = new MotionEvent.PointerProperties[count];
        MotionEvent.PointerCoords[] coords = new MotionEvent.PointerCoords[count];
        for (int i = 0; i < count; i++) {
            props[i] = new MotionEvent.PointerProperties();
            props[i].id = i;
            props[i].toolType = pen ? MotionEvent.TOOL_TYPE_STYLUS : MotionEvent.TOOL_TYPE_FINGER;
            coords[i] = new MotionEvent.PointerCoords();
            coords[i].x = x + (i == 0 ? dx : -dx);
            coords[i].y = y + dy;
            coords[i].pressure = 0.9f;
            coords[i].size = 0.05f;
        }
        if (action == MotionEvent.ACTION_DOWN) start = SystemClock.uptimeMillis();
        MotionEvent event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, count,
            props, coords, 0, buttons, 1, 1, 0, 0,
            pen ? InputDevice.SOURCE_STYLUS : InputDevice.SOURCE_TOUCHSCREEN, 0);
        if (!getUiAutomation().injectInputEvent(event, true)) throw new AssertionError("Injection failed");
        event.recycle();
        SystemClock.sleep(26);
    }

    @Override public void onStart() {
        x = Integer.parseInt(args.getString("x"));
        y = Integer.parseInt(args.getString("y"));
        if ("button".equals(args.getString("mode"))) {
            // Write, hold the button crossing the original line, then resume writing.
            send(0, 0, 1, true, -100, -110);
            send(2, 0, 1, true, 100, -110);
            send(2, MotionEvent.BUTTON_STYLUS_PRIMARY, 1, true, 0, -40);
            send(2, MotionEvent.BUTTON_STYLUS_PRIMARY, 1, true, 0, 40);
            send(2, 0, 1, true, -100, 110);
            send(2, 0, 1, true, 100, 110);
            send(1, 0, 1, true, 100, 110);
        } else {
            send(0, 0, 1, false, -80, 0);
            send(MotionEvent.ACTION_POINTER_DOWN | (1 << 8), 0, 2, false, -80, 0);
            for (int i = 1; i <= 10; i++) send(2, 0, 2, false, -80 - 8 * i, 0);
            send(MotionEvent.ACTION_POINTER_UP | (1 << 8), 0, 2, false, -160, 0);
            send(1, 0, 1, false, -160, 0);
        }
        Bundle result = new Bundle();
        result.putString("probe", "complete");
        finish(-1, result);
    }
}
