"""Fit edges from supplied native FC wall profiles to authored rooms."""

from PIL import Image


SIZE = 16
DEPTH = 8
DIVIDER_LEFT = 4


def wall_piece(role, primary, secondary=None):
    secondary = secondary or primary
    tile = Image.new('RGBA', (SIZE, SIZE))
    pixels = tile.load()

    if role in ('north_west', 'north_east', 'south_west', 'south_east'):
        # At each open edge the corner exposes exactly the adjoining profile.
        for y in range(DEPTH):
            for x in range(DEPTH):
                pixels[SIZE-DEPTH+x, SIZE-DEPTH+y] = primary[min(x, y)]
        if role == 'north_east':
            return tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if role == 'south_west':
            return tile.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        if role == 'south_east':
            return tile.transpose(Image.Transpose.ROTATE_180)
        return tile

    if role in ('divider_h', 'divider_v', 'divider_end_north', 'divider_end_south'):
        limits = {'divider_end_north': (4, SIZE), 'divider_end_south': (0, 12)}
        start, end = limits.get(role, (0, SIZE))
        for y in range(start, end):
            for x, color in divider_pixels(primary, secondary, depth_at_end(role, y)):
                pixels[x, y] = color
        return tile.transpose(Image.Transpose.TRANSPOSE) if role == 'divider_h' else tile

    north = role in ('north', 'west', 'east', 'north_tee')
    for x in range(SIZE):
        profile = primary if x < SIZE//2 else secondary
        cap_depth = SIZE-1-x if role in ('jamb_west', 'jamb_west_tee') else x if role == 'jamb_east' else DEPTH-1
        for depth in range(DEPTH):
            y = SIZE-DEPTH+depth if north else DEPTH-1-depth
            pixels[x, y] = profile[min(depth, cap_depth)]

    if role in ('north_tee', 'south_tee', 'jamb_west_tee'):
        # Extend the divider to the adjacent tile without changing the side seams.
        junction = range(SIZE-4, SIZE) if north else range(4)
        for y in junction:
            for x, color in divider_pixels(primary, secondary):
                pixels[x, y] = color

    if role == 'west':
        return tile.transpose(Image.Transpose.TRANSPOSE)
    if role == 'east':
        return tile.transpose(Image.Transpose.TRANSPOSE).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return tile


def divider_pixels(primary, secondary, end_depth=3):
    for x in range(DIVIDER_LEFT, SIZE-DIVIDER_LEFT):
        west = x < SIZE//2
        depth = x-DIVIDER_LEFT if west else SIZE-DIVIDER_LEFT-1-x
        yield x, (primary if west else secondary)[min(depth, end_depth)]


def depth_at_end(role, y):
    if role == 'divider_end_north':
        return min(3, y-4)
    if role == 'divider_end_south':
        return min(3, 11-y)
    return 3
