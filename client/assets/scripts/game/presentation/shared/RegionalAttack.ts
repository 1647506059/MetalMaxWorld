import type { BattleMuzzle, BattleShape } from './BattleScene';

export interface RegionalAttack {
    effect: string;
    sound: 'spray' | 'grit' | 'beak' | 'steam' | 'oilJet' | 'rocket' | 'mortar' | 'arc';
    launch: 110 | 220;
    x: number;
    y: number;
    shade: string;
    light: string;
}

// Deterministic on every redraw, including when the command window is refreshed.
const scatter = [0, 5, -4, -6, 3, 8, 1, -3, 4, 6, -7, 0, 3, -2, -8, 5, 2, -1, 7, -5, 2, 5, -6];

// Offsets from the frame's bottom centre in field_monsters_v03/poses.png.
// Projectiles leave attack_00. Continuous jets use the open nozzle on attack_01.
const attacks: Readonly<Record<string, RegionalAttack>> = {
    bell_bloom:   {effect:'acid',  sound:'spray',  launch:220, x:56, y:-56, shade:'#669433',light:'#d4fa74'},
    auger_grub:   {effect:'sand',  sound:'grit',   launch:220, x:70, y:-47, shade:'#ad6936',light:'#ffd182'},
    barrel_jay:   {effect:'shot',  sound:'beak',   launch:110, x:49, y:-52, shade:'#dd7437',light:'#fff6b0'},
    valve_turtle: {effect:'fire',  sound:'steam',  launch:220, x:55, y:-42, shade:'#80bec5',light:'#e7ffff'},
    oil_walker:   {effect:'fire',  sound:'oilJet', launch:220, x:56, y:-79, shade:'#e8461d',light:'#ffdc5f'},
    reed_frog:    {effect:'shell', sound:'rocket', launch:110, x:27, y:-75, shade:'#df4726',light:'#ffb857'},
    one_mortar:   {effect:'shell', sound:'mortar', launch:110, x:43, y:-74, shade:'#644f48',light:'#f9bd65'},
    magnet_crane: {effect:'shock', sound:'arc',    launch:220, x:57, y:-50, shade:'#447bfa',light:'#adfaff'},
};

export function regionalAttack(id: string, effect: string): RegionalAttack | undefined {
    const attack = attacks[id];
    return attack?.effect === effect ? attack : undefined;
}

export function drawRegionalAttack(out: BattleShape[], attack: RegionalAttack, from: BattleMuzzle, to: BattleMuzzle,
    elapsed: number, impact: number, miss: boolean, reduced: boolean): void {
    const {sound, launch, shade, light} = attack;
    const age = elapsed - impact;
    if (elapsed < launch || age >= 165) return;
    function mark(x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
        out.push({x:Math.round(x-w/2),y:Math.round(y-h/2),w:Math.round(w),h:Math.round(h),color,alpha});
    }
    const dx = to.x - from.x, dy = to.y - from.y;
    const progress = Math.min(1,(elapsed-launch)/(impact-launch));
    if (reduced) {
        if (age >= 0 && miss) return;
        const at = age < 0 ? from : to;
        mark(at.x,at.y,12,8,shade);
        mark(at.x,at.y,8,4,light);
        return;
    }

    if (launch === 110 && age < 0) {
        const rise = Math.min(sound === 'mortar' ? 100 : sound === 'rocket' ? 45 : 0,
            Math.max(0,Math.min(from.y,to.y)-16));
        const height = (t: number) => from.y+dy*t-4*rise*t*(1-t);
        const x = from.x+dx*progress, y = height(progress);
        if (elapsed < launch+75) {
            mark(from.x+4,from.y,13,10,shade);
            mark(from.x+8,from.y,21,4,light);
            mark(from.x+4,from.y,4,15,light);
        }
        for (let i=1; i<=9; i++) {
            const t = progress - i*(sound === 'beak' ? .013 : .024);
            if (t<0) break;
            const size = sound === 'beak' ? 3 : 10-i*.5;
            const color = sound === 'rocket' && i<4 ? light : sound === 'mortar' ? '#fff2d7' : '#d8cbad';
            mark(from.x+dx*t,height(t),size+5,size,color,1-i*.085);
        }
        if (sound === 'beak') {
            mark(x,y,20,5,shade);
            mark(x+3,y,16,3,light);
        } else if (sound === 'rocket') {
            mark(x-8,y,7,12,'#523733');
            mark(x,y,20,8,'#453838');
            mark(x,y-1,15,5,'#dfd7ad');
            mark(x+7,y,9,7,shade);
            mark(x+11,y,5,3,light);
        } else {
            mark(x,y,16,10,'#281f20');
            mark(x,y,10,16,'#281f20');
            mark(x,y,12,12,shade);
            mark(x-2,y-3,7,4,light);
        }
    } else if (launch === 220 && age < 70) {
        // Release the tail before the emitter closes at 370 ms.
        const tail = Math.max(0,age/70);
        const step = Math.floor((elapsed-launch)/45);
        const count = Math.max(1,Math.ceil(Math.abs(dx)/(sound === 'steam' ? 16 : 10)));
        let lastY = from.y;
        for (let i=0; i<=count; i++) {
            const t = i/count, x = from.x+dx*t;
            if (t>progress) break;
            const jitter = scatter[(i+step*5)%scatter.length]/8;
            const y = from.y+dy*t;
            if (sound === 'arc') {
                const z = y + jitter*20*Math.sin(Math.PI*t);
                if (t>=tail) {
                    mark(x,(z+lastY)/2,5,Math.abs(z-lastY)+4,shade);
                    mark(x-5,lastY,14,5,shade);
                    mark(x,(z+lastY)/2,2,Math.abs(z-lastY)+1,light);
                    mark(x-5,lastY,12,2,light);
                    if (Math.abs(jitter)>.8 && t>.1 && t<.9) {
                        mark(x,z+Math.sign(jitter)*5,2,11,light);
                        mark(x+4,z+Math.sign(jitter)*10,9,2,light);
                        mark(x+8,z+Math.sign(jitter)*14,2,9,light);
                    }
                }
                lastY = z;
                continue;
            }
            if (t<tail) continue;
            if (sound === 'grit') {
                const size = 4+2*(i%3), center = y+jitter*t*45;
                mark(x,center,size+3,size+2,'#693d26');
                mark(x+1,center-1,size+1,size,shade);
                mark(x+1,center-2,size-1,size-3,light);
                mark(x-3,y-jitter*t*32,4,4,light,.85);
            } else if (sound === 'spray') {
                const size = 6+3*(i%3), center = y+jitter*t*16-105*t*(1-t);
                mark(x,center,size+4,size-1,shade);
                mark(x,center,size-2,size+3,shade);
                mark(x+1,center-1,size-1,size-3,light);
                if (i%2) mark(x-3,y-jitter*t*22,4,4,light,.9);
            } else if (sound === 'steam') {
                const size = 12+23*t+3*jitter;
                const center = y+(jitter*16-7)*t;
                mark(x,center,size+6,size*.62,shade,.48);
                mark(x,center-2,size*.72,size,shade,.53);
                mark(x,center-3,size*.85,size*.52,light,.85);
                mark(x+2,center-6,size*.55,size*.63,light,.84);
                if (i%2) mark(x-4,center-size*.82,7,6,light,.68);
            } else {
                const thickness = 7+24*t;
                const center = y-4*Math.sin(t*18-step);
                // Short tongues point upwards. The core stays continuous even at low frame rates.
                const tongue = thickness*(.6+jitter*.45);
                mark(x,center-tongue*.4,13,thickness*.64+tongue,shade);
                mark(x,center-tongue*.26,11,thickness*.6+tongue*.65,'#ff8726');
                mark(x,center,12,thickness*.49,light);
                mark(x,center+1,11,thickness*.2,'#fff7b5');
                if (jitter>.5) mark(x+4,center-tongue-10,5,6,light);
            }
        }
    }
    if (!miss && age>=0) {
        const r = 8 + age*.17;
        const alpha = Math.min(1,(165-age)/85);
        mark(to.x,to.y,19,11,shade,alpha);
        mark(to.x,to.y,9,17,light,alpha);
        for (let i=0; i<8; i++) {
            const angle = i*Math.PI/4;
            mark(to.x+Math.cos(angle)*r,to.y+Math.sin(angle)*r,6,5,i%2 ? shade : light,alpha);
        }
    }
}
