"""Import the project's equipment workbook into the four chapter source tables.
Uses only the standard library. Existing gameplay IDs, prices and story items survive a refresh.
"""
import csv
import io
from pathlib import Path
from decimal import Decimal
import xml.etree.ElementTree as ET
from zipfile import ZipFile

CLIENT = Path(__file__).resolve().parents[1]
SOURCE = CLIENT.parent / 'outputs/mm_fc/FC重装机兵装备与道具清单.xlsx'
DATA = CLIENT / 'config/chapter01'
SLOTS = {'身体':'armor', '头部':'head', '鞋':'legs', '手部':'arms', '护甲':'protector'}
TARGETS = {'单体':'single', '一组':'group', '全体':'all'}
FILES = ['personal-equipment', 'vehicle-equipment', 'personal-items', 'vehicle-supplies']
# Stable IDs are used by previous saves, the existing shop rows, loot and the battle atlas.
LEGACY = {
    '2A':'item.r01.default_sidearm', '09':'item.r01.default_workwear',
    '2B':'item.r01.carbine', '30':'item.r01.cluster_blaster', '0A':'item.r01.vest',
    '2D':'item.r02.short_rifle', '0C':'item.r02.dust_coat',
    '01':'item.r01.work_helmet', '1D':'item.r01.work_gloves', '11':'item.r01.rubber_boots',
    '18':'item.r01.impact_pad', '32':'item.pine.hunter_rifle', '34':'item.pine.rivet_blaster',
    '0B':'item.pine.hide_vest', '02':'item.pine.felling_helm', '36':'item.dune.caravan_rifle',
    '37':'item.dune.scattergun', '0D':'item.dune.plate', '03':'item.dune.goggles',
    '38':'item.dune.rail_rifle', '0E':'item.dune.guard',
    '79':'part.first_engine', '7A':'part.r01.cargo_engine', '7C':'part.pine.diesel',
    '7D':'part.dune.turbo', '7E':'part.dune.twin_turbo',
    '75':'part.first_control', '76':'part.r02.aux_control', '77':'part.pine.tracker', '78':'part.dune.rangefinder',
    '41':'item.first_main_gun', '42':'item.r01.long_cannon', '43':'item.pine.field_cannon',
    '44':'item.dune.heavy_cannon', '46':'item.dune.rail_cannon',
    '65':'item.r01.20mm', '66':'item.machine_gun', '68':'item.pine.chain_gun', '6A':'item.dune.twin_gun',
    '55':'item.missile', '56':'item.r01.impulse_bay', 'A9':'item.heal', 'C3':'item.r01.buffer_gel',
    'B4':'item.r01.salvage_probe', 'CA':'item.r01.repair_kit', 'CB':'item.r01.route_beacon',
    'CD':'item.repair', 'D2':'item.r01.armor_rinse'
}
# useId, effect, amount, exploration scope, battle scope
SUPPLIES = {
    '9D':('stimulant','stimulant',25,'','any'),
    'D9':('vehicle_extinguisher','extinguishVehicle',1,'','driving'),
    '9E':('extinguish','extinguish',1,'','any'),
    '9C':('bugle','rally',20,'','any'), '9F':('smoke','smoke',40,'','any'),
    'A9':('heal','restoreHp',100,'any','any'), 'AA':('dangshen','restoreHp',300,'any','any'),
    'AB':('ginseng','restoreHp',1000,'any','any'), 'AC':('elixir','restoreHp',4000,'any','any'),
    'AD':('spray','cleansePerson',1,'any','any'), 'C3':('cleanse_person','cleansePerson',1,'any','any'),
    'B1':('revive_pill','revivePerson',50,'any','any'), 'B5':('paralysis_cure','cureParalysis',1,'','any'),
    'CD':('repair','restoreSp',40,'nearVehicle','driving'), 'CE':('pag_eighty','restoreSp',80,'nearVehicle','driving'),
    'CF':('pag_large','restoreSp',200,'nearVehicle','driving'), 'D0':('pag_max','restoreSp',400,'nearVehicle','driving'),
    'D1':('medicine_kit','restoreHp',100,'nearVehicle','driving'), 'D2':('cleanse_vehicle','cleanseVehicle',1,'nearVehicle','driving'),
}
# Resale values only for additional items with a local market.
SELL = {'17':5,'9C':300,'9E':90,'9F':25,'B7':60,'BE':10,'C0':40,'DA':20,'D7':1100,
        'A1':17,'A2':12,'A3':10,'A4':40,'A5':15,'A6':21,'A7':1,'A8':6,'AE':90,'C4':120,
        'CC':24,'DB':280,'B2':25,'B5':15,'AA':35,'AB':100,'AC':240,'AD':105,'B0':300,'B3':15,'CE':38,'CF':92,'D0':180,'D1':600,
        '45':16000,'2C':50,'2E':160,'31':220,'1F':420,'1E':140,'12':160,'13':600,'19':1300,
        '04':1200,'15':2700,'1A':4000,'67':1600,'58':10500,'7B':300,'B8':300,'BF':500,'C5':200,'C6':100}

def read_book():
    with ZipFile(SOURCE) as archive:
        def xml(name):
            return ET.fromstring(archive.read('xl/'+name))
        strings = [''.join(t.itertext()) for t in xml('sharedStrings.xml')] if 'xl/sharedStrings.xml' in archive.namelist() else []
        def value(c):
            text = c.findtext('{*}v','')
            if c.get('t')=='s':
                return strings[int(text)]
            return ''.join(c.itertext()) if c.get('t')=='inlineStr' else text
        sheets = xml('workbook.xml').findall('.//{*}sheet')
        for index, sheet in enumerate(sheets, 1):
            name = sheet.get('name')
            if name not in ('人物武器','人物防具','战车主炮','战车副炮','战车S-E','发动机','C装置','人物道具','战车道具'):
                continue
            header = None
            for row in xml(f'worksheets/sheet{index}.xml').findall('.//{*}row'):
                data = {c.get('r').rstrip('0123456789'):value(c).strip() for c in row.findall('{*}c')}
                if data.get('B')=='ID':
                    header = data
                elif header and data.get('B'):
                    yield name, {field:data.get(key,'') for key,field in header.items()}

def kg(raw):
    return int(Decimal(raw)*1000)

def main():
    headers, tables = [], []
    for stem in FILES:
        with (DATA/(stem+'.tsv')).open(encoding='utf-8-sig', newline='') as f:
            source = csv.DictReader(f, delimiter='\t')
            headers.append(source.fieldnames)
            tables.append({r['id']:r for r in source if not r['id'].startswith('item.fc.')})
    extra = [['sourceId','roles'],['sourceId','target'],['sourceId','reusable','hint'],['sourceId','reusable','hint']]
    for header, keys in zip(headers, extra):
        header.extend(k for k in keys if k not in header)
    # Special orders and climate equipment use half the purchase price for resale.
    with (DATA/'shops.tsv').open(encoding='utf-8-sig', newline='') as f:
        resale = {r['itemId']:int(r['price']) // 2 for r in csv.DictReader(f, delimiter='\t')
                  if r.get('ordersAfter') or r['itemId'] in ('item.fc.d3','item.fc.d4','item.fc.d5','item.fc.d6')}
    seen = set()
    for section, row in read_book():
        code = row['ID']
        if code in seen or not row['中文名']:
            raise ValueError((section,code))
        seen.add(code)
        template = LEGACY.get(code, 'item.fc.'+code.lower())
        entry = dict(id=template, sourceId=code, name=row['中文名'])
        if template in resale:
            entry['sell'] = resale[template]
        elif code in SELL:
            entry['sell'] = SELL[code]
        if section in ('人物武器','人物防具'):
            table = 0
            entry.update(roles=row['可装备者'], attack=row.get('攻击',''), defense=row.get('防御',''),
                         slot=SLOTS[row['部位']] if section=='人物防具' else 'weapon',
                         target=TARGETS[row['对象']] if section=='人物武器' else '')
        elif section in ('人物道具','战车道具'):
            table = 2 if section=='人物道具' else 3
            note = row['效果与备注'].replace('\n',' ')
            entry.update(reusable='true' if '可重复使用' in note else '',hint=note)
            if code=='D9':
                entry.update(hint='扑灭本车火势。炭林消防队留存的旧型号。',reusable='')
            if table==2:
                entry.update(category='consumable' if code in SUPPLIES else 'material')
                if code=='9D':
                    entry.update(hint='研究所封存品。本战一名队员的攻击提高25%。',reusable='')
                elif code=='9E':
                    entry.update(hint='战斗中扑灭一名队员身上的火')
                elif code=='A0':
                    entry.update(category='quest')
            if code in SUPPLIES:
                entry.update(zip(['useId','effect','amount','exploration','battle'],SUPPLIES[code]))
        else:
            table = 1
            slot = {'战车主炮':'mainGun','战车副炮':'secondaryGun','战车S-E':'special','发动机':'engine','C装置':'control'}[section]
            entry.update(slot=slot, kg=kg(row['重量(t)']), attack=row.get('攻击',''), defense=row['防御'],
                         target=TARGETS.get(row.get('对象'),''), capacity=kg(row['载重(t)']) if slot=='engine' else '',
                         ammo={'mainGun':'main','secondaryGun':'none','special':'special'}.get(slot,''),
                         ammoCapacity=row['弹数'] if slot in ('mainGun','special') else '')
        tables[table].setdefault(template,{}).update(entry)
    if len(seen)!=212 or not set(LEGACY)<=seen:
        raise ValueError(f'Check workbook categories and IDs ({len(seen)} rows)')
    for stem, header, table in zip(FILES,headers,tables):
        with (DATA/(stem+'.tsv')).open('w',encoding='utf-8',newline='') as f:
            lines = io.StringIO()
            writer = csv.DictWriter(lines,header,delimiter='\t',lineterminator='\n')
            writer.writeheader()
            writer.writerows(table.values())
            f.writelines(line.rstrip('\t')+'\n' for line in lines.getvalue().splitlines())
        print(stem, len(table), 'including story entries')
if __name__ == '__main__':
    main()
