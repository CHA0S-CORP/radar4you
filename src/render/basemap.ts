import type { StyleSpecification } from 'maplibre-gl';
import { mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countiesUrl from 'us-atlas/counties-10m.json?url';

export interface Borders { counties: GeoJSON.MultiLineString; states: GeoJSON.MultiLineString }
let borders: Promise<Borders> | undefined;
export const loadBorders = () => (borders ??= fetch(countiesUrl).then((r) => r.json()).then((t: Topology<{ counties: GeometryCollection; states: GeometryCollection; nation: GeometryCollection }>) => ({
  counties: mesh(t as never, t.objects.counties as never, (a, b) => a !== b && String(a.id).slice(0, 2) === String(b.id).slice(0, 2)) as GeoJSON.MultiLineString,
  states: mesh(t as never, t.objects.states as never) as GeoJSON.MultiLineString,
})));

const name = ['coalesce', ['get', 'name:en'], ['get', 'name']] as never;
const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const halo = { 'text-halo-color': '#141726', 'text-halo-width': 1.6, 'text-halo-blur': 0.4 };
const place = (id: string, cls: string[], minzoom: number, size: [number, number, number, number], color: string, extra: object = {}): StyleSpecification['layers'][number] => ({
  id, type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom, filter: ['in', ['get', 'class'], ['literal', cls]] as never,
  layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], size[0], size[1], size[2], size[3]], 'text-padding': 6, 'symbol-sort-key': ['get', 'rank'] as never, ...extra },
  paint: { 'text-color': color, ...halo },
});
export const basemap = (): StyleSpecification => ({
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, counties: { type: 'geojson', data: empty }, states: { type: 'geojson', data: empty } },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#1b1f30' } },
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#141726' } },
    { id: 'urban', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 7, filter: ['==', ['get', 'class'], 'residential'], paint: { 'fill-color': '#23283d' } },
    { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8, paint: { 'line-color': '#141726', 'line-width': 1.2 } },
    // radar goes in here
    { id: 'street', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11, filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary', 'minor']]], paint: { 'line-color': '#c9cfe6', 'line-opacity': 0.22, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 2] } },
    { id: 'highway', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 7.5, filter: ['in', ['get', 'class'], ['literal', ['trunk', 'primary']]], paint: { 'line-color': '#c9cfe6', 'line-opacity': 0.3, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 13, 2] } },
    { id: 'interstate', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 5, filter: ['==', ['get', 'class'], 'motorway'], paint: { 'line-color': '#e2c9bd', 'line-opacity': 0.5, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 9, 1.4, 13, 3] } },
    { id: 'counties', type: 'line', source: 'counties', minzoom: 5, paint: { 'line-color': '#b4bcda', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.12, 8, 0.36], 'line-width': 0.8 } },
    { id: 'states', type: 'line', source: 'states', paint: { 'line-color': '#e9ebf5', 'line-opacity': 0.62, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 9, 1.8] } },
    { id: 'shield', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 8, filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['let', 'r', ['to-string', ['get', 'ref']], ['case', ['>=', ['index-of', ';', ['var', 'r']], 0], ['slice', ['var', 'r'], 0, ['index-of', ';', ['var', 'r']]], ['var', 'r']]] as never, 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-rotation-alignment': 'viewport' }, paint: { 'text-color': '#e2c9bd', ...halo } },
    place('village', ['village', 'hamlet', 'suburb'], 9.5, [9, 10, 14, 13], '#a7afcd'),
    place('town', ['town'], 7.2, [7, 10.5, 13, 15], '#c9cfe6'),
    place('city', ['city'], 4, [4, 11, 11, 18], '#e9ebf5'),
  ],
});
