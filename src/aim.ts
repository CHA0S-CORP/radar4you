/** Where a slice or the 3D box goes for a storm. Its rotation, when that is part of the same storm: the strongest one nearby can belong to a neighbour. */
import { offset } from './follow';
export const aimAt = (c: { lat: number; lon: number; rot: number; rotLat: number; rotLon: number }): [number, number] => (c.rot > 0.7 && Math.hypot(...offset([c.lat, c.lon], [c.rotLat, c.rotLon])) < 6 ? [c.rotLat, c.rotLon] : [c.lat, c.lon]);
