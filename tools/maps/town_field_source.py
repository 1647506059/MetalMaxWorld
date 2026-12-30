"""References to existing FC pixels used by the Chapter One town layouts."""

from dataclasses import dataclass


@dataclass(frozen=True)
class WallSource:
    role: str
    column: int
    first_row: int
    secondary: tuple[int, int, int] | None = None


@dataclass(frozen=True)
class SourceTile:
    original_id: int
    name: str
    walk: bool
    drive: bool
    collision: bool
    clear: tuple = ()
    door_side: str = ''
    wall: WallSource | None = None


SAND = (254, 209, 142, 255)
GRASS = (121, 202, 16, 255)
GRAY = (161, 161, 161, 255)
SHADE = (88, 88, 88, 255)

# The bank order is the same N/E/S/W exposure mask as the existing world
# atlas. Values are original IDs from world_r01_streamed/original-art-provenance.json.
BANKS = (15, 35, 112, 344, 39, 547, 47, 545, 13, 31, 677, 398, 85, 218, 154, 1040)


def source_tiles():
    tiles = {}

    def put(gid, original_id, name, walk=False, drive=False, collision=True, clear=(), door_side='', wall=None):
        if gid in tiles:
            raise ValueError(f'Duplicate town GID {gid}')
        tiles[gid] = SourceTile(original_id, name, walk, drive, collision, clear, door_side, wall)

    def stamp(first, name, rows, path=None):
        width = len(rows[0])
        for y, row in enumerate(rows):
            if len(row) != width:
                raise ValueError(f'Inconsistent width in {name}')
            for x, original_id in enumerate(row):
                walk, drive, collision = path(x, y) if path else (False, False, True)
                put(first+y*width+x, original_id, f'{name}_{x}_{y}', walk, drive, collision)

    def cutaway(first, name, floor, furnishings, vehicle_apron=False):
        # The perimeter uses the same original metal wall family in all four directions.
        # Rear-corner variants face inward; the inner furnishing cells never replace a wall.
        stamp(first, name, (
            (40, 8, 8, 36),
            (111, *furnishings, 116),
            (34, floor, floor, 63),
            (235, floor, floor, 235),
        ), lambda x, y: (x in (1, 2) and y >= 2, vehicle_apron and x in (1, 2) and y == 3, True))

    def garage(first, name, equipment):
        # Gray floor runs from the rear service area to the open two-cell bay.
        # The machines and plates sit on the sides of that route.
        stamp(first, name, (
            (40, 8, 8, 8, 8, 36),
            (111, equipment[0], 89, 89, equipment[1], 116),
            (111, 142, 90, 90, 142, 116),
            (235, 235, 89, 89, 235, 235),
        ), lambda x, y: (x in (2, 3) and y >= 1, x in (2, 3) and y >= 1, True))

    stamp(414, 'wood_home', ((526, 528, 534), (589, 607, 615), (69, 198, 69)))
    cutaway(423, 'rust_equipment', 133, (282, 210))
    cutaway(439, 'rust_tools', 32, (222, 23))
    cutaway(455, 'rust_guild', 114, (273, 175), vehicle_apron=True)
    cutaway(471, 'rust_inn', 32, (21, 113))
    garage(487, 'zinc_garage', (169, 109))
    garage(511, 'father_repair', (196, 187))
    stamp(535, 'adobe_home', ((550, 528, 567), (615, 607, 589), (110, 198, 110)))

    for mask in range(16):
        put(544+mask, 857, f'dune_road_{mask}', True, True)
    for offset, original_id in enumerate((3, 26, 3, 26)):
        put(560+offset, original_id, f'pine_grass_{offset}', True, True)

    for gid, original_id, name, clear, overlay in (
        (564, 285, 'pine_canopy', (GRASS,), True),
        (565, 27, 'leaf_canopy', (GRASS,), True),
        (566, 163, 'stump', (SAND,), False),
        (567, 799, 'fence_h', (GRASS,), False),
        (568, 46, 'fence_v', (SAND,), False),
        (569, 148, 'fence_post', (SAND,), False),
        (570, 7, 'wood_stack', (SAND,), False),
        (571, 103, 'crate', (), False),
        (572, 220, 'stool', (GRAY,), False),
        (573, 174, 'well', (), False),
        (578, 175, 'noticeboard', (GRAY, SHADE), False),
        (579, 23, 'counter', (), False),
        (580, 222, 'tool_counter', (), False),
        (581, 21, 'bed', (), False),
        (582, 24, 'stove', (), False),
        (583, 187, 'drum', (GRAY,), False),
        (584, 568, 'cactus', (SAND,), False),
        (585, 216, 'desert_rock', (SAND,), False),
        (586, 247, 'threshold', (), True),
        (587, 187, 'scrap_wheel', (GRAY,), False),
    ):
        # The three low bollards admit pedestrians. Continuous fences stay solid.
        put(gid, original_id, name, overlay or name == 'fence_post', overlay, not overlay, clear)

    stamp(574, 'dune_shade', ((224, 224), (46, 46)), lambda x, y: (y > 0, y > 0, y == 0))
    cutaway(588, 'dune_inn', 114, (21, 113))
    cutaway(604, 'dune_tools', 32, (222, 23))
    cutaway(620, 'dune_equipment', 133, (282, 210))
    cutaway(636, 'pine_tools', 32, (222, 23))
    cutaway(652, 'pine_equipment', 32, (282, 210))
    cutaway(668, 'pine_inn', 32, (21, 113))

    for first, name, ids, walk, drive in (
        (684, 'classic_sand', (0, 11, 0, 11), True, True),
        (688, 'rust_plaza', (90, 89, 90, 1331), True, True),
        (692, 'rust_grass', (3, 26, 3, 26), True, True),
        (696, 'town_water', (15, 15, 15, 15), False, False),
        (700, 'town_bank', BANKS, False, False),
        (716, 'town_footpath', (0,)*16, True, True),
        (732, 'town_dirt_lane', (0,)*16, True, True),
    ):
        for index, original_id in enumerate(ids):
            put(first+index, original_id, f'{name}_{index}', walk, drive)

    put(748, 230, 'parking_bay', True, True, False)

    # Individual FC cells shared by the authored room plans. Keep the older
    # building stamps intact for maps that still use their GIDs.
    for gid, original_id, name in (
        (749, 40, 'room_back_west'),
        (750, 8, 'room_back'),
        (751, 36, 'room_back_east'),
        (752, 111, 'room_wall_west'),
        (753, 116, 'room_wall_east'),
        (754, 34, 'room_end_west'),
        (755, 63, 'room_end_east'),
        (756, 235, 'room_front_jamb'),
        (757, 6, 'room_facade_west'),
        (758, 12, 'room_facade_east'),
        (765, 142, 'garage_side_panel'),
        (766, 21, 'room_bed_head'),
        (767, 25, 'room_round_table'),
        (769, 183, 'room_cushioned_seat'),
        (770, 23, 'room_cabinet'),
        (771, 192, 'room_stocked_shelf'),
        (772, 77, 'room_equipment_rack'),
        (773, 222, 'room_tools_bin'),
        (774, 273, 'room_service_desk'),
        (775, 113, 'room_inn_sign'),
        (776, 175, 'room_guild_poster'),
        (777, 240, 'room_tools_sign'),
        (778, 210, 'room_equipment_sign'),
        (779, 169, 'garage_service_machine'),
        (780, 129, 'room_metal_counter'),
        (781, 68, 'room_cooking_range'),
        (782, 174, 'room_water_pot'),
        (783, 103, 'room_storage_crate'),
        (784, 185, 'room_drawer'),
        (786, 526, 'timber_roof_west'),
        (787, 528, 'timber_roof'),
        (788, 534, 'timber_roof_east'),
        (789, 128, 'room_partition_horizontal'),
        (790, 550, 'adobe_roof_west'),
        (791, 528, 'adobe_roof'),
        (792, 567, 'adobe_roof_east'),
        (793, 37, 'room_partition_brick'),
        (794, 109, 'room_partition_grille'),
        (795, 28, 'room_bed_foot'),
    ):
        put(gid, original_id, name)

    for gid, original_id, name, drive in (
        (759, 32, 'room_floor_wood', True),
        (760, 114, 'room_floor_checker', True),
        (761, 133, 'room_floor_tile', True),
        (762, 857, 'room_floor_clay', True),
        (763, 89, 'garage_floor_light', True),
        (764, 90, 'garage_floor_plain', True),
        (785, 108, 'room_rug', True),
    ):
        put(gid, original_id, name, True, drive)
    put(768, 220, 'room_stool', clear=(GRAY,))

    put(796, 26, 'yard_grass_walk', True, True)

    # Each facade row is an independent left/middle/right group. Repeat the
    # middle cell to fit the building and replace the lower center with a door.
    for first, material, rows in (
        (797, 'timber', ((526, 528, 534), (589, 607, 615), (69, 284, 69))),
        (807, 'adobe', ((550, 528, 567), (589, 607, 615), (110, 224, 110))),
        (817, 'steel', ((6, 8, 12), (34, 188, 63), (59, 142, 63))),
    ):
        for y, row in enumerate(rows):
            level = ('roof', 'wall', 'lower_wall')[y]
            for x, original_id in enumerate(row):
                role = ('west', 'middle', 'east')[x]
                put(first+y*3+x, original_id, f'exterior_{material}_{level}_{role}')

    put(806, 135, 'exterior_timber_door', True, True)
    put(816, 606, 'exterior_adobe_door', True, True)
    put(826, 484, 'exterior_garage_open_west', True, True, door_side='west')
    put(827, 484, 'exterior_garage_open_east', True, True, door_side='east')

    # Local source ID, native column and row from which the eight-pixel wall
    # rail is sampled. A single profile governs every piece of each material.
    timber = (528, 1, 8)
    adobe = (606, 8, 0)
    steel = (8, 8, 0)
    wall_roles = ('north_west', 'north', 'north_east', 'west', 'east', 'south_west', 'south',
                  'south_east', 'jamb_west', 'jamb_east', 'divider_h', 'divider_v')
    for first, name, source in ((828, 'timber', timber), (840, 'adobe', adobe), (852, 'steel', steel)):
        original_id, column, first_row = source
        for offset, role in enumerate(wall_roles):
            put(first+offset, original_id, f'{name}_room_wall_{role}', wall=WallSource(role, column, first_row))

    for gid, name, role, primary, secondary in (
        (864, 'timber_to_steel_north', 'north', timber, steel),
        (865, 'steel_to_timber_north', 'north', steel, timber),
        (866, 'timber_to_steel_south', 'south', timber, steel),
        (867, 'steel_to_timber_south', 'south', steel, timber),
        (868, 'timber_to_steel_north_tee', 'north_tee', timber, steel),
        (869, 'timber_to_steel_south_tee', 'south_tee', timber, steel),
        (870, 'timber_to_steel_divider', 'divider_v', timber, steel),
        (871, 'timber_to_steel_divider_south_cap', 'divider_end_south', timber, steel),
        (872, 'timber_to_steel_divider_north_cap', 'divider_end_north', timber, steel),
        (873, 'timber_to_steel_west_jamb_tee', 'jamb_west_tee', timber, steel),
    ):
        original_id, column, first_row = primary
        put(gid, original_id, name, wall=WallSource(role, column, first_row, secondary))

    # The open frame is shown only in projection after a registered box is looted.
    put(874, 551, 'open_crate')

    if sorted(tiles) != list(range(414, 875)):
        raise ValueError('Town GIDs must occupy a stable, contiguous range')
    return tiles
