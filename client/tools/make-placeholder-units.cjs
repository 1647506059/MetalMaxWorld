/* Code-drawn four-direction, two-frame placeholders, explicitly not production character art. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const pixels = Buffer.alloc(256 * 64 * 4);
const set = (x, y, color) => pixels.set(color, (y * 256 + x) * 4);
for (let kind = 0; kind < 2; kind++) for (let direction = 0; direction < 4; direction++) for (let frame = 0; frame < 2; frame++) {
    const put = (x, y, color) => { if (x >= 0 && y >= 0 && x < 32 && y < 32) set((direction * 2 + frame) * 32 + x, kind * 32 + y, color); };
    if (kind === 0) {
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            if ((x - 16) ** 2 + (y - 9) ** 2 < 25) put(x, y, [222, 191, 137, 255]);
            if (x >= 11 && x <= 20 && y >= 14 && y <= 24) put(x, y, [213, 165, 71, 255]);
            if (y > 24 && y < 30 && ((x >= 11 + frame * 2 && x <= 14 + frame * 2) || (x >= 18 - frame * 2 && x <= 21 - frame * 2))) put(x, y, [68, 64, 51, 255]);
        }
    } else {
        for (let y = 5; y < 28; y++) for (let x = 5; x < 27; x++) {
            const tread = x < 10 || x > 22;
            put(x, y, tread ? (y % 5 === frame * 2 ? [101, 104, 88, 255] : [43, 47, 41, 255]) : [126, 138, 88, 255]);
            if ((x - 16) ** 2 + (y - 16) ** 2 < 34) put(x, y, [171, 169, 113, 255]);
        }
    }
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][direction];
    for (let n = 1; n <= 13; n++) for (let w = -1; w <= 1; w++) put(16 + dx * n + dy * w, 16 + dy * n + dx * w, kind ? [225, 215, 149, 255] : [245, 236, 203, 255]);
}
function crc32(data) { let crc = 0xffffffff; for (const b of data) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function chunk(name, data) { const n = Buffer.from(name), size = Buffer.alloc(4), crc = Buffer.alloc(4); size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([n, data]))); return Buffer.concat([size, n, data, crc]); }
const header = Buffer.alloc(13); header.writeUInt32BE(256); header.writeUInt32BE(64, 4); header[8] = 8; header[9] = 6;
const rows = []; for (let y = 0; y < 64; y++) rows.push(Buffer.from([0]), pixels.subarray(y * 1024, (y + 1) * 1024));
const output = path.join(__dirname, '../assets/resources/maps/units-placeholder.png'); fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]));
console.log('Generated explicitly marked 4-direction × 2-frame actor/vehicle placeholders.');
