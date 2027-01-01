'use strict';

let Hash = require("./Hash.bs.js");

function smooth(t) {
  return t * t * (3.0 - 2.0 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

let lattice = Hash.unit3;

function value2(seed, x, y, salt) {
  let x0 = Math.floor(x) | 0;
  let y0 = Math.floor(y) | 0;
  let tx = smooth(x - x0);
  let ty = smooth(y - y0);
  let v00 = lattice(seed, x0, y0, salt);
  let v10 = lattice(seed, x0 + 1 | 0, y0, salt);
  let v01 = lattice(seed, x0, y0 + 1 | 0, salt);
  let v11 = lattice(seed, x0 + 1 | 0, y0 + 1 | 0, salt);
  let a = lerp(v00, v10, tx);
  let b = lerp(v01, v11, tx);
  return lerp(a, b, ty);
}

function fbm(seed, x, y, octaves, salt) {
  let _oct = 0;
  let _amp = 1.0;
  let _freq = 1.0;
  let _sum = 0.0;
  let _norm = 0.0;
  while (true) {
    let norm = _norm;
    let sum = _sum;
    let freq = _freq;
    let amp = _amp;
    let oct = _oct;
    if (oct >= octaves) {
      return sum / norm;
    }
    let n = value2(seed + (oct * 101 | 0) | 0, x * freq, y * freq, salt + (oct * 17 | 0) | 0);
    _norm = norm + amp;
    _sum = sum + n * amp;
    _freq = freq * 2.0;
    _amp = amp * 0.5;
    _oct = oct + 1 | 0;
    continue;
  };
}

exports.smooth = smooth;
exports.lerp = lerp;
exports.lattice = lattice;
exports.value2 = value2;
exports.fbm = fbm;
/* No side effect */
