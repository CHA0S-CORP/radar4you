// What a page of this app may load. The server sends it as a header; a build for a plain file host carries it in the page (vite.config.ts).
const S3 = ['unidata-nexrad-level2', 'unidata-nexrad-level2-chunks', 'noaa-mrms-pds', 'noaa-goes16', 'noaa-goes17', 'noaa-goes18', 'noaa-goes19'].map((b) => `https://${b}.s3.amazonaws.com`).join(' ');
/** Hosts of the photos that the tutorial links to. Keep in step with src/learn/storms.ts. */
const photos = 'https://upload.wikimedia.org https://www.weather.gov https://live.staticflickr.com';
export const policy = `default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; manifest-src 'self'; img-src 'self' data: blob: ${photos}; media-src 'self' blob:; connect-src 'self' blob: ${S3} https://api.weather.gov https://mesonet.agron.iastate.edu https://api.open-meteo.com https://historical-forecast-api.open-meteo.com https://tiles.openfreemap.org https://nowcoast.noaa.gov https://gibs.earthdata.nasa.gov; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`;
export const permissions = 'geolocation=(self), screen-wake-lock=(self), camera=(), microphone=()';
