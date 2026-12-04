"""Drive only Pi's interactive-only startup, /new, /reload and resume picker."""

import fcntl
import json
import os
import pty
import select
import struct
import subprocess
import sys
import termios
import time
from contextlib import suppress

mode, *command = sys.argv[1:]
fd, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 80 if mode in ("preview-card", "saved-card", "tool-card") else 120, 0, 0))
trace_offset = os.path.getsize(os.environ["TRACE"])
p = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave)
os.close(slave)
screen = bytearray()


def wait_for(condition):
    until = time.monotonic() + 20
    while time.monotonic() < until:
        if condition():
            return
        if p.poll() is not None:
            if condition():  # trace may have been written just before exit
                return
            break
        if select.select([fd], [], [], 0.05)[0]:
            with suppress(OSError):
                screen.extend(os.read(fd, 65536))
    raise RuntimeError("missing Pi UI milestone: " + repr(screen[-2200:]))


def recorded(kind, reason=None, minimum=1):
    try:
        with open(os.environ["TRACE"]) as f:
            f.seek(trace_offset)  # ignore events from the preceding restore cases
            return sum(
                e["kind"] == kind and (reason is None or e.get("reason") == reason)
                for e in map(json.loads, f)
            ) >= minimum
    except (FileNotFoundError, json.JSONDecodeError):
        return False  # the writer has not finished its trace line yet


try:
    if mode == "example-hint":
        wait_for(lambda: b"copy to task-router.json and edit" in screen)
    elif mode in ("resume", "resume-prompt"):
        wait_for(lambda: b"picker-fixture" in screen)
        os.write(fd, b"\r")
        wait_for(lambda: recorded("noop" if mode == "resume" else "chat"))
        # The command ran in the restored session. As for plain TUI, clean up
        # below: PTY process exit is not the restoration milestone.
    elif mode == "cancel-before-release":
        wait_for(lambda: recorded("start", "startup"))
        os.write(fd,b"never dispatch this turn\r")
        wait_for(lambda: recorded("select-wait"))
        os.write(fd,b"\x1b")
        wait_for(lambda: recorded("ended"))  # observer still held
        os.write(fd,b"/fixture-current\r")
        wait_for(lambda: recorded("current"))
        os.write(fd,b"/model example/build\r")
        wait_for(lambda: recorded("selected", "example/build"))
        os.write(fd,b"/fixture-release-selection\r")
        wait_for(lambda: recorded("setter-returned"))
        os.write(fd,b"/fixture-noop\r")
        wait_for(lambda: recorded("noop"))
    elif mode == "quota-esc":
        wait_for(lambda: recorded("start", "startup"))
        os.write(fd,b"never route the late sample\r")
        wait_for(lambda: recorded("quota-wait"))
        os.write(fd,b"\x1b")
        wait_for(lambda: recorded("ended"))
        os.write(fd,b"/fixture-current\r")
        wait_for(lambda: recorded("current"))
        os.write(fd,b"/model example/parent\r")
        wait_for(lambda: recorded("selected", "example/parent"))
        os.write(fd,b"/fixture-release-quota\r")
        wait_for(lambda: recorded("quota-return"))
        os.write(fd,b"/fixture-current\r")
        wait_for(lambda: recorded("current", minimum=2))
    elif mode == "locked-selection":
        wait_for(lambda: recorded("start", "startup"))
        os.write(fd,b"attempt while locked\r")
        wait_for(lambda: recorded("decision"))
        for action in (b"/model example/build\r", b"\x10", b"\x1b[Z"):
            screen.clear()
            os.write(fd,action)
            wait_for(lambda: b"wait or press Esc" in screen)
        os.write(fd,b"\x1b")
        wait_for(lambda: recorded("ended"))
        os.write(fd,b"/fixture-current\r")
        wait_for(lambda: recorded("current"))
    elif mode.startswith("recovery-"):
        wait_for(lambda: recorded("start", "startup"))
        os.write(fd,b"attempt recovery\r")
        if mode != "recovery-none":
            wait_for(lambda: b"Choose a pair or cancel" in screen)
            wait_for(lambda: "example/build · ".encode() in screen)
            os.write(fd, b"\x1b" if mode == "recovery-cancel" else b"\r")
        picked = mode == "recovery-pick"
        wait_for(lambda: ("Auto · picked" if picked else "Auto · failed").encode() in screen)
        wait_for(lambda: recorded("ended"))
    elif mode == "auto-turns":
        def count(kind, reason=None):
            with open(os.environ["TRACE"]) as f:
                f.seek(trace_offset)
                return sum(e["kind"] == kind and (reason is None or reason == e.get("reason")) for e in map(json.loads,f))
        wait_for(lambda: recorded("start", "startup"))
        for i, text in enumerate(["first concrete", "second concrete", "first auto", "still concrete", "second auto"]):
            if i in (2,4):
                os.write(fd,b"/model pi-task-router/auto\r")
                wait_for(lambda i=i: count("selected", "pi-task-router/auto") == (1 if i == 2 else 2))
            os.write(fd,text.encode() + b"\r")
            wait_for(lambda i=i: count("ended") == i + 1)
        wait_for(lambda: "Auto · applied".encode() in screen)
    elif mode in ("preview-card", "saved-card", "tool-card"):
        wait_for(lambda: recorded("start", "startup"))
        if mode == "preview-card":
            os.write(fd, b"/route inspect this change\r")
        elif mode == "tool-card":
            os.write(fd, b'CALL {"name":"route_task","arguments":{"task":"inspect"}}\r')
        title = "Advice" if mode == "tool-card" else "Preview"
        wait_for(lambda: (title + " · recommended").encode() in screen)
        wait_for(lambda: b"Via     decider" in screen)
    else:
        wait_for(lambda: recorded("start", "startup"))
        for cmd, reason in [("/new", "new"), ("/reload", "reload")]:
            os.write(fd, cmd.encode() + b"\r")
            wait_for(lambda reason=reason: recorded("start", reason))
finally:
    if p.poll() is None:
        p.terminate()
    try:
        p.wait(timeout=2)
    except subprocess.TimeoutExpired:
        p.kill()
        p.wait()
    os.close(fd)
