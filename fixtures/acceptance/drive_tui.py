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
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
p = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave)
os.close(slave)
screen = bytearray()


def wait_for(condition):
    until = time.monotonic() + 10
    while time.monotonic() < until:
        if condition():
            return
        if p.poll() is not None:
            break
        if select.select([fd], [], [], 0.05)[0]:
            with suppress(OSError):
                screen.extend(os.read(fd, 65536))
    raise RuntimeError("missing Pi UI milestone: " + repr(screen[-2200:]))


def started(reason):
    with open(os.environ["TRACE"]) as f:
        return any(
            e["kind"] == "start" and e["reason"] == reason for e in map(json.loads, f)
        )


try:
    if mode == "resume":
        wait_for(lambda: b"picker-fixture" in screen)
        os.write(fd, b"\r")
        wait_for(lambda: p.poll() is not None)
        assert p.returncode == 0
    else:
        wait_for(lambda: started("startup"))
        for cmd, reason in [("/new", "new"), ("/reload", "reload")]:
            os.write(fd, cmd.encode() + b"\r")
            wait_for(lambda reason=reason: started(reason))
finally:
    if p.poll() is None:
        p.terminate()
    try:
        p.wait(timeout=2)
    except subprocess.TimeoutExpired:
        p.kill()
        p.wait()
    os.close(fd)
