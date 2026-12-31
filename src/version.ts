declare const __VERSION__: string;
declare const __BUILT__: string;
/** From package.json, set when the site is built. */
export const VERSION = __VERSION__;
/** When this copy was built, UTC. */
export const BUILT = __BUILT__.replace('T', ' ');
