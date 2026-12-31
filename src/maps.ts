import type { Map } from 'maplibre-gl';
/** Live map instances by pane, shared by code that must not depend on the UI. */
export const maps: (Map | undefined)[] = [];
