"""Keep the field copy of the original FC interior tileset byte-identical."""
import argparse
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[2] / 'client/assets/maps/r01_interiors'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify the field copy')
    check = parser.parse_args().check
    original = (SOURCE / 'interior.png').read_bytes()
    target = SOURCE / 'interior_field.png'
    if target.is_file() and target.read_bytes() == original:
        print('Field interior atlas is current.')
    elif check:
        parser.exit(1, 'The field interior atlas differs from the original-pixel atlas.\n')
    else:
        target.write_bytes(original)


if __name__ == '__main__':
    main()
