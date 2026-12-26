// The few loops the tile reader spends its time in. Images are height x width
// x channels (channels together), channel counts padded up to a multiple of 8.
// Built twice by build.sh: with SIMD, and without for browsers lacking it.
typedef float v4 __attribute__((vector_size(16), aligned(4)));
typedef unsigned char u8;
#define LOAD(p) (*(const v4 *)(p))
#define STORE(p, v) (*(v4 *)(p) = (v))
#define SPLAT(x) ((v4){(x), (x), (x), (x)})
#define EXPORT(n) __attribute__((export_name(#n)))

static inline v4 relu(v4 x) {
#ifdef __wasm_simd128__
  return __builtin_wasm_pmax_f32x4(x, SPLAT(0.f));
#else
  for (int i = 0; i < 4; i++) x[i] = x[i] > 0 ? x[i] : 0;
  return x;
#endif
}

// n rows of `in` numbers -> n rows of `out` numbers. Weights in blocks of 8
// outputs: w[out/8][in][8]; b[out]. `act`: clamp at zero.
EXPORT(mul) void mul(const float *x, int n, int in, const float *w, const float *b, int out, float *y, int act) {
  for (int o = 0; o < out; o += 8) {
    const float *wo = w + o * in;
    v4 b0 = LOAD(b + o), b1 = LOAD(b + o + 4);
    int r = 0;
    for (; r + 4 <= n; r += 4) {
      const float *p = x + r * in, *q = p + in, *s = q + in, *t = s + in;
      v4 a0 = b0, a1 = b1, c0 = b0, c1 = b1, d0 = b0, d1 = b1, e0 = b0, e1 = b1;
      for (int i = 0; i < in; i++) {
        v4 w0 = LOAD(wo + i * 8), w1 = LOAD(wo + i * 8 + 4), v;
        v = SPLAT(p[i]); a0 += v * w0; a1 += v * w1;
        v = SPLAT(q[i]); c0 += v * w0; c1 += v * w1;
        v = SPLAT(s[i]); d0 += v * w0; d1 += v * w1;
        v = SPLAT(t[i]); e0 += v * w0; e1 += v * w1;
      }
      if (act) { a0 = relu(a0); a1 = relu(a1); c0 = relu(c0); c1 = relu(c1); d0 = relu(d0); d1 = relu(d1); e0 = relu(e0); e1 = relu(e1); }
      float *z = y + r * out + o;
      STORE(z, a0); STORE(z + 4, a1); z += out;
      STORE(z, c0); STORE(z + 4, c1); z += out;
      STORE(z, d0); STORE(z + 4, d1); z += out;
      STORE(z, e0); STORE(z + 4, e1);
    }
    for (; r < n; r++) {
      const float *p = x + r * in;
      v4 a0 = b0, a1 = b1;
      for (int i = 0; i < in; i++) { v4 v = SPLAT(p[i]); a0 += v * LOAD(wo + i * 8); a1 += v * LOAD(wo + i * 8 + 4); }
      if (act) { a0 = relu(a0); a1 = relu(a1); }
      STORE(y + r * out + o, a0); STORE(y + r * out + o + 4, a1);
    }
  }
}

// 3x3 patches laid out as rows for mul: x[h][w][c] -> t[count][9*c], from output row y0 on
EXPORT(patches) void patches(const float *x, int h, int w, int c, int stride, int y0, int rows, float *t) {
  int ow = (w + stride - 1) / stride;
  for (int oy = y0; oy < y0 + rows; oy++)
    for (int ox = 0; ox < ow; ox++)
      for (int ky = -1; ky <= 1; ky++)
        for (int kx = -1; kx <= 1; kx++) {
          int yy = oy * stride + ky, xx = ox * stride + kx;
          int in = yy >= 0 && yy < h && xx >= 0 && xx < w;
          const float *p = x + (yy * w + xx) * c;
          for (int i = 0; i < c; i++) *t++ = in ? p[i] : 0;
        }
}

// each channel with its own 3x3: w[9][c], b[c]; always clamped at zero
EXPORT(depthwise) void depthwise(const float *x, int h, int w, int c, int stride, const float *k, const float *b, float *y) {
  for (int oy = 0; oy * stride < h; oy++)
    for (int ox = 0; ox * stride < w; ox++, y += c) {
      int cy = oy * stride, cx = ox * stride;
      int inside = cy > 0 && cy < h - 1 && cx > 0 && cx < w - 1;
      for (int i = 0; i < c; i += 4) {
        v4 a = LOAD(b + i);
        for (int j = 0; j < 9; j++) {
          int yy = cy + j / 3 - 1, xx = cx + j % 3 - 1;
          if (inside || (yy >= 0 && yy < h && xx >= 0 && xx < w)) a += LOAD(x + (yy * w + xx) * c + i) * LOAD(k + j * c + i);
        }
        STORE(y + i, relu(a));
      }
    }
}

EXPORT(add) void add(const float *a, const float *b, int n, float *y) {
  for (int i = 0; i < n; i += 4) STORE(y + i, LOAD(a + i) + LOAD(b + i));
}

// every pixel doubled both ways
EXPORT(up2) void up2(const float *x, int h, int w, int c, float *y) {
  for (int oy = 0; oy < 2 * h; oy++)
    for (int ox = 0; ox < 2 * w; ox++, y += c) {
      const float *p = x + (oy / 2 * w + ox / 2) * c;
      for (int i = 0; i < c; i += 4) STORE(y + i, LOAD(p + i));
    }
}
