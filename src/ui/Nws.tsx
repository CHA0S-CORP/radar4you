import { useEffect, useRef } from 'react';
import { useApp } from '../state';
import { IconButton } from './bits';
import { useCompact } from './mobile';

const set = useApp.setState;
const Src = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;
const mb = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
/** Straight to the source, grouped by what someone is likely to want. */
const LINKS: [string, [string, string, string][]][] = [
  ['Stay safe', [['https://www.weather.gov', 'Your local forecast', 'Warnings and forecasts for any place'], ['https://www.weather.gov/safety/', 'Weather safety', 'What to do in a tornado, flood, lightning or heat'], ['https://www.weather.gov/nwr/', 'NOAA Weather Radio', 'Warnings that reach you when the internet does not'], ['https://www.weather.gov/wrn/', 'Weather-Ready Nation', 'Prepare your home, school or work']]],
  ['Watch the weather', [['https://www.spc.noaa.gov', 'Storm Prediction Center', 'Severe weather outlooks and watches'], ['https://www.nhc.noaa.gov', 'National Hurricane Center', 'Storm tracks and advisories'], ['https://water.noaa.gov', 'National Water Prediction Service', 'Rivers and flooding'], ['https://radar.weather.gov', 'Official NWS radar', 'The Weather Service’s own viewer']]],
  ['Learn and take part', [['https://www.noaa.gov/jetstream', 'JetStream', 'A free online school for weather'], ['https://www.weather.gov/skywarn/', 'SKYWARN', 'Free classes to become a storm spotter'], ['https://www.weather.gov/owlie/', 'Owlie Skywarn', 'Weather safety for children'], ['https://www.weather.gov/careers', 'Careers', 'Work as a forecaster, or alongside one']]],
  ['Use the data', [['https://www.weather.gov/documentation/services-web-api', 'NWS API', 'Warnings and forecasts for your own app'], ['https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar', 'Radar archive', 'Scans going back to the 1990s'], ['https://www.weather.gov/srh/nwsoffices', 'Local offices', 'Find the forecasters who cover your area'], ['https://www.weather.gov/contact', 'Contact the NWS', 'Questions, thanks and corrections']]],
];
/** Why this app can exist: the people and the open data behind it. Every figure comes from the linked page. */
export default function Nws() {
  const ref = useRef<HTMLDialogElement>(null), cache = useApp((s) => s.cache), phone = useCompact(), close = () => set({ nws: false });
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="nws" aria-labelledby="nws-t" onClose={close} onClick={(e) => e.target === ref.current && close()}>
    <span className="shut"><IconButton n="close" label="Close" quiet onClick={close} /></span>
    <h1 id="nws-t">You already own this data</h1>
    <p className="lead">Every storm in Radar4You was measured by public radars, archived by public servants and handed to everyone for free. Take that away and this app is an empty map.</p>
    <a className="nwslogo" href="https://www.weather.gov" target="_blank" rel="noreferrer"><img src={`${import.meta.env.BASE_URL}nws/nws-logo.png`} width="76" height="76" alt="National Weather Service logo" /><span><b>National Weather Service</b>Visit weather.gov, the official source</span></a>
    <svg className="chain" viewBox={phone ? '20 18 424 136' : '0 0 640 176'} role="img" aria-label="A radar beam finds a storm. The data goes to forecasters, who send warnings, and to a public archive, which anyone can open, including this page.">
      <path d="M58 116L250 34L262 78Z" fill="var(--ember)" opacity=".2" /><path d="M58 116L256 56" stroke="var(--ember)" strokeWidth="1.500" strokeDasharray="5 5" fill="none" />
      <path d="M232 82c-16 0-24-10-22-22 2-11 12-16 21-14 5-14 19-21 33-16 9 3 14 10 16 17 13-2 23 5 23 17 0 11-9 18-20 18z" fill="var(--line)" /><path d="M236 90l-6 15M252 90l-6 15M268 90l-6 15M284 90l-6 15" stroke="var(--hail)" strokeWidth="2.500" strokeLinecap="round" />
      <circle cx="50" cy="118" r="15" fill="var(--cloud)" /><path d="M43 132h14l5 30H38z" fill="var(--edge)" />
      <path d="M72 140H398M398 140V62h26M398 140h26" stroke="var(--edge)" strokeWidth="2" fill="none" /><path d="M424 55l12 7-12 7zM424 133l12 7-12 7z" fill="var(--edge)" />
      {!phone && <><g className="big"><text x="446" y="58">Forecasters</text><text x="446" y="136">Public archive</text></g><g><text x="446" y="76">who issue the warnings</text><text x="446" y="154">open to anyone, no account</text><text x="80" y="160">160 radars scan day and night</text></g></>}
    </svg>
    {phone && <p className="chain-key" aria-hidden="true">160 radars scan day and night. Each scan goes to the forecasters who issue the warnings, and to a public archive open to anyone, no account.</p>}
    <h2>What the National Weather Service does</h2>
    <p>Its mission is “the protection of life and property.” Congress and President Grant created the first national weather service in <Src href="https://www.weather.gov/timeline">February 1870</Src>. Today, when a tornado warning reaches a phone, a forecaster at a local office decided to send it.</p>
    <dl className="figures"><div><dt>122</dt><dd>local forecast offices</dd></div><div><dt>6.3 billion</dt><dd>observations a day</dd></div><div><dt>1.5 million</dt><dd>forecasts a year</dd></div><div><dt>50,000</dt><dd>warnings a year</dd></div></dl>
    <p className="dim src">Figures from <Src href="https://www.weather.gov/about/forecastsandservice">the National Weather Service</Src>.</p>
    <p>The radar network is <Src href="https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar">160 radars</Src>, run together by the Weather Service, the Federal Aviation Administration and the Air Force. NOAA Weather Radio broadcasts warnings from <Src href="https://www.weather.gov/nwr/">more than 1,000 transmitters</Src>, around the clock. And <Src href="https://www.weather.gov/skywarn/">350,000 to 400,000 trained volunteers</Src> report what radar cannot see.</p>
    <h2>Why open data matters</h2>
    <ul>
      <li><b>Everyone gets the same picture.</b> A farmer, a school, a TV station and a researcher can all open the scan a forecaster is looking at.</li>
      <li><b>Anyone can check it.</b> The archive goes back to the 1990s, so a claim about a storm can be tested against what the radar saw.</li>
      <li><b>Anyone can build on it.</b> Weather apps, flood models, student projects and this page start from the same free files. No contract, no key, no fee.</li>
      <li><b>Safety does not depend on a subscription.</b> A warning works best when nobody has to pay to see it.</li>
    </ul>
    <p>The rule is short. Weather Service information is <Src href="https://www.weather.gov/disclaimer">“in the public domain,”</Src> free to use “for any lawful purpose.” Cloud copies come through <Src href="https://www.noaa.gov/information-technology/open-data-dissemination">NOAA’s Open Data Dissemination program</Src>.</p>
    {cache && cache.bytes > 1e6 && <p className="used"><b>{mb(cache.bytes)}</b> of public radar data is saved on this device right now, from {cache.files} scans. It cost you nothing extra.</p>}
    <h2>What you can do</h2>
    <ul>
      <li>Get warnings from more than one place: a NOAA Weather Radio, weather.gov, and emergency alerts turned on in your phone.</li>
      <li>Take a free <Src href="https://www.weather.gov/skywarn/">SKYWARN</Src> class and become a spotter.</li>
      <li>Tell people where the data comes from. If you value it, tell the people who represent you.</li>
    </ul>
    <h2>Go to the source</h2>
    <div className="links">{LINKS.map(([t, l]) => <section key={t}><h3>{t}</h3><ul>{l.map(([href, name, what]) => <li key={href}><Src href={href}>{name}</Src><small>{what}</small></li>)}</ul></section>)}</div>
    <p className="dim">The logo belongs to the National Weather Service and is shown here only to mark the link to its website. Radar4You is an independent project. It is not affiliated with or endorsed by NOAA or the National Weather Service, and colors, storm markers and estimates here are its own processing of their data.</p>
  </dialog>;
}
