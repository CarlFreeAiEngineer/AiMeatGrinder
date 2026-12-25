#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx"]
# ///
"""Paint the raw surface pictures once with an image service (fal.ai, about 3 cents each).

Usage: uv run paint_textures.py [name ...]     (no names: those missing from raw/)
The pictures land in raw/ (not in Git); make_textures.py turns them into the game's materials.
"""
import subprocess, sys, concurrent.futures as cf
from pathlib import Path
import httpx

RAW = Path(__file__).with_name("raw")
FLAT = ("Seamless tileable game texture, photographed perfectly straight on, orthographic, filling the whole frame edge to edge, "
        "flat even diffuse lighting, no cast shadows, no perspective, no vignette, no text, photoreal, extremely detailed, 8k scan. ")
WANT = {
  "iron": "Close view of a full surface of overlapping black wrought iron plates of different sizes joined by rows of rivets, covering the entire square picture edge to edge with no background, oily, scratched, worn edges, a little rust in the seams.",
  "rust": "Thick sheet iron heavily rusted, orange brown and dark maroon flaking layers, bubbled paint remains, drip stains.",
  "flesh": "A wall of living raw flesh, glistening dark red and pink muscle and sinew grown over itself in folds, blue and purple veins, white tendons, wet.",
  "membrane": "Macro photograph of one continuous sheet of stretched pale sickly leathery skin covering the entire picture, irregular branching network of dark purple veins under it, bruises, long healed scars with crude stitches, wrinkles.",
  "bone": "A densely packed wall of animal bones, ribs, vertebrae, long bones, jaws and fangs jumbled in every direction and cemented together, no human skulls, dirty ivory and brown with black grime in the gaps.",
  "tread": "Heavy cast iron factory floor plate with a raised pattern of short crossed bars, dirty, oily, worn, dark, dried stains.",
  "brick": "Furnace wall of big sooty fire bricks, scorched black and deep brown red, cracked, slag and clinker melted over some bricks.",
  "tile": "Old cracked abattoir wall of small square ceramic tiles, dirty off white and pale green, brown grime in the joints, some tiles missing showing grey concrete.",
  "copper": "Copper sheet eaten by acid, green and turquoise verdigris crust, black pits, bare orange metal patches, drip streaks.",
  "machine": "Dense wall of dark iron machinery, pipes, cables, valves, gears and flanges packed tightly together, oily and rusty, seen straight on.",
  "slab": "Top down flat scan of dark grey worn concrete covering the entire picture, seen exactly from above, stained with oil and rust, fine cracks, scratches, gravel showing through, matte.",
  "mince": "Ground raw meat mixed with bone splinters and dark blood, coarse, wet, dark red.",
  "muscle": "Macro of the surface of raw striated muscle, hundreds of very fine parallel deep red fibres all running straight up and down, thin white fascia streaks and small veins between them, no gaps, uniform depth.",
  "hide": "Macro photograph of thick leathery animal skin surface filling the whole picture, grey brown, a dense web of deep wrinkles, folds, warts and old scars, no animal visible, just skin.",
  "chitin": "Macro photograph of a surface of dark glossy horny scales and plates of irregular size tightly interlocked like armour, black brown with dull red edges, pitted and scratched, covering the entire picture, no insects.",
}


def key() -> str:
    out = subprocess.run(["uv", "run", str(Path.home() / "creds/creds.py"), "get", "passwords/fal.ai-api-key"], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def paint(name: str, auth: str) -> str:
    body = {"prompt": FLAT + WANT[name], "image_size": {"width": 2048, "height": 2048}, "num_images": 1, "enable_safety_checker": False}
    r = httpx.post("https://fal.run/fal-ai/bytedance/seedream/v4/text-to-image", json=body, headers={"Authorization": f"Key {auth}"}, timeout=300)
    if r.status_code != 200:
        return f"{name}: {r.status_code} {r.text[:300]}"
    data = httpx.get(r.json()["images"][0]["url"], timeout=120).content
    (RAW / f"{name}.png").write_bytes(data)
    return f"{name}: {len(data) // 1024} KB"


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    names = sys.argv[1:] or [n for n in WANT if not (RAW / f"{n}.png").exists()]
    auth = key()
    with cf.ThreadPoolExecutor(5) as pool:
        for line in pool.map(lambda n: paint(n, auth), names):
            print(line, flush=True)
