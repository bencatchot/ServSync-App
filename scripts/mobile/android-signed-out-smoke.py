#!/usr/bin/env python3
"""Disposable emulator-only signed-out ServSync QA. No real accounts or submission."""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = 'app.servsync.android.qa'
SERIAL = os.environ.get('ANDROID_SERIAL', '')
APK = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else None

def adb(*args, timeout=30):
    result = subprocess.run(['adb', '-s', SERIAL, *args], check=True,
                            timeout=timeout, text=True, capture_output=True)
    return result.stdout.strip()

def shell(*args, timeout=30):
    return adb('shell', *args, timeout=timeout)

def check(condition, reason):
    if not condition:
        raise AssertionError(reason)

def dump():
    shell('uiautomator', 'dump', '/sdcard/servsync-qa-ui.xml', timeout=40)
    raw = adb('exec-out', 'cat', '/sdcard/servsync-qa-ui.xml')
    return list(ET.fromstring(raw).iter('node'))

def labels(nodes):
    return [' '.join(filter(None, [n.get('text'), n.get('content-desc')])) for n in nodes]

def wait_for(predicate, description, seconds=50, allow_scroll=False):
    deadline = time.monotonic() + seconds
    recent = []
    while time.monotonic() < deadline:
        try:
            nodes = dump()
            recent = labels(nodes)
            for node in nodes:
                if predicate(node) and bounds(node):
                    return node
            if allow_scroll:
                # This is a dedicated small synthetic screen; never tap a submit action.
                shell('input', 'swipe', '180', '510', '180', '230', '450')
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(1)
    print('Last accessibility labels:', ' | '.join(filter(None, recent))[:1400], flush=True)
    raise AssertionError('Timed out: ' + description)

def bounds(node):
    match = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
    if not match:
        return None
    x1, y1, x2, y2 = map(int, match.groups())
    if x2 <= x1 or y2 <= y1:
        return None
    # The requested small-screen override is 360x640; allow status bars.
    if x1 >= 360 or y1 >= 640:
        return None
    return (int((x1 + min(x2,360))/2), int((y1 + min(y2,640))/2))

def node_label(node):
    return ' '.join(filter(None, [node.get('text'), node.get('content-desc')])).strip()

def text_visible(text, allow_scroll=False):
    return wait_for(lambda node: text.casefold() in node_label(node).casefold(),
                    text, allow_scroll=allow_scroll)

def tap_label(label, allow_scroll=False):
    node = wait_for(lambda n: any((n.get(key) or '').strip().casefold() == label.casefold() for key in ('text', 'content-desc')),
                    label, allow_scroll=allow_scroll)
    shell('input', 'tap', *map(str, bounds(node)))

def focused_edit():
    return wait_for(lambda n: n.get('class') == 'android.widget.EditText' and
                    n.get('focused') == 'true', 'focused email field')

def launch():
    result = shell('am', 'start', '-W', '-n', PACKAGE + '/app.servsync.demo.MainActivity', timeout=60)
    check('status: ok' in result.lower(), 'Activity did not launch')
    print(result, flush=True)
    text_visible('ServSync Android QA')
    text_visible('Sign in', allow_scroll=True)

def check_keyboard(show):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        state = shell('dumpsys', 'input_method')
        if re.search(r'\bmInputShown\s*=\s*'+ ('true' if show else 'false') + r'\b', state, re.I):
            return
        time.sleep(1)
    raise AssertionError('IME did not report shown=' + str(show))

def main():
    check(APK is not None and APK.is_file(), 'Expected one existing QA APK path')
    check(SERIAL.startswith('emulator-'), 'Refusing any non-emulator serial')
    check(shell('getprop', 'ro.kernel.qemu') == '1', 'Refusing a physical device')
    check(shell('getprop', 'ro.build.version.sdk') == '36', 'Expected API 36')
    print('Image:', shell('getprop', 'ro.build.fingerprint'), flush=True)
    print('Page size:', shell('getconf', 'PAGE_SIZE'), flush=True)
    adb('install', '-r', str(APK), timeout=120)
    shell('pm', 'clear', PACKAGE)
    shell('wm', 'size', '360x640')
    shell('wm', 'density', '160')
    shell('settings', 'put', 'system', 'font_scale', '1.3')
    shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1')
    print(shell('wm', 'size'), shell('wm', 'density'), 'font_scale=' + shell('settings', 'get', 'system', 'font_scale'), flush=True)
    # Device is disposable. A localhost dead-end proxy limits online recovery
    # traffic; synthetic-key build also cannot authenticate. Do not press submit.
    shell('settings', 'put', 'global', 'http_proxy', '127.0.0.1:9')
    shell('svc', 'wifi', 'disable')
    shell('svc', 'data', 'disable')
    adb('logcat', '-c')
    try:
        launch()
        text_visible('No connection. Changes cannot be saved')
        print('PASS small-screen/large-text offline signed-out launch', flush=True)
        first = wait_for(lambda n: n.get('class') == 'android.widget.EditText', 'email field', allow_scroll=True)
        shell('input', 'tap', *map(str, bounds(first)))
        focused_edit()
        check_keyboard(True)
        shell('input', 'text', 'qa.viewer@example.invalid')
        wait_for(lambda n: n.get('class') == 'android.widget.EditText' and 'qa.viewer@example.invalid' in n.get('text',''), 'synthetic non-submitted text')
        shell('input', 'keyevent', '4')
        check_keyboard(False)
        text_visible('Sign in', allow_scroll=True)
        print('PASS keyboard input and first Android Back dismisses the keyboard', flush=True)

        # Public policy action, then Android WebView history Back.
        tap_label('Privacy Policy', allow_scroll=True)
        text_visible('Request ServSync account and data deletion', allow_scroll=True)
        shell('input', 'keyevent', '4')
        text_visible('Sign in', allow_scroll=True)
        print('PASS signed-out public privacy navigation and Back', flush=True)

        tap_label('Need an account? Create one', allow_scroll=True)
        text_visible('Create free contractor account')
        text_visible('No credit card required', allow_scroll=True)
        tap_label('Already have an account? Sign in', allow_scroll=True)
        text_visible('Sign in', allow_scroll=True)
        print('PASS signup screen and return, no submission', flush=True)

        shell('am', 'force-stop', PACKAGE)
        launch()
        text_visible('No connection. Changes cannot be saved')
        shell('svc', 'wifi', 'enable')
        shell('svc', 'data', 'enable')
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            try:
                if not any('No connection. Changes cannot be saved' in label for label in labels(dump())):
                    text_visible('Sign in')
                    break
            except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
                pass
            time.sleep(1)
        else:
            raise AssertionError('Connection notice did not clear after restoring device network')
        print('PASS offline reopen and native network notification recovery', flush=True)
        crashes = adb('logcat', '-d', '-s', 'AndroidRuntime:E', timeout=45)
        check(not ('FATAL EXCEPTION' in crashes and PACKAGE in crashes), 'AndroidRuntime reported fatal exception for QA app')
        print('PASS no AndroidRuntime fatal reported for QA app', flush=True)
    finally:
        shell('am', 'force-stop', PACKAGE)
        shell('svc', 'wifi', 'enable')
        shell('svc', 'data', 'enable')
        shell('settings', 'put', 'global', 'http_proxy', ':0')
        shell('settings', 'put', 'system', 'font_scale', '1.0')
        shell('wm', 'size', 'reset')
        shell('wm', 'density', 'reset')

if __name__ == '__main__':
    main()
