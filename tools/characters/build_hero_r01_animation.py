"""Rebuild the current approved hero animation; discarded releases are not generated."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parents[2] / "art/characters/hero_r01/animation_v02/build_animation.py"), run_name="__main__")
