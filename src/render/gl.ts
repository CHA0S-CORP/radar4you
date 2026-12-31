/** Start building a program. The driver may work on it in the background, so ask `done` before `finish`, which waits and throws if it failed. */
export function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!, par = gl.getExtension('KHR_parallel_shader_compile'), parts = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([t, s]) => {
    const h = gl.createShader(t)!; gl.shaderSource(h, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + s); gl.compileShader(h); gl.attachShader(p, h); return h;
  });
  gl.linkProgram(p);
  return { done: () => !par || gl.isContextLost() || !!gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR), finish() {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(parts.map((h) => gl.getShaderInfoLog(h)).find(Boolean) || gl.getProgramInfoLog(p) || 'The graphics driver gave no reason');
    const cache = new Map<string, WebGLUniformLocation | null>();
    return { p, u: (n: string) => { if (!cache.has(n)) cache.set(n, gl.getUniformLocation(p, n)); return cache.get(n)!; } };
  } };
}
export const program = (gl: WebGL2RenderingContext, vs: string, fs: string) => compile(gl, vs, fs).finish();
export function tex2d(gl: WebGL2RenderingContext, t: WebGLTexture, ifmt: number, w: number, h: number, fmt: number, type: number, data: ArrayBufferView | null, filter: number) {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
}
