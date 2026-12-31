export type Moment = 'REF' | 'VEL' | 'SW' | 'ZDR' | 'PHI' | 'RHO';
/** Everything the engine can hand to the renderer. SRV is VELD minus storm motion, applied in the shader. */
export type Field = Moment | 'VELD' | 'KDP' | 'ROT' | 'CREF' | 'ET' | 'VIL' | 'VILD' | 'MEHS' | 'POSH' | 'HCA' | 'HSWATH' | 'RSWATH' | 'RAIN';

/** Polar grid. value = (raw - offset) / scale; raw 0 = no data, raw 1 = range folded. Distances in km. */
export interface Grid {
  gates: number; first: number; spacing: number;
  scale: number; offset: number;
  data: Uint8Array | Uint16Array;
}
export interface Sweep {
  index: number; el: number; n: number; time: number; end: number; nyq: number; complete: boolean;
  /** Elevation the radar was told to scan, from its scan table. Absent in files that carry no table. */
  cmd?: number;
  /** Nyquist velocity of each beam, only where it changes within the sweep. `nyq` is then the commonest. */
  nyqs?: Float32Array;
  az: Float32Array;
  grids: Partial<Record<Field, Grid>>;
  lut?: Float32Array;
}
export interface Volume {
  id: string; vcp: number; time: number;
  site: { lat: number; lon: number; alt: number };
  sweeps: Sweep[];
}
export interface Tilt { el: number; sweeps: number[] }

/** A grid ready for upload to the GPU, with everything needed to read values back. */
export interface FieldGrid extends Grid {
  field: Field; n: number; el: number; time: number; nyq: number;
  /** Fractional radial position per azimuth bin; -1 where the sweep has a gap. */
  lut: Float32Array;
  site: Volume['site'];
  tilt: number; pass: number; passes: number;
  /** Elevation to show people, matching the tilt list. `el` is the measured one, for geometry. */
  nominal?: number;
}
export interface Env { /** Freezing level above sea level, km. Can lie below the ground. Missing when no sounding is known. */ sea?: number; h0: number; h20: number; u: number; v: number }

export interface CellScan {
  lat: number; lon: number; dbz: number; dbzHt: number; top: number; vil: number; vild: number;
  mehs: number; posh: number; rot: number; rotLat: number; rotLon: number; vrot: number; debris: boolean; area: number;
  /** When the beams that show the storm, and its rotation, passed over it. A volume takes minutes, and repeated low scans replace earlier ones. */
  t?: number; rotT?: number;
}
export interface VolumeInfo {
  id: string; vcp: number; time: number; end: number; site: Volume['site'];
  tilts: { el: number; passes: number; times: number[]; fields: Moment[] }[];
  partial: boolean; /** The echo of the lowest tilt is here, its wind is still on the way. */ early?: boolean;
}
