/** Far above any real record (about 0.5 MB), low enough that a hostile one cannot exhaust memory. */
const MAX_OUT = 32 << 20;
/** Four tables, so the checksum can take four bytes a step. */
const CRC = Array.from({ length: 4 }, () => new Int32Array(256));
for (let i = 0; i < 256; i++) {
  let c = i << 24;
  for (let k = 0; k < 8; k++) c = c < 0 ? (c << 1) ^ 0x04c11db7 : c << 1;
  CRC[0][i] = c;
}
for (let k = 1; k < 4; k++) for (let i = 0; i < 256; i++) CRC[k][i] = (CRC[k - 1][i] << 8) ^ CRC[0][CRC[k - 1][i] >>> 24];
function crc(d: Uint8Array, a: number, b: number): number {
  const [t0, t1, t2, t3] = CRC;
  let c = -1;
  for (; a + 4 <= b; a += 4) { c ^= (d[a] << 24) | (d[a + 1] << 16) | (d[a + 2] << 8) | d[a + 3]; c = t3[c >>> 24] ^ t2[(c >>> 16) & 255] ^ t1[(c >>> 8) & 255] ^ t0[c & 255]; }
  for (; a < b; a++) c = (c << 8) ^ t0[(c >>> 24) ^ d[a]];
  return ~c >>> 0;
}

/** Codes up to this long are looked up in one step. Longer ones are rare. */
const FAST = 10;
/** Working memory for one block, kept between records: a fresh one each time costs 3.6 MB of clearing. */
let work = new Uint32Array(0);

/** Minimal, fast bzip2 decompressor. NEXRAD LDM records are small independent bzip2 streams. */
export function bunzip2(src: Uint8Array, sizeHint = src.length * 8): Uint8Array {
  let pos = 0, bitBuf = 0, bitCnt = 0;
  let out = new Uint8Array(Math.min(MAX_OUT, Math.max(sizeHint, 1 << 16))), op = 0;

  const bits = (n: number): number => {
    let r = 0;
    while (n > 0) {
      if (bitCnt === 0) {
        if (pos >= src.length) throw new Error('bzip2: unexpected end of data');
        bitBuf = src[pos++]; bitCnt = 8;
      }
      const take = n < bitCnt ? n : bitCnt;
      r = (r << take) | ((bitBuf >> (bitCnt - take)) & ((1 << take) - 1));
      bitCnt -= take; n -= take;
    }
    return r >>> 0;
  };

  if (bits(24) !== 0x425a68) throw new Error('bzip2: bad signature');
  const level = bits(8) - 48;
  if (level < 1 || level > 9) throw new Error('bzip2: bad block size');
  const size = level * 100000; if (work.length < size) work = new Uint32Array(size); const tt = work.subarray(0, size);

  for (;;) {
    const hi = bits(24), lo = bits(24);
    if (hi === 0x177245 && lo === 0x385090) break;
    if (hi !== 0x314159 || lo !== 0x265359) throw new Error('bzip2: bad block header');
    const want = bits(32), from = op;
    if (bits(1)) throw new Error('bzip2: randomised blocks are unsupported');
    const origPtr = bits(24);

    const used = bits(16), sym = new Uint8Array(256);
    let nSym = 0;
    for (let i = 0; i < 16; i++) if (used & (0x8000 >> i)) {
      const m = bits(16);
      for (let j = 0; j < 16; j++) if (m & (0x8000 >> j)) sym[nSym++] = i * 16 + j;
    }
    const nGroups = bits(3), nSel = bits(15), alpha = nSym + 2;
    if (!nSym || nGroups < 2 || nGroups > 6 || !nSel) throw new Error('bzip2: bad block');
    const mtfSel = [0, 1, 2, 3, 4, 5], sel = new Uint8Array(nSel);
    for (let i = 0; i < nSel; i++) {
      let j = 0;
      while (bits(1)) if (++j >= nGroups) throw new Error('bzip2: bad selector');
      const v = mtfSel[j]; mtfSel.splice(j, 1); mtfSel.unshift(v); sel[i] = v;
    }

    const tables: { limit: Int32Array; base: Int32Array; perm: Uint16Array; quick: Uint16Array; long: number }[] = [];
    for (let g = 0; g < nGroups; g++) {
      const len = new Uint8Array(alpha);
      let l = bits(5), min = 32, max = 0;
      for (let i = 0; i < alpha; i++) {
        while (bits(1)) l += bits(1) ? -1 : 1;
        if (l < 1 || l > 20) throw new Error('bzip2: bad code length');
        len[i] = l; if (l < min) min = l; if (l > max) max = l;
      }
      const count = new Int32Array(22), perm = new Uint16Array(alpha);
      for (let i = 0; i < alpha; i++) count[len[i]]++;
      let p = 0;
      for (let k = min; k <= max; k++) for (let i = 0; i < alpha; i++) if (len[i] === k) perm[p++] = i;
      const limit = new Int32Array(22).fill(0x7fffffff), base = new Int32Array(22);
      let code = 0, seen = 0;
      for (let k = min; k <= max; k++) {
        base[k] = seen - code;
        code += count[k]; seen += count[k];
        limit[k] = code - 1;
        code <<= 1;
      }
      // For every possible next FAST bits: the symbol they start with and how many of them it took. 0 means longer than that
      const quick = new Uint16Array(1 << FAST);
      for (let k = min; k <= Math.min(max, FAST); k++) for (let c = limit[k] - count[k] + 1; c <= limit[k]; c++) quick.fill((perm[c + base[k]] << 4) | k, c << (FAST - k), (c + 1) << (FAST - k));
      tables.push({ limit, base, perm, quick, long: Math.max(FAST + 1, min) });
    }

    const mtf = new Uint8Array(256);
    for (let i = 0; i < 256; i++) mtf[i] = i;
    const counts = new Int32Array(256), eob = nSym + 1;
    let n = 0, run = 0, runBit = 1, gi = 0, left = 0, t = tables[0];
    // Up to 32 bits at a time. Past the end come zeros, and that is an error once they are used
    let bb = bitBuf & ((1 << bitCnt) - 1), bc = bitCnt;
    for (;;) {
      if (left === 0) { if (gi >= nSel) throw new Error('bzip2: ran out of selectors'); t = tables[sel[gi++]]; left = 50; }
      left--;
      while (bc <= 24) { bb = (bb << 8) | (pos < src.length ? src[pos] : 0); pos++; bc += 8; }
      let s: number; const q = t.quick[(bb >>> (bc - FAST)) & ((1 << FAST) - 1)];
      if (q) { bc -= q & 15; s = q >> 4; }
      else {
        let k = t.long, code = (bb >>> (bc - k)) & ((1 << k) - 1);
        while (code > t.limit[k]) { if (++k > 20) throw new Error('bzip2: bad code'); code = (bb >>> (bc - k)) & ((1 << k) - 1); }
        bc -= k; s = t.perm[code + t.base[k]];
      }
      if (s < 2) { run += runBit << s; runBit <<= 1; if (run > tt.length) throw new Error('bzip2: block overflow'); continue; }
      if (run) {
        const b = sym[mtf[0]];
        if (n + run > tt.length) throw new Error('bzip2: block overflow');
        counts[b] += run;
        tt.fill(b, n, n + run);
        n += run; run = 0; runBit = 1;
      }
      if (s === eob) break;
      if (pos - (bc >> 3) > src.length) throw new Error('bzip2: unexpected end of data');
      const j = s - 1, m = mtf[j];
      if (j < 24) for (let i = j; i > 0; i--) mtf[i] = mtf[i - 1]; else mtf.copyWithin(1, 0, j);
      mtf[0] = m;
      const b = sym[m];
      if (n >= tt.length) throw new Error('bzip2: block overflow');
      counts[b]++; tt[n++] = b;
    }

    // Hand whole unread bytes back
    const back = bc >> 3; pos -= back; bb >>>= back * 8; bc &= 7;
    if (pos > src.length) throw new Error('bzip2: unexpected end of data');
    bitCnt = bc; bitBuf = bb;

    if (origPtr >= n) throw new Error('bzip2: bad block');
    let sum = 0;
    for (let i = 0; i < 256; i++) { const c = counts[i]; counts[i] = sum; sum += c; }
    for (let i = 0; i < n; i++) tt[counts[tt[i] & 255]++] |= i << 8;

    let p = tt[origPtr] >>> 8, rep = 0, prev = -1;
    for (let i = 0; i < n; i++) {
      const e = tt[p], b = e & 255; p = e >>> 8;
      if (op + 256 > out.length) { if (out.length >= MAX_OUT) throw new Error('bzip2: record too large'); const g = new Uint8Array(out.length * 2); g.set(out); out = g; }
      if (rep === 4) { out.fill(prev, op, op + b); op += b; rep = 0; prev = -1; continue; }
      if (b === prev) rep++; else { rep = 1; prev = b; }
      out[op++] = b;
    }
    if (crc(out, from, op) !== want) throw new Error('bzip2: checksum mismatch');
  }
  return out.slice(0, op);
}
