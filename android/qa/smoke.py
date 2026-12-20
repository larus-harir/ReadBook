"""Smoke test in a disposable Android emulator. Never run against a personal device."""
import re
import subprocess
import time
import sys
import traceback
import xml.etree.ElementTree as ET

package = "io.readbook.reader.test"


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=40)


def failed(kind,exc,tb):
    print("::error::"+traceback.format_exc()[-150:]+" "+repr(exc)[:220])
    print("::error::"+str(traceback.extract_tb(tb)[-1])[:180])
    logs=adb("logcat","-d","-t","400","-s","AndroidRuntime:E","chromium:E")
    for line in [l for l in logs.splitlines() if "Exception" in l or "Error" in l][:4]:
        print("::error::"+line[:230])
sys.excepthook=failed
assert adb("get-serialno").strip().startswith("emulator-")
def stage(message):
    print("::notice::"+message,flush=True)



def find(label):
    for _ in range(10):
        try:
            adb("shell","uiautomator","dump","/sdcard/screen.xml")
            xml=adb("exec-out","cat","/sdcard/screen.xml")
            tree=ET.fromstring(xml)
        except (ET.ParseError,subprocess.CalledProcessError):
            time.sleep(1)
            continue
        for node in tree.iter("node"):
            if label in (node.get("text"),node.get("content-desc")):
                return list(map(int,re.findall(r"\d+",node.get("bounds"))))
        time.sleep(1)
    stage("Wanted "+label+" got "+str([(n.get("text") or n.get("content-desc") or n.get("class")) for n in tree.iter("node")][-25:])[:650])
    raise AssertionError(label)


def launch():
    print(adb("shell","am","start","-W","-n",package+"/io.readbook.MainActivity"))
    find("나의 서재")
    stage("Library loaded")


def tap(label):
    x,y,u,v=find(label)
    adb("shell","input","tap",str((x+u)//2),str((y+v)//2))


stage(adb("install","-r","test.apk").strip().splitlines()[-1])
launch()
tap("이어서 기록하기")
find("저장됨")
stage("Opened a book and saved the first page")
adb("shell","am","force-stop",package)
stage(adb("install","-r","test.apk").strip().splitlines()[-1])
launch()
tap("독서 기록")
find("자유 메모")
stage("Page persisted across reinstall")
