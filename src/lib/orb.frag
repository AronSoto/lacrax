// A ball of glass with two thin films folded inside, worked out ray by ray.
precision highp float;
uniform float size, time, seed, turn, spent, off;
uniform vec3 deep, body, light, glow, second;

mat2 rotate(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}

// How far a point is from each film: zero is the film itself.
vec2 films(vec3 x) {
  float a = time * turn;
  vec3 p = x;
  p.xz *= rotate(a + seed);
  p.xy *= rotate(.5 + seed * .37 + .9 * p.z + .35 * sin(a * .7));
  p += .13 * sin(p.yzx * 2.3 + vec3(a, a * 1.3 + 2., seed));
  vec3 q = x;
  q.xz *= rotate(-a * .8 + seed * 1.9 + 1.3);
  q.yz *= rotate(.8 + .7 * q.x);
  q += .12 * sin(q.zxy * 2.1 + vec3(seed, -a, a * .9 + 1.));
  return vec2(
    length(p * vec3(.82, 1.55, 1.02) - vec3(.1, .26, 0.)) - .78,
    length(q * vec3(1.2, .92, 1.5) + vec3(.12, .3, .1)) - .74
  );
}

// How much of each film lies between two points of the ray, so no steps are seen.
vec2 crossed(vec2 a, vec2 b, float width) {
  vec2 d = b - a;
  d = mix(d, vec2(1e-4), step(abs(d), vec2(1e-4)));
  return abs((b / sqrt(b * b + width * width) - a / sqrt(a * a + width * width)) / d) * width;
}

const int STEPS = 28;

void main() {
  vec2 p = (gl_FragCoord.xy / size * 2. - 1.) * 1.03;
  float pixel = 2.06 / size;
  float r = length(p);
  float inside = smoothstep(1. + pixel * .5, 1. - pixel, r);
  if (inside <= 0.) {
    gl_FragColor = vec4(0.);
    return;
  }
  vec3 normal = vec3(p, sqrt(max(1e-4, 1. - r * r)));
  vec3 ray = refract(vec3(0., 0., -1.), normal, 1. / 1.22);
  vec3 above = normalize(vec3(-.62, .62, .45)), below = normalize(vec3(.62, -.7, .3));

  float far = -2. * dot(normal, ray) / float(STEPS);
  float width = max(.0055, pixel * .8);
  vec3 x = normal, sum = vec3(0.);
  vec2 f = films(x);
  for (int i = 0; i < STEPS; i++) {
    vec3 y = x + ray * far;
    vec2 g = films(y);
    vec3 middle = (x + y) * .5;
    // Only a film seen on edge shines, and it ends softly before the glass.
    vec2 edge = 1. - clamp(abs(g - f) / far / 1.25, 0., 1.);
    edge = (.07 + .93 * edge * sqrt(edge)) * smoothstep(1., .8, length(middle)) * far;
    vec2 thin = crossed(f, g, width) * edge, wide = crossed(f, g, .13) * edge;
    float a = smoothstep(0., .92, dot(middle, above)), b = smoothstep(0., .92, dot(middle, below));
    a *= a;
    b *= b;
    vec3 tint = body * .62 + light * a * 1.5 + second * b * 1.5 + glow * (a * a + b * b) * .7;
    sum += tint * dot(thin * .0621 / width + wide * vec2(1.9, 1.7333), vec2(1., .75));
    sum += body * far * .05 * (.3 + a + b);
    x = y;
    f = g;
  }
  float much = max(sum.r, max(sum.g, sum.b));
  sum *= 2.05 * (much + .04) / (much + .62);

  // The glass itself: its edge takes the color of the light it looks at.
  float up = max(dot(p, normalize(above.xy)), 0.), down = max(dot(p, normalize(below.xy)), 0.);
  sum += (body * .45 + (light * up * up + second * down * down) * .9)
    * pow(1. - normal.z, 3.) * 1.1;
  sum += (body * .5 + glow * (pow(up, 3.) + pow(down, 3.)))
    * exp(-abs(r - .985) / max(pixel * .7, .0045)) * .95;

  vec3 color = pow(1. - exp(-(deep + sum) * 2.1), vec3(1. / 2.2));
  // The last ring keeps its color: a white edge would vanish on a white window.
  color = mix(color, pow(body, vec3(.45)) * .85, smoothstep(1. - max(.06, pixel * 4.5), 1., r) * .8);
  color = mix(color, vec3(dot(color, vec3(.3, .59, .11)) * .55 + .17), spent);

  // Not connected: the ball is empty, and only its edge is left.
  float hem = max(pixel * 2.6, .05);
  float solid = inside * mix(1., max(smoothstep(1. - hem - pixel, 1. - hem, r) * .8, .07), off);
  gl_FragColor = vec4(mix(color, vec3(.5, .52, .56), off) * solid, solid);
}
