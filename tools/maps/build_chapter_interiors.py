"""Compose the chapter's authored interiors from original FC background tiles.

The original snapshot supplies every visible pixel. Walk, Drive, Events, scene
dimensions and tile coordinates come from the existing TMJ files.
"""
import argparse
import hashlib
import io
import json
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'client/assets/maps/r01_interiors'
REFERENCE = ROOT / 'art/world_r01_streamed/references/metal-max-pixels.json'
PREVIEW = ROOT / 'docs/previews/chapter01'
LAYERS = ('Ground', 'Roads', 'Structures', 'Decor', 'Occlusion')
TILE, STRIDE, COLUMNS = 16, 34, 16


@dataclass(frozen=True)
class Stamp:
    index: int
    crop: tuple[int, int, int, int] | None = None
    offset: tuple[int, int] = (0, 0)
    rotation: int = 0


# Use one profile for horizontal lips, returns and corners. The north wall is
# taller at its floor-facing edge, as in the original industrial cutaways.
NORTH_FACE = Stamp(433)
SOUTH_CAP = Stamp(433, (0, 7, 16, 12))
WEST_RETURN = Stamp(433, (4, 0, 9, 16), (11, 0), 270)
EAST_RETURN = Stamp(433, (7, 0, 12, 16), rotation=90)
NORTH_WEST_JOINT = Stamp(433, (11, 0, 16, 16), (11, 0))
NORTH_EAST_JOINT = Stamp(433, (0, 0, 5, 16))
SOUTH_WEST_JOINT = Stamp(433, (11, 7, 16, 12), (11, 0))
SOUTH_EAST_JOINT = Stamp(433, (0, 7, 5, 12))
TRACK_NORTH = Stamp(936, (0, 0, 16, 6), (0, 10))
TRACK_SOUTH = Stamp(936, (0, 0, 16, 6))
SILL_WEST = Stamp(128, (7, 0, 11, 16), (6, 0), 270)
SILL_EAST = Stamp(128, (7, 0, 11, 16), (5, 0), 90)
SILL_FOOT = Stamp(128, (0, 7, 16, 11), (0, 6))
FLOOR_GRATE = Stamp(497, (1, 2, 15, 14), (1, 2))
SHORT_STRIPE = Stamp(736, (0, 0, 16, 5), (0, 11))
LEDGER = Stamp(1036, (3, 2, 13, 12), (3, 2))
PLAN = Stamp(1071, (3, 3, 13, 13), (3, 2))


def wall_return_span(on_right, top, bottom):
    profile = WEST_RETURN if on_right else EAST_RETURN
    left, _, right, _ = profile.crop
    return Stamp(profile.index, (left, top, right, bottom),
                 (profile.offset[0], top), profile.rotation)


def wall_rail(row, left, right):
    return Stamp(433, (0, 8, right - left, 9), (left, row))


def joined_wall_return(on_right, north, south):
    # Keep the side rail attached to both the cap and the tall wall face.
    top = 1 if north and not south else 0
    bottom = 13 if south and not north else TILE
    left, right = (11, 15) if on_right else (1, 5)
    rails = ([1] if north else []) + ([8, 12] if south else [])
    return (wall_return_span(on_right, top, bottom),
            *(wall_rail(row, left, right) for row in rails))


def outside_wall_corner(on_right, tall):
    # Exterior corners touch the horizontal course on the room side and
    # the vertical edge on the adjacent row. The seam turns at the same
    # x coordinate as that edge instead of stopping at the crop.
    if tall:
        profile = NORTH_WEST_JOINT if on_right else NORTH_EAST_JOINT
        top, bottom = 8, TILE
        rails = (8, 12)
    else:
        profile = SOUTH_WEST_JOINT if on_right else SOUTH_EAST_JOINT
        top, bottom = 0, 2
        rails = (1,)
    left, right = (14, TILE) if on_right else (0, 2)
    return (profile, wall_return_span(on_right, top, bottom),
            *(wall_rail(row, left, right) for row in rails))


def png(image):
    file = io.BytesIO()
    image.save(file, format='PNG')
    return file.getvalue()


def encode_json(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def property_(name, value, kind='string'):
    return {'name': name, 'type': kind, 'value': value}


class Atlas:
    def __init__(self):
        self.reference_bytes = REFERENCE.read_bytes()
        self.raw = json.loads(self.reference_bytes)
        self.palette = [((p >> 16) & 255, (p >> 8) & 255, p & 255, 255) for p in self.raw['palette']]
        self.ids = {}
        self.recipes = []
        self.sources = {}
        self.images = []
        self.tiles = []

    def gid(self, stamp):
        if isinstance(stamp, int):
            stamp = Stamp(stamp)
        recipe = stamp if isinstance(stamp, tuple) else (stamp,)
        existing = self.ids.get(recipe)
        if existing is not None:
            return existing
        image = Image.new('RGBA', (TILE, TILE))
        for part in recipe:
            self.paste(image, part)
        gid = len(self.images) + 1
        self.ids[recipe] = gid
        self.recipes.append(recipe)
        self.images.append(image)
        provenance = [property_('nativePixelSha256', hashlib.sha256(image.tobytes()).hexdigest())]
        if len(recipe) == 1:
            stamp = recipe[0]
            provenance.insert(0, property_('fcSourceTile', stamp.index, 'int'))
            if stamp.rotation:
                provenance.append(property_('rotateCCW', stamp.rotation, 'int'))
            if stamp.crop:
                provenance.extend((property_('cropLTRB', ','.join(map(str, stamp.crop))),
                                   property_('destinationXY', ','.join(map(str, stamp.offset)))))
        else:
            source_recipe = [{'tile': p.index, 'cropLTRB': p.crop, 'destinationXY': p.offset, 'rotateCCW': p.rotation}
                             for p in recipe]
            provenance.extend((
                property_('fcSourceTiles', ','.join(str(i) for i in sorted({p.index for p in recipe}))),
                property_('fcCompositeRecipe', json.dumps(source_recipe, separators=(',', ':'))),
            ))
        self.tiles.append({'id': gid - 1, 'type': f'fc.interior.{recipe[0].index}.{gid}', 'properties': provenance})
        return gid

    def paste(self, image, stamp):
        key = (stamp.index, stamp.rotation)
        source = self.sources.get(key)
        if source is None:
            source = self.decode(stamp)
            self.sources[key] = source
        if stamp.crop:
            source = source.crop(stamp.crop)
        image.alpha_composite(source, stamp.offset)

    def decode(self, stamp):
        source = Image.new('RGBA', (TILE, TILE))
        source.putdata([self.palette[p] for p in self.raw['tiles'][stamp.index]])
        if stamp.rotation == 90:
            return source.transpose(Image.Transpose.ROTATE_90)
        if stamp.rotation == 270:
            return source.transpose(Image.Transpose.ROTATE_270)
        return source

    def export(self):
        rows = (len(self.images) + COLUMNS - 1) // COLUMNS
        atlas = Image.new('RGBA', (COLUMNS * STRIDE, rows * STRIDE))
        for i, source in enumerate(self.images):
            cell = source.resize((TILE * 2, TILE * 2), Image.Resampling.NEAREST)
            # Duplicate the last source pixel into Tiled's one-pixel gutter.
            padded = Image.new('RGBA', (STRIDE, STRIDE))
            padded.paste(cell, (1, 1))
            for y in range(STRIDE):
                cy = min(31, max(0, y - 1))
                padded.putpixel((0, y), cell.getpixel((0, cy)))
                padded.putpixel((33, y), cell.getpixel((31, cy)))
            for x in range(1, 33):
                padded.putpixel((x, 0), cell.getpixel((x - 1, 0)))
                padded.putpixel((x, 33), cell.getpixel((x - 1, 31)))
            atlas.paste(padded, (i % COLUMNS * STRIDE, i // COLUMNS * STRIDE))
        metadata = dict(type='tileset', version=1.4, tiledversion='1.4.3', name='chapter01_fc_interior',
                        tilewidth=32, tileheight=32, spacing=2, margin=1, columns=COLUMNS,
                        tilecount=len(self.images), image='interior.png', imagewidth=atlas.width, imageheight=atlas.height,
                        properties=[
                            property_('fcSource', self.raw['source']),
                            property_('fcCommit', self.raw['commit']),
                            property_('originalArt', self.raw['originalArt']),
                            property_('upstreamDataCredit', self.raw['upstreamDataCredit']),
                            property_('repositorySnapshot', REFERENCE.relative_to(ROOT).as_posix()),
                            property_('repositorySnapshotSha256', hashlib.sha256(self.reference_bytes).hexdigest()),
                        ], tiles=self.tiles)
        return atlas, metadata


class Room:
    def __init__(self, source, atlas):
        layers = {layer['name']: layer for layer in source['layers']}
        self.width, self.height = source['width'], source['height']
        self.walk = layers['Walk']['data']
        self.layers = {name: [0] * (self.width * self.height) for name in LAYERS}
        self.events = {o['name']: (round(o['x'] / source['tilewidth']), round(o['y'] / source['tileheight']))
                       for o in layers['Events']['objects']}
        self.atlas = atlas

    def open(self, x, y):
        return 0 <= x < self.width and 0 <= y < self.height and bool(self.walk[y * self.width + x])

    def put(self, layer, x, y, stamp):
        if not (0 <= x < self.width and 0 <= y < self.height):
            raise ValueError(f'{layer} tile outside map: {x}, {y}')
        self.layers[layer][y * self.width + x] = self.atlas.gid(stamp)

    def row(self, layer, x, y, stamps):
        for dx, stamp in enumerate(stamps):
            self.put(layer, x + dx, y, stamp)

    def props(self, layer, placements):
        for x, y, stamp in placements:
            self.put(layer, x, y, stamp)

    def at_event(self, layer, name, stamp, dx=0, dy=0):
        x, y = self.events[name]
        self.put(layer, x + dx, y + dy, stamp)

    def trim(self, layer, x, y, stamp):
        gid = self.layers[layer][y * self.width + x]
        pieces = self.atlas.recipes[gid - 1] if gid else ()
        self.put(layer, x, y, (*pieces, stamp))

    def shell(self, floor):
        for y in range(self.height):
            for x in range(self.width):
                opened = self.open(x, y)
                self.put('Ground', x, y, floor(x, y) if opened else 249)
                if opened:
                    continue
                west, east = self.open(x - 1, y), self.open(x + 1, y)
                north, south = self.open(x, y - 1), self.open(x, y + 1)
                face = []
                if south:
                    face.append(NORTH_FACE)
                if north:
                    face.append(SOUTH_CAP)
                if east:
                    face.extend(joined_wall_return(True, north, south))
                if west:
                    face.extend(joined_wall_return(False, north, south))
                if not south:
                    if not east and self.open(x + 1, y + 1):
                        face.extend(outside_wall_corner(True, tall=True))
                    if not west and self.open(x - 1, y + 1):
                        face.extend(outside_wall_corner(False, tall=True))
                if not north:
                    if not east and self.open(x + 1, y - 1):
                        face.extend(outside_wall_corner(True, tall=False))
                    if not west and self.open(x - 1, y - 1):
                        face.extend(outside_wall_corner(False, tall=False))
                if face:
                    self.put('Structures', x, y, tuple(face))

    def mount(self, x, y, fixture):
        """Mount equipment within the wall face, leaving the joined rails exposed."""
        walled = not self.open(x, y)
        left = 5 if walled and self.open(x - 1, y) else 1
        right = 11 if walled and self.open(x + 1, y) else 15
        self.trim('Structures', x, y, Stamp(fixture, (left, 0, right, 8), (left, 0)))

    def mount_row(self, x, y, fixtures):
        for dx, fixture in enumerate(fixtures):
            self.mount(x + dx, y, fixture)

    def horizontal_opening(self, x, y, east, sill=True):
        """Two-cell portal mouth in the wall, with jambs outside the tank lane."""
        wall_x = x + (1 if east else -1)
        for dy in (0, 1):
            # The dark recess is outside the collision grid. Keep the inset door sill clear.
            self.layers['Structures'][(y + dy) * self.width + wall_x] = 0
            if sill:
                self.put('Roads', x, y + dy, SILL_EAST if east else SILL_WEST)
        for dy, corner in ((-1, NORTH_WEST_JOINT if east else NORTH_EAST_JOINT),
                           (2, SOUTH_WEST_JOINT if east else SOUTH_EAST_JOINT)):
            self.trim('Structures', wall_x, y + dy, corner)
            self.trim('Structures', wall_x, y + dy, Stamp(128, (0, 8, 16, 12), (0, 8 if dy < 0 else 0)))

    def foot_opening(self, x, y):
        # The shell has already joined the side jambs into the adjacent walls.
        self.put('Roads', x, y, SILL_FOOT)

    def occlude_border(self):
        """Cover sprite overhang at the corners and wall edges of walking cells."""
        for y in range(self.height):
            for x in range(self.width):
                if self.open(x, y) or not any(self.open(x + dx, y + dy)
                                               for dy in (-1, 0, 1) for dx in (-1, 0, 1)):
                    continue
                i = y * self.width + x
                # Copy the rendered border, including the opaque void beneath a thin wall cap.
                gids = [self.layers[name][i] for name in LAYERS]
                parts = tuple(part for gid in gids if gid for part in self.atlas.recipes[gid - 1])
                self.put('Occlusion', x, y, parts)

    def ramp(self):
        """Align the original deck, raised lip and landing to the vehicle draw height."""
        x, y = self.events['portal.r01.surface']
        start, end = x * TILE - 28, x * TILE + 10
        low_edge = y * TILE
        self.horizontal_opening(x + 1, y, east=True, sill=False)
        tiles = defaultdict(list)

        def run(px, top, bottom, material):
            tx, dx = divmod(px, TILE)
            while top < bottom:
                ty, dy = divmod(top, TILE)
                source_y = top % TILE
                length = min(bottom - top, TILE - source_y, TILE - dy)
                crop = (dx, source_y, dx + 1, source_y + length)
                tiles[(tx, ty)].append(Stamp(material, crop, (dx, dy)))
                top += length

        # The tested crest is 11 native pixels above the approach. The dark
        # face below the slope joins the floor and exposes the landing edge.
        for px in range((x - 3) * TILE, (x + 2) * TILE):
            rise = round(11 * max(0, min(1, (px - start) / (end - start))))
            deck_top = low_edge - rise
            deck_bottom = deck_top + 2 * TILE
            if rise:
                run(px, deck_bottom, low_edge + 2 * TILE, 1116)
            run(px, deck_top, deck_bottom, 713 if start <= px < end else 90)
            if px >= start:
                run(px, deck_top, deck_top + 2, 936)
                run(px, deck_bottom - 2, deck_bottom, 936)
            if px in (start, start + 1, end, end + 1, (x + 2) * TILE - 2, (x + 2) * TILE - 1):
                run(px, deck_top + 2, deck_bottom - 2, 1351)
        for (tx, ty), pieces in tiles.items():
            self.put('Roads', tx, ty, tuple(pieces))
        # Carry both lips into the solid gate jamb instead of ending in black.
        self.trim('Structures', x + 2, y - 1, Stamp(936, (0, 5, 12, 7), (0, 5)))
        self.trim('Structures', x + 2, y + 1, Stamp(1116, (0, 5, 12, 16), (0, 5)))
        self.put('Decor', x - 3, y + 1, 1255)

    def compose(self):
        image = Image.new('RGBA', (self.width * TILE, self.height * TILE))
        for data in self.layers.values():
            for i, gid in enumerate(data):
                if gid:
                    cell = self.atlas.images[gid - 1]
                    image.alpha_composite(cell, (i % self.width * TILE, i // self.width * TILE))
        return image.convert('RGB')


def lab_floor(x, y):
    if y >= 12:
        return 713 if (x * 3 + y) % 11 == 0 else 90
    if x < 10:
        return 384 if (y in (3, 8) and x < 9) or x == 9 else 90
    if x >= 25:
        return 713 if (5 * x + y) % 4 == 0 else 90
    return 713 if (x + 3 * y) % 9 == 0 else 90


def lift_platform(room, cabin, opens_west):
    x, y = room.events[cabin]
    if not all(room.open(tx, ty) for tx in range(x - 1, x + 2) for ty in range(y - 1, y + 2)):
        raise ValueError(f'Lift berth crosses blocked terrain: {cabin}')

    for ty in range(y - 1, y + 2):
        room.row('Roads', x - 1, ty, [803, 803, 803])
    room.put('Roads', x, y, (Stamp(803), Stamp(936, (2, 2, 14, 14), (2, 2))))

    # Short rails enclose the deck on three sides. Its striped threshold lines
    # up with the opening players enter on the lower floor or leave upstairs.
    lip_start = Stamp(1189, (0, 0, 16, 4), (0, 0))
    lip_end = Stamp(1189, (0, 0, 16, 4), (0, 12))
    for tx in range(x - 1, x + 2):
        room.put('Decor', tx, y - 1, lip_start)
        room.put('Decor', tx, y + 1, lip_end)

    entrance = x - 1 if opens_west else x + 1
    rear = x + 1 if opens_west else x - 1
    entrance_left = 0 if opens_west else 12
    stripe_rotation = 90 if opens_west else 270
    stripe = Stamp(736, (entrance_left, 0, entrance_left + 4, 16), (entrance_left, 0), stripe_rotation)
    room.put('Decor', entrance, y, stripe)

    rear_left = 16 - entrance_left - 4
    rear_rail = Stamp(433, (rear_left, 0, rear_left + 4, 16), (rear_left, 0), 90)
    for ty in range(y - 1, y + 2):
        room.trim('Decor', rear, ty, rear_rail)
    room.trim('Decor', rear, y, Stamp(169, (3, 2, 12, 11), (4, 3)))


def lab_isolation_room(room):
    x, y = room.events['concealed.r01.isolation']
    room.mount_row(x, y - 1, [1189, 128, 433, 1245, 433, 128, 433, 1245, 433])
    room.props('Structures', [(x + 3, y + 1, 1707), (x + 7, y + 1, 141)])
    # The striped inset and the existing sill mark the same two-cell opening.
    # The jambs remain in the shell; only the equipment and floor beyond them
    # are concealed while the isolation gate is locked.
    threshold = (Stamp(803), Stamp(736, (0, 0, 4, 16), rotation=90))
    for ty in (y + 2, y + 3):
        room.row('Roads', x, ty, [threshold, 803])
    room.props('Roads', [(x + dx, y, FLOOR_GRATE) for dx in (2, 3, 6, 7)])
    room.row('Roads', x + 6, y + 4, [803, 803, 803])
    lift_platform(room, 'lift_lower_cabin', opens_west=True)


def laboratory(room):
    room.shell(lab_floor)
    room.mount_row(2, 2, [583, 583, 583, 433, 129, 130, 283, 128])
    room.put('Structures', 4, 4, 61)
    room.at_event('Structures', 'chapter.r01.record', 223)
    room.at_event('Decor', 'chapter.r01.toolbag', 465)
    room.row('Roads', 10, 6, [132] * 3)
    x, y = room.events['gate.r01.escape']
    room.mount(x, y - 1, 188)
    for dy in (0, 1):
        room.put('Roads', x, y + dy, SILL_EAST)

    # Window glass and console cases are mounted above the same wall rail.
    room.mount_row(13, 2, [129, 1073, 1073, 309, 1073, 1073, 131])
    room.props('Structures', [(16, 3, 141), (18, 3, 168)])
    # Register the shared grate before room-specific tiles to preserve its map GID.
    room.atlas.gid(FLOOR_GRATE)
    # Fixed junction mounted just above the cable that the field presenter repairs.
    x, y = room.events['chapter.r01.hazard']
    room.trim('Structures', x, y - 1, Stamp(141, (3, 1, 13, 8), (3, 1)))

    lab_isolation_room(room)

    # Maintenance hangar. Fixed machinery sits against the wall and behind the pit lip.
    room.mount_row(21, 11, [1793, 129, 130, 131, 433, 433, 1793, 433,
                           433, 1275, 433, 130, 131, 433, 1275, 433])
    room.props('Structures', [(24, 12, 131), (25, 12, 169)])
    # Keep the shared original barrel's GID for the assembly floor.
    room.atlas.gid(360)
    lift_platform(room, 'lift_upper_cabin', opens_west=False)
    room.at_event('Decor', 'chapter.r01.power', Stamp(141, (3, 1, 13, 10), (3, 1)))
    room.at_event('Decor', 'chapter.r01.tank_terminal', Stamp(223, (2, 1, 14, 10), (2, 1)))
    room.row('Roads', 25, 17, [TRACK_NORTH] * 9)
    room.row('Roads', 25, 19, [TRACK_SOUTH] * 9)
    room.row('Roads', 22, 18, [FLOOR_GRATE, FLOOR_GRATE, FLOOR_GRATE])
    room.props('Roads', [(26, 14, 656), (27, 14, 656), (27, 16, SHORT_STRIPE), (31, 16, SHORT_STRIPE)])
    x, y = room.events['portal.r01.lab_transfer']
    room.horizontal_opening(x + 1, y, east=True)
    room.put('Decor', x - 1, y, 976)


def factory_floor(x, y):
    if y <= 7:
        if y <= 5 and 26 <= x <= 33:
            return 857
        if y in (5, 6, 7) and x in (20, 27):
            return 446
        return 384 if y == 2 else 90
    if y in (13, 14):
        return 713 if (x + y) % 8 == 0 else 90
    return 713 if (3 * x + 5 * y) % 8 == 0 else 90


def factory(room):
    room.shell(factory_floor)
    room.mount_row(18, 1, [433, 130, 131, 433, 128, 129, 433, 434,
                           1622, 1622, 615, 1622, 607, 1622, 1622, 1622])
    room.at_event('Structures', 'chapter.r01.factory_switch', 181)
    room.at_event('Structures', 'chapter.r01.notebook', 867)
    room.at_event('Decor', 'chapter.r01.notebook', LEDGER)
    room.at_event('Structures', 'chapter.r01.plans', 866)
    room.at_event('Decor', 'chapter.r01.plans', PLAN)
    room.foot_opening(20, 7)
    room.put('Roads', 20, 7, 812)
    room.put('Roads', 20, 6, 803)
    room.foot_opening(27, 7)

    # Transfer airlock and a gate between the two rail yards.
    room.mount_row(2, 9, [1793, 129, 130, 131, 433, 434, 433, 128, 1275, 433, 434])
    room.props('Structures', [(4, 11, 360), (5, 11, 443), (6, 11, 170), (13, 11, 1793)])
    room.mount(15, 11, 1583)
    x, y = room.events['portal.r01.factory_lab']
    room.horizontal_opening(x - 1, y, east=False)
    room.at_event('Roads', 'chapter.r01.back_sign', 1048, dx=2, dy=1)
    room.row('Roads', 4, 12, [TRACK_NORTH] * 27)
    room.row('Roads', 4, 15, [TRACK_SOUTH] * 27)
    room.row('Roads', 12, 13, [132] * 3)
    room.row('Roads', 12, 14, [132] * 3)
    room.at_event('Roads', 'gate.r01.h07', SHORT_STRIPE, dy=3)

    # Recessed equipment and conveyor stay outside the usable vehicle floor.
    room.mount_row(16, 7, [1793, 130, 129, 131])
    room.mount_row(21, 7, [1200, 125, 125, 125, 125, 1200])
    room.mount_row(28, 7, [128, 433, 1793])
    room.props('Structures', [(17, 9, 141), (23, 9, 169), (29, 9, 177),
                              (31, 9, 1189), (32, 9, 360), (33, 9, 1793), (34, 9, 170)])
    room.row('Roads', 17, 10, [FLOOR_GRATE] * 5)
    room.row('Roads', 25, 10, [FLOOR_GRATE] * 4)
    room.put('Structures', 18, 17, 170)
    room.at_event('Decor', 'chapter.r01.cabinet', 803)
    room.row('Roads', 21, 18, [FLOOR_GRATE] * 5)

    room.ramp()


def update_file(path, data, check):
    if path.is_file() and path.read_bytes() == data:
        return
    if check:
        raise ValueError(f'Stale interior output: {path.relative_to(ROOT)}')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def update_sprite_frame(image_path, size, check):
    meta_path = image_path.with_suffix('.png.meta')
    metadata = json.loads(meta_path.read_text(encoding='utf-8'))
    frame = next(sub['userData'] for sub in metadata['subMetas'].values() if sub['importer'] == 'sprite-frame')
    width, height = size
    x, y = width / 2, height / 2
    frame.update(width=width, height=height, rawWidth=width, rawHeight=height)
    frame['vertices'].update(
        rawPosition=[-x, -y, 0, x, -y, 0, -x, y, 0, x, y, 0],
        uv=[0, height, width, height, 0, 0, width, 0], minPos=[-x, -y, 0], maxPos=[x, y, 0],
    )
    update_file(meta_path, encode_json(metadata), check)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify original tile selection, TMJ layers and padded atlas')
    check = parser.parse_args().check
    atlas = Atlas()
    rooms = {}
    for filename, preview, layout in [('Laboratory', 'laboratory', laboratory), ('AssemblyFloor', 'assembly-floor', factory)]:
        path = SOURCE / (filename + '.tmj')
        source = json.loads(path.read_text(encoding='utf-8'))
        room = Room(source, atlas)
        layout(room)
        rooms[filename] = (path, preview, source, room)
    for filename, (path, preview, source, room) in rooms.items():
        if filename == 'Laboratory':
            room.mount(36, 18, 360)
            room.occlude_border()
        for layer in source['layers']:
            if layer['name'] in room.layers:
                layer['data'] = room.layers[layer['name']]
        update_file(path, encode_json(source), check)
        update_file(PREVIEW / (preview + '.png'), png(room.compose()), check)
    image, metadata = atlas.export()
    data = png(image)
    update_file(SOURCE / 'interior.tsj', encode_json(metadata), check)
    for name in ('interior.png', 'interior_field.png'):
        path = SOURCE / name
        update_file(path, data, check)
        update_sprite_frame(path, image.size, check)
    print(f'{len(atlas.images)} provenanced FC tile stamps, {image.width} x {image.height} atlas.')


if __name__ == '__main__':
    main()
