#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright"]
# ///
"""Look at the display with a real graphics chip and no window, and take pictures.

Usage: uv run look.py [--url URL] [--size 1440x900] [--phone] [--q high|medium|low] [--out prefix] step ...
Steps, in order:  wait:3   key:m   shot:name   eval:javascript   js:file.js   tap:selector   frames:seconds   stats
Without --url it serves this repository and opens the stand-in server (?fake).
"""
import argparse, functools, http.server, json, sys, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(__file__).with_name("shots")


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webp": "image/webp"}
    def log_message(self, *a): pass
    def end_headers(self): self.send_header("Cache-Control", "no-store"); super().end_headers()


def serve() -> int:
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


def slow_line(target: str, mbit: float, delay: float = 0.04) -> int:
    """A line of so many Mbit a second in front of a server, shared by everything the page asks for."""
    import socket
    host, port = target.split("//")[1].split("/")[0].split(":")
    lock, free = threading.Lock(), [0.0]
    s = socket.create_server(("127.0.0.1", 0))

    def pipe(a, b, slow):
        try:
            while data := a.recv(8192):
                if slow:
                    with lock:
                        free[0] = max(free[0], time.monotonic()) + len(data) * 8 / (mbit * 1e6)
                        until = free[0]
                    time.sleep(max(0, until - time.monotonic()))
                else: time.sleep(delay)  # there and back, taken on the way there
                b.sendall(data)
        except OSError: pass
        finally:
            for q in (a, b):
                try: q.shutdown(socket.SHUT_RDWR)
                except OSError: pass

    def accept():
        while True:
            a, _ = s.accept()
            b = socket.create_connection((host, int(port)))
            threading.Thread(target=pipe, args=(b, a, True), daemon=True).start(), threading.Thread(target=pipe, args=(a, b, False), daemon=True).start()
    threading.Thread(target=accept, daemon=True).start()
    return s.getsockname()[1]


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--url"), p.add_argument("--size", default="1440x900"), p.add_argument("--phone", action="store_true"), p.add_argument("--q", default="")
    p.add_argument("--uncap", action="store_true", help="draw as fast as it can, to measure"), p.add_argument("--slow", type=float, help="with --url: over a line of so many Mbit a second"), p.add_argument("--query", default=""), p.add_argument("--crowd", type=int, default=50, help="how many creatures the stand-in server makes"), p.add_argument("--gpu", default="metal" if sys.platform == "darwin" else "d3d11" if sys.platform == "win32" else "default", help="how the browser draws; swiftshader needs no graphics chip"), p.add_argument("steps", nargs="*")
    a = p.parse_args()
    w, h = map(int, a.size.split("x"))
    if a.slow: a.url = f"http://localhost:{slow_line(a.url or f'http://127.0.0.1:{serve()}/', a.slow)}/"
    base = a.url or f"http://127.0.0.1:{serve()}/game/index.html?fake={a.crowd}"
    url = base + ("&" if "?" in base else "?") + "test" + (f"&q={a.q}" if a.q else "") + (f"&{a.query}" if a.query else "")
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chromium", headless=True, args=[f"--use-angle={a.gpu}", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader", "--enable-precise-memory-info", "--autoplay-policy=no-user-gesture-required", "--mute-audio", *(["--disable-frame-rate-limit", "--disable-gpu-vsync"] if a.uncap else [])])
        c = b.new_context(viewport={"width": 390, "height": 844} if a.phone else {"width": w, "height": h}, device_scale_factor=2 if a.phone else 1, is_mobile=a.phone, has_touch=a.phone)
        page = c.new_page()
        said: dict[str, int] = {}

        def heard(m):
            said[m.text] = said.get(m.text, 0) + 1
            if m.type in ("error", "warning", "log") and said[m.text] == 1: print(m.type, m.text[:1500])
        page.on("console", heard)
        page.on("pageerror", lambda e: print("PAGE ERROR", str(e)[:1500], (e.stack or "")[:600]))
        t = time.time()
        page.goto(url, wait_until="commit")
        if a.slow: page.wait_for_timeout(900), SHOTS.mkdir(exist_ok=True), page.screenshot(path=str(SHOTS / "loading.jpg"), type="jpeg", quality=88)
        try:
            page.wait_for_function("globalThis.grinder?.ready", timeout=60000)
            print(f"ready in {time.time() - t:.1f} s")
        except Exception as e:
            print("NOT READY", str(e)[:200])
        SHOTS.mkdir(exist_ok=True)
        for s in a.steps or ["wait:2", "shot:look"]:
            k, _, v = s.partition(":")
            if k == "wait": page.wait_for_timeout(float(v) * 1000)
            elif k == "key": page.keyboard.press(v)
            elif k == "shot":  # held still meanwhile, or a machine without a graphics chip never gets round to it
                page.evaluate("grinder.hold?.(true)"), page.screenshot(path=str(SHOTS / f"{v}.jpg"), type="jpeg", quality=88), page.evaluate("grinder.hold?.(false)")
            elif k == "eval": print(json.dumps(page.evaluate(v))[:3000])
            elif k == "js": print(json.dumps(page.evaluate(Path(v).read_text(encoding="utf-8")))[:3000])
            elif k == "tap": page.click(v)
            elif k == "frames": print(json.dumps(page.evaluate("""(s) => new Promise((ok) => { const l = [], t0 = performance.now(); let p = t0; const f = (t) => { l.push(t - p), (p = t); if (t - t0 < s * 1000) requestAnimationFrame(f); else { l.shift(), l.sort((a, b) => a - b); const q = (x) => +l[Math.floor(l.length * x)].toFixed(1); ok({ frames: l.length, middle: q(.5), p95: q(.95), p99: q(.99), worst: q(.9999), mb: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), ...grinder.stats() }); } }; requestAnimationFrame(f); })""", float(v))))
            elif k == "stats": print(json.dumps(page.evaluate("grinder.stats()")))
        b.close()


main()
