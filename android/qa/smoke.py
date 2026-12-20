"""Smoke test on a disposable emulator, never on a personal device."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "io.readbook.reader.test"


def stage(message):
    print("::notice::" + str(message).replace("\n", " ")[:720], flush=True)


def adb(*args, timeout=20):
    return subprocess.check_output(["adb", *args], text=True, timeout=timeout)


def failed(kind, exc, tb):
    print("::error::" + repr(exc).replace("\n", " ")[:320], flush=True)
    logs = adb("logcat", "-d", "-t", "800", "-s", "AndroidRuntime:E", "chromium:E", "ActivityTaskManager:W")
    for line in [l for l in logs.splitlines() if "Exception" in l or "Error" in l or "ANR" in l][:5]:
        stage(line[:300])


sys.excepthook = failed
assert adb("get-serialno").strip().startswith("emulator-")


def find(label):
    seen = []
    for _ in range(5):
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/screen.xml", timeout=12)
            xml = adb("exec-out", "cat", "/sdcard/screen.xml")
            tree = ET.fromstring(xml)
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            stage(repr(e))
            continue
        seen = []
        for node in tree.iter("node"):
            words = [node.get("text"), node.get("content-desc")]
            seen.extend(x for x in words if x)
            if any(x and label in x for x in words):
                return list(map(int, re.findall(r"\d+", node.get("bounds"))))
        time.sleep(1)
    stage("Wanted " + label + " got " + str(seen[:30]))
    raise AssertionError(label)


def launch():
    stage(adb("shell", "am", "start", "-n", PACKAGE + "/io.readbook.MainActivity"))
    time.sleep(4)
    windows = adb("shell", "dumpsys", "window", "windows")
    stage([l for l in windows.splitlines() if "mCurrentFocus" in l or "Window{" in l and PACKAGE in l][:3])
    find("나의 서재")
    stage("Library loaded")


def tap(label):
    x, y, u, v = find(label)
    adb("shell", "input", "tap", str((x + u) // 2), str((y + v) // 2))


stage(adb("install", "-r", "test.apk", timeout=90))
launch()
tap("이어서 기록하기")
find("저장됨")
stage("Opened a book and saved the first page")
adb("shell", "am", "force-stop", PACKAGE)
stage(adb("install", "-r", "test.apk", timeout=90))
launch()
tap("독서 기록")
find("자유 메모")
stage("Page persisted across reinstall")
