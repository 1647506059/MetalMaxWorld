/* Decode the original FC sound driver. No oscillator/noise approximation.
 * Usage: node tools/extract-fc-cannon-audio.cjs <jsnes package directory>
 * jsnes 2.1.0 is a build-time extraction dependency, not a game dependency.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'art/fc_combat/source/metal-max-with-sfx.nsf');
const out = path.join(root, 'art/fc_combat/audio');
const sampleRate = 44100, cpuHz = 1789773;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
    if (!process.argv[2]) throw Error('Supply a jsnes 2.1.0 package directory.');
    const packageDir = path.resolve(process.argv[2]);
    if (JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'))).version !== '2.1.0') throw Error('Expected jsnes 2.1.0');
    const { default: NES } = await import(pathToFileURL(path.join(packageDir, 'src/nes.js')).href);
    const nsf = fs.readFileSync(source), payload = nsf.subarray(128);
    if (nsf.toString('ascii', 0, 4) !== 'NESM' || nsf[0x1f30 + 128 + 24] !== 27 || nsf[0x1f30 + 128 + 25] !== 28) throw Error('Unexpected original sound mapping');
    const files = [];
    for (const [kind, track, limitMs] of [['fire', 24, 300], ['impact', 25, null]]) {
        const samples = [];
        const nes = new NES({ sampleRate, onAudioSample: (l, r) => samples.push((l + r) / 2) });
        const rom = Buffer.alloc(16 + 32768 + 8192);
        Buffer.from([0x4e, 0x45, 0x53, 0x1a, 2, 1]).copy(rom); nes.loadROM(rom);
        const cpu = nes.cpu, papu = nes.papu;
        const bank = (slot, index) => { for (let i = 0; i < 4096; i++) cpu.mem[0x8000 + slot * 4096 + i] = payload[index * 4096 + i] || 0; };
        for (let i = 0; i < 8; i++) bank(i, nsf[112 + i]);
        const write = nes.mmap.write.bind(nes.mmap);
        nes.mmap.write = (addr, value) => addr >= 0x5ff8 && addr <= 0x5fff ? bank(addr - 0x5ff8, value) : write(addr, value);
        cpu.irqRequested = false; cpu.F_INTERRUPT = 1;
        cpu.write(0x4015, 0x0f); cpu.write(0x4017, 0x40);
        const clock = cycles => { for (let n = cycles; n > 0;) { const spent = Math.min(n, 8); papu.clockFrameCounter(spent); n -= spent; } };
        const call = (address, accumulator) => {
            if (accumulator !== undefined) cpu.REG_ACC = accumulator;
            cpu.REG_PC = address - 1; cpu.REG_SP = 0x1ff; cpu.push(0x4f); cpu.push(0xff);
            let cycles = 0;
            for (let guard = 0; guard < 1000000; guard++) {
                const spent = cpu.emulate(); clock(spent); cycles += spent;
                if (cpu.REG_PC === 0x4fff) return cycles;
            }
            throw Error('Original sound routine did not return');
        };
        // Settle the emulated analog output before recording; omit its power-on pop.
        clock(Math.round(cpuHz * .5)); samples.length = 0;
        call(nsf.readUInt16LE(10), track);
        const frameCycles = cpuHz * nsf.readUInt16LE(110) / 1e6;
        for (let frame = 0; frame < 120; frame++) clock(Math.max(0, Math.round(frameCycles - call(nsf.readUInt16LE(12)))));
        let count = samples.length;
        if (limitMs !== null) count = Math.round(sampleRate * limitMs / 1000);
        else {
            while (count && Math.abs(samples[count - 1]) < 1 / 32767) count--;
            count = Math.min(samples.length, count + Math.round(sampleRate * .05));
        }
        const data = Buffer.alloc(count * 2);
        for (let i = 0; i < count; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
        const header = Buffer.alloc(44);
        header.write('RIFF'); header.writeUInt32LE(data.length + 36, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
        header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
        header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(data.length, 40);
        const bytes = Buffer.concat([header, data]), file = `cannon-${kind}-original.wav`;
        fs.writeFileSync(path.join(out, file), bytes);
        files.push({ kind, file, nsfTrackIndex: track, driverSoundId: nsf[0x1f30 + 128 + track], durationMs: count / sampleRate * 1000, sha256: hash(bytes) });
    }
    fs.writeFileSync(path.join(root, 'art/fc_combat/source/cannon-audio-extraction.json'), JSON.stringify({
        format: 'fc-cannon-audio.1', source: 'metal-max-with-sfx.nsf', sourceSha256: hash(nsf), decoder: 'jsnes 2.1.0, original 6502 driver and APU',
        reference: 'Original attack executor replay, effect 01: sound 0x1B at projectile frame 265, 0x1C at impact frame 297. Test character weapon selector/equipment were overridden to invoke the cannon effect; original sound driver and effect executor were unchanged.',
        scope: 'Cannon fire is limited to the current 300ms projectile flight. Impact retains the full original sound and a silent tail. No gameplay music is mixed in.', files,
    }, null, 2) + '\n');
    console.log('Extracted original cannon fire and impact:', files.map(f => `${f.file} (${Math.round(f.durationMs)}ms)`).join(', '));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
