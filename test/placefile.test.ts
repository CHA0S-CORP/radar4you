import { expect, it } from 'vitest';
import { fields, parsePlacefile } from '../src/data/placefile';
it('ignores comments after values, as in the format’s own polygon example', () => {
  const p = parsePlacefile('Threshold: 100 ; near\nColor: 0 255 0 ; green\nPlace: 35.9,-95, KTQH ; note\nPolygon:\n35,-97 ; start\n36,-97\n36,-98\n35,-97 ; closes it\nEnd: ; done');
  expect(p.shapes[0]).toMatchObject({ text: 'KTQH', color: [0, 255, 0, 255], thr: 100 }); expect(p.shapes[1]).toMatchObject({ k: 'poly', color: [0, 255, 0, 255] }); expect(p.skipped).toBe(0);
});
it('splits quoted, spaced and empty fields', () => { expect(fields('35, -97, 1, "A, b; c" , "it said "5" hail" today"')).toEqual(['35', '-97', '1', 'A, b; c', 'it said "5" hail" today']); expect(fields('1,,3 ; x')).toEqual(['1', '', '3']); });
it('drops positions that would stop the map drawing', () => { const p = parsePlacefile('Place: 95,-97,A\nPlace: x,-97,B\nObject: 91,-97\nText: 0,0,1,"C"\nEnd:\nIcon: 35,-97,0,1,1.5\nLine: 1,0\n35,-97\n999,1\n36,-97\nEnd:\nPlace: 35,-97,ok'); expect(p.shapes.map((s) => s.k)).toEqual(['line', 'text']); expect(p.shapes[0]).toMatchObject({ pts: [{ lat: 35 }, { lat: 36 }] }); expect(p.skipped).toBe(5); });
it('draws triangles, averages corner colors and counts images it cannot draw', () => { const p = parsePlacefile('Triangles:\n35,-97,200,0,0\n36,-97,100,0,0\n36,-98,0,0,0\nEnd:\nImage: "a.png"\n35,-97,0,0\n36,-97,0,1\n36,-98,1,1\nEnd:'); expect(p.shapes).toHaveLength(1); expect(p.shapes[0]).toMatchObject({ k: 'poly', color: [100, 0, 0, 255] }); expect(p.skipped).toBe(1); });
it('limits refresh, amount and icon addresses', () => {
  expect(parsePlacefile('Refresh: 99999999').refresh).toBe(86400); expect(parsePlacefile('Refresh: abc').refresh).toBe(0);
  const p = parsePlacefile('Place: 35,-97,A\n'.repeat(20100)); expect(p.shapes).toHaveLength(20000); expect(p.skipped).toBe(100);
  const i = parsePlacefile('IconFile: 1, 30, 30, 15, 15, "javascript:alert(1)"\nIconFile: 2, 0, 30, 1, 1, "a.png"\nIconFile: 3, 30, 30, 15, 15, "a.png"', 'https://x.test/p/b.txt'); expect(Object.keys(i.icons)).toEqual(['3']); expect(i.icons[3].url).toBe('https://x.test/p/a.png');
});
it('keeps holes and rings apart inside an Object', () => { const p = parsePlacefile('Object: 35,-97\nPolygon:\n0,0\n10,0\n10,10\n0,0\n2,2\n4,2\n4,4\n2,2\nEnd:\nEnd:'); expect(p.shapes[0].k === 'poly' && p.shapes[0].rings.length).toBe(2); });
