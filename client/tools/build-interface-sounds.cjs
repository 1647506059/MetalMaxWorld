// Short, non-musical interface and mechanical effects. Run with Node, no DAW required.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const dir = path.resolve(__dirname, '../assets/resources/gameplay/v1');
const rate = 22050;
// [start ms, duration ms, initial Hz, final Hz, gain, noise mix, pulse width]
const events = {
    cursor:  [[0, 37, 940, 745, .3, 0, .25]],
    confirm: [[0, 58, 560, 1120, .35, 0, .25], [48, 43, 1120, 1250, .21, 0, .25]],
    cancel:  [[0, 85, 610, 220, .34, 0, .5]],
    deny:    [[0, 67, 143, 104, .28, .12, .45], [80, 64, 143, 109, .25, .12, .45]],
    board:   [[0, 72, 2400, 470, .47, .86], [56, 120, 120, 62, .55, .48], [130, 260, 54, 112, .34, .25]],
    leave:   [[0, 154, 116, 38, .34, .23], [141, 101, 520, 130, .55, .68]],
    door:    [[0, 88, 480, 280, .27, .45], [89, 95, 118, 57, .38, .67]],
    record:  [[0, 38, 540, 940, .28], [55, 38, 540, 940, .28], [106, 94, 710, 1440, .28]],
    text:    [[0, 20, 370, 270, .15, .15, .25]],
    // Two foot contacts and two tread links. No layer lasts as long as a grid step.
    bootA:   [[0, 53, 162, 61, .29, .45], [1, 34, 1440, 320, .25, 1], [23, 46, 620, 125, .13, .95]],
    bootB:   [[0, 58, 137, 56, .32, .52], [3, 32, 1180, 310, .24, 1], [29, 44, 450, 116, .11, 1]],
    treadA:  [[0, 116, 69, 52, .32, .27], [1, 39, 937, 217, .25, .79], [48, 37, 425, 158, .21, .66]],
    treadB:  [[0, 120, 62, 49, .31, .32], [0, 52, 718, 191, .24, .74], [55, 33, 588, 137, .18, .71]],
    // Metal-on-metal glances, plating and a much heavier second hit on a breached hull.
    deflect: [[0, 48, 1630, 490, .38, .83], [12, 128, 2420, 502, .26, .08, .125]],
    armor:   [[0, 59, 870, 220, .48, .73], [3, 104, 306, 102, .37, .35], [51, 78, 852, 319, .19, .71]],
    hull:    [[0, 150, 167, 43, .56, .58], [1, 80, 1660, 351, .38, .92], [92, 180, 142, 32, .53, .61],
              [107, 118, 607, 130, .19, .92]],
    aim:     [[0, 170, 106, 431, .34, .29, .25], [168, 54, 902, 530, .23, .10, .18], [233, 31, 850, 465, .16, .15, .18]],
    spray:   [[0, 115, 225, 1380, .34, .93], [69, 178, 1780, 291, .37, 1], [158, 90, 806, 198, .20, .65, .25]],
    // Regional attacks. The impact sound is scheduled separately by BattlePlayback.
    grit:    [[0, 83, 244, 93, .43, .75], [20, 141, 1460, 396, .46, 1], [97, 39, 702, 188, .23, .82]],
    beak:    [[0, 26, 2310, 676, .47, .69], [2, 68, 570, 115, .46, .36, .25], [44, 42, 913, 372, .18, .84]],
    steam:   [[0, 45, 360, 726, .28, .34, .2], [7, 183, 2770, 1020, .49, 1], [38, 126, 1104, 660, .18, .43, .12]],
    oilJet:  [[0, 36, 1480, 102, .47, .84], [13, 195, 426, 59, .58, .83], [34, 130, 92, 43, .28, .31, .3]],
    rocket:  [[0, 51, 198, 89, .52, .63], [8, 162, 461, 2158, .42, .79], [25, 142, 237, 860, .19, .36, .18]],
    mortar:  [[0, 65, 1290, 143, .41, .93], [2, 184, 173, 35, .56, .32], [30, 110, 285, 48, .29, .75]],
    arc:     [[0, 49, 2010, 321, .42, .4, .22], [33, 72, 375, 1827, .39, .59, .26], [86, 59, 1686, 128, .34, .59, .2]],
    payout:  [[0, 80, 414, 88, .37, .58], [41, 44, 2530, 1820, .25, .24, .125], [88, 65, 1712, 1362, .23, .34, .18],
              [133, 60, 2820, 1670, .21, .16, .125], [192, 97, 210, 81, .34, .65]],
};

function render(layers) {
    const samples = new Float32Array(Math.ceil(Math.max(...layers.map(([at, ms]) => at + ms)) * rate / 1000));
    let seed = 731;
    for (const [at, ms, lo, hi, gain, mix = 0, duty = .5] of layers) {
        const start = Math.round(rate * at / 1000), length = Math.floor(rate * ms / 1000);
        let phase = 0, noise = 0;
        for (let i = 0; i < length; i++) {
            const t = i / length, freq = lo + (hi - lo) * Math.floor(t * 16) / 16;
            phase = (phase + freq / rate) % 1;
            if (i % Math.max(1, Math.round(rate / freq / 4)) === 0) {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                noise = seed / 2147483648 - 1;
            }
            const pulse = phase < duty ? 1 : -duty / (1 - duty);
            const envelope = Math.min(1, i / 28) * (1 - t) ** .72;
            samples[start+i] += (pulse * (1 - mix) + mix * noise) * gain * envelope;
        }
    }
    return encodeWav(samples);
}

// A short, non-musical guidance pulse for the project. Unlike a one-shot boom,
// it stays audible during flight, with a hard duration bound even if playback is interrupted.
function guidancePulse() {
    const samples = new Float32Array(Math.round(42 * rate / 60.0988138974405));
    let phase = 0;
    for (let i = 0; i < samples.length; i++) {
        const t = i / samples.length;
        const sweep = Math.abs((4 * t) % 1 - .5) * 2;
        const hz = 414 + Math.round(sweep * 7) * 6 + 32 * t;
        phase = (phase + hz / rate) % 1;
        const ramp = Math.min(1, i / 96, (samples.length - 1 - i) / 310);
        const pulse = phase < .25 ? 1 : -1 / 3;
        samples[i] = ramp * (.14 + .11 * sweep) * (pulse * .76 + .24 * Math.sin(phase * 2 * Math.PI));
    }
    return encodeWav(samples);
}

function encodeWav(samples) {
    const wav = Buffer.alloc(44 + samples.length * 2);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
    samples.forEach((s, i) => wav.writeInt16LE(Math.round(s * 32767), 44 + 2*i));
    return wav;
}
function writeEffect(name, wav) {
    const file = path.join(dir, 'interface-' + name + '.wav');
    if (process.argv.includes('--check')) {
        if (!fs.readFileSync(file).equals(wav)) throw Error('Unexpected samples in ' + file);
        if (JSON.parse(fs.readFileSync(file + '.meta')).importer !== 'audio-clip') throw Error(file + '.meta');
    } else {
        if (!fs.existsSync(file + '.meta')) fs.writeFileSync(file + '.meta', JSON.stringify({
            ver:'1.0.0', importer:'audio-clip', imported:true, uuid:randomUUID(),
            files:['.json','.wav'], subMetas:{}, userData:{downloadMode:0},
        }, null, 2) + '\n');
        if (!fs.existsSync(file) || !fs.readFileSync(file).equals(wav)) fs.writeFileSync(file, wav);
    }
}

for (const [name, layers] of Object.entries(events)) writeEffect(name, render(layers));
writeEffect('guidance', guidancePulse());
console.log(Object.keys(events).length + 1, 'interface effects at', rate, 'Hz');
