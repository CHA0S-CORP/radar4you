/** Alert types a person can switch on and off. */
export type Kind = 'warning' | 'change' | 'watch' | 'rain' | 'heavy' | 'lightning' | 'hail' | 'wind' | 'rotation' | 'debris' | 'rainEnd' | 'quiet';
export const KINDS: { id: Kind; label: string; hint: string; on: boolean; official?: boolean }[] = [
  { id: 'warning', label: 'Warning issued', hint: 'Tornado, severe thunderstorm, flash flood and others that cover your place', on: true, official: true },
  { id: 'change', label: 'Warning upgraded or ended', hint: 'When a warning gets more serious, or stops covering your place', on: true, official: true },
  { id: 'watch', label: 'Watches and statements', hint: 'Storms are possible later. Also flood advisories', on: true, official: true },
  { id: 'rain', label: 'Rain soon', hint: 'Up to 30 minutes ahead', on: true },
  { id: 'lightning', label: 'Lightning', hint: 'Within 10 miles (16 km), or getting closer', on: true },
  { id: 'hail', label: 'Hail in the path', hint: 'Storm likely to drop hail on your place', on: true },
  { id: 'wind', label: 'Strong wind soon', hint: 'Only works near a radar, where its beam is close to the ground', on: true },
  { id: 'rotation', label: 'Rotation nearby', hint: 'Spinning air within 10 miles (16 km). It can come before a tornado', on: true },
  { id: 'debris', label: 'Possible tornado debris', hint: 'Radar may be seeing things a tornado has lifted', on: true },
  { id: 'heavy', label: 'Heavy rain', hint: 'About 1 inch (25 mm) or more within an hour. Streets can flood', on: true },
  { id: 'rainEnd', label: 'Rain has ended', hint: 'And no more is close', on: false },
  { id: 'quiet', label: '30 minutes without lightning', hint: 'Nothing seen within 10 miles (16 km) for half an hour', on: false },
];
export interface Notice {
  /** The same event keeps the same key, so an update replaces the old notice. */
  key: string; kind: Kind; place: string; placeName: string; title: string; lines: string[]; official: boolean; /** Weather Service office, or this app when it speaks about itself. */ from?: string;
  /** 3 act now, 2 soon, 1 good to know, 0 has ended. */ level: 0 | 1 | 2 | 3; /** Sounds even in quiet hours. */ always?: boolean; t: number; link: { hazard?: string; cell?: string };
}
