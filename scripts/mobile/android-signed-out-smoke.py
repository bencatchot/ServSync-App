#!/usr/bin/env python3
"""Disposable emulator-only signed-out ServSync QA. No real accounts or submission."""
import json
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
    # Never let a failed UiAutomator dump reuse the last screen's XML.
    shell('rm', '-f', '/sdcard/servsync-qa-ui.xml')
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

def parse_default_network(state):
    # Android ConnectivityService reports the active default network ID and
    # NetworkAgentInfo capabilities. Parse just those non-sensitive values,
    # never unrelated network requests or another network's validation.
    active = re.search(r'^\s*Active default network:\s*(\d+|none)\s*$', state, re.M | re.I)
    if not active:
        return 'unknown', None
    network = active.group(1)
    if network.lower() == 'none':
        return 'none', frozenset()
    current = state.split('Current Networks:', 1)
    if len(current) != 2:
        return network, None
    section = re.split(r'\n\s*Status for known UIDs:', current[1], maxsplit=1)[0]
    for line in section.splitlines():
        if 'NetworkAgentInfo{' not in line or not re.search(r'\bnetwork\{'+re.escape(network)+r'\}', line):
            continue
        caps = re.search(r'\bCapabilities:\s*([A-Z0-9_&]+)', line)
        if caps:
            return network, frozenset(caps.group(1).split('&'))
    return network, None

def verify_network_parser():
    # Separate an unvalidated default network from another validated one.
    sample = ('Active default network: 101\nCurrent Networks:\n'
              '  NetworkAgentInfo{network{100} nc{[Transports: WIFI Capabilities: INTERNET&VALIDATED&TRUSTED]}}\n'
              '  NetworkAgentInfo{network{101} nc{[Transports: WIFI Capabilities: INTERNET&TRUSTED]}}\n'
              'Status for known UIDs:\n')
    assert parse_default_network(sample) == ('101', frozenset({'INTERNET', 'TRUSTED'}))
    assert parse_default_network(sample.replace('INTERNET&TRUSTED]', 'INTERNET&VALIDATED&TRUSTED]')) == ('101', frozenset({'INTERNET', 'VALIDATED', 'TRUSTED'}))
    assert parse_default_network('Active default network: none\nCurrent Networks:\n') == ('none', frozenset())
    assert parse_default_network('Active default network: 101\nOther Networks:\n') == ('101', None)
    print('PASS 4 synthetic default-network parsing controls', flush=True)

def default_network():
    try:
        network, caps = parse_default_network(shell('dumpsys', 'connectivity', timeout=25))
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        network, caps = 'unknown', None
    valid = None if caps is None else {'INTERNET', 'VALIDATED'}.issubset(caps)
    return network, valid


def wait_default_network(expected, seconds, stage):
    deadline = time.monotonic() + seconds
    last = None
    while time.monotonic() < deadline:
        # Capacitor Network 8.0.1 requires BOTH INTERNET and VALIDATED.
        network, valid = default_network()
        state = (network, valid)
        if state != last:
            print('Android default network', stage, 'id='+network,
                  'INTERNET+VALIDATED='+str(valid), flush=True)
            last = state
        if valid is expected:
            return True
        time.sleep(2)
    return False

def set_radios(connected):
    # The disposable emulator can auto-reenable radios. Airplane mode plus
    # explicit radio controls and state samples make the loss reproducible.
    shell('cmd', 'connectivity', 'airplane-mode', 'disable' if connected else 'enable')
    shell('svc', 'wifi', 'enable' if connected else 'disable')
    shell('svc', 'data', 'enable' if connected else 'disable')
    mode = shell('settings', 'get', 'global', 'airplane_mode_on')
    check(mode == ('0' if connected else '1'), 'Emulator airplane mode did not reach requested state')
    check(wait_default_network(connected, 90 if connected else 35,
                               'radios restored' if connected else 'radios disabled'),
          'Android default network did not reach the required validated state')


def qa_process():
    pid = shell('pidof', PACKAGE)
    check(re.fullmatch(r'\d+', pid) is not None, 'Expected one running QA process')
    return pid


class ProbeError(RuntimeError):
    pass


def webview_probe():
    pid = qa_process()
    port = adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid)
    check(port.isdigit(), 'ADB did not return a dedicated WebView local port')
    try:
        result = subprocess.run(['node', str(Path(__file__).parent / 'android-connection-probe.mjs'), port],
                                check=False, timeout=20, text=True, capture_output=True)
        if result.returncode:
            # Only log known diagnostic reasons, not WebView responses.
            reasons = ('Local bundled Debug WebView target not found',
                       'Refusing a non-loopback WebView diagnostic',
                       'Debug WebView websocket failed',
                       'Native status diagnostic evaluation failed',
                       'Native connected state or Android QA label missing',
                       'Timed out reading bundled WebView diagnostic',
                       'Debug WebView target query failed')
            reason = next((reason for reason in reasons if reason in result.stderr),
                          'Debug WebView loopback probe failed')
            raise ProbeError(reason)
        return json.loads(result.stdout)
    finally:
        adb('forward', '--remove', 'tcp:' + port)


def verify_connection_ui(connected, stage, expected_pid=None):
    deadline = time.monotonic() + 65
    last = None
    notice_text = 'No connection. Changes cannot be saved'
    while time.monotonic() < deadline:
        before = default_network()
        try:
            pid = qa_process()
            probe = webview_probe()
            nodes = dump()
            # Only read QA labels and the warning. Never log entered data.
            visible_notice = any(notice_text in node_label(node) and bounds(node) for node in nodes)
            sign_in = any('Sign in' in node_label(node) and bounds(node) for node in nodes)
            qa_label = any('ServSync Android QA' in node_label(node) and bounds(node) for node in nodes)
            after = default_network()
            result = {
                'before': before, 'after': after,
                'native': probe.get('nativeConnected'), 'nativeType': probe.get('nativeType'),
                'navigatorOnline': probe.get('navigatorOnline'),
                'domNotice': probe.get('noticeVisible'), 'domText': probe.get('noticeTextCorrect'),
                'accessibilityNotice': visible_notice, 'qaSignIn': qa_label and sign_in,
                'sameProcess': expected_pid is None or pid == expected_pid,
            }
            if result != last:
                print('Connection evidence', stage, json.dumps(result), flush=True)
                last = result
            if (before[1] is connected and after[1] is connected
                    and probe.get('nativeConnected') is connected
                    and probe.get('noticeExists') is True and probe.get('qaLabel') is True
                    and probe.get('noticeVisible') is (not connected)
                    and probe.get('noticeTextCorrect') is (not connected)
                    and visible_notice is (not connected) and qa_label and sign_in
                    and (expected_pid is None or pid == expected_pid)):
                print('PASS', stage, 'OS/native/DOM/accessibility agree', flush=True)
                return
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired,
                AssertionError, ProbeError, json.JSONDecodeError) as exc:
            # Capture only exception type, not app contents or potentially
            # sensitive subprocess logs. A missing diagnostic is not a pass.
            result = {'before': before, 'after': default_network(), 'diagnosticError': type(exc).__name__}
            if isinstance(exc, ProbeError):
                result['probeReason'] = str(exc)
            if result != last:
                print('Connection evidence', stage, json.dumps(result), flush=True)
                last = result
        time.sleep(1)
    print('Connection failure final OS state', stage, default_network(), flush=True)
    raise AssertionError(stage + ': OS/native/DOM/accessibility did not agree; gate remains unverified')


def main():
    verify_network_parser()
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
    # Clean disposable QA install using synthetic invalid key. Never submit.
    # Actual Android connectivity validation needs no dead-end global proxy.
    shell('settings', 'put', 'global', 'http_proxy', ':0')
    try:
        set_radios(True)
        adb('logcat', '-c')
        launch()
        verify_connection_ui(True, 'small-screen/large-text online signed-out launch')
        live_pid = qa_process()
        set_radios(False)
        verify_connection_ui(False, 'live offline warning', live_pid)
        shell('am', 'force-stop', PACKAGE)
        launch()
        verify_connection_ui(False, 'cold offline launch')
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
        verify_connection_ui(False, 'offline cold reopen')
        live_pid = qa_process()
        set_radios(True)
        verify_connection_ui(True, 'live connection restored', live_pid)

        # Also exercise an offscreen connectivity loss, then resume. The
        # existing QA process must be preserved to verify Activity resume.
        shell('input', 'keyevent', '3')
        set_radios(False)
        launch()
        verify_connection_ui(False, 'offline while backgrounded then resume', live_pid)
        shell('input', 'keyevent', '3')
        set_radios(True)
        launch()
        verify_connection_ui(True, 'reconnected while backgrounded then resume', live_pid)
        crashes = adb('logcat', '-d', '-s', 'AndroidRuntime:E', timeout=45)
        check(not ('FATAL EXCEPTION' in crashes and PACKAGE in crashes), 'AndroidRuntime reported fatal exception for QA app')
        print('PASS no AndroidRuntime fatal reported for QA app', flush=True)
    finally:
        shell('am', 'force-stop', PACKAGE)
        shell('cmd', 'connectivity', 'airplane-mode', 'disable')
        shell('svc', 'wifi', 'enable')
        shell('svc', 'data', 'enable')
        shell('settings', 'put', 'global', 'http_proxy', ':0')
        shell('settings', 'put', 'system', 'font_scale', '1.0')
        shell('wm', 'size', 'reset')
        shell('wm', 'density', 'reset')

if __name__ == '__main__':
    main()
