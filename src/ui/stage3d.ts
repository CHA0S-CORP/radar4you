/** The open 3D view, so the exporter can turn the camera and ask for a finished picture. */
export interface Stage3D { /** Draw one finished picture now, turned by this many radians from where the person left it. */ draw(turn: number, /** Moment of a film in ms, or null for no lightning. */ film?: number | null): void; restore(): void; /** Nothing is being rebuilt. */ idle(): boolean; mode: 'shell' | 'cloud' | 'real' }
export const stage3d: { current: Stage3D | null } = { current: null };
