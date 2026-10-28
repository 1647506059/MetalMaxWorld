export interface TileAnimationFrame { gid: number; durationMs: number }
export interface TileAnimation { gid: number; frames: TileAnimationFrame[] }
export interface AnimatedAtlas { animations?: TileAnimation[] }

/** All chunks sample one world clock, including chunks loaded mid-cycle. */
export class TileAnimations {
    private readonly tracks = new Map<number, { frames: TileAnimationFrame[]; duration: number }>();

    constructor(atlases: AnimatedAtlas[]) {
        for (const atlas of atlases) for (const track of atlas.animations || []) {
            if (!Number.isInteger(track.gid) || track.gid <= 0 || this.tracks.has(track.gid) || !track.frames.length)
                throw new Error('Invalid or duplicate animated tile');
            const frames = track.frames.map(frame => {
                if (!Number.isInteger(frame.gid) || frame.gid <= 0 || !Number.isFinite(frame.durationMs) || frame.durationMs <= 0)
                    throw new Error('Invalid animation frame');
                return { ...frame };
            });
            const duration = frames.reduce((sum, frame) => sum + frame.durationMs, 0);
            if (!Number.isFinite(duration)) throw new Error('Invalid animation duration');
            this.tracks.set(track.gid, { frames, duration });
        }
        for (const track of this.tracks.values()) for (const frame of track.frames)
            if (this.tracks.has(frame.gid)) throw new Error('Animation frames must be static tiles');
    }

    has(gid: number): boolean { return this.tracks.has(gid); }

    resolve(gid: number, elapsedMs: number): number {
        const track = this.tracks.get(gid);
        if (!track) return gid;
        if (!Number.isFinite(elapsedMs)) throw new Error('Invalid animation time');
        let time = ((elapsedMs % track.duration) + track.duration) % track.duration;
        for (const frame of track.frames) {
            if (time < frame.durationMs) return frame.gid;
            time -= frame.durationMs;
        }
        return track.frames[0].gid;
    }

    signature(elapsedMs: number): string {
        return Array.from(this.tracks.keys(), gid => this.resolve(gid, elapsedMs)).join(',');
    }
}
