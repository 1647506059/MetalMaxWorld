import type { BattleFrame, BattleMuzzle, BattleShape, BattleSprite } from './BattleScene';

// Atlas rectangles are fixed. Only the display positions move, so animation and
// resizing share the same SpriteFrames. Positions are relative to the waterline.
function part(texture: string, sx: number, sy: number, sw: number, sh: number,
    x: number, y: number, w: number, h: number, tint?: string, alpha = 1): BattleSprite {
    return {texture,frame:{x:sx,y:sy,w:sw,h:sh},x,y,w,h,tint,alpha};
}
function mark(layer: BattleShape[], x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    layer.push({x:Math.round(x),y:Math.round(y),w,h,color,alpha});
}

export const TUG_WIDTH = 224, TUG_HEIGHT = 122;

/** Shared silhouette for the moored enemy and its battle animation. No ground tracks. */
export function tugParts(raised: boolean): BattleSprite[] {
    const iron = 'keeper', jaw = 'monsters-atlas';
    const pieces = [
        // Boiler and glazed wheelhouse, stopping above the loader's blade.
        part(iron,18,4,128,61,-88,-120,154,78),
        part(iron,21,41,71,20,-92,-58,112,24),
        // The two crane poses have different pivots in the source animation.
        raised ? part(jaw,617,826,90,81,14,-122,98,88)
            : part(jaw,101,850,95,66,10,-105,102,71),
        // Armoured strakes step inward below the gunwale.
        part(iron,25,61,73,10,-112,-48,224,13,'#dfcaad'),
        part(iron,25,71,73,11,-108,-35,212,14,'#c4a98f'),
        part(iron,25,82,73,8,-103,-21,196,11,'#856e63'),
        part(iron,25,90,73,6,-97,-10,178,10,'#6d5f64'),
        part('tank-battle-atlas',231,6,75,10,-112,-53,224,9,'#bfc6cf'),
    ];
    // Reuse the round idler wheels as rubber fenders, clear of the water.
    for (const x of [-86,-30,26])
        pieces.push(part(jaw,70,920,20,19,x,-46,25,24,'#819099'));
    return pieces;
}

/** Compose the basin behind the combatants, in the same 960 x 400 coordinate system.
 * Wide and portrait views expose extra world space beyond those nominal bounds. */
export function harborView(frame: BattleFrame, width: number, height: number, time: number, portrait: boolean,
    pier?: BattleMuzzle): void {
    const left = Math.floor(480-width/2), top = Math.floor(200-height/2);
    const right = 960-left, bottom = 400-top;
    const edge = portrait ? 516 : 532, shore = portrait ? 36 : 94;
    const waterWidth = edge-left, depth = bottom-shore;
    const bg = 'battle-backgrounds';
    const tick = Math.floor(time/145);
    const scenery: BattleSprite[] = [
        // Far bank: retain the crane and oil tanks even when three vehicles are present.
        part(bg,0,400,960,166,left,top,right-left,shore-top),
        part(bg,195,592,530,116,left,shore,waterWidth,depth,'#346ce2'),
    ];
    // Reflected skyline fades with distance. Each strip reuses a fixed source frame.
    const strip = Math.min(18,Math.floor(depth/10));
    for (let i=0;i<10;i++) {
        const drift = Math.round(4*Math.sin(tick*.35+i*1.9));
        scenery.push({...part(bg,0,550-i*14,518,14,left-5+drift,shore+i*strip,waterWidth+10,strip,
            '#6d8fc5',.55-i*.054),flipY:true});
    }
    scenery.push(
        // Right bank uses the factory's steel floor and one ribbed wall section.
        part(bg,1021,600,764,160,edge,shore,right-edge,depth,'#e7dbc5'),
        part(bg,777,488,47,44,edge-22,shore,22,depth,'#967a63'),
    );
    frame.scenery = scenery;
    const under = frame.under;
    mark(under,left,shore,waterWidth-22,5,'#29272a',.86);
    mark(under,edge-32,shore,12,depth,'#161617',.58);
    mark(under,edge-3,shore,4,depth,'#dac2a0',.88);
    for (let y=shore+4; y<bottom; y+=58) {
        mark(under,edge-23,y,23,5,'#1b1c1e',.83);
        mark(under,edge-20,y,14,2,'#a28666');
        mark(under,edge-23,y+11,23,3,'#322b28');
        mark(under,edge+3,y,6,32,'#f9af45',.72);
        mark(under,edge+10,y,2,32,'#342f27',.57);
        if (y+25<bottom) {
            // Mooring posts and their concrete footings cast a short shadow on the deck.
            mark(under,edge-13,y+8,36,9,'#110f11',.56);
            mark(under,edge-14,y+6,22,9,'#261f1c');
            mark(under,edge-14,y+6,22,3,'#8d6951');
            mark(under,edge-9,y-3,12,13,'#221d1a');
            mark(under,edge-8,y-1,3,9,'#ac8064');
            mark(under,edge-12,y-6,18,6,'#171614');
            mark(under,edge-11,y-5,16,2,'#c5a881');
        }
    }
    // Quantised ripples are deterministic and never consume the encounter RNG.
    const span = waterWidth-58;
    for (let i=0; i<Math.min(250,Math.ceil(span*depth/1300)); i++) {
        const y = shore+6+Math.floor((i*.61803399%1)*(depth-6));
        const x = left+((i*97+i*i*17+tick*(1+i%3))%span);
        mark(under,x,y,5+(i*7)%23,i%4===0 ? 2 : 1,i%3 ? '#c9ddcc' : '#122934',i%7===0 ? .56 : .27);
    }
    if (pier) {
        // At Salt Ferry the tracked enemy stands on a projecting wharf, not in the basin.
        const end = pier.x+104, length = end-left;
        scenery.push(part(bg,1060,618,586,86,left,pier.y-56,length,76,'#ceb498'),
            part(bg,739,493,156,38,left,pier.y+20,length,22,'#9b796c'));
        // Water ripples share the shadow layer, so exclude the wharf's footprint.
        frame.under = under.filter(s=>s.x>=end || s.y<pier.y-57 || s.y>pier.y+42);
        mark(frame.under,left,pier.y+20,length,4,'#392b25');
        mark(frame.under,left,pier.y+42,length,11,'#171517',.44);
        for (let x=end-25;x>left;x-=61) {
            mark(frame.under,x,pier.y+14,20,4,'#eab24f');
            mark(frame.under,x+6,pier.y+24,9,22,'#332421');
        }
    }
}

/** Place a single logical target. The waterline, wake and rigging follow the hull. */
export function drawTug(frame: BattleFrame, id: string, x: number, water: number, alpha: number,
    time: number, raised: boolean, sinkAge: number): void {
    // The hull settles a plate at a time. A damage flash affects opacity only.
    const sink = [0,10,21,35,48][Math.min(4,Math.floor(sinkAge/80))];
    const y = water + Math.round(Math.sin(time/340)*2) + sink;
    const parts = tugParts(raised);
    parts[0].enemyId = id;
    parts[0].targetSize = {w:TUG_WIDTH,h:TUG_HEIGHT};
    for (const piece of parts) {
        if (piece.y+sink>=0) continue;
        if (piece.y+piece.h+sink>0) {
            const visible = -piece.y-sink;
            piece.frame.h = Math.max(1,Math.round(piece.frame.h*visible/piece.h));
            piece.h = visible;
        }
        piece.x += x;
        piece.y += y;
        piece.alpha = alpha;
        frame.sprites.push(piece);
    }
    const phase = Math.floor(time/125);
    for (let i=0;i<10;i++) {
        const dx = (phase+i*5)%9;
        mark(frame.under,x-87+dx+i*4,water+i*3,169-i*9,3,'#101922',alpha*(.62-i*.05));
        mark(frame.over,x-112+((i*53+phase*(i%3+1))%208),water+((i*7)%11),7+(i*3)%23,2,'#dbeddd',alpha*.8);
    }
    // The lamp on the cab follows the same warning as the text and target arrow.
    if (raised) {
        mark(frame.over,x+24,y-116,11,7,'#ff571b',alpha);
        mark(frame.over,x+26,y-116,7,4,'#fff3ac',alpha);
    }
}

/** A tethered throw, reaching the selected plate on the same frame as SP loss. */
export function castAnchor(over: BattleShape[], origin: BattleMuzzle, target: BattleMuzzle,
    elapsed: number, impact: number, reduced: boolean, latch = false, clamp = false): void {
    if (elapsed<60 || (!latch && elapsed>impact+260)) return;
    const progress = elapsed<=impact ? (elapsed-60)/(impact-60) : latch ? 1 : Math.min(1,(impact+260-elapsed)/170);
    const t = reduced ? 1 : progress;
    const x = origin.x+(target.x-origin.x)*t;
    const y = origin.y+(target.y-origin.y)*t-4*t*(1-t)*Math.min(72,Math.min(origin.y,target.y)-28);
    const count = Math.max(1,Math.ceil(Math.hypot(x-origin.x,y-origin.y)/9));
    for (let i=0;i<count;i++) {
        const d = i/count, cx = origin.x+(x-origin.x)*d, cy = origin.y+(y-origin.y)*d+Math.sin(d*Math.PI)*(1-t)*24;
        mark(over,cx-5,cy-3,10,6,'#241e20');
        mark(over,cx-4,cy-2,8,i%2 ? 2 : 4,'#baaa90');
        if (i%2===0) mark(over,cx-2,cy-1,4,2,'#2a2421');
    }
    for (const border of [2,0]) {
        const steel = border ? '#19181d' : '#c2b9a2';
        const bar = (dx: number, dy: number, w: number, h: number) =>
            mark(over,x+dx-border,y+dy-border,w+2*border,h+2*border,steel);
        bar(-17,-3,25,6);
        bar(-10,-9,4,18);
        if (clamp) {
            for (const sign of [-1,1]) {
                bar(-9,sign*10-2,20,5);
                bar(9,sign*8-3,5,7);
            }
            continue;
        }
        for (const sign of [-1,1]) {
            for (let i=0;i<4;i++) bar(5-i*3,sign*(4+i*3)-2,6,5);
            bar(-8,sign*14-3,8,6);
        }
    }
}

/** Mark the actual front plate, even when a companion rather than the leader is driving. */
export function lockCorners(over: BattleShape[], plate: BattleMuzzle, state: 'warning'|'latched'|'blocked'): void {
    const ink = state==='warning' ? '#ffb756' : state==='latched' ? '#ff7655' : '#89e6ff';
    for (const dx of [-1,1]) for (const dy of [-1,1]) {
        const x=plate.x+dx*20, y=plate.y+dy*17;
        for (const pad of [2,0]) {
            const color = pad ? '#14141b' : ink;
            mark(over,x-(dx>0 ? 9 : 0)-pad,y-pad,12+2*pad,3+2*pad,color);
            mark(over,x-pad,y-(dy>0 ? 9 : 0)-pad,3+2*pad,12+2*pad,color);
        }
    }
}
