"""Verify rendered pixels and persisted ink on a disposable Android emulator.

Android 15's shell uiautomator dump can stall in a WebView. Locate the
shelf actions, paper and pen palette on the actual rendered display.
"""
import io
import subprocess
import sys
import time

from PIL import Image, ImageChops


PACKAGE = "io.readbook.reader.test"
ACTIVITY = PACKAGE + "/io.readbook.MainActivity"


def stage(message):
    text = str(message).replace("\n"," ")[:700]
    # Keep the small GitHub annotation budget for assertions and failures.
    notice = any(word in text for word in ("survived","MotionEvent","persisted","enlarged","zoomed","reboot","expected y"))
    print(("::notice::" if notice else "") + text,flush=True)


def adb(*args, timeout=30):
    return subprocess.check_output(["adb", *args], text=True, timeout=timeout)


def screen():
    adb("shell", "screencap", "-p", "/data/local/tmp/shot.png")
    adb("pull", "/data/local/tmp/shot.png", "/tmp/readbook-screen.png")
    with open("/tmp/readbook-screen.png","rb") as source:
        raw=source.read()
    return Image.open(io.BytesIO(raw)).convert("RGB")


def mask(img, color):
    difference = ImageChops.difference(img, Image.new("RGB", img.size, color))
    r, g, b = difference.split()
    return ImageChops.lighter(ImageChops.lighter(r, g), b).point(
        [255 if i <= 4 else 0 for i in range(256)]
    )


def wait_screen(label, check):
    start = time.monotonic()
    while time.monotonic() - start < 45:
        img = screen()
        value = check(img)
        if value:
            stage((label, value))
            return value
        time.sleep(1)
    stage((label, img.size, sorted(img.getcolors(1 << 24), reverse=True)[:8]))
    if "y" in globals():
        ink=mask(img,"#242d38")
        stage(("ink",ink.getbbox(),"expected y",y,"rows",
               [i for i,v in enumerate(ink.resize((1,img.height),Image.Resampling.BOX).getdata()) if v>12][:45]))
    raise AssertionError(label)


modern = False


def resume_button(img):
    if modern:
        # Resume is below the first book. Ignore the register action to
        # the right and the (possibly navy) taller cover above it.
        w, h = img.size
        navy = mask(img.crop((0, 0, w // 2, h)), "#253449")
        rows = navy.resize((1, h), Image.Resampling.BOX)
        start = None
        for row in range(h):
            if rows.getpixel((0, row)) > 42:
                if start is None:
                    start = row
            elif start is not None:
                if 30 <= row - start <= 60:
                    return w // 8, (start + row) // 2
                start = None
        return None
    w, h = img.size
    green = mask(img, "#1a5a50")
    # Two separated rows of filled buttons, register and resume.
    rows = green.resize((1, h), Image.Resampling.BOX)
    groups = []
    for y in range(h):
        if rows.getpixel((0, y)) < 12:
            continue
        if not groups or groups[-1][-1] < y - 2:
            groups.append([])
        groups[-1].append(y)
    buttons = [g for g in groups if len(g) > h * 0.025]
    if len(buttons) != 2:
        return None
    last = buttons[-1]
    crop = green.crop((0, last[0], w, last[-1]+1))
    # Ignore the thin progress bar and neighboring type in the same row.
    columns = crop.resize((w, 1), Image.Resampling.BOX)
    box = columns.point([255 if v > 150 else 0 for v in range(256)]).getbbox()
    if not box:
        return None
    return (box[0]+box[2])//2, last[len(last)//2]


def paper(img):
    w,h = img.size
    if not all(mask(img, c).getbbox() for c in ("#20599b","#b83239","#ffcd36")):
        return None
    box = mask(img, "#ffffff" if modern else "#fffef9").getbbox()
    if box and box[2]-box[0] > w*0.65 and box[3]-box[1] > h*0.35:
        return box


def launch():
    stage(adb("shell", "am", "start", "-n", ACTIVITY))
    time.sleep(5)
    stage("PID " + adb("shell","pidof",PACKAGE,timeout=15))
    stage([l for l in adb("shell","dumpsys","activity","activities").splitlines() if "mResumedActivity" in l or "topResumedActivity" in l][:2])
    x,y = wait_screen("Shelf rendered", resume_button)
    adb("shell","input","tap",str(x),str(y))
    return wait_screen("Paper and pen palette rendered",paper)


def has_stroke(img):
    # Require a continuous trail across most of the swipe, not one dark pixel.
    line = mask(img.crop((x1,y-12,x2,y+13)), "#242d38")
    hits = sum(any(line.getpixel((x,j)) for j in range(25)) for x in range(x2-x1))
    return hits > (x2-x1)*0.85


def failed(kind, exc, tb):
    print("::error::" + repr(exc).replace("\n", " ")[:320], flush=True)
    with open("/tmp/emulator.log",errors="replace") as log:
        logs = log.read()[-900000:]
    stage(logs[-440:])
    stage(subprocess.run(["adb","devices"],capture_output=True,text=True,timeout=8).stdout)
    for event in ("Displayed io.readbook", "ANR in ", "FATAL EXCEPTION", "chromium: [", "WebViewFactory: Loading", "E EGL", "crash_dump", "OutOfMemoryError"):
        stage([line[:220] for line in logs.splitlines() if event in line][-1:])
    for line in [l for l in logs.splitlines() if "Exception" in l or "Error" in l][:5]:
        stage(line[:300])


sys.excepthook = failed
assert adb("get-serialno").strip().startswith("emulator-")
stream = subprocess.Popen(["adb", "logcat", "-T", "1"],stdout=open("/tmp/emulator.log","wb"),stdin=subprocess.DEVNULL)
stage(adb("shell","wm","size"))
stage(adb("shell","wm","density"))
stage(("Capture ready",screen().size))
adb("shell","svc","wifi","disable")
adb("shell","svc","data","disable")
stage(adb("install","-r","old.apk",timeout=90))
left,top,right,bottom=launch()
x1,x2=left+(right-left)//4,right-(right-left)//4
y=(top+bottom)//2
assert not has_stroke(screen())
adb("shell","input","stylus","swipe",str(x1),str(y),str(x2),str(y),"950")
time.sleep(2)
wait_screen("Stylus stroke rendered",has_stroke)
old_top,old_left,old_right=top,left,right
adb("shell","am","force-stop",PACKAGE)
stage(adb("install","-r","test.apk",timeout=90))
assert "versionName=0.3" in adb("shell","dumpsys","package",PACKAGE)
left,top,right,bottom=launch()
x1,x2=left+(right-left)//4,right-(right-left)//4
# A fixed 900 x 1200 logical sheet is fitted to each toolbar and viewport.
logical_y=(y-old_top)/(old_right-old_left)
y=round(top+(right-left)*logical_y)
wait_screen("Ink survived 0.2 to 0.3 upgrade",has_stroke)

adb("shell","am","force-stop",PACKAGE)
stage(adb("install","-r","new.apk",timeout=90))
assert "versionName=0.4" in adb("shell","dumpsys","package",PACKAGE)
modern = True
launch()


def upgraded_stroke(img):
    # New toolbar and paper margins shift the existing stroke a little.
    # Locate the same long pen trail before testing button input on it.
    region = mask(img.crop((x1, y-60, x2, y+61)), "#242d38")
    rows = region.resize((1, region.height), Image.Resampling.BOX)
    hits = [i for i in range(region.height) if rows.getpixel((0,i)) > 215]
    if hits:
        return y-60+hits[len(hits)//2]


y = wait_screen("Ink survived 0.3 to 0.4 upgrade", upgraded_stroke)
assert has_stroke(screen())
adb("shell","am","force-stop",PACKAGE)
stage(adb("install","-r","ink.apk",timeout=90))
assert "versionName=0.5" in adb("shell","dumpsys","package",PACKAGE)
launch()
wait_screen("Ink survived 0.4 to 0.5 upgrade",has_stroke)

stage(adb("install","-r","/tmp/probe.apk",timeout=90))


def probe(mode):
    result = adb("shell","am","instrument","-w","-e","x",str((x1+x2)//2),
                 "-e","y",str(y),"-e","mode",mode,"io.readbook.probe/.InputProbe")
    stage(result)
    assert "probe=complete" in result


def line_width(img, row):
    middle=(x1+x2)//2
    cropped=img.crop((0,row-15,img.width,row+16))
    box=mask(cropped,"#242d38").getbbox()
    if not box or not box[0]<middle<box[2]:
        return 0
    return box[2]-box[0]


def switched(img):
    widths = [line_width(img,y+offset) for offset in (-110,0,110)]
    if widths[0]>=190 and not widths[1] and widths[2]>=190:
        return widths


probe("button")
wait_screen("MotionEvent button erased only the middle line and resumed ink",switched)
adb("shell","am","force-stop",PACKAGE)
launch()
wait_screen("Button edits persisted after restart",switched)
probe("pinch")
wait_screen("Two fingers enlarged the ink in pen-only mode",
            lambda img: line_width(img,y+220) > 330)
adb("shell","input","stylus","swipe",str(x1),str(y),str(x2),str(y),"500")
wait_screen("Fresh pen stroke at zoomed coordinates",has_stroke)
# Only this fresh, disposable CI emulator is rebooted. Verify that the
# same two strokes return at the original scale with the new center mark.
if "--reboot-ci-emulator" in sys.argv:
    import os
    assert os.environ.get("GITHUB_ACTIONS") == "true"
    assert adb("shell","getprop","ro.kernel.qemu").strip()=="1"
    previous_boot=adb("shell","cat","/proc/sys/kernel/random/boot_id")
    adb("reboot")
    adb("wait-for-device", timeout=150)
    start=time.monotonic()
    while time.monotonic()-start<180:
        if (adb("shell","getprop","sys.boot_completed").strip()=="1" and
                adb("shell","cat","/proc/sys/kernel/random/boot_id")!=previous_boot):
            break
        time.sleep(2)
    else:
        raise AssertionError("CI emulator did not finish rebooting")
    adb("shell","wm","dismiss-keyguard")
    launch()
    wait_screen("Ink persisted after emulator reboot",lambda img:
                all(line_width(img,y+d)>150 for d in (-110,0,110)))
# Locate the visible ellipsis instead of guessing the right edge of a
# scrollable toolbar. The CI system image can use a different font scale.
time.sleep(1)
img = screen()
# Android's navigation area can also contain the yellow accent.
toolbar = img.crop((0, 70, img.width, 145))
swatch = mask(toolbar, "#ffcd36").getbbox()
assert swatch
row = 70 + (swatch[1]+swatch[3])//2 - 51
strip = img.crop((img.width-64, row-17, img.width, row+18))
dark = strip.convert("L").point([255 if i<146 else 0 for i in range(256)])
dots = dark.getbbox()
assert dots, ("Options icon missing", swatch, row)
tap_x = img.width-64 + (dots[0]+dots[2])//2
tap_y = row-17 + (dots[1]+dots[3])//2
for attempt in range(3):
    adb("shell", "input", "tap", str(tap_x), str(tap_y))
    time.sleep(2)
    after = screen()
    # The modal covers the middle ink mark. Outside the modal the
    # white paper darkens, even when WebView leaves the header unchanged.
    center = mask(after.crop((x1,y-10,x2,y+11)), "#242d38").getbbox()
    if not center and max(after.getpixel((40,y-50))) < 200:
        break
else:
    raise AssertionError(("Options did not open", swatch, dots, tap_x, tap_y,
                          after.getpixel((40,y-50)), center))
adb("shell", "input", "keyevent", "KEYCODE_BACK")
wait_screen("Note survived system Back from options", lambda img:
            paper(img) and all(line_width(img,y+d)>150 for d in (-110,0,110)))
stream.terminate()
