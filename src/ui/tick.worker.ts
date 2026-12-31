/** A clock for work that must go on in a hidden tab, where the page's own timers slow to one a second and later one a minute. */
onmessage = ({ data }: MessageEvent<[id: number, ms: number]>) => { setTimeout(() => postMessage(data[0]), data[1]); };
