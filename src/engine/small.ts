/** Phones and tablets get by with less memory. */
export const SMALL = (((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 8) <= 4) || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
