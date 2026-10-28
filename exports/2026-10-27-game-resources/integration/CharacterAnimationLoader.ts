import { Animation, AnimationClip, JsonAsset, Rect, resources, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';

interface AnimationManifest {
    atlasFile?: string;
    meta: { image: string };
    frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
    animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }>;
}
export interface CharacterAnimationHandle {
    readonly names: readonly string[];
    play(name: string): void;
    dispose(): void;
}

/** Creates real Creator clips through the installed 3.8.8 API, from the delivered PNG/JSON. */
export async function loadCharacterAnimations(sprite: Sprite, resourceDirectory: string, manifestName = 'animations'): Promise<CharacterAnimationHandle> {
    const manifestAsset = await new Promise<JsonAsset>((resolve, reject) => resources.load(`${resourceDirectory}/${manifestName}`, JsonAsset, (error, value) => error ? reject(error) : resolve(value)));
    const manifest = manifestAsset.json as unknown as AnimationManifest;
    if (!manifest?.frames || !manifest.animations || !manifest.meta) throw new Error('Invalid character animation manifest');
    const image = (manifest.atlasFile || manifest.meta.image).replace(/\.png$/i, '');
    const texture = await new Promise<Texture2D>((resolve, reject) => resources.load(`${resourceDirectory}/${image}/texture`, Texture2D, (error, value) => error ? reject(error) : resolve(value)));
    texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
    const frames = new Map<string, SpriteFrame>();
    for (const [name, definition] of Object.entries(manifest.frames)) {
        const r = definition.frame;
        if (![r.x, r.y, r.w, r.h].every(Number.isSafeInteger) || r.x < 0 || r.y < 0 || r.w < 1 || r.h < 1 || r.x + r.w > texture.width || r.y + r.h > texture.height) throw new Error(`Invalid frame rectangle: ${name}`);
        const frame = new SpriteFrame(); frame.texture = texture; frame.rect = new Rect(r.x, r.y, r.w, r.h); frames.set(name, frame);
    }
    const animation = sprite.node.getComponent(Animation) || sprite.node.addComponent(Animation);
    const clips: AnimationClip[] = [];
    for (const [name, definition] of Object.entries(manifest.animations)) {
        const duration = definition.durationsMs[0];
        if (!definition.frames.length || definition.frames.length !== definition.durationsMs.length || !Number.isFinite(duration) || duration <= 0 || !definition.durationsMs.every(value => value === duration)) throw new Error(`Unsupported or invalid clip timing: ${name}`);
        const sequence = definition.frames.map(frame => { const value = frames.get(frame); if (!value) throw new Error(`Missing frame ${frame}`); return value; });
        const clip = AnimationClip.createWithSpriteFrames(sequence, 1000 / duration); clip.name = name; clip.wrapMode = definition.loop ? AnimationClip.WrapMode.Loop : AnimationClip.WrapMode.Normal;
        animation.addClip(clip, name); clips.push(clip);
    }
    const first = frames.values().next().value as SpriteFrame | undefined;
    if (first) { sprite.spriteFrame = first; sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.node.getComponent(UITransform)?.setContentSize(first.rect.width, first.rect.height); }
    let disposed = false;
    return {
        names: Object.freeze(clips.map(clip => clip.name)),
        play(name: string): void { if (disposed || !manifest.animations[name]) throw new Error(`Unknown or disposed character clip: ${name}`); animation.play(name); },
        dispose(): void { if (disposed) return; disposed = true; animation.stop(); for (const clip of clips) { animation.removeClip(clip, true); clip.destroy(); } frames.forEach(frame => frame.destroy()); },
    };
}
