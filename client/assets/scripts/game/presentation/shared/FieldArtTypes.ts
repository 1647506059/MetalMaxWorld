import type { Bounds } from '../../content/definitions/MapDefinition';

export interface FieldTheme {
    kind: 'world' | 'town' | 'factory' | 'outpost';
    area: string;
    title?: string;
    panel: string;
    line: string;
    accent: string;
}

/** A rectangle in map pixels, optionally gated by the visibility of a landmark. */
export interface FieldDressing extends Bounds {
    color: string;
    objectId?: string;
}
