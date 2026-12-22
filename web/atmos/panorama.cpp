// Offline, CPU-only 360-degree environment painter for Cinder Sky.
// Run web/atmos/bake.sh to generate all backgrounds and the near-cloud atlas.
// Optional direct use, from the project root:
// .tools/skyweb/panorama INDEX WIDTH OUTPUT.ppm  (0 through 4 or 5 for marine)
// .tools/skyweb/panorama OUTPUT.rgba  (1024x1024 unassociated RGBA8)
// Scene units are meters. Coordinates and order follow public/src/render.js.
// These are graded display colors designed for a soft reflection environment,
// with direct solar illuminance added separately by the live directional light.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstdlib>
#include <thread>
#include <vector>
using namespace std;
using V = float __attribute__((ext_vector_type(3)));
using C = float __attribute__((ext_vector_type(4)));
constexpr float pi = 3.141592654f;
int scene, W, H;
V sun, eye;
const V U[6] = {{.55, .65, .35},
                {-.233, .161, -.938},
                {-.233, .257, -.938},
                {-.233, .257, -.938},
                {-.233, .071, -.938},
                {-.233, .761, -.638}};
const V P[6] = {{0, 1960, 0}, {0, 512, 0}, {31, 1730, -4360}, {131, 231, -1030}, {130, 1840, -2330},
                {57, 2400, -3930}};
inline float sat(float t) {
  return min(1.f, max(0.f, t));
}
inline float sm(float t) {
  return t * t * (3 - 2 * t);
}
inline float smooth(float a, float b, float x) {
  return sm(sat((x - a) / (b - a)));
}
inline float sq(float x) {
  return x * x;
}
template <typename T> inline T mix(T a, T b, float k) {
  return a + (b - a) * k;
}
inline float dot(V a, V b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
inline V norm(V p) {
  return p / sqrtf(dot(p, p));
}
inline float rnd(unsigned h) {
  h ^= h >> 16;
  h *= 0x7feb352d;
  h ^= h >> 15;
  h *= 0x846ca68b;
  h ^= h >> 16;
  return float(h >> 8) * (1.f / 16777216.f);
}
template <typename F> void parallel(int n, F work) {
  atomic<int> i{0};
  vector<thread> threads;
  for (int k = 0; k < 6; k++)
    threads.emplace_back([&]() {
      for (;;) {
        int x = i.fetch_add(1);
        if (x >= n)
          return;
        work(x);
      }
    });
  for (auto &t : threads)
    t.join();
}
float noise[256 * 256];
inline float n(float x, float y) {
  int i = floorf(x), j = floorf(y);
  float a = sm(x - i), b = sm(y - j);
  int a0 = i & 255, a1 = (i + 1) & 255, b0 = (j & 255) * 256, b1 = ((j + 1) & 255) * 256;
  return mix(mix(noise[b0 + a0], noise[b0 + a1], a), mix(noise[b1 + a0], noise[b1 + a1], a), b);
}
inline float fb(float x, float z, int oct = 6) {
  float w = .54f, sum = 0;
  for (int k = 0; k < oct; k++) {
    sum += n(x, z) * w;
    float a = 1.66f * x - 1.18f * z;
    z = 1.18f * x + 1.66f * z;
    x = a;
    w *= .5f;
  }
  return sum;
}
inline float jag(float x, float z) {
  float w = .66f, sum = 0, weight = 1;
  for (int k = 0; k < 9; k++) {
    float ridge = sq(1.f - fabsf(n(x, z))) * weight;
    sum += w * (ridge - .54f);
    weight = min(1.f, ridge * 1.82f);
    float a = 1.76f * x - 1.073f * z;
    z = 1.073f * x + 1.76f * z;
    x = a;
    w *= .486f;
  }
  return sum;
}
constexpr int N = 2560;
constexpr float S = 18;
float heights[N][N];
// Ridged multifractals give the islands a common fault direction.
float altitude(float x, float z) {
  float warp = fb(x * .00034f, z * .00034f, 4);
  float u = x * .000274f + 11.23f + .255f * warp,
        v = z * .000274f + 38.54f + .186f * fb(z * .00021f, x * .00019f, 4);
  float range = fb(u * .53f, v * .57f, 4);
  float peak = jag(u, v);
  float islands = fb(u * 1.79f, v * 1.79f, 7);
  float h = (range * .51f + .52f) * (.6f + peak * .68f) + islands * .09f;
  float channel = abs(x + 1170.f * sinf(.00054f * z) + warp * 935.f);
  float bay = .72f * smooth(5600, 760, sqrtf(.78f * x * x + z * z)) +
              .7f * smooth(2980, 570, channel) * smooth(-7200, -3000, z);
  if (scene == 0) {
    float mainland = h - .183f;
    float seaLevel = 4180.f * (mainland - .418f * bay);

    return seaLevel * (.44f + .32f * smooth(40.f, 1760.f, seaLevel)) + 155.f * islands;
  }
  if (scene == 1)
    return (h - .335f - bay * .73f - .68f * smooth(-1000, -2500, z)) * 2360.f;
  return (h - .283f - bay * .85f) * 1330.f;
}

// Incise the coast. Rainfall takes the steepest downhill route. Traversing
// height groups high-to-low permits one forward pass for the entire basin.
// The high-frequency and smoothed discharge terms cut the ravine and its banks.
void rain() {
  constexpr int Q = 2048;
  vector<vector<int>> bucket(Q);
  vector<float> flux(N * N, 1), channel(N * N), temp(N * N);
  for (int j = 1; j < N - 1; j++)
    for (int i = 1; i < N - 1; i++) {
      float h = heights[j][i];
      if (h > 0)
        bucket[min(int(h * .43f), Q - 1)].push_back(j * N + i);
    }
  for (int q = Q - 1; q >= 0; --q)
    for (int p : bucket[q]) {
      int x = p % N, z = p / N;
      float h = heights[z][x], best = 0.f;
      int target = p;
      for (int j = -1; j < 2; j++)
        for (int i = -1; i < 2; i++) {
          float drop = (h - heights[z + j][x + i]) * (i * j ? .7071f : 1.f);
          if (drop > best) {
            best = drop;
            target = p + j * N + i;
          }
        }
      if (target != p)
        flux[target] += flux[p] * .995f;
      channel[p] = logf(flux[p]) * .33f;
    }
  for (int k = 0; k < 4; k++) {
    parallel(N - 2, [&](int row) {
      int j = row + 1;
      for (int i = 1; i < N - 1; i++) {
        int p = j * N + i;
        temp[p] = (4.f * channel[p] +
                   2.f * (channel[p - N] + channel[p + N] + channel[p - 1] + channel[p + 1]) +
                   channel[p - N + 1] + channel[p - N - 1] + channel[p + N - 1] + channel[p + N + 1]) *
                  .0625f;
      }
    });
    channel.swap(temp);
  }
  parallel(N, [&](int j) {
    for (int i = 0; i < N; i++) {
      int p = j * N + i;
      float h = heights[j][i];
      heights[j][i] += smooth(-5.f, 89.f, h) * (.293f - channel[p]) * 126.f;
    }
  });
}
float at(float x, float z) {
  x = clamp(x / S + N * .5f, 1.f, N - 2.f);
  z = clamp(z / S + N * .5f, 1.f, N - 2.f);
  int i = int(x), j = int(z);
  return mix(mix(heights[j][i], heights[j][i + 1], x - i),
             mix(heights[j + 1][i], heights[j + 1][i + 1], x - i), z - j);
}
V haze(V d) {
  float u = sat(dot(d, sun));
  if (scene == 4)
    return V{.58, .40, .39} + V{.64, .385, .055} * powf(u, 11.f);
  if (scene == 3)
    return V{.70, .766, .824} + V{.11, .095, .05} * powf(u, 9);
  if (scene == 5)
    return V{.751, .824, .904} + V{.2, .16, .12} * powf(u, 9);
  return V{.70, .826, .944} + V{.37, .273, .133} * powf(u, 9);
}
V sky(V d) {
  float h = max(.0f, d.y), k = sat(dot(d, sun));
  V mist = haze(d), light = scene == 4 ? V{1, .738, .356} : V{1, .933, .80};
  V zenith = scene == 4 ? V{.067, .115, .23} : V{.043, .234, .465};
  float a = scene == 4 ? 7.45f : 5.40f;
  V out = mix(zenith, mist, expf(-a * h));
  out += light * (.105f * powf(k, 6) * (.52f + .48f * h));
  // High streaks. A striated noise field leaves wind-sheared edges.
  float x = d.x / (.042f + h) * 2.93f, z = d.z / (.042f + h) * 2.93f;
  float t = fb(x * .4f, z * .53f, 4), f = fb(.294f * x + t, 1.94f * z + .59f * t, 7);
  float value = .355f * t + .56f * f + .085f * fb(x, z * 7.f, 4);
  float cir = smooth(-.009f, .383f, value) * smooth(.002f, .22f, h) * .38f;
  if (scene == 4)
    cir *= smooth(.28f, .84f, 1.f - h);
  out = mix(out, scene == 4 ? V{1, .523, .287} : V{.99, .992, .995}, cir * (scene == 2 ? .59f : 1.f));
  float fwd = 1.f - k;
  float glare = (.165f * expf(-63.f * fwd) + .15f * expf(-459.f * fwd) + .28f * expf(-2400.f * fwd));
  if (scene == 4)
    out += V{.36, .171, .038} * expf(-19.f * h);
  return mix(mist, out + light * glare + V{1, .98, .85} * smooth(.00003f, .000007f, fwd),
             smooth(0.f, .047f, d.y));
}
V mountain(float x, float z, float y, V d, float dist, float seed) {
  float dz = at(x, z + S) - at(x, z - S), dx = at(x + S, z) - at(x - S, z);
  V normal = norm(V{-dx, 2 * S, -dz});
  float tangle = fb(x * .018f, z * .020f, 4);
  float silt = fb(z * .018f, x * .023f, 4);
  normal = norm(normal + V{tangle * .59f, .43f * fb(.07f * x, .052f * z, 3), silt * .64f});
  float slope = normal.y;
  float shade = sat(dot(normal, sun));
  float shadow = 1.f;
  for (float t = S; t < 4020; t *= 1.27f) {
    float occult = (at(x + t * sun.x, z + t * sun.z) - y) / t - sun.y;
    shadow = min(shadow, smooth(.043f, -.08f, occult));
  }
  float rough = fb(x * .008f, z * .008f, 3) + .04f * seed + tangle * .31f;
  float scree = jag(x * .0033f + rough * .12f, z * .0033f) * .83f;
  float snow = smooth(513.f, 823.f, y + 185.f * rough + 420.f * (slope - .62f) + 376 * scree) *
               smooth(.32f, .66f, slope + .235f * rough + .09f * scree);
  float forest = smooth(.36f, .76f, slope) * smooth(1000, 410, y) * smooth(0.f, 80.f, y);
  V rock = mix(V{.239, .266, .30}, V{.325, .285, .253}, sat(.53f + rough));
  V trees = mix(V{.049, .093, .101}, V{.132, .219, .123}, sat(.43f + rough));
  V base = mix(mix(rock, trees, forest), V{.943, .966, 1.0}, snow);
  float detail = sat(.58f + .49f * rough + .09f * seed);
  float terrainAO = 0;
  for (float r : {26.f, 99.f, 236.f}) {
    terrainAO +=
        sat((at(x - r, z) + at(x + r, z) + at(x, z + r) + at(x, z - r) - y * 4.f) / (r * 2.7f)) * .16f;
  }
  V lit = base * (V{.31, .406, .595} * (.64f + .21f * slope) + V{.87, .772, .66} * shade * shadow) *
          (.62f + .46f * detail + .255f * scree) * (1.f - terrainAO);
  lit = mix(lit, V{.083, .098, .112}, smooth(21.f, -6.f, y));
  lit *= 1.f - .17f * smooth(-.08f, .39f, fb(.0008f * x, .0014f * z, 5));
  if (scene == 0) {
    float canopy = smooth(330.f, 14.f, y) * (1.f - smooth(.0f, .17f, shade));
    lit += V{.071, .104, .109} * canopy;
    lit *= 1.f + .084f * seed;
  }
  float fog = 1.f - expf(-dist * (scene == 3 ? .00013f : .000081f));
  return mix(lit, haze(d), fog);
}
V ocean(V p, V d, float dist, float seed) {
  float x = p.x * .0016f, z = p.z * .0016f;
  float a = fb(x, z, 3), b = fb(x * 4.f, z * 12.f, 5), ripples = fb(x * 24.f, z * 81.f, 5);
  V body = mix(V{.034, .136, .21}, V{.087, .277, .349}, sat(.59f + a * .52f + .43f * b));
  if (scene == 4)
    body = V{.094, .089, .177};
  float f0 = sat(fabs(d.y));
  float broad = 1.f / (1.f + dist * .00014f);
  float grad = .65f * b + .74f * ripples + .36f * seed;
  float wind = .23f * grad;
  V nrm = norm(V{wind, .99f, .087f * a + .12f * ripples + .12f * seed});
  V refl = d - 2.f * dot(d, nrm) * nrm;
  float rel = sat(dot(refl, sun));
  float alignment = sat(dot(norm(V{sun.x, 0, sun.z}), norm(V{d.x, 0, d.z})));
  float sheen = powf(alignment, 84.f) * powf(sat(1.f - abs(f0 - sun.y) * .74f), 5.f);
  float spark = powf(rel, 421.f);
  float silver = powf(rel, 37.f) * .41f;
  V col = body * (.865f + .28f * broad * grad);
  if (scene == 0) {
    float patch = fb(p.x * .00056f, p.z * .00069f, 4);
    col *= .94f + .21f * ripples + .087f * seed - .13f * smooth(-.06f, .13f, patch);
  }
  V near = scene == 4 ? V{.59, .42, .39} : V{.439, .59, .71};
  col = mix(col, near, .108f + .71f * powf(1.f - f0, 4.6f));
  V glint = scene == 4 ? V{1, .554, .212} : V{1, .958, .864};
  col += glint * (sun.y > .31f ? .69f : 1.f) * (.16f * sheen + silver + spark * (1.16f + .76f * seed));
  if (scene == 5) {
    float shade = fb(p.x * .00062f, p.z * .00068f, 6);
    float eddy = fb(x*.25f + b*.17f, z*.19f - a*.08f, 4);
    V blue = V{.097,.262,.413} + V{.024,.068,.079} * eddy;
    blue *= .98f + .058f * grad + .12f * smooth(-.24f,.31f,shade);
    blue += V{1,.954,.864} * (.13f * sheen + silver + spark * (.61f + .47f * seed));
    return mix(blue,haze(d),1.f-expf(-dist*.000044f));
  }
  if (dist < 19300.f && scene != 2 && scene != 4) {
    float sea = at(p.x, p.z);
    if (scene == 0) {
      float lit = 1.f;
      for (float t = 42.f; t < 2950.f; t *= 1.42f) {
        float h = at(p.x + t * sun.x, p.z + t * sun.z);
        lit = min(lit, smooth(.057f, -.09f, (h - sun.y * t) / t));
      }
      col *= V{.61, .71, .77} + V{.39, .29, .23} * lit;
    }
    float bank = smooth(-145.f, -26.f, sea + 31.f * b) * (.66f + .3f * grad);
    col = mix(col, V{.104, .369, .419}, bank);
    col =
        mix(col, V{.127, .482, .494}, smooth(-56.f, 0.f, sea + 18.f * ripples) * (.36f + .26f * grad));
    col = mix(col, V{.94, .963, .972}, smooth(-21.f, 2.f, sea + 9.f * ripples) * .49f);
  }
  if (scene == 3)
    col = col * V{.73, .74, .75} + V{.013, .032, .054};
  if (scene >= 2) {
    float drift = fb(.00055f * p.x, .00055f * p.z);
    col *= .59f + .28f * sat(1.75f * drift + .51f);
  }
  float aperture = 1.f - expf(-dist * (scene == 3 ? .00014f : .00004f));
  return mix(col, haze(d), mix(1.f, aperture, smooth(0.f, .055f, f0)));
}
unsigned char *image;
C *air;
V cloud(V d, V sceneColor, float seed, float limit);
// March one azimuth front to back. The nearest ridge occludes lower rays
// once their pixels have been painted. Remaining rays hit water or sky.
// This orientation matches three.js equirectUV with a conventional JPG
// (latitude decreases from top to bottom).
void columnDraw(int i) {
  float phi = ((i + .5f) / W - .5f) * pi * 2.f;
  V xz = {cosf(phi), 0, sinf(phi)};
  unsigned sh = uint32_t(i) * 9781;
  int y = H - 1;
  auto pixel = [&](int y, float hit, float h) {
    float lat = (.5f - (y + .5f) / H) * pi;
    V ray = xz * cosf(lat);
    ray.y = sinf(lat);
    float r = rnd(sh + y) - .5f;
    float limit = hit >= 0 ? hit : ray.y < 0 ? -eye.y / ray.y : 1e6f;
    V out = hit >= 0     ? mountain(hit * xz.x, hit * xz.z, h, ray, hit, r)
            : ray.y >= 0 ? sky(ray)
                         : ocean(eye + ray * limit, ray, limit, r);
    if (scene >= 2)
      out = cloud(ray, out, r, limit);
    out += r * .0038f;
    unsigned char *p = image + 3 * (y * W + i);
    for (int j = 0; j < 3; j++)
      p[j] = (unsigned char)(sat(out[j]) * 255.f + .5f);
  };
  if (scene != 2 && scene != 4 && scene != 5) {
    for (float t = .33f; t < 22600.f; t += min(10.f, 1.1f + t * .000739f)) {
      float h = at(t * xz.x, t * xz.z);
      float angle = atan2f(max(0.f, h) - eye.y, t);
      while (y >= 0 && ((.5f - (y + .5f) / H) * pi) <= angle) {
        pixel(y, h > 0 ? t : -1.f, h);
        y--;
      }
    }
  }
  while (y >= 0) {
    pixel(y, -1.f, 0.f);
    --y;
  }
}
// Four different wisps for the near field, stored in one transparent atlas.
// Each has a soft margin so the billboards can turn without hard seams.
int mist(const char *output) {
  constexpr int width = 1024, cell = width / 2;
  vector<unsigned char> pixels(width * width * 4);
  parallel(width, [&](int j) {
    for (int i = 0; i < width; i++) {
      int tile = i / cell + 2 * (j / cell);
      float x = ((i % cell) + .5f) * 2 / cell - 1.f, y = ((j % cell) + .5f) * 2 / cell - 1.f;
      float a = fb(x * 3.1f + tile * 5.2f, y * 1.44f + tile * 9.8f, 6);
      float b = fb(9.f + x * 3.f - .66f * a, y * 2.9f + .44f * a + tile * 27.1f, 8);
      float c = fb(3.f * x - y + .34f * a + tile * 4.441f, 6.1f * y + .6f * a, 7);
      float body = sq((x + .18f * b) * 1.19f) + sq((y + .34f * a + .17f * c) * 1.56f);
      float thickness = 1.f - smooth(.12f, 1.f, body);
      float feather = (1.f - smooth(.66f, .95f, abs(x))) * (1.f - smooth(.6f, .95f, abs(y)));
      float density = thickness * (.83f + .72f * b + .5f * c) + .3f * a + .49f * c - .15f;
      float alpha = smooth(-.11f, 1.22f, density) * feather;
      float value = sat(.89f - .17f * y + .12f * b + .068f * c);
      unsigned char *p = pixels.data() + 4 * (j * width + i);
      p[0] = p[1] = p[2] = static_cast<unsigned char>(value * 255 + .5f);
      p[3] = static_cast<unsigned char>(alpha * 255 + .5f);
    }
  });
  FILE *f = fopen(output, "wb");
  if (!f)
    return 2;
  if (fwrite(pixels.data(), 1, pixels.size(), f) != pixels.size())
    return 2;
  return fclose(f) != 0;
}

void setupCloud();
int main(int argc, char **argv) {
  for (int i = 0; i < 256 * 256; i++)
    noise[i] = rnd(i + 322) * 2.f - 1.f;
  if (argc == 2 && argv[1][0] != '-')
    return mist(argv[1]);
  if (argc != 4 || argv[1][0] < '0' || argv[1][0] > '5' || argv[1][1] != 0) {
    fputs("usage: panorama index width output.ppm\n", stderr);
    return 1;
  }
  scene = argv[1][0] - '0';
  W = atoi(argv[2]);
  H = W / 2;
  if (scene < 0 || scene > 5 || W < 4 || W > 16384 || (W & 1))
    return 1;
  sun = norm(U[scene]);
  eye = P[scene];
  if (scene >= 2)
    setupCloud();
  if (scene != 2 && scene != 4 && scene != 5)
    parallel(N, [&](int j) {
      for (int i = 0; i < N; i++)
        heights[j][i] = altitude((i - N / 2) * S, (j - N / 2) * S);
    });
  if (scene == 0)
    rain();
  image = new unsigned char[3 * W * H];
  parallel(W, columnDraw);
  FILE *out = fopen(argv[3], "wb");
  if (!out)
    return 1;
  fprintf(out, "P6\n%d %d\n255\n", W, H);
  if (fwrite(image, 3, W * H, out) != size_t(W * H))
    return 2;
  delete[] image;
  delete[] air;
  return fclose(out) != 0;
}
// Three-dimensional optical fields from the original game. March finer steps
// here, eroding each boundary with a locally warped fine droplet field.
float jitter[64 * 64 * 64];
void setupCloud() {
  const size_t cells = 256 * 256 * 96;
  vector<unsigned char> a(cells * 4), b(cells * 2);
  FILE *f = fopen("presentation/maritime.volume", "rb");
  if (!f || fread(a.data(), 4, cells, f) != cells)
    exit(2);
  fclose(f);
  if (scene == 4) {
    FILE *g = fopen("presentation/twilight.volume", "rb");
    if (!g || fread(b.data(), 2, cells, g) != cells)
      exit(2);
    fclose(g);
  }
  air = new C[cells];
  for (size_t i = 0; i < cells; i++) {
    air[i] = C{float(a[4 * i]), float(scene == 4 ? b[2 * i] : a[4 * i + 1]),
               float(scene == 4 ? b[2 * i + 1] : a[4 * i + 2]), float(a[4 * i + 3])} *
             (1.f / 255.f);
  }
  for (unsigned i = 0; i < 64 * 64 * 64; i++)
    jitter[i] = rnd(364 + i) * 2 - 1;
}
template <int D, typename T> inline T interp3(V r, const T *f) {
  int a = floorf(r.x), b = floorf(r.y), c = floorf(r.z);
  V t = r - V{float(a), float(b), float(c)};
  if (D == 64) {
    t = t * t * (3.f - 2.f * t);
  }
  // 64 is the periodic turbulence field. In the 256-wide weather volume,
  // z is capped to the 96 available height slices in sample().
  int i = a & (D - 1), j = (a + 1) & (D - 1), k = (b & (D - 1)) * D, l = ((b + 1) & (D - 1)) * D;
  int p = (c & (D - 1)) * D * D, q = ((c + 1) & (D - 1)) * D * D;
  return mix(mix(mix(f[p + k + i], f[p + k + j], t.x), mix(f[p + l + i], f[p + l + j], t.x), t.y),
             mix(mix(f[q + k + i], f[q + k + j], t.x), mix(f[q + l + i], f[q + l + j], t.x), t.y), t.z);
}
inline C sample(V x) {
  V v = x.xzy * V{.05, .05, .0625} - V{.5, .5, 15.5};
  v.z = clamp(v.z, .1f, 94.99f);
  return interp3<256>(v, air);
}
inline float detail(V v) {
  return interp3<64>(v, jitter);
}
V cloud(V d, V sceneColor, float seed, float limit) {
  float a = (301.f - eye.y) / d.y, b = (1733.f - eye.y) / d.y;
  float start = max(min(a, b), 0.f), far = min(max(a, b), min(17600.f, limit));
  if (start >= far)
    return sceneColor;
  float u = sat(dot(sun, d));
  float scatter = .33f * powf(u, 5.f) + 1.11f * powf(u, 48.f) + 1.29f * powf(u, 175.f);
  V mist = haze(d);
  float trans = 1.f;
  V color = {0, 0, 0};
  float next = .5f + seed * .79f;
  for (float t = start; t < far && trans > .003f;) {
    float step = scene==5 ? min(24.f, 7.f + t*.0012f) : min(53.f, 6.f + t * .0079f);
    V p = eye + d * (t + step * next);
    float cutoff=0;
    if(scene==5){
      float island=n(p.x * .0013f,p.z * .0013f);
      float patch= n(p.x*.00034f,p.z*.00034f);
      cutoff=(1.f-smooth(8460.f,14800.f,t+1350.f*patch)) * (.949f-.455f * island);
      if(cutoff>.89f){
        t+=max(step,55.f);
        continue;
      }
    }
    float drift = detail(p * .004f);
    V airPoint = p + V{42, 74, -51} * drift + V{-85, 24, 61} * detail(p * .00186f + V{4, 0, 0});
    C v = sample(airPoint);
    if (v.x < .15f) {
      t += max(step, 22.f + (1.f - 6.6f * v.x) * 16.f);
      continue;
    }
    float wind = detail(p * .0183f);
    V q = p + V{8, -6, -10} * wind;
    float A = detail(q * .042f), B = detail(q * .104f), D = detail(q * .237f),
          F = t < 3200 ? detail(q * .536f) : 0;
    float flow = wind * .066f + .088f * A + .042f * B + .029f * D + .011f * F;
    float shape = v.x + flow - cutoff;
    float density = smooth(.296f, .731f, shape);
    if (density > .00004f) {
      float alpha = 1.f - expf(-step * density * .039f);
      float gradient = 1.f - smooth(.32f, .728f, sample(airPoint + sun * 26.f).x + .53f * flow);
      float top = smooth(406.f, 1370.f, p.y);
      float light = .49f * v.w + .21f * top + .3f * v.z;
      float edge = 1.f - smooth(.28f, .72f, shape);
      float thin = v.y * v.y;
      float ambient = .31f + .288f * light + .08f * top + .067f * v.z;
      float sunbeam = .357f * thin + .113f * gradient + .053f * edge;
      float rim = scatter * (.083f * v.z + .153f * thin + .129f * edge * gradient);
      float fine = .041f * A + .026f * B + .013f * D + .009f * F;
      float tone = (1.f + fine) * (.892f + .14f * top);
      V mixin = V{.702, .803, .954} * ambient + V{1, .961, .854} * (sunbeam + rim);
      if (scene == 4) {
        float fire = .33f * max(0.f, v.z - 0.34f) + .61f * thin + .22f * gradient * (.34f + v.y) +
                     .12f * edge + rim;
        mixin = V{.247, .279, .456} * ambient + V{1, .515, .186} * fire + V{.16, .18, .178} * v.z;
      }
      if (scene == 3)
        mixin = V{.567, .695, .855} * (.93f * ambient) + V{1, .954, .868} * (sunbeam + rim) * .67f +
                V{.111, .136, .156};
      V local = mixin * tone;
      if(scene==5)
        local = V{.65,.77,.925} * (ambient*.68f+.18f) + V{1,.984,.93} * (.22f*gradient+.14f*edge+.15f*v.z+.16f*top+.106f*cutoff);
      float foggy = 1.f - expf(-t * (scene == 3 ? .000254f : scene == 4 ? .000132f : .000107f));
      if(scene==5)
        foggy = 1.f-expf(-t*.000055f);
      color += mix(local, mist, foggy) * (trans * alpha);
      trans *= 1.f - alpha;
    }
    t += step;
  }
  return mix(sceneColor, color + trans * sceneColor, smooth(0.f, .022f, abs(d.y)));
}
