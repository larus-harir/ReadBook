"""Smoke test in a disposable Android emulator. Never run against a personal device."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET

package = "io.readbook.reader.test"


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=40)


assert adb("shell","getprop","ro.kernel.qemu").strip()=="1"


def find(label):
    for _ in range(10):
        adb("shell","uiautomator","dump","/sdcard/screen.xml")
        xml=adb("exec-out","cat","/sdcard/screen.xml")
        tree=ET.fromstring(xml)
        for node in tree.iter("node"):
            if label in (node.get("text"),node.get("content-desc")):
                return list(map(int,re.findall(r"\d+",node.get("bounds"))))
        time.sleep(1)
    print([node.get("text") for node in tree.iter("node") if node.get("text")][:25])
    raise AssertionError(label)


def launch():
    print(adb("shell","am","start","-W","-n",package+"/io.readbook.MainActivity"))
    find("나의 서재")


def tap(label):
    x,y,u,v=find(label)
    adb("shell","input","tap",str((x+u)//2),str((y+v)//2))


print(adb("install","-r","test.apk"))
launch()
tap("이어서 기록하기")
find("저장됨")
print("Opened a book and saved the first page")
adb("shell","am","force-stop",package)
print(adb("install","-r","test.apk"))
launch()
tap("독서 기록")
find("자유 메모")
print("Page persisted across reinstall")
